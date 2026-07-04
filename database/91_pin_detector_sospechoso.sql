-- =====================================================================================
-- 91_pin_detector_sospechoso.sql
-- DETECTOR DE PIN SOSPECHOSO — spec aprobada en docs/DETECTOR-PIN-SOSPECHOSO.md
-- (gate quíntuple del 3-jul cumplido + dale de Nico 4-jul).
--
-- Detecta pedidos delivery entregados cuya PARADA REAL del cadete (cluster de detención
-- en delivery_locations) quedó lejos del pin geocodeado → lista read-only para que el
-- encargado corrija con el flujo de pin manual YA existente (correct_delivery_pin +
-- edge geocode set_manual). NADA corre en el flujo del cadete; la vista se consulta
-- solo cuando el panel abre el tab Inteligencia.
--
-- 2 componentes:
--   1) business_config.pin_detector (jsonb) — parámetros calibrables SIN migración
--      (mismo patrón que autodeliver). Default:
--        umbral_m 300        → distancia parada-real→pin para marcar sospechoso
--        ventana_dias 14     → mirar entregados de los últimos N días
--        cluster_min_pts 3   → fixes mínimos para que una detención cuente como parada
--        cluster_min_s 60    → permanencia mínima de la parada
--        acc_max_m 50        → precisión GPS máxima aceptada por fix
--        local_excl_m 150    → NUEVO vs spec: cluster a menos de esto del LOCAL se excluye.
--                              Razón (dry-run 4-jul sobre 14 días reales): 31 de 43
--                              candidatos tenían la "parada real" a <50m del local =
--                              marca tardía (el cadete marca Entregado al volver), no
--                              pin corrido. Sin este filtro la lista es 75% ruido.
--   2) Vista v_pines_sospechosos (security_invoker, read-only):
--      señal  = cluster de detención más cercano en el tiempo a delivered_at (±10 min)
--               a más de umbral_m del pin. Cluster = islas de fixes consecutivos
--               (corte al saltar >40m entre fixes o gap >120s) con >=cluster_min_pts
--               y >=cluster_min_s, accuracy <=acc_max_m.
--      filtros anti-falso-positivo (spec + local):
--        F1 cluster requerido (fix suelto post-gap no forma cluster; GPS mudo = sin fila)
--        F2 would_deliver/auto_delivered en delivery_events → llegó al pin → excluido
--        F3 GPS mudo ±10min → sin cluster → excluido (mismo mecanismo que F1)
--        F4 tandas: cluster a <100m del pin de OTRO pedido del driver entregado ±3min → excluido
--        F5 dedup por dirección normalizada: una fila por dirección con veces/peor
--           distancia/último pedido; ya corregida (manual_pin más nuevo que el último
--           pedido, por pedido o por cache) → desaparece sola; reincidencia post-manual_pin
--           → badge ya_corregida=true ("cliente que recibe en otro lado, no re-corregir a ciegas")
--        F6 local: cluster a <local_excl_m del centro de zonas del negocio → marca tardía → excluido
--      El pedido corregido a mano (orders.delivery_geocode_source='manual_pin') nunca
--      se lista: la verdad de campo humana no es sospechosa.
--
-- LOCAL del negocio: centro del círculo de menor radio en delivery_zones (normalizado
-- al local el 3-jul). business_config.location está NULL hoy → no se usa.
-- NO toca: auto-entregado, notify_only, cron mediodía, evaluador, triggers. Solo lectura.
-- =====================================================================================

-- ── 1) Config calibrable (la columna se crea UNA vez; después se ajusta con UPDATE) ──
alter table public.business_config add column if not exists pin_detector jsonb
  not null default '{"umbral_m":300,"ventana_dias":14,"cluster_min_pts":3,"cluster_min_s":60,"acc_max_m":50,"local_excl_m":150}'::jsonb;

-- ── 2) Vista read-only ────────────────────────────────────────────────────────────────
create or replace view public.v_pines_sospechosos
with (security_invoker = on) as
with base as (
  select o.id, o.order_number, o.business_id, o.driver_id, o.delivery_address,
         o.delivery_lat::float8 as pin_lat, o.delivery_lng::float8 as pin_lng, o.delivered_at,
         lower(regexp_replace(trim(o.delivery_address), '\s+', ' ', 'g')) as addr_key,
         coalesce((bc.pin_detector->>'umbral_m')::float8, 300)      as umbral_m,
         coalesce((bc.pin_detector->>'cluster_min_pts')::int, 3)    as cluster_min_pts,
         coalesce((bc.pin_detector->>'cluster_min_s')::int, 60)     as cluster_min_s,
         coalesce((bc.pin_detector->>'acc_max_m')::float8, 50)      as acc_max_m,
         coalesce((bc.pin_detector->>'local_excl_m')::float8, 150)  as local_excl_m
  from orders o
  left join business_config bc on bc.id = o.business_id
  where o.delivery_type = 'delivery'
    and o.delivered_at is not null
    and o.delivery_lat is not null and o.delivery_lng is not null
    and o.driver_id is not null
    and o.delivery_address is not null and length(trim(o.delivery_address)) > 2
    and o.status <> 'cancelled'
    and o.delivery_geocode_source is distinct from 'manual_pin'  -- verdad de campo humana no se re-acusa
    and o.delivered_at >= now() - make_interval(days => coalesce((bc.pin_detector->>'ventana_dias')::int, 14))
),
con_local as (
  -- LOCAL = centro del círculo de menor radio del negocio (Zona 0/1). Si el negocio no
  -- tiene zonas circulares, local_lat queda NULL y el filtro F6 no aplica (fail-open).
  select b.*, loc.local_lat, loc.local_lng
  from base b
  left join lateral (
    select ((z.polygon->'center')->0)::text::float8 as local_lat,
           ((z.polygon->'center')->1)::text::float8 as local_lng
    from delivery_zones z
    where z.is_active = true and z.polygon->>'type' = 'circle'
      and (z.business_id = b.business_id or b.business_id is null)
    order by (z.polygon->>'radius')::float8 asc
    limit 1
  ) loc on true
),
sin_would as (
  -- F2: el evaluador vio al cadete llegar al pin → nada que corregir.
  select b.* from con_local b
  where not exists (
    select 1 from delivery_events de
    where de.order_id = b.id and de.event_type in ('would_deliver','auto_delivered')
  )
),
con_cluster as (
  -- Parada real: cluster de detención más cercano en el tiempo a la marca (±10 min).
  select b.*, cl.stop_lat, cl.stop_lng, cl.stop_pts, cl.stop_span_s,
         fn_haversine_m(cl.stop_lat, cl.stop_lng, b.pin_lat, b.pin_lng) as dist_m
  from sin_would b
  cross join lateral (
    with pts as (
      select dl.latitude::float8 as lat, dl.longitude::float8 as lng, dl.created_at
      from delivery_locations dl
      where dl.driver_id = b.driver_id
        and dl.created_at between b.delivered_at - interval '10 minutes'
                              and b.delivered_at + interval '10 minutes'
        and coalesce(dl.accuracy, 99999) <= b.acc_max_m
    ),
    marcado as (
      -- corte de isla: salto >40m entre fixes consecutivos (se movió) o gap >120s (GPS mudo)
      select p.*,
        case when lag(p.created_at) over w is null then 1
             when extract(epoch from p.created_at - lag(p.created_at) over w) > 120 then 1
             when fn_haversine_m(p.lat, p.lng, lag(p.lat) over w, lag(p.lng) over w) > 40 then 1
             else 0 end as corte
      from pts p
      window w as (order by p.created_at)
    ),
    islas as (
      select m.*, sum(m.corte) over (order by m.created_at rows unbounded preceding) as isla
      from marcado m
    ),
    clusters as (
      select avg(lat) as stop_lat, avg(lng) as stop_lng, count(*)::int as stop_pts,
             extract(epoch from max(created_at) - min(created_at))::int as stop_span_s,
             min(created_at) as t0, max(created_at) as t1
      from islas
      group by isla
      having count(*) >= b.cluster_min_pts
         and extract(epoch from max(created_at) - min(created_at)) >= b.cluster_min_s
    )
    select * from clusters c
    order by least(abs(extract(epoch from c.t0 - b.delivered_at)),
                   abs(extract(epoch from c.t1 - b.delivered_at)))
    limit 1
  ) cl
),
sospechosos as (
  select c.* from con_cluster c
  where c.dist_m > c.umbral_m
    -- F6: parada = el local → marca tardía, no pin corrido (31/43 del dry-run 4-jul)
    and (c.local_lat is null
         or fn_haversine_m(c.stop_lat, c.stop_lng, c.local_lat, c.local_lng) > c.local_excl_m)
    -- F4: la parada era la entrega de OTRO pedido de la tanda (±3 min, <100m de su pin)
    and not exists (
      select 1 from orders o2
      where o2.driver_id = c.driver_id and o2.id <> c.id
        and o2.delivery_type = 'delivery'
        and o2.delivered_at between c.delivered_at - interval '3 minutes'
                                and c.delivered_at + interval '3 minutes'
        and o2.delivery_lat is not null
        and fn_haversine_m(c.stop_lat, c.stop_lng, o2.delivery_lat::float8, o2.delivery_lng::float8) < 100
    )
),
con_manual as (
  -- F5: cruce con geocode_cache manual_pin por dirección (el set_manual del panel guarda
  -- original_address = delivery_address del pedido corregido).
  select s.*, mp.manual_ts
  from sospechosos s
  left join lateral (
    select max(gc.updated_at) as manual_ts
    from geocode_cache gc
    where gc.source = 'manual_pin'
      and lower(regexp_replace(trim(gc.original_address), '\s+', ' ', 'g')) = s.addr_key
  ) mp on true
)
select
  business_id,
  addr_key                                                        as address_key,
  (array_agg(delivery_address order by delivered_at desc))[1]     as direccion,
  count(*)::int                                                   as veces,
  round(max(dist_m))::int                                         as peor_dist_m,
  (array_agg(id           order by delivered_at desc))[1]         as last_order_id,
  (array_agg(order_number order by delivered_at desc))[1]         as last_order_number,
  (array_agg(driver_id    order by delivered_at desc))[1]         as last_driver_id,
  max(delivered_at)                                               as last_delivered_at,
  round((array_agg(dist_m   order by delivered_at desc))[1])::int as last_dist_m,
  (array_agg(pin_lat  order by delivered_at desc))[1]             as pin_lat,
  (array_agg(pin_lng  order by delivered_at desc))[1]             as pin_lng,
  (array_agg(stop_lat order by delivered_at desc))[1]             as stop_lat,
  (array_agg(stop_lng order by delivered_at desc))[1]             as stop_lng,
  coalesce(bool_or(manual_ts is not null and delivered_at > manual_ts), false) as ya_corregida
from con_manual
group by business_id, addr_key
-- dirección ya corregida DESPUÉS de su último pedido listado → desaparece sola
having max(delivered_at) > coalesce(max(manual_ts), '-infinity'::timestamptz)
order by veces desc, peor_dist_m desc;

grant select on public.v_pines_sospechosos to anon, authenticated;

-- Calibración sin migración (ejemplo):
--   UPDATE business_config SET pin_detector = pin_detector || '{"umbral_m":400}'::jsonb;
-- Rollback:
--   drop view if exists public.v_pines_sospechosos;
--   alter table public.business_config drop column if exists pin_detector;  (opcional, aditiva)
