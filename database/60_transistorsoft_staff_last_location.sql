-- Migración 60 (Sprint 5.8) — motor GPS nativo Transistorsoft
-- ------------------------------------------------------------------------------
-- El servicio nativo de @transistorsoft/capacitor-background-geolocation postea cada
-- fix GPS directo a delivery_locations (HTTP POST nativo con autoSync, inmune a que
-- MIUI/Xiaomi congele la WebView en background). Este trigger propaga ese punto a
-- staff.last_location_* para el marcador en vivo del Fleet, sin depender del JS del
-- cadete (que en background no corre). Reemplaza el UPDATE que hacía _bgSavePosition.
-- ------------------------------------------------------------------------------

create or replace function fn_sync_staff_last_location()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update staff
     set last_location_lat = new.latitude,
         last_location_lng = new.longitude,
         last_location_at  = coalesce(new.created_at, now())
   where id = new.driver_id
     -- guard anti-retroceso: un batch offline puede llegar con puntos viejos después
     -- de los nuevos; no movemos el marcador en vivo hacia atrás.
     and (last_location_at is null or last_location_at <= coalesce(new.created_at, now()));
  return new;
end;
$$;

drop trigger if exists trg_sync_staff_last_location on delivery_locations;
create trigger trg_sync_staff_last_location
  after insert on delivery_locations
  for each row execute function fn_sync_staff_last_location();
