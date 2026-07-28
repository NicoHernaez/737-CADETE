-- Migration 128 — Tarifa base de envío POR TENANT (laudo final 28-jul, ⚠️2 + ⚠️4)
--
-- El cotizador (cotizar-flete) usaba SOLO la base de plataforma ($500 env) — el
-- TODO(pricing) registrado. Ahora: business_config.delivery_base_fee (NULL = cae al
-- default de plataforma). Las altas la escriben; el cotizador la lee (edge v4).
-- Y los defaults sugeridos del alta pasan de $3.500 a $4.000 (la suba del 28-jul).

ALTER TABLE business_config ADD COLUMN IF NOT EXISTS delivery_base_fee numeric NULL;
COMMENT ON COLUMN business_config.delivery_base_fee IS
  'Base del flete que cobra este tenant (cotizar-flete la suma al recargo de zona). NULL = default de plataforma (env COTIZAR_FLETE_BASE).';

-- insert_cadete_solo: default $4.000 + persiste la tarifa del tenant.
-- (Cuerpo completo re-creado; cambios: default 3500→4000 y delivery_base_fee en el INSERT.)
CREATE OR REPLACE FUNCTION insert_cadete_solo(payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
declare
  p jsonb := coalesce(payload, '{}'::jsonb);
  v_name   text := nullif(trim(p->>'name'),'');
  v_digits text := regexp_replace(coalesce(p->>'phone',''), '\D', '', 'g');
  v_pin    text := nullif(trim(coalesce(p->>'pin_hash','')),'');
  v_lat double precision := nullif(p->>'lat','')::double precision;
  v_lng double precision := nullif(p->>'lng','')::double precision;
  v_fee numeric := coalesce(nullif(p->>'base_fee','')::numeric, 4000);
  v_ref_slug text := nullif(trim(coalesce(p->>'ref_slug','')),'');
  v_ref uuid; v_integration uuid; v_alias text;
  v_email text; v_slug text; v_bid uuid; v_staff uuid; v_zones int := 0;
  v_intake jsonb := null;
begin
  if v_name is null then return jsonb_build_object('ok',false,'error','name_required'); end if;
  if length(v_digits) < 8 then return jsonb_build_object('ok',false,'error','phone_invalido'); end if;
  if v_lat is null or v_lng is null then return jsonb_build_object('ok',false,'error','ubicacion_required'); end if;
  if v_fee < 0 or v_fee > 1000000 then return jsonb_build_object('ok',false,'error','base_fee_invalido'); end if;

  if exists (
    select 1 from staff s join business_config b on b.id = s.business_id
    where b.operator_type = 'independent_courier' and b.is_active
      and s.is_active is not false
      and right(regexp_replace(coalesce(s.phone,''),'\D','','g'), 10) = right(v_digits, 10)
  ) then return jsonb_build_object('ok',false,'error','ya_tenes_cuenta'); end if;

  if v_ref_slug is not null then
    begin
      select a.business_id into v_ref from intake_aliases a
      where a.slug = lower(v_ref_slug) and a.is_active limit 1;
    exception when others then v_ref := null; end;
  end if;

  v_email := 'cadete-' || v_digits || '@alta.cadeteok.com';
  v_slug := 'cadete-' || trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text,'-',''),1,6);

  insert into business_config (
    business_name, slug, email, phone, city, province, country, location,
    operator_type, locale, timezone, region, plan, trial_ends_at, zone_surcharge_paid_by, is_active,
    referred_by_business_id, delivery_base_fee
  ) values (
    v_name, v_slug, v_email, v_digits,
    coalesce(nullif(trim(p->>'city'),''),'General Pico'), 'La Pampa', 'Argentina',
    ST_SetSRID(ST_MakePoint(v_lng, v_lat),4326)::geography,
    'independent_courier', 'es-AR', 'America/Argentina/Buenos_Aires', 'AR-LP',
    'trial', now() + interval '60 days', 'customer', true,
    v_ref, v_fee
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

  select id into v_integration from merchant_integrations
  where business_id = v_bid order by created_at desc limit 1;
  if v_integration is not null then
    v_alias := fn_generar_intake_alias(v_bid, v_integration, v_name);
  end if;

  return jsonb_build_object('ok',true,'business_id',v_bid,'staff_id',v_staff,'slug',v_slug,
                            'zones',v_zones,
                            'intake_key', v_intake->>'intake_key',
                            'intake_ok', coalesce((v_intake->>'ok')::boolean, false),
                            'intake_alias', v_alias);
exception when others then
  return jsonb_build_object('ok',false,'error','exception','detail', sqlerrm);
end;
$fn$;

-- insert_merchant: lee base_fee del payload → delivery_base_fee (NULL si no viene).
-- Solo se toca el INSERT de business_config; el resto queda idéntico (ver prosrc previa).
