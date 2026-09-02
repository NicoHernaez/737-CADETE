-- =============================================================================
-- Migración 144 — RPC wizard_equipo_zonas (plano de distancias y precios del ARRANQUE)
--
-- *** APLICADA 2-sep-2026 (obra onboarding v21 · arranque.js pantalla "Así cobrás por distancia"). ***
--
-- POR QUÉ EXISTE
--   El alta de teléfono (`onboard.html?equipo=1`) corre con la anon key y `delivery_zones`
--   tiene RLS enforcing → el SELECT directo devuelve 0 filas. El arranque necesita los
--   anillos REALES del negocio (nombre · radio · recargo) y su tarifa base para dibujar el
--   plano y calcular el cierre de ejemplo sin hardcodear precios (regla "tarifa base = una
--   fuente", 30-jul).
--
-- DISEÑO
--   SECURITY DEFINER, scope explícito por negocio, devuelve SOLO lo público del precio
--   (lo mismo que ya expone el cotizador del intake): nombre, radio en metros (del
--   polygon circle), recargo y la tarifa base del negocio. NULL → 0 filas.
--   Misma familia y misma política de grants que wizard_equipo_staff (mig 110).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.wizard_equipo_zonas(p_business_id uuid DEFAULT NULL)
RETURNS TABLE (name text, radius_m numeric, surcharge numeric, base_fee numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT z.name,
         NULLIF((z.polygon->>'radius'), '')::numeric AS radius_m,
         COALESCE(z.surcharge, 0)::numeric            AS surcharge,
         (SELECT bc.delivery_base_fee FROM business_config bc WHERE bc.id = p_business_id)::numeric AS base_fee
  FROM delivery_zones z
  WHERE p_business_id IS NOT NULL
    AND z.business_id = p_business_id
    AND z.is_active IS NOT FALSE
    AND z.polygon->>'type' = 'circle'
  ORDER BY NULLIF((z.polygon->>'radius'), '')::numeric NULLS LAST, z.surcharge;
$$;

REVOKE ALL ON FUNCTION public.wizard_equipo_zonas(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wizard_equipo_zonas(uuid) TO anon, authenticated;

COMMENT ON FUNCTION public.wizard_equipo_zonas(uuid) IS
  'Onboarding (arranque): anillos activos del negocio (nombre/radio/recargo) + tarifa base, solo lectura, scope por business_id. NULL = 0 filas.';

-- SMOKE (read-only):
--   SELECT * FROM wizard_equipo_zonas('d162fbc2-7dfc-4afb-88d0-75c491876ca5');   -- 7Tres7: 4 anillos + base 4000
--   SELECT * FROM wizard_equipo_zonas(NULL);                                        -- 0 filas
--   BEGIN; SET LOCAL ROLE anon; SELECT * FROM wizard_equipo_zonas('d162fbc2-7dfc-4afb-88d0-75c491876ca5'); ROLLBACK;
-- ROLLBACK:
--   DROP FUNCTION IF EXISTS public.wizard_equipo_zonas(uuid);
