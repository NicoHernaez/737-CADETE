-- ============================================================================
-- Migration 38 - vespa_commandments
-- Sprint 4 Vespa MVP, tabla 1/4.
-- ============================================================================
-- Tabla unificada de "knowledge written by Nico": commandments (reglas duras),
-- tips (orientaciones), notes (contexto libre). Se diferencian por
-- `directive_type` y por `priority`.
--
-- Convencion de prioridad por tipo:
--   commandment -> 70-100 (regla dura, Vespa nunca rompe)
--   tip         -> 30-69  (orientacion, Vespa la pondera)
--   note        -> 1-29   (contexto, no afecta decision)
--
-- Soft-delete via is_active=false. Auditoria historica preservada.
-- merchant_id NULL=7tres7 piloto. V2 multi-tenant escribira UUIDs reales.

CREATE TABLE public.vespa_commandments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id     uuid,
  directive_type  text NOT NULL CHECK (directive_type IN ('commandment', 'tip', 'note')),
  statement       text NOT NULL CHECK (length(statement) > 0),
  priority        int  NOT NULL CHECK (priority BETWEEN 1 AND 100),
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid REFERENCES public.staff(id) ON DELETE SET NULL
);

CREATE INDEX idx_vespa_commandments_active
  ON public.vespa_commandments (merchant_id, is_active, priority DESC)
  WHERE is_active = true;

CREATE INDEX idx_vespa_commandments_type
  ON public.vespa_commandments (directive_type, is_active);

CREATE TRIGGER trg_vespa_commandments_updated_at
BEFORE UPDATE ON public.vespa_commandments
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
