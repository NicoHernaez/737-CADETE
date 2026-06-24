-- =====================================================================================
-- 75_autodeliver_telemetry_daily_snapshot.sql
-- Persistencia de la telemetría de la semana de notify_only (ver docs/AUTODELIVER-TELEMETRIA.sql).
--
-- En vez de un agente cloud (que no tiene MCP de Supabase y fallaría en silencio), la DB se
-- autorregistra con pg_cron — mismo patrón que auto-close-noche y process-geocode-queue.
--
-- READ-ONLY sobre el scope auto-entregado: la función SOLO hace SELECT sobre delivery_events y
-- orders, e INSERT únicamente en su propia tabla autodeliver_telemetry_daily. NO llama
-- fn_autodeliver_eval_order, NO toca trigger/config/marcado de pedidos.
--
-- VIGENCIA: cron diario 06:00 UTC (03:00 ART), del 25-jun al 1-jul-2026. La función tiene un
-- GUARD DE FECHA: después del 2026-07-01 07:00 UTC queda INERTE (no escribe, no pesa) aunque el
-- cron siga firmando. APAGADO EXPLÍCITO (correr cuando cerremos):
--     select cron.unschedule('autodeliver-telemetry-daily');
-- =====================================================================================

-- ── Tabla de snapshots ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS autodeliver_telemetry_daily (
  id           bigint generated always as identity primary key,
  run_at       timestamptz not null default now(),   -- momento exacto de la corrida (= corte real)
  cubre_desde  timestamptz not null,                 -- ventana cubierta: desde el snapshot anterior
  cubre_hasta  timestamptz not null,                 -- ... hasta run_at (para no confundir corte horario con dato raro)
  dia_art      date not null,                         -- fecha ART de run_at, para ordenar la serie
  q1_volumen           jsonb,
  q2_misfire_outliers  jsonb,
  q3_dudoso            jsonb,
  q4_cobertura         jsonb,
  q5_falsos_negativos  jsonb,
  q6_sweep             jsonb,
  created_at   timestamptz not null default now()
);
-- RLS: tabla de log interna; sin policies (solo service_role / pg_cron). No la lee la app.
ALTER TABLE autodeliver_telemetry_daily ENABLE ROW LEVEL SECURITY;

-- ── Función de snapshot (read-only sobre el scope; escribe solo su propia tabla) ──────
CREATE OR REPLACE FUNCTION fn_autodeliver_telemetry_snapshot()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_now   timestamptz := now();
  v_desde timestamptz;
BEGIN
  -- GUARD DE FECHA: inerte después de la ventana de telemetría (no escribe nada).
  IF v_now > '2026-07-01 07:00:00+00'::timestamptz THEN RETURN; END IF;

  v_desde := coalesce((select max(run_at) from autodeliver_telemetry_daily), v_now - interval '24 hours');

  INSERT INTO autodeliver_telemetry_daily (run_at, cubre_desde, cubre_hasta, dia_art,
    q1_volumen, q2_misfire_outliers, q3_dudoso, q4_cobertura, q5_falsos_negativos, q6_sweep)
  VALUES (
    v_now, v_desde, v_now, (v_now at time zone 'America/Argentina/Buenos_Aires')::date,

    -- Q1 volumen would_deliver/día
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       select (created_at at time zone 'America/Argentina/Buenos_Aires')::date as dia,
              count(*) as would_deliver, round(avg(dist_to_dest_m)) as dist_exit_prom_m,
              round(avg(accuracy)) as acc_prom_m, round(avg(dwell_s)) as dwell_prom_s
       from delivery_events where event_type='would_deliver' group by 1 order by 1) t),

    -- Q2 misfire OUTLIERS individuales (predicho-antes = peligro)
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       select o.order_number, o.delivery_address,
              (e.health_detail->>'exit_at')::timestamptz as predicho_marca, o.delivered_at as real_manual,
              round(extract(epoch from ((e.health_detail->>'exit_at')::timestamptz - o.delivered_at))/60.0,1) as diff_min,
              case when (e.health_detail->>'exit_at')::timestamptz < o.delivered_at then 'PREDICHO ANTES (peligro)' else 'predicho despues' end as sentido,
              (e.health_detail->>'arr_dist_m')::numeric as arr_dist_m, e.dist_to_dest_m as exit_dist_m, e.accuracy
       from delivery_events e join orders o on o.id=e.order_id
       where e.event_type='would_deliver' and o.delivered_at is not null
       order by abs(extract(epoch from ((e.health_detail->>'exit_at')::timestamptz - o.delivered_at))) desc
       limit 25) t),

    -- Q3 dudoso por reason
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       select coalesce(health_detail->>'reason','?') as reason, count(*) as n
       from delivery_events where event_type='dudoso' group by 1 order by n desc) t),

    -- Q4 cobertura por día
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

    -- Q5 falsos negativos por conservadurismo (gate Tanda 2)
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       select coalesce(health_detail->>'reason','?') as reason, count(*) as dudosos,
              count(*) filter (where (health_detail->>'arr_dist_m')::numeric <= 50) as llego_pero_dudoso,
              round(100.0*count(*) filter (where (health_detail->>'arr_dist_m')::numeric <= 50)/nullif(count(*),0),1) as pct_eran_buenas
       from delivery_events where event_type='dudoso' group by 1 order by dudosos desc) t),

    -- Q6 sweep avisos
    (select coalesce(jsonb_agg(t),'[]'::jsonb) from (
       select (created_at at time zone 'America/Argentina/Buenos_Aires')::date as dia, count(*) as avisos_sin_confirmar
       from delivery_events where event_type='aviso_sin_confirmar' group by 1 order by 1) t)
  );
END;
$fn$;

-- ── pg_cron diario 06:00 UTC = 03:00 ART (auto-inerte por el guard de fecha de la función) ──
SELECT cron.schedule('autodeliver-telemetry-daily', '0 6 * * *',
  $$select fn_autodeliver_telemetry_snapshot()$$);

-- =====================================================================================
-- LECTURA DEL DÍA 7 (versionada también en docs/AUTODELIVER-TELEMETRIA.sql como Q7):
--   select dia_art, cubre_desde, cubre_hasta,
--          q1_volumen, q2_misfire_outliers, q3_dudoso, q4_cobertura, q5_falsos_negativos, q6_sweep
--   from autodeliver_telemetry_daily order by run_at;
-- APAGADO al cerrar la semana:  select cron.unschedule('autodeliver-telemetry-daily');
-- =====================================================================================
