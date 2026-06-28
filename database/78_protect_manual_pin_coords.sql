-- =====================================================================================
-- 78_protect_manual_pin_coords.sql
-- TRIGGER UNIVERSAL — la ubicación que el operador mueve a mano (pin) queda FINAL: protege
-- orders.delivery_lat/lng marcadas con delivery_geocode_source='manual_pin' contra CUALQUIER
-- escritor (el async process-geocode-queue, Caja, código futuro) — no solo el async.
--
-- Se descubrió que el flag manual_pin en orders NO protegía nada: el async re-geocodeaba y pisaba
-- las coords manuales (probado: movió −35.67 → −35.65). El guard del edge solo cubría geocode_cache.
--
-- REGLA (decisión de Nico):
--   * OLD no es manual_pin → no tocamos nada (operación normal intacta).
--   * Viene del RPC correct_delivery_pin (GUC cadete.pin_manual='true') → dejar pasar (Nico re-mueve a propósito).
--   * Cambió el TEXTO de la dirección (delivery_address distinto) → LIBERAR el pin: limpiar el flag y
--     dejar re-geocodear (editar texto = el lugar cambió).
--   * manual_pin + cambian coords + NO del RPC + texto NO cambió → PROTEGER: revertir lat/lng/location
--     Y zone_id a OLD (el async escribe coords+zona juntas; revertir solo coords dejaría la zona incoherente).
--
-- ORDEN: nombre 'protect' ordena ANTES de 'regeocode' y 'zone_turno' (alfabético p<r<z). Así, en una
-- pisada del async, protect revierte a OLD y zone_turno ve "coords sin cambio" → no recalcula (queda OLD).
-- Overhead: para pedidos normales (no manual_pin) sale en la 1ra línea, sin lookups. notify_only no se toca.
-- =====================================================================================

create or replace function public.fn_protect_manual_pin_coords()
returns trigger
language plpgsql
security definer
set search_path to 'public','pg_catalog'
as $function$
declare
  v_from_rpc boolean;
  v_text_changed boolean;
  v_coords_changed boolean;
begin
  -- Solo nos importa si el pedido YA tenía pin manual.
  if OLD.delivery_geocode_source is distinct from 'manual_pin' then
    return NEW;
  end if;

  -- ¿Viene del RPC correct_delivery_pin? → Nico re-mueve el pin a propósito → dejar pasar.
  v_from_rpc := coalesce(current_setting('cadete.pin_manual', true), '') = 'true';
  if v_from_rpc then
    return NEW;
  end if;

  -- ¿Cambió el TEXTO de la dirección? → el lugar cambió → LIBERAR el pin (re-geocodea normal).
  v_text_changed := NEW.delivery_address is distinct from OLD.delivery_address;
  if v_text_changed then
    NEW.delivery_geocode_source := null;
    return NEW;
  end if;

  -- manual_pin + cambio de coords + NO del RPC + texto NO cambió → PROTEGER: revertir todo a OLD.
  v_coords_changed := (NEW.delivery_lat is distinct from OLD.delivery_lat)
                   or (NEW.delivery_lng is distinct from OLD.delivery_lng);
  if v_coords_changed then
    NEW.delivery_lat      := OLD.delivery_lat;
    NEW.delivery_lng      := OLD.delivery_lng;
    NEW.delivery_location := OLD.delivery_location;
    NEW.delivery_zone_id  := OLD.delivery_zone_id;  -- coords + zona coherentes (ambas OLD)
  end if;

  return NEW;
end;
$function$;

drop trigger if exists trg_orders_protect_manual_pin on public.orders;
create trigger trg_orders_protect_manual_pin
  before update on public.orders
  for each row execute function public.fn_protect_manual_pin_coords();

-- Rollback: drop trigger trg_orders_protect_manual_pin; drop function fn_protect_manual_pin_coords();
