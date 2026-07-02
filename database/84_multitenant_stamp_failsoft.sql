-- ============================================================
-- Migration 84 — F0 etapa 1: estampado FAIL-SOFT de business_id
-- ============================================================
-- Triggers BEFORE INSERT que estampan el tenant cuando el escritor
-- no lo manda (hoy: NINGÚN frontend lo manda — verificado por grep
-- 2026-07-02: Caja/Online/Mozo/Admin tienen cero referencias a
-- business_id en código).
--
-- Diseño por origen del dato (ya multi-tenant-correcto, no otro
-- singleton ciego):
--   · delivery_settlements / delivery_locations → staff.business_id
--     del driver_id (el tenant del cadete que reporta).
--   · print_jobs → orders.business_id del order_id (mig 72 ya
--     garantiza que orders lo tiene).
--   · dining_tables / dining_sections / printers → singleton +
--     RAISE WARNING si hay >1 merchant (patrón mig 72).
--   · vespa_corrections.merchant_id → orders.business_id si
--     entity_type='order', sino singleton. (fn_vespa_capture_
--     corrections NO se toca — trigger aparte, cero riesgo al capture.)
--
-- TODAS fail-open: EXCEPTION WHEN OTHERS THEN RETURN NEW.
-- Un bug del estampado NUNCA bloquea una escritura de producción
-- (lección feedback_fail_open: acá el fail-open es correcto porque
-- la columna es nullable y el shadow de la 85 detecta el hueco).
--
-- ROLLBACK:
--   DROP TRIGGER IF EXISTS trg_stamp_business_id ON delivery_settlements;
--   DROP TRIGGER IF EXISTS trg_stamp_business_id ON delivery_locations;
--   DROP TRIGGER IF EXISTS trg_stamp_business_id ON print_jobs;
--   DROP TRIGGER IF EXISTS trg_stamp_business_id ON dining_tables;
--   DROP TRIGGER IF EXISTS trg_stamp_business_id ON dining_sections;
--   DROP TRIGGER IF EXISTS trg_stamp_business_id ON printers;
--   DROP TRIGGER IF EXISTS trg_stamp_merchant_id ON vespa_corrections;
--   DROP FUNCTION IF EXISTS fn_stamp_business_from_driver();
--   DROP FUNCTION IF EXISTS fn_stamp_business_from_order();
--   DROP FUNCTION IF EXISTS fn_stamp_business_singleton_failsoft();
--   DROP FUNCTION IF EXISTS fn_stamp_merchant_vespa();
-- ============================================================

-- 1) Derivado del cadete (settlements + locations)
CREATE OR REPLACE FUNCTION fn_stamp_business_from_driver()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.business_id IS NULL THEN
    IF NEW.driver_id IS NOT NULL THEN
      SELECT s.business_id INTO NEW.business_id FROM staff s WHERE s.id = NEW.driver_id;
    END IF;
    IF NEW.business_id IS NULL THEN
      NEW.business_id := fn_singleton_business_id();
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;  -- fail-open: el estampado jamás voltea la escritura
END $$;

-- 2) Derivado del pedido (print_jobs)
CREATE OR REPLACE FUNCTION fn_stamp_business_from_order()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.business_id IS NULL THEN
    IF NEW.order_id IS NOT NULL THEN
      SELECT o.business_id INTO NEW.business_id FROM orders o WHERE o.id = NEW.order_id;
    END IF;
    IF NEW.business_id IS NULL THEN
      NEW.business_id := fn_singleton_business_id();
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;

-- 3) Singleton con warning (layout físico: mesas/sectores/impresoras)
CREATE OR REPLACE FUNCTION fn_stamp_business_singleton_failsoft()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_n int;
BEGIN
  IF NEW.business_id IS NULL THEN
    NEW.business_id := fn_singleton_business_id();
    SELECT count(*) INTO v_n FROM business_config;
    IF v_n > 1 THEN
      RAISE WARNING '%.business_id NULL en INSERT: estampado al singleton con % merchants — la app debe estampar el real.',
        TG_TABLE_NAME, v_n;
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;

-- 4) Vespa: merchant_id derivado de la entidad
CREATE OR REPLACE FUNCTION fn_stamp_merchant_vespa()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.merchant_id IS NULL THEN
    IF NEW.entity_type = 'order' AND NEW.entity_id IS NOT NULL THEN
      SELECT o.business_id INTO NEW.merchant_id FROM orders o WHERE o.id = NEW.entity_id;
    END IF;
    IF NEW.merchant_id IS NULL THEN
      NEW.merchant_id := fn_singleton_business_id();
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;

-- Triggers
DROP TRIGGER IF EXISTS trg_stamp_business_id ON delivery_settlements;
CREATE TRIGGER trg_stamp_business_id BEFORE INSERT ON delivery_settlements
  FOR EACH ROW EXECUTE FUNCTION fn_stamp_business_from_driver();

DROP TRIGGER IF EXISTS trg_stamp_business_id ON delivery_locations;
CREATE TRIGGER trg_stamp_business_id BEFORE INSERT ON delivery_locations
  FOR EACH ROW EXECUTE FUNCTION fn_stamp_business_from_driver();

DROP TRIGGER IF EXISTS trg_stamp_business_id ON print_jobs;
CREATE TRIGGER trg_stamp_business_id BEFORE INSERT ON print_jobs
  FOR EACH ROW EXECUTE FUNCTION fn_stamp_business_from_order();

DROP TRIGGER IF EXISTS trg_stamp_business_id ON dining_tables;
CREATE TRIGGER trg_stamp_business_id BEFORE INSERT ON dining_tables
  FOR EACH ROW EXECUTE FUNCTION fn_stamp_business_singleton_failsoft();

DROP TRIGGER IF EXISTS trg_stamp_business_id ON dining_sections;
CREATE TRIGGER trg_stamp_business_id BEFORE INSERT ON dining_sections
  FOR EACH ROW EXECUTE FUNCTION fn_stamp_business_singleton_failsoft();

DROP TRIGGER IF EXISTS trg_stamp_business_id ON printers;
CREATE TRIGGER trg_stamp_business_id BEFORE INSERT ON printers
  FOR EACH ROW EXECUTE FUNCTION fn_stamp_business_singleton_failsoft();

DROP TRIGGER IF EXISTS trg_stamp_merchant_id ON vespa_corrections;
CREATE TRIGGER trg_stamp_merchant_id BEFORE INSERT ON vespa_corrections
  FOR EACH ROW EXECUTE FUNCTION fn_stamp_merchant_vespa();
