-- 103_landing_leads_courier.sql — Opción B: landing_leads soporta leads de CADETE además de negocio.
-- La tesis es cadete-céntrica → la landing (rediseño) tiene dos entradas (negocio / cadete) y ambas
-- escriben a la misma tabla vía la edge landing-lead. Un solo lugar para revisar todos los leads.

alter table public.landing_leads
  add column if not exists type      text not null default 'business',
  add column if not exists name      text,   -- nombre del cadete (los negocios usan business_name)
  add column if not exists work_mode text;    -- cadete: solo | grupo | ambos

-- el cadete no tiene business_name
alter table public.landing_leads alter column business_name drop not null;

alter table public.landing_leads drop constraint if exists landing_leads_type_check;
alter table public.landing_leads add constraint landing_leads_type_check
  check (type in ('business','courier'));

alter table public.landing_leads drop constraint if exists landing_leads_work_mode_check;
alter table public.landing_leads add constraint landing_leads_work_mode_check
  check (work_mode is null or work_mode in ('solo','grupo','ambos'));

-- coherencia: negocio ⇒ business_name; cadete ⇒ name
alter table public.landing_leads drop constraint if exists landing_leads_identity_check;
alter table public.landing_leads add constraint landing_leads_identity_check
  check ((type = 'business' and business_name is not null)
      or (type = 'courier'  and name is not null));

comment on column public.landing_leads.type is 'business | courier';
comment on column public.landing_leads.name is 'Nombre del cadete (leads type=courier).';
comment on column public.landing_leads.work_mode is 'Cadete: solo | grupo | ambos (mapea grupos de reparto).';
