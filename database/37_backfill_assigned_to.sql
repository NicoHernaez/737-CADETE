-- ============================================================================
-- Migration 37 - Backfill historico de assigned_to inconsistentes
-- Sprint 3 Vector B (Sub-fix 3b).
-- ============================================================================
-- Pre-aplicacion: 16 ordenes con driver_id no NULL y assigned_to distinto
-- a staff.name(driver_id). Patrones identificados (7 pares distintos):
--   (ale, Fernando), (Bauti, Manuel), (Cami, Fernando),
--   (Fernando, ale), (Fernando, Manuel), (Fernando, Seba),
--   (Manuel, Fernando)
-- Indica al menos dos paths historicos de escritura inconsistente:
--   1. Update driver_id sin tocar assigned_to (cadete real cambia, label viejo).
--   2. Update assigned_to sin tocar driver_id (correcciones que no migraban).
--
-- Post-aplicacion: 16 ordenes corregidas, 16 audit rows con
-- changed_by='sprint3_backfill' source='individual' para trazabilidad.
--
-- El trigger Migration 36 acepta este UPDATE porque NEW.assigned_to ==
-- staff.name(driver_id) -> NOT DISTINCT -> Caso 2 idempotente pasa.

DO $$
DECLARE v_updated int;
BEGIN
  SET LOCAL "cadete.current_user_id" = 'sprint3_backfill';
  UPDATE public.orders o
  SET assigned_to = s.name
  FROM public.staff s
  WHERE o.driver_id = s.id
    AND o.assigned_to IS DISTINCT FROM s.name
    AND o.driver_id IS NOT NULL;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RAISE NOTICE 'sprint3 backfill: % filas actualizadas', v_updated;
END $$;
