-- ============================================================
-- Sprint 1.2 — Funcion match_zone_by_coords(lat, lng)
-- ============================================================
-- Recibe (lat, lng) y devuelve (zone_id, outside_max_radius).
-- - Loop sobre delivery_zones activas circulares ordenadas por
--   radius ASC (zona mas chica primero) + sort_order ASC como
--   tie-break. La primera zona que contenga el punto gana.
-- - Si ninguna contiene el punto, fallback a la zona mas grande
--   con outside_max_radius=true. Asi orders nunca queda con
--   delivery_zone_id NULL aunque el cliente este fuera del area
--   de cobertura.
-- - STABLE (no VOLATILE): lee de delivery_zones, no escribe.
--   Postgres puede cachear el resultado dentro de la misma query.
-- - Haversine puro: son 5 zonas, PostGIS no agrega valor.
--
-- La Zona 0 (radius=1000, surcharge=-500) gana correctamente
-- cuando el punto cae dentro de 1000m: el ORDER BY radius ASC
-- la pone primera en el cursor, surcharge no entra en la decision.
-- ============================================================

CREATE OR REPLACE FUNCTION public.match_zone_by_coords(
  p_lat double precision,
  p_lng double precision
)
RETURNS TABLE (zone_id uuid, outside_max_radius boolean)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_earth_m constant double precision := 6371000;
  v_match record;
  v_largest_id uuid;
BEGIN
  -- 1) Buscar la zona mas chica que contenga el punto
  FOR v_match IN
    SELECT
      z.id,
      (z.polygon->>'radius')::float       AS radius,
      (z.polygon->'center'->>0)::float    AS clat,
      (z.polygon->'center'->>1)::float    AS clng
    FROM public.delivery_zones z
    WHERE z.is_active IS NOT FALSE
      AND z.polygon->>'type' = 'circle'
    ORDER BY (z.polygon->>'radius')::float ASC, z.sort_order ASC
  LOOP
    IF v_earth_m * acos(
      LEAST(1.0, GREATEST(-1.0,
        cos(radians(v_match.clat)) * cos(radians(p_lat))
          * cos(radians(p_lng) - radians(v_match.clng))
        + sin(radians(v_match.clat)) * sin(radians(p_lat))
      ))
    ) <= v_match.radius THEN
      zone_id := v_match.id;
      outside_max_radius := false;
      RETURN NEXT;
      RETURN;
    END IF;
  END LOOP;

  -- 2) Fallback: ninguna zona contiene el punto -> mas grande
  SELECT z.id INTO v_largest_id
  FROM public.delivery_zones z
  WHERE z.is_active IS NOT FALSE
    AND z.polygon->>'type' = 'circle'
  ORDER BY (z.polygon->>'radius')::float DESC, z.sort_order DESC
  LIMIT 1;

  zone_id := v_largest_id;
  outside_max_radius := true;
  RETURN NEXT;
END;
$$;

COMMENT ON FUNCTION public.match_zone_by_coords IS
  'Devuelve (zone_id, outside_max_radius) para un punto. Loop sobre zonas circulares activas ordenadas por radius ASC. Primera que contenga el punto gana. Fallback a la mas grande con outside_max_radius=true. STABLE.';
