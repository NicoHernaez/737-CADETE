# Verificación nocturna auto-entrega — 8-ago-2026

Corrida única, disparada por rutina (sin supervisión en vivo). Contexto: el
5-6-ago la auto-entrega no confirmó ningún pedido porque el GPS de Manuel
subía bufferizado en ráfagas. El 7-ago su GPS volvió a estar sano (1.199
puntos, gap promedio 31s). Objetivo: verificar si la auto-entrega volvió
sola esa noche.

**Ventana auditada:** 2026-08-07T22:00:00Z → 2026-08-08T09:00:00Z (ART: 7-ago
19:00 → 8-ago 06:00).

## Hallazgo previo: la tabla `delivery_events` no es la fuente de verdad vigente

El prompt de esta verificación pedía contar eventos en `delivery_events`
(`event_type`: `auto_delivered`/`aviso_sin_confirmar`/`dudoso`/`undone`).
Query ejecutada:

```
GET /rest/v1/delivery_events?select=created_at,event_type,decided_by,dist_to_dest_m,order_id
    &created_at=gte.2026-08-07T22:00:00Z&created_at=lte.2026-08-08T09:00:00Z
```

**Resultado: `[]` — 0 filas.** Antes de tomar esto como "0 auto-entregas",
se verificó si la tabla tiene datos en general (sin filtro de fecha,
`order=created_at.desc&limit=5`): también `[]`. **`delivery_events` está
vacía en todo el historial legible por anon**, no solo esta noche.

Cruzando con `docs/AUTODELIVER-BUSINESSID-FIX.md` y con la rutina activa
`Verificacion mig 106` (`docs/AUTODELIVER-106-VERIF-LOG.md`, corre cada hora
de noche desde el 16-jul), el diseño de auto-entrega vigente **no escribe en
`delivery_events`**. Desde la migración 106 el discriminador marca
`order_status_history.notes ->> 'auto' = 'true'` (`actor: "autodeliver"`) y
se audita con la RPC `autodeliver_health`. `delivery_events` parece un
diseño anterior (mig 65) que quedó sin wiring — **no es indicativo de nada,
ni a favor ni en contra del veredicto**. Se recomienda actualizar el prompt
de esta rutina para leer la fuente vigente en la próxima corrida.

Se repitió la verificación contra la fuente vigente:

```
POST /rest/v1/rpc/autodeliver_health   (turn_start_utc: 2026-08-07T21:00:00Z)
```

**Resultado: 6 filas en `auto_delivered_rows`**, todas dentro de la ventana
auditada, todas del cadete Manuel (`driver_id fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4`,
`actor: "autodeliver"`, `from: "delivering" → to: "delivered"`):

| Hora (UTC) | order_id |
|---|---|
| 23:44:50 | bc0dc70c-e37e-4556-821a-8c8080c783b3 (pedido #5299) |
| 00:46:16 | 9da175a5-0a22-4c39-9590-1e275f337452 (pedido #5314) |
| 00:51:39 | db05803f-5213-4de3-8a5d-1af4bdda4efc (pedido #5313) |
| 01:08:39 | 0e443877-30f5-4f1d-8cfa-c858896bd580 (pedido #5320) |
| 01:14:10 | b378c3e9-a279-4d50-a586-c82da8944ae3 (pedido #5312) |
| 01:54:14 | daaa385a-4133-4ac9-a515-40171f8d0371 (pedido #5335) |

(Este mismo dato ya estaba parcialmente registrado por la rutina paralela
`Verificacion mig 106` en su log — línea `2026-08-08 | DISCRIMINADOR OK |
primer auto order bc0dc70c... at 2026-08-07T23:44:50` — que solo guarda el
*primero* del día, no el conteo completo. Acá se confirma el conteo total: 6.)

## Deliveries reales de la noche

```
GET /rest/v1/orders?select=order_number,delivered_at,driver_id,delivery_address
    &delivery_type=eq.delivery&status=eq.delivered
    &delivered_at=gte.2026-08-07T22:00:00Z&delivered_at=lte.2026-08-08T09:00:00Z
```

**17 entregas en total** en la ventana:
- **Manuel** (`fb3c7d73...`): 10 entregas → **6 auto-confirmadas** (60%), 4 manuales.
- Otro cadete (`eaed1385...`): 7 entregas, 0 auto (no forma parte de esta verificación).

## Salud GPS de Manuel

```
GET /rest/v1/delivery_locations?select=created_at&driver_id=eq.fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4
    &created_at=gte.2026-08-07T22:00:00Z&created_at=lte.2026-08-08T09:00:00Z
    &order=created_at.asc&limit=2000
```

- **477 puntos** entre 2026-08-07 23:06:40Z y 2026-08-08 03:29:07Z.
- **Gap máximo entre puntos consecutivos: 1.87 min** (112s).
- **Gap promedio: 33.1s.**
- Trail **denso y sano**: muy por encima del umbral de referencia (>300
  puntos, gap máx <10 min).

## Pendiente declarado

`geocode_queue` no se intentó leer — requiere service-role, no accesible
con anon key desde esta sesión. Conteo de suspects pendiente de sesión
local.

## Veredicto

**✅ VOLVIÓ SOLA.**

Usando la fuente de verdad vigente (RPC `autodeliver_health` /
`order_status_history.notes->>'auto'`, no la tabla legacy `delivery_events`
que pedía el prompt original y que está vacía y sin wiring), hubo **6
auto-entregas confirmadas automáticamente** para Manuel durante la noche
del 7-ago, con GPS denso y sano durante todo el servicio. La hipótesis del
5-6-ago (GPS bufferizado en ráfagas rompía el evaluador) se confirma: con
GPS sano, el evaluador volvió a marcar solo. No hay evidencia de bug en
`fn_autodeliver_eval_order` — no aplica la rama de investigación.

Nota operativa: 4/10 entregas de Manuel esa noche fueron manuales (cadete
tocó "Entregado" antes de que el evaluador confirmara, o quedaron fuera de
la ventana de evaluación) — esperable y no es señal de falla, el propio
diseño contempla cierres manuales.
