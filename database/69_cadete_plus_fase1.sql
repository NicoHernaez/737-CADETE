-- Migración 69 (Cuenta del cadete · Plus · FASE 1) — backend DORMIDO (no toca plata en vivo)
-- =============================================================================
-- Spec: docs/CADETE-PLUS-SPEC.md. Fase 1 = tabla + RPCs + flag + 2 columnas aditivas en
-- delivery_settlements DORMIDAS. NO se integra al cálculo del balance todavía (eso es Fase 3, con
-- smoke aparte). El plus aprobado es plata que el local le debe al cadete (va del lado de base_pay).
--
-- AJUSTE (Nico): aprobación CONFIGURABLE POR NEGOCIO (mismo patrón que zone_surcharge_paid_by):
--   business_config.plus_approval_mode = 'manual' (default, el encargado aprueba) | 'auto' (el plus
--   declarado pasa directo a aprobado, para negocios que confían en su cadete; igual queda logueado).
--   Como approved_by es uuid (no entra 'auto'), se distingue con approved_via ('manual'|'auto').
-- =============================================================================

-- ── 1. flag por negocio ──
alter table business_config
  add column if not exists plus_approval_mode text not null default 'manual'
    check (plus_approval_mode in ('manual','auto'));
-- 7Tres7 = 'auto' (Nico es dueño y cadete a la vez; no se aprueba plus a sí mismo a mano). CONFIRMAR.
update business_config set plus_approval_mode='auto' where id='d162fbc2-7dfc-4afb-88d0-75c491876ca5';

-- ── 2. tabla cadete_plus (nueva, no toca operativas) ──
create table if not exists cadete_plus (
  id            uuid primary key default gen_random_uuid(),
  cadete_id     uuid not null references staff(id),
  order_id      uuid references orders(id) on delete set null,  -- NULL = plus general del turno
  business_id   uuid,
  tipo          text not null check (tipo in ('manejo_dinero','tiempo','otro')),
  monto         numeric not null check (monto >= 0),
  nota          text,
  estado        text not null default 'declarado' check (estado in ('declarado','aprobado','rechazado')),
  approved_via  text check (approved_via in ('manual','auto')),   -- cómo se aprobó (auditoría)
  declared_at   timestamptz not null default now(),
  approved_by   uuid references staff(id),       -- encargado (NULL si fue auto)
  approved_at   timestamptz,
  settlement_id uuid references delivery_settlements(id) on delete set null,  -- NULL = aprobado sin liquidar
  created_at    timestamptz not null default now()
);
create index if not exists idx_cadete_plus_cadete_estado on cadete_plus(cadete_id, estado);
create index if not exists idx_cadete_plus_order on cadete_plus(order_id);
create index if not exists idx_cadete_plus_unsettled on cadete_plus(cadete_id) where estado='aprobado' and settlement_id is null;
alter table cadete_plus enable row level security;
drop policy if exists cadete_plus_select_all on cadete_plus;
create policy cadete_plus_select_all on cadete_plus for select using (true);  -- panel/app leen; escribir solo vía RPC

-- ── 3. columnas aditivas en delivery_settlements — DORMIDAS (Fase 3 las usa) ──
alter table delivery_settlements add column if not exists plus_total numeric not null default 0;
alter table delivery_settlements add column if not exists plus_ids uuid[];

-- ── 4. RPCs ──
-- Declarar: respeta el modo del negocio. Si 'auto' → entra aprobado (approved_via='auto', sin persona).
create or replace function declarar_plus(
  p_cadete_id uuid, p_tipo text, p_monto numeric, p_order_id uuid default null, p_nota text default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_bid uuid; v_mode text; v_estado text := 'declarado'; v_via text; v_appat timestamptz; v_id uuid;
begin
  if p_tipo not in ('manejo_dinero','tiempo','otro') then return jsonb_build_object('ok',false,'error','tipo_invalido'); end if;
  if p_monto is null or p_monto <= 0 then return jsonb_build_object('ok',false,'error','monto_invalido'); end if;
  if not exists (select 1 from staff where id=p_cadete_id and is_active) then return jsonb_build_object('ok',false,'error','cadete_invalido'); end if;
  select business_id into v_bid from staff where id=p_cadete_id;
  select coalesce(plus_approval_mode,'manual') into v_mode from business_config where id=v_bid;
  if v_mode = 'auto' then v_estado:='aprobado'; v_via:='auto'; v_appat:=now(); end if;
  insert into cadete_plus(cadete_id, order_id, business_id, tipo, monto, nota, estado, approved_via, approved_at)
  values (p_cadete_id, p_order_id, v_bid, p_tipo, p_monto, nullif(trim(p_nota),''), v_estado, v_via, v_appat)
  returning id into v_id;
  return jsonb_build_object('ok',true,'id',v_id,'estado',v_estado);
exception when others then return jsonb_build_object('ok',false,'error','exception','detail',sqlerrm); end;
$$;

-- Aprobar (encargado, manual). Solo sobre 'declarado'.
create or replace function aprobar_plus(p_plus_id uuid, p_approver_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_n int;
begin
  if not exists (select 1 from staff where id=p_approver_id and lower(role) in ('encargado','encargada')) then
    return jsonb_build_object('ok',false,'error','no_es_encargado'); end if;
  update cadete_plus set estado='aprobado', approved_by=p_approver_id, approved_at=now(), approved_via='manual'
   where id=p_plus_id and estado='declarado';
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', v_n>0, 'updated', v_n);
end; $$;

-- Rechazar (encargado, manual). Solo sobre 'declarado'.
create or replace function rechazar_plus(p_plus_id uuid, p_approver_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_n int;
begin
  if not exists (select 1 from staff where id=p_approver_id and lower(role) in ('encargado','encargada')) then
    return jsonb_build_object('ok',false,'error','no_es_encargado'); end if;
  update cadete_plus set estado='rechazado', approved_by=p_approver_id, approved_at=now(), approved_via='manual'
   where id=p_plus_id and estado='declarado';
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', v_n>0, 'updated', v_n);
end; $$;

-- Pendientes de liquidar: aprobados sin settlement_id (entran al próximo cierre — caso C1 de la spec).
-- Read-only helper; la liquidación real (set settlement_id + plus_total en el balance) es Fase 3.
create or replace function cadete_plus_pendientes(p_cadete_id uuid) returns jsonb
language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_build_object(
    'total', coalesce(sum(monto),0),
    'items', coalesce(jsonb_agg(jsonb_build_object('id',id,'tipo',tipo,'monto',monto,'nota',nota,'order_id',order_id,'declared_at',declared_at)),'[]'::jsonb)
  ), jsonb_build_object('total',0,'items','[]'::jsonb))
  from cadete_plus where cadete_id=p_cadete_id and estado='aprobado' and settlement_id is null;
$$;

grant execute on function declarar_plus(uuid,text,numeric,uuid,text) to anon, authenticated;
grant execute on function aprobar_plus(uuid,uuid) to anon, authenticated;
grant execute on function rechazar_plus(uuid,uuid) to anon, authenticated;
grant execute on function cadete_plus_pendientes(uuid) to anon, authenticated;
