-- ============================================================
-- 19_CADETE_APP.sql — Migration para app cadete (Fase 0)
-- ============================================================
-- Extiende `staff` y `orders` con campos de tracking de entrega,
-- crea `delivery_locations` (ring buffer GPS, estructura lista
-- aunque Fase 0 no la usa todavía).
--
-- IMPORTANTE: el campo `status` se llama `driver_status` para
-- evitar colisiones con cualquier `status` genérico futuro de staff.
--
-- ============================================================
-- VERIFICAR ANTES DE EJECUTAR
-- ============================================================
-- 1) Confirmar columnas actuales de staff:
--      SELECT column_name, data_type FROM information_schema.columns
--      WHERE table_name = 'staff' ORDER BY ordinal_position;
--    Si ya existe una columna `status` se mantiene intacta — esta
--    migration crea `driver_status` aparte, no colisiona.
--
-- 2) Confirmar que los 2 cadetes existentes tienen nombre pero NO
--    tienen `phone` ni `pin_hash`. Después de correr esta migration,
--    cargarlos desde Admin (o UPDATE manual) para poder loguearse.
--
-- 3) Confirmar columnas actuales de orders (ya tiene `assigned_to`
--    TEXT con nombre del cadete — se mantiene para compat con Caja
--    v4. La nueva `driver_id` UUID es el vínculo FK real).
-- ============================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 1. STAFF: extender para login + tracking cadete
-- ─────────────────────────────────────────────────────────────
ALTER TABLE staff ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS pin_hash TEXT;           -- bcrypt/sha256 del PIN 4 dígitos
ALTER TABLE staff ADD COLUMN IF NOT EXISTS device_token TEXT;       -- FCM token para push (Fase 1+)

ALTER TABLE staff ADD COLUMN IF NOT EXISTS driver_status TEXT DEFAULT 'offline'
  CHECK (driver_status IN ('online','offline','busy','pause'));

ALTER TABLE staff ADD COLUMN IF NOT EXISTS last_location_lat DECIMAL(10,7);
ALTER TABLE staff ADD COLUMN IF NOT EXISTS last_location_lng DECIMAL(10,7);
ALTER TABLE staff ADD COLUMN IF NOT EXISTS last_location_at TIMESTAMPTZ;

ALTER TABLE staff ADD COLUMN IF NOT EXISTS vehicle_type TEXT
  CHECK (vehicle_type IN ('moto','bici','auto','pie') OR vehicle_type IS NULL);
ALTER TABLE staff ADD COLUMN IF NOT EXISTS vehicle_description TEXT;  -- "Moto roja Honda Wave"
ALTER TABLE staff ADD COLUMN IF NOT EXISTS license_plate TEXT;

ALTER TABLE staff ADD COLUMN IF NOT EXISTS total_deliveries INTEGER DEFAULT 0;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS avg_delivery_time INTEGER;  -- minutos promedio
ALTER TABLE staff ADD COLUMN IF NOT EXISTS rating DECIMAL(3,2);

CREATE INDEX IF NOT EXISTS idx_staff_driver_status ON staff(driver_status);
CREATE INDEX IF NOT EXISTS idx_staff_phone ON staff(phone);

-- ─────────────────────────────────────────────────────────────
-- 2. ORDERS: timestamps del ciclo de entrega + FK a cadete
-- ─────────────────────────────────────────────────────────────
-- Nota: `orders.assigned_to` (TEXT con nombre) sigue existiendo
-- porque Caja v4 lo escribe en enviarConCadete(). Lo dejamos y
-- sumamos `driver_id` (UUID) como vínculo real. En el futuro se
-- puede migrar assigned_to → driver_id y deprecar assigned_to.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS driver_id UUID
  REFERENCES staff(id) ON DELETE SET NULL;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;   -- cadete aceptó asignación
ALTER TABLE orders ADD COLUMN IF NOT EXISTS picked_up_at TIMESTAMPTZ;  -- cadete retiró del local
ALTER TABLE orders ADD COLUMN IF NOT EXISTS arrived_at TIMESTAMPTZ;    -- geofence enter (Fase 1)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;  -- entrega confirmada

ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_photo_url TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_problem_type TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_problem_notes TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_problem_photo_url TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_driver ON orders(driver_id);
CREATE INDEX IF NOT EXISTS idx_orders_driver_status ON orders(driver_id, status);

-- ─────────────────────────────────────────────────────────────
-- 3. DELIVERY_LOCATIONS: ring buffer GPS (Fase 1+)
-- ─────────────────────────────────────────────────────────────
-- Estructura lista pero no se escribe en Fase 0. Se escribirá cuando
-- arranque tracking GPS background en la app.

CREATE TABLE IF NOT EXISTS delivery_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id UUID NOT NULL REFERENCES staff(id) ON DELETE CASCADE,

  lat DECIMAL(10,7) NOT NULL,
  lng DECIMAL(10,7) NOT NULL,
  accuracy DECIMAL(6,2),      -- metros
  speed DECIMAL(6,2),         -- km/h
  heading DECIMAL(6,2),       -- grados 0-360
  battery_level INTEGER,      -- 0-100

  active_order_ids UUID[],    -- pedidos activos al momento del ping
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_locations_driver_time
  ON delivery_locations(driver_id, created_at DESC);

-- Retention: política de limpieza (24hs) se implementa con cron/trigger
-- en fase posterior. Por ahora la tabla crece libre.

-- ─────────────────────────────────────────────────────────────
-- 4. RLS
-- ─────────────────────────────────────────────────────────────
-- Consistente con el patrón del proyecto (anon key desde app cliente).
-- En el futuro, cuando haya JWT de cadete, reemplazar por policies
-- basadas en auth.uid().

ALTER TABLE delivery_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_locations anon insert" ON delivery_locations;
CREATE POLICY "delivery_locations anon insert"
  ON delivery_locations FOR INSERT TO anon
  WITH CHECK (true);

DROP POLICY IF EXISTS "delivery_locations anon select" ON delivery_locations;
CREATE POLICY "delivery_locations anon select"
  ON delivery_locations FOR SELECT TO anon
  USING (true);

-- Staff: permitir UPDATE desde anon (app cadete login + driver_status + location update).
-- Riesgo aceptable para Fase 0. Fase 1+ cambiar a policy con JWT cadete.
DROP POLICY IF EXISTS "staff anon update cadete app" ON staff;
CREATE POLICY "staff anon update cadete app"
  ON staff FOR UPDATE TO anon
  USING (true)
  WITH CHECK (true);

-- Orders: ya tiene anon SELECT + INSERT. Agregamos anon UPDATE (limitado
-- a columnas de tracking). PostgreSQL RLS no filtra por columna, pero
-- podemos agregar policy permisiva y confiar en el frontend por ahora.
-- Caja ya escribe status/assigned_to con anon key, así que esto no
-- cambia la superficie de ataque.
DROP POLICY IF EXISTS "orders anon update tracking" ON orders;
CREATE POLICY "orders anon update tracking"
  ON orders FOR UPDATE TO anon
  USING (true)
  WITH CHECK (true);

-- ─────────────────────────────────────────────────────────────
-- 5. Realtime
-- ─────────────────────────────────────────────────────────────
-- `orders` ya está en publication supabase_realtime (usado por Caja).
-- Sumamos delivery_locations para que Caja pueda mostrar fleet map.
ALTER PUBLICATION supabase_realtime ADD TABLE delivery_locations;

COMMIT;

-- ============================================================
-- ROLLBACK (si algo sale mal — ejecutar manualmente):
-- ============================================================
-- BEGIN;
-- DROP TABLE IF EXISTS delivery_locations CASCADE;
-- ALTER TABLE orders
--   DROP COLUMN IF EXISTS driver_id,
--   DROP COLUMN IF EXISTS accepted_at,
--   DROP COLUMN IF EXISTS picked_up_at,
--   DROP COLUMN IF EXISTS arrived_at,
--   DROP COLUMN IF EXISTS delivered_at,
--   DROP COLUMN IF EXISTS delivery_photo_url,
--   DROP COLUMN IF EXISTS delivery_problem_type,
--   DROP COLUMN IF EXISTS delivery_problem_notes,
--   DROP COLUMN IF EXISTS delivery_problem_photo_url;
-- ALTER TABLE staff
--   DROP COLUMN IF EXISTS phone,
--   DROP COLUMN IF EXISTS pin_hash,
--   DROP COLUMN IF EXISTS device_token,
--   DROP COLUMN IF EXISTS driver_status,
--   DROP COLUMN IF EXISTS last_location_lat,
--   DROP COLUMN IF EXISTS last_location_lng,
--   DROP COLUMN IF EXISTS last_location_at,
--   DROP COLUMN IF EXISTS vehicle_type,
--   DROP COLUMN IF EXISTS vehicle_description,
--   DROP COLUMN IF EXISTS license_plate,
--   DROP COLUMN IF EXISTS total_deliveries,
--   DROP COLUMN IF EXISTS avg_delivery_time,
--   DROP COLUMN IF EXISTS rating;
-- DROP POLICY IF EXISTS "orders anon update tracking" ON orders;
-- DROP POLICY IF EXISTS "staff anon update cadete app" ON staff;
-- COMMIT;
