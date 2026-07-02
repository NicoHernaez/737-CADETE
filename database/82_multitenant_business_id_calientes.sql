-- ============================================================
-- Migration 82 — F0 etapa 1: business_id en tablas CALIENTES
-- ============================================================
-- delivery_locations (24.5k filas, POSTs nativos cada ~30s) y
-- print_jobs (12.2k filas, inserts en cada confirmación).
--
-- ADD COLUMN NULL sin default = cambio de metadata puro en Postgres,
-- NO reescribe la tabla, NO lockea escrituras en curso. Por eso van
-- separadas de la 81: si algo sale raro acá, el rollback es aislado.
--
-- Sin índice sobre business_id por ahora: con 1 tenant no filtra nada
-- y suma costo de write en la tabla más caliente. Se agrega en etapa 3
-- cuando el RLS enforcing lo necesite.
--
-- ROLLBACK:
--   ALTER TABLE delivery_locations DROP COLUMN IF EXISTS business_id;
--   ALTER TABLE print_jobs         DROP COLUMN IF EXISTS business_id;
-- ============================================================

ALTER TABLE delivery_locations
  ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES business_config(id);

ALTER TABLE print_jobs
  ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES business_config(id);
