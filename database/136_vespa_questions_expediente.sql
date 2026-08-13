-- ============================================================
-- Migration 136 — Vespa pieza 2: la pregunta viaja con su EXPEDIENTE
-- 13-ago-2026 · dale de Nico ("arranca", informe Vespa pieza 2)
-- ============================================================
-- Nunca más pregunta pelada sin contexto: cada vespa_question lleva
-- referencia al pedido + contexto estructurado (dirección original, qué
-- intentó Vespa, pin actual vs propuesto) para que la bandeja del panel
-- renderice el expediente con mapita sin joins frágiles.
--
-- order_id SIN foreign key a propósito: hay preguntas históricas cuyos
-- pedidos ya no existen (fixtures borrados, limpiezas) — la UI joinea con
-- LEFT y muestra "pedido eliminado". Un FK rompería el backfill.

alter table vespa_questions add column if not exists order_id uuid;
alter table vespa_questions add column if not exists context jsonb;
comment on column vespa_questions.order_id is 'Pedido del expediente (sin FK: puede haberse borrado; LEFT join en la UI)';
comment on column vespa_questions.context is 'Expediente estructurado: dirección, old/new coords, pin propuesto (pin_learn: cluster/pin_viejo/dist_pin_m), copiado de la corrección al crear';

-- Backfill de históricas desde la corrección asociada (cierra también la
-- deuda multi-tenant: vespa-ask nunca seteó merchant_id)
update vespa_questions q
   set order_id    = coalesce(q.order_id, case when c.entity_type = 'order' then c.entity_id end),
       merchant_id = coalesce(q.merchant_id, c.merchant_id),
       context     = coalesce(q.context,
                       coalesce(c.context, '{}'::jsonb)
                       || jsonb_build_object('old_value', c.old_value, 'new_value', c.new_value, 'backfilled', true))
  from vespa_corrections c
 where c.id = q.related_correction_id
   and (q.order_id is null or q.merchant_id is null or q.context is null);

-- Verificación (ejecutada 13-ago): tras el backfill, todas las preguntas con
-- related_correction_id tienen order_id + merchant_id + context; las pin_learn
-- nuevas los traen desde el edge (deploy v4 mismo día).
