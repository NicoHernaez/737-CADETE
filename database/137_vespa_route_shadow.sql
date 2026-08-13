-- ============================================================
-- Migration 137 — Vespa RUTAS MODO SOMBRA (pieza 3)
-- 13-ago-2026
-- ============================================================
--
-- Tabla `vespa_route_shadow`: por cada TANDA de entregas ya cerrada
-- (mismo cadete, ventanas delivering_at→delivered_at solapadas), el edge
-- `vespa-route-shadow` computa a posteriori:
--   · suggested_order — el orden que Vespa hubiera sugerido (TSP routes-eta
--     por distancia + ajuste por hora pactada scheduled_for + edad created_at;
--     "tipo de carga" NO está estructurado en orders → carga: null en v1)
--   · actual_order    — el orden real (delivered_at ASC dentro de la tanda)
--   · plan_order      — el TSP de despacho (orders.delivery_order) cuando existe
--   · verdict         — {ganador, m1_total_est_s, m2_espera_ultimo_min,
--                        m3_violaciones_pactada, real_total_s} — ganador
--                        lexicográfico m3→m2→m1
--   · match_pct / divergences — comparación posicional sugerido vs real
--
-- CERO UI. Modo sombra puro: nada visible, solo acumula evidencia para
-- decidir si el orden sugerido le gana al real antes de construir la
-- sugerencia en vivo.
--
-- FALLA RUIDOSA: una tanda incomputable TAMBIÉN inserta fila, con `error`
-- poblado (nunca se traga en silencio). Soft-delete vía deleted_at
-- (sin policy DELETE). Multi-tenant por diseño: config por tenant en
-- business_config.route_shadow (default off = columna NULL).
-- ============================================================

CREATE TABLE IF NOT EXISTS vespa_route_shadow (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES business_config(id),
  shift_date      date,
  shift           text,               -- 'mediodia' / 'noche' (espejo _currentShift: 10-16 ART = mediodia)
  driver_id       uuid,               -- FK lógica a staff.id (sin FK dura: staff puede depurarse)
  batch_key       text,               -- clave estable de la tanda (epoch s del delivering_at más temprano)
  suggested_order jsonb,              -- [{order_id, pos, factores:{dist_m, edad_min, pactada, carga}}]
  actual_order    jsonb,              -- [{order_id, pos}] por delivered_at ASC
  plan_order      jsonb,              -- [{order_id, pos}] por orders.delivery_order cuando la tanda vino de despacho batch TSP; null si no
  match_pct       numeric,            -- % de posiciones iguales sugerido vs real
  divergences     jsonb,              -- [{pos, sugerido, real}] donde difieren
  verdict         jsonb,              -- {ganador, m1_total_est_s, m2_espera_ultimo_min, m3_violaciones_pactada, real_total_s, ...}
  computed_at     timestamptz DEFAULT now(),
  deleted_at      timestamptz,        -- soft-delete (regla robusto-no-parche)
  error           text,               -- tanda incomputable → fila IGUAL, con el motivo acá (falla ruidosa)
  UNIQUE (business_id, shift_date, shift, driver_id, batch_key)
);

CREATE INDEX IF NOT EXISTS idx_vespa_route_shadow_biz_date
  ON vespa_route_shadow (business_id, shift_date DESC);

-- ── RLS: patrón claimless→tenant default (copiado EXACTO de mig 132 daily_roster).
-- Cliente sin claim x-business-id cae al tenant default 7Tres7; cualquier otro
-- tenant solo ve/escribe SUS filas con SU claim. Sin policy DELETE (soft-delete).
-- ⚠️ Igual que mig 132: cuando llegue la etapa custom claims en JWT, revisar.
ALTER TABLE vespa_route_shadow ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS vespa_route_shadow_tenant_select ON vespa_route_shadow;
CREATE POLICY vespa_route_shadow_tenant_select ON vespa_route_shadow
  FOR SELECT TO anon, authenticated
  USING (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

DROP POLICY IF EXISTS vespa_route_shadow_tenant_insert ON vespa_route_shadow;
CREATE POLICY vespa_route_shadow_tenant_insert ON vespa_route_shadow
  FOR INSERT TO anon, authenticated
  WITH CHECK (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

DROP POLICY IF EXISTS vespa_route_shadow_tenant_update ON vespa_route_shadow;
CREATE POLICY vespa_route_shadow_tenant_update ON vespa_route_shadow
  FOR UPDATE TO anon, authenticated
  USING (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid))
  WITH CHECK (business_id = COALESCE(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

-- (El edge escribe con service role → bypassa RLS; las policies son para
--  lecturas futuras desde panel/Vespa con anon key.)

-- ── Config por tenant: business_config.route_shadow jsonb
-- Default off = columna NULL. 7Tres7 arranca prendido.
ALTER TABLE business_config ADD COLUMN IF NOT EXISTS route_shadow jsonb;

UPDATE business_config
   SET route_shadow = '{"enabled": true}'::jsonb
 WHERE id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'
   AND route_shadow IS NULL;

-- ============================================================
-- CRON (agendado por execute_sql aparte, versionado acá como comentario —
-- mismo patrón pg_net que vespa-pin-learn-daily; edge verify_jwt=false):
--
-- select cron.schedule(
--   'vespa-route-shadow-daily',
--   '25 9 * * *',   -- 09:25 UTC = 06:25 ART, ya cerrado el día operativo (6 AM)
--   $$
--     SELECT net.http_post(
--       url := 'https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/vespa-route-shadow',
--       headers := jsonb_build_object('Content-Type','application/json'),
--       body := '{}'::jsonb
--     );
--   $$
-- );
-- ============================================================
