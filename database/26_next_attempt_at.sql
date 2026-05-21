-- ============================================================
-- Sprint 1.4 (prep) — Columna next_attempt_at en geocode_queue
-- ============================================================
-- Marca el momento mas temprano en que una fila puede volver a
-- procesarse. Default now() = elegible inmediato (sin diferir).
--
-- Cuando la edge function 1.4 falla en geocodear y decide
-- reintentar (attempts < 3 + not_found), seteamos
-- next_attempt_at = now() + interval '2 minutes' (o 30s para
-- errores de infra). El cron filtra WHERE next_attempt_at <= now()
-- y respeta el backoff.
--
-- Por que columna nueva y no pisar created_at:
-- - created_at debe ser inmutable como audit trail. Pisarlo
--   corrompe el KPI tiempo-en-cola (started_processing_at -
--   created_at) en cualquier fila que haya tenido reintento.
-- - Vespa va a aprender sobre la edad real de cada item. Si
--   created_at se mueve, los patrones temporales se distorsionan.
-- - Visibilidad operativa: "100 pending pero 20 con
--   next_attempt_at en el futuro" es info accionable. "100 pending
--   con created_at avanzado por reintentos" no.
--
-- IMPORTANTE: el trigger de INSERT (migration 24) NO toca esta
-- columna. La fila queda con DEFAULT now() = procesable inmediato.
-- Solo la edge function 1.4 la actualiza en reintentos.
-- ============================================================

ALTER TABLE public.geocode_queue
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();

-- Indice parcial: solo importa para filas pending. Las done/failed/
-- processing/needs_review nunca se consultan por next_attempt_at.
CREATE INDEX IF NOT EXISTS idx_geocode_queue_next_attempt_pending
  ON public.geocode_queue (next_attempt_at)
  WHERE status = 'pending';

COMMENT ON COLUMN public.geocode_queue.next_attempt_at IS
  'Momento mas temprano en que la fila puede ser procesada. Independiente de created_at. El trigger de INSERT no la toca (queda en DEFAULT now() = elegible inmediato). La edge function 1.4 la mueve al futuro para reintentos: +2min en not_found, +30s en error de infra. El cron filtra WHERE next_attempt_at <= now().';
