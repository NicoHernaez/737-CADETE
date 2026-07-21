-- =============================================================================
-- Migración 112 — insert_merchant: trial 14 → 60 días
--
-- *** APLICADA 21-jul-2026 (Bloque A1 de la jornada, dale de Nico en el plan del día). ***
--
-- POR QUÉ: la landing y la spec (SPEC-ONBOARDING-NAVEGACION §6) prometen trial de
-- 60 días; insert_merchant seteaba `now() + interval '14 days'` desde la mig 66.
-- Era la brecha "trial 14≠60" anotada en PLAN-REGISTRO-ABIERTO §Inventario-a y
-- listada como PENSAMOS DISTINTO en la auditoría de la spec. Bug contra decisión
-- tomada — un solo cambio: '14 days' → '60 days'. El resto del cuerpo es idéntico
-- al vivo (v3 con intake-key, mig 109).
--
-- VERIFICACIÓN (transaccional, residuo cero): BEGIN → insert_merchant de un alta
-- ficticia → trial_ends_at ≈ now()+60d → ROLLBACK.
-- ROLLBACK de la mig: re-aplicar con '14 days' (o el valor que se decida).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.insert_merchant(payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  p jsonb := coalesce(payload, '{}'::jsonb);
  v_lat double precision := nullif(p->>'lat','')::double precision;
  v_lng double precision := nullif(p->>'lng','')::double precision;
  v_email text := lower(nullif(trim(p->>'email'),''));
  v_name  text := nullif(trim(p->>'business_name'),'');
  v_slug  text; v_bid uuid; v_mgr uuid; v_zones int := 0; v_courier uuid;
  v_intake jsonb := null;
begin
  if v_name is null then return jsonb_build_object('ok',false,'error','business_name_required'); end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('ok',false,'error','email_invalido'); end if;
  if nullif(trim(p->>'phone'),'') is null then return jsonb_build_object('ok',false,'error','phone_required'); end if;
  if v_lat is null or v_lng is null then return jsonb_build_object('ok',false,'error','ubicacion_required'); end if;
  if nullif(trim(p->'manager'->>'name'),'') is null or nullif(trim(p->'manager'->>'phone'),'') is null then
    return jsonb_build_object('ok',false,'error','encargado_required'); end if;
  if exists (select 1 from business_config where lower(email)=v_email and is_active) then
    return jsonb_build_object('ok',false,'error','email_en_uso'); end if;

  v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  if v_slug = '' then v_slug := 'merchant'; end if;
  v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text,'-',''),1,6);

  insert into business_config (
    business_name, slug, email, phone, cuit, address, city, province, country, location,
    operator_type, locale, timezone, region, plan, trial_ends_at, zone_surcharge_paid_by, is_active
  ) values (
    v_name, v_slug, v_email, p->>'phone', nullif(trim(p->>'cuit'),''), nullif(trim(p->>'address'),''),
    coalesce(nullif(trim(p->>'city'),''),'General Pico'), coalesce(nullif(trim(p->>'province'),''),'La Pampa'),
    coalesce(nullif(trim(p->>'country'),''),'Argentina'), ST_SetSRID(ST_MakePoint(v_lng, v_lat),4326)::geography,
    coalesce((p->>'operator_type')::operator_type, 'restaurant_with_fleet'),
    coalesce(nullif(p->>'locale',''),'es-AR'), coalesce(nullif(p->>'timezone',''),'America/Argentina/Buenos_Aires'),
    coalesce(nullif(p->>'region',''),'AR-LP'), 'trial',
    now() + interval '60 days',  -- MIG 112: era '14 days' — la promesa es trial 60 (spec §6)
    coalesce(nullif(p->>'zone_surcharge_paid_by',''),'customer'), true
  ) returning id into v_bid;

  insert into staff (name, phone, role, email, pin_hash, is_active, business_id, trip_fee)
  values (p->'manager'->>'name', p->'manager'->>'phone', 'encargado', v_email, nullif(p->'manager'->>'pin_hash',''), true, v_bid, 0)
  returning id into v_mgr;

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

  if (p ? 'first_courier') and nullif(trim(p->'first_courier'->>'name'),'') is not null
     and nullif(trim(p->'first_courier'->>'phone'),'') is not null then
    insert into staff (name, phone, role, is_active, business_id, trip_fee)
    values (p->'first_courier'->>'name', p->'first_courier'->>'phone', 'cadete', true, v_bid,
            coalesce(nullif(p->'first_courier'->>'trip_fee','')::numeric, 0))
    returning id into v_courier;
  end if;

  v_intake := provision_intake_integration(v_bid,
                coalesce(nullif(p->>'intake_source','')::integration_source, 'form'));

  return jsonb_build_object('ok',true,'business_id',v_bid,'slug',v_slug,'manager_id',v_mgr,
                            'zones',v_zones,'courier_id',v_courier,
                            'intake_key', v_intake->>'intake_key',
                            'intake_ok', coalesce((v_intake->>'ok')::boolean, false));
exception when others then
  return jsonb_build_object('ok',false,'error','exception','detail', sqlerrm);
end;
$function$;
