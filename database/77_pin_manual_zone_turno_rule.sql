-- =====================================================================================
-- 77_pin_manual_zone_turno_rule.sql
-- PIN MANUAL (Deploy 1 de 3) — corrección de destino como verdad de campo, con REGLA DE PLATA por turno.
-- Mata el geocode-corrido (43% de los misses del auto-entregado): el operador arrastra el pin del
-- destino en ENVÍOS y la corrección se graba a nivel pedido + reutilizable + Vespa.
--
-- 5 componentes:
--   1) orders.delivery_geocode_source  (flag de origen del punto: 'manual_pin' = corrección humana).
--   2) índice GIN en delivery_settlements.order_ids  (chequeo de turno barato).
--   3) fn_enforce_zone_turno_rule + trigger  (REGLA DE PLATA, compartida por TODAS las vías que
--      hagan UPDATE de orders: pin / Caja / async / lo que sea):
--        - turno ABIERTO (ningún settlement cubre el pedido) + coords nuevas → recalcula delivery_zone_id
--          desde el punto (match_zone_by_coords). El cierre lo convierte en recargo del cadete.
--        - turno CERRADO (existe settlement con order_ids @> [id]) → CONGELA delivery_zone_id = OLD.
--        - delivery_fee NUNCA se toca (7Tres7 = zone_surcharge_paid_by 'business'; el recargo va al
--          cadete vía zona en el cierre, no al fee del cliente).
--      Nombre 'zone_turno' ordena DESPUÉS de 'regeocode' (alfabético r<z) → ve el resultado del regeocode.
--   4) fn_vespa_capture_corrections: tag skill_type='geocode' (+ manual_pin/geocode_verified) cuando la
--      corrección viene del pin (GUC cadete.pin_manual='true'); si no, sigue cayendo en 'zones' como hoy.
--   5) correct_delivery_pin(order_id,lat,lng): RPC que escribe lat/lng/location/geocode_source +
--      arrived_at=NULL si delivering. La ZONA la resuelve el trigger (gate de turno). El RPC no decide plata.
--
-- NO toca: delivery_fee, el evaluador del auto-entregado, el trigger regeocode, orders_to_lucy_addresses.
-- El override de geocode_cache (reuse por texto) va en el Deploy 2 (edge geocode set_manual), porque la
-- clave del cache la calcula el edge (parseGpAddress+normalizeKey) y no se debe duplicar en SQL.
-- =====================================================================================

-- ── 1) Flag de origen (aditivo) ──────────────────────────────────────────────────────
alter table public.orders add column if not exists delivery_geocode_source text;

-- ── 2) Índice GIN para el chequeo de turno (order_ids @> [id]) ────────────────────────
create index if not exists idx_delivery_settlements_order_ids_gin
  on public.delivery_settlements using gin (order_ids);

-- ── 3) Regla de plata por turno (trigger compartido BEFORE UPDATE) ────────────────────
create or replace function public.fn_enforce_zone_turno_rule()
returns trigger
language plpgsql
security definer
set search_path to 'public','pg_catalog'
as $function$
declare
  v_cerrado boolean;
  v_zone uuid;
begin
  if NEW.delivery_type is distinct from 'delivery' then
    return NEW;
  end if;

  -- ¿El pedido ya está liquidado? (turno cerrado = existe un settlement que lo cubre)
  select exists(select 1 from delivery_settlements s where s.order_ids @> array[NEW.id]) into v_cerrado;

  if v_cerrado then
    -- Turno cerrado: la plata ya entró a la rendición → CONGELA la zona. lat/lng/geocode sí se corrigen.
    NEW.delivery_zone_id := OLD.delivery_zone_id;
    return NEW;
  end if;

  -- Turno abierto: si cambiaron las coords (y no son NULL) → recomputa la zona desde el punto nuevo.
  if ((NEW.delivery_lat is distinct from OLD.delivery_lat) or (NEW.delivery_lng is distinct from OLD.delivery_lng))
     and NEW.delivery_lat is not null and NEW.delivery_lng is not null then
    select zone_id into v_zone from match_zone_by_coords(NEW.delivery_lat::float8, NEW.delivery_lng::float8) limit 1;
    NEW.delivery_zone_id := v_zone;
  end if;

  return NEW;
end;
$function$;

drop trigger if exists trg_orders_zone_turno_rule on public.orders;
create trigger trg_orders_zone_turno_rule
  before update on public.orders
  for each row execute function public.fn_enforce_zone_turno_rule();

-- ── 4) Vespa capture: tag 'geocode' para correcciones de pin (GUC cadete.pin_manual) ──
-- 4a) El CHECK de skill_type solo permitía 'zones'/'routes' → agregamos 'geocode'. Sin esto, el INSERT
--     del tag rompe el UPDATE entero del pin (lo cazó la verificación contra DB real). Idempotente.
alter table public.vespa_corrections drop constraint if exists vespa_corrections_skill_type_check;
alter table public.vespa_corrections add constraint vespa_corrections_skill_type_check
  check (skill_type = any (array['zones'::text, 'routes'::text, 'geocode'::text]));

create or replace function public.fn_vespa_capture_corrections()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public','pg_catalog'
as $function$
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
  v_pin boolean;            -- NUEVO: la corrección viene del pin manual
  v_coords_changed boolean; -- NUEVO
  v_skill text;             -- NUEVO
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

  v_pin  := COALESCE(current_setting('cadete.pin_manual', true), '') = 'true';   -- NUEVO
  v_hour := EXTRACT(HOUR FROM (NEW.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires'))::int;
  v_dow  := EXTRACT(DOW  FROM (NEW.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires'))::int;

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
    -- NUEVO: un pin manual con coords nuevas = señal de GEOCODE (training de la capa GP), no de zona.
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
      'manual_pin',         v_pin,                              -- NUEVO
      'geocode_verified',   (v_pin AND v_coords_changed)        -- NUEVO
    );

    INSERT INTO public.vespa_corrections (
      skill_type, entity_type, entity_id, field_name,
      old_value, new_value, corrected_by, context
    ) VALUES (
      v_skill, 'order', NEW.id,                                 -- NUEVO (antes 'zones' fijo)
      array_to_string(v_field_names, ','),
      v_old_values, v_new_values,
      v_corrected_by, v_context
    );
  END IF;

  -- Bloque de rutas (delivery_order) — SIN CAMBIOS.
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

-- ── 5) RPC del pin manual ─────────────────────────────────────────────────────────────
create or replace function public.correct_delivery_pin(p_order_id uuid, p_lat numeric, p_lng numeric)
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_catalog'
as $function$
declare
  o record;
begin
  -- Marca esta transacción como corrección de pin → fn_vespa_capture_corrections taggea 'geocode'.
  perform set_config('cadete.pin_manual', 'true', true);   -- is_local=true → se resetea al cerrar la txn

  select id, delivery_type, status into o from orders where id = p_order_id;
  if not found                       then return jsonb_build_object('ok', false, 'reason', 'order_not_found'); end if;
  if o.delivery_type <> 'delivery'   then return jsonb_build_object('ok', false, 'reason', 'not_delivery'); end if;
  if p_lat is null or p_lng is null  then return jsonb_build_object('ok', false, 'reason', 'bad_coords'); end if;

  update orders set
    delivery_lat            = p_lat,
    delivery_lng            = p_lng,
    delivery_location       = ST_SetSRID(ST_MakePoint(p_lng::float8, p_lat::float8), 4326)::geography,
    delivery_geocode_source = 'manual_pin',
    arrived_at              = case when status = 'delivering' then null else arrived_at end
  where id = p_order_id;
  -- La ZONA la resuelve el trigger fn_enforce_zone_turno_rule (gate de turno).
  -- lucy_addresses (reuse por cliente) y vespa_corrections (training) disparan solos por el UPDATE.

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'lat', p_lat, 'lng', p_lng);
end;
$function$;

grant execute on function public.correct_delivery_pin(uuid, numeric, numeric) to anon;

-- Rollback: drop trigger trg_orders_zone_turno_rule + drop function fn_enforce_zone_turno_rule;
--           re-aplicar la versión anterior de fn_vespa_capture_corrections (sin el tag geocode);
--           drop function correct_delivery_pin; (la columna y el índice son aditivos, se pueden dejar).
