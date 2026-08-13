-- ============================================================
-- Migration 135 — Vespa pieza 1: la regla pin-only EXISTE por fin
-- 13-ago-2026 · dale de Nico ("arranca", informe Vespa pieza 1)
-- ============================================================
-- Auditoría 13-ago: la regla "Vespa pregunta SOLO ante movimiento de pin"
-- nunca se aplicó — 15/17 preguntas de 28 días fueron skill `zones`, y 9 de
-- ellas ruido puro del regeocode (editar el TEXTO de la dirección nulea
-- coords+zona → corrección zones "todo null" → ask "borraste zona ¿confirmás?").
--
-- Dos gates NUEVOS en fn_vespa_ask_async (ANTES del pg_net → también ahorra API):
--   GATE B (config): `business_config.vespa_ask_skills` jsonb array — solo las
--     skills listadas pueden preguntar. 7Tres7 = ["geocode","pin_learn"] (lo que
--     Nico pidió). Config NULL → WARNING ruidoso + comportamiento legacy (todas
--     preguntan) — nunca un skip silencioso por config ausente.
--   GATE A (colateral regeocode): corrección zones con new_value TODO null
--     (coords y zona borradas) = estado en tránsito (el async va a recalcular),
--     no una decisión → jamás es pregunta. Protege también a tenants sin config.
--
-- El resto de la función es byte-idéntico a la versión anterior (mig 59).

alter table business_config add column if not exists vespa_ask_skills jsonb;
comment on column business_config.vespa_ask_skills is
  'Array jsonb de skills de Vespa autorizadas a PREGUNTAR (ej ["geocode","pin_learn"]). NULL = legacy: todas preguntan, con WARNING en cada evaluación.';

update business_config
   set vespa_ask_skills = '["geocode","pin_learn"]'::jsonb
 where id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';  -- 7Tres7: pin-only (dale Nico)

CREATE OR REPLACE FUNCTION public.fn_vespa_ask_async()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'net'
AS $function$
DECLARE
  v_zone uuid;
  v_skills jsonb;
BEGIN
  IF NEW.processed = true THEN
    RETURN NEW;
  END IF;

  -- GATE B (mig 135): filtro de skills por tenant, ANTES de todo lo demás.
  SELECT vespa_ask_skills INTO v_skills
    FROM public.business_config
   WHERE id = COALESCE(NEW.merchant_id, 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid);
  IF v_skills IS NULL THEN
    RAISE WARNING 'vespa_ask_skills sin configurar para tenant % (corrección %) — legacy: todas las skills preguntan',
      COALESCE(NEW.merchant_id, 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid), NEW.id;
  ELSIF NOT (v_skills ? NEW.skill_type) THEN
    RETURN NEW;  -- skill no autorizada a preguntar en este tenant
  END IF;

  -- GATE A (mig 135): colateral del regeocode — zones con todo nuleado no es
  -- una decisión, es estado en tránsito. Jamás pregunta.
  IF NEW.skill_type = 'zones'
     AND NEW.new_value ->> 'delivery_zone_id' IS NULL
     AND NEW.new_value ->> 'delivery_lat' IS NULL
     AND NEW.new_value ->> 'delivery_lng' IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.skill_type = 'zones' AND NEW.corrected_by IS NULL THEN
    SELECT delivery_zone_id INTO v_zone FROM public.orders WHERE id = NEW.entity_id;
    IF v_zone IS NOT NULL THEN
      RETURN NEW;  -- automático con zona OK → ni gastar API
    END IF;
  END IF;

  -- dedupe por pedido: ajustes en ráfaga sobre el mismo pedido no re-triagean
  IF EXISTS (
    SELECT 1 FROM public.vespa_corrections
    WHERE entity_id = NEW.entity_id
      AND skill_type = NEW.skill_type
      AND id <> NEW.id
      AND corrected_at > now() - interval '15 minutes'
  ) THEN
    RETURN NEW;
  END IF;

  IF NEW.skill_type = 'routes' THEN
    -- dedupe global routes: un swap genera 2 updates (el movido + el desplazado)
    IF EXISTS (
      SELECT 1 FROM public.vespa_corrections
      WHERE skill_type = 'routes'
        AND id <> NEW.id
        AND corrected_at > now() - interval '2 minutes'
    ) THEN
      RETURN NEW;
    END IF;
  END IF;

  PERFORM net.http_post(
    url := 'https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/vespa-ask',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('correction_id', NEW.id),
    timeout_milliseconds := 5000
  );

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'vespa-ask async call failed for correction %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$function$;

-- Verificación (ejecutada en sesión 13-ago):
-- 1) Config 7Tres7 = ["geocode","pin_learn"].
-- 2) Retro-simulación 28d: con estos gates, 16/16 asks de zones+routes quedaban gateadas
--    (15 por GATE B; las 9 colaterales también caían por GATE A); geocode/pin_learn intactas.
-- 3) Fixture: INSERT de corrección zones 7Tres7 (entity sintética) → ninguna pregunta
--    nueva ni llamada al edge en 30s → fila fixture borrada (residuo cero).
