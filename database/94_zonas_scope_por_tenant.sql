-- 94_zonas_scope_por_tenant.sql
-- 2026-07-14 — F0/multi-tenant Etapa A1: scopear el matcheo de zonas por business_id.
--
-- BUG (carril Cadete OK): el matcheo de zonas es GLOBAL (loop sobre TODAS las delivery_zones
-- activas, sin filtrar por business_id). En una DB compartida multi-tenant, a un pedido de otro
-- negocio (VERDE = merchant #2) le asignaría una zona de 7Tres7. Es puro dato (no imprime).
--
-- FIX (2 piezas):
--   1) fn_enforce_zone_turno_rule (trigger BEFORE UPDATE de orders): al cambiar las coords de una
--      entrega, ruteaba a match_zone_by_coords(lat,lng) [global] → ahora a
--      fn_detect_zone_for_business(lat,lng, NEW.business_id) — el patrón scopeado que YA usa el
--      auto-entregado (WHERE business_id = p_business OR p_business IS NULL). Solo usa zone_id.
--   2) match_zone_by_coords: gana un 3er parámetro p_business_id uuid DEFAULT NULL (retrocompatible:
--      los edges que hoy la llaman con 2 args siguen resolviendo a esta con p_business_id=NULL =
--      comportamiento global de siempre). Cuando se pasa, filtra las zonas por tenant. La usan los
--      edges process-geocode-queue y cotizar-flete (necesitan outside_max_radius, que
--      fn_detect_zone_for_business no devuelve) — se redeployan aparte para pasar business_id.
--
-- SEGURIDAD / REGRESIÓN (verificado en DB 2026-07-14 antes de aplicar):
--   · Las 5 zonas activas de 7Tres7 tienen business_id = d162fbc2, ninguna NULL, radios distintos.
--   · → para coords de 7Tres7, fn_detect_zone_for_business(lat,lng,d162fbc2) y match_zone_by_coords
--     (con o sin business_id) devuelven la MISMA zona. Smoke de regresión obligatorio (10-15 coords
--     reales: función vieja == función nueva, ni un cambio) antes de aplicar en prod.
--
-- Solo dependía de match_zone_by_coords el trigger de arriba (verificado pg_proc) → el DROP+CREATE
-- de la función es seguro tras reemplazar el trigger. Se re-otorgan los grants (anon/auth/service).

-- ── 1) Trigger: rutear a la función scopeada por tenant ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_enforce_zone_turno_rule()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_cerrado boolean;
begin
  if NEW.delivery_type is distinct from 'delivery' then
    return NEW;
  end if;

  select exists(select 1 from delivery_settlements s where s.order_ids @> array[NEW.id]) into v_cerrado;

  if v_cerrado then
    NEW.delivery_zone_id := OLD.delivery_zone_id;
    return NEW;
  end if;

  if ((NEW.delivery_lat is distinct from OLD.delivery_lat) or (NEW.delivery_lng is distinct from OLD.delivery_lng))
     and NEW.delivery_lat is not null and NEW.delivery_lng is not null then
    -- v2 (2026-07-14): scopeado por tenant. Antes: match_zone_by_coords(lat,lng) [global].
    NEW.delivery_zone_id := fn_detect_zone_for_business(NEW.delivery_lat::float8, NEW.delivery_lng::float8, NEW.business_id);
  end if;

  return NEW;
end;
$function$;

-- ── 2) match_zone_by_coords tenant-aware (3er arg DEFAULT NULL, retrocompatible) ─────────────────
DROP FUNCTION IF EXISTS public.match_zone_by_coords(double precision, double precision);

CREATE OR REPLACE FUNCTION public.match_zone_by_coords(
  p_lat double precision,
  p_lng double precision,
  p_business_id uuid DEFAULT NULL   -- v2 (2026-07-14): scope opcional por tenant
)
 RETURNS TABLE(zone_id uuid, outside_max_radius boolean)
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  v_earth_m constant double precision := 6371000;
  v_match record;
  v_largest_id uuid;
BEGIN
  FOR v_match IN
    SELECT
      z.id,
      (z.polygon->>'radius')::float       AS radius,
      (z.polygon->'center'->>0)::float    AS clat,
      (z.polygon->'center'->>1)::float    AS clng
    FROM public.delivery_zones z
    WHERE z.is_active IS NOT FALSE
      AND z.polygon->>'type' = 'circle'
      AND (z.business_id = p_business_id OR p_business_id IS NULL)   -- v2: scope por tenant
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

  SELECT z.id INTO v_largest_id
  FROM public.delivery_zones z
  WHERE z.is_active IS NOT FALSE
    AND z.polygon->>'type' = 'circle'
    AND (z.business_id = p_business_id OR p_business_id IS NULL)   -- v2: scope por tenant
  ORDER BY (z.polygon->>'radius')::float DESC, z.sort_order DESC
  LIMIT 1;

  zone_id := v_largest_id;
  outside_max_radius := true;
  RETURN NEXT;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.match_zone_by_coords(double precision, double precision, uuid) TO anon, authenticated, service_role;
