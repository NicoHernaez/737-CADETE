-- ============================================================
-- Migration 83 — F0 etapa 1: BACKFILL business_id → 7Tres7
-- ============================================================
-- Único merchant en business_config: d162fbc2-7dfc-4afb-88d0-75c491876ca5
-- (verificado 2026-07-02: 1 sola fila). Sin excepciones — todo dato
-- existente es de 7Tres7.
--
-- Incluye los 557 NULL de vespa_corrections.merchant_id (la mig 51
-- backfilleó pero fn_vespa_capture_corrections nunca estampó las
-- filas nuevas — verificado en prosrc; la mig 84 lo arregla).
--
-- Idempotente (WHERE ... IS NULL). Volúmenes chicos para una pasada:
-- locations 24.5k / print_jobs 12.2k — segundos, sin batching.
--
-- ROLLBACK (no destructivo, solo si se quiere revertir el estado):
--   UPDATE <tabla> SET business_id = NULL
--   WHERE business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
--   (en vespa_corrections NO revertir merchant_id: las filas de la
--    mig 51 ya lo tenían — solo las 557 de este backfill serían
--    distinguibles por corrected_at > '2026-05-21'.)
-- ============================================================

UPDATE delivery_settlements
   SET business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'
 WHERE business_id IS NULL;

UPDATE dining_tables
   SET business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'
 WHERE business_id IS NULL;

UPDATE dining_sections
   SET business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'
 WHERE business_id IS NULL;

UPDATE printers
   SET business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'
 WHERE business_id IS NULL;

UPDATE delivery_locations
   SET business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'
 WHERE business_id IS NULL;

UPDATE print_jobs
   SET business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'
 WHERE business_id IS NULL;

UPDATE vespa_corrections
   SET merchant_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'
 WHERE merchant_id IS NULL;

-- Verificación post-backfill: todas deben dar 0
DO $$
DECLARE v int;
BEGIN
  SELECT count(*) INTO v FROM delivery_settlements WHERE business_id IS NULL;
  RAISE NOTICE 'delivery_settlements sin business_id: %', v;
  SELECT count(*) INTO v FROM dining_tables WHERE business_id IS NULL;
  RAISE NOTICE 'dining_tables sin business_id: %', v;
  SELECT count(*) INTO v FROM dining_sections WHERE business_id IS NULL;
  RAISE NOTICE 'dining_sections sin business_id: %', v;
  SELECT count(*) INTO v FROM printers WHERE business_id IS NULL;
  RAISE NOTICE 'printers sin business_id: %', v;
  SELECT count(*) INTO v FROM delivery_locations WHERE business_id IS NULL;
  RAISE NOTICE 'delivery_locations sin business_id: %', v;
  SELECT count(*) INTO v FROM print_jobs WHERE business_id IS NULL;
  RAISE NOTICE 'print_jobs sin business_id: %', v;
  SELECT count(*) INTO v FROM vespa_corrections WHERE merchant_id IS NULL;
  RAISE NOTICE 'vespa_corrections sin merchant_id: %', v;
END $$;
