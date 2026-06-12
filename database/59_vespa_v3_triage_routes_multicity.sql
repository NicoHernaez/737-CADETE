-- ============================================================================
-- Migration 59 — Vespa v3: triage + skill 'routes' + multi-ciudad
-- ============================================================================
-- 1. Habilita skill 'routes' en los CHECKs de vespa_* (ANTES de cualquier
--    referencia — lección feedback_enum_in_trigger_order).
-- 2. Columnas de auditoría del triage en vespa_corrections (vespa-ask v3
--    decide ASK / SILENT_CONFIRM / SILENT_LEARN / SKIP y deja el rastro acá).
-- 3. priority_note en vespa_suggestions (observación de recorrido de
--    vespa-resolve v3 "ingeniera de tránsito").
-- 4. business_config.address_system: 'numbered_grid' (Pico: calles por número)
--    vs 'named_streets' (default para ciudades nuevas). Los prompts de Vespa
--    se arman desde acá — nada hardcodeado a General Pico.
-- 5. fn_vespa_capture_corrections captura también reordenamientos manuales del
--    recorrido (delivery_order) como skill 'routes'. Excluye el alta inicial
--    del batch TSP (GUC cadete.skip_audit_trigger) y posiciones nuevas (NULL→n).
-- 6. fn_vespa_ask_async: el gate de zona aplica solo a skill 'zones'; para
--    'routes' agrega dedupe de 2 minutos (un swap genera 2 updates).

-- ---------------------------------------------------------------------------
-- 1. CHECKs de skill_type: 'zones' → ('zones','routes')
-- ---------------------------------------------------------------------------
ALTER TABLE public.vespa_corrections DROP CONSTRAINT IF EXISTS vespa_corrections_skill_type_check;
ALTER TABLE public.vespa_corrections ADD CONSTRAINT vespa_corrections_skill_type_check
  CHECK (skill_type IN ('zones', 'routes'));

ALTER TABLE public.vespa_lessons DROP CONSTRAINT IF EXISTS vespa_lessons_skill_type_check;
ALTER TABLE public.vespa_lessons ADD CONSTRAINT vespa_lessons_skill_type_check
  CHECK (skill_type IN ('zones', 'routes'));

ALTER TABLE public.vespa_questions DROP CONSTRAINT IF EXISTS vespa_questions_skill_type_check;
ALTER TABLE public.vespa_questions ADD CONSTRAINT vespa_questions_skill_type_check
  CHECK (skill_type IN ('zones', 'routes'));

-- ---------------------------------------------------------------------------
-- 2. Auditoría del triage (vespa-ask v3)
-- ---------------------------------------------------------------------------
ALTER TABLE public.vespa_corrections
  ADD COLUMN IF NOT EXISTS triage_action text,
  ADD COLUMN IF NOT EXISTS triage_reasoning text;

-- ---------------------------------------------------------------------------
-- 3. Nota de recorrido/prioridad en sugerencias (vespa-resolve v3)
-- ---------------------------------------------------------------------------
ALTER TABLE public.vespa_suggestions
  ADD COLUMN IF NOT EXISTS priority_note text;

-- ---------------------------------------------------------------------------
-- 4. Sistema de direcciones por negocio (multi-ciudad)
-- ---------------------------------------------------------------------------
ALTER TABLE public.business_config
  ADD COLUMN IF NOT EXISTS address_system text NOT NULL DEFAULT 'named_streets';
ALTER TABLE public.business_config DROP CONSTRAINT IF EXISTS chk_business_address_system;
ALTER TABLE public.business_config ADD CONSTRAINT chk_business_address_system
  CHECK (address_system IN ('numbered_grid', 'named_streets'));

UPDATE public.business_config SET address_system = 'numbered_grid' WHERE city = 'General Pico';

-- ---------------------------------------------------------------------------
-- 5. Captura de correcciones: + reordenamientos de recorrido (skill 'routes')
-- ---------------------------------------------------------------------------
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
BEGIN
  -- corrected_by compartido: GUC del RPC (Migration 35) o header PostgREST (Migration 50)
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

  v_hour := EXTRACT(HOUR FROM (NEW.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires'))::int;
  v_dow  := EXTRACT(DOW  FROM (NEW.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires'))::int;

  -- A) skill 'zones': delivery_zone_id / delivery_lat / delivery_lng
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
  END IF;

  -- B) skill 'routes' (Vespa v3): reordenamiento MANUAL del recorrido.
  --    Excluye: alta inicial de posición (NULL→n, batch o individual) y el
  --    despacho batch TSP (dispatch_orders_batch setea cadete.skip_audit_trigger).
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
        'day_of_week_art',      v_dow
      )
    );
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_vespa_capture_corrections ON public.orders;
CREATE TRIGGER trg_vespa_capture_corrections
  AFTER UPDATE OF delivery_zone_id, delivery_lat, delivery_lng, delivery_order
  ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.fn_vespa_capture_corrections();

-- ---------------------------------------------------------------------------
-- 6. fn_vespa_ask_async: gate por skill + dedupe routes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_vespa_ask_async()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog', 'net'
AS $function$
DECLARE
  v_zone uuid;
BEGIN
  IF NEW.processed = true THEN
    RETURN NEW;
  END IF;

  IF NEW.skill_type = 'zones' AND NEW.corrected_by IS NULL THEN
    -- automático: solo triagear si quedó sin zona
    SELECT delivery_zone_id INTO v_zone FROM public.orders WHERE id = NEW.entity_id;
    IF v_zone IS NOT NULL THEN
      RETURN NEW;  -- automático con zona OK → ni gastar API
    END IF;
  END IF;

  -- dedupe por pedido: ajustes en ráfaga sobre el mismo pedido no re-triagean
  IF EXISTS (
    SELECT 1 FROM public.vespa_corrections
    WHERE entity_id = NEW.entity_id
      AND skill_type = NEW.skill_type
      AND id <> NEW.id
      AND corrected_at > now() - interval '15 minutes'
  ) THEN
    RETURN NEW;
  END IF;

  IF NEW.skill_type = 'routes' THEN
    -- dedupe: un swap genera 2 updates (el pedido movido + el desplazado),
    -- y un reordenamiento en ráfaga no necesita triage por cada toque
    IF EXISTS (
      SELECT 1 FROM public.vespa_corrections
      WHERE skill_type = 'routes'
        AND id <> NEW.id
        AND corrected_at > now() - interval '2 minutes'
    ) THEN
      RETURN NEW;
    END IF;
  END IF;

  PERFORM net.http_post(
    url := 'https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/vespa-ask',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('correction_id', NEW.id),
    timeout_milliseconds := 5000
  );

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'vespa-ask async call failed for correction %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$function$;
