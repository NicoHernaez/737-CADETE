-- ============================================================================
-- Migration 36 - Sync estricto assigned_to <- driver_id
-- Sprint 3 Vector B.
-- ============================================================================
-- Decision arquitectonica: driver_id es fuente de verdad. assigned_to es
-- campo derivado. Cualquier escritura inconsistente se rechaza con
-- RAISE EXCEPTION para no contaminar la data.
--
-- Justificacion (vision producto del usuario):
--   - Multi-tenant futuro: dos cadetes "Manuel" en merchants distintos no
--     colisionan por UUID. assigned_to es display, no contrato.
--   - API publica con UUIDs es robusta a renombres; con nombres no.
--   - staff.name puede cambiar (correccion typo, cambio legal). driver_id no.
--
-- Casos cubiertos:
--   Caso 1: INSERT con driver_id no NULL O UPDATE de driver_id distinto
--           -> derivar assigned_to = staff.name(driver_id).
--           -> RAISE si driver_id no existe en staff.
--   Caso 2: UPDATE solo de assigned_to (driver_id no cambio)
--           -> permitir si NEW.assigned_to == staff.name(driver_id) (no-op
--              idempotente) o si NEW.driver_id IS NULL Y NEW.assigned_to IS
--              NULL. RAISE en cualquier otro caso.
--   Caso 3: ni driver_id ni assigned_to cambiaron -> passthrough.
--
-- Orden de triggers en orders (post-Migration 36):
--   BEFORE INSERT/UPDATE update_orders_updated_at         (PK trigger)
--   BEFORE INSERT/UPDATE trg_sync_assigned_to_from_driver (este)
--   AFTER UPDATE OF      trg_audit_order_driver_changes   (Migration 35)
--   ... resto de triggers preexistentes (events bus, print_jobs, etc) ...
--
-- Smoke tests aplicados (a-g):
--   (a) UPDATE driver_id NULL->Manuel               -> assigned_to=Manuel OK
--   (b) UPDATE driver_id+assigned_to='WRONG'        -> trigger overrida OK
--   (c) UPDATE driver_id Manuel->Fernando           -> assigned_to=Fernando OK
--   (d) UPDATE driver_id->NULL                      -> assigned_to=NULL OK
--   (e) UPDATE assigned_to='Cami' (driver=Manuel)   -> RAISE OK
--   (f) UPDATE assigned_to='Manuel' (idempotente)   -> pasa OK
--   (g) UPDATE driver_id a UUID inexistente         -> RAISE OK
--
-- Brecha conocida no cubierta (no urgente):
--   INSERT con driver_id IS NULL Y assigned_to IS NOT NULL no se rechaza.
--   Hoy ningun path productivo crea pedidos asi (Online crea NULL/NULL).
--   Si se necesita en el futuro, agregar 3 lineas al Caso 1.

CREATE OR REPLACE FUNCTION public.fn_sync_assigned_to_from_driver()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_derived_name TEXT;
  v_current_name TEXT;
BEGIN
  -- Caso 1: driver_id es target del SET (o INSERT con driver_id no NULL)
  IF (TG_OP = 'INSERT' AND NEW.driver_id IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND NEW.driver_id IS DISTINCT FROM OLD.driver_id) THEN

    IF NEW.driver_id IS NULL THEN
      NEW.assigned_to := NULL;
    ELSE
      SELECT name INTO v_derived_name FROM public.staff WHERE id = NEW.driver_id;
      IF v_derived_name IS NULL THEN
        RAISE EXCEPTION 'driver_id % no existe en staff', NEW.driver_id;
      END IF;
      NEW.assigned_to := v_derived_name;
    END IF;

    RETURN NEW;
  END IF;

  -- Caso 2: solo assigned_to en el SET (driver_id no cambio)
  IF TG_OP = 'UPDATE'
     AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
     AND NEW.driver_id IS NOT DISTINCT FROM OLD.driver_id THEN

    IF NEW.driver_id IS NULL THEN
      IF NEW.assigned_to IS NOT NULL THEN
        RAISE EXCEPTION 'assigned_to no puede tener valor si driver_id es NULL. Usar UPDATE de driver_id.';
      END IF;
    ELSE
      SELECT name INTO v_current_name FROM public.staff WHERE id = NEW.driver_id;
      IF NEW.assigned_to IS DISTINCT FROM v_current_name THEN
        RAISE EXCEPTION 'assigned_to (%) no coincide con staff.name (%) del driver_id %. Usar UPDATE de driver_id en su lugar.',
          NEW.assigned_to, v_current_name, NEW.driver_id;
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- Caso 3: ningun cambio relevante
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_assigned_to_from_driver ON public.orders;
CREATE TRIGGER trg_sync_assigned_to_from_driver
BEFORE INSERT OR UPDATE OF driver_id, assigned_to ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.fn_sync_assigned_to_from_driver();
