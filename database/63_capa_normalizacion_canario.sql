-- 63 — Capa de normalización de direcciones GP · MODO CANARIO (escribe en PARALELO, NO pisa).
-- La capa determinística (lib/gp-address-parser.js, portada a la edge function address-layer)
-- canoniza la dirección → geocodea el canónico → guarda en campos _capa. El flujo viejo
-- (delivery_lat/lng) sigue INTACTO. NADA cambia para el cadete. P100 respetado: la capa NUNCA
-- toca delivery_lat/lng → una corrección manual de Nico gana siempre. Promoción a fuente de
-- verdad = commit/migración APARTE con su propio dale. NO acá.

-- ── 1) Campos _capa en orders (separados de la coord real) ──
ALTER TABLE orders ADD COLUMN IF NOT EXISTS canonico_capa     text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS lat_capa          numeric;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS lng_capa          numeric;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS sistema_capa      text;     -- 'centro' | 'afueras'
ALTER TABLE orders ADD COLUMN IF NOT EXISTS parse_ok_capa     boolean;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS motivo_fallo_capa text;     -- si parse_ok=false → caso Vespa
ALTER TABLE orders ADD COLUMN IF NOT EXISTS capa_computed_at  timestamptz;

-- ── 2) Vista de comparación: coord vieja vs capa, distancia haversine (m). Para que Nico mire ──
CREATE OR REPLACE VIEW vista_comparacion_capa AS
SELECT o.order_number,
       o.delivery_address,
       o.delivery_lat AS lat_vieja, o.delivery_lng AS lng_vieja,
       o.lat_capa, o.lng_capa, o.canonico_capa, o.sistema_capa,
       o.parse_ok_capa, o.motivo_fallo_capa,
       CASE WHEN o.delivery_lat IS NOT NULL AND o.lat_capa IS NOT NULL THEN
         round( 6371000 * 2 * asin( sqrt(
           power(sin(radians(o.lat_capa - o.delivery_lat) / 2), 2)
           + cos(radians(o.delivery_lat)) * cos(radians(o.lat_capa))
           * power(sin(radians(o.lng_capa - o.delivery_lng) / 2), 2) )) )
       END AS distancia_m,
       o.capa_computed_at
FROM orders o
WHERE o.delivery_type = 'delivery' AND o.capa_computed_at IS NOT NULL
ORDER BY distancia_m DESC NULLS LAST;

-- ── 3) Mandamiento nuevo en Vespa: la capa primero; Vespa solo si la capa no puede ──
INSERT INTO vespa_commandments (merchant_id, directive_type, statement, priority, is_active)
SELECT 'd162fbc2-7dfc-4afb-88d0-75c491876ca5', 'commandment',
  'Las direcciones de General Pico se resuelven PRIMERO por la capa determinística (sistema CENTRO de 4 cuadrantes: calle 1 = eje Norte/Sur, calle 2 = eje Este/Oeste, +100 de altura por cuadra desde el eje, San Martín como una transversal más entre la 16 y la 18; sistema AFUERAS para calles >= 200: calle + altura directo, sin cardinal ni ejes). Vespa SOLO interviene si la capa no puede resolver (dirección sin altura, ilegible, eje ambiguo, o cardinal explícito que contradice la paridad de la calle). Vespa NUNCA recalcula una altura o cuadra que la capa ya resolvió: la aritmética de la ciudad es ley, no sugerencia.',
  95, true
WHERE NOT EXISTS (
  SELECT 1 FROM vespa_commandments WHERE statement LIKE 'Las direcciones de General Pico se resuelven PRIMERO por la capa%'
);

-- ── 4) Trigger canario: al entrar un pedido delivery con dirección, dispara la capa en paralelo ──
--    Fire-and-forget (net.http_post, mismo patrón que el auto-pipeline de Vespa). EXCEPTION → nunca
--    rompe el INSERT del pedido (el canario no puede afectar el flujo real bajo ninguna circunstancia).
CREATE OR REPLACE FUNCTION fn_capa_canario_on_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF NEW.delivery_type = 'delivery' AND coalesce(NEW.delivery_address, '') <> '' AND NEW.capa_computed_at IS NULL THEN
    PERFORM net.http_post(
      url := 'https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/address-layer',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('order_id', NEW.id)
    );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- canario: jamás interrumpe el alta del pedido
END $$;

DROP TRIGGER IF EXISTS trg_capa_canario ON orders;
CREATE TRIGGER trg_capa_canario AFTER INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION fn_capa_canario_on_order();

-- Rollback: DROP TRIGGER trg_capa_canario; DROP FUNCTION fn_capa_canario_on_order;
--           DROP VIEW vista_comparacion_capa; ALTER TABLE orders DROP COLUMN canonico_capa, ... ;
--           DELETE FROM vespa_commandments WHERE statement LIKE 'Las direcciones de General Pico se resuelven PRIMERO%';
