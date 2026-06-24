-- =====================================================================================
-- 74_autodeliver_age_guard_12h.sql
-- Tanda 1 · Paso 4.1 del fix del auto-entregado (ver docs/AUTODELIVER-BUSINESSID-FIX.md).
--
-- Endurece el filtro de edad de 18h -> 12h en los TRES puntos, + agrega un guard de edad
-- AUTORITATIVO dentro del eval (defensa en profundidad):
--   1) trigger trg_fn_autodeliver_on_location: created_at >= now()-12h (pre-filtro)
--   2) fn_autodeliver_sweep: win_start > now()-12h (pre-filtro)
--   3) fn_autodeliver_eval_order: si win_start < now()-12h -> skipped/order_too_old, ANTES de
--      tocar nada. Así ni una llamada directa evalúa basura histórica (los 35 backfilleados
--      incluidos: #2707 de hace 12 días, pending de febrero, etc.).
--
-- N=12h confirmado por Nico: una entrega real cierra en <1h; 12h cubre una franja mediodía/noche
-- entera con margen. Más ajustado que las 18h previas.
--
-- IMPORTANTE: el guard NO aplica en shadow (p_shadow=true) -> el harness de calibración Fase 2
-- evalúa data histórica a propósito y debe seguir funcionando.
-- =====================================================================================

-- ── 1) EVAL con guard de edad (resto idéntico a 65/64) ───────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_autodeliver_eval_order(p_order_id uuid, p_apply boolean DEFAULT false, p_shadow boolean DEFAULT false, p_cfg_override jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if exists (select 1 from delivery_events e where e.order_id = p_order_id and e.event_type = 'undone') then
    return jsonb_build_object('order_id',p_order_id,'decision','skipped','reason','undone_by_cadete'); end if;
  if not p_shadow and (o.delivered_at is not null or o.status <> 'delivering') then
    return jsonb_build_object('order_id',p_order_id,'decision','skipped','reason','not_delivering'); end if;
  if o.delivery_type <> 'delivery' or o.dlat is null or o.dlng is null then
    return jsonb_build_object('order_id',p_order_id,'decision','skipped','reason','no_destination'); end if;

  -- GUARD DE EDAD (paso 4.1): en vivo, no evaluar pedidos viejos (basura histórica / backfill).
  -- En shadow se permite (análisis histórico intencional de Fase 2).
  if not p_shadow
     and coalesce(o.delivering_at, o.confirmed_at, o.created_at) < now() - interval '12 hours' then
    return jsonb_build_object('order_id',p_order_id,'decision','skipped','reason','order_too_old');
  end if;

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
$function$;

-- ── 2) TRIGGER: pre-filtro 18h -> 12h ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.trg_fn_autodeliver_on_location()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record;
begin
  for r in
    select id from orders
    where driver_id = new.driver_id and status='delivering' and delivered_at is null
      and delivery_type='delivery' and delivery_lat is not null
      and created_at >= now() - interval '12 hours'
  loop
    begin
      perform fn_autodeliver_eval_order(r.id, true, false);
    exception when others then null;
    end;
  end loop;
  return new;
exception when others then return new;
end; $function$;

-- ── 3) SWEEP: pre-filtro 18h -> 12h ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_autodeliver_sweep()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0; d jsonb;
begin
  for r in
    select o.id, o.driver_id, o.business_id
    from orders o
    where o.status='delivering' and o.delivered_at is null and o.delivery_type='delivery'
      and o.delivery_lat is not null
      and coalesce(o.delivering_at,o.confirmed_at,o.created_at) < now() - interval '20 minutes'
      and coalesce(o.delivering_at,o.confirmed_at,o.created_at) > now() - interval '12 hours'
      and (fn_autodeliver_config(o.business_id)->>'enabled')::boolean = true
  loop
    d := fn_autodeliver_eval_order(r.id, true, false);
    if (d->>'decision') = 'wait'
       and not exists (select 1 from delivery_events e where e.order_id=r.id and e.event_type='aviso_sin_confirmar') then
      insert into delivery_events(order_id,driver_id,business_id,event_type,health_detail,decided_by)
        values (r.id, r.driver_id, r.business_id, 'aviso_sin_confirmar', d, 'sweep');
      n := n + 1;
    end if;
  end loop;
  return n;
end; $function$;
