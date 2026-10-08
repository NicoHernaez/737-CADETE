-- Rollback de la migración 150 (vuelve a los CHECK de mig 59 / mig 100).
-- OJO: si ya existen filas con skills nuevas, el ADD CONSTRAINT falla (es lo
-- correcto: no se pierden datos en silencio). Revisar antes:
--   select 'lessons', skill_type, count(*) from vespa_lessons where skill_type not in ('zones','routes') group by 2
--   union all select 'questions', skill_type, count(*) from vespa_questions where skill_type not in ('zones','routes') group by 2
--   union all select 'corrections', skill_type, count(*) from vespa_corrections where skill_type = 'pin_learn' group by 2;
-- Si hay filas y igual se quiere volver: agregar NOT VALID a cada ADD CONSTRAINT.
begin;
alter table public.vespa_lessons drop constraint if exists vespa_lessons_skill_type_check;
alter table public.vespa_lessons add constraint vespa_lessons_skill_type_check
  check (skill_type = any (array['zones','routes']));
alter table public.vespa_questions drop constraint if exists vespa_questions_skill_type_check;
alter table public.vespa_questions add constraint vespa_questions_skill_type_check
  check (skill_type = any (array['zones','routes']));
alter table public.vespa_corrections drop constraint if exists vespa_corrections_skill_type_check;
alter table public.vespa_corrections add constraint vespa_corrections_skill_type_check
  check (skill_type = any (array['zones','routes','geocode','address_format','pin_ok']));
-- 150b: falla si ya hay preguntas pin_learn sin corrección (correcto: no se borran en silencio).
alter table public.vespa_questions alter column related_correction_id set not null;
commit;
-- Edges: redeployar vespa-ask / vespa-pin-learn desde el commit previo (9a10d23)
-- o simplemente no deployar las de esta rama (las desplegadas hoy = v17 / v13).
