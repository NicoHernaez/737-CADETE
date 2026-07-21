-- =============================================================================
-- Migración 111 — Shadow RLS: registrar el ROL de cada write sin claim
--
-- *** APLICADA 21-jul-2026 (dale de Nico, mig `shadow_rol_diagnostico`). ***
-- *** Verificada: columna `rol` viva, PK (dia,tbl,op,app,rol), vista responde; el histórico
-- *** quedó '(interno)' por el default. LECTURA DEL VEREDICTO (flip de orders): 22-jul. ***
--
-- POR QUÉ EXISTE (diagnóstico pre-flip de `orders`)
--   El shadow muestra 40-70 UPDATEs/día sobre `orders` con "(sin header x-app)"
--   (17→20 jul). Para el flip de `orders` la distinción es CRÍTICA y hoy invisible:
--     · service_role (edges: mp-webhook, crons)  → BYPASSA RLS → benigno post-flip.
--     · anon (pestañas viejas de Caja sin F5)    → SE ROMPE post-flip.
--   El contador no guarda el rol → no se puede declarar orders flip-ready con datos.
--   Este parche agrega la dimensión `rol` (de request.jwt.claims->>'role'; PostgREST
--   la setea siempre: anon / service_role / authenticated; interno = crons/triggers
--   sin request). Con 1-2 días de datos, el veredicto sale solo:
--     rol=service_role → verde para flipear · rol=anon → falta F5 en Caja / hay un cliente sin claim.
--
-- NOTA current_user: dentro de un trigger SECURITY DEFINER current_user = owner
--   (postgres) y session_user = authenticator — por eso se lee el claim del JWT,
--   único lugar donde PostgREST expone el rol real del request.
-- =============================================================================

-- 1. Dimensión nueva en el contador (PK pasa a incluirla).
ALTER TABLE public.rls_shadow_daily_counts
  ADD COLUMN IF NOT EXISTS rol text NOT NULL DEFAULT '(interno)';

ALTER TABLE public.rls_shadow_daily_counts
  DROP CONSTRAINT rls_shadow_daily_counts_pkey;
ALTER TABLE public.rls_shadow_daily_counts
  ADD PRIMARY KEY (dia, tbl, op, app, rol);

-- 2. Trigger function: mismo cuerpo, + v_rol en el contador.
CREATE OR REPLACE FUNCTION public.fn_rls_shadow_check()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_row jsonb;
  v_headers json;
  v_claim uuid;
  v_col text;
  v_row_bid uuid;
  v_app text;
  v_rol text;
BEGIN
  v_col := COALESCE(TG_ARGV[0], 'business_id');
  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
  ELSE
    v_row := to_jsonb(NEW);
  END IF;

  v_headers := COALESCE(current_setting('request.headers', true), '{}')::json;
  v_app := NULLIF(v_headers ->> 'x-app', '');

  -- Rol real del request (PostgREST lo pone en el JWT claim; sin request = interno).
  v_rol := COALESCE(
    NULLIF(COALESCE(current_setting('request.jwt.claims', true), '{}')::json ->> 'role', ''),
    '(interno)'
  );

  v_claim := COALESCE(
    NULLIF(COALESCE(current_setting('request.jwt.claims', true), '{}')::json ->> 'business_id', ''),
    NULLIF(v_headers ->> 'x-business-id', '')
  )::uuid;

  v_row_bid := NULLIF(v_row ->> v_col, '')::uuid;

  IF v_claim IS NULL THEN
    INSERT INTO rls_shadow_daily_counts (dia, tbl, op, app, rol, hits)
    VALUES (current_date, TG_TABLE_NAME, TG_OP,
            COALESCE(v_app, '(sin header x-app)'), v_rol, 1)
    ON CONFLICT (dia, tbl, op, app, rol)
    DO UPDATE SET hits = rls_shadow_daily_counts.hits + 1;
  ELSIF v_claim IS DISTINCT FROM v_row_bid THEN
    INSERT INTO rls_shadow_violations
      (tbl, op, claim_business_id, row_business_id, app, pk, headers)
    VALUES
      (TG_TABLE_NAME, TG_OP, v_claim, v_row_bid, v_app,
       v_row ->> 'id', v_headers::jsonb);
  END IF;

  RETURN COALESCE(NEW, OLD);
EXCEPTION WHEN OTHERS THEN
  RETURN COALESCE(NEW, OLD);
END $function$;

-- 3. Vista: exponer el rol como ÚLTIMA columna (CREATE OR REPLACE no puede insertar
--    columnas en el medio → DROP + CREATE; nada depende de la vista, es solo lectura).
--    Los mismatch forenses no guardan rol → '(ver headers)'.
DROP VIEW IF EXISTS public.v_rls_shadow_daily;
CREATE VIEW public.v_rls_shadow_daily AS
 SELECT c.dia, c.app, c.tbl, c.op, 'sin_claim'::text AS motivo, c.hits AS n, c.rol
   FROM rls_shadow_daily_counts c
UNION ALL
 SELECT v.occurred_at::date AS dia,
        COALESCE(v.app, '(sin header x-app)') AS app,
        v.tbl, v.op, 'claim_mismatch'::text AS motivo,
        count(*) AS n,
        '(ver headers)'::text AS rol
   FROM rls_shadow_violations v
  GROUP BY 1, 2, 3, 4;

-- =============================================================================
-- LECTURA (al día siguiente de aplicar — el veredicto del flip de orders)
-- =============================================================================
-- SELECT dia, app, op, rol, n FROM v_rls_shadow_daily
--  WHERE tbl='orders' AND motivo='sin_claim' AND dia >= current_date - 1
--  ORDER BY dia DESC, n DESC;
-- · todo rol=service_role/(interno) → orders FLIP-READY (falta solo F5 preventivo + ventana).
-- · hay rol=anon → identificar la app (columna app) y cerrar ese claim ANTES del flip.

-- =============================================================================
-- ROLLBACK
-- =============================================================================
-- 1) Restaurar fn_rls_shadow_check a la versión sin rol (mig 84 / cuerpo previo).
-- 2) CREATE OR REPLACE VIEW v_rls_shadow_daily AS <definición previa sin rol>;
-- 3) ALTER TABLE rls_shadow_daily_counts DROP CONSTRAINT rls_shadow_daily_counts_pkey;
--    ALTER TABLE rls_shadow_daily_counts ADD PRIMARY KEY (dia, tbl, op, app);
--    -- (posible conflicto si ya hay filas con mismo (dia,tbl,op,app) y rol distinto:
--    --  agregarlas antes con un GROUP BY. Por eso el rollback limpio es solo el mismo día.)
-- 4) ALTER TABLE rls_shadow_daily_counts DROP COLUMN rol;
