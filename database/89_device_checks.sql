-- ═══════════════════════════════════════════════════════════════════════════
-- Migración 89 — device_checks: resultado del wizard "Alta de teléfono en 3 minutos"
-- (onboard.html?equipo=1). Guarda el chequeo self-service del equipo del cadete:
-- plataforma, Android/WebView, modelo, resultado de la prueba de GPS y 2-3 pings
-- de muestra. El panel encargado (tab Cadetes → card Dispositivos) lo lee display-only.
--
-- DECISIÓN: tabla NUEVA, NO se reusa delivery_locations — esa tabla tiene triggers
-- vivos (fn_sync_staff_last_location + trg_autodeliver_on_location): un ping de
-- prueba movería el marker en vivo del cadete y entraría al eval del auto-entregado.
-- Los pings de prueba viven acá, aislados, sin tocar nada operativo.
--
-- Aplicada vía MCP el 2026-07-04. Idempotente (IF NOT EXISTS en todo).
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS device_checks (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id       uuid REFERENCES staff(id) ON DELETE SET NULL,
  business_id    uuid REFERENCES business_config(id),
  platform       text,                    -- android | ios | desktop | otro
  os_version     text,                    -- "Android 12" / "iOS 17.4"
  webview_major  integer,                 -- major de Chrome/WebView (null en iOS)
  webview_old    boolean DEFAULT false,   -- true si webview_major < 90 (clase J7)
  is_native      boolean DEFAULT false,   -- corre dentro del APK Capacitor
  model          text,                    -- modelo best-effort del userAgent
  user_agent     text,
  build          text,                    -- build-id de la página del wizard
  gps_ok         boolean,                 -- null = no llegó a probar
  gps_accuracy_m numeric,                 -- mejor precisión observada (m)
  gps_fixes      integer,                 -- cantidad de fixes recibidos
  gps_error      text,                    -- denied | timeout | unavailable | ...
  pings          jsonb,                   -- 2-3 muestras [{lat,lng,acc,ts}]
  result         text,                    -- ok | aprox | fail | sin_gps
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_device_checks_staff_created
  ON device_checks (staff_id, created_at DESC);

ALTER TABLE device_checks ENABLE ROW LEVEL SECURITY;

-- El wizard corre SIN login (el cadete entra por QR/link con anon key) → INSERT anon.
-- El panel encargado lee con anon key (mismo patrón que gps_debug/delivery_locations).
-- Sin UPDATE/DELETE para anon: append-only desde el cliente.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'device_checks' AND policyname = 'device_checks_anon_insert') THEN
    CREATE POLICY device_checks_anon_insert ON device_checks FOR INSERT TO anon, authenticated WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'device_checks' AND policyname = 'device_checks_anon_select') THEN
    CREATE POLICY device_checks_anon_select ON device_checks FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;
