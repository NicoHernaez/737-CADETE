-- =====================================================================================
-- 92_merchant_integrations_intake_canonico.sql
-- NÚCLEO de los PUENTES UNIVERSALES — intake canónico + webhook de vuelta.
-- Fuente de verdad: docs/PUENTES-UNIVERSALES.md (§Arquitectura) + docs/INTAKE-CANONICO.md.
-- Caso conejillo: el puente VERDE (Verdu-App/docs/PUENTE-CADETE-OK.md).
--
-- ⚠️  PENDIENTE APLICAR — GATED A ETAPA 2 MULTI-TENANT.
--     NO correr esta migración hasta que:
--       (a) la semana de contadores shadow de RLS por business_id cierre limpia
--           (gate del roadmap 06-jul, ~13-14 jul), y
--       (b) los triggers de `orders` estén scopeados por tenant. HOY, un INSERT ajeno
--           dispararía create_print_jobs_for_order (imprimiría en la cocina de 7Tres7) y
--           trigger_update_customer_stats. El primer pedido de un merchant externo NO puede
--           entrar antes de que esos triggers filtren por business_id. (Dependencia registrada
--           en docs/PUENTES-UNIVERSALES.md y docs/INTAKE-CANONICO.md — NO se resuelve acá.)
--
-- Todo es ADITIVO: tabla nueva + 2 columnas nullable en orders + 1 índice parcial + 1 trigger
-- AFTER UPDATE nuevo. No toca NOT NULL, ni RLS existente, ni datos de 7Tres7.
--
-- Verificación post-write (REGLA 5): sin mojibake, acentos UTF-8 intactos.
-- =====================================================================================

BEGIN;

-- pgcrypto: hmac() para firmar el webhook de vuelta. pg_net: net.http_post() para postearlo.
-- Ambas ya están instaladas en el proyecto (pg_net lo usan los crons; pgcrypto viene por default).
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- ── enum de orígenes ──────────────────────────────────────────────────────────────
-- Cubre el set del intake canónico (doc §El intake canónico) + los adaptadores del ranking.
-- 'verde' = primer merchant real (Verdu-App). 'form' = link/QR/WhatsApp sin sistema.
-- ALTER TYPE ... ADD VALUE es la vía aditiva para sumar orígenes nuevos sin romper (REGLA enum).
DO $$ BEGIN
  CREATE TYPE integration_source AS ENUM (
    'verde', 'tiendanube', 'woocommerce', 'shopify', 'form', 'mercadolibre', 'flex', 'otro'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── tabla merchant_integrations ─────────────────────────────────────────────────────
-- Una fila por (negocio, origen). Un negocio puede tener N integraciones
-- (la verdulería: 'verde' + 'form'; una tienda nube: 'tiendanube' + 'form').
--   · api_key_hash  = SHA-256 (hex) de la API key que presenta el adaptador en el intake.
--                     NUNCA se guarda la key en claro (solo el hash → lookup por igualdad).
--   · hmac_secret   = secreto INDEPENDIENTE con el que se firma el webhook de VUELTA (HMAC-SHA256).
--                     Es un secreto propio, NO la api_key: la api_key solo existe hasheada y no se
--                     puede recuperar server-side para firmar. (Reconciliación con el texto del task
--                     "HMAC del api_key": el diseño del doc — hmac_secret dedicado — gana porque la
--                     api_key es irrecuperable desde su hash.)
--   · external_config = jsonb del adaptador: { webhook_url, platform_access_token, store_id, ... }.
CREATE TABLE IF NOT EXISTS merchant_integrations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    uuid NOT NULL REFERENCES business_config(id),
  source         integration_source NOT NULL,
  external_config jsonb NOT NULL DEFAULT '{}'::jsonb,   -- webhook_url + credenciales/config del origen
  api_key_hash   text NOT NULL,                         -- SHA-256 hex de la api key del adaptador
  api_key_prefix text,                                  -- primeros chars (debug/rotación), opcional
  hmac_secret    text NOT NULL,                         -- firma del webhook de vuelta (HMAC-SHA256)
  activo         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- api_key_hash único global → el intake resuelve la integración por la key sola.
CREATE UNIQUE INDEX IF NOT EXISTS idx_merchant_integrations_api_key_hash
  ON merchant_integrations (api_key_hash);
-- una integración activa por (negocio, origen).
CREATE UNIQUE INDEX IF NOT EXISTS idx_merchant_integrations_business_source
  ON merchant_integrations (business_id, source) WHERE activo;

ALTER TABLE merchant_integrations ENABLE ROW LEVEL SECURITY;
-- service_role only: la edge merchant-intake y el trigger de vuelta usan service key.
-- (Sin policies para anon/authenticated → nadie más lee las keys/secretos.)

-- ── idempotencia en orders ──────────────────────────────────────────────────────────
-- external_order_id = id del pedido en el sistema origen. external_source = de qué origen vino.
-- Ambos NULL para los pedidos nativos de 7Tres7 (Caja/Online/Mozo) → el índice parcial los ignora.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS external_order_id text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS external_source   text;

-- UNIQUE (business_id, external_source, external_order_id): reintento del origen = mismo pedido,
-- nunca un duplicado (los webhooks de Tiendanube reintentan hasta 18 veces / 48 h).
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_external_idempotency
  ON orders (business_id, external_source, external_order_id)
  WHERE external_order_id IS NOT NULL;

-- ── webhook de VUELTA: notify_merchant_status ───────────────────────────────────────
-- AFTER UPDATE OF status en orders. Cuando el estado CANÓNICO cambia (no cada sub-estado),
-- y el pedido vino de un origen externo con integración activa + webhook_url, postea un
-- POST firmado (HMAC-SHA256 hex en header x-cadeteok-signature) al webhook del adaptador.
-- Mapa de estados (doc §El webhook de vuelta canónico):
--   confirmed/preparing/ready → 'confirmed'
--   delivering                → 'delivering'
--   delivered                 → 'delivered'
--   cancelled                 → 'cancelled'
--   ('failed' reservado para intento fallido futuro — hoy no existe en orders.status)
CREATE OR REPLACE FUNCTION fn_canonical_delivery_status(p_status text)
RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_status
    WHEN 'confirmed'  THEN 'confirmed'
    WHEN 'preparing'  THEN 'confirmed'
    WHEN 'ready'      THEN 'confirmed'
    WHEN 'delivering' THEN 'delivering'
    WHEN 'delivered'  THEN 'delivered'
    WHEN 'cancelled'  THEN 'cancelled'
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION notify_merchant_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_integration merchant_integrations%ROWTYPE;
  v_webhook_url text;
  v_canon_new   text;
  v_canon_old   text;
  v_payload     text;
  v_signature   text;
  v_body        jsonb;
BEGIN
  -- Solo pedidos de origen externo.
  IF NEW.external_source IS NULL OR NEW.external_order_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_canon_new := fn_canonical_delivery_status(NEW.status);
  v_canon_old := fn_canonical_delivery_status(OLD.status);
  -- Solo cuando el estado canónico realmente cambia (preparing→ready no dispara).
  IF v_canon_new IS NULL OR v_canon_new IS NOT DISTINCT FROM v_canon_old THEN
    RETURN NEW;
  END IF;

  -- Integración activa del (negocio, origen). El enum del origen matchea el text external_source.
  SELECT * INTO v_integration
  FROM merchant_integrations
  WHERE business_id = NEW.business_id
    AND source::text = NEW.external_source
    AND activo
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_webhook_url := v_integration.external_config->>'webhook_url';
  IF v_webhook_url IS NULL OR v_webhook_url = '' THEN
    RETURN NEW;  -- adaptador sin callback (ej. QR de intake puro) → no hay a quién avisar.
  END IF;

  v_body := jsonb_build_object(
    'event',       'order.status',
    'order_id',    NEW.id,
    'external_id', NEW.external_order_id,
    'source',      NEW.external_source,
    'status',      v_canon_new,
    'happened_at', to_char(now() AT TIME ZONE 'America/Argentina/Buenos_Aires',
                           'YYYY-MM-DD"T"HH24:MI:SSOF'),
    'proof', jsonb_build_object(
      'lat',  NEW.delivery_lat,
      'lng',  NEW.delivery_lng,
      'auto', (NEW.delivery_problem_type IS NULL)
    )
  );
  v_payload   := v_body::text;
  -- Firma HMAC-SHA256 (hex) del cuerpo con el hmac_secret de la integración.
  v_signature := encode(hmac(v_payload, v_integration.hmac_secret, 'sha256'), 'hex');

  -- POST asíncrono (pg_net no bloquea la transacción del UPDATE). Reintentos = a cargo del
  -- adaptador/receptor (política espejo Tiendanube: backoff + ventana 48 h) — v1 dispara una vez.
  PERFORM net.http_post(
    url     := v_webhook_url,
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-cadeteok-signature', v_signature,
                 'x-cadeteok-source', NEW.external_source
               ),
    body    := v_body
  );

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Fail-soft: un webhook de vuelta caído NO puede tumbar el UPDATE del pedido (la calle manda).
  RAISE WARNING 'notify_merchant_status falló para order % (%): %', NEW.id, NEW.external_source, SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_merchant_status ON orders;
CREATE TRIGGER trg_notify_merchant_status
  AFTER UPDATE OF status ON orders
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION notify_merchant_status();

COMMIT;

-- =====================================================================================
-- ROLLBACK (manual, si hiciera falta):
-- =====================================================================================
-- BEGIN;
-- DROP TRIGGER IF EXISTS trg_notify_merchant_status ON orders;
-- DROP FUNCTION IF EXISTS notify_merchant_status();
-- DROP FUNCTION IF EXISTS fn_canonical_delivery_status(text);
-- DROP INDEX IF EXISTS idx_orders_external_idempotency;
-- ALTER TABLE orders DROP COLUMN IF EXISTS external_order_id, DROP COLUMN IF EXISTS external_source;
-- DROP TABLE IF EXISTS merchant_integrations;
-- DROP TYPE IF EXISTS integration_source;
-- COMMIT;
