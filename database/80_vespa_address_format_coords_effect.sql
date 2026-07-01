-- ============================================================================
-- Migración 80 — Vespa: afinar el flag de coords en address_format (hallazgo del smoke 79)
-- ============================================================================
-- PROBLEMA: en la 79 el context de 'address_format' llevaba 'coords_also_changed' (bool),
-- pero NO distingue caso a de caso b: el trigger BEFORE trigger_regeocode_on_address_change
-- nulea lat/lng cuando editás SOLO texto → coords "cambian" (a null) igual que cuando el
-- punto se reubica de verdad. Vespa mezclaba dos aprendizajes:
--   - 'repositioned' = formato + el punto se movió a otra ubicación válida (caso b).
--   - 'invalidated'  = solo corregiste el formato; las coords se invalidaron para re-geocode (caso a).
--   - 'unchanged'    = el texto cambió pero las coords quedaron iguales (borde: no-delivery, etc).
--
-- CAMBIO: reemplaza 'coords_also_changed' por 'coords_effect' (3 estados) SOLO en el bloque
-- address_format. Todo lo demás de la 79 queda idéntico. Seguro reemplazar el campo: NO hay
-- filas 'address_format' en producción todavía (los tests de la 79 fueron con ROLLBACK).
--
-- Aditiva sobre la 79. No toca coords/zona/routes, ni el trigger, ni el CHECK, ni el front,
-- ni notify_only.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_vespa_capture_corrections()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  v_old_values jsonb := '{}'::jsonb;
  v_new_values jsonb := '{}'::jsonb;
  v_field_names text[] := ARRAY[]::text[];
  v_corrected_by uuid;
  v_context jsonb;
  v_hour int;
  v_dow int;
  v_driver_name text;
  v_active_orders int;
  v_pin boolean;
  v_coords_changed boolean;
  v_skill text;
  v_origin text;
BEGIN
  BEGIN
    v_corrected_by := COALESCE(
      NULLIF(current_setting('cadete.current_user_id', true), '')::uuid,
      NULLIF(
        COALESCE(current_setting('request.headers', true), '{}')::json ->> 'x-encargado-id',
        ''
      )::uuid
    );
  EXCEPTION WHEN OTHERS THEN
    v_corrected_by := NULL;
  END;

  v_pin  := COALESCE(current_setting('cadete.pin_manual', true), '') = 'true';
  v_hour := EXTRACT(HOUR FROM (NEW.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires'))::int;
  v_dow  := EXTRACT(DOW  FROM (NEW.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires'))::int;

  v_origin := CASE WHEN v_corrected_by IS NOT NULL OR v_pin THEN 'human' ELSE 'auto' END;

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

  IF array_length(v_field_names, 1) IS NOT NULL THEN
    v_coords_changed := (NEW.delivery_lat IS DISTINCT FROM OLD.delivery_lat)
                     OR (NEW.delivery_lng IS DISTINCT FROM OLD.delivery_lng);
    v_skill := CASE WHEN v_pin AND v_coords_changed THEN 'geocode' ELSE 'zones' END;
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
      'fields_changed',     to_jsonb(v_field_names),
      'manual_pin',         v_pin,
      'geocode_verified',   (v_pin AND v_coords_changed),
      'origin',             v_origin
    );

    INSERT INTO public.vespa_corrections (
      skill_type, entity_type, entity_id, field_name,
      old_value, new_value, corrected_by, context
    ) VALUES (
      v_skill, 'order', NEW.id,
      array_to_string(v_field_names, ','),
      v_old_values, v_new_values,
      v_corrected_by, v_context
    );
  END IF;

  IF NEW.delivery_order IS DISTINCT FROM OLD.delivery_order
     AND OLD.delivery_order IS NOT NULL
     AND NEW.delivery_order IS NOT NULL
     AND COALESCE(current_setting('cadete.skip_audit_trigger', true), '') <> 'true'
  THEN
    SELECT name INTO v_driver_name FROM public.staff WHERE id = NEW.driver_id;
    SELECT count(*) INTO v_active_orders FROM public.orders
      WHERE driver_id = NEW.driver_id
        AND status IN ('pending', 'confirmed', 'preparing', 'ready', 'delivering');

    INSERT INTO public.vespa_corrections (
      skill_type, entity_type, entity_id, field_name,
      old_value, new_value, corrected_by, context
    ) VALUES (
      'routes', 'order', NEW.id, 'delivery_order',
      jsonb_build_object('delivery_order', OLD.delivery_order),
      jsonb_build_object('delivery_order', NEW.delivery_order),
      v_corrected_by,
      jsonb_build_object(
        'order_number',         NEW.order_number,
        'customer_id',          NEW.customer_id,
        'delivery_address',     NEW.delivery_address,
        'driver_id',            NEW.driver_id,
        'driver_name',          v_driver_name,
        'old_position',         OLD.delivery_order,
        'new_position',         NEW.delivery_order,
        'driver_active_orders', v_active_orders,
        'hour_art',             v_hour,
        'day_of_week_art',      v_dow,
        'origin',               v_origin
      )
    );
  END IF;

  -- VÍA 2: corrección de FORMATO/TEXTO de dirección (par OLD->NEW).
  IF NEW.delivery_address IS DISTINCT FROM OLD.delivery_address
     AND btrim(COALESCE(OLD.delivery_address, '')) <> ''
     AND btrim(COALESCE(NEW.delivery_address, '')) <> ''
     AND btrim(OLD.delivery_address) <> btrim(NEW.delivery_address)
  THEN
    INSERT INTO public.vespa_corrections (
      skill_type, entity_type, entity_id, field_name,
      old_value, new_value, corrected_by, context
    ) VALUES (
      'address_format', 'order', NEW.id, 'delivery_address',
      jsonb_build_object('delivery_address', OLD.delivery_address),
      jsonb_build_object('delivery_address', NEW.delivery_address),
      v_corrected_by,
      jsonb_build_object(
        'order_number',          NEW.order_number,
        'customer_id',           NEW.customer_id,
        'delivery_address_old',  OLD.delivery_address,
        'delivery_address_new',  NEW.delivery_address,
        -- coords_effect (3 estados): distingue formato-solo de formato+reubicación real
        'coords_effect',         CASE
          WHEN NEW.delivery_lat IS NOT DISTINCT FROM OLD.delivery_lat
           AND NEW.delivery_lng IS NOT DISTINCT FROM OLD.delivery_lng THEN 'unchanged'
          WHEN NEW.delivery_lat IS NULL AND NEW.delivery_lng IS NULL THEN 'invalidated'
          ELSE 'repositioned'
        END,
        'hour_art',              v_hour,
        'day_of_week_art',       v_dow,
        'origin',                v_origin
      )
    );
  END IF;

  RETURN NEW;
END;
$function$;
