-- ============================================================
-- Sprint 1.1 — Vespa · Tabla geocode_queue
-- ============================================================
-- Cola asincrónica de pedidos pendientes de geocodificar + asignar
-- zona. Llenada por el trigger assign_zone_on_insert (1.3),
-- drenada por la edge function process-geocode-queue (1.4) que
-- corre vía pg_cron cada 30s (1.5).
--
-- Decisiones de diseño:
-- - status='processing' permite lock para que dos ciclos del cron
--   no levanten el mismo item (la edge marca processing antes de
--   pegarle a Google).
-- - UNIQUE parcial sobre order_id WHERE status IN ('pending',
--   'processing') previene duplicados en cola activa, pero permite
--   reencolar si el pedido cambia de direccion (status anterior
--   queda como 'done' o 'needs_review').
-- - RLS habilitada sin policies → solo service_role accede.
--   Frontend nunca toca esta tabla directamente.
-- - ON DELETE CASCADE: si se borra el pedido, se borra su entry.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.geocode_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  address text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  last_error text,
  -- Resultado guardado para auditoria sin necesidad de joinear
  result_lat double precision,
  result_lng double precision,
  result_zone_id uuid REFERENCES public.delivery_zones(id),
  result_source text,         -- 'cache' | 'google' | 'nominatim' | NULL
  result_confidence float,    -- placeholder para Sprint 4 (Vespa puede llenarlo)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Seteada por la edge 1.4 cuando pasa la fila a 'processing'. Permite
  -- medir latencia real (started_processing_at - created_at) sin que los
  -- reintentos ensucien el KPI: updated_at se pisa en cada cambio, esta no.
  started_processing_at timestamptz,
  processed_at timestamptz,
  CONSTRAINT geocode_queue_status_check
    CHECK (status IN ('pending', 'processing', 'done', 'failed', 'needs_review'))
);

-- Index para que el cron levante rapido los pendientes
CREATE INDEX IF NOT EXISTS idx_geocode_queue_pending_created
  ON public.geocode_queue (created_at)
  WHERE status = 'pending';

-- Lookup por order_id (joins, debug)
CREATE INDEX IF NOT EXISTS idx_geocode_queue_order_id
  ON public.geocode_queue (order_id);

-- Solo UNA entrada activa por pedido (pending/processing). Permite
-- reencolar si la dir cambia: la vieja queda como done/failed/review.
CREATE UNIQUE INDEX IF NOT EXISTS idx_geocode_queue_one_active_per_order
  ON public.geocode_queue (order_id)
  WHERE status IN ('pending', 'processing');

-- Auto-bump de updated_at
CREATE OR REPLACE FUNCTION public.geocode_queue_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_geocode_queue_updated_at ON public.geocode_queue;
CREATE TRIGGER trg_geocode_queue_updated_at
  BEFORE UPDATE ON public.geocode_queue
  FOR EACH ROW EXECUTE FUNCTION public.geocode_queue_set_updated_at();

-- Seguridad: backend-only via service_role
ALTER TABLE public.geocode_queue ENABLE ROW LEVEL SECURITY;

-- Documentacion inline
COMMENT ON TABLE public.geocode_queue IS
  'Cola async para asignar lat/lng/zone_id a pedidos delivery. Trigger 1.3 encola, edge 1.4 drena.';
COMMENT ON COLUMN public.geocode_queue.status IS
  'pending=por procesar | processing=lockeado por el cron | done=ok | failed=3 intentos fallidos | needs_review=dir rara para Vespa';
COMMENT ON COLUMN public.geocode_queue.result_confidence IS
  'Reservado para Sprint 4: Vespa lo llena cuando juzga la calidad del geocoding.';
COMMENT ON COLUMN public.geocode_queue.started_processing_at IS
  'Timestamp del primer paso a processing. NULL en pending. Usar para KPI tiempo en cola = started_processing_at - created_at, robusto ante reintentos.';
