-- =====================================================================================
-- 143_vespa_capture_corrected_by_guard.sql  (16-ago-2026 — cazado por E2E browser v83)
-- BUG: fn_vespa_capture_corrections insertaba corrected_by directo del header
-- x-encargado-id. Si ese uuid NO existe en staff (sesión vieja de un staff borrado,
-- header pisado), el INSERT violaba la FK vespa_corrections_corrected_by_fkey y
-- TUMBABA el UPDATE entero del pedido — toda corrección de pin/zona moría con un
-- error críptico. (La FK es ON DELETE SET NULL, que solo cubre filas YA insertadas.)
--
-- FIX: guard antes del INSERT — uuid que no es staff → corrected_by NULL + RAISE
-- WARNING (la auditoría es best-effort; JAMÁS mata la operación de negocio, pero
-- tampoco falla en silencio: queda el warning en el log).
--
-- Aplicada en prod como DO-block que parchea la función viva (marca:
-- guard_corrected_by_staff). Idempotente: si la marca ya está, no toca nada.
-- =====================================================================================
DO $$
DECLARE
  src text;
BEGIN
  SELECT pg_get_functiondef(oid) INTO src FROM pg_proc WHERE proname='fn_vespa_capture_corrections';
  IF src NOT LIKE '%guard_corrected_by_staff%' THEN
    src := replace(src,
      'EXCEPTION WHEN OTHERS THEN
    v_corrected_by := NULL;
  END;',
      'EXCEPTION WHEN OTHERS THEN
    v_corrected_by := NULL;
  END;
  -- guard_corrected_by_staff (mig 143): header con uuid que no es staff → NULL, no FK-bomb
  IF v_corrected_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.staff WHERE id = v_corrected_by) THEN
    RAISE WARNING ''vespa_capture: corrected_by % no existe en staff — se degrada a NULL'', v_corrected_by;
    v_corrected_by := NULL;
  END IF;');
    EXECUTE src;
  END IF;
END $$;
