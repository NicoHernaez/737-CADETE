-- ============================================================================
-- Migration 47 - vespa_api_usage telemetria Claude API
-- Sprint 4.
-- ============================================================================
-- Cada llamada a vespa-ask / vespa-learn inserta una fila. Cap mensual se
-- evalua antes de cada call con:
--   SELECT SUM(cost_usd) FROM vespa_api_usage
--   WHERE date_trunc('month', called_at AT TIME ZONE 'UTC')
--       = date_trunc('month', now() AT TIME ZONE 'UTC');
-- Soft cap $8 USD -> responde 429 + log "monthly_cap_reached".

CREATE TABLE public.vespa_api_usage (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edge_function          text NOT NULL,
  model                  text NOT NULL,
  tokens_input           int  NOT NULL DEFAULT 0,
  tokens_output          int  NOT NULL DEFAULT 0,
  tokens_cache_creation  int  NOT NULL DEFAULT 0,
  tokens_cache_read      int  NOT NULL DEFAULT 0,
  cost_usd               numeric(10,6) NOT NULL DEFAULT 0,
  called_at              timestamptz NOT NULL DEFAULT now(),
  related_correction_id  uuid,
  related_question_id    uuid,
  error_message          text,
  error_details          jsonb           -- detalle estructurado de fallos JSON.parse / validation
);

CREATE INDEX idx_vespa_api_usage_month
  ON public.vespa_api_usage (date_trunc('month', called_at AT TIME ZONE 'UTC'), edge_function);

ALTER TABLE public.vespa_api_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow SELECT for all" ON public.vespa_api_usage FOR SELECT USING (true);
