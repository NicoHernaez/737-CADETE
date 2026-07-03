# Dry-run cierre automático mediodía — 2026-07-03 (~15:33 ART)

Rutina programada (no interactiva). Objetivo: validar que la edge
`auto-close-shifts` (invocada con `{shift:"mediodia", dryRun:true}`)
calcula lo mismo que un cálculo independiente hecho a mano vía
PostgREST, ANTES de re-agendar el pg_cron `auto-close-mediodia` a las
15:30 ART (18:30 UTC). **No se escribió nada en la DB** — solo lecturas
(curl a la edge en modo dry-run + queries `select` anónimas por
PostgREST).

## (a) Respuesta cruda del dry-run

```json
{
  "shift": "mediodia",
  "settlementDate": "2026-07-03",
  "window": {
    "startUtc": "2026-07-03T09:00:00.000Z",
    "endUtc": "2026-07-03T18:33:32.154Z"
  },
  "dryRun": true,
  "created": [
    {
      "driver": "Manuel",
      "would_insert": {
        "driver_id": "fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4",
        "settled_by": "fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4",
        "date": "2026-07-03",
        "shift": "mediodia",
        "total_deliveries": 1,
        "cash_collected": 23500,
        "transfer_collected": 0,
        "mp_collected": 0,
        "other_collected": 0,
        "base_pay": 3500,
        "zone_bonuses": 0,
        "balance": 20000,
        "order_ids": ["58b27cf2-5889-42e6-ade7-7c0394cdf485"],
        "notes": "Cierre auto mediodia 2026-07-03"
      }
    }
  ],
  "skipped": []
}
```

## Cálculo independiente (PostgREST anon, réplica de la lógica de `supabase/functions/auto-close-shifts/index.ts`)

Ventana usada (igual a la que devolvió la edge): `2026-07-03T09:00:00.000Z`
(06:00 ART) → `2026-07-03T18:33:32.154Z` (hora de la corrida, 15:33 ART).

**Cadetes activos** (`staff` `role in (cadete,Cadete)` `is_active=true`,
todos `trip_fee=3500`): Fernando, suplente cadete, Cami, ale, Bauti, Manuel.

**Pedidos delivered en la ventana** (`delivery_type=delivery`,
`status=delivered`, `driver_id not null`, `delivered_at` dentro de la
ventana): **1 pedido**.

| id | driver | total | payment_method | delivery_zone_id | delivered_at (UTC) | delivered_at (ART) |
|---|---|---|---|---|---|---|
| `58b27cf2-...` | Manuel | 23500 | cash | `null` | 15:47:45.793 | **12:47:45** |

**Zonas activas** (para bonus): Zona 0 (-500), Zona 1 (0), Zona 2 (+500),
Zona 3 (+1000), Zona 4 (+1500) — irrelevante acá porque el único pedido
tiene `delivery_zone_id = null` (sin zona asignada → zone_bonus=0, igual
que hace el código: solo suma si `delivery_zone_id` está en el mapa).

**Settlements existentes para `date=2026-07-03`**: ninguno (`[]`) → sin
bloqueo de idempotencia para ningún cadete.

**Cálculo por cadete:**

- **Manuel**: n=1, cash=23500, transfer=0, mp=0, other=0,
  base_pay = 1 × 3500 = **3500**, zone_bonuses = **0** (zona null),
  balance = 23500 − 3500 − 0 = **20000**.
- **Fernando, suplente cadete, Cami, ale, Bauti**: 0 pedidos en la
  ventana → el código hace `continue` antes de llegar a la lógica de
  skip, así que ni se crean ni aparecen en `skipped`. Coincide con que
  el dry-run real solo lista a Manuel en `created` y `skipped=[]`.

## (b) Tabla esperado vs real

| Campo | Esperado (PostgREST) | Real (dry-run edge) | ¿Coincide? |
|---|---|---|---|
| settlementDate | 2026-07-03 | 2026-07-03 | ✅ |
| window.startUtc | 2026-07-03T09:00:00.000Z | 2026-07-03T09:00:00.000Z | ✅ |
| window.endUtc | ~2026-07-03T18:33:32Z | 2026-07-03T18:33:32.154Z | ✅ |
| created (cadetes) | [Manuel] | [Manuel] | ✅ |
| Manuel · total_deliveries | 1 | 1 | ✅ |
| Manuel · cash_collected | 23500 | 23500 | ✅ |
| Manuel · transfer_collected | 0 | 0 | ✅ |
| Manuel · mp_collected | 0 | 0 | ✅ |
| Manuel · other_collected | 0 | 0 | ✅ |
| Manuel · base_pay | 3500 | 3500 | ✅ |
| Manuel · zone_bonuses | 0 | 0 | ✅ |
| Manuel · balance | 20000 | 20000 | ✅ |
| Manuel · order_ids | [58b27cf2-...] | [58b27cf2-...] | ✅ |
| skipped | [] | [] | ✅ |

**Captura post-12:00 ART**: el único pedido de la ventana se entregó a
las **12:47:45 ART** — 47 minutos después del corte de las 12:00 que
tenía el diseño viejo (`jobid 1`, borrado en mayo, ventana `[06:00→12:00
ART]`). Con ese diseño viejo este pedido **se habría perdido** (igual
que los 37 históricos de abril-mayo). El nuevo diseño (ventana
`[06:00→ahora]`, invocado a las 15:30 ART) sí lo captura. Esto confirma
que el fix ataca la causa raíz del bug original.

## (c) VEREDICTO: **COINCIDE**

Los 12 campos comparados (ventana, cadete creado, todos los montos,
`order_ids`, `skipped`) son idénticos entre el cálculo independiente vía
PostgREST y la respuesta real del dry-run. Cero divergencias.

**Caveat de honestidad**: la muestra de hoy es chica — 1 solo pedido, 1
solo cadete, sin agregados de zona (`delivery_zone_id=null`), sin mezcla
de métodos de pago (todo cash), sin caso de idempotencia real (no había
settlements previos hoy para probar el skip). Valida la lógica de
ventana horaria y el cálculo aritmético correctamente, pero es una
prueba débil para el camino de zonas/multi-pago/skip. Sugerido: dejar
correr el cron 1-2 semanas y revisar los primeros cierres reales antes
de confiar ciegamente en balances con agregados de zona o pagos mixtos.

## (d) Autorización

Si COINCIDE: `SELECT cron.schedule('auto-close-mediodia','30 18 * * *', <net.http_post a auto-close-shifts con body {"shift":"mediodia"}>)` queda PRE-AUTORIZADO por Nico — lo aplica la próxima sesión local al leer este reporte.
