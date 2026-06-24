-- =====================================================================================
-- 73_autodeliver_config_fail_loud.sql
-- Tanda 1 · Paso 3 del fix del auto-entregado (ver docs/AUTODELIVER-BUSINESSID-FIX.md).
--
-- Reescribe fn_autodeliver_config de `sql` a `plpgsql` para poder RAISE WARNING cuando recibe
-- business_id NULL — que es EL bug de esta sesión (orders.business_id NULL hacía caer la config
-- a defaults enabled:false en silencio, apagando el auto-entregado para todos).
--
-- FAIL-LOUD, NO auto-cura: ante NULL devuelve defaults (enabled:false = apagado, fail-safe) Y
-- grita en el log. Descartado resolver al singleton en silencio.
--
-- Warning SOLO ante NULL: un merchant válido SIN flag autodeliver devuelve defaults en silencio
-- (estado normal, no es bug) -> no spamea. Mantiene el merge original (defaults || coalesce(cfg,'{}')).
--
-- STABLE se mantiene (RAISE WARNING no escribe en DB).
-- Verificado 2026-06-24: merchant válido -> enabled:true/dwell:45; NULL -> enabled:false + WARNING
-- capturado literal en pg logs (log_min_messages=warning); sweep cada 2min sin warnings = dormido.
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.fn_autodeliver_config(p_business uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  v_defaults jsonb := '{"enabled":false,"notify_only":true,"enter_m":50,"exit_m":150,"dwell_s":60,"acc_max_m":100,"min_pts":3,"max_gap_s":180,"undo_window_s":300}'::jsonb;
  v_cfg jsonb;
BEGIN
  IF p_business IS NULL THEN
    RAISE WARNING 'fn_autodeliver_config: business_id NULL -> defaults (enabled:false). El pedido no tiene merchant (revisar backfill/trigger de business_id). NO se auto-cura al singleton.';
    RETURN v_defaults;
  END IF;

  SELECT autodeliver INTO v_cfg FROM business_config WHERE id = p_business;
  RETURN v_defaults || coalesce(v_cfg, '{}'::jsonb);
END;
$function$;
