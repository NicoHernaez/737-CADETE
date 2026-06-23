-- =====================================================================================
-- VERIFY-MANUEL-NEXT-ROUTE.sql
-- Veredicto del Gate 3 PARA MANUEL — correr DESPUÉS de su próxima ruta real.
--
-- Contexto (23-jun-2026): el 21-jun el GPS de Manuel murió EN RUTA (pedidos #3189/#3191
-- entregados a ~1 km del local mientras el GPS lo mostraba clavado en el local, 35.9 min
-- sin un solo punto). Causa probable: el wizard NO pudo abrir la pantalla de power-manager
-- de su equipo (TCL T506A, Android 12 — NO es un Samsung) -> evento `wizard_pm_intent_failed`
-- -> el flag `pm` quedó "seen"=true SIN aplicar el setting (no-op en TCL). `bat` y `loc` SÍ
-- están verdes y verificados. Nico le configuró el power-manager a mano el 23-jun.
--
-- ESTA QUERY ES EL JUEZ FINAL: con la config de Nico puesta, ¿la próxima ruta loguea o
-- vuelve a morir? "Verde en el semáforo" NO alcanza (el pm no se verifica por código).
--
-- CÓMO USAR: corré el bloque de abajo cuando Manuel haya hecho al menos un reparto
-- (delivering -> delivered a un destino lejos del local). Por defecto mira HOY (ART);
-- para otro día cambiá `dia` en el CTE `params`.
-- =====================================================================================

with params as (
  select
    'fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4'::uuid as manuel,
    -35.6606244::float8 as local_lat,          -- coords del local (donde "duerme" el GPS)
    -63.7539463::float8 as local_lng,
    (now() at time zone 'America/Argentina/Buenos_Aires')::date as dia,  -- HOY ART; o p.ej. '2026-06-24'::date
    300::int as metros_min                      -- "lejos del local" = destino > 300 m
),
runs as (   -- repartos de Manuel ese día, con destino lejos del local
  select o.order_number, o.delivering_at, o.delivered_at, o.delivery_address,
         round((6371000*acos(least(1,greatest(-1,
           cos(radians(p.local_lat))*cos(radians(o.delivery_lat))*cos(radians(o.delivery_lng)-radians(p.local_lng))
           + sin(radians(p.local_lat))*sin(radians(o.delivery_lat))))))::numeric,0) as metros_destino
  from orders o, params p
  where o.driver_id = p.manuel
    and o.delivery_type = 'delivery'
    and o.delivering_at is not null
    and o.delivered_at  is not null
    and o.delivery_lat is not null and o.delivery_lng is not null
    and (o.delivering_at at time zone 'America/Argentina/Buenos_Aires')::date = p.dia
)
select
  r.order_number,
  r.delivery_address,
  r.metros_destino                                                      as metros_al_local,
  to_char(r.delivering_at at time zone 'America/Argentina/Buenos_Aires','HH24:MI:SS') as saliendo_art,
  to_char(r.delivered_at  at time zone 'America/Argentina/Buenos_Aires','HH24:MI:SS') as entregado_art,
  round(extract(epoch from (r.delivered_at - r.delivering_at))/60.0, 1) as duracion_min,
  (select count(*) from delivery_locations dl, params p
     where dl.driver_id = p.manuel
       and dl.created_at between r.delivering_at and r.delivered_at)    as puntos_gps,
  -- hueco GPS más largo del trayecto, contando los bordes (salida y entrega) como límites:
  -- si no hubo NINGÚN punto, el hueco == duración de la ruta -> GPS mudo en ruta.
  round((
    select max(gap_s)/60.0
    from (
      select extract(epoch from (t - lag(t) over (order by t))) as gap_s
      from (
        select r.delivering_at as t
        union all
        select dl.created_at from delivery_locations dl, params p
          where dl.driver_id = p.manuel
            and dl.created_at between r.delivering_at and r.delivered_at
        union all
        select r.delivered_at
      ) s
    ) d
  )::numeric, 1)                                                        as hueco_max_min
from runs r, params p
where r.metros_destino >= p.metros_min
order by r.delivering_at;

-- =====================================================================================
-- LECTURA DEL RESULTADO (por fila / por ruta):
--
--   ✅ RESUELTO PARA MANUEL  -> puntos_gps alto y hueco_max_min chico (≲ 3 min).
--      El GPS logueó toda la ruta con la config que puso Nico -> la causa ERA config
--      faltante (power-manager del TCL no aplicado por el wizard) -> Gate 3 cerrado
--      también para Manuel. Se puede avanzar con confianza al auto-entregado.
--
--   ❌ SIGUE MURIENDO EN RUTA -> puntos_gps = 0 (o muy bajo) y hueco_max_min ≈ duracion_min.
--      Aun con los 3 permisos en verde el equipo lo mata -> es el TCL T506A (power-manager
--      que el wizard no alcanza). Se DOCUMENTA como pendiente del equipo y se AVANZA igual:
--      Fernando (Samsung A03, 91 min / 0 huecos) prueba que el sistema funciona en teléfonos
--      bien soportados. NO frenar el producto por un cacharro. Opciones: cambiar el equipo de
--      Manuel, o (recién si aparece en varios equipos) evaluar preventSuspend/heartbeat.
--
--   ⚠️ AMBIGUO -> 1 sola ruta corta o destino cerca del local: esperar otra ruta más larga.
-- =====================================================================================

-- ---------------------------------------------------------------------------------------
-- COMPLEMENTO: huecos GPS crudos de Manuel del día (sirve para ver dormidas fuera de ruta).
-- ---------------------------------------------------------------------------------------
-- with pts as (
--   select created_at, lag(created_at) over (order by created_at) as prev
--   from delivery_locations
--   where driver_id = 'fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4'
--     and (created_at at time zone 'America/Argentina/Buenos_Aires')::date
--         = (now() at time zone 'America/Argentina/Buenos_Aires')::date
-- )
-- select to_char(prev        at time zone 'America/Argentina/Buenos_Aires','HH24:MI:SS') as antes,
--        to_char(created_at  at time zone 'America/Argentina/Buenos_Aires','HH24:MI:SS') as despues,
--        round(extract(epoch from (created_at - prev))/60.0,1) as gap_min
-- from pts
-- where extract(epoch from (created_at - prev)) > 300
-- order by created_at;
