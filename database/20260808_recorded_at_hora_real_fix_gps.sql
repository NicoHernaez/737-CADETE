-- ============================================================
-- 8-ago-2026 — recorded_at: hora REAL del fix GPS (aplicadas vía MCP como
-- `delivery_locations_recorded_at_fix_timestamp_real` + `autodeliver_eval_use_recorded_at`)
-- ============================================================
-- CAUSA RAÍZ (mediodía 8-ago, #5345/#5347/#5352 "dudoso" con pin PERFECTO):
-- el motor nativo (Transistorsoft autoSync) bufferea los fixes sin señal y los
-- sube en RÁFAGA al recuperar cobertura → created_at = hora de SUBIDA. El viaje
-- entero quedaba comprimido en ~10 segundos: dwell de 1s (necesita 45/60) y
-- huecos de 6-18 min → S2_hueco_gps / S5_sin_continuidad → no auto-entrega,
-- aunque el cadete estuvo 2 minutos en la puerta (#5347 pasó a 12m del pin).
--
-- FIX: guardar la hora real del fix (el plugin la manda en `timestamp` y la
-- tirábamos) y que el eval trabaje con coalesce(recorded_at, created_at).
--
-- Piezas del fix (mismo despliegue):
--   1. Esta columna + índice.
--   2. fn_autodeliver_eval_order → coalesce(recorded_at, created_at) en TODAS
--      las lecturas de delivery_locations (detalle agrega time_base='recorded_at').
--   3. edge ingest-location v4: mapea it.timestamp → recorded_at (valida:
--      no-futuro >2min, no >14 días; inválido → NULL = fallback created_at).
--   4. geofence.js (web): manda pos.timestamp como recorded_at.
--   5. edge vespa-pin-learn v3: clustering por hora real (+cola de 20 min en
--      la query, porque la ráfaga aterriza DESPUÉS de delivered_at).
--
-- E2E ejecutado (fixtures ZZTEST grupo-pico, residuo cero):
--   - POST a ingest-location con timestamp de hace 17 min → recorded_at real,
--     created_at = subida (min_buffered=17) ✓ · timestamp futuro → NULL ✓
--   - Viaje sintético "ráfaga" (15 pts, recorded_at cada 30s, created_at todos
--     iguales) + eval shadow → auto_delivered/ok, gps_healthy, max_gap 30s ✓
--     (el mismo patrón que ese mediodía daba S2_hueco_gps).

ALTER TABLE delivery_locations ADD COLUMN IF NOT EXISTS recorded_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_delivery_locations_driver_recorded
  ON delivery_locations (driver_id, recorded_at);

-- (la nueva fn_autodeliver_eval_order vive en la migración MCP
--  `autodeliver_eval_use_recorded_at`; único cambio: coalesce de tiempos +
--  'time_base' en el health_detail)
