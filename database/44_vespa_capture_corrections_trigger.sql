-- ============================================================================
-- Migration 44 - fn_vespa_capture_corrections trigger
-- Sprint 4.
-- ============================================================================
-- AFTER UPDATE OF delivery_zone_id, delivery_lat, delivery_lng ON orders.
-- Captura cambios para training de Vespa Skill 1 (zones).
--
-- corrected_by: lee GUC cadete.current_user_id. NULL si no esta seteado
--   (cambio automatico: cron, edge function, etc).
--
-- Granularidad: 1 fila por UPDATE-statement. field_name agrupa campos
-- cambiados con coma. old_value/new_value son jsonb con sub-keys por campo.
-- Un "UPDATE zone + coords" se ve como un solo evento de correccion.
--
-- context jsonb: order_number, customer_id, total, delivery_address,
-- lat/lng old+new, hora ART, day_of_week ART, fields_changed array.
--
-- SECURITY DEFINER bypass RLS al INSERT en vespa_corrections (RLS enabled
-- sin policy de INSERT).

CREATE OR REPLACE FUNCTION public.fn_vespa_capture_corrections()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_old_values jsonb := '{}'::jsonb;
  v_new_values jsonb := '{}'::jsonb;
  v_field_names text[] := ARRAY[]::text[];
  v_corrected_by uuid;
  v_context jsonb;
  v_hour int;
  v_dow int;
BEGIN
  IF NEW.delivery_zone_id IS DISTINCT FROM OLD.delivery_zone_id THEN
    v_field_names := array_append(v_field_names, 'delivery_zone_id');
    v_old_values := v_old_values || jsonb_build_object('delivery_zone_id', OLD.delivery_zone_id);
    v_new_values := v_new_values || jsonb_build_object('delivery_zone_id', NEW.delivery_zone_id);
  END IF;
  IF NEW.delivery_lat IS DISTINCT FROM OLD.delivery_lat THEN
    v_field_names := array_append(v_field_names, 'delivery_lat');
    v_old_values := v_old_values || jsonb_build_object('delivery_lat', OLD.delivery_lat);
    v_new_values := v_new_values || jsonb_build_object('delivery_lat', NEW.delivery_lat);
  END IF;
  IF NEW.delivery_lng IS DISTINCT FROM OLD.delivery_lng THEN
    v_field_names := array_append(v_field_names, 'delivery_lng');
    v_old_values := v_old_values || jsonb_build_object('delivery_lng', OLD.delivery_lng);
    v_new_values := v_new_values || jsonb_build_object('delivery_lng', NEW.delivery_lng);
  END IF;

  IF array_length(v_field_names, 1) IS NULL THEN
    RETURN NEW;
  END IF;

  BEGIN
    v_corrected_by := NULLIF(current_setting('cadete.current_user_id', true), '')::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_corrected_by := NULL;
  END;

  v_hour := EXTRACT(HOUR FROM (NEW.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires'))::int;
  v_dow  := EXTRACT(DOW  FROM (NEW.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires'))::int;

  v_context := jsonb_build_object(
    'order_number',       NEW.order_number,
    'customer_id',        NEW.customer_id,
    'total',              NEW.total,
    'delivery_address',   NEW.delivery_address,
    'delivery_lat_new',   NEW.delivery_lat,
    'delivery_lng_new',   NEW.delivery_lng,
    'delivery_lat_old',   OLD.delivery_lat,
    'delivery_lng_old',   OLD.delivery_lng,
    'hour_art',           v_hour,
    'day_of_week_art',    v_dow,
    'fields_changed',     to_jsonb(v_field_names)
  );

  INSERT INTO public.vespa_corrections (
    skill_type, entity_type, entity_id, field_name,
    old_value, new_value, corrected_by, context
  ) VALUES (
    'zones', 'order', NEW.id,
    array_to_string(v_field_names, ','),
    v_old_values, v_new_values,
    v_corrected_by, v_context
  );

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_vespa_capture_corrections
AFTER UPDATE OF delivery_zone_id, delivery_lat, delivery_lng ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.fn_vespa_capture_corrections();
