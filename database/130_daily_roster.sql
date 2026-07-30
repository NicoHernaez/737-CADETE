-- ============================================================
-- Migration 130 — Roster del día (¿quiénes trabajan hoy?) — spec §7-ter
-- 30-jul-2026
-- ============================================================
--
-- Pedido de Nico (30-jul, dale directo en sesión): en la versión negocio/grupo,
-- poder marcar quiénes trabajan HOY para que los chips de asignación del
-- despacho muestren SOLO esos (no los 7-10 del equipo si esa noche trabajan 2).
-- La spec §7-ter ya lo tenía anotado: "cuando exista el roster del día, los
-- chips muestran SOLO el roster". El placeholder del tab Equipo muere con esta obra.
--
-- Decisiones de diseño (laudo 30-jul):
-- - Arranca VACÍO cada día operativo; sin marcados para el turno en curso los
--   chips caen a la lista completa (nunca frena). Botón "repetir los de ayer".
-- - HÍBRIDO día/turno: dos flags (mediodia/noche). Tocar el nombre = día entero
--   (ambos). Negocio sin turnos ni se entera. Turno en curso: mediodía 10-16,
--   noche 18-02 + pre-noche 16-18 + madrugada (mismo _currentShift de la app).
-- - Fila con ambos flags en false ≡ no trabaja (soft, no se borra — regla
--   robusto-no-parche). Sin policy DELETE.
--
-- RLS: espejo exacto del patrón de staff (fn_business_claim del flip 22-jul):
-- el despacho opera con anon + claim x-business-id → solo ve/toca su tenant.
-- ============================================================

CREATE TABLE IF NOT EXISTS daily_roster (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL,
  staff_id     uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  roster_date  date NOT NULL,
  mediodia     boolean NOT NULL DEFAULT false,
  noche        boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, staff_id, roster_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_roster_biz_date
  ON daily_roster(business_id, roster_date);

-- updated_at automático (misma función genérica del resto del ecosistema)
DROP TRIGGER IF EXISTS trg_daily_roster_updated_at ON daily_roster;
CREATE TRIGGER trg_daily_roster_updated_at
  BEFORE UPDATE ON daily_roster
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE daily_roster ENABLE ROW LEVEL SECURITY;

-- Espejo del patrón staff_tenant_* (SELECT/INSERT/UPDATE por claim; sin DELETE)
DROP POLICY IF EXISTS daily_roster_tenant_select ON daily_roster;
CREATE POLICY daily_roster_tenant_select ON daily_roster
  FOR SELECT TO anon, authenticated
  USING (business_id = (SELECT fn_business_claim()));

DROP POLICY IF EXISTS daily_roster_tenant_insert ON daily_roster;
CREATE POLICY daily_roster_tenant_insert ON daily_roster
  FOR INSERT TO anon, authenticated
  WITH CHECK (business_id = (SELECT fn_business_claim()));

DROP POLICY IF EXISTS daily_roster_tenant_update ON daily_roster;
CREATE POLICY daily_roster_tenant_update ON daily_roster
  FOR UPDATE TO anon, authenticated
  USING (business_id = (SELECT fn_business_claim()))
  WITH CHECK (business_id = (SELECT fn_business_claim()));

-- ----------------------------------------------------------------
-- Verificación post-apply (referencia):
-- 1) SELECT COUNT(*) FROM daily_roster;  -- 0
-- 2) SELECT policyname FROM pg_policies WHERE tablename='daily_roster';  -- 3 filas
-- 3) Con claim de otro tenant, SELECT devuelve 0 filas (leak imposible a nivel DB).
-- ----------------------------------------------------------------
