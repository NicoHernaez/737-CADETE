-- ============================================================
-- Migration 141 — set_business_profile acepta intake_acceptance_mode
--                 + acceptance_alert_minutes (Perfil del negocio, pieza 4)
-- 13-ago-2026 · dale Nico (mockup Perfil aprobado, sin horarios)
-- ============================================================
-- Mismo patrón quirúrgico que mig 140: dos variables + validación + cláusula
-- UPDATE + fila de audit. intake_acceptance_mode: 'required'|'direct'.
-- acceptance_alert_minutes: entero 1-120 (pinta el semáforo y la card ámbar).
-- Todo lo demás byte-idéntico a mig 140.

create or replace function public.set_business_profile(p_business_id uuid, p_changes jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  o record;
  v_by uuid;
  v_errors jsonb := '{}'::jsonb;
  v_changed text[] := array[]::text[];
  n_name text; n_phone text; n_wa text; n_email text; n_addr text; n_city text; n_prov text; n_cuit text;
  n_fee numeric; n_min numeric; n_time int; n_zpaid text; n_plusmode text; n_supwa text;
  n_bfee numeric;  -- mig 140
  n_accmode text; n_alertmin int;  -- mig 141
  has_key boolean;
begin
  select * into o from public.business_config where id = p_business_id;
  if not found then return jsonb_build_object('ok', false, 'errors', jsonb_build_object('_', 'business_no_existe')); end if;

  begin
    v_by := nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-encargado-id', '')::uuid;
  exception when others then v_by := null; end;

  if p_changes ? 'business_name' then
    n_name := btrim(p_changes->>'business_name');
    if coalesce(n_name,'') = '' then v_errors := v_errors || jsonb_build_object('business_name','no puede quedar vacío'); end if;
  end if;
  if p_changes ? 'email' then
    n_email := btrim(p_changes->>'email');
    if n_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_errors := v_errors || jsonb_build_object('email','email inválido'); end if;
  end if;
  if p_changes ? 'phone' then
    n_phone := nullif(btrim(p_changes->>'phone'),'');
    if n_phone is not null and regexp_replace(n_phone,'[^0-9]','','g') !~ '^[0-9]{8,15}$' then v_errors := v_errors || jsonb_build_object('phone','teléfono inválido (8-15 dígitos)'); end if;
  end if;
  if p_changes ? 'whatsapp' then
    n_wa := nullif(btrim(p_changes->>'whatsapp'),'');
    if n_wa is not null and regexp_replace(n_wa,'[^0-9]','','g') !~ '^[0-9]{10,15}$' then v_errors := v_errors || jsonb_build_object('whatsapp','whatsapp inválido (10-15 dígitos)'); end if;
  end if;
  if p_changes ? 'cadete_support_whatsapp' then
    n_supwa := nullif(btrim(p_changes->>'cadete_support_whatsapp'),'');
    if n_supwa is not null and regexp_replace(n_supwa,'[^0-9]','','g') !~ '^[0-9]{10,15}$' then v_errors := v_errors || jsonb_build_object('cadete_support_whatsapp','whatsapp inválido (10-15 dígitos)'); end if;
  end if;
  if p_changes ? 'address' then n_addr := nullif(btrim(p_changes->>'address'),''); end if;
  if p_changes ? 'city' then n_city := nullif(btrim(p_changes->>'city'),''); end if;
  if p_changes ? 'province' then n_prov := nullif(btrim(p_changes->>'province'),''); end if;
  if p_changes ? 'cuit' then n_cuit := nullif(btrim(p_changes->>'cuit'),''); end if;
  if p_changes ? 'delivery_fee' then
    begin n_fee := (p_changes->>'delivery_fee')::numeric; exception when others then n_fee := null; v_errors := v_errors || jsonb_build_object('delivery_fee','debe ser un número'); end;
    if n_fee is not null and n_fee < 0 then v_errors := v_errors || jsonb_build_object('delivery_fee','no puede ser negativo'); end if;
  end if;
  -- mig 140: tarifa base por viaje al cadete
  if p_changes ? 'delivery_base_fee' then
    begin n_bfee := (p_changes->>'delivery_base_fee')::numeric; exception when others then n_bfee := null; v_errors := v_errors || jsonb_build_object('delivery_base_fee','debe ser un número'); end;
    if n_bfee is not null and (n_bfee <= 0 or n_bfee > 100000) then v_errors := v_errors || jsonb_build_object('delivery_base_fee','entre 1 y 100000'); end if;
  end if;
  -- mig 141: modo de aceptación del intake + umbral de alerta
  if p_changes ? 'intake_acceptance_mode' then
    n_accmode := p_changes->>'intake_acceptance_mode';
    if n_accmode not in ('required','direct') then v_errors := v_errors || jsonb_build_object('intake_acceptance_mode','debe ser required o direct'); end if;
  end if;
  if p_changes ? 'acceptance_alert_minutes' then
    begin n_alertmin := (p_changes->>'acceptance_alert_minutes')::int; exception when others then n_alertmin := null; v_errors := v_errors || jsonb_build_object('acceptance_alert_minutes','debe ser un entero'); end;
    if n_alertmin is not null and (n_alertmin <= 0 or n_alertmin > 120) then v_errors := v_errors || jsonb_build_object('acceptance_alert_minutes','entre 1 y 120 minutos'); end if;
  end if;
  if p_changes ? 'delivery_min_order' then
    begin n_min := (p_changes->>'delivery_min_order')::numeric; exception when others then n_min := null; v_errors := v_errors || jsonb_build_object('delivery_min_order','debe ser un número'); end;
    if n_min is not null and n_min < 0 then v_errors := v_errors || jsonb_build_object('delivery_min_order','no puede ser negativo'); end if;
  end if;
  if p_changes ? 'delivery_time_minutes' then
    begin n_time := (p_changes->>'delivery_time_minutes')::int; exception when others then n_time := null; v_errors := v_errors || jsonb_build_object('delivery_time_minutes','debe ser un entero'); end;
    if n_time is not null and (n_time <= 0 or n_time > 240) then v_errors := v_errors || jsonb_build_object('delivery_time_minutes','entre 1 y 240 minutos'); end if;
  end if;
  if p_changes ? 'zone_surcharge_paid_by' then
    n_zpaid := p_changes->>'zone_surcharge_paid_by';
    if n_zpaid not in ('business','customer') then v_errors := v_errors || jsonb_build_object('zone_surcharge_paid_by','debe ser business o customer'); end if;
  end if;
  if p_changes ? 'plus_approval_mode' then
    n_plusmode := p_changes->>'plus_approval_mode';
    if n_plusmode not in ('manual','auto','cobro_directo') then v_errors := v_errors || jsonb_build_object('plus_approval_mode','modo inválido'); end if;
  end if;

  if v_errors <> '{}'::jsonb then return jsonb_build_object('ok', false, 'errors', v_errors); end if;

  update public.business_config set
    business_name = case when p_changes ? 'business_name' then n_name else business_name end,
    phone         = case when p_changes ? 'phone' then n_phone else phone end,
    whatsapp      = case when p_changes ? 'whatsapp' then n_wa else whatsapp end,
    email         = case when p_changes ? 'email' then n_email else email end,
    address       = case when p_changes ? 'address' then n_addr else address end,
    city          = case when p_changes ? 'city' then n_city else city end,
    province      = case when p_changes ? 'province' then n_prov else province end,
    cuit          = case when p_changes ? 'cuit' then n_cuit else cuit end,
    delivery_fee  = case when p_changes ? 'delivery_fee' then n_fee else delivery_fee end,
    delivery_base_fee = case when p_changes ? 'delivery_base_fee' then n_bfee else delivery_base_fee end,
    intake_acceptance_mode = case when p_changes ? 'intake_acceptance_mode' then n_accmode else intake_acceptance_mode end,
    acceptance_alert_minutes = case when p_changes ? 'acceptance_alert_minutes' then n_alertmin else acceptance_alert_minutes end,
    delivery_min_order = case when p_changes ? 'delivery_min_order' then n_min else delivery_min_order end,
    delivery_time_minutes = case when p_changes ? 'delivery_time_minutes' then n_time else delivery_time_minutes end,
    zone_surcharge_paid_by = case when p_changes ? 'zone_surcharge_paid_by' then n_zpaid else zone_surcharge_paid_by end,
    plus_approval_mode = case when p_changes ? 'plus_approval_mode' then n_plusmode else plus_approval_mode end,
    cadete_support_whatsapp = case when p_changes ? 'cadete_support_whatsapp' then n_supwa else cadete_support_whatsapp end,
    updated_at = now()
  where id = p_business_id;

  insert into public.business_config_changes (business_id, field, old_value, new_value, changed_by)
  select p_business_id, k.field, k.oldv, k.newv, v_by
  from (values
    ('business_name', o.business_name, case when p_changes ? 'business_name' then n_name else o.business_name end),
    ('phone', o.phone, case when p_changes ? 'phone' then n_phone else o.phone end),
    ('whatsapp', o.whatsapp, case when p_changes ? 'whatsapp' then n_wa else o.whatsapp end),
    ('email', o.email, case when p_changes ? 'email' then n_email else o.email end),
    ('address', o.address, case when p_changes ? 'address' then n_addr else o.address end),
    ('city', o.city, case when p_changes ? 'city' then n_city else o.city end),
    ('province', o.province, case when p_changes ? 'province' then n_prov else o.province end),
    ('cuit', o.cuit, case when p_changes ? 'cuit' then n_cuit else o.cuit end),
    ('delivery_fee', o.delivery_fee::text, case when p_changes ? 'delivery_fee' then n_fee::text else o.delivery_fee::text end),
    ('delivery_base_fee', o.delivery_base_fee::text, case when p_changes ? 'delivery_base_fee' then n_bfee::text else o.delivery_base_fee::text end),
    ('intake_acceptance_mode', o.intake_acceptance_mode, case when p_changes ? 'intake_acceptance_mode' then n_accmode else o.intake_acceptance_mode end),
    ('acceptance_alert_minutes', o.acceptance_alert_minutes::text, case when p_changes ? 'acceptance_alert_minutes' then n_alertmin::text else o.acceptance_alert_minutes::text end),
    ('delivery_min_order', o.delivery_min_order::text, case when p_changes ? 'delivery_min_order' then n_min::text else o.delivery_min_order::text end),
    ('delivery_time_minutes', o.delivery_time_minutes::text, case when p_changes ? 'delivery_time_minutes' then n_time::text else o.delivery_time_minutes::text end),
    ('zone_surcharge_paid_by', o.zone_surcharge_paid_by, case when p_changes ? 'zone_surcharge_paid_by' then n_zpaid else o.zone_surcharge_paid_by end),
    ('plus_approval_mode', o.plus_approval_mode, case when p_changes ? 'plus_approval_mode' then n_plusmode else o.plus_approval_mode end),
    ('cadete_support_whatsapp', o.cadete_support_whatsapp, case when p_changes ? 'cadete_support_whatsapp' then n_supwa else o.cadete_support_whatsapp end)
  ) as k(field, oldv, newv)
  where (p_changes ? k.field) and k.oldv is distinct from k.newv;

  select array_agg(field) into v_changed from public.business_config_changes
    where business_id = p_business_id and changed_at > now() - interval '2 seconds';

  return jsonb_build_object('ok', true, 'changed', coalesce(to_jsonb(v_changed), '[]'::jsonb));
end $function$;

grant execute on function public.set_business_profile(uuid, jsonb) to anon, authenticated, service_role;

-- Verificación (13-ago, GP, residuo cero): {intake_acceptance_mode:'direct',
-- acceptance_alert_minutes:15} → ok + 2 filas audit; inválidos rechazados
-- ('x', 0, 999); valores y audit restaurados.
