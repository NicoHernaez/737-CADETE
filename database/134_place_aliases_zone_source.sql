-- ============================================================
-- Migration 134 — place_aliases (lugares por nombre + barrios de cobro)
--                 + orders.zone_source
-- Obra "direcciones siempre completas en Caja" — pasos 1+2
-- 13-ago-2026 · dale de Nico 13-ago (semillas confirmadas por él)
-- ============================================================
--
-- place_aliases: diccionario por tenant. Dos tipos:
--   tipo='lugar'  → alias despachable: dirección completa + coords + zona.
--   tipo='barrio' → SOLO fija la zona de cobro vía punto representativo
--                   (Trisquelia: coords del Golf Club, confirmadas por Nico
--                   13-ago como representativas del barrio). La dirección
--                   interna del pedido sigue siendo OBLIGATORIA para el gate.
--
-- orders.zone_source: origen de delivery_zone_id.
--   NULL           → legacy / anillos (comportamiento actual, sin cambio)
--   'barrio_alias' → fijada por alias tipo=barrio; el regeocode NO la pisa
--   'manual'       → fijada por el operador (pin manual del resolutor)
--
-- ⚠️ Deuda registrada (paso 3): process-geocode-queue escribe zone_id al
-- resolver la cola; cuando el flujo barrio esté vivo en UI, el edge debe
-- respetar zone_source='barrio_alias'. Hoy ningún pedido lleva ese valor,
-- así que no hay cambio de comportamiento.

-- 1) Tabla ----------------------------------------------------
create table if not exists place_aliases (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references business_config(id),
  alias       text not null,
  tipo        text not null check (tipo in ('lugar','barrio')),
  address     text,
  lat         numeric,
  lng         numeric,
  zone_id     uuid references delivery_zones(id),
  source      text not null default 'manual' check (source in ('manual','places')),
  confirmed_by text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- lugar = despachable: dirección + coords obligatorias (regla Del Centro:
  -- una ficha pobre de Google no alcanza para guardar un lugar)
  constraint place_aliases_lugar_completo
    check (tipo <> 'lugar' or (address is not null and lat is not null and lng is not null)),
  -- barrio = punto representativo obligatorio (de él sale la zona de cobro)
  constraint place_aliases_barrio_punto
    check (tipo <> 'barrio' or (lat is not null and lng is not null))
);

create unique index if not exists uq_place_aliases_biz_alias
  on place_aliases (business_id, lower(alias)) where is_active;

drop trigger if exists update_place_aliases_updated_at on place_aliases;
create trigger update_place_aliases_updated_at
  before update on place_aliases
  for each row execute function update_updated_at();

-- RLS: patrón mig 132 (claimless → tenant default 7Tres7; Caja opera sin
-- claim). Sin policy DELETE: baja = is_active=false (soft-delete, regla
-- robusto-no-parche).
alter table place_aliases enable row level security;

drop policy if exists place_aliases_tenant_select on place_aliases;
create policy place_aliases_tenant_select on place_aliases
  for select to anon, authenticated
  using (business_id = coalesce(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

drop policy if exists place_aliases_tenant_insert on place_aliases;
create policy place_aliases_tenant_insert on place_aliases
  for insert to anon, authenticated
  with check (business_id = coalesce(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

drop policy if exists place_aliases_tenant_update on place_aliases;
create policy place_aliases_tenant_update on place_aliases
  for update to anon, authenticated
  using (business_id = coalesce(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid))
  with check (business_id = coalesce(fn_business_claim(), 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid));

-- 2) orders.zone_source --------------------------------------
alter table orders add column if not exists zone_source text;
comment on column orders.zone_source is
  'Origen de delivery_zone_id: NULL=anillos/legacy · barrio_alias=alias tipo=barrio (regeocode no la pisa) · manual=operador (resolutor Caja)';

-- 3) Regeocode respeta la zona fijada por barrio --------------
-- Cambio quirúrgico sobre la función existente (migración C6, 3-jun):
-- al limpiar datos stale por cambio de dirección, si la zona vino de un
-- alias tipo=barrio se conserva (cobro y pin desacoplados). Todo lo demás
-- es byte-idéntico a la versión anterior.
CREATE OR REPLACE FUNCTION public.trigger_regeocode_on_address_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
BEGIN
  -- Solo delivery con dirección no vacía.
  IF NEW.delivery_type IS DISTINCT FROM 'delivery' THEN RETURN NEW; END IF;
  IF NEW.delivery_address IS NULL OR TRIM(NEW.delivery_address) = '' THEN RETURN NEW; END IF;

  -- Solo si la dirección REALMENTE cambió.
  IF NEW.delivery_address IS NOT DISTINCT FROM OLD.delivery_address THEN RETURN NEW; END IF;

  -- Clave: si quien edita también mandó coords nuevas en el mismo UPDATE
  -- (caso Cadete OK _adminEditAddress y resolutor de Caja, que geocodifican
  -- antes), confiamos en esas coords y NO re-encolamos. Solo re-geocodificamos
  -- cuando la dirección cambió pero las coords quedaron iguales.
  IF (NEW.delivery_lat IS DISTINCT FROM OLD.delivery_lat)
     OR (NEW.delivery_lng IS DISTINCT FROM OLD.delivery_lng) THEN
    RETURN NEW;
  END IF;

  -- La zona/coords viejas corresponden a la dirección anterior → stale.
  -- Las limpiamos para que el procesador async recalcule desde cero —
  -- SALVO la zona fijada por alias tipo=barrio (mig 134): esa es zona de
  -- COBRO pactada, no derivada del pin, y editar la dirección interna del
  -- barrio no debe tocarla.
  NEW.delivery_lat := NULL;
  NEW.delivery_lng := NULL;
  IF NEW.zone_source IS DISTINCT FROM 'barrio_alias' THEN
    NEW.delivery_zone_id := NULL;
  END IF;

  BEGIN
    INSERT INTO public.geocode_queue (order_id, address)
    VALUES (NEW.id, TRIM(NEW.delivery_address))
    ON CONFLICT (order_id) WHERE status IN ('pending', 'processing')
    DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'regeocode_on_address_change failed for order %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

-- 4) Semillas 7Tres7 (dale Nico 13-ago; coords = edge geocode, zonas =
--    match_zone_by_coords scopeado a 7Tres7 — verificado en sesión) -----
-- Euskadi:    C. 22 776           → Z1 (67e4ce93)
-- Apart:      C. 19 1360          → Z1 (67e4ce93)
-- Del Centro: Avda. Circunvalación casi esq. Calle 432 → Z2 (a2c65350)
--             (Google devuelve la avenida sin el ancla de la 432 — el
--             resolutor muestra mapa y el humano confirma antes de usar)
-- Trisquelia: punto Golf Club C. 310 esq 331 → Z4 (29b576c6) — queda a
--             ~2.814m del local, 14m afuera del anillo Z3. ⚠️ Ojo de Nico:
--             si el cobro debe ser Z3, editar zone_id de estas filas.
--             'cardenal' y 'hornero' = calles internas únicas del barrio.
insert into place_aliases (business_id, alias, tipo, address, lat, lng, zone_id, source, confirmed_by)
values
  ('d162fbc2-7dfc-4afb-88d0-75c491876ca5', 'euskadi',           'lugar',  'Calle 22 776',  -35.6592596, -63.7515957, '67e4ce93-ef29-416d-b69a-7285a3ae8384', 'manual', 'nico dale 13-ago-2026'),
  ('d162fbc2-7dfc-4afb-88d0-75c491876ca5', 'hotel euskadi',     'lugar',  'Calle 22 776',  -35.6592596, -63.7515957, '67e4ce93-ef29-416d-b69a-7285a3ae8384', 'manual', 'nico dale 13-ago-2026'),
  ('d162fbc2-7dfc-4afb-88d0-75c491876ca5', 'apart',             'lugar',  'Calle 19 1360', -35.6583398, -63.7478999, '67e4ce93-ef29-416d-b69a-7285a3ae8384', 'manual', 'nico dale 13-ago-2026'),
  ('d162fbc2-7dfc-4afb-88d0-75c491876ca5', 'aires de la pampa', 'lugar',  'Calle 19 1360', -35.6583398, -63.7478999, '67e4ce93-ef29-416d-b69a-7285a3ae8384', 'manual', 'nico dale 13-ago-2026'),
  ('d162fbc2-7dfc-4afb-88d0-75c491876ca5', 'arcor',             'lugar',  'Avda. Circunvalación casi esq. Calle 432', -35.6433232, -63.7542560, 'a2c65350-8135-4332-899b-3c40e985a1fa', 'manual', 'nico dale 13-ago-2026'),
  ('d162fbc2-7dfc-4afb-88d0-75c491876ca5', 'del centro',        'lugar',  'Avda. Circunvalación casi esq. Calle 432', -35.6433232, -63.7542560, 'a2c65350-8135-4332-899b-3c40e985a1fa', 'manual', 'nico dale 13-ago-2026'),
  ('d162fbc2-7dfc-4afb-88d0-75c491876ca5', 'trisquelia',        'barrio', null,            -35.6650586, -63.7845446, '29b576c6-f022-4005-baae-373cf42dade3', 'manual', 'nico dale 13-ago-2026'),
  ('d162fbc2-7dfc-4afb-88d0-75c491876ca5', 'cardenal',          'barrio', null,            -35.6650586, -63.7845446, '29b576c6-f022-4005-baae-373cf42dade3', 'manual', 'nico dale 13-ago-2026'),
  ('d162fbc2-7dfc-4afb-88d0-75c491876ca5', 'hornero',           'barrio', null,            -35.6650586, -63.7845446, '29b576c6-f022-4005-baae-373cf42dade3', 'manual', 'nico dale 13-ago-2026')
on conflict (business_id, lower(alias)) where is_active do nothing;

-- Verificación (ejecutada en sesión 13-ago):
-- 1) select count(*) from place_aliases → 9 filas 7Tres7.
-- 2) REST claimless ve las 9; claim grupo-pico ve 0; INSERT cross-tenant = 42501.
-- 3) Fixture draft en grupo-pico: UPDATE de dirección con zone_source='barrio_alias'
--    limpia lat/lng, CONSERVA zone_id y encola; con zone_source NULL limpia todo
--    (comportamiento previo intacto). Residuo cero.
