-- =============================================================================
-- Migración 115 — RPC crear_grupo_desde_cadete (B2: "Crear grupo" es acción del cadete)
--
-- *** APLICADA 21-jul-2026 (dale de Nico, Bloque B2 entero). ***
--
-- QUÉ HACE (spec SPEC-ONBOARDING-NAVEGACION §1 + §2): el grupo NO es un tipo de
-- alta — lo crea un CADETE logueado desde su app. Esta RPC:
--   1. AUTENTICA al creador por teléfono + PIN (primera aplicación real de la
--      REGLA DE ESCALADA del principio PIN: si el cadete no tiene PIN, debe mandar
--      `new_pin_hash` — se le setea en su fila y ESE es su PIN de ahí en más;
--      crear un grupo = pasar a admin = responsabilidad sobre otros = PIN).
--   2. Crea el tenant `courier_group` REUSANDO insert_merchant (email sentinel
--      'grupo-<dígitos>@alta.cadeteok.com' → de paso limita a UN grupo por creador
--      v0 vía el guard de email único). El creador queda como MANAGER (rol
--      encargado) del grupo con EL MISMO pin_hash → un solo PIN para todo.
--   3. HERENCIA DE PRECIOS ("heredar para arrancar, separar para personalizar"):
--      si el creador tiene tenant propio (cadete solo) copia SUS zonas (anillos +
--      surcharges) y SU trip_fee al staff admin del grupo; si no, defaults.
--      El override posterior edita el GRUPO, nunca su cuenta individual.
--   4. Devuelve intake_key + datos del despacho (se muestran UNA vez).
--
-- Rate-limit: reusa login_attempts (5/min por teléfono, mismo mecanismo que login).
-- Ubicación del grupo: la del tenant propio del creador si existe; si no, centro
-- de General Pico (nominal — el grupo opera por origen del pedido).
-- ROLLBACK: DROP FUNCTION public.crear_grupo_desde_cadete(jsonb);
-- =============================================================================

CREATE OR REPLACE FUNCTION public.crear_grupo_desde_cadete(payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  p jsonb := coalesce(payload, '{}'::jsonb);
  v_digits text := regexp_replace(coalesce(p->>'phone',''), '\D', '', 'g');
  v_pin     text := nullif(trim(coalesce(p->>'pin_hash','')),'');
  v_new_pin text := nullif(trim(coalesce(p->>'new_pin_hash','')),'');
  v_group   text := nullif(trim(p->>'group_name'),'');
  v_recent int;
  v_creator staff%rowtype;
  v_own_biz business_config%rowtype;
  v_lat double precision; v_lng double precision;
  v_zones jsonb := null;
  v_res jsonb;
  v_effective_pin text;
begin
  if v_group is null then return jsonb_build_object('ok',false,'error','group_name_required'); end if;
  if length(v_digits) < 8 then return jsonb_build_object('ok',false,'error','phone_invalido'); end if;

  -- Rate limit (mismo store del login).
  SELECT count(*) INTO v_recent FROM login_attempts la
   WHERE la.phone_norm = right(v_digits,10) AND la.at > now() - interval '60 seconds';
  IF v_recent >= 5 THEN return jsonb_build_object('ok',false,'error','rate_limited'); END IF;
  INSERT INTO login_attempts(phone_norm) VALUES (right(v_digits,10));

  -- Identificar al creador: preferimos su tenant propio (cadete solo); si no, la
  -- primera fila activa de cadete de ese teléfono.
  SELECT s.* INTO v_creator
  FROM staff s JOIN business_config b ON b.id = s.business_id
  WHERE s.is_active IS NOT FALSE
    AND lower(coalesce(s.role,'')) = 'cadete'
    AND right(regexp_replace(coalesce(s.phone,''),'\D','','g'),10) = right(v_digits,10)
  ORDER BY (b.operator_type = 'independent_courier') DESC, s.created_at
  LIMIT 1;
  IF v_creator.id IS NULL THEN return jsonb_build_object('ok',false,'error','cadete_no_encontrado'); END IF;

  -- REGLA DE ESCALADA: admin de grupo ⇒ PIN obligatorio, exigido EN ESTE momento.
  IF v_creator.pin_hash IS NULL THEN
    IF v_new_pin IS NULL THEN return jsonb_build_object('ok',false,'error','pin_requerido'); END IF;
    UPDATE staff SET pin_hash = v_new_pin WHERE id = v_creator.id;
    v_effective_pin := v_new_pin;
  ELSE
    IF v_pin IS NULL OR v_pin <> v_creator.pin_hash THEN
      return jsonb_build_object('ok',false,'error','pin_incorrecto');
    END IF;
    v_effective_pin := v_creator.pin_hash;
  END IF;

  -- Herencia: tenant propio del creador (si es cadete solo).
  SELECT b.* INTO v_own_biz FROM business_config b
  WHERE b.id = v_creator.business_id AND b.operator_type = 'independent_courier';
  IF v_own_biz.id IS NOT NULL AND v_own_biz.location IS NOT NULL THEN
    v_lat := ST_Y(v_own_biz.location::geometry); v_lng := ST_X(v_own_biz.location::geometry);
    SELECT jsonb_agg(jsonb_build_object('name', z.name, 'radius', (z.polygon->>'radius')::numeric,
                                        'surcharge', z.surcharge, 'sort_order', z.sort_order)
                     ORDER BY z.sort_order)
      INTO v_zones
      FROM delivery_zones z WHERE z.business_id = v_own_biz.id AND z.is_active;
  ELSE
    v_lat := -35.6606; v_lng := -63.7539;  -- centro nominal (el grupo cobra por origen del pedido)
  END IF;

  -- Si v_zones es NULL va como jsonb null → insert_merchant lo ignora (typeof ≠ array) → defaults.
  v_res := insert_merchant(jsonb_build_object(
    'business_name', v_group,
    'phone', v_digits,
    'email', 'grupo-' || v_digits || '@alta.cadeteok.com',  -- sentinel + guard "un grupo por creador" v0
    'operator_type', 'courier_group',
    'lat', v_lat, 'lng', v_lng,
    'manager', jsonb_build_object('name', v_creator.name, 'phone', v_digits, 'pin_hash', v_effective_pin),
    'zones', coalesce(v_zones, 'null'::jsonb)
  ));
  IF NOT coalesce((v_res->>'ok')::boolean, false) THEN
    IF v_res->>'error' = 'email_en_uso' THEN return jsonb_build_object('ok',false,'error','ya_tenes_grupo'); END IF;
    return v_res;
  END IF;

  -- Herencia del precio base: trip_fee del creador → su fila admin del grupo.
  UPDATE staff SET trip_fee = coalesce(v_creator.trip_fee, 0)
  WHERE id = (v_res->>'manager_id')::uuid;

  return v_res || jsonb_build_object('creator_staff_id', v_creator.id,
                                     'inherited_zones', v_zones IS NOT NULL);
exception when others then
  return jsonb_build_object('ok',false,'error','exception','detail', sqlerrm);
end;
$function$;

REVOKE ALL ON FUNCTION public.crear_grupo_desde_cadete(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.crear_grupo_desde_cadete(jsonb) TO anon, authenticated;

COMMENT ON FUNCTION public.crear_grupo_desde_cadete(jsonb) IS
  'B2: un cadete crea su grupo (courier_group) autenticado por teléfono+PIN (escalada: sin PIN debe elegir uno). Hereda zonas y trip_fee de su tenant propio si existe. Un grupo por creador (v0). Reusa insert_merchant.';
