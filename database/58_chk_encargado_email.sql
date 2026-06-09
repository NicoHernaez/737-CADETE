-- ============================================================
-- Migration 58 — Sprint 6.1: encargados activos deben tener email
-- ============================================================
-- Aplicada vía MCP el 2026-06-09, DESPUÉS de que Nico completara el email-capture
-- (si se aplicaba antes, su fila rompía el CHECK y quedaba sin acceso).
--
-- NOTA: la condición es más amplia que la del plan original. Había una 2da encargada
-- (Anabella) ACTIVA pero SIN teléfono ni email → no puede loguear (login es por teléfono).
-- Para no romper por su fila pero igual obligar a los encargados REALES (activos, con
-- teléfono), se eximen: no-encargados, los que ya tienen email, inactivos, y los sin
-- teléfono. El email-capture del frontend (build v67) ya fuerza el email en cada login
-- de encargado igualmente; este CHECK es defensa en profundidad.
-- ============================================================

ALTER TABLE staff ADD CONSTRAINT chk_encargado_email
  CHECK (
    role NOT IN ('encargado','encargada')
    OR email IS NOT NULL
    OR is_active = false
    OR phone IS NULL
  );
