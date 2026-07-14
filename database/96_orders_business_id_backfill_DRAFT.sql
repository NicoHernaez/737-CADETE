-- ============================================================
-- Migration 96 (DRAFT — NO APLICADA) — orders.business_id: backfill + estampado con claim
-- ============================================================
-- ⛔ PROPUESTA Etapa C0 (branch f0/etapa-c-propuesta). NO aplicar hasta gate 17-jul verde + dale de Nico.
--
-- DIAGNÓSTICO C0 (14-jul-2026, verificado en DB):
--   · orders total = 4088 · business_id NULL = 3147 (feb-24 → jun-24) · d162fbc2 = 941.
--   · NULL en los últimos 7 días = 0 → los NUEVOS pedidos YA se estampan (el gap es puro histórico).
--   · La deuda la descubrió el smoke de A3 (el guard del sorteo/lucy con `=d162fbc2` habría excluido 3147
--     pedidos de 7Tres7 sin estampar — por eso los guards de A3 son NULL-tolerantes hasta este backfill).
--
-- HALLAZGO: el estampado actual de orders (`fn_orders_stamp_business_id`) SOLO hace fallback singleton,
-- NO lee el claim de la request como sí hace el de customers (mig 88). Para multi-tenant correcto (un
-- pedido de VERDE que no seteó business_id explícito NO debe caer al singleton 7Tres7) hay que upgradearlo.
--
-- Mismo patrón que mig 88 (customers): (a) upgrade del estampado, (b) backfill con replica_role, (c) verificación.
-- El SET NOT NULL de la columna queda para C3 (enforcing), no acá — primero convivimos con el claim en shadow.
--
-- ROLLBACK del estampado (el backfill es dato correcto, no se revierte):
--   restaurar fn_orders_stamp_business_id a la versión singleton-only (guardada en git pre-96).
-- ============================================================

-- 0) Shadow silencioso durante la migración: claim de sesión = 7Tres7 (patrón mig 87/88)
select set_config('request.jwt.claims',
  '{"business_id":"d162fbc2-7dfc-4afb-88d0-75c491876ca5"}', false);

-- (a) UPGRADE del estampado: 1º claim de la request (jwt/header), 2º fallback singleton + WARNING.
--     (así ningún INSERT nuevo entra en NULL entre el backfill y el estampado, y VERDE queda bien estampado)
create or replace function public.fn_orders_stamp_business_id()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare v_n int;
begin
  if NEW.business_id is null then
    -- 1) claim de la request: el pedido nace de una sesión de app con tenant identificado
    --    (Caja/Online/Mozo mandan x-business-id; el puente de VERDE setea business_id explícito en el INSERT
    --     y ni entra acá). Misma extracción que fn_rls_shadow_check / mig 88.
    begin
      NEW.business_id := coalesce(
        nullif(coalesce(current_setting('request.jwt.claims', true), '{}')::json ->> 'business_id', ''),
        nullif(coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-business-id', '')
      )::uuid;
    exception when others then
      NEW.business_id := null;
    end;
    -- 2) fallback singleton + WARNING en multi-merchant
    if NEW.business_id is null then
      NEW.business_id := fn_singleton_business_id();
      select count(*) into v_n from business_config;
      if v_n > 1 then
        raise warning 'orders.business_id NULL en INSERT (order_number=%): estampado al singleton con % merchants — la app/puente debe estampar el business_id real.', NEW.order_number, v_n;
      end if;
    end if;
  end if;
  return NEW;
exception when others then
  return NEW; -- fail-soft: jamás bloquear el alta de un pedido
end $function$;

-- (b) backfill idempotente, SIN tormenta de triggers (print/stats/events/updated_at) sobre 3147 pedidos
--     ⚠️ session_replication_role='replica' es OBLIGATORIO: sin esto, tocar 3147 orders dispara
--        create_print_jobs_for_order (¡impresión física!), update_customer_stats, fn_order_to_event, etc.
begin;
set local session_replication_role = 'replica';
update public.orders
   set business_id = fn_singleton_business_id()
 where business_id is null;
commit;

-- (c) verificación
do $$
declare v int;
begin
  select count(*) into v from public.orders where business_id is null;
  raise notice 'orders sin business_id (esperado 0): %', v;
  select count(*) into v from public.orders;
  raise notice 'orders total: %', v;
end $$;

-- NOTA C3 (enforcing, NO acá): tras confirmar 0 NULLs y con el claim JWT fluyendo (C1),
--   alter table public.orders alter column business_id set not null;
