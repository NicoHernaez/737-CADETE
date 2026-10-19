# Evaluación de cadetes: pines mal tomados y autoentregas flojas (2026-10-18)

Pedido de Nico: tras potenciar la "sesión ruta", los pines de destino salen mal y las autoentregas no andan bien. Esto es lo que se encontró en producción (Supabase `yfdustfjfmifvgybwinr`), período 8–18 oct 2026.

**Alcance:** solo datos (SQL de lectura). NO se leyó el código de Cadete ni se tocó nada. Todo lo que dice "causa" es hipótesis a verificar leyendo el código. Cadetes: Manuel (`fb3c7d73`, J7 SM-G610M, app v210/v211) y Fernando (`eaed1385`, SM-A035M, v210).

## Resumen

1. Las rutas (`delivery_routes`) funcionan: 66 rutas, todas cerraron con `end_reason=delivered`, ninguna reabierta. La sesión ruta no se ve rota.
2. La tasa de autoentrega ronda el 50 % y depende del día. Las pérdidas vienen de tres causas: GPS mudo, pines corridos, pasadas a 50–120 m del pin.
3. Hay un cambio de comportamiento a investigar: `dist_to_dest_m` al disparar el auto subió de 62 m (10-oct) a 213 m (18-oct).

## Autoentregas por día

Fuente: `orders` (delivery, delivered) cruzado con `delivery_events` (`auto_delivered`).

| Día | Autos / entregas | Notas |
|---|---|---|
| 10-oct | 10/14 | |
| 11-oct | 10/17 | |
| 13-oct | 4/8 | |
| 14-oct | **0/10** | Manuel con ~0 pings en las rutas |
| 15-oct | 4/13 | mediodía sin pings; 3 pedidos con pin a 1,5–2 km |
| 16-oct | 9/20 | Fernando 3/8 (3 `would_deliver` sin auto) |
| 17-oct | 14/20 | |
| 18-oct | 10/13 | |

## Hallazgo 1: pines corridos (el "toma mal las direcciones")

Distancia mínima entre los pings del cadete durante la ruta y `orders.delivery_lat/lng`:

| Pedido | Dirección | min. al pin | Fuente del pin |
|---|---|---|---|
| 8533 | 9bis Entre 112 Y 114 Numero 671 | ~1.966 m | null (geocoder) |
| 8563 | Calle 9bis Número: 671 entre 112 y 114 | ~1.938 m | null |
| 8532 | Calle 9 Num 551 Oeste | ~1.650 m | null |
| 8618 | Calle 116 Entre 1 Y 5 | 309 m | null |
| 8497 | Calle 109 125 aprox, entre 4 Y 4bis | 296 m | null |
| 8564 | Calle 35 N°2226 | ~2.004 m, pero solo 1 ping: no concluyente | null |
| 8567 | calle 25 esq 40 comisaria 4ta | ~1.453 m, solo 1 ping: no concluyente | manual_pin |

- 8533 y 8563 son la misma dirección y comparten pin (-35.6698040, -63.7724689): el pin sigue mal y nadie lo corrigió. "veces" de esa dirección en `orders`: 5.
- Casi todos los pines tienen `delivery_geocode_source = null` (solo unos pocos son `manual_pin`/`history`). No se sabe qué geocoder los puso.

A verificar en el código: de dónde sale el pin cuando el cliente escribe "9bis 671 entre 112 y 114" (normalización de calles `bis`, `Oeste`, `entre X y Y`, `esq`) y por qué `vespa-pin-learn` no lo corrige (descarta lo que está a más de 400 m, ver `project_session_20260911`).

## Hallazgo 2: GPS mudo (la causa más grande de autos perdidos)

Pedidos entregados sin ningún ping en la ruta (`pings=0`), todos de Manuel:

- 14-oct: 8504, 8507, 8509, 8513, 8517, 8520, 8522, 8525
- 15-oct: 8536, 8537, 8538
- 16-oct: 8570, 8571, 8575

Total de pings de Manuel por día: 11-oct 18, 12-oct 44, 13-oct 241, 14-oct 189, 15-oct 728, 16-oct 379, 17-oct 484, 18-oct 643. Los días con 0 autos o pocos autos coinciden con los días de pocos pings.

Hipótesis: teléfono (J7) mudo en segundo plano. Está documentado en `reference_gps_motor_nativo` y `project_session_20260619`. No es un problema de pings con baja precisión: `accuracy` mediana 15 m, ninguno > 100 m.

## Hallazgo 3: pasadas a 50–120 m sin disparar

El umbral de entrada es `enter=50 m`. Estas entregas con GPS sano pasaron cerca pero no entraron:

| Pedido | min. al pin |
|---|---|
| 8792 | 121 m |
| 8699 | 94 m |
| 8663 | 91 m |
| 8554 | 58 m |
| 8586 | 56 m |
| 8788 | 53 m |
| 8601 | 52 m |

Tanto puede ser pin apenas corrido como entrega desde la vereda de enfrente. Distinguirlo requiere ver los pines.

## Hallazgo 4 (a investigar en el código): el auto dispara tarde

Para los `auto_delivered` de la semana:

- Tiempo desde `orders.arrived_at` hasta el evento: mediana 1,4 min, promedio 1,7, máximo 5,2 (n=41).
- Pero `dist_to_dest_m` (distancia al disparar) subió: 10-oct 62 m, 11-oct 218 m (máx 895), 13-oct 236 m, 16-oct 174 m, 17-oct 163 m, 18-oct 213 m (máx 495).
- `arr_dist_m` (distancia al llegar) se mantiene en ~20–30 m. O sea, el cadete llega bien y el auto se marca cuando ya se alejó 150–500 m.

Pedidos de ejemplo con dist > 250 m: 8799 (328 m), 8772 (259), 8776 (301), 8775 (495), 8738 (296), 8728 (356), 8711 (269), 8689 (260), 8679 (308), 8638 (293), 8626 (308), 8612 (403), 8600 (262). Todos con `decided_by=eval`, dwell 62–312 s.

Pregunta para el código: ¿el evento `dwell_gap` dispara al detectar la salida (gap de pings) en lugar de al cumplirse la permanencia dentro del radio? Eso explicaría la distancia creciente y el desfase del momento. Ver `AUTOENTREGADO-GEOFENCE-SPEC.md` en esta carpeta.

## Otros

- Fernando mandó 8.121 pings el 17-oct, mayormente de día, con el teléfono casi quieto y `route_id` nulo (también 100 % de los pings de Fernando el 12–15-oct). Es tráfico/batería sin valor, no afecta entregas. Revisar si la app publica con la cadencia de ruta cuando no hay ruta.
- 5 pedidos deshechos a mano (`human_undo`) en el período (10-, 11-, 14-, 17-oct x2). Ninguno parece un auto equivocado, no se miró en detalle.
- Eventos `dudoso` con `gps_healthy=false`: 1–4 por día. `aviso_sin_confirmar` del sweep: 1–5 por día.

## Consultas para reproducir

Tablas: `orders`, `delivery_events` (`event_type`, `dist_to_dest_m`, `arr_dist_m`, `dwell_s`, `decided_by`), `delivery_locations` (`recorded_at`, `accuracy`, `route_id`), `delivery_routes`, `gps_debug`, `staff` (`name`).

Distancia mínima de pings a pin, por pedido (aprox. plana, 111.320 m/grado, lng × 0,814 para la latitud de General Pico):

```sql
select o.order_number, o.delivery_address,
  (select count(*) from delivery_locations d
    where d.driver_id=o.driver_id and d.recorded_at between o.delivering_at and o.delivered_at) pings,
  (select round(min(111320*sqrt(power(d.latitude-o.delivery_lat,2)+power((d.longitude-o.delivery_lng)*0.814,2))))
    from delivery_locations d
    where d.driver_id=o.driver_id and d.recorded_at between o.delivering_at and o.delivered_at+interval '2 minutes') min_m
from orders o
where o.delivery_type='delivery' and o.status='delivered' and o.delivered_at>now()-interval '6 days';
```

Autos por día y distancia al disparar:

```sql
select (e.created_at at time zone 'America/Argentina/Buenos_Aires')::date dia, s.name,
  count(*) autos, round(avg(e.dist_to_dest_m)) dist_prom, round(avg(e.arr_dist_m)) arr_prom
from delivery_events e left join staff s on s.id=e.driver_id
where e.event_type='auto_delivered' group by 1,2 order by 1 desc;
```

## Pendientes sugeridos (en este orden)

1. Corregir a mano los pines de 9bis 671 (entre 112 y 114), Calle 9 551 Oeste, y revisar 116 entre 1 y 5 y 109 125.
2. Leer el código de disparo del auto y confirmar o descartar el Hallazgo 4.
3. Revisar el origen del pin y la normalización de direcciones (Hallazgo 1).
4. GPS mudo de Manuel: se resuelve en el teléfono (batería/ubicación), no reinstalar (resetea permisos, ver `reference_wizard_key_reset_v94`).
5. Cadencia de pings sin ruta en Fernando.
