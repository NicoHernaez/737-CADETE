-- ⛔ SUPERSEDIDA por la migración 64 (2026-06-23) — NO APLICAR ESTE ARCHIVO.
-- Nunca se aplicó en la DB (verificado: sus funciones/columnas/trigger no existían). El diseño de
-- abajo marcaba `delivered` SIN criterio GPS-sano, sin log de eventos y sin flag por merchant —
-- habría auto-marcado mal en escenarios de GPS dudoso. La 64 (database/64_autodeliver_fase1_isolated.sql,
-- spec docs/AUTOENTREGADO-GEOFENCE-SPEC.md) lo reemplaza con el diseño conservador (S1-S5 + delivery_events
-- + notify_only + flag por merchant) y queda AISLADA (sin trigger/cron). Se deja este archivo solo como
-- referencia histórica.
-- =============================================================================
-- Migración 61 (Sprint 5.9) — Geocerca SERVER-SIDE para auto-entregado [HISTÓRICO]
-- =============================================================================
-- PROBLEMA QUE RESUELVE
-- El auto-entregado vivía 100% en geofence.js (dentro de la WebView del cadete).
-- Solo confirmaba cuando: app abierta + pantalla encendida + dwell limpio de 30s.
-- En el caso REAL (cadete en moto, o caminando a la puerta con el cel en el
-- bolsillo / pantalla bloqueada), MIUI/Android congela la WebView → watchPosition
-- muerto → NUNCA se dispara el auto-entregado. Por eso "no toma el entregado aunque
-- esté andando".
--
-- SOLUCIÓN (de raíz)
-- El motor nativo Transistorsoft (Migración 60) postea CADA fix GPS directo a
-- delivery_locations vía HTTP nativo, incluso en background. Este trigger replica
-- la geocerca (ENTER 50m / EXIT 150m / dwell >=40s) del lado del SERVIDOR, alimentado
-- por esos puntos. Así el auto-entregado funciona sin depender del JS del cadete.
--
-- SEGURIDAD (evitar falsos positivos = marcar entregas de más)
--  - Solo pedidos en camino real: delivering_at IS NOT NULL y delivered_at IS NULL.
--  - Guard de precisión: ignora puntos con accuracy > 100m (coarse / WiFi).
--  - Guard del local: ignora destinos a <80m del local (geocode fallido al local
--    marcaría entregado apenas el cadete arranca).
--  - Dwell >=40s adentro (un poco más conservador que el cliente, 30s) + salida >150m:
--    pasar manejando al lado NO confirma.
--  - El contador staff.total_deliveries solo sube si el UPDATE realmente cambió la
--    fila (anti doble-conteo si el cliente también confirma).
-- =============================================================================

-- Estado de la geocerca por orden (cuándo entró al radio del destino)
alter table orders add column if not exists geofence_entered_at timestamptz;

-- Haversine en metros (inmutable, reutilizable)
create or replace function fn_haversine_m(
  lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision
) returns double precision
language sql immutable as $$
  select 6371000 * 2 * atan2(
    sqrt(
      sin(radians(lat2 - lat1) / 2) ^ 2 +
      cos(radians(lat1)) * cos(radians(lat2)) * sin(radians(lng2 - lng1) / 2) ^ 2
    ),
    sqrt(1 - (
      sin(radians(lat2 - lat1) / 2) ^ 2 +
      cos(radians(lat1)) * cos(radians(lat2)) * sin(radians(lng2 - lng1) / 2) ^ 2
    ))
  )
$$;

-- Detectar zona: el círculo más chico que contenga el punto; si está afuera de
-- todos, la zona más grande (mismo criterio que _detectZone en index.html).
create or replace function fn_detect_zone_for_business(
  p_lat double precision, p_lng double precision, p_business uuid
) returns uuid
language sql stable as $$
  with circle_zones as (
    select id,
           (polygon -> 'center' ->> 0)::double precision as clat,
           (polygon -> 'center' ->> 1)::double precision as clng,
           (polygon ->> 'radius')::double precision        as radius
    from delivery_zones
    where is_active = true
      and (business_id = p_business or p_business is null)
      and polygon ->> 'type' = 'circle'
      and polygon -> 'center' is not null
      and polygon ->> 'radius' is not null
  )
  select coalesce(
    (select id from circle_zones
      where fn_haversine_m(p_lat, p_lng, clat, clng) <= radius
      order by radius asc limit 1),
    (select id from circle_zones order by radius desc limit 1)
  )
$$;

-- Trigger: por cada punto GPS nuevo, evaluar la geocerca de los pedidos en camino.
create or replace function fn_server_geofence_autodeliver()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r            record;
  v_dist       double precision;
  v_zone       uuid;
  v_now        timestamptz := coalesce(new.created_at, now());
  v_updated    integer;
  -- Local 7Tres7 (Calle 18 737)
  LOCAL_LAT    constant double precision := -35.6605061;
  LOCAL_LNG    constant double precision := -63.7541964;
begin
  -- Guard de precisión: un fix impreciso da falsos positivos.
  if new.accuracy is null or new.accuracy > 100 then
    return new;
  end if;

  for r in
    select id, business_id, delivery_lat, delivery_lng, geofence_entered_at
    from orders
    where driver_id = new.driver_id
      and delivered_at is null
      and delivering_at is not null            -- en camino real
      and delivery_type = 'delivery'
      and delivery_lat is not null
      and delivery_lng is not null
      and created_at >= now() - interval '18 hours'
  loop
    -- Guard del local: destino pegado al local = geocode fallido, no confirmar.
    if fn_haversine_m(LOCAL_LAT, LOCAL_LNG,
                      r.delivery_lat::double precision, r.delivery_lng::double precision) < 80 then
      continue;
    end if;

    v_dist := fn_haversine_m(new.latitude, new.longitude,
                             r.delivery_lat::double precision, r.delivery_lng::double precision);

    if r.geofence_entered_at is null then
      -- ENTER: dentro de 50m del destino → marcar llegada
      if v_dist <= 50 then
        update orders
           set geofence_entered_at = v_now,
               arrived_at = coalesce(arrived_at, v_now)
         where id = r.id and geofence_entered_at is null;
      end if;
    else
      -- Ya estaba adentro: EXIT al alejarse >150m
      if v_dist > 150 then
        if v_now - r.geofence_entered_at >= interval '40 seconds' then
          v_zone := fn_detect_zone_for_business(
                      r.delivery_lat::double precision,
                      r.delivery_lng::double precision, r.business_id);
          update orders
             set delivered_at = v_now,
                 status = 'delivered',
                 delivery_zone_id = coalesce(delivery_zone_id, v_zone)
           where id = r.id and delivered_at is null;
          get diagnostics v_updated = row_count;
          if v_updated > 0 then
            update staff
               set total_deliveries = coalesce(total_deliveries, 0) + 1
             where id = new.driver_id;
          end if;
        else
          -- Drift: pasó sin parar el tiempo mínimo → resetear sin confirmar.
          update orders set geofence_entered_at = null where id = r.id;
        end if;
      end if;
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_server_geofence_autodeliver on delivery_locations;
create trigger trg_server_geofence_autodeliver
  after insert on delivery_locations
  for each row execute function fn_server_geofence_autodeliver();
