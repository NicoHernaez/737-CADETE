-- ═══════════════════════════════════════════════════════════════════════════
-- Migración 90 — WhatsApp de soporte para cadetes (wizard de alta self-service)
--
-- Para cadetes independientes / merchants SIN encargado técnico: el wizard de
-- onboard.html?equipo=1 muestra "Escribir a soporte" con auto-diagnóstico
-- prellenado (modelo, Android/WebView, resultado GPS). El número es POR NEGOCIO:
--   business_config.cadete_support_whatsapp (text, formato libre; el cliente
--   normaliza a dígitos para wa.me).
--
-- Editable desde el panel encargado (card Dispositivos) vía RPC security definer
-- (el panel usa anon key; RLS de business_config solo deja UPDATE a authenticated).
-- Seed: 7Tres7 arranca con el WhatsApp del negocio (+5492302515656).
--
-- Aplicada vía MCP el 2026-07-04. Idempotente.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE business_config ADD COLUMN IF NOT EXISTS cadete_support_whatsapp text;

-- Seed 7Tres7 (solo si está vacío — no pisa un valor que Nico haya cambiado)
UPDATE business_config
   SET cadete_support_whatsapp = '+5492302515656'
 WHERE id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'
   AND (cadete_support_whatsapp IS NULL OR cadete_support_whatsapp = '');

-- RPC para editar desde el panel (anon key). Valida formato: 10-15 dígitos
-- (se permite +, espacios y guiones que se descartan). '' o NULL = borrar.
CREATE OR REPLACE FUNCTION set_cadete_support_whatsapp(p_business_id uuid, p_whatsapp text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits text;
BEGIN
  IF p_business_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'business_id_requerido');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM business_config WHERE id = p_business_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'negocio_inexistente');
  END IF;

  IF p_whatsapp IS NULL OR btrim(p_whatsapp) = '' THEN
    UPDATE business_config SET cadete_support_whatsapp = NULL, updated_at = now()
     WHERE id = p_business_id;
    RETURN jsonb_build_object('ok', true, 'value', NULL);
  END IF;

  v_digits := regexp_replace(p_whatsapp, '[^0-9]', '', 'g');
  IF length(v_digits) < 10 OR length(v_digits) > 15 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'formato_invalido');
  END IF;

  UPDATE business_config SET cadete_support_whatsapp = '+' || v_digits, updated_at = now()
   WHERE id = p_business_id;
  RETURN jsonb_build_object('ok', true, 'value', '+' || v_digits);
END;
$$;

GRANT EXECUTE ON FUNCTION set_cadete_support_whatsapp(uuid, text) TO anon, authenticated;
