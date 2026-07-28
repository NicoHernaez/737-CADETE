-- Migration 125 — DESTAPE de la carga de pedido por foto/texto (Boca 1)
--
-- Decisión de Nico 28-jul ("terminame lo de carga de pedido al 100%"): la boca
-- 📷 foto / 📋 texto pegado del intake sale de sombra y queda disponible para
-- TODOS los tenants, actuales y futuros. La telemetría (intake_vision_reads +
-- shadow_feedback) SIGUE registrando cada lectura — el gate de calidad ahora se
-- monitorea en vivo en vez de bloquear el acceso.
--
-- Protección de costo intacta: cap global $10/mes en vespa_api_usage
-- (edge intake-vision). Si se llena, la lectura falla con gracia y el form
-- sigue funcionando a mano.

UPDATE business_config SET intake_vision_enabled = true WHERE intake_vision_enabled IS DISTINCT FROM true;

ALTER TABLE business_config ALTER COLUMN intake_vision_enabled SET DEFAULT true;
