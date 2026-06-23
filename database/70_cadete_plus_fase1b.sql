-- Migración 70 (Plus · FASE 1b) — modelo CADETE-CÉNTRICO (cobro_directo) — delta aditivo sobre la 69
-- =============================================================================
-- Spec: docs/CADETE-PLUS-SPEC.md §0.5/§0.6/§10. NO revierte la 69. Generaliza:
--  - tabla cadete_business_terms: el modo (y base_trip_fee) por RELACIÓN cadete↔negocio.
--  - 'cobro_directo' en el CHECK de approved_via.
--  - declarar_plus resuelve el modo en CASCADA: relación → default del negocio → manual.
--  - set_cadete_business_terms (fija el término) + negocio_plus_view (transparencia Modelo B, read-only).
-- DORMIDO igual que la 69: base_trip_fee y la integración al balance NO se usan (Fase 3). No toca plata.
-- =============================================================================

-- ── 1. relación cadete↔negocio (la base del marketplace: N cadetes × N negocios) ──
create table if not exists cadete_business_terms (
  id            uuid primary key default gen_random_uuid(),
  cadete_id     uuid not null references staff(id),
  business_id   uuid not null references business_config(id),
  plus_mode     text not null check (plus_mode in ('manual','auto','cobro_directo')),
  base_trip_fee numeric,                       -- HOOK precio por negocio (Modelo B). DORMIDO hasta Fase 3.
  set_by        uuid references staff(id),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (cadete_id, business_id)
);
alter table cadete_business_terms enable row level security;
drop policy if exists cadete_business_terms_select_all on cadete_business_terms;
create policy cadete_business_terms_select_all on cadete_business_terms for select using (true);

-- ── 2. ampliar approved_via a 'cobro_directo' (drop robusto del CHECK auto-nombrado + add) ──
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid='cadete_plus'::regclass and contype='c' and pg_get_constraintdef(oid) ilike '%approved_via%';
  if c is not null then execute 'alter table cadete_plus drop constraint '||quote_ident(c); end if;
end $$;
alter table cadete_plus add constraint cadete_plus_approved_via_chk
  check (approved_via in ('manual','auto','cobro_directo'));
-- business_config.plus_approval_mode SE QUEDA en manual|auto (default del negocio, Modelo A).
-- cobro_directo vive SOLO en la relación (Modelo B) — no en el default del negocio.

-- ── 3. declarar_plus con CASCADA de resolución del modo (reemplaza la versión 5-arg de la 69) ──
drop function if exists declarar_plus(uuid,text,numeric,uuid,text);
create or replace function declarar_plus(
  p_cadete_id uuid, p_tipo text, p_monto numeric,
  p_order_id uuid default null, p_nota text default null, p_business_id uuid default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_bid uuid; v_mode text; v_estado text := 'declarado'; v_via text; v_appat timestamptz; v_id uuid;
begin
  if p_tipo not in ('manejo_dinero','tiempo','otro') then return jsonb_build_object('ok',false,'error','tipo_invalido'); end if;
  if p_monto is null or p_monto <= 0 then return jsonb_build_object('ok',false,'error','monto_invalido'); end if;
  if not exists (select 1 from staff where id=p_cadete_id and is_active) then return jsonb_build_object('ok',false,'error','cadete_invalido'); end if;
  -- negocio del plus: el cliente pasado (Modelo B) o el negocio del que el cadete es staff (Modelo A)
  v_bid := coalesce(p_business_id, (select business_id from staff where id=p_cadete_id));
  -- CASCADA: término de la relación → default del negocio → manual
  select plus_mode into v_mode from cadete_business_terms
    where cadete_id=p_cadete_id and business_id=v_bid and active;
  if v_mode is null then select plus_approval_mode into v_mode from business_config where id=v_bid; end if;
  v_mode := coalesce(v_mode, 'manual');
  if v_mode = 'auto'          then v_estado:='aprobado'; v_via:='auto';          v_appat:=now();
  elsif v_mode = 'cobro_directo' then v_estado:='aprobado'; v_via:='cobro_directo'; v_appat:=now();
  end if;  -- 'manual' → queda 'declarado'
  insert into cadete_plus(cadete_id, order_id, business_id, tipo, monto, nota, estado, approved_via, approved_at)
  values (p_cadete_id, p_order_id, v_bid, p_tipo, p_monto, nullif(trim(p_nota),''), v_estado, v_via, v_appat)
  returning id into v_id;
  return jsonb_build_object('ok',true,'id',v_id,'estado',v_estado,'modo',v_mode,'approved_via',v_via,'business_id',v_bid);
exception when others then return jsonb_build_object('ok',false,'error','exception','detail',sqlerrm); end;
$$;
grant execute on function declarar_plus(uuid,text,numeric,uuid,text,uuid) to anon, authenticated;

-- ── 4. fijar el término de la relación (en A lo llama el dueño; en B el cadete) ──
create or replace function set_cadete_business_terms(
  p_cadete_id uuid, p_business_id uuid, p_plus_mode text, p_base_trip_fee numeric default null, p_set_by uuid default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  if p_plus_mode not in ('manual','auto','cobro_directo') then return jsonb_build_object('ok',false,'error','modo_invalido'); end if;
  insert into cadete_business_terms(cadete_id, business_id, plus_mode, base_trip_fee, set_by)
  values (p_cadete_id, p_business_id, p_plus_mode, p_base_trip_fee, p_set_by)
  on conflict (cadete_id, business_id) do update
    set plus_mode=excluded.plus_mode, base_trip_fee=excluded.base_trip_fee,
        set_by=excluded.set_by, active=true, updated_at=now()
  returning id into v_id;
  return jsonb_build_object('ok',true,'id',v_id);
exception when others then return jsonb_build_object('ok',false,'error','exception','detail',sqlerrm); end;
$$;
grant execute on function set_cadete_business_terms(uuid,uuid,text,numeric,uuid) to anon, authenticated;

-- ── 5. transparencia Modelo B: el negocio-cliente VE los cobros del cadete (read-only, sin aprobar) ──
create or replace function negocio_plus_view(p_business_id uuid) returns jsonb
language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_build_object(
    'total', coalesce(sum(cp.monto),0),
    'items', coalesce(jsonb_agg(jsonb_build_object(
      'id',cp.id,'cadete',s.name,'tipo',cp.tipo,'monto',cp.monto,'nota',cp.nota,
      'order_id',cp.order_id,'declared_at',cp.declared_at) order by cp.declared_at desc),'[]'::jsonb)
  ), jsonb_build_object('total',0,'items','[]'::jsonb))
  from cadete_plus cp left join staff s on s.id=cp.cadete_id
  where cp.business_id=p_business_id and cp.approved_via='cobro_directo';
$$;
grant execute on function negocio_plus_view(uuid) to anon, authenticated;
