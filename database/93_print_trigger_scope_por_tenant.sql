-- 93_print_trigger_scope_por_tenant.sql
-- 2026-07-14 — F0/multi-tenant: scopear la creación de print_jobs por business_id.
--
-- BLOCKER RESUELTO (roadmap PRODUCTO-ROADMAP.md §ADDENDUM 06-jul, línea "create_print_jobs_for_order
-- HOY imprimiría en la cocina de 7Tres7 con un INSERT ajeno"): el trigger loopeaba
-- `printers WHERE is_active = true` SIN filtrar por tenant → un pedido de otro negocio (VERDE = merchant #2)
-- creaba print_jobs para las impresoras de 7Tres7 = imprimía en su cocina.
--
-- FIX: el loop de impresoras (y el de BARRA) se scopean con `business_id = NEW.business_id`.
-- Además se estampa business_id explícito en el INSERT (defensa; el trigger fn_stamp_business_from_order
-- ya lo derivaba, pero explícito es self-documenting y sobrevive a cambios del stamp).
--
-- SEGURIDAD (verificada en DB 2026-07-14 antes de aplicar):
--   · Las 4 impresoras activas (BARRA/BARRA2/MINUTA/PARRILLA) tienen business_id = d162fbc2 (7Tres7), 0 NULL.
--   · Los pedidos entran 100% con business_id (stamp trg_orders_stamp_business_id).
--   → 7Tres7 sigue matcheando sus 4 impresoras (imprime igual); un pedido de otro tenant matchea 0 → no imprime acá.
--
-- Único cambio vs v8: los 2 `WHERE` scopeados por tenant + business_id en los 2 INSERT.
-- Todo lo demás (guard de status, matcheo de categorías, BARRA nunca cocina, takeaway→PARRILLA) intacto.
--
-- RE-VALIDACIÓN 2026-07-14 (antes de aplicar; pasaron migs 94-103 en el medio):
--   · La función viva seguía en v8 (base intacta). printers.business_id y print_jobs.business_id existen.
--   · 317 pedidos en 7 días, 0 sin business_id → el stamp llena todo lo nuevo.
--   · AJUSTE sobre lo parqueado: el `= NEW.business_id` ESTRICTO era fail-CLOSED (no imprime) si un pedido
--     entrara con business_id NULL. En impresión el fail-safe es IMPRIMIR, no callar → se hace NULL-TOLERANTE:
--     `= NEW.business_id OR NEW.business_id IS NULL` (mismo patrón que A3). Un tenant ajeno (business_id no
--     NULL y != d162fbc2) sigue matcheando 0 impresoras de 7Tres7 → no imprime acá. Cuando VERDE tenga sus
--     impresoras, hay que garantizar 0 pedidos NULL (backfill/stamp) para que un NULL no imprima en ambos.
--   · SMOKE DOBLE (transaccional, RAISE→rollback, cero tickets físicos):
--       (1) predicado: 7Tres7→4 impresoras · ajeno→0 · NULL→4.
--       (2) trigger real clonando un pedido 7Tres7: baseline v8 = v9 = 2 jobs [BARRA:full_ticket, MINUTA:kitchen].

CREATE OR REPLACE FUNCTION public.create_print_jobs_for_order()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  printer_rec RECORD;
  item JSONB;
  item_category TEXT;
  items_for_printer JSONB;
  base_data JSONB;
  barra_rec RECORD;
  v_is_own BOOLEAN;
  v_has_own BOOLEAN;
  v_customer_name TEXT;
  v_customer_phone TEXT;
  v_table_number INTEGER;
  v_num_guests INTEGER;
  v_waiter_name TEXT;
  v_notes TEXT;
  v_match TEXT[];
  v_delivery_type TEXT;
  v_is_takeaway BOOLEAN;
BEGIN
  -- v8 (2026-05-22): amplia el guard para aceptar OLD.status='draft' tambien.
  -- A.1 borrador: pedido se guarda como 'draft' (no dispara trigger), operador
  -- lo retoma y marcha pasando a 'confirmed'/'preparing' -> trigger dispara
  -- comandas como pedido normal.
  IF NEW.status IN ('confirmed', 'preparing') AND (OLD.status IS NULL OR OLD.status IN ('pending', 'draft')) THEN
    v_delivery_type := COALESCE(NEW.delivery_type, 'delivery');
    v_is_takeaway := v_delivery_type IN ('delivery', 'pickup');

    IF NEW.customer_id IS NOT NULL THEN
      SELECT name, phone INTO v_customer_name, v_customer_phone FROM customers WHERE id = NEW.customer_id;
    END IF;

    v_notes := COALESCE(NEW.customer_notes, '');
    IF COALESCE(v_customer_name, '') = '' AND v_notes <> '' THEN
      v_match := regexp_match(v_notes, 'Nombre:[[:space:]]*([^\n\r]+?)([[:space:]]*(Tel:|Direccion:|$))', 'i');
      IF v_match IS NOT NULL THEN v_customer_name := trim(v_match[1]); END IF;
    END IF;
    IF COALESCE(v_customer_phone, '') = '' AND v_notes <> '' THEN
      v_match := regexp_match(v_notes, 'Tel:[[:space:]]*([0-9+\-[:space:]]+)', 'i');
      IF v_match IS NOT NULL THEN v_customer_phone := trim(v_match[1]); END IF;
    END IF;

    IF NEW.table_id IS NOT NULL THEN
      SELECT number, num_guests INTO v_table_number, v_num_guests FROM dining_tables WHERE id = NEW.table_id;
    END IF;

    IF NEW.waiter_id IS NOT NULL THEN
      SELECT name INTO v_waiter_name FROM staff WHERE id = NEW.waiter_id;
    END IF;

    base_data := jsonb_build_object(
      'order_number', NEW.order_number,
      'delivery_type', v_delivery_type,
      'delivery_address', COALESCE(NEW.delivery_address, ''),
      'customer_notes', v_notes,
      'delivery_notes', COALESCE(NEW.delivery_notes, ''),
      'customer_name', COALESCE(v_customer_name, ''),
      'customer_phone', COALESCE(v_customer_phone, ''),
      'table_number', v_table_number,
      'num_guests', v_num_guests,
      'waiter_name', v_waiter_name,
      'subtotal', COALESCE(NEW.subtotal, 0),
      'discount', COALESCE(NEW.discount, 0),
      'discount_reason', NEW.discount_reason,
      'delivery_fee', COALESCE(NEW.delivery_fee, 0),
      'total', COALESCE(NEW.total, 0),
      'payment_method', COALESCE(NEW.payment_method::text, 'cash'),
      'source', COALESCE(NEW.source, 'app'),
      'scheduled_for', NEW.scheduled_for
    );

    FOR printer_rec IN
      SELECT p.id, p.name, p.code, p.print_categories
      FROM printers p
      WHERE p.is_active = true
        AND (p.business_id = NEW.business_id OR NEW.business_id IS NULL)   -- v9 (2026-07-14): scope por tenant, NULL-tolerante
    LOOP
      -- K12 (2026-06-03): BARRA NUNCA imprime comandas de cocina en NINGUN flujo.
      IF printer_rec.code LIKE 'BARRA%' THEN
        CONTINUE;
      END IF;

      items_for_printer := '[]'::jsonb;
      v_has_own := false;

      FOR item IN SELECT * FROM jsonb_array_elements(NEW.items)
      LOOP
        item_category := lower(COALESCE(item->>'category', ''));
        IF item_category = '' THEN
          BEGIN
            SELECT lower(c.slug) INTO item_category FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = (item->>'product_id')::uuid;
          EXCEPTION WHEN OTHERS THEN item_category := NULL;
          END;
        END IF;
        IF item_category IS NULL OR item_category = '' THEN
          BEGIN
            SELECT lower(c.slug) INTO item_category FROM products p JOIN categories c ON c.id = p.category_id WHERE lower(p.name) = lower(item->>'name') LIMIT 1;
          EXCEPTION WHEN OTHERS THEN item_category := NULL;
          END;
        END IF;
        IF item_category IS NULL OR item_category = '' THEN
          BEGIN
            SELECT lower(c.slug) INTO item_category FROM products p JOIN categories c ON c.id = p.category_id
              WHERE lower(item->>'name') LIKE lower(p.name) || '%' OR lower(p.name) LIKE lower(item->>'name') || '%' LIMIT 1;
          EXCEPTION WHEN OTHERS THEN item_category := NULL;
          END;
        END IF;

        v_is_own := (item_category IS NOT NULL AND item_category != ''
                     AND item_category = ANY(printer_rec.print_categories));

        IF v_is_takeaway AND printer_rec.code = 'PARRILLA'
           AND (item_category IS NULL OR item_category = '') THEN
          v_is_own := true;
        END IF;

        IF v_is_own THEN v_has_own := true; END IF;

        items_for_printer := items_for_printer
          || jsonb_build_array(item || jsonb_build_object(
               '_category', COALESCE(item_category, ''),
               '_for_this_printer', v_is_own
             ));
      END LOOP;

      IF v_has_own THEN
        INSERT INTO print_jobs (printer_id, order_id, ticket_type, raw_data, status, priority, business_id)
        VALUES (printer_rec.id, NEW.id, 'kitchen',
                base_data || jsonb_build_object('items', items_for_printer),
                'pending', 5, NEW.business_id);
      END IF;
    END LOOP;

    FOR barra_rec IN
      SELECT id FROM printers
      WHERE code LIKE 'BARRA%' AND is_active = true AND is_default = true
        AND (business_id = NEW.business_id OR NEW.business_id IS NULL)   -- v9 (2026-07-14): scope por tenant, NULL-tolerante
    LOOP
      INSERT INTO print_jobs (printer_id, order_id, ticket_type, raw_data, status, priority, business_id)
      VALUES (barra_rec.id, NEW.id, 'full_ticket',
              base_data || jsonb_build_object('items', NEW.items),
              'pending', 4, NEW.business_id);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$function$;
