-- ============================================================================
-- Migration 39 - vespa_corrections
-- Sprint 4 Vespa MVP, tabla 2/4.
-- ============================================================================
-- Audit de correcciones manuales del encargado. Training data de Vespa.
--
-- skill_type: solo 'zones' en MVP. V2 extiende el CHECK.
-- entity_id polimorfico sin FK constraint (puede apuntar a orders, addresses,
--   customers, delivery_zones, etc. — el entity_type documenta hacia que).
-- corrected_by NULL = cambio automatico. NOT NULL = encargado manual con
--   cadete.current_user_id seteado en GUC antes del UPDATE.
-- context jsonb enriquecido: order_number, customer_id, geocode_confidence,
--   total, delivery_address, delivery_lat/lng, hour, day_of_week, neighborhood.
--   Lo consume vespa-learn para pattern matching.
--
-- Tabla append-only excepto toggle processed=true. Sin trigger updated_at.

CREATE TABLE public.vespa_corrections (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid,
  skill_type    text NOT NULL CHECK (skill_type IN ('zones')),
  entity_type   text NOT NULL CHECK (entity_type IN ('order', 'address', 'zone', 'customer')),
  entity_id     uuid NOT NULL,
  field_name    text NOT NULL CHECK (length(field_name) > 0),
  old_value     jsonb,
  new_value     jsonb,
  corrected_by  uuid REFERENCES public.staff(id) ON DELETE SET NULL,
  corrected_at  timestamptz NOT NULL DEFAULT now(),
  context       jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed     boolean NOT NULL DEFAULT false
);

CREATE INDEX idx_vespa_corrections_pending
  ON public.vespa_corrections (merchant_id, skill_type, corrected_at DESC)
  WHERE processed = false;

CREATE INDEX idx_vespa_corrections_recent
  ON public.vespa_corrections (corrected_at DESC);

CREATE INDEX idx_vespa_corrections_entity
  ON public.vespa_corrections (entity_type, entity_id);
