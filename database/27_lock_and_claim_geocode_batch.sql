-- ============================================================
-- Sprint 1.4 (prep) — RPC lock_and_claim_geocode_batch
-- ============================================================
-- Encapsula el patron "SELECT FOR UPDATE SKIP LOCKED + UPDATE a
-- processing" en una sola funcion atomica server-side. supabase-js
-- no expone lock clauses ni SET LOCAL desde el cliente, asi que la
-- edge function 1.4 invoca esta RPC.
--
-- Garantias:
-- - Lock timeout 5s: si otro ciclo del cron esta pisando la cola,
--   fallamos rapido en vez de colgar 30s y bloquear el proximo
--   ciclo. La edge maneja el error y la queue se sirve la
--   proxima vuelta.
-- - SKIP LOCKED: si dos ciclos se solapan (cron c/30s con un
--   ciclo de 40s), cada uno levanta filas distintas. Cero
--   duplicacion.
-- - started_processing_at se setea SOLO la primera vez (COALESCE).
--   Reintentos no lo pisan -> KPI tiempo-en-cola intacto.
-- - attempts se incrementa atomico junto con el cambio a
--   'processing'. Si la edge despues detecta error de infra,
--   revierte con attempts - 1.
--
-- SECURITY DEFINER: necesario para que la funcion bypassee RLS de
-- geocode_queue cuando es invocada desde un contexto sin
-- service_role explicito (ej: pg_cron). search_path locked.
-- ============================================================

CREATE OR REPLACE FUNCTION public.lock_and_claim_geocode_batch(
  p_limit int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  order_id uuid,
  address text,
  attempts int
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  -- Si la cola esta lockeada por otro ciclo, fallamos rapido
  SET LOCAL lock_timeout = '5s';

  RETURN QUERY
  WITH locked AS (
    SELECT q.id
    FROM public.geocode_queue q
    WHERE q.status = 'pending'
      AND q.attempts < 3
      AND q.next_attempt_at <= now()
    ORDER BY q.next_attempt_at ASC, q.created_at ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.geocode_queue q
    SET
      status = 'processing',
      started_processing_at = COALESCE(q.started_processing_at, now()),
      attempts = q.attempts + 1
    FROM locked l
    WHERE q.id = l.id
    RETURNING q.id, q.order_id, q.address, q.attempts
  )
  SELECT c.id, c.order_id, c.address, c.attempts FROM claimed c;
END;
$$;

COMMENT ON FUNCTION public.lock_and_claim_geocode_batch IS
  'Encapsula SELECT FOR UPDATE SKIP LOCKED + UPDATE a processing en una transaccion atomica con lock_timeout 5s. La edge function process-geocode-queue la invoca por RPC. started_processing_at usa COALESCE para preservar valor original en reintentos. attempts se incrementa aqui.';
