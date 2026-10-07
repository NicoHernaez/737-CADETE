-- Modo Reparto (v202) · MEDICIÓN antes/después — SOLO LECTURA (SELECT). Proyecto yfdustfjfmifvgybwinr.
-- Unidad comparable = VIAJE DE ENTREGA de un pedido: [delivering_at, delivered_at] (existe antes y después de R-1).
-- Editar params: cadete, dos períodos con los MISMOS días de semana y la MISMA franja horaria (ART).
-- Métricas del pedido de Nico: puntos válidos/min · accuracy p50/p90 · hueco máximo · cobertura de la entrega ·
-- batería %/h · distancia RAW vs FILTRADA (la CLEAN completa con picos/parados es tools/reparto-analisis.mjs) ·
-- auto-entregas confirmadas / dudosas · puntos subidos tarde (cola offline) · modo reparto efectivamente activo.
with params as (
  select 'Fernando'::text as cadete,
         timestamptz '2026-09-23 00:00-03' as antes_desde, timestamptz '2026-10-07 00:00-03' as antes_hasta,
         timestamptz '2026-10-08 00:00-03' as desp_desde,  timestamptz '2026-10-22 00:00-03' as desp_hasta,
         20 as hora_desde, 24 as hora_hasta          -- franja ART [desde, hasta)
),
drv as (select s.id from staff s, params p where s.name = p.cadete and s.business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'),
viajes as (
  select o.id, o.order_number, o.delivering_at, o.delivered_at, o.delivery_lat::float8 dlat, o.delivery_lng::float8 dlng,
         case when o.delivering_at >= p.desp_desde then 'despues' else 'antes' end as periodo
    from orders o, params p
   where o.driver_id = (select id from drv) and o.delivery_type = 'delivery' and o.status = 'delivered'
     and o.delivering_at is not null and o.delivered_at > o.delivering_at
     and o.delivered_at - o.delivering_at < interval '2 hours'
     and ((o.delivering_at >= p.antes_desde and o.delivering_at < p.antes_hasta) or (o.delivering_at >= p.desp_desde and o.delivering_at < p.desp_hasta))
     and extract(hour from o.delivering_at at time zone 'America/Argentina/Buenos_Aires') >= p.hora_desde
     and extract(hour from o.delivering_at at time zone 'America/Argentina/Buenos_Aires') <  p.hora_hasta
),
pts as (
  select v.id vid, coalesce(l.recorded_at, l.created_at) t, l.created_at c, l.latitude::float8 lat, l.longitude::float8 lng,
         l.accuracy::float8 acc, l.battery_level bat
    from viajes v join delivery_locations l
      on l.driver_id = (select id from drv)
     and coalesce(l.recorded_at, l.created_at) between v.delivering_at and v.delivered_at
),
-- válidos = sin duplicado (mismo segundo y ≤3 m) y accuracy ≤ 65 m (reglas R1+R2 de lib/gps-track.js)
pts2 as (
  select *, lag(t) over w pt, lag(lat) over w plat, lag(lng) over w plng from pts window w as (partition by vid order by t)
),
pts3 as (
  select *, (pt is not null and t - pt <= interval '5 s' and fn_haversine_m(lat, lng, plat, plng) <= 3) as dup from pts2
),
val as (select * from pts3 where not dup and coalesce(acc, 0) <= 65),
val2 as (select *, lag(t) over w pt2, lag(lat) over w plat2, lag(lng) over w plng2 from val window w as (partition by vid order by t)),
por_viaje as (
  select v.id, v.periodo, v.order_number,
         extract(epoch from v.delivered_at - v.delivering_at) / 60.0 as minutos,
         (select count(*) from pts x where x.vid = v.id) as raw_pts,
         (select count(*) from val x where x.vid = v.id) as val_pts,
         (select percentile_cont(0.5) within group (order by acc) from pts x where x.vid = v.id) as acc_p50,
         (select percentile_cont(0.9) within group (order by acc) from pts x where x.vid = v.id) as acc_p90,
         (select max(g) from (
             select extract(epoch from t - lag(t, 1, v.delivering_at) over (order by t)) g from pts x where x.vid = v.id
             union all select extract(epoch from v.delivered_at - coalesce((select max(t) from pts x where x.vid = v.id), v.delivering_at))
          ) z) as hueco_max_s,
         (select count(*) from pts x where x.vid = v.id and fn_haversine_m(x.lat, x.lng, v.dlat, v.dlng) <= 50) as pts_puerta,
         (select coalesce(sum(fn_haversine_m(lat, lng, plat, plng)), 0) from pts2 x where x.vid = v.id and plat is not null) as dist_raw_m,
         (select coalesce(sum(fn_haversine_m(lat, lng, plat2, plng2)), 0) from val2 x where x.vid = v.id and plat2 is not null
             and fn_haversine_m(lat, lng, plat2, plng2) / greatest(extract(epoch from t - pt2), 1) <= 25) as dist_filtrada_m,
         (select (max(bat) - min(bat)) from pts x where x.vid = v.id and bat is not null) as bat_caida,
         (select count(*) from pts x where x.vid = v.id and x.c - x.t > interval '120 s') as subidos_tarde,
         exists (select 1 from delivery_events e where e.order_id = v.id and e.event_type = 'auto_delivered') as auto,
         exists (select 1 from delivery_events e where e.order_id = v.id and e.event_type = 'dudoso') as dudoso,
         exists (select 1 from gps_debug g where g.driver_id = (select id from drv) and g.info->>'ev' = 'reparto_mode'
                  and (g.info->>'on')::boolean and g.created_at between v.delivering_at - interval '2 hours' and v.delivered_at) as reparto_on
    from viajes v
)
select periodo,
       count(*)                                                    as viajes,
       round((sum(val_pts) / nullif(sum(minutos), 0))::numeric, 2)            as validos_por_min,
       round(avg(acc_p50)::numeric, 1)                             as acc_p50_m,
       round(avg(acc_p90)::numeric, 1)                             as acc_p90_m,
       round(percentile_cont(0.5) within group (order by hueco_max_s)::numeric) as hueco_max_mediana_s,
       round(percentile_cont(0.9) within group (order by hueco_max_s)::numeric) as hueco_max_p90_s,
       round(100.0 * avg((pts_puerta >= 3)::int), 1)               as pct_cobertura_puerta_3pts,
       round((sum(bat_caida) / nullif(sum(minutos) / 60.0, 0))::numeric, 1)   as bateria_pct_por_hora,
       round(sum(dist_raw_m))                                      as dist_raw_m,
       round(sum(dist_filtrada_m))                                 as dist_filtrada_m,
       round((100.0 * (1 - sum(dist_filtrada_m) / nullif(sum(dist_raw_m), 0)))::numeric, 1) as pct_distancia_espuria,
       sum(auto::int)                                              as auto_confirmadas,
       sum(dudoso::int)                                            as dudosas,
       round(100.0 * avg(auto::int), 1)                            as pct_auto,
       sum(subidos_tarde)                                          as pts_subidos_tarde,
       sum(reparto_on::int)                                        as viajes_con_reparto_on
  from por_viaje group by periodo order by periodo;
