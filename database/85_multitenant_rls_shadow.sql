-- ============================================================
-- Migration 85 — F0 etapa 1: RLS EN MODO SHADOW (loguea, NO bloquea)
-- ============================================================
-- Misma filosofía que notify_only: medir antes de enforcar.
-- Triggers AFTER (no tocan NEW) + función 100% fail-open.
--
-- Qué mide en etapa 1 (sin login todavía): la cobertura de estampado
-- — se espera ~100% "sin_claim" porque las apps aún no mandan
-- identidad. Con el doble-login de etapa 2 pasa a medir aislamiento.
--
-- Dos señales DISTINTAS en el reporte:
--   · app IS NULL          → cliente sin header x-app todavía
--   · claim_business_id IS NULL → request sin claim de tenant
--
-- Volumen esperado: delivery_locations aporta ~2-5k filas/día hasta
-- que el edge ingest-location mande claim. Con limpieza a 30 días el
-- techo es ~150k filas chicas — aceptable. Si molesta, se saca el
-- trigger de esa tabla sola (DROP puntual, no invalida el resto).
--
-- ROLLBACK:
--   SELECT cron.unschedule('rls-shadow-cleanup');
--   DROP TRIGGER IF EXISTS trg_rls_shadow ON orders;
--   DROP TRIGGER IF EXISTS trg_rls_shadow ON staff;
--   DROP TRIGGER IF EXISTS trg_rls_shadow ON customers;
--   DROP TRIGGER IF EXISTS trg_rls_shadow ON delivery_settlements;
--   DROP TRIGGER IF EXISTS trg_rls_shadow ON delivery_locations;
--   DROP TRIGGER IF EXISTS trg_rls_shadow ON print_jobs;
--   DROP TRIGGER IF EXISTS trg_rls_shadow ON dining_tables;
--   DROP TRIGGER IF EXISTS trg_rls_shadow ON dining_sections;
--   DROP TRIGGER IF EXISTS trg_rls_shadow ON printers;
--   DROP TRIGGER IF EXISTS trg_rls_shadow ON vespa_corrections;
--   DROP VIEW IF EXISTS v_rls_shadow_daily;
--   DROP FUNCTION IF EXISTS fn_rls_shadow_check();
--   DROP TABLE IF EXISTS rls_shadow_violations;
-- ============================================================

CREATE TABLE IF NOT EXISTS rls_shadow_violations (
  id bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  tbl text NOT NULL,
  op text NOT NULL,
  claim_business_id uuid,   -- NULL = request sin claim de tenant
  row_business_id uuid,
  app text,                 -- header x-app; NULL = cliente sin header todavía
  pk text,
  headers jsonb
);

CREATE INDEX IF NOT EXISTS idx_rls_shadow_violations_occurred_at
  ON rls_shadow_violations (occurred_at);

-- Función genérica. TG_ARGV[0] = nombre de la columna de tenant
-- (default 'business_id'; vespa_corrections usa 'merchant_id').
-- FAIL-OPEN OBLIGATORIO: cuerpo entero protegido — un bug del shadow
-- jamás bloquea una escritura de producción.
CREATE OR REPLACE FUNCTION fn_rls_shadow_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_row jsonb;
  v_headers json;
  v_claim uuid;
  v_col text;
  v_row_bid uuid;
BEGIN
  v_col := COALESCE(TG_ARGV[0], 'business_id');
  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
  ELSE
    v_row := to_jsonb(NEW);
  END IF;

  -- Headers como JSON único (REGLA 3: NUNCA GUCs con guiones)
  v_headers := COALESCE(current_setting('request.headers', true), '{}')::json;

  -- Claim: primero JWT (destino D), fallback header (transición A)
  v_claim := COALESCE(
    NULLIF(COALESCE(current_setting('request.jwt.claims', true), '{}')::json ->> 'business_id', ''),
    NULLIF(v_headers ->> 'x-business-id', '')
  )::uuid;

  v_row_bid := NULLIF(v_row ->> v_col, '')::uuid;

  -- Violación = sin claim, o claim distinto al tenant de la fila
  IF v_claim IS NULL OR v_claim IS DISTINCT FROM v_row_bid THEN
    INSERT INTO rls_shadow_violations
      (tbl, op, claim_business_id, row_business_id, app, pk, headers)
    VALUES
      (TG_TABLE_NAME, TG_OP, v_claim, v_row_bid,
       NULLIF(v_headers ->> 'x-app', ''),
       v_row ->> 'id',
       v_headers::jsonb);
  END IF;

  RETURN COALESCE(NEW, OLD);
EXCEPTION WHEN OTHERS THEN
  RETURN COALESCE(NEW, OLD);  -- fail-open total
END $$;

-- Triggers AFTER en las tablas core + las 7 recién estampadas
DROP TRIGGER IF EXISTS trg_rls_shadow ON orders;
CREATE TRIGGER trg_rls_shadow AFTER INSERT OR UPDATE OR DELETE ON orders
  FOR EACH ROW EXECUTE FUNCTION fn_rls_shadow_check('business_id');

DROP TRIGGER IF EXISTS trg_rls_shadow ON staff;
CREATE TRIGGER trg_rls_shadow AFTER INSERT OR UPDATE OR DELETE ON staff
  FOR EACH ROW EXECUTE FUNCTION fn_rls_shadow_check('business_id');

DROP TRIGGER IF EXISTS trg_rls_shadow ON customers;
CREATE TRIGGER trg_rls_shadow AFTER INSERT OR UPDATE OR DELETE ON customers
  FOR EACH ROW EXECUTE FUNCTION fn_rls_shadow_check('business_id');

DROP TRIGGER IF EXISTS trg_rls_shadow ON delivery_settlements;
CREATE TRIGGER trg_rls_shadow AFTER INSERT OR UPDATE OR DELETE ON delivery_settlements
  FOR EACH ROW EXECUTE FUNCTION fn_rls_shadow_check('business_id');

DROP TRIGGER IF EXISTS trg_rls_shadow ON delivery_locations;
CREATE TRIGGER trg_rls_shadow AFTER INSERT OR UPDATE OR DELETE ON delivery_locations
  FOR EACH ROW EXECUTE FUNCTION fn_rls_shadow_check('business_id');

DROP TRIGGER IF EXISTS trg_rls_shadow ON print_jobs;
CREATE TRIGGER trg_rls_shadow AFTER INSERT OR UPDATE OR DELETE ON print_jobs
  FOR EACH ROW EXECUTE FUNCTION fn_rls_shadow_check('business_id');

DROP TRIGGER IF EXISTS trg_rls_shadow ON dining_tables;
CREATE TRIGGER trg_rls_shadow AFTER INSERT OR UPDATE OR DELETE ON dining_tables
  FOR EACH ROW EXECUTE FUNCTION fn_rls_shadow_check('business_id');

DROP TRIGGER IF EXISTS trg_rls_shadow ON dining_sections;
CREATE TRIGGER trg_rls_shadow AFTER INSERT OR UPDATE OR DELETE ON dining_sections
  FOR EACH ROW EXECUTE FUNCTION fn_rls_shadow_check('business_id');

DROP TRIGGER IF EXISTS trg_rls_shadow ON printers;
CREATE TRIGGER trg_rls_shadow AFTER INSERT OR UPDATE OR DELETE ON printers
  FOR EACH ROW EXECUTE FUNCTION fn_rls_shadow_check('business_id');

DROP TRIGGER IF EXISTS trg_rls_shadow ON vespa_corrections;
CREATE TRIGGER trg_rls_shadow AFTER INSERT OR UPDATE OR DELETE ON vespa_corrections
  FOR EACH ROW EXECUTE FUNCTION fn_rls_shadow_check('merchant_id');

-- Reporte diario: distingue "sin header x-app" de "sin claim"
CREATE OR REPLACE VIEW v_rls_shadow_daily AS
SELECT
  occurred_at::date AS dia,
  COALESCE(app, '(sin header x-app)') AS app,
  tbl,
  op,
  CASE WHEN claim_business_id IS NULL THEN 'sin_claim'
       ELSE 'claim_mismatch' END AS motivo,
  count(*) AS n
FROM rls_shadow_violations
GROUP BY 1, 2, 3, 4, 5;

-- Limpieza: filas >30 días, diaria 04:00 UTC (01:00 ART)
SELECT cron.schedule(
  'rls-shadow-cleanup',
  '0 4 * * *',
  $$DELETE FROM rls_shadow_violations WHERE occurred_at < now() - interval '30 days'$$
);
