-- =====================================================================================
-- 104_piloto_grupo_intake_fields.sql
-- Fundación del PILOTO GRUPO (docs/PLAN-PILOTO-GRUPO.md). Aditivo, aplicado 15-jul-2026.
--
-- Contexto: el grupo de cadetes ES el tenant; las pizzerías son ETIQUETAS DE ORIGEN en el
-- pedido (leads futuros). El intake (edge merchant-intake) captura origen + pickup por pedido.
--
-- Dependencia: la mig 92 (merchant_integrations + orders.external_source/external_order_id +
-- trigger notify_merchant_status) se aplicó también el 15-jul (su gate "triggers scopeados por
-- tenant" quedó cumplido por la Etapa A de F0 el 14-jul). Este archivo suma solo los campos del piloto.
--
-- Todo IF NOT EXISTS → idempotente. No toca NOT NULL de columnas existentes, ni RLS, ni datos.
-- =====================================================================================

BEGIN;

-- Etiqueta de la pizzería/origen del pedido (dropdown configurable + "Otro" en el form de intake).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS origin_label text;

-- Retiro (pickup) por pedido: para una cadetería multi-pizzería el punto de retiro varía.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_address text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_notes   text;

-- Lista de orígenes conocidos por tenant (sembrada vacía; crece con el uso desde el edge intake).
-- Racional: los orígenes son leads futuros → identidad estable para el reporte "envíos por origen".
ALTER TABLE business_config ADD COLUMN IF NOT EXISTS origins jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMIT;

-- ROLLBACK (manual, si hiciera falta):
-- ALTER TABLE orders DROP COLUMN IF EXISTS origin_label, DROP COLUMN IF EXISTS pickup_address, DROP COLUMN IF EXISTS pickup_notes;
-- ALTER TABLE business_config DROP COLUMN IF EXISTS origins;
