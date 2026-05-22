-- ============================================================================
-- Migration 50 - Fix patrón PostgREST headers (request.headers JSON)
-- Sprint 4.1 - Root cause smoke E2E failure
-- ============================================================================
-- Bug descubierto en smoke E2E real (22-may noche):
--
-- Postgres NO permite GUCs (custom parameters) con guiones en el nombre.
-- Error literal del catalog:
--   ERROR: 42602: invalid configuration parameter name "request.header.x-encargado-id"
--   DETAIL: Custom parameter names must be two or more simple identifiers
--           separated by dots.
--
-- PostgREST está sujeto a la misma regla. NO puede setear el GUC
-- `request.header.x-encargado-id` cuando recibe el header HTTP. Las policies
-- y triggers que leian ese GUC obtenian siempre NULL.
--
-- Resultado: la policy de Migration 49 fallaba en silencio (UPDATE returned 0
-- rows aunque el cliente enviara el header correctamente). El trigger de
-- Migration 46 dejaba siempre `corrected_by=NULL` aunque viniera del cliente
-- dbEncargado con header.
--
-- Fix: usar el GUC válido `request.headers` (plural, sin guiones) que
-- PostgREST sí popula como JSON object con todos los headers (keys en
-- lowercase). Acceso al header específico via JSON path:
--   current_setting('request.headers', true)::json ->> 'x-encargado-id'
--
-- COALESCE con '{}' defensive: si `request.headers` es NULL (ej. SET LOCAL
-- desde SQL sin request context), el ::json no rompe.
--
-- Validación post-apply (22-may):
--   curl PATCH con header x-encargado-id  → HTTP 200, 1 row updated ✅
--   curl PATCH sin header                  → HTTP 200, 0 rows ✅
--
-- Aplica a 2 objetos:
-- (a) Policy vespa_questions_anon_answer (Migration 49 reescrita)
-- (b) Function fn_vespa_capture_corrections (Migration 44 + 46 reescrita)

-- ─── (a) Re-crear policy ────────────────────────────────────────────────────
DROP POLICY "vespa_questions_anon_answer" ON public.vespa_questions;

CREATE POLICY "vespa_questions_anon_answer" ON public.vespa_questions
FOR UPDATE
TO anon
USING (
  NULLIF(
    COALESCE(current_setting('request.headers', true), '{}')::json ->> 'x-encargado-id',
    ''
  ) IS NOT NULL
)
WITH CHECK (
  NULLIF(
    COALESCE(current_setting('request.headers', true), '{}')::json ->> 'x-encargado-id',
    ''
  ) IS NOT NULL
);

COMMENT ON POLICY "vespa_questions_anon_answer" ON public.vespa_questions IS
  'Sprint 4.1 fix - lee header HTTP via current_setting(request.headers JSON)->>name. GUC names con guiones invalidos en Postgres -> policy original siempre fallaba. Endurecer en Sprint 6 con auth real.';

-- ─── (b) Re-crear trigger function ──────────────────────────────────────────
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

  -- Sprint 4.1 fix: leer header via request.headers JSON (no request.header.X)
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
