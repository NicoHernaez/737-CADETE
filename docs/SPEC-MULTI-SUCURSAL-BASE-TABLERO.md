# SPEC — Multi-sucursal "base + tablero" (registrada 13-ago-2026, NO construir)

> Dictada por Nico 13-ago. **GATILLO: primer dueño multi-sucursal real** (ópticas / Tic Tac).
> No se construye antes. Complementa `docs/DECISION-IDENTIDAD-CADETE.md` (respuesta 3 de
> identidad: el dueño entra de a una — este tablero es la vista agregada SOLO-LECTURA).

## Modelo

- Un dueño con **N sucursales**: cada sucursal = **un tenant** (`business_config`) con su caja,
  su rendición y su despacho separados, exactamente como hoy. Nada se fusiona.
- **SUCURSAL BASE**: el dueño opera su despacho normal en una de ellas, y ahí gana una vista
  **SOLO-LECTURA** de las otras N: **semáforo por sucursal** (pedidos enviados / en camino /
  demorados — el mismo semáforo del día de despacho v38, replicado por tenant). No edita ni
  opera las otras desde ahí.
- **Para ACTUAR sobre otra sucursal**: cambio de sucursal — extensión del chooser de `/entrar`
  (sus N filas de staff ya lo alimentan), **sin re-login**. Un tenant activo por vez
  (identidad, respuesta 3: NO opera las N en paralelo mezcladas).

## Implementación barata (ya mapeada en la sync del 13-ago)

- **N consultas por header `x-business-id`** (una por sucursal) + **agregación en el front**
  de la sucursal base. **NO amplía el claim escalar ni toca ninguna policy RLS** — cada
  consulta ve solo su tenant, como siempre. El costo es N requests livianos por refresh.
- **Entidad nueva MÍNIMA** para declarar "estas N son de un dueño": `owner_id` en
  `business_config` **o** derivarlo de las filas de `staff` con el mismo teléfono y rol
  encargado/organizador (el vínculo ya existe de facto — es lo que alimenta el chooser).
  Decidir en el build; la derivación por teléfono no requiere migración.

## Qué NO es

- No es operar dos sucursales a la vez (eso quedó descartado en identidad, respuesta 3).
- No es el marketplace del cadete multi-negocio (Sprint 10+, mundo Alejandro — spec aparte).
- No es fusionar cajas/rendiciones: la separación por tenant es un feature, no una limitación.

## Piezas del build (cuando dispare el gatillo)

1. Vínculo dueño→sucursales (derivación por staff o `owner_id`).
2. Tablero en el despacho de la base: card por sucursal con el semáforo (misma lógica
   `renderSemaforo`, datos vía fetch con header del tenant respectivo — CORS ya permite
   `x-business-id` en PostgREST).
3. "Cambiar de sucursal" en el header del despacho → chooser sin re-login.
4. E2E con 2 tenants sandbox.

Estimación gruesa al momento de registrar: 1-2 días sobre el despacho actual.
