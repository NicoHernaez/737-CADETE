-- ═══════════════════════════════════════════════════════════════════════════
-- MIG 118 · PUERTA ÚNICA — reserva del slug 'entrar' (23-jul-2026)
-- Aplicada en Supabase como `puerta_unica_reserva_slug_entrar`.
--
-- Contexto: corrección estructural de Nico (freno a la fragmentación de logins).
-- /entrar pasa a ser la PUERTA ÚNICA del producto (la del casco) → jamás puede
-- ser alias de intake. Se reserva también 'error' (error.html es archivo real
-- del deploy desde antes y no estaba en la lista).
-- Ver: docs/SPEC-ONBOARDING-NAVEGACION.md §8 (UNA entrada, N sectores).
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE intake_aliases DROP CONSTRAINT chk_intake_alias_reservado;
ALTER TABLE intake_aliases ADD CONSTRAINT chk_intake_alias_reservado CHECK (slug <> ALL (ARRAY[
  'despacho','onboard','intake-form','index','reset','app','api','admin','login','assets','lib',
  'docs','database','screenshots','manifest','sw','offline','envio','envios','pedido','pedidos',
  'cadete','cadetes','grupo','grupos','soporte','entrar','error'
]));
