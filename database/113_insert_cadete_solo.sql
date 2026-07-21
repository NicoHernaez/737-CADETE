-- =============================================================================
-- Migración 113 — RPC insert_cadete_solo (Bloque A2: "Soy cadete" deja de ser dead-end)
--
-- *** APLICADA 21-jul-2026 (Bloque A2 de la jornada). ***
--
-- QUÉ HACE: alta real del CADETE SOLO (spec SPEC-ONBOARDING-NAVEGACION §1 puerta
-- "Soy cadete" + ajustes de Nico 21-jul). Crea atómico:
--   · `business_config` operator_type='independent_courier', plan trial 60 días.
--   · `staff` = el cadete como DUEÑO de su tenant, con rol 'cadete' (NO encargado):
--     así la política de PIN por rol de login_por_telefono le da exactamente lo que
--     pide la spec — PIN OPCIONAL (sin PIN entra directo, con PIN se lo pide).
--     Principio: "el PIN aparece cuando aparece la responsabilidad sobre otros";
--     la ESCALADA (sumar cadetes / crear grupo ⇒ PIN obligatorio en ese momento)
--     se implementa con esas acciones, no acá.
--   · `delivery_zones` = base + anillos que configuró en la pantalla "Así cobrás"
--     (o defaults). El centro es NOMINAL (su GPS al alta o centro de la ciudad):
--     el MOTOR de cobro por origen móvil pedido-a-pedido (Modelo A) es obra aparte
--     ya anotada — la pantalla ya habla ese idioma.
--   · intake-key auto-provisionada (mig 109) → pantalla "Así te llegan los pedidos".
--
-- NOTAS DE DISEÑO:
--   · `business_config.email` es NOT NULL y el alta cadete no pide email (spec:
--     teléfono+nombre+PIN) → email SENTINEL derivado del teléfono
--     ('cadete-<dígitos>@alta.cadeteok.com') hasta que exista captura de email.
--   · Guard: UN tenant de cadete solo por teléfono (re-alta → 'ya_tenes_cuenta').
--     El mismo teléfono puede seguir siendo empleado/miembro en otros tenants
--     (multi-fila = chooser Etapa E).
--   · trip_fee del staff = precio base por envío ("Así cobrás").
-- =============================================================================

CREATE OR REPLACE FUNCTION public.insert_cadete_solo(payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  p jsonb := coalesce(payload, '{}'::jsonb);
  v_name   text := nullif(trim(p->>'name'),'');
  v_digits text := regexp_replace(coalesce(p->>'phone',''), '\D', '', 'g');
  v_pin    text := nullif(trim(coalesce(p->>'pin_hash','')),'');
  v_lat double precision := nullif(p->>'lat','')::double precision;
  v_lng double precision := nullif(p->>'lng','')::double precision;
  v_fee numeric := coalesce(nullif(p->>'base_fee','')::numeric, 3500);
  v_email text; v_slug text; v_bid uuid; v_staff uuid; v_zones int := 0;
  v_intake jsonb := null;
begin
  if v_name is null then return jsonb_build_object('ok',false,'error','name_required'); end if;
  if length(v_digits) < 8 then return jsonb_build_object('ok',false,'error','phone_invalido'); end if;
  if v_lat is null or v_lng is null then return jsonb_build_object('ok',false,'error','ubicacion_required'); end if;
  if v_fee < 0 or v_fee > 1000000 then return jsonb_build_object('ok',false,'error','base_fee_invalido'); end if;

  -- Un solo tenant de cadete solo por teléfono.
  if exists (
    select 1 from staff s join business_config b on b.id = s.business_id
    where b.operator_type = 'independent_courier' and b.is_active
      and s.is_active is not false
      and right(regexp_replace(coalesce(s.phone,''),'\D','','g'), 10) = right(v_digits, 10)
  ) then return jsonb_build_object('ok',false,'error','ya_tenes_cuenta'); end if;

  v_email := 'cadete-' || v_digits || '@alta.cadeteok.com';  -- sentinel (email NOT NULL, alta sin email)
  v_slug := 'cadete-' || trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text,'-',''),1,6);

  insert into business_config (
    business_name, slug, email, phone, city, province, country, location,
    operator_type, locale, timezone, region, plan, trial_ends_at, zone_surcharge_paid_by, is_active
  ) values (
    v_name, v_slug, v_email, v_digits,
    coalesce(nullif(trim(p->>'city'),''),'General Pico'), 'La Pampa', 'Argentina',
    ST_SetSRID(ST_MakePoint(v_lng, v_lat),4326)::geography,
    'independent_courier', 'es-AR', 'America/Argentina/Buenos_Aires', 'AR-LP',
    'trial', now() + interval '60 days', 'customer', true
  ) returning id into v_bid;

  insert into staff (name, phone, role, pin_hash, is_active, business_id, trip_fee)
  values (v_name, v_digits, 'cadete', v_pin, true, v_bid, v_fee)
  returning id into v_staff;

  if (p ? 'zones') and jsonb_typeof(p->'zones')='array' and jsonb_array_length(p->'zones') > 0 then
    insert into delivery_zones (name, polygon, surcharge, sort_order, is_active, business_id)
    select coalesce(nullif(trim(z->>'name'),''), 'Zona '||(ord-1)),
           jsonb_build_object('type','circle','center', jsonb_build_array(v_lat, v_lng), 'radius', (z->>'radius')::numeric),
           coalesce((z->>'surcharge')::int, 0), coalesce((z->>'sort_order')::int, ord::int), true, v_bid
    from jsonb_array_elements(p->'zones') with ordinality as t(z, ord);
    get diagnostics v_zones = row_count;
  else
    insert into delivery_zones (name, polygon, surcharge, sort_order, is_active, business_id)
    select d.name, jsonb_build_object('type','circle','center', jsonb_build_array(v_lat, v_lng), 'radius', d.radius),
           d.surcharge, d.sort_order, true, v_bid
    from (values ('Zona 0',1000,-500,1),('Zona 1 (sin agregado)',1500,0,2),('Zona 2',2200,500,3),
                 ('Zona 3',2800,1000,4),('Zona 4',3500,1500,5)) d(name, radius, surcharge, sort_order);
    get diagnostics v_zones = row_count;
  end if;

  v_intake := provision_intake_integration(v_bid, 'form');

  return jsonb_build_object('ok',true,'business_id',v_bid,'staff_id',v_staff,'slug',v_slug,
                            'zones',v_zones,
                            'intake_key', v_intake->>'intake_key',
                            'intake_ok', coalesce((v_intake->>'ok')::boolean, false));
exception when others then
  return jsonb_build_object('ok',false,'error','exception','detail', sqlerrm);
end;
$function$;

REVOKE ALL ON FUNCTION public.insert_cadete_solo(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.insert_cadete_solo(jsonb) TO anon, authenticated;

COMMENT ON FUNCTION public.insert_cadete_solo(jsonb) IS
  'Alta del cadete solo (spec onboarding §"Soy cadete"): tenant independent_courier (trial 60d) + staff dueño rol cadete (PIN opcional) + zonas base+anillos + intake-key. Un tenant por teléfono.';

-- =============================================================================
-- SMOKE (con limpieza; ver sesión 21-jul en CONTEXT-PACK):
--  S1 alta SIN pin (rollback) → ok, staff sin pin_hash, 5 zonas, intake_key no nulo.
--  S2 alta CON pin (rollback) → ok, pin_hash guardado.
--  S3 re-alta mismo teléfono → 'ya_tenes_cuenta'.
--  S4 login_por_telefono del ZZTEST sin pin → 'ok' directo; con pin → 'requiere_pin' → hash → 'ok'.
--  E2E real ZZTEST (committed) → verificar → DELETE residuo cero.
-- ROLLBACK de la mig: DROP FUNCTION public.insert_cadete_solo(jsonb);
-- =============================================================================
