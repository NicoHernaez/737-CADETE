-- ============================================================
-- Sprint 2.5 — Tabla order_driver_changes (audit log)
-- ============================================================
-- Registra cada reasignacion/asignacion de driver_id en orders
-- hecha desde Caja (despacho individual o batch). Vespa Sprint 4
-- la va a usar para aprender:
--  - Quien reasigna a quien (Nico siempre, o multiples cajeros?)
--  - Patrones de reasignacion (un cadete que renuncia, otro que
--    se queda corto, etc.)
--  - Tiempo entre asignacion inicial y reasignacion (cuando un
--    despacho queda "muerto" sin que el cadete lo acepte)
--
-- Tambien util para debug de bugs reportados como #1448 y #1531
-- (sync caja->cadete) en Sprint 3: ahora hay trazabilidad de
-- quien movio que pedido a quien y cuando.
--
-- old_driver_id = NULL → primera asignacion del pedido
-- new_driver_id = NULL → desasignacion (raro pero posible)
--
-- changed_by: id de quien hizo el cambio. Hoy es 'caja' como
-- sentinela porque Caja no tiene login real. Cuando exista auth
-- de cajeros, se rellena con el staff.id correspondiente.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.order_driver_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  old_driver_id uuid REFERENCES public.staff(id),
  new_driver_id uuid REFERENCES public.staff(id),
  old_assigned_to text,
  new_assigned_to text,
  changed_by text NOT NULL DEFAULT 'caja',
  source text NOT NULL DEFAULT 'individual',  -- 'individual' | 'batch'
  batch_id uuid,  -- agrupa los cambios de un mismo despacho batch
  changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_driver_changes_source_check
    CHECK (source IN ('individual', 'batch'))
);

-- Para queries tipo "que cambios tuvo este pedido"
CREATE INDEX IF NOT EXISTS idx_order_driver_changes_order_id
  ON public.order_driver_changes (order_id);

-- Para queries tipo "que despacho batch fue este"
CREATE INDEX IF NOT EXISTS idx_order_driver_changes_batch_id
  ON public.order_driver_changes (batch_id)
  WHERE batch_id IS NOT NULL;

-- Para timeline reciente
CREATE INDEX IF NOT EXISTS idx_order_driver_changes_changed_at
  ON public.order_driver_changes (changed_at DESC);

-- Seguridad: backend-only via RPC (dispatch_orders_batch).
-- Frontend NO escribe directo.
ALTER TABLE public.order_driver_changes ENABLE ROW LEVEL SECURITY;

-- Policy SELECT abierta para que Vespa y reports puedan leer.
-- INSERT solo via service_role (RPC). DELETE/UPDATE: ninguno.
CREATE POLICY "anon can read driver changes"
  ON public.order_driver_changes
  FOR SELECT
  TO anon, authenticated
  USING (true);

COMMENT ON TABLE public.order_driver_changes IS
  'Audit log de asignaciones y reasignaciones de driver_id en orders. Llenada por el RPC dispatch_orders_batch (Sprint 2.5) y eventualmente por el handler individual de Caja cuando se actualice. Solo SELECT desde frontend; INSERT solo via service_role.';
COMMENT ON COLUMN public.order_driver_changes.batch_id IS
  'UUID generado por el RPC dispatch_orders_batch para agrupar todos los cambios del mismo despacho. NULL para cambios individuales.';
COMMENT ON COLUMN public.order_driver_changes.source IS
  'individual=despacho de 1 pedido | batch=despacho juntos via dispatch_orders_batch';
