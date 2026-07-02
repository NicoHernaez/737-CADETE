-- ============================================================
-- Migration 85 — F0 etapa 1: RLS EN MODO SHADOW (loguea, NO bloquea)
-- ============================================================
-- v2 (rediseño por dale de Nico 2026-07-02): señales separadas por volumen.
--
--   · motivo='sin_claim' (caso MASIVO esperado en etapa 1: las apps
--     todavía no mandan identidad) → NO genera fila cruda. UPSERT de
--     contador diario en rls_shadow_daily_counts (dia, tbl, op, app, hits).
--   · motivo='mismatch' (claim presente y ≠ tenant de la fila — el
--     evento RARO que exige forense) → fila cruda completa en
--     rls_shadow_violations (pk, claim, row_business_id, headers).
--
-- La view v_rls_shadow_daily une ambas fuentes.
-- Misma filosofía que notify_only: medir antes de enforcar.
--
-- Dos señales DISTINTAS en el reporte:
--   · app='(sin header x-app)'   → cliente sin identificar todavía
--   · motivo='sin_claim'         → request sin claim de tenant
--
-- FAIL-OPEN OBLIGATORIO: cuerpo entero de la función protegido con
-- EXCEPTION WHEN OTHERS THEN RETURN — un bug del shadow jamás bloquea
-- una escritura de producción.
--
-- Nota de contención UPSERT: el contador agrega por (dia,tbl,op,app);
-- en ráfagas de delivery_locations serializa sobre 1 fila — a este
-- volumen (~2-5k/día) es despreciable. Si algún día molesta, DROP
-- puntual del trigger de esa tabla sin invalidar el resto.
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
--   DROP TABLE IF EXISTS rls_shadow_daily_counts;
-- ============================================================

-- Forense: SOLO mismatches (claim presente y distinto). Volumen bajo.
CREATE TABLE IF NOT EXISTS rls_shadow_violations (
  id bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  tbl text NOT NULL,
  op text NOT NULL,
  claim_business_id uuid NOT NULL,  -- en esta tabla el claim SIEMPRE existe
  row_business_id uuid,
  app text,                         -- NULL = cliente sin header x-app
  pk text,
  headers jsonb
);

CREATE INDEX IF NOT EXISTS idx_rls_shadow_violations_occurred_at
  ON rls_shadow_violations (occurred_at);

-- Agregado: contadores diarios de escrituras SIN claim (caso masivo).
CREATE TABLE IF NOT EXISTS rls_shadow_daily_counts (
  dia date NOT NULL,
  tbl text NOT NULL,
  op text NOT NULL,
  app text NOT NULL DEFAULT '(sin header x-app)',
  hits bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (dia, tbl, op, app)
);

-- Función genérica. TG_ARGV[0] = columna de tenant
-- ('business_id' default; vespa_corrections pasa 'merchant_id').
CREATE OR REPLACE FUNCTION fn_rls_shadow_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_row jsonb;
  v_headers json;
  v_claim uuid;
  v_col text;
  v_row_bid uuid;
  v_app text;
BEGIN
  v_col := COALESCE(TG_ARGV[0], 'business_id');
  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
  ELSE
    v_row := to_jsonb(NEW);
  END IF;

  -- Headers como JSON único (REGLA 3: NUNCA GUCs con guiones)
  v_headers := COALESCE(current_setting('request.headers', true), '{}')::json;
  v_app := NULLIF(v_headers ->> 'x-app', '');

  -- Claim: primero JWT (destino D), fallback header (transición A)
  v_claim := COALESCE(
    NULLIF(COALESCE(current_setting('request.jwt.claims', true), '{}')::json ->> 'business_id', ''),
    NULLIF(v_headers ->> 'x-business-id', '')
  )::uuid;

  v_row_bid := NULLIF(v_row ->> v_col, '')::uuid;

  IF v_claim IS NULL THEN
    -- Caso masivo etapa 1: contador agregado, sin fila cruda
    INSERT INTO rls_shadow_daily_counts (dia, tbl, op, app, hits)
    VALUES (current_date, TG_TABLE_NAME, TG_OP,
            COALESCE(v_app, '(sin header x-app)'), 1)
    ON CONFLICT (dia, tbl, op, app)
    DO UPDATE SET hits = rls_shadow_daily_counts.hits + 1;
  ELSIF v_claim IS DISTINCT FROM v_row_bid THEN
    -- Evento raro: forense completo
    INSERT INTO rls_shadow_violations
      (tbl, op, claim_business_id, row_business_id, app, pk, headers)
    VALUES
      (TG_TABLE_NAME, TG_OP, v_claim, v_row_bid, v_app,
       v_row ->> 'id', v_headers::jsonb);
  END IF;
  -- claim presente y == fila → escritura sana, no se registra nada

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

-- Reporte unificado: une contadores (sin_claim) + forense (mismatch)
CREATE OR REPLACE VIEW v_rls_shadow_daily AS
SELECT dia, app, tbl, op, 'sin_claim'::text AS motivo, hits AS n
FROM rls_shadow_daily_counts
UNION ALL
SELECT occurred_at::date, COALESCE(app, '(sin header x-app)'), tbl, op,
       'claim_mismatch'::text, count(*)
FROM rls_shadow_violations
GROUP BY 1, 2, 3, 4;

-- Limpieza diaria 04:00 UTC: >30 días en AMBAS tablas
SELECT cron.schedule(
  'rls-shadow-cleanup',
  '0 4 * * *',
  $$DELETE FROM rls_shadow_violations WHERE occurred_at < now() - interval '30 days';
    DELETE FROM rls_shadow_daily_counts WHERE dia < current_date - 30$$
);
