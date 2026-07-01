-- ============================================================================
-- SMOKE migración 79 — 7 casos, transacción con ROLLBACK (cero rastro).
-- Correr DESPUÉS de aplicar la 79. Usa un pedido REAL existente con
-- delivery_geocode_source = NULL (ej. #3495) como banco de pruebas; todo se revierte.
-- Cada caso se captura por ventana de tiempo (clock_timestamp) para no mezclar con
-- las updates de preparación.
-- ============================================================================
BEGIN;

CREATE TEMP TABLE _smoke (orden int, caso text, n_filas int, filas jsonb) ON COMMIT DROP;

DO $$
DECLARE
  oid uuid;
  v_nico uuid := 'f013fdbd-0897-4377-8d85-6c8e167fd9ef';  -- encargado (corrected_by humano)
  t timestamptz;
BEGIN
  SELECT id INTO oid FROM public.orders WHERE order_number = 3495;  -- delivered, geocode_source NULL
  IF oid IS NULL THEN RAISE EXCEPTION 'pedido de prueba no encontrado'; END IF;

  -- baseline conocido (estas updates de prep NO deben emitir: ver notas por caso)
  PERFORM set_config('cadete.current_user_id','',true);
  PERFORM set_config('cadete.pin_manual','',true);
  UPDATE public.orders
     SET delivery_address='Calle 18 737', delivery_lat=-35.6600, delivery_lng=-63.7560,
         delivery_zone_id=NULL, delivery_order=NULL
   WHERE id=oid;

  -- ── CASO 1 — PIN (geocode, vía RPC+GUC). Debe salir BYTE-IDÉNTICO a hoy (+origin) ──
  PERFORM set_config('cadete.current_user_id', v_nico::text, true);
  PERFORM set_config('cadete.pin_manual','true',true);
  t := clock_timestamp();
  UPDATE public.orders SET delivery_lat=-35.6610, delivery_lng=-63.7570 WHERE id=oid;
  INSERT INTO _smoke SELECT 1,'1) PIN -> geocode', count(*), jsonb_agg(to_jsonb(vc) ORDER BY vc.corrected_at)
    FROM public.vespa_corrections vc WHERE vc.entity_id=oid AND vc.corrected_at>=t;
  PERFORM set_config('cadete.pin_manual','',true);

  -- ── CASO 2 — ZONA sola (zones). BYTE-IDÉNTICO a hoy (+origin) ──
  t := clock_timestamp();
  UPDATE public.orders SET delivery_zone_id='a2c65350-8135-4332-899b-3c40e985a1fa' WHERE id=oid;
  INSERT INTO _smoke SELECT 2,'2) ZONA -> zones', count(*), jsonb_agg(to_jsonb(vc) ORDER BY vc.corrected_at)
    FROM public.vespa_corrections vc WHERE vc.entity_id=oid AND vc.corrected_at>=t;

  -- ── CASO 3 — RUTA (routes). prep delivery_order NULL->1 no emite (OLD null) ──
  UPDATE public.orders SET delivery_order=1 WHERE id=oid;
  t := clock_timestamp();
  UPDATE public.orders SET delivery_order=2 WHERE id=oid;
  INSERT INTO _smoke SELECT 3,'3) RUTA -> routes', count(*), jsonb_agg(to_jsonb(vc) ORDER BY vc.corrected_at)
    FROM public.vespa_corrections vc WHERE vc.entity_id=oid AND vc.corrected_at>=t;

  -- ── CASO 4 — SOLO TEXTO (caso a): 1 fila address_format, coords_also_changed=false ──
  t := clock_timestamp();
  UPDATE public.orders SET delivery_address='Calle 18 Nro 737 (corregido)' WHERE id=oid;
  INSERT INTO _smoke SELECT 4,'4) TEXTO solo -> address_format', count(*), jsonb_agg(to_jsonb(vc) ORDER BY vc.corrected_at)
    FROM public.vespa_corrections vc WHERE vc.entity_id=oid AND vc.corrected_at>=t;

  -- ── CASO 5 — TEXTO + COORDS (caso b): 2 filas (address_format + zones) ──
  t := clock_timestamp();
  UPDATE public.orders
     SET delivery_address='Calle 20 Nro 850', delivery_lat=-35.6650, delivery_lng=-63.7600,
         delivery_zone_id='67e4ce93-ef29-416d-b69a-7285a3ae8384'
   WHERE id=oid;
  INSERT INTO _smoke SELECT 5,'5) TEXTO+COORDS -> address_format + zones', count(*), jsonb_agg(to_jsonb(vc) ORDER BY vc.corrected_at)
    FROM public.vespa_corrections vc WHERE vc.entity_id=oid AND vc.corrected_at>=t;

  -- ── CASO 6 — GEOCODE AUTOMÁTICO (sin GUC, sin pin): zones origin='auto', sin address_format ──
  PERFORM set_config('cadete.current_user_id','',true);  -- nadie -> corrected_by NULL
  t := clock_timestamp();
  UPDATE public.orders SET delivery_lat=-35.6660, delivery_lng=-63.7610,
         delivery_zone_id='a2c65350-8135-4332-899b-3c40e985a1fa' WHERE id=oid;
  INSERT INTO _smoke SELECT 6,'6) AUTO (sin autor) -> zones origin=auto', count(*), jsonb_agg(to_jsonb(vc) ORDER BY vc.corrected_at)
    FROM public.vespa_corrections vc WHERE vc.entity_id=oid AND vc.corrected_at>=t;
  PERFORM set_config('cadete.current_user_id', v_nico::text, true);

  -- ── CASO 7a — GUARD solo-espacios: NEW = OLD + espacios -> 0 address_format ──
  t := clock_timestamp();
  UPDATE public.orders SET delivery_address='Calle 20 Nro 850   ' WHERE id=oid;  -- mismo btrim
  INSERT INTO _smoke SELECT 7,'7a) GUARD solo-espacios -> 0', count(*), jsonb_agg(to_jsonb(vc) ORDER BY vc.corrected_at)
    FROM public.vespa_corrections vc WHERE vc.entity_id=oid AND vc.corrected_at>=t AND vc.skill_type='address_format';

  -- ── CASO 7b — GUARD fill-in: OLD vacío -> 0 address_format ──
  UPDATE public.orders SET delivery_address='' WHERE id=oid;  -- prep: a vacío (NEW vacío -> no emite)
  t := clock_timestamp();
  UPDATE public.orders SET delivery_address='Calle 5 Nro 100' WHERE id=oid;  -- OLD vacío -> no emite
  INSERT INTO _smoke SELECT 8,'7b) GUARD fill-in (OLD vacio) -> 0', count(*), jsonb_agg(to_jsonb(vc) ORDER BY vc.corrected_at)
    FROM public.vespa_corrections vc WHERE vc.entity_id=oid AND vc.corrected_at>=t AND vc.skill_type='address_format';
END $$;

SELECT orden, caso, n_filas,
       jsonb_pretty(filas) as filas
FROM _smoke ORDER BY orden;

ROLLBACK;
