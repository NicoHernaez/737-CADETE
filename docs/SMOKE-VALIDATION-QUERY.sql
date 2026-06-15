-- =====================================================================
-- Sprint 5.8 — Validación del motor GPS Transistorsoft
-- Correr en Supabase (proyecto yfdustfjfmifvgybwinr) cuando el cadete
-- termine el smoke (caminar 5-10 min con pantalla bloqueada).
-- =====================================================================
-- driver_ids:
--   Manuel    fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4
--   Fernando  eaed1385-aafe-460e-af37-9a9b98ef5049
--   Cami      6ef0bbb3-38fe-4b81-9fc9-1f001b2ce18b
--   Anabella  5a07bc9c-81a2-4ac3-a716-8518ef406caf
-- Reemplazar :DRIVER por el driver_id del que hizo el smoke.

-- ---------------------------------------------------------------------
-- 1) Métricas del trail en los últimos 30 min (el "después")
-- ---------------------------------------------------------------------
with pts as (
  select dl.created_at, dl.accuracy, dl.speed,
         extract(epoch from (dl.created_at - lag(dl.created_at)
           over (order by dl.created_at)))/60.0 as gap_min
  from delivery_locations dl
  where dl.driver_id = 'PEGAR_DRIVER_ID'
    and dl.created_at > now() - interval '30 minutes'
)
select count(*)                            as puntos,
       round(avg(accuracy))               as accuracy_prom_m,
       round(min(accuracy))               as accuracy_mejor_m,
       round(max(gap_min)::numeric, 1)    as hueco_max_min,
       round(avg(gap_min)::numeric, 1)    as hueco_prom_min,
       count(*) filter (where gap_min > 2) as huecos_mayores_2min
from pts;

-- CRITERIO DE OK (motor nuevo):
--   puntos              >= 30 en ~15 min andando
--   hueco_max_min       <= 2     (antes: 30-40 min de hueco promedio)
--   accuracy_prom_m     2 - 15   (antes: 21-43 m)
--   huecos_mayores_2min ~ 0      con la pantalla bloqueada

-- ---------------------------------------------------------------------
-- 2) Live marker (trigger Migration 60): staff.last_location debe estar fresco
-- ---------------------------------------------------------------------
select name, last_location_lat, last_location_lng, last_location_at,
       round(extract(epoch from (now() - last_location_at))) as seg_desde_ultimo_fix
from staff
where id = 'PEGAR_DRIVER_ID';

-- ---------------------------------------------------------------------
-- 3) Telemetría del POST nativo (gps_debug). status 201 = fila insertada OK
-- ---------------------------------------------------------------------
select info->>'ev' as evento, info->>'status' as http_status,
       count(*) as n, max(created_at) as ultimo
from gps_debug
where driver_id = 'PEGAR_DRIVER_ID'
  and created_at > now() - interval '2 hours'
group by 1,2
order by ultimo desc;

-- ---------------------------------------------------------------------
-- 4) BASELINE "antes" (plugin viejo) — capturado 15-jun-2026, 48h:
--      Manuel:   49 pts · accuracy 43 m · hueco prom 39.7 min · 7 huecos >5min
--      Fernando: 48 pts · accuracy 21 m · hueco prom 31.2 min · 12 huecos >5min
--    Query para re-capturar el baseline de cualquier cadete:
-- ---------------------------------------------------------------------
with pts as (
  select s.name, dl.created_at, dl.accuracy,
         extract(epoch from (dl.created_at - lag(dl.created_at)
           over (partition by dl.driver_id order by dl.created_at)))/60.0 as gap_min
  from delivery_locations dl
  join staff s on s.id = dl.driver_id
  where dl.created_at > now() - interval '48 hours'
)
select name, count(*) as puntos, round(avg(accuracy)) as accuracy_prom_m,
       round(avg(gap_min)::numeric,1) as hueco_prom_min,
       count(*) filter (where gap_min > 5) as huecos_mayores_5min
from pts group by name order by puntos desc;
