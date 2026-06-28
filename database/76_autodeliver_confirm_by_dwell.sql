-- =====================================================================================
-- 76_autodeliver_confirm_by_dwell.sql
-- FIX DE RAÍZ (no parche) — Causa #3 de los informes 24/25/26-jun:
--   "Ciclo enter→dwell→exit incompleto". El would_deliver/auto_delivered EXIGE que el cadete
--   SALGA del radio (>exit_m). Si el operador marca entregado a mano antes de que se aleje, o el
--   cadete se queda clavado en la puerta, el eval se frena en 'no_exit_or_dwell' y nunca confirma
--   — aunque haya estado parado encima del destino. Casos perdidos: #3340 (26-jun), #3259 y #3263
--   (24-jun). Es el bucket recuperable más grande de los 3 informes.
--
-- SOLUCIÓN: agregar un 2º camino de confirmación POR PERMANENCIA SOLA (dwell-only), que NO exige
-- la salida. Si el cadete estuvo DENTRO del radio (≤enter_m, acc sana) durante ≥ dwell_alone_s,
-- con ≥ min_pts puntos y sin huecos GPS > max_gap_s → llegó y se quedó = entregó.
--
-- CONSERVADOR (mantener 0% falsos positivos, igual que la calibración de Fase 2):
--   * dwell_alone_s default = 60 s — elegido por SHADOW (capeado en delivered_at): 120 recupera 1, 60 recupera
--     6x, ambos 0 FP en era nativa. Más exigente que el dwell_s=45 del camino con salida; un drive-by no acumula
--     1 min PARADO dentro de 50 m, una entrega real sí.
--   * El camino con salida (enter→dwell→EXIT) sigue siendo el PRIMARIO y más fuerte. El dwell-only
--     es fallback: solo corre si NO hubo salida.
--   * Reusa los mismos chequeos de salud (pts, hueco, acc de llegada). No relaja accuracy.
--
-- TELEMETRÍA: el evento queda con health_detail.confirm_path = 'exit' | 'dwell_only', + inside_pts
-- y dwell_span_s, para poder medir en análisis cuántas confirmaciones extra aporta este camino y
-- auditarlas contra la entrega manual del operador.
--
-- SEGURIDAD DE DESPLIEGUE: business_config sigue en notify_only:true → esta migración SOLO agrega
-- eventos 'would_deliver' (log), NO marca pedidos. Se observa en vivo antes de activar.
--
-- NO toca: trigger trg_autodeliver_on_location, sweep, RPC undo, guards (undone / not_delivering /
-- no_destination / age 12h). Solo reemplaza fn_autodeliver_eval_order conservando todo lo de la 74.
-- =====================================================================================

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
  dwell_alone_s int;
  v_win_start timestamptz;
  v_arrived timestamptz; v_arr_acc numeric; v_arr_dist numeric;
  v_exit_at timestamptz; v_exit_acc numeric; v_exit_dist numeric;
  v_last_inside_dist numeric;
  v_pts int; v_max_gap numeric;
  -- dwell-only (camino nuevo)
  v_inside_last_at timestamptz; v_inside_last_acc numeric; v_inside_last_dist numeric;
  v_inside_pts int; v_dwell_span numeric;
  v_confirm_path text := null;
  v_health boolean := false; v_reason text := null;
  v_decision text := 'wait';
  v_zone uuid; v_updated int := 0;
  -- timestamp y métricas efectivas de la confirmación (varían según el camino)
  v_deliver_at timestamptz; v_eff_dist numeric; v_eff_acc numeric; v_eff_dwell int;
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

  -- GUARD DE EDAD (mig 74): en vivo, no evaluar pedidos viejos (basura histórica / backfill).
  if not p_shadow
     and coalesce(o.delivering_at, o.confirmed_at, o.created_at) < now() - interval '12 hours' then
    return jsonb_build_object('order_id',p_order_id,'decision','skipped','reason','order_too_old');
  end if;

  cfg          := fn_autodeliver_config(o.business_id) || coalesce(p_cfg_override, '{}'::jsonb);
  v_enabled    := coalesce((cfg->>'enabled')::boolean, false);
  v_notify     := coalesce((cfg->>'notify_only')::boolean, true);
  enter_m      := (cfg->>'enter_m')::numeric;  exit_m  := (cfg->>'exit_m')::numeric;
  dwell_s      := (cfg->>'dwell_s')::int;      acc_max := (cfg->>'acc_max_m')::numeric;
  min_pts      := (cfg->>'min_pts')::int;      max_gap_s := (cfg->>'max_gap_s')::int;
  dwell_alone_s:= coalesce((cfg->>'dwell_alone_s')::int, 60);   -- nuevo, default 60 s (shadow: 6x cobertura vs 120, 0 FP)

  v_win_start := coalesce(o.delivering_at, o.confirmed_at, o.created_at);

  -- LLEGADA: primer fix dentro del radio con accuracy sana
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
    -- ── CAMINO A (primario): enter → dwell → SALIDA (>exit_m) ──────────────────────────────
    select dl.created_at, dl.accuracy, fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng)
      into v_exit_at, v_exit_acc, v_exit_dist
    from delivery_locations dl
    where dl.driver_id = o.driver_id
      and dl.created_at >= v_arrived + make_interval(secs => dwell_s)
      and dl.accuracy is not null and dl.accuracy <= acc_max
      and fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng) > exit_m
    order by dl.created_at asc limit 1;

    if v_exit_at is not null then
      -- métricas/salud del ciclo completo (idéntico a 74)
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

      if v_health then
        v_decision:='auto_delivered'; v_reason:='ok'; v_confirm_path:='exit';
        v_deliver_at := v_exit_at; v_eff_dist := v_exit_dist; v_eff_acc := v_exit_acc;
        v_eff_dwell := extract(epoch from (v_exit_at - v_arrived))::int;
      else
        v_decision:='dudoso';
      end if;

    else
      -- ── CAMINO B (nuevo, fallback): PERMANENCIA SOLA, sin exigir salida ───────────────────
      -- Último fix dentro del radio (acc sana) desde la llegada.
      select dl.created_at, dl.accuracy, fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng)
        into v_inside_last_at, v_inside_last_acc, v_inside_last_dist
      from delivery_locations dl
      where dl.driver_id=o.driver_id and dl.created_at >= v_arrived
        and dl.accuracy is not null and dl.accuracy <= acc_max
        and fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng) <= enter_m
      order by dl.created_at desc limit 1;

      -- Puntos dentro del radio (acc sana) entre llegada y último-adentro.
      select count(*) into v_inside_pts from delivery_locations dl
        where dl.driver_id=o.driver_id and dl.created_at between v_arrived and v_inside_last_at
          and dl.accuracy is not null and dl.accuracy <= acc_max
          and fn_haversine_m(dl.latitude,dl.longitude,o.dlat,o.dlng) <= enter_m;

      -- Hueco GPS máximo en la ventana de presencia.
      select coalesce(max(gap),0) into v_max_gap from (
        select extract(epoch from (created_at - lag(created_at) over (order by created_at))) gap
        from delivery_locations dl
        where dl.driver_id=o.driver_id and dl.created_at between v_win_start and v_inside_last_at
      ) g;

      v_dwell_span := coalesce(extract(epoch from (v_inside_last_at - v_arrived)), 0);

      if v_dwell_span >= dwell_alone_s
         and v_inside_pts >= min_pts
         and v_max_gap <= max_gap_s
         and v_arr_acc <= acc_max then
        v_health := true;
        v_decision := 'auto_delivered'; v_reason := 'ok_dwell_only'; v_confirm_path := 'dwell_only';
        v_pts := v_inside_pts;
        v_deliver_at := v_inside_last_at; v_eff_dist := v_inside_last_dist; v_eff_acc := v_inside_last_acc;
        v_eff_dwell := v_dwell_span::int;
      else
        -- No alcanzó la permanencia → sigue esperando (sweep emitirá aviso si pasa el tiempo).
        v_decision := 'wait'; v_reason := 'no_exit_or_dwell';
      end if;
    end if;
  end if;

  v_detail := jsonb_build_object(
    'enabled',v_enabled,'notify_only',v_notify,'shadow',p_shadow,
    'arrived_at',v_arrived,'arr_dist_m',round(v_arr_dist::numeric,1),'arr_acc',v_arr_acc,
    'exit_at',v_exit_at,'exit_dist_m',round(v_exit_dist::numeric,1),'exit_acc',v_exit_acc,
    'pts',v_pts,'max_gap_s',round(v_max_gap::numeric,0),'last_inside_dist_m',round(v_last_inside_dist::numeric,1),
    'gps_healthy',v_health,'reason',v_reason,
    'confirm_path',v_confirm_path,
    'inside_pts',v_inside_pts,'dwell_span_s',round(v_dwell_span::numeric,0),
    'thresholds',jsonb_build_object('enter_m',enter_m,'exit_m',exit_m,'dwell_s',dwell_s,'acc_max',acc_max,'min_pts',min_pts,'max_gap_s',max_gap_s,'dwell_alone_s',dwell_alone_s)
  );

  if p_apply and not p_shadow then
    if v_arrived is not null and o.arrived_at is null then
      update orders set arrived_at = v_arrived where id=o.id and arrived_at is null;
    end if;

    if v_decision = 'auto_delivered' and v_enabled and not v_notify then
      v_zone := fn_detect_zone_for_business(o.dlat,o.dlng,o.business_id);
      update orders set status='delivered', delivered_at=v_deliver_at,
             delivery_zone_id=coalesce(delivery_zone_id,v_zone)
        where id=o.id and delivered_at is null;
      get diagnostics v_updated = row_count;
      if v_updated > 0 then
        update staff set total_deliveries=coalesce(total_deliveries,0)+1 where id=o.driver_id;
        insert into delivery_events(order_id,driver_id,business_id,event_type,dist_to_dest_m,accuracy,arrived_at,dwell_s,gps_healthy,health_detail,decided_by,thresholds)
          values(o.id,o.driver_id,o.business_id,'auto_delivered',v_eff_dist,v_eff_acc,v_arrived,v_eff_dwell,true,v_detail,'eval',v_detail->'thresholds');
      end if;
    elsif v_decision = 'auto_delivered' and v_enabled and v_notify then
      if not exists (select 1 from delivery_events e where e.order_id=o.id and e.event_type='would_deliver') then
        insert into delivery_events(order_id,driver_id,business_id,event_type,dist_to_dest_m,accuracy,arrived_at,dwell_s,gps_healthy,health_detail,decided_by,thresholds)
          values(o.id,o.driver_id,o.business_id,'would_deliver',v_eff_dist,v_eff_acc,v_arrived,v_eff_dwell,true,v_detail,'eval',v_detail->'thresholds');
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

-- Rollback: re-aplicar la migración 74 (restaura la versión sin el camino dwell-only).
-- Pausa instantánea del auto-entregado entero: UPDATE business_config SET autodeliver = autodeliver||'{"enabled":false}'.
-- Tunear el umbral del camino nuevo: UPDATE business_config SET autodeliver = autodeliver||'{"dwell_alone_s":90}'.
