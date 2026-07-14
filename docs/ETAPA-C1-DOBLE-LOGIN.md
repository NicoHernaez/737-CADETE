# Etapa C1 — Doble-login transitorio + el claim de tenant en el JWT (PROPUESTA)

> ⛔ Branch `f0/etapa-c-propuesta`. Diseño para auditoría de Nico. NADA aplicado. El enforcing (C3) no se
> acerca hasta el gate del 17-jul en verde. Verificado contra docs de Supabase (Custom Access Token Hook)
> el 14-jul; la firma exacta + grants se re-confirman contra los docs vigentes al implementar.

## El problema que resuelve
Hoy el claim de tenant viaja SOLO por el header `x-business-id` (etapa 1, lo lee el shadow). Para pasar RLS
a **enforcing** (C3) hace falta un claim **confiable e infalsificable** en el **JWT** (el header lo puede
mandar cualquiera). Etapa 2 = empezar a emitir ese claim JWT **sin romper los logins actuales** (cero lockouts),
mientras RLS sigue en SHADOW.

## Estado de auth por app (punto de partida)
| App | Auth hoy | Le falta |
|---|---|---|
| **Caja** | Supabase Auth (Google OAuth / magic link), email→staff.id | el claim de tenant en el JWT |
| **Admin** | Supabase Auth (Google OAuth) | el claim de tenant en el JWT |
| **Cadete** | phone-login casero (valida contra `staff`, sesión local, anon key) | una sesión Supabase Auth real |
| **Online** | anónimo (cliente final); cajero telefónico anónimo | idem (para el cajero) |
| **Mozo** | login localStorage simple | idem |

## Decisión de arquitectura: **Custom Access Token Hook** (no app_metadata a secas)
El claim de tenant se inyecta con un **Custom Access Token Hook** (función Postgres que corre en cada emisión
de token), NO con `app_metadata` estático.

```sql
-- (esqueleto — el hook se registra en Dashboard → Auth → Hooks → Custom Access Token)
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb language plpgsql stable as $$
declare
  v_uid uuid := (event->>'user_id')::uuid;
  v_claims jsonb := event->'claims';
  v_business_ids uuid[];
begin
  -- Empleado: business_id de su staff (mapeo user→staff por email/phone).
  -- Cadete independiente: TODAS sus relaciones activas en cadete_business_terms (multi-negocio).
  select coalesce(array_agg(distinct t.business_id) filter (where t.business_id is not null), '{}')
    into v_business_ids
  from (
    select s.business_id from staff s where s.auth_user_id = v_uid            -- (columna a agregar: staff.auth_user_id)
    union
    select cbt.business_id from cadete_business_terms cbt
      join staff s2 on s2.id = cbt.cadete_id where s2.auth_user_id = v_uid
  ) t;

  -- SOLO la autorización (el array). El "negocio activo" NO va en el JWT (es selección de runtime → header).
  v_claims := jsonb_set(v_claims, '{business_ids}', to_jsonb(v_business_ids));
  return jsonb_set(event, '{claims}', v_claims);
end $$;
-- grants: revoke a public/anon/authenticated + grant execute a supabase_auth_admin (verificar en docs al implementar).
```

**Por qué el hook y no `app_metadata`:** `app_metadata` guarda UN valor estático por usuario. El **cadete
multi-negocio** (tesis del producto, Etapa E) necesita MÚLTIPLES memberships resueltas dinámicamente desde
`cadete_business_terms`. El hook las computa al vuelo (array `business_ids`). Para el empleado single-tenant
el hook devuelve un solo id (equivalente a app_metadata, pero uniforme y sin duplicar la fuente de verdad).

## Patrón final (auditoría 14-jul): autorización vs selección de runtime
- **JWT `business_ids` (array) = AUTORIZACIÓN** — qué negocios PUEDE tocar el usuario. Infalsificable. NO
  incluye "activo": un JWT es estático, y cambiar de negocio no debe pedir re-emitir el token.
- **Header `x-business-id` = SELECCIÓN de runtime** — para qué negocio está operando AHORA (selector de UI).
- **RLS = `business_id = ANY(jwt.business_ids)`** — aislamiento a los negocios propios; nunca a un tercero.
  El "activo" es filtro/estampado de UI, no la frontera de seguridad (la frontera es el array).
- **Etapa E (cadete con negocios A y B):** su JWT trae `[A,B]`; escribe para B → `business_id=B ∈ [A,B]` →
  claim OK (el shadow no lo viola). Si intentara C (no suyo) → `∉` → `claim_mismatch` (shadow lo caza,
  enforcing lo bloquea). **Soporta Etapa E sin retrabajo.**

**Cómo lo lee RLS (C2):** `business_id = any(fn_request_business_ids())`, donde el helper devuelve el array del
JWT con fallback transitorio al header (ver `97_rls_policies_core_DRAFT.sql`).

## Coexistencia phone-login ↔ auth real (SIN lockouts)
- **Cadete:** el phone-login actual SE MANTIENE como UX. Detrás, un **edge `cadete-auth`** recibe el teléfono
  ya validado contra `staff` → busca/crea el usuario Supabase Auth del cadete (identidad = email sintético
  **`<phone>@cadetes.cadeteok.app`**) → devuelve una **sesión** (admin API). El JWT resultante lleva el
  claim del hook. **Si el edge falla o el cadete todavía no tiene user → fallback al modo de hoy** (phone-login
  + anon + header `x-business-id`). Nadie queda afuera. (Requiere columna `staff.auth_user_id` para el mapeo.)
  > **Criterio (auditoría 14-jul): ninguna identidad de usuario lleva la marca de un tenant.** El email
  > sintético usa el dominio del PRODUCTO (`cadeteok.app`), no el del merchant #1 (`7tres7`). Un cadete es
  > del ecosistema, no de 7Tres7 — atarlo al tenant #1 rompería el modelo multi-negocio (Etapa E) y sería
  > deuda de renombrado el día que 7Tres7 sea "un cliente más".
- **Online (cliente final):** sigue anónimo — el cliente no se loguea. En modo **cajero** (embed dentro de
  Caja), hereda la sesión autenticada de Caja. En modo público, anon + header (shadow lo mide, no bloquea).
- **Caja/Admin:** ya autenticados; registrar el hook les inyecta el claim **sin tocar el login**.
- **Mozo:** migra igual que Cadete (edge de sesión) cuando se ataque; hasta entonces, header en shadow.

## Qué cambia en código (etapa 2 — todo detrás de flag, RLS sigue SHADOW)
1. **DB:** columna `staff.auth_user_id uuid` (FK a `auth.users`) + registrar `custom_access_token_hook`.
2. **Edge `cadete-auth`** (nuevo): phone validado → sesión Supabase (fallback silencioso al modo actual).
3. **Cadete `index.html`:** tras el phone-login, intentar `cadete-auth`; si hay sesión, usar el cliente con
   JWT; si no, seguir como hoy. **El header `x-business-id` se MANTIENE** (doble vía redundante en la transición).
4. **Caja/Admin/Online:** sin cambios de login; el claim aparece solo al registrar el hook.

## Gate C2→C3 (enforcing)
No se toca RLS enforcing hasta: **(i) gate del 17-jul verde**, **(ii)** todos los clientes emiten el claim JWT
(o el header como fallback transitorio) sin lockouts observados unos días, **(iii)** `orders.business_id`
backfilleado + `NOT NULL` (C0), **(iv)** ventana supervisada con local cerrado + rollback listo.
La política RLS (C2) nace con **fallback al header** para que la transición no bloquee a quien todavía no
emite JWT; el fallback se retira recién cuando el 100% emite el claim.
