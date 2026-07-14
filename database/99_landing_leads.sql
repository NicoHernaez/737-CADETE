-- 99_landing_leads.sql — Lista de espera de la landing cadeteok.com
-- Camino B (decisión de Nico 14-jul): la landing NO escribe con anon key directo.
-- Escribe vía edge `landing-lead` (service role) → RLS ON sin policy de INSERT anon:
-- nadie inserta desde el browser con el anon key; solo el service role de la edge.
-- Lectura: Nico via dashboard / service role.

create table if not exists public.landing_leads (
  id            uuid primary key default gen_random_uuid(),
  business_name text not null,
  city          text not null,
  whatsapp      text not null,
  source        text not null default 'cadeteok.com',
  user_agent    text,
  ip_hash       text,          -- hash del IP (no el IP crudo) para rate-limit/dedupe sin PII
  created_at    timestamptz not null default now()
);

comment on table public.landing_leads is
  'Leads de la lista de espera de la landing cadeteok.com. Escritos por la edge landing-lead (service role).';

alter table public.landing_leads enable row level security;
-- Sin policies: RLS ON + 0 policies = el anon/authenticated NO puede leer ni escribir.
-- El service role (edge) bypassa RLS. Fail-closed by design.

create index if not exists idx_landing_leads_created_at on public.landing_leads (created_at desc);
