-- 30-jul-2026 · EJECUTADO en prod (MCP) — fix inconsistencia $3.500/$4.000
-- Contexto: staff.trip_fee ya estaba en 4000 (script 20260728) pero el panel
-- encargado (heatmap de precios + Editor Zonas V2) seguía mostrando 3500 por
-- hardcodes, y business_config.delivery_base_fee (mig 128) quedó NULL para
-- 7Tres7 (la mig no backfilleó tenants existentes).
-- Desde hoy delivery_base_fee es LA fuente de la base por tenant: la leen
-- getTenantBaseFee() (index.html), Z2_DEFAULTS (encargado.js), el alta de
-- despacho.html y cotizar-flete. Guard IS NULL = idempotente y no pisa un
-- valor seteado a mano después.

UPDATE business_config
SET delivery_base_fee = 4000
WHERE slug = '7tres7'
  AND delivery_base_fee IS NULL;
-- RETURNING: 7tres7 → 4000 (verificado 30-jul)
