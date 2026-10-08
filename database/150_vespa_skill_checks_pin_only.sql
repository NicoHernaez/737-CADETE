-- ============================================================
-- Migration 150 — Vespa: los CHECK de skill_type no conocían el modo pin-only
-- 8-oct-2026 · APLICADA 8-oct 15:35 ART por MCP (150_vespa_skill_checks_pin_only + 150b_vespa_questions_correction_nullable)
-- Rollback: database/150_ROLLBACK.sql
-- ============================================================
-- Diagnóstico (8-oct): Vespa no genera lecciones ni preguntas desde el 13-ago.
--   * Mig 135 (13-ago) dejó a 7Tres7 en vespa_ask_skills = ["geocode","pin_learn"]
--     → las correcciones `zones` (las ÚNICAS que alguna vez produjeron lecciones:
--     52/52 son skill zones) ya no llegan a vespa-ask. Era lo pedido.
--   * PERO los CHECK de mig 59 siguen en ('zones','routes') para vespa_lessons y
--     vespa_questions, y vespa_corrections no conoce 'pin_learn':
--       - vespa-ask SILENT_LEARN de geocode (21-ago, 29-ago) → INSERT rechazado,
--         error tragado, corrección marcada SILENT_LEARN igual. 0 lecciones.
--       - vespa-pin-learn "pregunta" (ej. #8168 el 7-oct, 413 m) → INSERT
--         skill 'pin_learn' rechazado, el summary dice questions:1. 0 preguntas.
--       - vespa-pin-learn auditoría → 15 eventos pin_aprendido, 0 filas
--         vespa_corrections pin_learn (y el guard humanPin nunca reconoce
--         los pines puestos por Vespa).
--   Las 3 fallas son silenciosas porque las edges no miraban el `error`.
--
-- Este archivo SOLO ensancha los CHECK (no toca datos, no toca GATE B).
-- Las edges endurecidas (vespa-ask / vespa-pin-learn) van en la misma rama.
-- ============================================================

begin;

alter table public.vespa_lessons drop constraint if exists vespa_lessons_skill_type_check;
alter table public.vespa_lessons add constraint vespa_lessons_skill_type_check
  check (skill_type = any (array['zones','routes','geocode','address_format','pin_learn']));

alter table public.vespa_questions drop constraint if exists vespa_questions_skill_type_check;
alter table public.vespa_questions add constraint vespa_questions_skill_type_check
  check (skill_type = any (array['zones','routes','geocode','address_format','pin_learn']));

alter table public.vespa_corrections drop constraint if exists vespa_corrections_skill_type_check;
alter table public.vespa_corrections add constraint vespa_corrections_skill_type_check
  check (skill_type = any (array['zones','routes','geocode','address_format','pin_ok','pin_learn']));

-- 150b (aplicada 8-oct 15:35 junto con la 150): las preguntas de vespa-pin-learn
-- no nacen de una corrección (llevan order_id + context, mig 136) y el NOT NULL
-- las rechazaba aunque el CHECK ya las aceptara. vespa-learn ya responde
-- 400 no_correction si le llega una pregunta sin corrección.
alter table public.vespa_questions alter column related_correction_id drop not null;

commit;

-- Verificación post-aplicación (solo lectura):
--   select conrelid::regclass, pg_get_constraintdef(oid) from pg_constraint
--    where conname like 'vespa_%_skill_type_check';
-- Smoke (con rollback, sin pg_net: usar processed=true para no disparar vespa-ask):
--   begin;
--   insert into vespa_lessons(skill_type, summary, confidence) values ('geocode','smoke',0.4);
--   insert into vespa_questions(skill_type, question_text, status) values ('pin_learn','smoke','dismissed');
--   rollback;
