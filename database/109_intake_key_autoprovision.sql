-- =============================================================================
-- Migración 109 — Auto-provisionar intake-key en el alta del tenant
-- (Camino crítico del GRUPO, paso 2 — PLAN-REGISTRO-ABIERTO.md. Dale de Nico 16-jul.)
--
-- Problema: merchant_integrations guarda SOLO el hash de la api_key → la key
-- completa no es recuperable. Hasta hoy se creaba a mano (fuera de banda) y se
-- inyectaba al despacho vía ?intake_key=. Un tenant nuevo no podía cargar
-- pedidos sin intervención manual.
--
-- Diseño:
--   1) provision_intake_integration(business_id, source='form'): genera
--      'ck_' + 48 hex (mismo formato que la key viva de Grupo Pico), guarda el
--      SHA-256 (idéntico al que valida el edge merchant-intake) + prefix +
--      hmac_secret propio, y devuelve la key UNA VEZ. **SIN grant a anon**:
--      si cualquiera pudiera llamarla, provisionaría keys de tenants ajenos.
--      Solo la invoca insert_merchant (definer→definer) o un operador por SQL.
--   2) insert_merchant v3: tras crear tenant+staff+zonas, provisiona la
--      integración 'form' y devuelve intake_key en su respuesta — el ÚNICO
--      momento en que la key existe en claro. El onboarding la muestra y arma
--      el link del despacho (?intake_key=) / intake-form (?comercio=).
--   3) despacho.html (commit aparte): persiste la key en localStorage al
--      recibirla una vez por query param.
-- =============================================================================

-- ── 1. provision_intake_integration ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.provision_intake_integration(
  p_business_id uuid,
  p_source integration_source DEFAULT 'form'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text;
  v_id  uuid;
BEGIN
  IF p_business_id IS NULL OR NOT EXISTS (SELECT 1 FROM business_config WHERE id = p_business_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'business_inexistente');
  END IF;
  -- una integración activa por (negocio, origen) — sin rotación silenciosa
  IF EXISTS (SELECT 1 FROM merchant_integrations
             WHERE business_id = p_business_id AND source = p_source AND activo) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'integracion_ya_existe');
  END IF;
  v_key := 'ck_' || encode(extensions.gen_random_bytes(24), 'hex');
  INSERT INTO merchant_integrations
    (business_id, source, external_config, api_key_hash, api_key_prefix, hmac_secret, activo)
  VALUES
    (p_business_id, p_source, '{}'::jsonb,
     encode(extensions.digest(v_key, 'sha256'), 'hex'),   -- mismo algoritmo que valida merchant-intake
     left(v_key, 10),
     'whs_' || encode(extensions.gen_random_bytes(24), 'hex'),
     true)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', true, 'integration_id', v_id, 'intake_key', v_key);
END $$;

REVOKE ALL ON FUNCTION public.provision_intake_integration(uuid, integration_source)
  FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.provision_intake_integration(uuid, integration_source) IS
  'F0 paso-2 grupo: genera la api_key del intake (hash en tabla, key visible SOLO en el retorno). Sin grant a clientes — la llama insert_merchant.';

-- ── 2. insert_merchant v3 (= v2 + provisioning; diff marcado con [109]) ─────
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
  v_intake jsonb := null;  -- [109]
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
    coalesce(nullif(p->>'region',''),'AR-LP'), 'trial', now() + interval '14 days',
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

  -- [109] intake-key auto-provisionada: la key viaja SOLO en esta respuesta.
  v_intake := provision_intake_integration(v_bid,
                coalesce(nullif(p->>'intake_source','')::integration_source, 'form'));

  return jsonb_build_object('ok',true,'business_id',v_bid,'slug',v_slug,'manager_id',v_mgr,
                            'zones',v_zones,'courier_id',v_courier,
                            'intake_key', v_intake->>'intake_key',           -- [109]
                            'intake_ok', coalesce((v_intake->>'ok')::boolean, false));  -- [109]
exception when others then
  return jsonb_build_object('ok',false,'error','exception','detail', sqlerrm);
end;
$function$;

-- =============================================================================
-- ROLLBACK: re-aplicar la definición v2 (migs 66+67) de insert_merchant y
--   DROP FUNCTION public.provision_intake_integration(uuid, integration_source);
-- (Las integraciones ya creadas no se tocan.)
-- =============================================================================
