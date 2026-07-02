-- ============================================================
-- Migration 86 — Telemetría auto-entregado: MÉTRICA v2 + semana limpia
-- ============================================================
-- POR QUÉ (hallazgo 2-jul, auditoría de los 3 "outliers graves" de Q2):
--   La métrica v1 de exit_dist_m usaba delivery_events.dist_to_dest_m =
--   distancia AL MOMENTO DE CREAR EL EVENTO (el sweep corre cada 2 min),
--   NO al exit real. Caso probado: #3403 mostró exit_dist=3542m cuando el
--   track demuestra entrega A 6 METROS del pin (la distancia sampleada era
--   la posición del cadete media hora antes, en otro reparto). #3387 ídem
--   (gap de GPS de 2 min infló el valor). TODAS las lecturas históricas
--   (snapshots 25-jun → 1-jul) son v1 = exit_dist NO confiable.
--
-- QUÉ CAMBIA (v2):
--   1. exit_dist_m = distancia del PRIMER fix GPS del driver posterior al
--      exit_at del evento (cap +10 min; sin fix en esa ventana → NULL,
--      honesto — no inventamos un sample de otro momento).
--   2. Se conserva el valor crudo v1 como exit_dist_event_m_v1 (comparación).
--   3. Cada fila Q2 lleva metrica='v2'.
--   4. Q2/Q3/Q5 filtran eventos >= 2026-07-02 12:00 UTC (antes eran
--      ACUMULATIVAS sin fecha → cada snapshot repetía todo lo viejo).
--   5. Guard re-armado: la fn vuelve a escribir hasta 2026-07-10 07:00 UTC.
--
-- 🎯 GATE REGISTRADO (dale de Nico 2-jul): SEMANA DE TELEMETRÍA LIMPIA
--    2026-07-03 → 2026-07-10 (métrica v2 + Manuel fijo en J7 + headers
--    x-app/claim). Lectura el 10-jul → se RE-ABRE la conversación de
--    graduación del notify_only con datos confiables. Hasta entonces
--    notify_only SIGUE ON.
--
-- ROLLBACK: re-aplicar el CREATE OR REPLACE de la migración 75 (v1) —
--   database/75_autodeliver_telemetry_daily_snapshot.sql.
-- ============================================================

CREATE OR REPLACE FUNCTION fn_autodeliver_telemetry_snapshot() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_now   timestamptz := now();
  v_desde timestamptz;
  v_ventana_v2 timestamptz := '2026-07-02 12:00:00+00'::timestamptz; -- arranque semana limpia
BEGIN
  -- v2: ventana re-armada para la semana limpia 3-jul → 10-jul (gate de graduación)
  IF v_now > '2026-07-10 07:00:00+00'::timestamptz THEN RETURN; END IF;

  v_desde := coalesce((select max(run_at) from autodeliver_telemetry_daily), v_now - interval '24 hours');

  INSERT INTO autodeliver_telemetry_daily (run_at, cubre_desde, cubre_hasta, dia_art,
    q1_volumen, q2_misfire_outliers, q3_dudoso, q4_cobertura, q5_falsos_negativos, q6_sweep)
  VALUES (
    v_now, v_desde, v_now, (v_now at time zone 'America/Argentina/Buenos_Aires')::date,

    -- Q1 · volumen por día (sin cambios)
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       select (created_at at time zone 'America/Argentina/Buenos_Aires')::date as dia,
              count(*) as would_deliver, round(avg(dist_to_dest_m)) as dist_exit_prom_m,
              round(avg(accuracy)) as acc_prom_m, round(avg(dwell_s)) as dwell_prom_s
       from delivery_events where event_type='would_deliver' group by 1 order by 1) t),

    -- Q2 · misfire/outliers — MÉTRICA v2:
    --   exit_dist_m = distancia del primer fix del driver DESPUÉS del exit_at (cap 10 min).
    --   v1 (dist_to_dest_m del evento = posición al momento del sweep) queda como
    --   exit_dist_event_m_v1 para comparar. Solo eventos de la semana limpia.
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       select 'v2' as metrica, o.order_number, o.delivery_address,
              (e.health_detail->>'exit_at')::timestamptz as predicho_marca, o.delivered_at as real_manual,
              round(extract(epoch from ((e.health_detail->>'exit_at')::timestamptz - o.delivered_at))/60.0,1) as diff_min,
              case when (e.health_detail->>'exit_at')::timestamptz < o.delivered_at then 'PREDICHO ANTES (peligro)' else 'predicho despues' end as sentido,
              (e.health_detail->>'arr_dist_m')::numeric as arr_dist_m,
              (select round((2*6371000*asin(sqrt(
                   power(sin(radians((dl.latitude::float - o.delivery_lat::float)/2)),2)
                   + cos(radians(dl.latitude::float))*cos(radians(o.delivery_lat::float))
                   * power(sin(radians((dl.longitude::float - o.delivery_lng::float)/2)),2))))::numeric, 1)
               from delivery_locations dl
               where dl.driver_id = o.driver_id
                 and o.delivery_lat is not null and o.delivery_lng is not null
                 and dl.created_at >= (e.health_detail->>'exit_at')::timestamptz
                 and dl.created_at <= (e.health_detail->>'exit_at')::timestamptz + interval '10 minutes'
               order by dl.created_at asc limit 1) as exit_dist_m,
              e.dist_to_dest_m as exit_dist_event_m_v1, e.accuracy
       from delivery_events e join orders o on o.id=e.order_id
       where e.event_type='would_deliver' and o.delivered_at is not null
         and e.created_at >= v_ventana_v2
       order by abs(extract(epoch from ((e.health_detail->>'exit_at')::timestamptz - o.delivered_at))) desc
       limit 25) t),

    -- Q3 · dudosos (v2: solo semana limpia)
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       select coalesce(health_detail->>'reason','?') as reason, count(*) as n
       from delivery_events where event_type='dudoso' and created_at >= v_ventana_v2
       group by 1 order by n desc) t),

    -- Q4 · cobertura (sin cambios — ya era por día, últimos 8)
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       with entregas as (
         select (delivered_at at time zone 'America/Argentina/Buenos_Aires')::date dia, count(*) total
         from orders where delivery_type='delivery' and status='delivered' and delivered_at >= now() - interval '8 days' group by 1),
       wd as (
         select (created_at at time zone 'America/Argentina/Buenos_Aires')::date dia, count(*) would_deliver
         from delivery_events where event_type='would_deliver' group by 1)
       select e.dia, e.total as entregas, coalesce(w.would_deliver,0) as would_deliver,
              round(100.0*coalesce(w.would_deliver,0)/nullif(e.total,0),1) as cobertura_pct
       from entregas e left join wd w on w.dia=e.dia order by e.dia) t),

    -- Q5 · falsos negativos (v2: solo semana limpia)
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       select coalesce(health_detail->>'reason','?') as reason, count(*) as dudosos,
              count(*) filter (where (health_detail->>'arr_dist_m')::numeric <= 50) as llego_pero_dudoso,
              round(100.0*count(*) filter (where (health_detail->>'arr_dist_m')::numeric <= 50)/nullif(count(*),0),1) as pct_eran_buenas
       from delivery_events where event_type='dudoso' and created_at >= v_ventana_v2
       group by 1 order by dudosos desc) t),

    -- Q6 · avisos sin confirmar (sin cambios)
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       select (created_at at time zone 'America/Argentina/Buenos_Aires')::date as dia, count(*) as avisos_sin_confirmar
       from delivery_events where event_type='aviso_sin_confirmar' group by 1 order by 1) t)
  );
END;
$$;
