-- ============================================================================
-- Migración 79 — Vespa: capturar corrección de FORMATO/TEXTO de dirección (vía 2)
-- ============================================================================
-- CONTEXTO: el feed a Vespa (trigger trg_vespa_capture_corrections) hoy NO escucha
-- delivery_address → las correcciones de TEXTO/formato GP no llegan al agente. Y
-- aun cuando una edición de texto arrastra coords, el TEXTO VIEJO se descarta (la
-- mitad del aprendizaje). Esta migración agrega la captura del PAR (OLD→NEW) con un
-- skill_type dedicado 'address_format', sin tocar las vías que andan.
--
-- ADITIVA Y NO DESTRUCTIVA:
--   - Bloques de coords/zona ('geocode'/'zones') y routes: LÓGICA INTACTA.
--     Único agregado a esos bloques = la clave context.origin (human/auto), aprobada.
--   - Pin manual (geocode vía RPC+GUC) y zona (zones) salen igual que hoy.
--   - NO toca notify_only del auto-entregado. NO toca el front. NO toca el cache.
--
-- DECISIONES (Nico, 2026-06-29):
--   A. skill_type='address_format' (NO 'geocode': dónde-cae-el-punto ≠ cómo-se-escribe).
--   B. entity_type='order' (consistente con el resto).
--   C. Backfill de context.origin en las 838 filas históricas → MIGRACIÓN APARTE (no acá).
--   D. Guard de fill-in: OLD vacío → NO emitir (sin texto viejo no hay "pregunta").
--
-- Se ejecuta dentro de la transacción de la migración → el DROP+CREATE del trigger
-- es atómico (no hay ventana sin trigger visible a otras sesiones).
-- ============================================================================

-- 1) CHECK += 'address_format' (sino el INSERT explota — mismo gotcha que con 'geocode')
ALTER TABLE public.vespa_corrections DROP CONSTRAINT vespa_corrections_skill_type_check;
ALTER TABLE public.vespa_corrections ADD CONSTRAINT vespa_corrections_skill_type_check
  CHECK (skill_type = ANY (ARRAY['zones'::text, 'routes'::text, 'geocode'::text, 'address_format'::text]));

-- 2) Función: bloques viejos byte-idénticos (+ context.origin) + bloque address_format nuevo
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
  v_origin text;  -- NUEVO (punto 4): 'human' | 'auto' para que Vespa filtre limpio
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

  -- NUEVO (punto 4): humano si hay autor resuelto (GUC/header) o si es pin manual; sino automático.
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
      'origin',             v_origin   -- NUEVO (punto 4)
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
        'origin',               v_origin   -- NUEVO (punto 4)
      )
    );
  END IF;

  -- ── VÍA 2 (NUEVO): corrección de FORMATO/TEXTO de dirección (par OLD→NEW). ──
  -- Bloque INDEPENDIENTE: co-dispara con el bloque de coords (caso b) sin pisarlo.
  -- Guard de fill-in (decisión D): sin texto viejo no hay "pregunta" → no se aprende.
  -- btrim en ambos lados mata el ruido de solo-espacios (defensa server-side).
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
      jsonb_build_object('delivery_address', OLD.delivery_address),  -- la mitad que hoy se pierde
      jsonb_build_object('delivery_address', NEW.delivery_address),
      v_corrected_by,
      jsonb_build_object(
        'order_number',          NEW.order_number,
        'customer_id',           NEW.customer_id,
        'delivery_address_old',  OLD.delivery_address,
        'delivery_address_new',  NEW.delivery_address,
        'coords_also_changed',   (NEW.delivery_lat IS DISTINCT FROM OLD.delivery_lat
                                  OR NEW.delivery_lng IS DISTINCT FROM OLD.delivery_lng),
        'hour_art',              v_hour,
        'day_of_week_art',       v_dow,
        'origin',                v_origin
      )
    );
  END IF;

  RETURN NEW;
END;
$function$;

-- 3) Trigger: agregar delivery_address al OF (no se puede ALTER la lista → DROP+CREATE atómico)
DROP TRIGGER IF EXISTS trg_vespa_capture_corrections ON public.orders;
CREATE TRIGGER trg_vespa_capture_corrections
  AFTER UPDATE OF delivery_zone_id, delivery_lat, delivery_lng, delivery_order, delivery_address
  ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.fn_vespa_capture_corrections();
