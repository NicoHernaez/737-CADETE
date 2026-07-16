-- 106_ROLLBACK.sql
-- =====================================================================
-- ROLLBACK de la migración 106 (discriminador auto-entregado).
-- Ejecutar TAL CUAL (un solo paste) si en el turno el hot path de
-- order_status_history "tose" (ver monitor de verificación 16-jul).
--
-- Qué hace: restaura fn_track_order_status_history a su forma PRE-106
-- (quita el bloque aditivo que estampa notes.auto). Es el ÚNICO objeto
-- riesgoso de la 106 — corre en cada cambio de estado de cada pedido.
--
-- El motor fn_autodeliver_eval_order NO se toca: su única línea nueva es
-- un set_config('cadete.autodeliver',...) transaccional que, sin este
-- trigger leyéndolo, queda 100% inerte (setear un GUC nunca falla). Por
-- eso revertir SOLO el trigger neutraliza por completo el efecto de la 106
-- y devuelve el hot path a su comportamiento verificado previo.
--
-- Es ADITIVO-limpio: no borra columnas ni datos; solo redefine la función.
-- Tras correrlo, el discriminador notes.auto deja de escribirse (se vuelve
-- a depender de delivery_events, como antes de la 106). Re-diseñar con calma.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.fn_track_order_status_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_changed_by text;
  v_notes text;
  v_notes_json jsonb;
BEGIN
  -- Caso 1: pedido recién creado → primer registro
  IF TG_OP = 'INSERT' THEN
    v_changed_by := COALESCE(NEW.source, 'unknown');
    v_notes := jsonb_build_object(
      'event', 'created',
      'source', NEW.source,
      'table_id', NEW.table_id,
      'driver_id', NEW.driver_id,
      'assigned_to', NEW.assigned_to
    )::text;
    INSERT INTO order_status_history (order_id, status, changed_by, notes)
    VALUES (NEW.id, NEW.status, v_changed_by, v_notes);
    RETURN NEW;
  END IF;

  -- Caso 2: cambio de status. Solo registra si efectivamente cambió.
  IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    v_changed_by := CASE
      WHEN NEW.status = 'delivered' AND NEW.driver_id IS NOT NULL THEN 'cadete'
      ELSE 'caja'
    END;
    v_notes_json := jsonb_build_object(
      'event', 'status_change',
      'from', OLD.status,
      'to', NEW.status,
      'driver_id', NEW.driver_id,
      'assigned_to', NEW.assigned_to,
      'table_id', NEW.table_id
    );
    v_notes := v_notes_json::text;
    INSERT INTO order_status_history (order_id, status, changed_by, notes)
    VALUES (NEW.id, NEW.status, v_changed_by, v_notes);
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$function$;
