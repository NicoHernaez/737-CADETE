-- Migración 68 (Feedback · "Ayudanos a mejorar") — tabla + RPC, tabla NUEVA (no toca operativas)
-- =============================================================================
-- Caja de sugerencias simple para los dos públicos (cadete + encargado). El usuario SOLO escribe texto;
-- el RPC adjunta solo el contexto accionable: quién (staff_id + role resuelto de staff), desde dónde
-- (context), build (build-id que ya manda el front) y business_id (scoping multi-tenant, default 7Tres7).
-- Sin notificaciones (Nico lee la tabla cuando quiere). MEJORA FUTURA (NO construida): avisar por
-- WhatsApp/email al recibir feedback.
-- =============================================================================

create table if not exists feedback (
  id          uuid primary key default gen_random_uuid(),
  text        text not null,
  staff_id    uuid references staff(id),
  role        text,                 -- resuelto del staff (cadete/encargado) — accionable vs adivinanza
  business_id uuid,                 -- scoping por comercio (multi-tenant)
  context     text,                 -- pantalla/origen (app_cadete | panel_encargado | ...)
  build       text,                 -- build-id de la app al momento de escribir
  created_at  timestamptz not null default now()
);
create index if not exists idx_feedback_created on feedback(created_at desc);
alter table feedback enable row level security;  -- sin policies: solo service_role / security definer escribe

create or replace function submit_feedback(
  p_text text, p_staff_id uuid default null, p_context text default null, p_build text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_role text; v_bid uuid;
begin
  if p_text is null or length(trim(p_text)) < 2 then return jsonb_build_object('ok',false,'error','empty'); end if;
  if p_staff_id is not null then
    select role, business_id into v_role, v_bid from staff where id = p_staff_id;
  end if;
  insert into feedback (text, staff_id, role, business_id, context, build)
  values (left(trim(p_text), 4000), p_staff_id, v_role,
          coalesce(v_bid, 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'),  -- default 7Tres7 (single-tenant hoy)
          nullif(p_context,''), nullif(p_build,''));
  return jsonb_build_object('ok',true);
exception when others then
  return jsonb_build_object('ok',false,'error','exception','detail',sqlerrm);
end;
$$;
grant execute on function submit_feedback(text,uuid,text,text) to anon, authenticated;
