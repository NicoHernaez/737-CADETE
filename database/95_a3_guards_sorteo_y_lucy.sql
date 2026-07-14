-- 95_a3_guards_sorteo_y_lucy.sql
-- 2026-07-14 — F0/multi-tenant Etapa A3: blindar por tenant los 2 triggers 7Tres7-específicos
-- que hoy dependían de un guard IMPLÍCITO (por campos), no explícito por tenant.
--
-- Auditoría A3 (4 triggers sobre orders):
--   · auto_release_dining_table → (a) ya seguro: guard por table_id (VERDE=delivery, table_id NULL).
--   · fn_vespa_capture_corrections → (a) ya seguro: el stamp BEFORE INSERT (fn_stamp_merchant_vespa)
--     deriva merchant_id del business_id del pedido → corrección de VERDE queda atribuida a VERDE.
--   · fn_notify_sorteo_on_confirmed → (b) FIX ACÁ: el WHEN filtra por campos (source/sorteo_opt_in),
--     safe hoy pero implícito. Se agrega guard EXPLÍCITO por tenant.
--   · orders_to_lucy_addresses → (b) FIX ACÁ: Lucy es subsistema 7Tres7 (local/zonas/surcharge
--     hardcodeados + tabla sin columna de tenant). Guard antes de la parte Lucy; el sync a customers
--     (genérico) sigue corriendo para todos.
--
-- Criterio general (A3): todo trigger sobre tablas COMPARTIDAS declara a qué tenant sirve — guard
-- explícito o scoping, NUNCA implícito. Un UUID hardcodeado en un guard RESTRICTIVO de un subsistema
-- tenant-específico es correcto y honesto; lo prohibido es el hardcode como DEFAULT de estampado.

-- ── ① SORTEO: guard por tenant en el WHEN del trigger (la función no cambia) ──────────────────────
CREATE OR REPLACE TRIGGER trg_notify_sorteo_on_confirmed
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW
  WHEN (
    (NEW.status = 'confirmed'::order_status)
    AND (OLD.status IS DISTINCT FROM 'confirmed'::order_status)
    AND (NEW.source = 'web_app'::text)
    AND (NEW.total > (0)::numeric)
    AND (NEW.sorteo_notified_at IS NULL)
    AND (NEW.sorteo_opt_in = true)
    -- A3: solo 7Tres7. NULL-tolerante: el histórico (3147 pedidos feb-jun) NO tiene business_id
    -- estampado y ES de 7Tres7 (único tenant) → NULL cuenta como 7Tres7. Solo excluye un tenant
    -- CONOCIDO y distinto (VERDE = business_id no-null ≠ d162fbc2). Backfill de orders.business_id = deuda Etapa C.
    AND (NEW.business_id IS NULL OR NEW.business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid)
  )
  EXECUTE FUNCTION fn_notify_sorteo_on_confirmed();

-- ── ② LUCY: early return antes de la parte lucy_addresses (el sync a customers, genérico, ya corrió) ──
CREATE OR REPLACE FUNCTION public.orders_to_lucy_addresses()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_phone text;
  v_phone_digits text;
  v_nombre text;
  v_existe_id uuid;
  v_addr_geo text;
  v_distancia_m integer;
  v_zone_int integer;
  v_comment text;
  LOCAL_LAT constant float := -35.6605;
  LOCAL_LNG constant float := -63.7542;
BEGIN
  -- PARTE 1 (GENÉRICA, corre para TODO tenant): al EDITAR la dirección de un pedido existente,
  -- se pega la corrección a la ficha del cliente (customers.address) para que el próximo pedido
  -- autocomplete con la versión corregida. Sin geografía hardcodeada → válido para cualquier negocio.
  IF TG_OP = 'UPDATE'
     AND NEW.customer_id IS NOT NULL
     AND NEW.delivery_address IS DISTINCT FROM OLD.delivery_address
     AND NEW.delivery_address IS NOT NULL
     AND length(TRIM(NEW.delivery_address)) > 3 THEN
    UPDATE public.customers
    SET address = TRIM(NEW.delivery_address),
        address_notes = COALESCE(NULLIF(TRIM(NEW.delivery_notes), ''), address_notes),
        updated_at = NOW()
    WHERE id = NEW.customer_id;
  END IF;

  -- GUARD MULTI-TENANT (A3): la parte lucy_addresses de abajo es un subsistema de 7Tres7 (local/zonas/
  -- surcharge hardcodeados + tabla lucy_addresses SIN columna de tenant). Un 2º negocio tendrá su propia
  -- capa de inteligencia de direcciones → acá se corta ANTES del upsert Lucy. El sync a customers (arriba)
  -- ya corrió para todos.
  -- NULL-tolerante: el histórico (3147 pedidos) tiene business_id NULL y ES de 7Tres7 (único tenant) →
  -- NULL cuenta como 7Tres7 (NO se saltea). Solo saltea un tenant CONOCIDO y distinto (no-null ≠ d162fbc2).
  IF NEW.business_id IS NOT NULL
     AND NEW.business_id <> 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid THEN
    RETURN NEW;
  END IF;

  -- PARTE 2 (7Tres7): upsert en lucy_addresses.
  IF NEW.customer_id IS NULL OR NEW.delivery_address IS NULL
     OR length(TRIM(NEW.delivery_address)) <= 3 THEN
    RETURN NEW;
  END IF;

  SELECT phone, name INTO v_phone, v_nombre FROM public.customers WHERE id = NEW.customer_id;
  IF v_phone IS NULL THEN RETURN NEW; END IF;
  v_phone_digits := right(regexp_replace(v_phone, '[^0-9]', '', 'g'), 10);
  v_addr_geo := TRIM(NEW.delivery_address);
  v_comment := NULLIF(TRIM(NEW.delivery_notes), '');

  IF NEW.delivery_lat IS NOT NULL AND NEW.delivery_lng IS NOT NULL THEN
    v_distancia_m := round(
      ST_Distance(
        ST_SetSRID(ST_MakePoint(LOCAL_LNG, LOCAL_LAT), 4326)::geography,
        ST_SetSRID(ST_MakePoint(NEW.delivery_lng::float, NEW.delivery_lat::float), 4326)::geography
      )::numeric);
    v_zone_int := CASE
      WHEN v_distancia_m <= 1500 THEN 1
      WHEN v_distancia_m <= 2200 THEN 2
      WHEN v_distancia_m <= 2800 THEN 3
      WHEN v_distancia_m <= 3500 THEN 4
    END;
  END IF;

  SELECT id INTO v_existe_id
  FROM public.lucy_addresses
  WHERE customer_id = NEW.customer_id AND address_geocoded = v_addr_geo
  LIMIT 1;

  IF v_existe_id IS NOT NULL THEN
    UPDATE public.lucy_addresses SET
      lat = COALESCE(NEW.delivery_lat::numeric, lat),
      lng = COALESCE(NEW.delivery_lng::numeric, lng),
      distance_m = COALESCE(v_distancia_m, distance_m),
      zone_id = COALESCE(v_zone_int, zone_id),
      address_comment = COALESCE(v_comment, address_comment),
      geocode_found = (NEW.delivery_lat IS NOT NULL) OR geocode_found,
      in_gp_bbox = COALESCE(in_gp_bbox, NEW.delivery_lat IS NOT NULL),
      updated_at = NOW()
    WHERE id = v_existe_id;
  ELSE
    INSERT INTO public.lucy_addresses (
      phone, phone_digits, customer_id, source, nombre,
      address_raw, address_geocoded, address_comment, lat, lng,
      zone_id, distance_m, surcharge,
      geocode_source, geocode_found, in_gp_bbox
    ) VALUES (
      v_phone, v_phone_digits, NEW.customer_id, 'order', v_nombre,
      v_addr_geo, v_addr_geo, v_comment, NEW.delivery_lat::numeric, NEW.delivery_lng::numeric,
      v_zone_int, v_distancia_m,
      CASE v_zone_int WHEN 1 THEN 0 WHEN 2 THEN 500 WHEN 3 THEN 1000 WHEN 4 THEN 1500 END,
      'order', NEW.delivery_lat IS NOT NULL, NEW.delivery_lat IS NOT NULL
    );
  END IF;

  RETURN NEW;
END;
$function$;
