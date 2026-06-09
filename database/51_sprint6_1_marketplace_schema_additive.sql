-- ============================================================
-- Migration 51 — Sprint 6.1: schema marketplace (ADITIVO, sin breakage)
-- ============================================================
-- Decisión arquitectónica: NO se crea tabla `merchants`. Se reusa la tabla
-- existente `business_config` (ya usada por Online/Caja/Brigada AI) como tabla
-- de merchants/tenants. Clave canónica = `business_id` (NO `merchant_id`).
-- Aplicado vía MCP el 2026-06-09. Todo aditivo: columnas nullable / con default,
-- backfill solo de tablas chicas. NO se tocó NOT NULL ni RLS (ver Sprint 6 fase 2).
-- 7Tres7 business_id = d162fbc2-7dfc-4afb-88d0-75c491876ca5
-- ============================================================

-- ── business_config como tabla de merchants ──
DO $$ BEGIN
  CREATE TYPE operator_type AS ENUM ('restaurant_with_fleet','independent_courier');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE business_config
  ADD COLUMN IF NOT EXISTS operator_type operator_type NOT NULL DEFAULT 'restaurant_with_fleet',
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'es-AR',
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  ADD COLUMN IF NOT EXISTS region text NOT NULL DEFAULT 'AR-LP',
  ADD COLUMN IF NOT EXISTS plan text DEFAULT 'trial',
  ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS monthly_fee_ars integer,
  ADD COLUMN IF NOT EXISTS commission_pct_per_order numeric(5,2),
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  -- Quién paga el recargo de zona. Default 'customer' (más rentable para merchants nuevos).
  -- 7Tres7 = 'business' (modelo actual: el local absorbe, el cadete cobra bonus interno).
  -- El impacto en Caja/Online/Print queda para Sprint 6.7.
  ADD COLUMN IF NOT EXISTS zone_surcharge_paid_by text NOT NULL DEFAULT 'customer'
    CHECK (zone_surcharge_paid_by IN ('customer','business'));

-- 7Tres7 = founder/enterprise, $0, absorbe recargo, email = cuenta de Nico
UPDATE business_config
SET plan = 'enterprise', monthly_fee_ars = 0, commission_pct_per_order = 0,
    zone_surcharge_paid_by = 'business',
    email = COALESCE(email, 'nicohernaez22@gmail.com')
WHERE id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';

ALTER TABLE business_config ALTER COLUMN email SET NOT NULL;  -- 1 fila, ya con email
CREATE UNIQUE INDEX IF NOT EXISTS idx_business_config_email
  ON business_config (LOWER(email)) WHERE is_active = true;

-- ── business_id en tablas operativas (NULLABLE, FK). Backfill SOLO chicas ──
-- orders/customers quedan NULL a propósito: un UPDATE masivo dispararía
-- trigger_create_print_jobs + update_customer_stats + trg_order_events (AFTER
-- INSERT OR UPDATE sin guarda) = tormenta de tickets. Backfill → Sprint 6 fase 2.
ALTER TABLE orders         ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES business_config(id);
ALTER TABLE customers      ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES business_config(id);
ALTER TABLE staff          ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES business_config(id);
ALTER TABLE delivery_zones ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES business_config(id);

UPDATE staff          SET business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5' WHERE business_id IS NULL;
UPDATE delivery_zones SET business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5' WHERE business_id IS NULL;
-- Alinear el merchant_id muerto (NULL) de vespa_* a business_id de 7Tres7
UPDATE vespa_commandments SET merchant_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5' WHERE merchant_id IS NULL;
UPDATE vespa_lessons      SET merchant_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5' WHERE merchant_id IS NULL;
UPDATE vespa_corrections  SET merchant_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5' WHERE merchant_id IS NULL;
UPDATE vespa_questions    SET merchant_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5' WHERE merchant_id IS NULL;

-- ── interested_couriers (lead capture del path "cadete independiente", postergado) ──
CREATE TABLE IF NOT EXISTS interested_couriers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  phone text,
  city text,
  source text DEFAULT 'onboarding_card',
  notified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_interested_couriers_pending ON interested_couriers(notified) WHERE notified = false;
ALTER TABLE interested_couriers ENABLE ROW LEVEL SECURITY;  -- service_role only (insert vía edge function)

-- ── pin_recovery_tokens (recovery de PIN para encargados con cuenta) + staff.email ──
ALTER TABLE staff ADD COLUMN IF NOT EXISTS email text;  -- CHECK encargado=>email diferido (post captura)
CREATE TABLE IF NOT EXISTS pin_recovery_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES staff(id),
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pin_recovery_tokens_lookup ON pin_recovery_tokens(token_hash) WHERE used_at IS NULL;
ALTER TABLE pin_recovery_tokens ENABLE ROW LEVEL SECURITY;  -- service_role only (edge functions)
