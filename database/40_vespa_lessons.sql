-- ============================================================================
-- Migration 40 - vespa_lessons
-- Sprint 4 Vespa MVP, tabla 3/4.
-- ============================================================================
-- Patrones aprendidos por vespa-learn tras procesar N correcciones similares.
--
-- Confidence: arranca en 0.50 (seed o consolidacion). +0.1 por confirm cap 0.95.
-- -0.2 por contradict floor 0.10. A 0.10 -> is_active=false.
--
-- source_correction_ids: array de vespa_corrections.id. Sin FK constraint en
-- arrays — vespa-learn valida en aplicacion.

CREATE TABLE public.vespa_lessons (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id            uuid,
  skill_type             text NOT NULL CHECK (skill_type IN ('zones')),
  summary                text NOT NULL CHECK (length(summary) > 0),
  confidence             numeric(3,2) NOT NULL DEFAULT 0.50
                                CHECK (confidence BETWEEN 0.00 AND 1.00),
  times_confirmed        int  NOT NULL DEFAULT 0 CHECK (times_confirmed >= 0),
  times_contradicted     int  NOT NULL DEFAULT 0 CHECK (times_contradicted >= 0),
  source_correction_ids  uuid[] NOT NULL DEFAULT '{}',
  is_active              boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_vespa_lessons_active
  ON public.vespa_lessons (merchant_id, skill_type, confidence DESC)
  WHERE is_active = true;

CREATE INDEX idx_vespa_lessons_sources
  ON public.vespa_lessons USING GIN (source_correction_ids);

CREATE TRIGGER trg_vespa_lessons_updated_at
BEFORE UPDATE ON public.vespa_lessons
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
