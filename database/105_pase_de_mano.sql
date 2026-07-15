-- Migración 105 — PASE DE MANO entre cadetes (handoff de pedido EN CURSO)
-- =============================================================================
-- Diseño auditado + aprobado: docs/PASE-DE-MANO-DISENO.md (leer §1..§6).
-- Un cadete A ofrece un pedido EN CURSO a un cadete B; B acepta/rechaza. El
-- driver_id (REGLA 1) recién se mueve EN EL ACEPTAR → la plata sigue al pedido
-- (settlement lee driver_id vivo) sin doble-conteo ni plata perdida.
--
-- 4 decisiones cerradas por Nico aplicadas:
--   1) timeout 120s (business_config.handoff.expira_seg, patrón autodeliver jsonb).
--   2) fee ENTERO a B (el pedido va completo; no se parte).
--   3) ALTER del CHECK order_driver_changes.source → suma 'handoff'.
--   4) UI ordena cadetes online por cercanía (front); acá sólo el backend.
--
-- Todo born-scoped (REGLA 6): cada RPC recibe y valida p_business_id.
-- NOTA identidad: la app cadete usa anon key (aún sin JWT propio, etapa 2). No hay
-- auth.uid() → el "quién soy" (A / B) se pasa como parámetro y se valida contra
-- orders.driver_id / order_handoffs.to_driver_id (mismo modelo de confianza que el
-- resto de la app hoy). Cuando llegue el doble-login por JWT, esto se endurece.
-- =============================================================================

-- ── 0. Config de timeout por negocio (jsonb, calibrable SIN migración) ─────────
alter table business_config add column if not exists handoff jsonb not null default '{}'::jsonb;
-- Decisión 1: 7Tres7 = 120s.
update business_config
   set handoff = coalesce(handoff, '{}'::jsonb) || '{"expira_seg":120}'::jsonb
 where id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';

-- ── 1. ALTER del CHECK: order_driver_changes.source suma 'handoff' (Decisión 3) ─
alter table order_driver_changes drop constraint if exists order_driver_changes_source_check;
alter table order_driver_changes add constraint order_driver_changes_source_check
  check (source = any (array['individual'::text,'batch'::text,'handoff'::text]));

-- ── 2. Tabla order_handoffs (ciclo de la oferta) — born-scoped, RLS enabled ─────
create table if not exists order_handoffs (
  id             uuid primary key default uuid_generate_v4(),
  business_id    uuid not null,                         -- REGLA 6 scope obligatorio
  order_id       uuid not null references orders(id) on delete cascade,
  from_driver_id uuid not null references staff(id),    -- A (ofrece)
  to_driver_id   uuid not null references staff(id),    -- B (ofrecido)
  status         text not null default 'ofrecido'
                 check (status in ('ofrecido','aceptado','rechazado','expirado')),
  offered_at     timestamptz not null default now(),
  resolved_at    timestamptz,
  expires_at     timestamptz not null,
  from_lat       numeric, from_lng numeric,             -- GPS de A al ofrecer (best-effort)
  to_lat         numeric, to_lng   numeric,             -- GPS de B al resolver (best-effort)
  created_at     timestamptz not null default now()
);

-- Un pedido no puede tener 2 ofertas VIVAS a la vez (caso borde H).
create unique index if not exists uq_order_handoffs_one_live
  on order_handoffs(order_id) where status = 'ofrecido';
-- "tengo ofertas pendientes" de B + scope por negocio.
create index if not exists idx_order_handoffs_to_status  on order_handoffs(to_driver_id, status);
create index if not exists idx_order_handoffs_biz_status  on order_handoffs(business_id, status);
create index if not exists idx_order_handoffs_from_status on order_handoffs(from_driver_id, status);

-- RLS enabled + CERO policies → todo el acceso pasa por los RPC security definer
-- de abajo (patrón geocode_queue). Sin lecturas directas del anon a la tabla.
alter table order_handoffs enable row level security;

-- ── 3. RPC ofrecer_pedido (A ofrece) ───────────────────────────────────────────
create or replace function ofrecer_pedido(
  p_order_id uuid, p_to_driver_id uuid, p_business_id uuid,
  p_from_driver_id uuid,
  p_from_lat numeric default null, p_from_lng numeric default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o record; b record; v_expira int; v_id uuid; v_flat numeric; v_flng numeric;
begin
  if p_business_id is null then raise exception 'handoff: falta business_id'; end if;
  select id, business_id, driver_id, delivered_at, status, delivery_type into o
    from orders where id = p_order_id for update;
  if not found then raise exception 'handoff: el pedido no existe'; end if;
  if o.business_id is distinct from p_business_id then raise exception 'handoff: el pedido es de otro negocio'; end if;
  if o.driver_id is distinct from p_from_driver_id then raise exception 'handoff: no sos el cadete de este pedido'; end if;
  if o.delivered_at is not null then raise exception 'handoff: el pedido ya fue entregado'; end if;
  if o.delivery_type <> 'delivery' then raise exception 'handoff: solo se pasan pedidos de delivery'; end if;
  if o.status not in ('confirmed','preparing','ready','delivering') then
    raise exception 'handoff: el pedido no esta en curso (estado %)', o.status; end if;
  if p_to_driver_id = p_from_driver_id then raise exception 'handoff: no podes pasartelo a vos mismo'; end if;

  -- B: cadete activo del MISMO negocio (mata cross-tenant, caso borde A).
  select id, business_id, role, is_active, last_location_lat, last_location_lng into b
    from staff where id = p_to_driver_id;
  if not found then raise exception 'handoff: el cadete destino no existe'; end if;
  if b.business_id is distinct from p_business_id then raise exception 'handoff: el cadete destino es de otro negocio'; end if;
  if lower(b.role) <> 'cadete' or coalesce(b.is_active,false) = false then
    raise exception 'handoff: el destino no es un cadete activo'; end if;

  -- lazy expiry de cualquier oferta vencida de este pedido (no confiar solo en el cron).
  update order_handoffs set status='expirado', resolved_at=now()
    where order_id = p_order_id and status='ofrecido' and expires_at < now();

  -- GPS de A: parámetro del cliente o último fix de staff (best-effort, nunca bloquea).
  v_flat := coalesce(p_from_lat, (select last_location_lat from staff where id = p_from_driver_id));
  v_flng := coalesce(p_from_lng, (select last_location_lng from staff where id = p_from_driver_id));

  v_expira := coalesce((select (handoff->>'expira_seg')::int from business_config where id = p_business_id), 120);
  if v_expira is null or v_expira <= 0 then v_expira := 120; end if;

  begin
    insert into order_handoffs(business_id, order_id, from_driver_id, to_driver_id, status,
        offered_at, expires_at, from_lat, from_lng)
      values (p_business_id, p_order_id, p_from_driver_id, p_to_driver_id, 'ofrecido',
        now(), now() + make_interval(secs => v_expira), v_flat, v_flng)
      returning id into v_id;
  exception when unique_violation then
    raise exception 'handoff: ya hay una oferta viva para este pedido';
  end;

  return jsonb_build_object('ok', true, 'handoff_id', v_id, 'expira_seg', v_expira,
                            'expires_at', now() + make_interval(secs => v_expira));
end; $$;

-- ── 4. RPC aceptar_pase (B acepta) — flip atómico driver_id A→B + audit 'handoff' ─
create or replace function aceptar_pase(
  p_handoff_id uuid, p_business_id uuid, p_caller_id uuid,
  p_to_lat numeric default null, p_to_lng numeric default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h record; o record; v_tlat numeric; v_tlng numeric; v_old uuid; v_newname text;
begin
  if p_business_id is null then raise exception 'handoff: falta business_id'; end if;
  select * into h from order_handoffs where id = p_handoff_id for update;
  if not found then raise exception 'handoff: la oferta no existe'; end if;
  if h.business_id is distinct from p_business_id then raise exception 'handoff: la oferta es de otro negocio'; end if;
  if h.to_driver_id is distinct from p_caller_id then raise exception 'handoff: esta oferta no es para vos'; end if;

  -- lazy expiry
  if h.status = 'ofrecido' and h.expires_at < now() then
    update order_handoffs set status='expirado', resolved_at=now() where id=h.id and status='ofrecido';
    raise exception 'handoff: la oferta expiro';
  end if;
  -- doble-tap / race (caso borde I): la 2da no rompe, es no-op.
  if h.status <> 'ofrecido' then
    return jsonb_build_object('ok', false, 'reason', 'ya_resuelta', 'status', h.status);
  end if;

  select id, driver_id, delivered_at, assigned_to into o from orders where id = h.order_id for update;
  -- caso borde G: entregado mientras estaba ofrecido → no se puede aceptar; cuenta en A.
  if o.delivered_at is not null then
    update order_handoffs set status='expirado', resolved_at=now() where id=h.id;
    raise exception 'handoff: el pedido ya fue entregado';
  end if;

  v_old  := o.driver_id;
  v_tlat := coalesce(p_to_lat, (select last_location_lat from staff where id = p_caller_id));
  v_tlng := coalesce(p_to_lng, (select last_location_lng from staff where id = p_caller_id));
  select name into v_newname from staff where id = h.to_driver_id;

  -- Flip: solo driver_id (REGLA 1 — el trigger trg_sync_assigned_to_from_driver deriva
  -- assigned_to). Se silencia el audit AUTOMÁTICO (source='individual') vía su escape hatch
  -- y se inserta el audit correcto con source='handoff' + batch_id = handoff.id (correlación).
  perform set_config('cadete.skip_audit_trigger', 'true', true);  -- local a esta transacción
  update orders set driver_id = h.to_driver_id where id = o.id;
  insert into order_driver_changes(order_id, old_driver_id, new_driver_id,
      old_assigned_to, new_assigned_to, changed_by, source, batch_id, changed_at)
    values (o.id, v_old, h.to_driver_id, o.assigned_to, v_newname,
            coalesce(v_newname,'handoff'), 'handoff', h.id, now());

  update order_handoffs set status='aceptado', resolved_at=now(), to_lat=v_tlat, to_lng=v_tlng where id=h.id;

  return jsonb_build_object('ok', true, 'order_id', o.id, 'new_driver_id', h.to_driver_id);
end; $$;

-- ── 5. RPC rechazar_pase (B rechaza) — driver_id queda en A ─────────────────────
create or replace function rechazar_pase(
  p_handoff_id uuid, p_business_id uuid, p_caller_id uuid,
  p_to_lat numeric default null, p_to_lng numeric default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h record; v_tlat numeric; v_tlng numeric;
begin
  if p_business_id is null then raise exception 'handoff: falta business_id'; end if;
  select * into h from order_handoffs where id = p_handoff_id for update;
  if not found then raise exception 'handoff: la oferta no existe'; end if;
  if h.business_id is distinct from p_business_id then raise exception 'handoff: la oferta es de otro negocio'; end if;
  if h.to_driver_id is distinct from p_caller_id then raise exception 'handoff: esta oferta no es para vos'; end if;
  if h.status <> 'ofrecido' then
    return jsonb_build_object('ok', false, 'reason', 'ya_resuelta', 'status', h.status);
  end if;
  v_tlat := coalesce(p_to_lat, (select last_location_lat from staff where id = p_caller_id));
  v_tlng := coalesce(p_to_lng, (select last_location_lng from staff where id = p_caller_id));
  update order_handoffs set status='rechazado', resolved_at=now(), to_lat=v_tlat, to_lng=v_tlng where id=h.id;
  return jsonb_build_object('ok', true, 'reason', 'rechazado');
end; $$;

-- ── 6. RPC expirar_pases (sistema / cron) — idempotente ─────────────────────────
create or replace function expirar_pases(p_business_id uuid default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update order_handoffs set status='expirado', resolved_at=now()
   where status='ofrecido' and expires_at < now()
     and (p_business_id is null or business_id = p_business_id);
  get diagnostics n = row_count;
  return n;
end; $$;

-- ── 7. RPCs de lectura born-scoped (polling; RLS deja la tabla cerrada al anon) ──
-- Ofertas pendientes para B (las que tiene que aceptar/rechazar), con datos del pedido.
create or replace function handoff_pendientes(p_to_driver_id uuid, p_business_id uuid)
returns table(
  handoff_id uuid, order_id uuid, order_number int, from_driver_id uuid, from_name text,
  customer_name text, delivery_address text, total numeric, payment_method text,
  offered_at timestamptz, expires_at timestamptz, expira_en_seg int
)
language sql security definer set search_path = public stable as $$
  select h.id, o.id, o.order_number, h.from_driver_id, sf.name,
         coalesce(c.name, o.assigned_to, ''), o.delivery_address, o.total, o.payment_method::text,
         h.offered_at, h.expires_at,
         greatest(0, ceil(extract(epoch from (h.expires_at - now())))::int)
  from order_handoffs h
  join orders o on o.id = h.order_id
  left join staff sf on sf.id = h.from_driver_id
  left join customers c on c.id = o.customer_id
  where h.to_driver_id = p_to_driver_id
    and h.business_id = p_business_id
    and h.status = 'ofrecido'
    and h.expires_at > now()
    and o.delivered_at is null
  order by h.offered_at asc;
$$;

-- Ofertas que A emitió y ya se resolvieron hace poco (para toast "X aceptó/rechazó/venció").
create or replace function handoff_mis_ofertas(p_from_driver_id uuid, p_business_id uuid)
returns table(
  handoff_id uuid, order_id uuid, order_number int, to_driver_id uuid, to_name text,
  status text, offered_at timestamptz, resolved_at timestamptz
)
language sql security definer set search_path = public stable as $$
  select h.id, o.id, o.order_number, h.to_driver_id, st.name,
         h.status, h.offered_at, h.resolved_at
  from order_handoffs h
  join orders o on o.id = h.order_id
  left join staff st on st.id = h.to_driver_id
  where h.from_driver_id = p_from_driver_id
    and h.business_id = p_business_id
    and (h.status = 'ofrecido' or h.resolved_at > now() - interval '2 minutes')
  order by h.offered_at desc;
$$;

grant execute on function ofrecer_pedido(uuid,uuid,uuid,uuid,numeric,numeric)  to anon, authenticated;
grant execute on function aceptar_pase(uuid,uuid,uuid,numeric,numeric)          to anon, authenticated;
grant execute on function rechazar_pase(uuid,uuid,uuid,numeric,numeric)         to anon, authenticated;
grant execute on function expirar_pases(uuid)                                   to anon, authenticated;
grant execute on function handoff_pendientes(uuid,uuid)                         to anon, authenticated;
grant execute on function handoff_mis_ofertas(uuid,uuid)                        to anon, authenticated;

-- ── 8. Cron de expiry (patrón autodeliver-sweep; cada 1 min, timeout 120s) ──────
do $$ begin perform cron.unschedule('handoff-expirar'); exception when others then null; end $$;
select cron.schedule('handoff-expirar', '* * * * *', $$select expirar_pases();$$);
