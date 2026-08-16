-- =====================================================================================
-- 142_regla_plata_ruidosa_pin_despacho.sql  (16-ago-2026 — obra "pin en el despacho")
-- Causa raíz #5748: la regla de plata (mig 77) congelaba la zona de un pedido ya
-- liquidado EN SILENCIO — Caja decía "guardado", la DB lo deshacía, Plata mostraba otra
-- cosa. Dos piezas:
--
--   (a) correct_delivery_pin v2: devuelve `zone_frozen` (¿el pedido ya está liquidado?)
--       y `zone_id` FINAL (leído post-UPDATE, después de los triggers). La UI ahora
--       puede avisar RUIDOSO "pin corregido pero zona congelada" en vez de mentir ✅.
--       Misma firma y semántica de escritura que v1 (mig 77): la zona la sigue
--       resolviendo el trigger; el RPC no decide plata.
--
--   (b) fn_enforce_zone_turno_rule v3: con turno ABIERTO y coords nuevas, si el UPDATE
--       además trae zona EXPLÍCITA humana (`zone_source` in 'manual'/'barrio_alias'),
--       se RESPETA — antes el recálculo pisaba la zona fija de barrio del resolutor
--       (📍 despacho) sin que nadie lo viera (misma clase de silencio que el #5748).
--       Con turno CERRADO sigue congelando, pero ahora con RAISE WARNING en el log
--       cuando descarta un cambio de zona (fallas ruidosas, también server-side).
--
-- NO toca: delivery_fee, evaluador auto-entregado, regeocode, lucy, vespa capture.
-- =====================================================================================

-- ── (b) Regla de plata v3 ─────────────────────────────────────────────────────────────
create or replace function public.fn_enforce_zone_turno_rule()
returns trigger
language plpgsql
security definer
set search_path to 'public','pg_catalog'
as $function$
declare
  v_cerrado boolean;
begin
  if NEW.delivery_type is distinct from 'delivery' then
    return NEW;
  end if;

  -- ¿El pedido ya está liquidado? (existe settlement que lo cubre) → CONGELA la zona.
  select exists(select 1 from delivery_settlements s where s.order_ids @> array[NEW.id]) into v_cerrado;
  if v_cerrado then
    if NEW.delivery_zone_id is distinct from OLD.delivery_zone_id then
      raise warning 'zone_turno: pedido % ya liquidado — cambio de zona % -> % DESCARTADO (regla de plata)',
        NEW.id, OLD.delivery_zone_id, NEW.delivery_zone_id;
    end if;
    NEW.delivery_zone_id := OLD.delivery_zone_id;
    return NEW;
  end if;

  -- Turno abierto + coords nuevas no-NULL → zona desde el punto…
  if ((NEW.delivery_lat is distinct from OLD.delivery_lat) or (NEW.delivery_lng is distinct from OLD.delivery_lng))
     and NEW.delivery_lat is not null and NEW.delivery_lng is not null then
    -- …salvo zona EXPLÍCITA humana en el mismo UPDATE (resolutor: barrio fija / manual).
    if NEW.delivery_zone_id is distinct from OLD.delivery_zone_id
       and NEW.zone_source in ('manual', 'barrio_alias') then
      return NEW;
    end if;
    NEW.delivery_zone_id := fn_detect_zone_for_business(NEW.delivery_lat::float8, NEW.delivery_lng::float8, NEW.business_id);
  end if;

  return NEW;
end;
$function$;

-- ── (a) correct_delivery_pin v2 ───────────────────────────────────────────────────────
create or replace function public.correct_delivery_pin(p_order_id uuid, p_lat numeric, p_lng numeric)
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_catalog'
as $function$
declare
  o record;
  v_frozen boolean;
  v_zone uuid;
begin
  -- Marca la txn como corrección de pin → vespa capture taggea 'geocode' (mig 77).
  perform set_config('cadete.pin_manual', 'true', true);

  select id, delivery_type, status into o from orders where id = p_order_id;
  if not found                       then return jsonb_build_object('ok', false, 'reason', 'order_not_found'); end if;
  if o.delivery_type <> 'delivery'   then return jsonb_build_object('ok', false, 'reason', 'not_delivery'); end if;
  if p_lat is null or p_lng is null  then return jsonb_build_object('ok', false, 'reason', 'bad_coords'); end if;

  -- ¿Liquidado? (mismo predicado que el trigger — para poder AVISAR en la UI)
  select exists(select 1 from delivery_settlements s where s.order_ids @> array[p_order_id]) into v_frozen;

  update orders set
    delivery_lat            = p_lat,
    delivery_lng            = p_lng,
    delivery_location       = ST_SetSRID(ST_MakePoint(p_lng::float8, p_lat::float8), 4326)::geography,
    delivery_geocode_source = 'manual_pin',
    arrived_at              = case when status = 'delivering' then null else arrived_at end
  where id = p_order_id;
  -- La ZONA la resuelve el trigger (gate de turno). Acá solo LEEMOS el resultado final.

  select delivery_zone_id into v_zone from orders where id = p_order_id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'lat', p_lat, 'lng', p_lng,
                            'zone_id', v_zone, 'zone_frozen', v_frozen);
end;
$function$;

-- (CREATE OR REPLACE preserva el GRANT EXECUTE a anon de la mig 77.)

-- Rollback: re-aplicar las versiones de la mig 77 (fn_enforce_zone_turno_rule v1 con
-- match_zone_by_coords → HOY sería la variante con fn_detect_zone_for_business, ver DB;
-- correct_delivery_pin v1 sin zone_frozen/zone_id).
