-- =====================================================
-- Sprint 1.6 — Backfill geocode_queue (one-shot)
-- =====================================================
-- Encola los pedidos delivery de los ultimos 30 dias que no tienen
-- delivery_zone_id, para que la edge process-geocode-queue los
-- complete cuando se active el cron en Sprint 1.7.
--
-- Diagnostico previo (corrido al 2026-05-21 19:30 UTC):
--   - 113 pedidos elegibles
--   - 53 cache hit (~47%, gratis e instantaneo)
--   - 1 cache miss conocido (no reintenta Google)
--   - 59 sin cache (van a Google, ~$0.30 USD total)
-- A 10 filas/ciclo cada minuto, drenan en ~12 min con cron activo.
--
-- IDEMPOTENTE: ON CONFLICT DO NOTHING sobre el partial unique
-- index (order_id WHERE status IN pending/processing). Re-ejecutar
-- es seguro, solo encola nuevos pedidos no procesados.
--
-- IMPORTANTE: este script NO activa el cron. La activacion vive en
-- Sprint 1.7. Antes del INSERT verificar que el cron sigue paused.
--
-- ¿Por que esta en scripts/ y no en migrations/?
-- - Esto es DML, no DDL. Un proyecto nuevo (clon, fork) no tiene
--   los 113 pedidos a backfillear -> re-correr seria no-op pero
--   romperia la logica de "una migration siempre tiene efecto".
-- - migrations/ es schema reproducible; scripts/ son operaciones
--   one-shot que dependen del estado de los datos.
-- =====================================================

-- ----- PASO 1: snapshot pre-backfill -----
-- Devuelve 1 row con: pedidos_elegibles, queue_size_antes,
-- cron_pausado.
SELECT
  (SELECT COUNT(*) FROM orders
    WHERE delivery_type = 'delivery'
      AND delivery_zone_id IS NULL
      AND delivery_address IS NOT NULL
      AND TRIM(delivery_address) != ''
      AND created_at > now() - interval '30 days'
  ) AS pedidos_elegibles,
  (SELECT COUNT(*) FROM geocode_queue) AS queue_size_antes,
  (SELECT NOT active FROM cron.job WHERE jobname = 'process-geocode-queue'
  ) AS cron_pausado;

-- ----- PASO 2: encolar -----
-- RETURNING para ver cuantas filas se insertaron (las que ya
-- tenian entrada activa en la queue se ignoran via ON CONFLICT).
INSERT INTO geocode_queue (order_id, address)
SELECT id, TRIM(delivery_address)
FROM orders
WHERE delivery_type = 'delivery'
  AND delivery_zone_id IS NULL
  AND delivery_address IS NOT NULL
  AND TRIM(delivery_address) != ''
  AND created_at > now() - interval '30 days'
ON CONFLICT (order_id) WHERE status IN ('pending','processing') DO NOTHING
RETURNING id;

-- ----- PASO 3: snapshot post-backfill -----
-- Devuelve breakdown por status. Esperado: ~113 pending + 0 otros
-- (asumiendo queue limpia pre-backfill).
SELECT status, COUNT(*) AS cant
FROM geocode_queue
GROUP BY status
ORDER BY status;

-- ----- PASO 4: verificacion final (correr manual despues si quieres) -----
-- SELECT COUNT(*) FROM geocode_queue WHERE status = 'pending';
-- Esperado: cantidad encolada en paso 2 + cualquier pending previo
--
-- SELECT COUNT(*) FROM geocode_queue WHERE attempts > 0;
-- Esperado: 0 (cron pausado, nadie procesó nada todavía)
--
-- SELECT (SELECT active FROM cron.job WHERE jobname = 'process-geocode-queue')
--   AS cron_activo;
-- Esperado: false (sigue pausado, Sprint 1.7 lo activará)
