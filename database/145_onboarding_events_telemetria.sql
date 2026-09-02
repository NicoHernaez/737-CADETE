-- =============================================================================
-- Migración 145 — onboarding_events: telemetría de abandono POR PASO del onboarding del cadete
--
-- *** APLICADA 2-sep-2026 (obra onboarding v24; spec §3 "medición: dónde se caen, para iterar el copy"). ***
--
-- POR QUÉ EXISTE
--   El onboarding nuevo (arranque + permisos + GPS) solo guardaba progreso en localStorage del
--   teléfono: nadie podía ver en qué paso abandona un cadete. `device_checks` es UNA fila al final
--   (prueba de GPS) y no sirve para el embudo.
--
-- DISEÑO
--   Una fila por evento, fire-and-forget desde onboard.html con la anon key (INSERT sin SELECT,
--   mismo posture que device_checks). `session_id` agrupa una carga de la página; `staff_id` puede
--   ser NULL hasta que el cadete elige su nombre. `is_test=true` = navegador automatizado
--   (Playwright/E2E): SIEMPRE filtrar en las lecturas. Lectura solo para authenticated (panel/despacho).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.onboarding_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  session_id   text NOT NULL,
  staff_id     uuid NULL REFERENCES public.staff(id) ON DELETE SET NULL,
  business_id  uuid NULL,
  paso         text NOT NULL,          -- 'wizard' | 'arranque' | 'permisos' | 'gps'
  evento       text NOT NULL,          -- 'paso' | 'ver' | 'pedido_guardado' | 'ruta_reordenada' | 'skip' | 'abrir' | 'loc_verificado' | 'confirmado' | 'done' | 'resultado' …
  data         jsonb NOT NULL DEFAULT '{}'::jsonb,
  platform     text NULL,
  is_native    boolean NOT NULL DEFAULT false,
  model        text NULL,
  brand        text NULL,
  build        text NULL,
  is_test      boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_onboarding_events_session ON public.onboarding_events (session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_onboarding_events_biz_created ON public.onboarding_events (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_events_staff ON public.onboarding_events (staff_id, created_at DESC);

ALTER TABLE public.onboarding_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS onboarding_events_insert_anon ON public.onboarding_events;
CREATE POLICY onboarding_events_insert_anon ON public.onboarding_events
  FOR INSERT TO anon, authenticated
  WITH CHECK (char_length(session_id) BETWEEN 6 AND 64 AND char_length(paso) <= 32 AND char_length(evento) <= 48);

DROP POLICY IF EXISTS onboarding_events_select_auth ON public.onboarding_events;
CREATE POLICY onboarding_events_select_auth ON public.onboarding_events
  FOR SELECT TO authenticated USING (true);

GRANT INSERT ON public.onboarding_events TO anon, authenticated;
GRANT SELECT ON public.onboarding_events TO authenticated;

COMMENT ON TABLE public.onboarding_events IS
  'Telemetría por paso del onboarding del cadete (onboard.html): una fila por evento; session_id agrupa una carga; is_test=true = navegador automatizado (filtrar).';

-- =============================================================================
-- LECTURA TÍPICA (embudo por sesión, últimos 7 días, sin tests)
-- =============================================================================
-- SELECT session_id, min(created_at) AS inicio, max(created_at) AS fin,
--        bool_or(paso='arranque' AND evento='done')  AS arranque_ok,
--        bool_or(paso='permisos' AND evento='loc_verificado') AS ubicacion_ok,
--        bool_or(paso='permisos' AND evento='done')  AS permisos_ok,
--        max(CASE WHEN paso='gps' THEN data->>'result' END) AS gps,
--        max(staff_id::text) AS staff
-- FROM onboarding_events
-- WHERE created_at > now() - interval '7 days' AND NOT is_test
-- GROUP BY session_id ORDER BY inicio DESC;
--
-- ROLLBACK: DROP TABLE IF EXISTS public.onboarding_events;
