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
--   La calidad de esta semana depende de que el cadete tenga la app ABIERTA y posteando GPS. Las
--   updates de la web entran solas al reabrir (la app carga Vercel en vivo — NO requiere reinstalar).
--   Si el GPS está MUDO (app cerrada / permisos de background sin dar / equipo no soportado tipo TCL),
--   would_deliver se loguea pobre y la data viene ENSUCIADA por el frente GPS (pregunta 2), NO por la
--   feature. Eso NO se arregla por software acá: es uso/permisos en la calle.
--
-- 🔴 VERSIONES DE LA MÉTRICA Q2 (exit_dist_m) — LEER ANTES DE INTERPRETAR:
--   · v1 (hasta mig 85 incl., snapshots 25-jun → 1-jul): exit_dist_m = delivery_events.dist_to_dest_m
--     = distancia AL MOMENTO DEL SWEEP (cada 2 min), NO al exit real. ROTA para outliers: #3403 dio
--     3542m cuando el track prueba entrega a 6m del pin; #3387 dio 762m por un gap de GPS de 2 min.
--     LAS LECTURAS HISTÓRICAS SON v1 → los "outliers graves" de esa era NO son evidencia de misfire.
--   · v2 (mig 86, 2-jul): exit_dist_m = distancia del PRIMER fix del driver posterior al exit_at
--     (cap +10 min; sin fix → NULL honesto). El crudo v1 queda como exit_dist_event_m_v1. Cada fila
--     lleva metrica='v2'. Q2/Q3/Q5 filtran eventos >= 2026-07-02 12:00 UTC (antes eran acumulativas).
--
-- 🎯 GATE (dale de Nico 2026-07-02): SEMANA LIMPIA 2026-07-03 → 2026-07-10
--   (métrica v2 + Manuel fijo en J7 + headers x-app/claim). El cron nightly vuelve a escribir hasta
--   el 10-jul 07:00 UTC. LECTURA EL 10-JUL → se re-abre la conversación de graduación del
--   notify_only con datos confiables. Hasta entonces notify_only SIGUE ON.
--
-- 📋 INSUMO PARA EL GATE DEL 10-JUL — observación de campo de Nico (noche 2/3-jul):
--   Los casos BLOQUEADOS de las afueras esa noche (#3570 dudoso S2_hueco_gps y #3573
--   aviso no_arrival) LLEGARON BIEN al pin según observación visual directa de Nico.
--   Refuerza la lectura de la telemetría: son FALSOS NEGATIVOS CONSERVADORES (el motor
--   se abstiene por salud GPS), no ceguera del motor — arr_dist 31,2m en #3570.
--   Candidatos a RECALIBRACIÓN el 10-jul, con la semana completa de datos v2:
--     · max_gap_s: el umbral 180s bloqueó #3570 por 7 segundos de exceso (gap 187s).
--     · el caso no_arrival en zonas de señal débil (afueras).
--   ⛔ NO tocar umbrales hasta el gate — la semana limpia se mide con la config actual.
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
