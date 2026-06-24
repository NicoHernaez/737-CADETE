-- =====================================================================================
-- AUTODELIVER · TELEMETRÍA de la semana de notify_only (ver docs/AUTODELIVER-BUSINESSID-FIX.md)
--
-- Estado al arrancar (2026-06-24): business_config d162fbc2 = enabled:true, notify_only:true.
-- El eval loguea would_deliver/dudoso, NO marca. Estas queries leen esa telemetría.
--
-- CRITERIO DE GRADUACIÓN (fijado ANTES de prender, decisión de Nico):
--   - Mínimo 1 semana de notify_only (cubre fin de semana = otro patrón de tráfico).
--   - Misfire de OUTLIERS = CERO casos graves (no "promedio bajo"). Un solo pedido marcado con
--     el cadete a 3 cuadras destruye la confianza. El juez es Q2, por evento, no agregado.
--   - Q5 (falsos negativos) decide si Tanda 2 (fix-time) es BLOQUEANTE: si manda un % alto de
--     entregas buenas a dudoso, no automatiza nada aunque el misfire sea 0.
--
-- ⚠️ ADVERTENCIA QUE ATA LOS DOS FRENTES (GPS background ↔ telemetría):
--   La calidad de esta semana depende de GPS SANO en repartos reales. Si los cadetes están en APK
--   vieja o con background mudo, would_deliver se loguea pobre y la data del día 7 viene ENSUCIADA
--   por el frente GPS (pregunta 2), NO por la feature. Con GPS intermitente NO se puede separar
--   "feature conservadora" de "GPS malo".
--   → Acción ideal esta misma semana (FÍSICA, de Nico — NO por software): poner a Manuel o Fernando
--     en la build CONFIRMADA (v88+, clean install, whitelisting reconfirmado) para que la corrida de
--     calle de pregunta 2 corra EN PARALELO y alimente telemetría sana. Mata dos pájaros: cierra
--     pregunta 2 y le da GPS limpio al auto-entregado.
-- =====================================================================================

-- ── Q1 · VOLUMEN: would_deliver por día ──────────────────────────────────────────────
select (created_at at time zone 'America/Argentina/Buenos_Aires')::date as dia,
       count(*) as would_deliver,
       round(avg(dist_to_dest_m)) as dist_exit_prom_m,
       round(avg(accuracy))       as acc_prom_m,
       round(avg(dwell_s))        as dwell_prom_s
from delivery_events
where event_type = 'would_deliver'
group by 1 order by 1 desc;

-- ── Q2 · MISFIRE OUTLIERS (AJUSTE 1): los peores casos UNO POR UNO, ambas direcciones ─
-- diff_min = exit_at predicho (cuándo el sistema HABRÍA marcado) - delivered_at manual real.
--   diff_min << 0  -> PELIGRO: habría marcado MUCHO antes que el real (cadete todavía en ruta).
--   diff_min >> 0  -> habría marcado tarde (menos grave, pero ruido).
-- El daño es por EVENTO. Mirar cada fila, NO el promedio. Cualquier diff_min muy negativo = grave.
select o.order_number,
       o.delivery_address,
       (e.health_detail->>'exit_at')::timestamptz                                            as predicho_marca,
       o.delivered_at                                                                        as real_manual,
       round(extract(epoch from ((e.health_detail->>'exit_at')::timestamptz - o.delivered_at))/60.0, 1) as diff_min,
       case when (e.health_detail->>'exit_at')::timestamptz < o.delivered_at then 'PREDICHO ANTES (peligro)'
            else 'predicho despues' end                                                      as sentido,
       (e.health_detail->>'arr_dist_m')::numeric as arr_dist_m,
       e.dist_to_dest_m as exit_dist_m, e.accuracy
from delivery_events e
join orders o on o.id = e.order_id
where e.event_type = 'would_deliver' and o.delivered_at is not null
order by abs(extract(epoch from ((e.health_detail->>'exit_at')::timestamptz - o.delivered_at))) desc
limit 25;

-- ── Q3 · DUDOSO: distribución de reasons (S1-S5) ─────────────────────────────────────
select coalesce(health_detail->>'reason','?') as reason, count(*) as n
from delivery_events
where event_type = 'dudoso'
group by 1 order by n desc;

-- ── Q4 · COBERTURA: would_deliver / entregas totales por día ─────────────────────────
with entregas as (
  select (delivered_at at time zone 'America/Argentina/Buenos_Aires')::date dia, count(*) total
  from orders
  where delivery_type='delivery' and status='delivered' and delivered_at >= now() - interval '8 days'
  group by 1
),
wd as (
  select (created_at at time zone 'America/Argentina/Buenos_Aires')::date dia, count(*) would_deliver
  from delivery_events where event_type='would_deliver' group by 1
)
select e.dia, e.total as entregas, coalesce(w.would_deliver,0) as would_deliver,
       round(100.0*coalesce(w.would_deliver,0)/nullif(e.total,0),1) as cobertura_pct
from entregas e left join wd w on w.dia=e.dia
order by e.dia desc;

-- ── Q5 · FALSOS NEGATIVOS por conservadurismo (AJUSTE 2 — decide si Tanda 2 es bloqueante) ─
-- De lo que el eval mandó a 'dudoso', ¿cuántas eran entregas BUENAS (el cadete SÍ llegó al
-- destino: arr_dist <= 50m) que el flush/created_at ensució? Si este % es alto, la feature no
-- automatiza aunque tenga 0 misfire: el cadete confirma a mano igual. ESTE número gatea fix-time.
select coalesce(health_detail->>'reason','?') as reason,
       count(*) as dudosos,
       count(*) filter (where (health_detail->>'arr_dist_m')::numeric <= 50) as llego_pero_dudoso,
       round(100.0*count(*) filter (where (health_detail->>'arr_dist_m')::numeric <= 50)/nullif(count(*),0),1) as pct_eran_buenas
from delivery_events
where event_type = 'dudoso'
group by 1 order by dudosos desc;
-- Lectura: 'llego_pero_dudoso' alto en S2_hueco_gps = exactamente el daño del flush (caso #3223:
-- llegó a 28m, lo mató el hueco de 18min por created_at). Eso es lo que Tanda 2 (fix-time) recupera.

-- ── Q6 · SWEEP: avisos de pedidos que quedaron sin confirmar ─────────────────────────
select (created_at at time zone 'America/Argentina/Buenos_Aires')::date as dia, count(*) as avisos_sin_confirmar
from delivery_events
where event_type = 'aviso_sin_confirmar'
group by 1 order by 1 desc;

-- ── Q7 · DÍA 7: leer la SERIE COMPLETA persistida por pg_cron (migración 75) ─────────
-- Cada fila es un snapshot diario (03:00 ART). cubre_desde/cubre_hasta marcan la ventana real
-- de cada corrida -> un número raro se distingue de un artefacto del corte horario. La curva
-- (Q1/Q4/Q6 por día + crecimiento de Q2/Q3/Q5) muestra la forma, no una foto acumulada.
select dia_art, cubre_desde, cubre_hasta,
       q1_volumen, q2_misfire_outliers, q3_dudoso, q4_cobertura, q5_falsos_negativos, q6_sweep
from autodeliver_telemetry_daily
order by run_at;
-- Apagar el cron al cerrar la semana:  select cron.unschedule('autodeliver-telemetry-daily');
