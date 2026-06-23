-- Migración 66 (Onboarding · SB1) — backend del registro self-service
-- =============================================================================
-- Spec: el onboarding (onboard.html, SB2) llama estos RPC. NO toca login, ni el tenant vivo 7Tres7,
-- ni el autodeliver. business_config ES la tabla de merchants (convención: business_id, NO merchant_id).
--
-- insert_merchant(payload jsonb): crea ATÓMICO un merchant nuevo = fila business_config + encargado en
-- staff (con email → respeta CHECK 58) + zonas en delivery_zones (5 defaults o las que mande el wizard),
-- todo scopeado por el business_id nuevo. Filosofía Nico: pocos datos al alta, defaults sensatos, refina
-- después. register_interested_courier(payload): lead del path "cadete independiente" (interested_couriers).
--
-- Aislamiento garantizado: el RPC sólo hace INSERT de filas nuevas; jamás UPDATE/DELETE sobre otros
-- merchants. 7Tres7 (d162fbc2-…) queda intacto por construcción.
-- =============================================================================

-- CUIT opcional del comercio (aditivo, nullable — no existía).
alter table business_config add column if not exists cuit text;

create or replace function insert_merchant(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p jsonb := coalesce(payload, '{}'::jsonb);
  v_lat double precision := nullif(p->>'lat','')::double precision;
  v_lng double precision := nullif(p->>'lng','')::double precision;
  v_email text := lower(nullif(trim(p->>'email'),''));
  v_name  text := nullif(trim(p->>'business_name'),'');
  v_slug  text;
  v_bid   uuid;
  v_mgr   uuid;
  v_zones int := 0;
begin
  -- ── validaciones mínimas (los datos del alta) ──
  if v_name is null then return jsonb_build_object('ok',false,'error','business_name_required'); end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok',false,'error','email_invalido'); end if;
  if nullif(trim(p->>'phone'),'') is null then return jsonb_build_object('ok',false,'error','phone_required'); end if;
  if v_lat is null or v_lng is null then return jsonb_build_object('ok',false,'error','ubicacion_required'); end if;
  if nullif(trim(p->'manager'->>'name'),'') is null or nullif(trim(p->'manager'->>'phone'),'') is null then
    return jsonb_build_object('ok',false,'error','encargado_required'); end if;
  -- email único entre merchants activos (mismo criterio que el índice parcial)
  if exists (select 1 from business_config where lower(email)=v_email and is_active) then
    return jsonb_build_object('ok',false,'error','email_en_uso'); end if;

  -- ── slug único derivado del nombre + sufijo corto ──
  v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  if v_slug = '' then v_slug := 'merchant'; end if;
  v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text,'-',''),1,6);

  -- ── 1) fila del merchant ──
  insert into business_config (
    business_name, slug, email, phone, cuit, address,
    city, province, country, location,
    operator_type, locale, timezone, region,
    plan, trial_ends_at, zone_surcharge_paid_by, is_active
  ) values (
    v_name, v_slug, v_email, p->>'phone', nullif(trim(p->>'cuit'),''), nullif(trim(p->>'address'),''),
    coalesce(nullif(trim(p->>'city'),''),'General Pico'),
    coalesce(nullif(trim(p->>'province'),''),'La Pampa'),
    coalesce(nullif(trim(p->>'country'),''),'Argentina'),
    ST_SetSRID(ST_MakePoint(v_lng, v_lat),4326)::geography,
    coalesce((p->>'operator_type')::operator_type, 'restaurant_with_fleet'),
    coalesce(nullif(p->>'locale',''),'es-AR'),
    coalesce(nullif(p->>'timezone',''),'America/Argentina/Buenos_Aires'),
    coalesce(nullif(p->>'region',''),'AR-LP'),
    'trial', now() + interval '14 days',
    coalesce(nullif(p->>'zone_surcharge_paid_by',''),'customer'), true
  ) returning id into v_bid;

  -- ── 2) encargado (email = cuenta del merchant → satisface CHECK 58) ──
  insert into staff (name, phone, role, email, pin_hash, is_active, business_id, trip_fee)
  values (
    p->'manager'->>'name', p->'manager'->>'phone', 'encargado', v_email,
    nullif(p->'manager'->>'pin_hash',''), true, v_bid, 0
  ) returning id into v_mgr;

  -- ── 3) zonas (las del wizard, o 5 defaults concéntricas centradas en el local) ──
  if (p ? 'zones') and jsonb_typeof(p->'zones')='array' and jsonb_array_length(p->'zones') > 0 then
    insert into delivery_zones (name, polygon, surcharge, sort_order, is_active, business_id)
    select coalesce(nullif(trim(z->>'name'),''), 'Zona '||(ord-1)),
           jsonb_build_object('type','circle','center', jsonb_build_array(v_lat, v_lng), 'radius', (z->>'radius')::numeric),
           coalesce((z->>'surcharge')::int, 0),
           coalesce((z->>'sort_order')::int, ord::int),
           true, v_bid
    from jsonb_array_elements(p->'zones') with ordinality as t(z, ord);
    get diagnostics v_zones = row_count;
  else
    insert into delivery_zones (name, polygon, surcharge, sort_order, is_active, business_id)
    select d.name,
           jsonb_build_object('type','circle','center', jsonb_build_array(v_lat, v_lng), 'radius', d.radius),
           d.surcharge, d.sort_order, true, v_bid
    from (values
      ('Zona 0', 1000, -500, 1), ('Zona 1 (sin agregado)', 1500, 0, 2), ('Zona 2', 2200, 500, 3),
      ('Zona 3', 2800, 1000, 4), ('Zona 4', 3500, 1500, 5)
    ) d(name, radius, surcharge, sort_order);
    get diagnostics v_zones = row_count;
  end if;

  return jsonb_build_object('ok',true, 'business_id', v_bid, 'slug', v_slug, 'manager_id', v_mgr, 'zones', v_zones);
exception when others then
  return jsonb_build_object('ok',false,'error','exception','detail', sqlerrm);
end;
$$;

-- Lead capture del path "cadete independiente" (pantalla 1). interested_couriers tiene RLS service-only;
-- este security definer es el punto de entrada controlado para el anon del wizard.
create or replace function register_interested_courier(payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare p jsonb := coalesce(payload,'{}'::jsonb); v_email text := lower(nullif(trim(p->>'email'),'')); v_id uuid;
begin
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok',false,'error','email_invalido'); end if;
  insert into interested_couriers (email, phone, city, source)
  values (v_email, nullif(trim(p->>'phone'),''), nullif(trim(p->>'city'),''),
          coalesce(nullif(p->>'source',''),'onboarding_card'))
  returning id into v_id;
  return jsonb_build_object('ok',true,'id',v_id);
exception when others then
  return jsonb_build_object('ok',false,'error','exception','detail', sqlerrm);
end;
$$;

-- El wizard corre sin autenticar (merchant nuevo) → grant a anon. Son puntos de entrada controlados
-- (validan + sólo insertan). Rate-limit/captcha = mejora futura.
grant execute on function insert_merchant(jsonb) to anon, authenticated;
grant execute on function register_interested_courier(jsonb) to anon, authenticated;
