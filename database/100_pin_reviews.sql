-- 100_pin_reviews.sql — Item 2 (detector UX): botón "✓ Está bien así" por DIRECCIÓN.
-- Nico valida "esta dirección está bien aunque el GPS diga otra cosa" → cubre pedidos
-- futuros a la misma dirección. Review por address_key, NO por order_id.
-- La dirección revisada-OK desaparece del detector y NO se re-lista salvo NUEVA EVIDENCIA
-- PEOR (una entrega futura a >reviewed_dist_m + BUFFER). Además alimenta a Vespa como
-- señal "distancia con explicación sana" (skill_type='pin_ok').

-- ── tabla de reviews (por dirección normalizada) ──
create table if not exists public.pin_reviews (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid,                       -- NULL = legacy 7Tres7
  address_key     text not null,              -- dirección normalizada (= addr_key de la vista)
  verdict         text not null default 'ok' check (verdict in ('ok')),
  reviewed_dist_m integer,                    -- peor distancia validada como sana (ancla anti-noise)
  reviewed_by     uuid references staff(id),
  note            text,
  reviewed_at     timestamptz not null default now()
);
comment on table public.pin_reviews is
  'Direcciones marcadas "está bien así" en el detector de pines. Excluyen la dirección del detector salvo nueva evidencia peor (mig 100).';

-- un review OK por (business_id, address_key); business_id NULL colapsa a un sentinel
create unique index if not exists uq_pin_reviews_addr
  on public.pin_reviews (coalesce(business_id, '00000000-0000-0000-0000-000000000000'::uuid), address_key, verdict);

-- ── permitir el skill_type 'pin_ok' en vespa_corrections (señal del detector) ──
alter table public.vespa_corrections drop constraint if exists vespa_corrections_skill_type_check;
alter table public.vespa_corrections add constraint vespa_corrections_skill_type_check
  check (skill_type = any (array['zones','routes','geocode','address_format','pin_ok']));

-- ── RPC: marcar dirección como "está bien así" ──
create or replace function public.review_pin_ok(
  p_business_id  uuid,
  p_address_key  text,
  p_dist_m       integer,
  p_last_order_id uuid
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_by  uuid;
  v_key text;
begin
  -- reviewer desde header x-encargado-id (REGLA 3: request.headers JSON GUC)
  v_by := nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-encargado-id', '')::uuid;
  v_key := lower(regexp_replace(btrim(p_address_key), '\s+', ' ', 'g'));

  -- upsert sin ON CONFLICT (evita fricción con el índice de expresión): update-then-insert
  update pin_reviews
     set reviewed_dist_m = p_dist_m, reviewed_by = v_by, reviewed_at = now()
   where verdict = 'ok' and address_key = v_key
     and (business_id is not distinct from p_business_id);
  if not found then
    insert into pin_reviews (business_id, address_key, verdict, reviewed_dist_m, reviewed_by)
    values (p_business_id, v_key, 'ok', p_dist_m, v_by);
  end if;

  -- señal a Vespa: distancia con explicación sana (no re-preguntar a ciegas).
  -- processed=true: es un AVISO para el Vespa futuro (spec item 3), NO una corrección
  -- que el motor de confianza actual deba triage-ar → no ensucia el loop vivo.
  if p_last_order_id is not null then
    insert into vespa_corrections (skill_type, entity_type, entity_id, field_name, new_value, corrected_by, context, processed)
    values ('pin_ok', 'order', p_last_order_id, 'delivery_pin',
            jsonb_build_object('verdict', 'ok', 'dist_m', p_dist_m),
            v_by,
            jsonb_build_object('address_key', v_key, 'reason', 'distance_with_healthy_explanation'),
            true);
  end if;
end $$;

grant execute on function public.review_pin_ok(uuid, text, integer, uuid) to anon, authenticated;

-- ── envolver la vista para excluir direcciones revisadas-OK (salvo evidencia peor) ──
alter view v_pines_sospechosos rename to v_pines_sospechosos_raw;

create view v_pines_sospechosos as
select raw.*
from v_pines_sospechosos_raw raw
left join lateral (
  select pr.reviewed_at, pr.reviewed_dist_m
  from pin_reviews pr
  where pr.verdict = 'ok'
    and pr.address_key = raw.address_key
    and (pr.business_id is not distinct from raw.business_id)
  order by pr.reviewed_at desc
  limit 1
) pr on true
-- nunca revisada, O una entrega peor que lo validado (+300m de colchón anti-ruido GPS)
where pr.reviewed_at is null
   or raw.peor_dist_m > coalesce(pr.reviewed_dist_m, 0) + 300
order by raw.veces desc, raw.peor_dist_m desc;

grant select on v_pines_sospechosos to anon, authenticated;
