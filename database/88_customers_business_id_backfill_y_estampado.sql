-- ============================================================
-- Migration 88 — customers.business_id: backfill + estampado fail-soft
-- ============================================================
-- ✅ APLICADA 2026-07-03 noche (dale de Nico).
--
-- ORIGEN: primera detección REAL del shadow system (mig 85). La cascada de los pines de
-- Nico (noche 2/3-jul, trigger de stats del cliente) flageó 8 mismatches contra customers
-- con business_id NULL → auditoría: los 2.927 customers estaban en NULL. La columna existía
-- pero quedó FUERA del scope del backfill de la mig 83 (cubrió las otras 7 tablas) y del
-- estampado de la mig 84. Ninguna auditoría manual lo había visto — lo cazó el canario.
--
-- (a) BACKFILL idempotente (patrón mig 83) — con session_replication_role='replica' para NO
--     disparar trg_customer_events (2.927 eventos al bus del cerebro), el recálculo de
--     retención ni updated_at (es backfill puro, no una edición real).
-- (b) ESTAMPADO fail-soft en INSERT (patrón mig 84, trigger BEFORE 'trg_stamp_business_id';
--     el shadow es AFTER → siempre ve la fila ya estampada):
--     1º el claim de la request (jwt claim o header x-business-id — el customer nace de una
--        sesión de app identificada; misma extracción que fn_rls_shadow_check),
--     2º fallback singleton + WARNING si hay >1 merchants.
-- (c) Verificación: 0 NULLs post-backfill.
--
-- ROLLBACK (solo del estampado; el backfill es dato correcto, no se revierte):
--   DROP TRIGGER IF EXISTS trg_stamp_business_id ON customers;
--   DROP FUNCTION IF EXISTS fn_stamp_business_customers();
-- ============================================================

-- 0) Shadow silencioso durante la migración: claim de sesión = 7Tres7 (patrón mig 87)
select set_config('request.jwt.claims',
  '{"business_id":"d162fbc2-7dfc-4afb-88d0-75c491876ca5"}', false);

-- (b) primero el estampado, así ningún INSERT entra en NULL entre backfill y trigger
create or replace function fn_stamp_business_customers() returns trigger
language plpgsql as $$
declare v_n int;
begin
  if NEW.business_id is null then
    -- 1) claim de la request: el customer nace de una sesión de app con tenant identificado
    begin
      NEW.business_id := coalesce(
        nullif(coalesce(current_setting('request.jwt.claims', true), '{}')::json ->> 'business_id', ''),
        nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-business-id', '')
      )::uuid;
    exception when others then
      NEW.business_id := null;
    end;
    -- 2) fallback singleton + WARNING en multi-merchant (patrón fn_stamp_business_singleton_failsoft)
    if NEW.business_id is null then
      NEW.business_id := fn_singleton_business_id();
      select count(*) into v_n from business_config;
      if v_n > 1 then
        raise warning 'customers.business_id NULL en INSERT: estampado al singleton con % merchants — la app debe estampar el real.', v_n;
      end if;
    end if;
  end if;
  return NEW;
exception when others then
  return NEW; -- fail-soft: jamás bloquear el alta de un cliente
end $$;

drop trigger if exists trg_stamp_business_id on customers;
create trigger trg_stamp_business_id
  before insert on customers
  for each row execute function fn_stamp_business_customers();

-- (a) backfill idempotente, sin tormenta de triggers (events/retention/updated_at)
begin;
set local session_replication_role = 'replica';
update customers
   set business_id = fn_singleton_business_id()
 where business_id is null;
commit;

-- (c) verificación
do $$
declare v int;
begin
  select count(*) into v from customers where business_id is null;
  raise notice 'customers sin business_id (esperado 0): %', v;
  select count(*) into v from customers;
  raise notice 'customers total: %', v;
end $$;
