-- ============================================================
-- Migration 87 — Limpieza vespa_corrections: origin histórico + ruido zones
-- ============================================================
-- Diseñada sesión 1-jul, RE-VALIDADA 2026-07-02 noche contra la DB
-- post-migraciones 81-86. ✅ APLICADA 2026-07-03 ~12:45 ART (dale de Nico,
-- pieza separada de la cadena — la ventana original no corrió).
-- GATE re-corrido al aplicar: delete set 97 (era 96; +1 del 2/3-jul misma
-- mecánica) · solo zones · 0 coords_effect · 4 address_format intactas ·
-- origin NULL 850 (288 human/562 auto) exacto. 3 filas del delete set con
-- origin='human' = paso mecánico post-edición humana (la edición real vive
-- en su propia fila, no se borra). Verificación post: sin_origin 0 · backup
-- 97 · restante 0 · total 894→797 · backfill marker en 756 (los otros 94
-- se backfillearon y luego cayeron en el delete: 756+94=850 ✓). Shadow: 0 hits.
--
-- RE-VALIDACIÓN (los conteos CAMBIARON desde el diseño):
--   · context.origin NULL: 850 filas (diseño decía ~838; +12 = correcciones
--     que entraron entre el diseño y la mig 79 — todas pre-captura-de-origin).
--     Desglose: 288 con corrected_by → 'human' · 562 sin → 'auto'.
--   · Ruido zones coords→null: 96 de 859 (diseño decía 90/844; +6 nuevas =
--     ediciones de dirección del 1-jul — misma mecánica de ruido: el paso
--     de "limpiar coords" del re-geocode, NO una corrección real. Entran
--     igual al delete; el backup conserva todo).
--   · Interacción con backfill 83 (merchant_id): ORTOGONAL — no toca context ✓
--   · Interacción con estampado 84: BEFORE INSERT only, no toca filas viejas ✓
--   · Interacción con SHADOW 85: los UPDATE/DELETE disparan trg_rls_shadow.
--     MITIGADO: el paso 0 setea el claim del tenant en la sesión de la
--     migración → claim == fila → el shadow NO loguea nada. La lectura del
--     shadow de mañana queda LIMPIA (si igual apareciera algo, se distingue
--     por tbl='vespa_corrections' + op UPDATE/DELETE en ráfaga puntual).
--   · trg_vespa_ask_on_correction_insert: dispara SOLO en INSERT → los
--     UPDATE/DELETE de esta migración no lo tocan ✓
--
-- ROLLBACK:
--   -- (a) revertir el backfill de origin (solo lo marcado por esta mig):
--   UPDATE vespa_corrections SET context = context - 'origin' - 'origin_src'
--    WHERE context->>'origin_src' = 'backfill_mig87';
--   -- (b) restaurar el ruido borrado (OJO: deshabilitar el trigger de ask
--   --     para no disparar preguntas Vespa por filas viejas):
--   ALTER TABLE vespa_corrections DISABLE TRIGGER trg_vespa_ask_on_correction_insert;
--   INSERT INTO vespa_corrections SELECT * FROM _mig87_zones_noise_backup;
--   ALTER TABLE vespa_corrections ENABLE TRIGGER trg_vespa_ask_on_correction_insert;
--   -- (c) DROP TABLE _mig87_zones_noise_backup;  (recién cuando se confirme todo)
-- ============================================================

-- 0) Shadow silencioso: claim de sesión = 7Tres7 → claim == fila → cero hits
select set_config('request.jwt.claims',
  '{"business_id":"d162fbc2-7dfc-4afb-88d0-75c491876ca5"}', false);

-- 1) Backfill de context.origin en las 850 filas históricas (pre-mig-79).
--    Regla: corrected_by presente → 'human' · ausente → 'auto'.
--    Marcado con origin_src para rollback selectivo.
update vespa_corrections
   set context = coalesce(context, '{}'::jsonb)
       || jsonb_build_object(
            'origin', case when corrected_by is not null then 'human' else 'auto' end,
            'origin_src', 'backfill_mig87')
 where context->>'origin' is null;

-- 2) Ruido zones coords→null (96 filas): backup + delete.
--    Son el paso mecánico de "limpiar coords" del pipeline de re-geocode,
--    no correcciones — ensucian el feed/triage de Vespa.
create table if not exists _mig87_zones_noise_backup as
  select * from vespa_corrections
   where skill_type = 'zones'
     and new_value->>'delivery_zone_id' is null
     and new_value->>'delivery_lat' is null
     and new_value->>'delivery_lng' is null;

delete from vespa_corrections
 where skill_type = 'zones'
   and new_value->>'delivery_zone_id' is null
   and new_value->>'delivery_lat' is null
   and new_value->>'delivery_lng' is null;

-- 3) Verificación: ambas deben dar 0 / 96
do $$
declare v int;
begin
  select count(*) into v from vespa_corrections where context->>'origin' is null;
  raise notice 'vespa_corrections sin origin (esperado 0): %', v;
  select count(*) into v from _mig87_zones_noise_backup;
  raise notice 'ruido zones respaldado (esperado 96): %', v;
  select count(*) into v from vespa_corrections
   where skill_type = 'zones' and new_value->>'delivery_zone_id' is null
     and new_value->>'delivery_lat' is null and new_value->>'delivery_lng' is null;
  raise notice 'ruido zones restante (esperado 0): %', v;
end $$;
