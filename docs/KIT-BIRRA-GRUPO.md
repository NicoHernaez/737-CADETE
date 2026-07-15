# 🍺 Kit de la Birra — Reunión Grupo Pico (los 8)

> Agenda TÉCNICA de la junta de Nico con el grupo: **mostrar + instalar + probar**. Creado 15-jul-2026.
> **⚠️ GATE:** el alta REAL de los 8 en Grupo Pico mete datos reales → se corre **DESPUÉS del paso 2 del
> gate del piloto** (batch de lecturas scopeadas — ver `PLAN-PILOTO-GRUPO.md §GATE`). Hasta entonces, este
> kit queda LISTO pero sin ejecutar. El paso 2 es inminente.

Constantes: Grupo Pico `business_id = 5638a931-ce0c-452b-a9fb-2e05cd662376` · app `737-cadete.vercel.app`
· api_key intake del grupo `ck_f44e9ae1e8a793f107276a73b966121ac413cac9fe198791`.

---

## 1. APK — para compartir por WhatsApp
- La app carga la web EN VIVO (`server.url`), así que **cualquier APK reciente sirve** (se actualiza solo al
  abrir con internet). No hace falta recompilar para la birra.
- **Cómo compartir:** Nico manda el archivo `.apk` actual **directo por WhatsApp** (Android instala desde
  archivo → "Permitir de esta fuente"). El más reciente que tengas en `Downloads` (ej. `7tres7-cadete-*-debug.apk`).
- **Pendiente opcional (link limpio):** hostear el APK (Vercel `/public` o Drive) y cargar la URL en
  `onboard.html` (`APK_URL`, hoy vacío) → el wizard ofrece "Bajar la app" solo. Para la birra NO hace falta:
  con Nico presente, instala del archivo. **Requisito del teléfono:** Android moderno (WebView ≥90; los muy
  viejos no parsean la web — ver lección `feedback_telefonos_viejos_webview`).

## 2. Alta masiva — el flujo del día
**Flujo:** Nico junta los 8 teléfonos (nombre + celular) → se corre el script → cada cadete recibe **su link
personal de wizard** por WhatsApp → cada uno instala + corre el wizard (permisos GPS por marca + prueba de GPS).

**Script LISTO (rellenar con los nombres/teléfonos reales; correr POST-gate).** Da de alta los 8 cadetes +
1 organizador (dispatcher del B-thin), todos scopeados a Grupo Pico, y devuelve los links de wizard:

```sql
-- 1) ALTA (rellenar la lista real). role 'cadete' para los 8; el organizador va como 'encargado'.
with nuevos(nombre, telefono, rol) as (values
  ('Cadete 1', '2302000001', 'cadete'),
  ('Cadete 2', '2302000002', 'cadete'),
  ('Cadete 3', '2302000003', 'cadete'),
  ('Cadete 4', '2302000004', 'cadete'),
  ('Cadete 5', '2302000005', 'cadete'),
  ('Cadete 6', '2302000006', 'cadete'),
  ('Cadete 7', '2302000007', 'cadete'),
  ('Cadete 8', '2302000008', 'cadete'),
  ('Organizador Pico', '2302000009', 'encargado')  -- dispatcher del B-thin (login por este tel)
)
insert into staff (name, phone, role, is_active, business_id, trip_fee)
select nombre, telefono, rol, true, '5638a931-ce0c-452b-a9fb-2e05cd662376',
       case when rol='cadete' then 3000 else null end
from nuevos
returning id, name, phone, role;

-- 2) LINKS DE WIZARD (correr después del alta; genera el link personal de cada cadete):
select name, phone,
       'https://737-cadete.vercel.app/onboard?equipo=1&staff_id=' || id as link_wizard
from staff
where business_id='5638a931-ce0c-452b-a9fb-2e05cd662376' and role in ('cadete','Cadete')
order by name;
```
> Nota `encargado`: la migración 98 puso un CHECK `chk_encargado_email` → si el rol 'encargado' pide email,
> agregá `email` al insert del organizador (ej. `organizador@grupopico.local`). Confirmar al correr.

**Links que reparte Nico en la birra:**
- Cada **cadete** → su `link_wizard` personal (instala app + wizard de permisos + prueba GPS).
- El **organizador** → el B-thin: `https://737-cadete.vercel.app/despacho.html` (entra con su teléfono).
- Intake de pedidos (para cargar los de prueba): `https://737-cadete.vercel.app/intake-form.html?comercio=ck_f44e9ae1e8a793f107276a73b966121ac413cac9fe198791`

## 3. Checklist del día uno
**Cada CADETE prueba (10 min c/u):**
- [ ] Instala el APK (del archivo de Nico) + abre.
- [ ] Corre el **wizard** de su link (permisos GPS "siempre" + batería sin restricción + anti-suspensión por marca).
- [ ] **Login** con su teléfono (sin PIN) → entra a su Home.
- [ ] **GPS**: el wizard prueba su señal (✅ ≤60m). Semáforo verde = listo.
- [ ] **Ve pedidos de prueba** que el organizador le asigne (aparecen en su lista).
- [ ] **Su historial vacío** ("Mis cierres 30d" sin nada aún — normal, es día uno).

**El ORGANIZADOR prueba (el B-thin completo, con el sandbox):**
- [ ] Entra al **despacho** (`despacho.html`) con su teléfono → ve la vista scopeada de Grupo Pico.
- [ ] **Carga 2-3 pedidos de prueba** por el intake (con el dropdown de origen = las pizzerías).
- [ ] Los ve en **"Pedidos de hoy"** → **asigna** cada uno a un cadete presente.
- [ ] Ve la **flota** en el mapa (los cadetes logueados con GPS).
- [ ] Mira el **pozo del día** (suma de lo del turno) — arranca en cero, se puebla con las pruebas.
- [ ] (Opcional) prueba el **pase de mano**: un cadete ofrece un pedido a otro por cercanía.

**Al cierre de la birra:** decidir con el grupo sus reglas del pozo (PASO 0) → eso define el reparto real
(que hoy NO está construido, es post-piloto).

---

## Orden operativo para Nico
1. (Yo) cierro el **paso 2 del gate** (batch scopeado) → aviso "GP puede recibir datos reales".
2. Nico junta nombres + teléfonos de los 8 → me los pasa → corro el **script de alta** → le devuelvo los links.
3. Nico reparte APK + links en la birra y corren el checklist.
4. Post-birra: reglas del pozo (PASO 0) + primeros turnos reales.
