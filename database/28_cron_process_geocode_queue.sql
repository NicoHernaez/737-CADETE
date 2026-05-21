-- ============================================================
-- Sprint 1.5 — Cron job para drenar geocode_queue
-- ============================================================
--
-- Programa un pg_cron job que cada minuto invoca la edge function
-- process-geocode-queue. La edge levanta hasta 10 filas pending,
-- las geocodea, escribe orders.delivery_lat/lng/zone_id, marca la
-- cola como done/needs_review/failed.
--
-- ESTADO INICIAL: PAUSADO (active=false).
-- ----------------------------------------------------------------
-- Por que arranca pausado:
-- - Quiero observar 2-3 horas de trafico real en Sprint 1.7 antes
--   de soltarlo. Hay una ventana de carrera conocida con
--   _ensureZoneForDelivery de Caja (cliente browser geocodea
--   ~13s post-INSERT) que es benigna pero hay que verla pasar.
-- - El gating del trigger 24 respeta delivery_zone_id manual,
--   pero quiero confirmarlo con tráfico vivo.
--
-- IMPORTANTE: el rol postgres del proyecto NO tiene permisos directos
-- de UPDATE en cron.job (RLS implicito). Para modificar el job hay
-- que usar la funcion publica cron.alter_job, que pg_cron 1.6 expone
-- con SECURITY DEFINER. Mismo principio aplica a active, schedule
-- o command.
--
-- COMO ACTIVAR (cuando estemos listos en Sprint 1.7):
--   SELECT cron.alter_job(
--     job_id := (SELECT jobid FROM cron.job WHERE jobname = 'process-geocode-queue'),
--     active := true
--   );
--
-- COMO BAJAR A 30s (si la cola se acumula post-activacion):
--   SELECT cron.alter_job(
--     job_id := (SELECT jobid FROM cron.job WHERE jobname = 'process-geocode-queue'),
--     schedule := '30 seconds'
--   );
--   (pg_cron 1.6.4 soporta '30 seconds' nativo, sin workaround)
--
-- COMO PAUSAR EN EMERGENCIA:
--   SELECT cron.alter_job(
--     job_id := (SELECT jobid FROM cron.job WHERE jobname = 'process-geocode-queue'),
--     active := false
--   );
--
-- ----------------------------------------------------------------
-- Patron de invocacion HTTP:
--
-- - URL canonica de Supabase: .supabase.co/functions/v1/<name>
--   (no la alternativa .functions.supabase.co/<name>)
-- - Sin Authorization ni apikey. La edge function tiene
--   verify_jwt=false y el gateway acepta requests sin token. Mismo
--   patron exacto que auto-close-noche y weekly-pasta-report, los
--   2 crons existentes en este Supabase que ya corren OK desde
--   hace semanas (status 200 en logs).
-- - Si en el futuro decidimos lockear verify_jwt=true, hay que
--   agregar Authorization header leyendo el service_role_key del
--   vault: (SELECT decrypted_secret FROM vault.decrypted_secrets
--   WHERE name = 'service_role_key'). Supabase Vault esta
--   instalado en este proyecto (extension supabase_vault 0.3.1).
--
-- ----------------------------------------------------------------
-- Manejo de fallos del edge:
--
-- pg_cron captura excepciones del comando en cron.job_run_details
-- (columna status='failed' + return_message) y continua disparando
-- el job en el proximo tick. Un edge caido NO tira el cron. No
-- envolvemos en DO/EXCEPTION porque agregaria ruido sin beneficio:
-- el comportamiento default de pg_cron ya es tolerante a fallos
-- transitorios. La edge en si misma tiene retry interno con
-- backoff (BACKOFF_INFRA_MS=30s, BACKOFF_NOT_FOUND_MS=120s).
-- ============================================================

-- Idempotencia: unschedule previo si existe (para poder re-aplicar
-- la migration sin error "job already exists")
DO $$
BEGIN
  PERFORM cron.unschedule('process-geocode-queue');
EXCEPTION WHEN OTHERS THEN
  -- No existia, no es error
  NULL;
END $$;

-- Schedule cada minuto. Mismo patron que auto-close-noche y
-- weekly-pasta-report.
SELECT cron.schedule(
  'process-geocode-queue',
  '* * * * *',
  $cmd$
    SELECT net.http_post(
      url := 'https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/process-geocode-queue',
      headers := jsonb_build_object('Content-Type','application/json'),
      body := '{}'::jsonb
    );
  $cmd$
);

-- Dejar PAUSADO hasta Sprint 1.7.
-- IMPORTANTE: usar cron.alter_job (SECURITY DEFINER) en vez de
-- UPDATE cron.job directo. El rol postgres del proyecto no tiene
-- privilegios de modificacion sobre la tabla cron.job (los crons
-- son globales de la instancia, no del role).
SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'process-geocode-queue'),
  active := false
);

-- ----------------------------------------------------------------
-- Verificacion post-apply (queries de referencia, no se ejecutan):
--
-- 1) Confirmar que existe + esta pausado:
--    SELECT jobid, jobname, schedule, active, command
--    FROM cron.job
--    WHERE jobname = 'process-geocode-queue';
--    Esperado: 1 fila, active=false, schedule='* * * * *'
--
-- 2) Despues de activar en 1.7, ver historial reciente:
--    SELECT j.jobname, jrd.status, jrd.start_time, jrd.return_message
--    FROM cron.job_run_details jrd
--    JOIN cron.job j ON j.jobid = jrd.jobid
--    WHERE j.jobname = 'process-geocode-queue'
--    ORDER BY jrd.start_time DESC LIMIT 20;
--
-- 3) Estado actual de la cola:
--    SELECT status, COUNT(*) FROM geocode_queue GROUP BY status;
-- ----------------------------------------------------------------
