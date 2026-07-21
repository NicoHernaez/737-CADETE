-- =============================================================================
-- Migración 110 — RPC wizard_equipo_staff (pre-req del flip de staff, 107 FLIP 2.6)
--
-- *** APLICADA 21-jul-2026 (dale de Nico, mig `wizard_equipo_staff_rpc`). ***
-- *** Smoke W1-W5 verificado el mismo día: W1 fila única de Manuel sin phone · W2 los 6
-- *** cadetes activos de 7Tres7 · W3 sin params = 0 filas · W4 Grupo Pico = 0 filas
-- *** (sin staff aún) · W5 como rol anon = 6 filas. El wizard ya la consume (front 21-jul). ***
--
-- POR QUÉ EXISTE
--   El wizard de alta de dispositivos (`onboard.html?equipo=1`, paso 3 "Probar mi GPS")
--   lee `staff` DIRECTO por REST con la anon key para armar el dropdown "Elegí tu
--   nombre". Ese SELECT muere cuando `staff` pase a RLS enforcing (mig 107 FLIP 2.6) —
--   era uno de los 2 lectores sin claim marcados como blocker en PLAN-REGISTRO-ABIERTO.
--   (El otro, el login de despacho.html, ya migró a login_por_telefono el 21-jul.)
--
-- DISEÑO
--   SECURITY DEFINER (bypassa el RLS de staff igual que login_por_telefono) pero
--   devuelve SOLO id + name + business_id — sin phone, sin pin_hash, sin trip_fee.
--   Scope explícito, nunca "todo staff":
--     · p_staff_id  (QR por cadete)  → esa fila activa, cualquier rol.
--     · p_business_id (QR general del panel, param &biz=) → SOLO cadetes activos
--       de ese negocio.
--     · ambos NULL → 0 filas (sin enumeración global).
--   El front (onboard.html 21-jul) ya llama esta RPC con fallback al SELECT directo
--   mientras esta migración no esté aplicada — aplicarla activa el camino nuevo solo.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.wizard_equipo_staff(
  p_staff_id    uuid DEFAULT NULL,
  p_business_id uuid DEFAULT NULL
)
RETURNS TABLE (id uuid, name text, business_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id, s.name, s.business_id
  FROM staff s
  WHERE s.is_active IS NOT FALSE
    AND (
      (p_staff_id IS NOT NULL AND s.id = p_staff_id)
      OR (p_staff_id IS NULL AND p_business_id IS NOT NULL
          AND s.business_id = p_business_id
          AND lower(COALESCE(s.role, '')) = 'cadete')
    )
  ORDER BY s.name;
$$;

REVOKE ALL ON FUNCTION public.wizard_equipo_staff(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wizard_equipo_staff(uuid, uuid) TO anon, authenticated;

COMMENT ON FUNCTION public.wizard_equipo_staff(uuid, uuid) IS
  'F0 flip de staff: lista mínima (id/name/business_id) para el wizard de alta de dispositivos. Scope por staff_id (QR por cadete) o business_id (QR general). Nunca phone/pin_hash. Ambos NULL = 0 filas.';


-- =============================================================================
-- SMOKE (read-only, correr tras aplicar)
-- =============================================================================
-- (W1) QR por cadete → 1 fila con su nombre, sin phone en el resultado:
--   SELECT * FROM wizard_equipo_staff('<staff_id de Manuel>', NULL);
-- (W2) QR general 7Tres7 → los 5 cadetes activos, ordenados por nombre:
--   SELECT * FROM wizard_equipo_staff(NULL, 'd162fbc2-7dfc-4afb-88d0-75c491876ca5');
-- (W3) Sin params → 0 filas (sin enumeración global):
--   SELECT * FROM wizard_equipo_staff(NULL, NULL);
-- (W4) Tenant ajeno no filtra cadetes de otro:
--   SELECT * FROM wizard_equipo_staff(NULL, '5638a931-ce0c-452b-a9fb-2e05cd662376');
--   -- (Grupo Pico hoy sin staff → 0 filas; con el grupo real cargado, solo los suyos)
-- (W5) Como rol anon (camino real del wizard):
--   BEGIN; SET LOCAL ROLE anon;
--   SELECT * FROM wizard_equipo_staff(NULL, 'd162fbc2-7dfc-4afb-88d0-75c491876ca5');
--   ROLLBACK;

-- =============================================================================
-- ROLLBACK
-- =============================================================================
-- DROP FUNCTION IF EXISTS public.wizard_equipo_staff(uuid, uuid);
-- (El front cae solo al SELECT directo mientras staff no esté flipeada.)
