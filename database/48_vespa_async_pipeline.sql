-- ============================================================================
-- Migration 48 - Pipeline async vespa-ask + vespa-learn via pg_net
-- Sprint 4 cierre.
-- ============================================================================
-- 3 cambios atomicos:
-- (a) Column learn_processed_at en vespa_questions (audit + idempotency contra
--     re-fire del trigger learn).
-- (b) Trigger AFTER INSERT ON vespa_corrections -> llama vespa-ask async via
--     pg_net.http_post (fire-and-forget).
-- (c) Trigger AFTER UPDATE OF status ON vespa_questions (status transicion a
--     'answered') -> llama vespa-learn async.
--
-- Diseño fire-and-forget. Si pg_net call falla, el INSERT/UPDATE original NO
-- se revierte. La fila queda sin pregunta / sin leccion y puede reintentarse
-- manualmente. UI de reintento queda como deuda Sprint futuro.
--
-- SECURITY DEFINER + search_path lockeado en ambos trigger functions.

-- ─── (a) Column ─────────────────────────────────────────────────────────────
ALTER TABLE public.vespa_questions
  ADD COLUMN learn_processed_at timestamptz;

-- ─── (b) Trigger vespa-ask al INSERT en vespa_corrections ──────────────────
CREATE OR REPLACE FUNCTION public.fn_vespa_ask_async()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, net
AS $$
BEGIN
  -- Defensa: si por alguna razon la correction ya fue marcada processed, skip.
  IF NEW.processed = true THEN
    RETURN NEW;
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
$$;

CREATE TRIGGER trg_vespa_ask_on_correction_insert
AFTER INSERT ON public.vespa_corrections
FOR EACH ROW
EXECUTE FUNCTION public.fn_vespa_ask_async();

-- ─── (c) Trigger vespa-learn al UPDATE de status='answered' ────────────────
CREATE OR REPLACE FUNCTION public.fn_vespa_learn_async()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, net
AS $$
BEGIN
  IF NEW.status <> 'answered' THEN RETURN NEW; END IF;
  IF OLD.status = 'answered' THEN RETURN NEW; END IF;
  IF NEW.learn_processed_at IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.answer_text IS NULL OR length(trim(NEW.answer_text)) = 0 THEN
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := 'https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/vespa-learn',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('question_id', NEW.id),
    timeout_milliseconds := 5000
  );

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'vespa-learn async call failed for question %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_vespa_learn_on_question_answered
AFTER UPDATE OF status ON public.vespa_questions
FOR EACH ROW
EXECUTE FUNCTION public.fn_vespa_learn_async();
