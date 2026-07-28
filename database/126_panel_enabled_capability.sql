-- Migration 126 — CIERRE DE CLASE "negocio cae en la app de cadete" (28-jul)
--
-- Causa raíz: /entrar usaba operator_type='restaurant_with_fleet' como PROXY de
-- "es 7Tres7" para rutear al panel Fleet — y el alta de negocio (insert_merchant)
-- defaultea ese mismo tipo → todo negocio nuevo heredaba la superficie de 7Tres7,
-- que para cualquier otro tenant degrada a la vista de cadete-empleado (capturas
-- de Nico, alta Panadería Don Pedro).
--
-- Fix de clase: la capability "tiene panel Fleet" deja de inferirse del tipo y
-- vive POR TENANT en el server. DEFAULT false = el negocio nº 500 va al despacho
-- sin que nadie recuerde nada. operator_type queda describiendo el negocio.
-- BACKFILL implícito: todos los tenants existentes ≠ 7Tres7 quedan en false
-- (al 28-jul: 1 corregido — Panadería Don Pedro; Grupo Pico y nico ya ruteaban
-- bien por su tipo, ahora rutean bien por la capability).

ALTER TABLE business_config ADD COLUMN IF NOT EXISTS panel_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN business_config.panel_enabled IS
  'Ruteo /entrar: encargado → panel Fleet (index.html) solo si true; false → despacho. El panel es single-tenant 7Tres7 hasta que se multi-tenantice.';

UPDATE business_config SET panel_enabled = true
WHERE id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';  -- 7Tres7, único panel Fleet real hoy
