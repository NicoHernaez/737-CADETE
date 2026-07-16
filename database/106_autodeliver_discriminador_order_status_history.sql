-- 106_autodeliver_discriminador_order_status_history.sql
-- =====================================================================
-- FIX DEL PUNTO CIEGO (informe debut auto-entregado, 16-jul-2026)
--
-- Problema: order_status_history NO distingue auto-entregado de manual.
-- El trigger fn_track_order_status_history usa una heurística
-- (status='delivered' AND driver_id IS NOT NULL -> 'cadete'), así que
-- cuando el MOTOR (fn_autodeliver_eval_order) marca delivered, queda
-- registrado como changed_by='cadete', idéntico a una marca a mano del
-- cadete. El único discriminador hoy es la fila en delivery_events.
--
-- GATE (por qué es ADITIVO y no cambio de valor):
--   - Ningún view/matview lee order_status_history.changed_by.
--   - Las funciones que mencionan changed_by (aceptar_pase,
--     dispatch_orders_batch, set_business_profile, fn_audit_order_driver_changes)
--     ESCRIBEN su propio changed_by en OTRAS tablas de auditoría; NINGUNA
--     filtra order_status_history.changed_by='cadete'.
--   - En el repo 737-CADETE ningún JS/TS/HTML lee order_status_history.
--   - NO se pudo auditar Caja/Online/Admin/Mozo (repos fuera de este cwd),
--     por eso NO cambiamos el VALOR 'cadete' (evita romper una eventual UI
--     de timeline que lea ese valor). En su lugar, agregamos una key
--     ADITIVA en notes: {"auto": true, "actor": "autodeliver"}.
--     changed_by queda EXACTAMENTE igual ('cadete') -> cero lectores rotos.
--
-- Mecanismo: el motor setea un GUC transaccional local
--   set_config('cadete.autodeliver','true', true)  (is_local=true)
-- justo antes del UPDATE ... SET status='delivered'. El trigger lo lee con
-- current_setting('cadete.autodeliver', true) y, si está, estampa la key.
-- El GUC es transaction-local: se autolimpia al terminar la transacción y
-- nunca contamina marcas manuales (que corren en otra transacción sin el GUC).
-- Patrón ya usado en este codebase: 'cadete.pin_manual' (correct_delivery_pin).
--
-- Discriminá auto en adelante con:
--   SELECT * FROM order_status_history
--   WHERE status='delivered' AND (notes::jsonb->>'auto')='true';
-- =====================================================================

-- 1) Trigger: estampa la key aditiva cuando el GUC del motor está presente.
CREATE OR REPLACE FUNCTION public.fn_track_order_status_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_changed_by text;
  v_notes text;
  v_notes_json jsonb;
BEGIN
  -- Caso 1: pedido recién creado → primer registro
  IF TG_OP = 'INSERT' THEN
    v_changed_by := COALESCE(NEW.source, 'unknown');
    v_notes := jsonb_build_object(
      'event', 'created',
      'source', NEW.source,
      'table_id', NEW.table_id,
      'driver_id', NEW.driver_id,
      'assigned_to', NEW.assigned_to
    )::text;
    INSERT INTO order_status_history (order_id, status, changed_by, notes)
    VALUES (NEW.id, NEW.status, v_changed_by, v_notes);
    RETURN NEW;
  END IF;

  -- Caso 2: cambio de status. Solo registra si efectivamente cambió.
  IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    -- Heurística de actor: si terminó en delivered con driver_id
    -- asignado, fue el cadete. Resto de transiciones las suele
    -- disparar Caja desde la UI (confirmar, preparar, cancelar,
    -- enviar). MercadoPago webhook confirma vía edge function pero
    -- no toca status (solo payment_status), no genera ruido acá.
    v_changed_by := CASE
      WHEN NEW.status = 'delivered' AND NEW.driver_id IS NOT NULL THEN 'cadete'
      ELSE 'caja'
    END;
    v_notes_json := jsonb_build_object(
      'event', 'status_change',
      'from', OLD.status,
      'to', NEW.status,
      'driver_id', NEW.driver_id,
      'assigned_to', NEW.assigned_to,
      'table_id', NEW.table_id
    );
    -- mig 106 (ADITIVO): si el motor de auto-entregado marcó este delivered,
    -- dejó el GUC transaccional. Estampamos la marca en notes SIN tocar
    -- changed_by (sigue 'cadete') para no romper ningún lector.
    IF NEW.status = 'delivered'
       AND COALESCE(current_setting('cadete.autodeliver', true), '') = 'true' THEN
      v_notes_json := v_notes_json || jsonb_build_object('auto', true, 'actor', 'autodeliver');
    END IF;
    v_notes := v_notes_json::text;
    INSERT INTO order_status_history (order_id, status, changed_by, notes)
    VALUES (NEW.id, NEW.status, v_changed_by, v_notes);
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$function$;

-- 2) Motor: setea el GUC transaccional justo antes de marcar delivered.
--    (Única línea nueva vs. estado previo; el resto es idéntico.)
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
      -- mig 106: marca transaccional para que fn_track_order_status_history
      -- estampe notes.auto=true. is_local=true -> se autolimpia al fin de la tx.
      perform set_config('cadete.autodeliver', 'true', true);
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
