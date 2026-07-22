-- =============================================================================
-- Migración 117 — Fix punto ciego del monitor: autodeliver_health.turn_start
--
-- *** APLICADA 22-jul-2026 (dale de Nico sobre el diff del CTE, mig
-- *** `fix_autodeliver_health_turn_start`). Verificada en vivo: a mediodía ART
-- *** devuelve el turno de AYER 18:00 ART con 55 filas + los 3 autos de anoche
-- *** (antes: turno de HOY a la noche = FUTURO = 0 filas). ***
--
-- EL BUG (detectado por el propio monitor cloud de la mig 106):
--   turn_start se calculaba como date_trunc('day', reloj ART actual) + 18h →
--   · de 00:00 a ~06:00 ART (cola del servicio nocturno y corrida de madrugada
--     del monitor) el trunc caía en el día siguiente → turno FUTURO → 0 filas → CIEGO.
--   · de 06:00 a 18:00 ART el turno de "hoy" tampoco había empezado → futuro igual.
--   Clase del bug del cron mediodía viejo (ART vs UTC / día calendario vs turno).
--
-- EL FIX: turn_start = las 18:00 ART MÁS RECIENTES que ya pasaron (si el candidato
--   es futuro → -24h; Argentina no tiene DST, la resta es segura). Cuerpo idéntico.
--
-- MOTOR NO AFECTADO (verificado con datos): auto-entregados reales 18-jul=5,
--   19-jul=3, 21-jul=3 (lunes 20 cerrado). Solo la RPC de LECTURA estaba ciega.
--
-- CONFIRMACIÓN PENDIENTE: la corrida del monitor de esta madrugada (23-jul)
--   debería reportar normal.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.autodeliver_health()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH ts AS (
    SELECT CASE WHEN cand > now() THEN cand - interval '24 hours' ELSE cand END AS turn_start
    FROM (
      SELECT ((date_trunc('day', (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')) + interval '18 hours')
              AT TIME ZONE 'America/Argentina/Buenos_Aires') AS cand
    ) c
  )
  SELECT jsonb_build_object(
    'now_utc', now(),
    'turn_start_utc', (SELECT turn_start FROM ts),
    'hist_rows_since_turn', (SELECT count(*) FROM order_status_history h, ts WHERE h.created_at >= ts.turn_start),
    'first_hist_ts', (SELECT min(created_at) FROM order_status_history h, ts WHERE h.created_at >= ts.turn_start),
    'last_hist_ts', (SELECT max(created_at) FROM order_status_history h, ts WHERE h.created_at >= ts.turn_start),
    'orders_updated_since_turn', (SELECT count(*) FROM orders o, ts WHERE o.updated_at >= ts.turn_start),
    'orders_delivered_since_turn', (SELECT count(*) FROM orders o, ts WHERE o.status='delivered' AND o.updated_at >= ts.turn_start),
    'auto_delivered_rows', (SELECT COALESCE(jsonb_agg(jsonb_build_object('order_id', h.order_id, 'at', h.created_at, 'notes', h.notes) ORDER BY h.created_at), '[]'::jsonb)
                            FROM order_status_history h, ts
                            WHERE h.created_at >= ts.turn_start AND h.status='delivered' AND (h.notes::jsonb->>'auto')='true')
  );
$function$;

-- ROLLBACK: restaurar el CTE original (turn_start sin CASE — versión mig 106).
