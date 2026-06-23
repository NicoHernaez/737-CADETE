-- Migración 65 (Auto-entregado · FASE 3) — ENCHUFE + ACTIVACIÓN con guardrails
-- =============================================================================
-- Spec: docs/AUTOENTREGADO-GEOFENCE-SPEC.md · Fase 1: migración 64 · Calibración: Fase 2 (0% falsos).
-- Nico decidió ACTIVAR el auto-marca real (no notify_only) con umbrales D = 50/150/45, con la data
-- delante (0% falsos en 96 entregas reales, asociación punto→pedido limpia, filtro WiFi OK).
--
-- Esta migración: (1) re-crea fn_autodeliver_eval_order con 2 guards nuevos (no re-marcar lo que el
-- cadete DESHIZO + idempotencia de eventos dudoso/would_deliver/aviso), (2) trigger AFTER INSERT en
-- delivery_locations (fast path), (3) fn_autodeliver_sweep + pg_cron cada 2 min (red de seguridad +
-- aviso "no pude confirmar #X" para el caso GPS-mudo que cae en wait), (4) RPC autodeliver_undo para el
-- "Deshacer" del cadete (revierte + bloquea re-marca), (5) ACTIVA el flag del merchant 7Tres7.
--
-- Pausa instantánea sin tocar código: UPDATE business_config SET autodeliver = autodeliver||'{"enabled":false}'.
-- =============================================================================

-- ── 1. Núcleo con guards de Fase 3 (reemplaza la versión de la migración 64) ───────────────────
create or replace function fn_autodeliver_eval_order(
  p_order_id uuid, p_apply boolean default false, p_shadow boolean default false, p_cfg_override jsonb default '{}'::jsonb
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
  -- GUARD nuevo: si el cadete DESHIZO esta auto-marca, no volver a marcarla nunca.
  if exists (select 1 from delivery_events e where e.order_id = p_order_id and e.event_type = 'undone') then
    return jsonb_build_object('order_id',p_order_id,'decision','skipped','reason','undone_by_cadete'); end if;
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

  -- ACT — solo p_apply && !shadow. Loguea con idempotencia (1 evento por orden por tipo).
  if p_apply and not p_shadow then
    if v_arrived is not null and o.arrived_at is null then
      update orders set arrived_at = v_arrived where id=o.id and arrived_at is null;
    end if;

    if v_decision = 'auto_delivered' and v_enabled and not v_notify then
      v_zone := fn_detect_zone_for_business(o.dlat,o.dlng,o.business_id);
      update orders set status='delivered', delivered_at=v_exit_at,
             delivery_zone_id=coalesce(delivery_zone_id,v_zone)
        where id=o.id and delivered_at is null;
      get diagnostics v_updated = row_count;
      if v_updated > 0 then
        update staff set total_deliveries=coalesce(total_deliveries,0)+1 where id=o.driver_id;
        insert into delivery_events(order_id,driver_id,business_id,event_type,dist_to_dest_m,accuracy,arrived_at,dwell_s,gps_healthy,health_detail,decided_by,thresholds)
          values(o.id,o.driver_id,o.business_id,'auto_delivered',v_exit_dist,v_exit_acc,v_arrived,extract(epoch from (v_exit_at-v_arrived))::int,true,v_detail,'eval',v_detail->'thresholds');
      end if;
    elsif v_decision = 'auto_delivered' and v_enabled and v_notify then
      if not exists (select 1 from delivery_events e where e.order_id=o.id and e.event_type='would_deliver') then
        insert into delivery_events(order_id,driver_id,business_id,event_type,dist_to_dest_m,accuracy,arrived_at,dwell_s,gps_healthy,health_detail,decided_by,thresholds)
          values(o.id,o.driver_id,o.business_id,'would_deliver',v_exit_dist,v_exit_acc,v_arrived,extract(epoch from (v_exit_at-v_arrived))::int,true,v_detail,'eval',v_detail->'thresholds');
      end if;
    elsif v_decision = 'dudoso' and v_enabled then
      if not exists (select 1 from delivery_events e where e.order_id=o.id and e.event_type='dudoso') then
        insert into delivery_events(order_id,driver_id,business_id,event_type,dist_to_dest_m,accuracy,arrived_at,gps_healthy,health_detail,decided_by,thresholds)
          values(o.id,o.driver_id,o.business_id,'dudoso',v_exit_dist,v_exit_acc,v_arrived,false,v_detail,'eval',v_detail->'thresholds');
      end if;
    end if;
  end if;

  return jsonb_build_object('order_id',o.id,'decision',v_decision,'reason',v_reason) || v_detail;
end;
$$;

-- ── 2. Trigger fast-path: cada punto GPS evalúa los pedidos en camino de ese cadete ────────────
create or replace function trg_fn_autodeliver_on_location()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select id from orders
    where driver_id = new.driver_id and status='delivering' and delivered_at is null
      and delivery_type='delivery' and delivery_lat is not null
      and created_at >= now() - interval '18 hours'
  loop
    begin
      perform fn_autodeliver_eval_order(r.id, true, false);
    exception when others then null;   -- nunca romper la inserción del GPS
    end;
  end loop;
  return new;
exception when others then return new;
end; $$;

drop trigger if exists trg_autodeliver_on_location on delivery_locations;
create trigger trg_autodeliver_on_location
  after insert on delivery_locations
  for each row execute function trg_fn_autodeliver_on_location();

-- ── 3. Sweep (red de seguridad + aviso "no pude confirmar") ────────────────────────────────────
create or replace function fn_autodeliver_sweep()
returns integer language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; d jsonb;
begin
  for r in
    select o.id, o.driver_id, o.business_id
    from orders o
    where o.status='delivering' and o.delivered_at is null and o.delivery_type='delivery'
      and o.delivery_lat is not null
      and coalesce(o.delivering_at,o.confirmed_at,o.created_at) < now() - interval '20 minutes'
      and coalesce(o.delivering_at,o.confirmed_at,o.created_at) > now() - interval '18 hours'
      and (fn_autodeliver_config(o.business_id)->>'enabled')::boolean = true
  loop
    d := fn_autodeliver_eval_order(r.id, true, false);   -- por si un punto tardío cierra la entrega
    if (d->>'decision') = 'wait'
       and not exists (select 1 from delivery_events e where e.order_id=r.id and e.event_type='aviso_sin_confirmar') then
      insert into delivery_events(order_id,driver_id,business_id,event_type,health_detail,decided_by)
        values (r.id, r.driver_id, r.business_id, 'aviso_sin_confirmar', d, 'sweep');
      n := n + 1;
    end if;
  end loop;
  return n;
end; $$;

do $$ begin perform cron.unschedule('autodeliver-sweep'); exception when others then null; end $$;
select cron.schedule('autodeliver-sweep', '*/2 * * * *', $$select fn_autodeliver_sweep();$$);

-- ── 4. RPC "Deshacer" del cadete: revierte la auto-marca y la BLOQUEA (no re-marcar) ────────────
create or replace function autodeliver_undo(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o record;
begin
  select id, driver_id, business_id, status, delivered_at into o from orders where id = p_order_id;
  if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
  -- revertir a "en camino"
  update orders set status='delivering', delivered_at=null where id=p_order_id;
  -- descontar el contador si estaba sumado
  update staff set total_deliveries = greatest(coalesce(total_deliveries,1)-1, 0) where id = o.driver_id;
  -- registrar el undo → el eval no vuelve a auto-marcar este pedido (guard en fn_autodeliver_eval_order)
  insert into delivery_events(order_id,driver_id,business_id,event_type,decided_by)
    values (p_order_id, o.driver_id, o.business_id, 'undone', 'app_feedback');
  return jsonb_build_object('ok',true);
end; $$;
grant execute on function autodeliver_undo(uuid) to anon, authenticated;

-- ── 5. ACTIVAR el merchant 7Tres7 (única fila de business_config) ──────────────────────────────
update business_config
   set autodeliver = autodeliver || '{"enabled":true,"notify_only":false,"dwell_s":45}'::jsonb;
