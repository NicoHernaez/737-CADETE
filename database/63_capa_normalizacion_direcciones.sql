-- 63 — Capa de normalización de direcciones GP · ENCHUFE OPCIÓN (A): canonizar DENTRO de la edge
-- `geocode` ANTES de geocodear. (Reemplaza el approach canario; los campos _capa/vista/trigger se
-- descartaron — Nico eligió directo.)
--
-- El enchufe real vive en la edge `geocode` (parsea → si parse_ok geocodea+cachea el CANÓNICO; si no,
-- el original). P100 se respeta solo: las correcciones manuales no pasan por geocode. Esta migración
-- solo agrega (1) la columna de telemetría del cache y (2) el mandamiento nuevo de Vespa.

-- ── 1) Telemetría: qué canónico usó la capa para cada entrada del cache (NULL si no canonizó) ──
ALTER TABLE geocode_cache ADD COLUMN IF NOT EXISTS canonical_address text;

-- ── 2) Mandamiento nuevo en Vespa: la capa primero; Vespa solo si la capa no puede ──
INSERT INTO vespa_commandments (merchant_id, directive_type, statement, priority, is_active)
SELECT 'd162fbc2-7dfc-4afb-88d0-75c491876ca5', 'commandment',
  'Las direcciones de General Pico se resuelven PRIMERO por la capa determinística (centro bajo 1-99: 4 cuadrantes, calle 1 = eje Norte/Sur, calle 2 = eje Este/Oeste, +100 de altura por cuadra, San Martín como una transversal más entre la 16 y la 18; centro alto 100-199: ramas Norte impares / Oeste pares, calle + casa directo; afueras 200+: calle + altura directo). Vespa SOLO interviene si la capa no puede resolver (sin altura, ilegible, eje ambiguo, o cardinal explícito que contradice la paridad). Vespa NUNCA recalcula una altura o cuadra que la capa ya resolvió: la aritmética de la ciudad es ley, no sugerencia.',
  95, true
WHERE NOT EXISTS (
  SELECT 1 FROM vespa_commandments WHERE statement LIKE 'Las direcciones de General Pico se resuelven PRIMERO por la capa%'
);

-- Rollback: ALTER TABLE geocode_cache DROP COLUMN canonical_address;
--           DELETE FROM vespa_commandments WHERE statement LIKE 'Las direcciones de General Pico se resuelven PRIMERO%';
