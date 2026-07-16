-- =============================================================================
-- Migración 108 — F0 Etapa C2 · FRENO 1 · RPC de login por teléfono
--
-- *** APLICADA COMPLETA 16-jul-2026 (dale de Nico, mig `login_por_telefono_freno1`).
-- *** Prueba en sombra S1-S9b: TODAS VERDES (ver PLAN-REGISTRO-ABIERTO.md). El front AÚN NO la
-- *** llama (paso ② frenado a la espera del OK de Nico) — el login actual sigue leyendo staff. ***
-- *** Parte de F0-C2 / PLAN-REGISTRO-ABIERTO.md (§FRENO 1 y §P1) ***
--
-- POR QUÉ EXISTE
--   Hoy el login de index.html (~líneas 1495-1560) lee `staff` DIRECTO con la
--   anon key ANTES de saber su tenant (SELECT ... .in('phone', variants)
--   .limit(1)), y eso trae pin_hash al browser. Cerrar la RLS de staff "por
--   tenant" sin reemplazo = no entra nadie (el que loguea aún no tiene claim).
--   El reemplazo es esta RPC SECURITY DEFINER: el anon la puede EJECUTAR, pero
--   solo recibe las filas que matchean SU teléfono, y NUNCA pin_hash.
--
-- SEMÁNTICA (calcada del login actual de index.html — Sprint 6.1):
--   · Match de teléfono por sufijo de dígitos (last-10; si el caller manda
--     8-9 dígitos, se usa ese sufijo — mismo espíritu que phoneVariants()).
--   · Cadete SIN pin_hash → entra directo ('ok', fila completa).
--   · Encargado/a SIN pin_hash → BLOQUEADO ('pin_no_configurado', nunca 'ok').
--   · Quien tiene PIN (cadete con PIN activado, o cualquier encargado/a) debe
--     mandar el SHA-256 hex que el front YA calcula (hashPin(), index.html
--     ~línea 1400). La RPC recibe el HASH, NUNCA el PIN en claro.
--   · is_active=false → 'inactivo' (el front muestra su mensaje de siempre).
--   · Multi-fila: mismo teléfono en 2 tenants → devuelve TODAS las filas
--     (base del chooser de negocio futuro; hoy el front usa la primera).
--   · pin_hash JAMÁS se devuelve (no existe en el RETURNS TABLE).
--
-- FLUJO EN 2 PASOS (para el front):
--   Paso 1 — login_por_telefono('<tel>')            [sin hash]
--     → filas con requires_pin=true y login_status='requiere_pin':
--       SOLO name/role/business_id (id, phone, trip_fee, driver_status = NULL:
--       nada sensible antes de autenticar; name alcanza para el saludo
--       "Hola X, ingresá tu PIN").
--     → cadete sin PIN: login_status='ok' con la fila COMPLETA (login directo,
--       sin segundo paso — cero fricción, igual que hoy).
--   Paso 2 — login_por_telefono('<tel>', '<sha256hex>')  [con hash]
--     → hash correcto: login_status='ok' + fila completa.
--     → hash incorrecto: login_status='pin_incorrecto' (datos mínimos).
--
-- RATE LIMIT: tabla login_attempts, máx 5 llamadas/min por teléfono (sufijo
--   normalizado). Al 6to intento en 60s la RPC tira excepción. Mitiga fuerza
--   bruta de PINs de 4-6 dígitos contra el hash (SHA-256 sin salt — deuda
--   conocida del esquema actual, NO se cambia acá para no romper hashPin()).
--
-- ORDEN DEL PLAN (no negociable):
--   1) Aplicar esta migración (aditiva: tabla nueva + RPC nueva; NO toca
--      policies, NO flipea nada — el login actual sigue andando igual).
--   2) PRUEBA EN SOMBRA (sección al final) contra logins reales.
--   3) Migrar el front a la RPC (index.html deja de leer staff directo).
--   4) RECIÉN AHÍ, staff se flipea — ÚLTIMA tabla de C2 (mig 107, FLIP 2.6).
-- =============================================================================


-- ── 1. Tabla de intentos (rate limit) ─────────────────────────────────────────
-- RLS enabled + CERO policies + sin grants a clientes: solo la RPC (definer)
-- la toca. Patrón geocode_queue / feedback / order_handoffs.
CREATE TABLE IF NOT EXISTS public.login_attempts (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  phone_norm text NOT NULL,          -- sufijo normalizado (last-10 dígitos)
  at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_phone_at
  ON public.login_attempts (phone_norm, at DESC);

ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.login_attempts FROM anon, authenticated;

COMMENT ON TABLE public.login_attempts IS
  'F0-C2 FRENO 1: rate limit del login (5/min por teléfono). Solo la escribe login_por_telefono (definer). Se auto-poda a 24h en cada llamada.';


-- ── 2. RPC login_por_telefono ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.login_por_telefono(
  p_phone    text,
  p_pin_hash text DEFAULT NULL
)
RETURNS TABLE (
  id            uuid,      -- NULL hasta autenticar (paso 1 con PIN pendiente)
  name          text,
  phone         text,      -- NULL hasta autenticar
  role          text,
  business_id   uuid,      -- siempre presente: base del chooser multi-tenant
  trip_fee      numeric,   -- NULL hasta autenticar
  driver_status text,      -- NULL hasta autenticar
  requires_pin  boolean,
  login_status  text       -- 'ok' | 'requiere_pin' | 'pin_incorrecto' | 'pin_no_configurado' | 'inactivo'
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm   text;
  v_suffix text;
  v_recent int;
BEGIN
  -- Normalizar: solo dígitos, mismo criterio que normalizePhone() del front.
  v_norm := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  IF length(v_norm) < 8 THEN
    RAISE EXCEPTION 'login: teléfono inválido (mínimo 8 dígitos)';
  END IF;
  v_suffix := right(v_norm, 10);

  -- Rate limit: 5 llamadas/min por teléfono. El intento se registra ANTES de
  -- evaluar, para que los fallidos también cuenten.
  SELECT count(*) INTO v_recent
    FROM login_attempts la
   WHERE la.phone_norm = v_suffix
     AND la.at > now() - interval '60 seconds';
  IF v_recent >= 5 THEN
    RAISE EXCEPTION 'login: demasiados intentos, esperá un minuto';
  END IF;
  INSERT INTO login_attempts (phone_norm) VALUES (v_suffix);
  -- Poda oportunista (volumen mínimo a este ritmo, no necesita cron).
  DELETE FROM login_attempts la WHERE la.at < now() - interval '24 hours';

  -- SOLO filas cuyo teléfono matchea el sufijo del que llama. Nunca pin_hash.
  RETURN QUERY
  SELECT
    -- id/phone/trip_fee/driver_status solo cuando el login quedó AUTENTICADO:
    CASE WHEN st.autenticado THEN st.id            END AS id,
    st.name,
    CASE WHEN st.autenticado THEN st.phone         END AS phone,
    st.role,
    st.business_id,
    CASE WHEN st.autenticado THEN st.trip_fee      END AS trip_fee,
    CASE WHEN st.autenticado THEN st.driver_status END AS driver_status,
    st.requires_pin,
    st.login_status
  FROM (
    SELECT
      s.id, s.name, s.phone, s.role, s.business_id, s.trip_fee, s.driver_status,
      -- Política de PIN por rol (Sprint 6.1): encargado/a SIEMPRE requiere PIN;
      -- cadete solo si el encargado se lo activó.
      (lower(COALESCE(s.role,'')) IN ('encargado','encargada') OR s.pin_hash IS NOT NULL) AS requires_pin,
      CASE
        WHEN COALESCE(s.is_active, true) = false
          THEN 'inactivo'
        WHEN lower(COALESCE(s.role,'')) IN ('encargado','encargada') AND s.pin_hash IS NULL
          THEN 'pin_no_configurado'                                   -- encargado sin PIN: bloqueado, nunca login directo
        WHEN s.pin_hash IS NULL
          THEN 'ok'                                                   -- cadete sin PIN: entra directo
        WHEN p_pin_hash IS NULL
          THEN 'requiere_pin'                                         -- paso 1: el front debe pedir el PIN
        WHEN s.pin_hash = p_pin_hash
          THEN 'ok'                                                   -- paso 2: hash coincide
        ELSE 'pin_incorrecto'
      END AS login_status,
      CASE
        WHEN COALESCE(s.is_active, true) = false THEN false
        WHEN lower(COALESCE(s.role,'')) IN ('encargado','encargada') AND s.pin_hash IS NULL THEN false
        WHEN s.pin_hash IS NULL THEN true
        ELSE (p_pin_hash IS NOT NULL AND s.pin_hash = p_pin_hash)
      END AS autenticado
    FROM staff s
    WHERE right(regexp_replace(COALESCE(s.phone,''), '\D', '', 'g'), length(v_suffix)) = v_suffix
  ) st
  ORDER BY st.business_id, st.name;
END;
$$;

-- Grants: la anon key debe poder EJECUTARLA (es el reemplazo del SELECT directo
-- a staff). El definer corre como owner (postgres, bypassa RLS) → funciona
-- igual antes y después del flip de staff.
REVOKE ALL ON FUNCTION public.login_por_telefono(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.login_por_telefono(text, text) TO anon, authenticated;

COMMENT ON FUNCTION public.login_por_telefono(text, text) IS
  'F0-C2 FRENO 1: login por teléfono en 2 pasos (sin hash → requiere_pin; con SHA-256 hex → fila completa). Nunca devuelve pin_hash. Rate limit 5/min. Multi-fila = mismo tel en 2 tenants (chooser).';


-- =============================================================================
-- PRUEBA EN SOMBRA (leer y correr a mano DESPUÉS de aplicar — NO flipea nada;
-- el login actual sigue leyendo staff directo mientras tanto)
-- =============================================================================
-- Todas son llamadas a la RPC / SELECTs. Ninguna toca policies ni datos de staff.
--
-- (S1) Encargado (Nico) SIN hash → 1 fila 'requiere_pin', SIN id/phone/trip_fee,
--      y verificar que NO existe columna pin_hash en el resultado:
--   SELECT * FROM login_por_telefono('2302515656');
--
-- (S2) Encargado CON su hash real. El hash se obtiene desde la consola del
--      browser en la app (mismo código que usa el login):
--        await window.__hashPin('<PIN de Nico>')
--      y después:
--   SELECT * FROM login_por_telefono('2302515656', '<hash de arriba>');
--      Esperado: 1 fila login_status='ok' con id/phone/trip_fee/driver_status
--      idénticos a los que hoy trae el SELECT directo del front.
--
-- (S3) Hash INCORRECTO → 'pin_incorrecto', sin datos sensibles:
--   SELECT * FROM login_por_telefono('2302515656', repeat('0', 64));
--
-- (S4) Cadete real SIN PIN (p.ej. Manuel) → login directo 'ok', fila completa:
--   SELECT * FROM login_por_telefono('<tel de Manuel>');
--
-- (S5) Paridad contra el login actual (misma fila, menos pin_hash):
--   SELECT s.id, s.name, s.phone, s.role, s.business_id, s.trip_fee
--     FROM staff s
--    WHERE right(regexp_replace(COALESCE(s.phone,''), '\D', '', 'g'), 10) = '2302515656';
--
-- (S6) Rate limit: correr S1 seis veces seguidas → la 6ta tira
--      "login: demasiados intentos". Limpieza post-prueba:
--   DELETE FROM login_attempts WHERE phone_norm = '2302515656';
--
-- (S7) Como rol anon (lo que ve la app real) — en una transacción del SQL editor:
--   BEGIN;
--     SET LOCAL ROLE anon;
--     SELECT * FROM login_por_telefono('<tel de Manuel>');   -- debe andar (grant)
--     SELECT * FROM login_attempts;                          -- debe FALLAR (permission denied: sin grant)
--   ROLLBACK;
--
-- (S8) Teléfono inexistente → 0 filas (mismo comportamiento que el front hoy:
--      "No encontramos ese teléfono"):
--   SELECT * FROM login_por_telefono('99999999');
--
-- GATE: con S1-S8 verdes + el front migrado a esta RPC, recién ahí `staff` se
-- flipea (mig 107, FLIP 2.6 — ÚLTIMA tabla, con su rollback abierto al lado).
-- =============================================================================


-- =============================================================================
-- ROLLBACK (de esta migración completa)
-- =============================================================================
-- DROP FUNCTION IF EXISTS public.login_por_telefono(text, text);
-- DROP TABLE IF EXISTS public.login_attempts;
-- (Solo si el front NO fue migrado aún a la RPC; si ya migró, revertir el front
--  primero o el login queda sin puerta.)

-- =============================================================================
-- FIN — PROPUESTA NO APLICADA. Nada de este archivo corrió contra la DB.
-- =============================================================================
