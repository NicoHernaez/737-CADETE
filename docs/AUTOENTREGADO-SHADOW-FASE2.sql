-- =====================================================================================
-- AUTOENTREGADO · FASE 2 — Shadow de calibración (read-only, 0 escrituras)
-- Spec: docs/AUTOENTREGADO-GEOFENCE-SPEC.md · Lógica: database/64_autodeliver_fase1_isolated.sql
--
-- Corre la regla EN SOMBRA (fn_autodeliver_eval_order con p_shadow=true) sobre las entregas
-- históricas reales y compara el exit_at predicho contra el delivered_at manual del cadete.
-- NO escribe nada. Reutilizable cuando crezca la cobertura GPS de la flota para re-calibrar.
--
-- Resultado 2026-06-23 (era nativa ≥15-jun, 96 entregas):
--   - TASA DE FALSOS = 0.0% en TODAS las combinaciones (la geometría conservadora aguanta).
--   - Cobertura tope ~8% (mejor set D 50/150/45 = 8 de 96). Cuello de botella = GPS, no umbrales:
--       38/96 sin un punto GPS · 33/96 nunca <150m del destino (min prom 550m) · 20/96 llegaron a 50m.
--   - 47 rutas multi-pedido solapadas, 0 cross-assignment.
-- =====================================================================================

-- ── 1. Tabla comparativa de umbrales ────────────────────────────────────────────────
with combos(label, cfg) as (values
  ('A 50/150/60', '{"enter_m":50,"exit_m":150,"dwell_s":60}'::jsonb),
  ('B 40/120/90', '{"enter_m":40,"exit_m":120,"dwell_s":90}'::jsonb),
  ('C 60/200/45', '{"enter_m":60,"exit_m":200,"dwell_s":45}'::jsonb),
  ('D 50/150/45', '{"enter_m":50,"exit_m":150,"dwell_s":45}'::jsonb),
  ('E 40/150/60', '{"enter_m":40,"exit_m":150,"dwell_s":60}'::jsonb)
),
orders_n as (
  select o.id, o.delivered_at from orders o
  where o.delivery_type='delivery' and o.status='delivered'
    and o.delivered_at >= '2026-06-15' and o.delivery_lat is not null and o.delivering_at is not null
),
evald as (
  select c.label, o.delivered_at, e.r->>'decision' as decision,
         extract(epoch from ((e.r->>'exit_at')::timestamptz - o.delivered_at))/60.0 as diff_min
  from orders_n o cross join combos c
  cross join lateral (select fn_autodeliver_eval_order(o.id, false, true, c.cfg) as r) e
)
select label, count(*) total,
  count(*) filter (where decision='auto_delivered') auto,
  count(*) filter (where decision='auto_delivered' and diff_min between -30 and 15) bien,
  count(*) filter (where decision='auto_delivered' and diff_min > 15) tarde,
  count(*) filter (where decision='auto_delivered' and diff_min < -30) mal_sospech,
  count(*) filter (where decision='dudoso') dudoso,
  count(*) filter (where decision='wait') wait,
  round(100.0*count(*) filter (where decision='auto_delivered' and diff_min between -30 and 15)/count(*),1) cobertura_pct,
  coalesce(round(100.0*count(*) filter (where decision='auto_delivered' and diff_min < -30)/nullif(count(*) filter (where decision='auto_delivered'),0),1),0) tasa_falsos_pct
from evald group by label order by label;

-- ── 2. Diagnóstico de cobertura: por qué tantos no_arrival ────────────────────────────
with orders_n as (
  select o.id, o.driver_id, o.delivery_lat::float8 dlat, o.delivery_lng::float8 dlng,
         coalesce(o.delivering_at,o.confirmed_at,o.created_at) win_start, o.delivered_at
  from orders o
  where o.delivery_type='delivery' and o.status='delivered'
    and o.delivered_at >= '2026-06-15' and o.delivery_lat is not null and o.delivering_at is not null
),
mind as (
  select o.id,
    (select count(*) from delivery_locations dl where dl.driver_id=o.driver_id and dl.created_at between o.win_start and o.delivered_at + interval '5 min') pts,
    (select min(fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng)) from delivery_locations dl
       where dl.driver_id=o.driver_id and dl.created_at between o.win_start and o.delivered_at + interval '5 min' and dl.accuracy<=100) min_dist_m
  from orders_n o
)
select count(*) total,
  count(*) filter (where pts=0) sin_puntos,
  count(*) filter (where min_dist_m<=50) llego_50m,
  count(*) filter (where min_dist_m>50 and min_dist_m<=150) cerca_50_150,
  count(*) filter (where min_dist_m>150) nunca_cerca_150,
  round(avg(min_dist_m) filter (where min_dist_m is not null)) min_dist_prom
from mind;

-- ── 3. Validación asociación punto→pedido en rutas multi-pedido (debe dar 0 filas) ────
-- pares solapados mismo cadete, destinos >150m aparte, AMBOS auto_delivered (cross-assignment).
with orders_n as (
  select o.id, o.order_number, o.driver_id, o.delivery_lat::float8 dlat, o.delivery_lng::float8 dlng,
         o.delivering_at, o.delivered_at from orders o
  where o.delivery_type='delivery' and o.status='delivered'
    and o.delivered_at >= '2026-06-15' and o.delivery_lat is not null and o.delivering_at is not null
),
dec as (
  select o.id, o.order_number, o.dlat, o.dlng, o.driver_id, o.delivering_at, o.delivered_at,
         e.r->>'decision' decision, (e.r->>'exit_at')::timestamptz exit_at
  from orders_n o
  cross join lateral (select fn_autodeliver_eval_order(o.id, false, true, '{"dwell_s":45}'::jsonb) as r) e
)
select a.order_number a_ord, b.order_number b_ord,
       round(fn_haversine_m(a.dlat,a.dlng,b.dlat,b.dlng)) destinos_aparte_m, (a.exit_at=b.exit_at) mismo_exit
from dec a join dec b on a.id<b.id and a.driver_id=b.driver_id
where a.delivering_at<=b.delivered_at and b.delivering_at<=a.delivered_at
  and fn_haversine_m(a.dlat,a.dlng,b.dlat,b.dlng)>150
  and a.decision='auto_delivered' and b.decision='auto_delivered';
