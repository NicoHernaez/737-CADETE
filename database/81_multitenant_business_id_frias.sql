-- ============================================================
-- Migration 81 — F0 etapa 1: business_id en tablas FRÍAS
-- ============================================================
-- Decisión de tenant (Nico 2026-07-02): A→D por etapas.
-- Etapa 1 = business_id + backfill + RLS SHADOW (no bloquea).
--
-- Agrega business_id NULLABLE + FK a:
--   delivery_settlements (101 filas), dining_tables (48),
--   dining_sections (padre de dining_tables, sin col de tenant),
--   printers (padre de print_jobs, sin col de tenant).
--
-- NULLABLE transitorio a propósito: NOT NULL recién en etapa 3
-- (gate de Nico) cuando el mapa de escritores estampe al 100%.
-- SIN DEFAULT hardcodeado (fósil multi-tenant). Backfill en la 83,
-- estampado fail-soft en la 84.
--
-- ROLLBACK:
--   ALTER TABLE delivery_settlements DROP COLUMN IF EXISTS business_id;
--   ALTER TABLE dining_tables        DROP COLUMN IF EXISTS business_id;
--   ALTER TABLE dining_sections     DROP COLUMN IF EXISTS business_id;
--   ALTER TABLE printers             DROP COLUMN IF EXISTS business_id;
-- ============================================================

ALTER TABLE delivery_settlements
  ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES business_config(id);

ALTER TABLE dining_tables
  ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES business_config(id);

ALTER TABLE dining_sections
  ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES business_config(id);

ALTER TABLE printers
  ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES business_config(id);
