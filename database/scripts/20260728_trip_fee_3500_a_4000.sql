-- One-shot DML 28-jul-2026 — pedido de Nico: base por entrega $3.500 → $4.000
-- Alcance: cadetes ACTIVOS de los tenants de Nico (7Tres7 + "nico" independiente).
-- NO toca otros tenants (multi-tenant) ni cierres históricos (settlements ya
-- guardados conservan sus montos). Guard trip_fee=3500 = idempotente y no pisa
-- tarifas personalizadas si algún día las hay.

UPDATE staff SET trip_fee = 4000
WHERE role IN ('cadete', 'Cadete')
  AND is_active = true
  AND trip_fee = 3500
  AND business_id IN ('d162fbc2-7dfc-4afb-88d0-75c491876ca5',   -- 7Tres7
                      '7b4cb6d2-fbbe-4d3e-861b-bfcd41ab1808');  -- nico (independiente)
