-- ============================================================
-- Migration 133 — Cadetes FIJOS: plantilla semanal + roster diario como override
-- 30-jul-2026
-- ============================================================
--
-- Pedido de Nico (30-jul): "algunos cadetes están fijos siempre o casi siempre
-- — Manuel trabaja todos los días excepto excepción, Fernando los fines de
-- semana". Modelo:
--
-- 1. `roster_template`: por cadete, qué días de la semana trabaja (dow 0=dom..6=sáb,
--    flags mediodia/noche — la UI de hoy escribe ambos; la granularidad por turno
--    queda disponible). Fila con ambos false ≡ no fijo ese día (soft, sin DELETE).
-- 2. `daily_roster` pasa a flags NULLEABLES: NULL = "sin override, vale la
--    plantilla" · true/false = override explícito del día ("excepto excepción").
--    Resolución POR FLAG: destildar solo la noche de un fijo no le borra el
--    mediodía de la plantilla (clave para el no-se-pisan de upserts parciales).
--
-- Efectivo(cadete, día operativo, turno) =
--   daily.turno IS NOT NULL ? daily.turno : COALESCE(template[dow].turno, false)
--
-- La resolución vive en los clientes (panel/Caja/despacho — mismo helper);
-- fallback intacto: si NADIE queda efectivo, la selección muestra la lista
-- completa (nunca frena). RLS = espejo claimless de mig 132.
-- ============================================================

-- daily_roster: NULL = sin override (las filas existentes conservan su true/false,
-- que ahora significa override explícito — correcto para lo marcado hoy)
ALTER TABLE daily_roster ALTER COLUMN mediodia DROP NOT NULL;
ALTER TABLE daily_roster ALTER COLUMN mediodia SET DEFAULT NULL;
ALTER TABLE daily_roster ALTER COLUMN noche DROP NOT NULL;
ALTER TABLE daily_roster ALTER COLUMN noche SET DEFAULT NULL;

CREATE TABLE IF NOT EXISTS roster_template (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL,
  staff_id     uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  dow          smallint NOT NULL CHECK (dow BETWEEN 0 AND 6), -- 0=domingo … 6=sábado
  mediodia     boolean NOT NULL DEFAULT false,
  noche        boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, staff_id, dow)
);

CREATE INDEX IF NOT EXISTS idx_roster_template_biz ON roster_template(business_id);

DROP TRIGGER IF EXISTS trg_roster_template_updated_at ON roster_template;
CREATE TRIGGER trg_roster_template_updated_at
  BEFORE UPDATE ON roster_template
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE roster_template ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS roster_template_tenant_select ON roster_template;
CREATE POLICY roster_template_tenant_select ON roster_template
  FOR SELECT TO anon, authenticated
  USING (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

DROP POLICY IF EXISTS roster_template_tenant_insert ON roster_template;
CREATE POLICY roster_template_tenant_insert ON roster_template
  FOR INSERT TO anon, authenticated
  WITH CHECK (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

DROP POLICY IF EXISTS roster_template_tenant_update ON roster_template;
CREATE POLICY roster_template_tenant_update ON roster_template
  FOR UPDATE TO anon, authenticated
  USING (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid))
  WITH CHECK (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

-- Verificación:
-- 1) SELECT count(*) FROM roster_template;  -- 0
-- 2) daily_roster acepta INSERT con un solo flag (el otro queda NULL).
-- 3) Claimless ve/escribe solo 7Tres7 (espejo mig 132).
