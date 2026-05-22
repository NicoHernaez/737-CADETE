-- ============================================================================
-- Migration 41 - vespa_questions
-- Sprint 4 Vespa MVP, tabla 4/4.
-- ============================================================================
-- Preguntas de Vespa al encargado cuando una correccion no encaja con
-- lecciones existentes. Visible en la "campanita" del tab Vespa.
--
-- status: pending -> answered (consumida por vespa-learn) o pending ->
--   dismissed (Nico descarta).
--
-- ON DELETE CASCADE en related_correction_id: si se borra la correccion,
-- la pregunta queda huerfana, mejor borrarla.
--
-- CHECK vespa_questions_answered_fields: si status='answered', exige
-- answered_at + answer_text. answered_by puede ser NULL (no exigimos GUC
-- siempre).

CREATE TABLE public.vespa_questions (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id            uuid,
  skill_type             text NOT NULL CHECK (skill_type IN ('zones')),
  related_correction_id  uuid NOT NULL REFERENCES public.vespa_corrections(id) ON DELETE CASCADE,
  question_text          text NOT NULL CHECK (length(question_text) > 0),
  answer_text            text,
  status                 text NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending', 'answered', 'dismissed')),
  created_at             timestamptz NOT NULL DEFAULT now(),
  answered_at            timestamptz,
  answered_by            uuid REFERENCES public.staff(id) ON DELETE SET NULL,
  CONSTRAINT vespa_questions_answered_fields CHECK (
    status <> 'answered' OR (answered_at IS NOT NULL AND answer_text IS NOT NULL)
  )
);

CREATE INDEX idx_vespa_questions_pending
  ON public.vespa_questions (merchant_id, skill_type, created_at)
  WHERE status = 'pending';

CREATE INDEX idx_vespa_questions_correction
  ON public.vespa_questions (related_correction_id);
