-- ============================================================
-- Migration 132 — daily_roster: fallback claimless al tenant default (Caja)
-- 30-jul-2026
-- ============================================================
--
-- El roster llega a 7Tres7-Caja (dale Nico 30-jul: "esto mismo lo pedí para
-- la versión negocio Y para mi flota"). Caja opera con anon key SIN claim
-- x-business-id (posture pre-flip; su Auth es email-based sin business_id en
-- el JWT). Con las policies estrictas de mig 130, Caja leería 0 filas y el
-- roster jamás filtraría ahí.
--
-- Fix = MISMO patrón que orders_tenant_select (migración
-- orders_select_claimless_default_tenant_fix_realtime, 24-jul): cliente sin
-- claim cae al tenant default 7Tres7; cualquier otro tenant sigue aislado
-- (sus filas solo con SU claim). ⚠️ Igual que aquella: cuando llegue la
-- etapa 2 (custom claims en JWT), revisar estas policies.
-- ============================================================

DROP POLICY IF EXISTS daily_roster_tenant_select ON daily_roster;
CREATE POLICY daily_roster_tenant_select ON daily_roster
  FOR SELECT TO anon, authenticated
  USING (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

DROP POLICY IF EXISTS daily_roster_tenant_insert ON daily_roster;
CREATE POLICY daily_roster_tenant_insert ON daily_roster
  FOR INSERT TO anon, authenticated
  WITH CHECK (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

DROP POLICY IF EXISTS daily_roster_tenant_update ON daily_roster;
CREATE POLICY daily_roster_tenant_update ON daily_roster
  FOR UPDATE TO anon, authenticated
  USING (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid))
  WITH CHECK (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

-- (daily_roster.business_id es NOT NULL → no hace falta COALESCE del lado izquierdo
--  como en orders, donde business_id podía ser NULL histórico.)
--
-- Verificación:
-- 1) REST sin x-business-id → ve/escribe SOLO filas de 7Tres7.
-- 2) REST con claim grupo-pico → ve/escribe SOLO las de grupo-pico.
