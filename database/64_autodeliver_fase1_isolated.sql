-- Migración 64 (Auto-entregado · FASE 1) — Lógica server-side AISLADA (sin enchufar)
-- =============================================================================
-- Spec: docs/AUTOENTREGADO-GEOFENCE-SPEC.md
--
-- SUPERSEDE la migración 61 (Sprint 5.9), que era un ARCHIVO NUNCA APLICADO (verificado el
-- 2026-06-23: no existían sus funciones, columnas ni el trigger en la DB). Aquel diseño marcaba
-- delivered SIN criterio GPS-sano, sin log de eventos y sin flag por merchant. Esta migración lo
-- reemplaza con el diseño conservador acordado con Nico. NO aplicar la 61.
--
-- FASE 1 = lógica AISLADA: crea la tabla de log, el flag por merchant y la función de evaluación,
-- pero NO crea ningún trigger ni pg_cron. Nada corre solo. La función es:
--   - PURA por defecto (p_apply=false) → no escribe nada (sirve para shadow Fase 2 y tests).
--   - p_shadow=true → ignora el guard de estado y evalúa sobre el histórico (read-only siempre).
--   - p_apply=true → escribe delivery_events y, SOLO si enabled && !notify_only, marca delivered.
-- El enchufe (trigger + cron) y el flag en ON son Fases 3 (gate de Nico).
-- =============================================================================

-- ── 1. Tabla de log: delivery_events (nueva, append-only, NO toca tablas operativas) ──────────
create table if not exists delivery_events (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references orders(id) on delete cascade,
  driver_id      uuid references staff(id),
  business_id    uuid,
  event_type     text not null,   -- arrived | auto_delivered | would_deliver | dudoso | skipped | undone | cancelled_midway
  point_lat      numeric,
  point_lng      numeric,
  dist_to_dest_m numeric,
  accuracy       numeric,
  arrived_at     timestamptz,
  dwell_s        integer,
  gps_healthy    boolean,
  health_detail  jsonb,
  decided_by     text,            -- eval | trigger | sweep | app_feedback | shadow
  thresholds     jsonb,
  created_at     timestamptz not null default now()
);
create index if not exists idx_delivery_events_order   on delivery_events(order_id);
create index if not exists idx_delivery_events_created on delivery_events(created_at desc);
create index if not exists idx_delivery_events_type    on delivery_events(event_type);

alter table delivery_events enable row level security;
-- SELECT abierto (panel/reportes leen con anon, igual que order_driver_changes); INSERT solo
-- service_role / funciones security definer (no hay policy de insert → RLS lo bloquea para anon).
drop policy if exists delivery_events_select_all on delivery_events;
create policy delivery_events_select_all on delivery_events for select using (true);

-- ── 2. Flag por merchant en business_config (default OFF + conservador) ────────────────────────
alter table business_config
  add column if not exists autodeliver jsonb not null default '{
    "enabled": false,
    "notify_only": true,
    "enter_m": 50,
    "exit_m": 150,
    "dwell_s": 60,
    "acc_max_m": 100,
    "min_pts": 3,
    "max_gap_s": 180,
    "undo_window_s": 300
  }'::jsonb;

-- Config efectiva = defaults <- override del merchant (el merge deja ganar al override).
create or replace function fn_autodeliver_config(p_business uuid)
returns jsonb language sql stable as $$
  select '{"enabled":false,"notify_only":true,"enter_m":50,"exit_m":150,"dwell_s":60,"acc_max_m":100,"min_pts":3,"max_gap_s":180,"undo_window_s":300}'::jsonb
       || coalesce((select autodeliver from business_config where id = p_business), '{}'::jsonb)
$$;

-- ── 3. Helpers geométricos (reusados de la 61, idempotentes) ───────────────────────────────────
create or replace function fn_haversine_m(
  lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision
) returns double precision language sql immutable as $$
  select 6371000 * 2 * atan2(
    sqrt( sin(radians(lat2-lat1)/2)^2 + cos(radians(lat1))*cos(radians(lat2))*sin(radians(lng2-lng1)/2)^2 ),
    sqrt( 1 - ( sin(radians(lat2-lat1)/2)^2 + cos(radians(lat1))*cos(radians(lat2))*sin(radians(lng2-lng1)/2)^2 ) )
  )
$$;

create or replace function fn_detect_zone_for_business(
  p_lat double precision, p_lng double precision, p_business uuid
) returns uuid language sql stable as $$
  with circle_zones as (
    select id,
           (polygon->'center'->>0)::double precision as clat,
           (polygon->'center'->>1)::double precision as clng,
           (polygon->>'radius')::double precision     as radius
    from delivery_zones
    where is_active = true
      and (business_id = p_business or p_business is null)
      and polygon->>'type' = 'circle'
      and polygon->'center' is not null and polygon->>'radius' is not null
  )
  select coalesce(
    (select id from circle_zones where fn_haversine_m(p_lat,p_lng,clat,clng) <= radius order by radius asc limit 1),
    (select id from circle_zones order by radius desc limit 1)
  )
$$;

-- ── 4. Evaluación de UN pedido (núcleo de la regla + criterio GPS-sano) ─────────────────────────
-- Devuelve jsonb con la decisión y toda la evidencia. NO enchufada a nada.
--   p_apply  = false (default): PURA, no escribe (shadow / tests).
--   p_shadow = true: ignora el guard de estado y evalúa sobre el histórico (read-only siempre).
--   p_cfg_override: jsonb para probar umbrales distintos sin tocar business_config (shadow Fase 2).
create or replace function fn_autodeliver_eval_order(
  p_order_id uuid,
  p_apply boolean default false,
  p_shadow boolean default false,
  p_cfg_override jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o record; cfg jsonb;
  v_enabled boolean; v_notify boolean;
  enter_m numeric; exit_m numeric; dwell_s int; acc_max numeric; min_pts int; max_gap_s int;
  v_win_start timestamptz;
  v_arrived timestamptz; v_arr_acc numeric; v_arr_dist numeric;
  v_exit_at timestamptz; v_exit_acc numeric; v_exit_dist numeric;
  v_last_inside_dist numeric;
  v_pts int; v_max_gap numeric;
  v_health boolean := false; v_reason text := null;
  v_decision text := 'wait';
  v_zone uuid; v_updated int := 0;
  v_detail jsonb;
begin
  select id, business_id, driver_id, delivery_lat::float8 dlat, delivery_lng::float8 dlng,
         delivering_at, confirmed_at, created_at, delivered_at, status, delivery_type,
         delivery_zone_id, arrived_at
    into o
  from orders where id = p_order_id;

  if not found then return jsonb_build_object('order_id',p_order_id,'decision','skipped','reason','order_not_found'); end if;
  if not p_shadow and (o.delivered_at is not null or o.status <> 'delivering') then
    return jsonb_build_object('order_id',p_order_id,'decision','skipped','reason','not_delivering'); end if;
  if o.delivery_type <> 'delivery' or o.dlat is null or o.dlng is null then
    return jsonb_build_object('order_id',p_order_id,'decision','skipped','reason','no_destination'); end if;

  cfg       := fn_autodeliver_config(o.business_id) || coalesce(p_cfg_override, '{}'::jsonb);
  v_enabled := coalesce((cfg->>'enabled')::boolean, false);
  v_notify  := coalesce((cfg->>'notify_only')::boolean, true);
  enter_m   := (cfg->>'enter_m')::numeric;  exit_m  := (cfg->>'exit_m')::numeric;
  dwell_s   := (cfg->>'dwell_s')::int;      acc_max := (cfg->>'acc_max_m')::numeric;
  min_pts   := (cfg->>'min_pts')::int;      max_gap_s := (cfg->>'max_gap_s')::int;

  v_win_start := coalesce(o.delivering_at, o.confirmed_at, o.created_at);

  -- ARRIVED: primer punto <= enter_m del destino, accuracy ok, despues del inicio de ruta.
  select dl.created_at, dl.accuracy, fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng)
    into v_arrived, v_arr_acc, v_arr_dist
  from delivery_locations dl
  where dl.driver_id = o.driver_id and dl.created_at >= v_win_start
    and dl.accuracy is not null and dl.accuracy <= acc_max
    and fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng) <= enter_m
  order by dl.created_at asc limit 1;

  if v_arrived is null then
    v_decision := 'wait'; v_reason := 'no_arrival';
  else
    -- EXIT: primer punto > exit_m, accuracy ok, al menos dwell_s despues de arrived.
    select dl.created_at, dl.accuracy, fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng)
      into v_exit_at, v_exit_acc, v_exit_dist
    from delivery_locations dl
    where dl.driver_id = o.driver_id
      and dl.created_at >= v_arrived + make_interval(secs => dwell_s)
      and dl.accuracy is not null and dl.accuracy <= acc_max
      and fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng) > exit_m
    order by dl.created_at asc limit 1;

    if v_exit_at is null then
      v_decision := 'wait'; v_reason := 'no_exit_or_dwell';
    else
      -- CRITERIO GPS-SANO (S1..S5) sobre la ventana de entrega.
      select count(*) into v_pts from delivery_locations dl
        where dl.driver_id=o.driver_id and dl.created_at between v_arrived and v_exit_at;
      select coalesce(max(gap),0) into v_max_gap from (
        select extract(epoch from (created_at - lag(created_at) over (order by created_at))) gap
        from delivery_locations dl
        where dl.driver_id=o.driver_id and dl.created_at between v_win_start and v_exit_at
      ) g;
      select fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng) into v_last_inside_dist
        from delivery_locations dl
        where dl.driver_id=o.driver_id and dl.created_at >= v_arrived and dl.created_at < v_exit_at
        order by dl.created_at desc limit 1;

      v_health := true;
      if    v_pts < min_pts                                          then v_health:=false; v_reason:='S1_pocos_puntos';
      elsif v_max_gap > max_gap_s                                    then v_health:=false; v_reason:='S2_hueco_gps';
      elsif v_exit_acc > acc_max                                     then v_health:=false; v_reason:='S3_acc_salida';
      elsif v_arr_acc  > acc_max                                     then v_health:=false; v_reason:='S4_acc_llegada';
      elsif v_last_inside_dist is null or v_last_inside_dist > exit_m then v_health:=false; v_reason:='S5_sin_continuidad';
      end if;

      if v_health then v_decision:='auto_delivered'; v_reason:='ok';
      else v_decision:='dudoso'; end if;
    end if;
  end if;

  v_detail := jsonb_build_object(
    'enabled',v_enabled,'notify_only',v_notify,'shadow',p_shadow,
    'arrived_at',v_arrived,'arr_dist_m',round(v_arr_dist::numeric,1),'arr_acc',v_arr_acc,
    'exit_at',v_exit_at,'exit_dist_m',round(v_exit_dist::numeric,1),'exit_acc',v_exit_acc,
    'pts',v_pts,'max_gap_s',round(v_max_gap::numeric,0),'last_inside_dist_m',round(v_last_inside_dist::numeric,1),
    'gps_healthy',v_health,
    'thresholds',jsonb_build_object('enter_m',enter_m,'exit_m',exit_m,'dwell_s',dwell_s,'acc_max',acc_max,'min_pts',min_pts,'max_gap_s',max_gap_s)
  );

  -- ACT — solo si p_apply y NO shadow. Loguea SIEMPRE en delivery_events; marca delivered SOLO si
  -- enabled && !notify_only. notify_only → 'would_deliver' (aviso). disabled → 'skipped'.
  if p_apply and not p_shadow then
    if v_arrived is not null and o.arrived_at is null then
      update orders set arrived_at = v_arrived where id=o.id and arrived_at is null;
    end if;

    if v_decision = 'auto_delivered' then
      if v_enabled and not v_notify then
        v_zone := fn_detect_zone_for_business(o.dlat,o.dlng,o.business_id);
        update orders set status='delivered', delivered_at=v_exit_at,
               delivery_zone_id=coalesce(delivery_zone_id,v_zone)
          where id=o.id and delivered_at is null;
        get diagnostics v_updated = row_count;
        if v_updated > 0 then
          update staff set total_deliveries=coalesce(total_deliveries,0)+1 where id=o.driver_id;
        end if;
        insert into delivery_events(order_id,driver_id,business_id,event_type,dist_to_dest_m,accuracy,arrived_at,dwell_s,gps_healthy,health_detail,decided_by,thresholds)
          values(o.id,o.driver_id,o.business_id, case when v_updated>0 then 'auto_delivered' else 'skipped' end,
                 v_exit_dist,v_exit_acc,v_arrived,extract(epoch from (v_exit_at-v_arrived))::int,true,v_detail,'eval',v_detail->'thresholds');
      else
        insert into delivery_events(order_id,driver_id,business_id,event_type,dist_to_dest_m,accuracy,arrived_at,dwell_s,gps_healthy,health_detail,decided_by,thresholds)
          values(o.id,o.driver_id,o.business_id, case when v_enabled then 'would_deliver' else 'skipped' end,
                 v_exit_dist,v_exit_acc,v_arrived,extract(epoch from (v_exit_at-v_arrived))::int,true,v_detail,'eval',v_detail->'thresholds');
      end if;
    elsif v_decision = 'dudoso' then
      insert into delivery_events(order_id,driver_id,business_id,event_type,dist_to_dest_m,accuracy,arrived_at,gps_healthy,health_detail,decided_by,thresholds)
        values(o.id,o.driver_id,o.business_id,'dudoso',v_exit_dist,v_exit_acc,v_arrived,false,v_detail,'eval',v_detail->'thresholds');
    end if;
  end if;

  return jsonb_build_object('order_id',o.id,'decision',v_decision,'reason',v_reason) || v_detail;
end;
$$;

-- NO se crea trigger ni pg_cron en esta fase. La función queda dormida, invocable a mano para
-- shadow (Fase 2) y tests. Rollback de esta migración:
--   drop function if exists fn_autodeliver_eval_order(uuid,boolean,boolean,jsonb);
--   drop function if exists fn_autodeliver_config(uuid);
--   alter table business_config drop column if exists autodeliver;
--   drop table if exists delivery_events;
--   (fn_haversine_m / fn_detect_zone_for_business se dejan: son reutilizables e inocuas)
