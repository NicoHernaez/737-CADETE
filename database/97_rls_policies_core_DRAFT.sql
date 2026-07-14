-- ============================================================
-- Migration 97 (DRAFT — NO APLICADA) — RLS de aislamiento por tenant sobre tablas core
-- ============================================================
-- ⛔ PROPUESTA Etapa C2 (branch f0/etapa-c-propuesta). Borrador para auditoría de Nico. NADA aplicado.
-- El ENABLE/FORCE ROW LEVEL SECURITY (enforcing real = C3) va en un paso APARTE, en ventana supervisada
-- con local cerrado + rollback, y SOLO con el gate del 17-jul verde + C0 (backfill) + C1 (claim JWT fluyendo).
--
-- Patrón: resolver el/los business_id de la request desde el JWT (infalsificable, del custom access token
-- hook de C1) con FALLBACK TRANSITORIO al header x-business-id (para no bloquear a quien todavía no emite
-- JWT durante la etapa 2). El fallback header se RETIRA (segunda migración) cuando el 100% emite el claim.
--
-- OJO — dos caminos que NO se pueden romper y por eso este archivo es borrador a auditar:
--   1) Lecturas PÚBLICAS anónimas (menú): products/categories/business_config/subcategories siguen con
--      `SELECT USING (true)`. NO son tenant-isoladas (el menú es público). No se tocan acá.
--   2) INSERT anónimo del cliente final en orders/customers (Online público): el anon NO tiene JWT → el
--      claim viaja por el header x-business-id (que Online ya manda). El fallback header cubre esto en la
--      transición. Al retirar el fallback, el INSERT anónimo necesita otra vía (ej: el business del slug
--      público) — DECISIÓN PENDIENTE de C3, anotada, no resuelta acá.
-- ============================================================

-- ── Helper: business_id(s) autorizados de la request ────────────────────────────────────────────
create or replace function public.fn_request_business_ids()
returns uuid[] language sql stable as $function$
  select coalesce(
    -- 1) claim JWT (infalsificable): array del custom access token hook (C1)
    nullif((
      select array_agg(x::uuid)
      from jsonb_array_elements_text(
        coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb -> 'business_ids'
      ) as x
    ), '{}'::uuid[]),
    -- 2) FALLBACK TRANSITORIO: header x-business-id (se retira cuando todos emiten JWT)
    (select array[nullif(
        coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-business-id', ''
      )::uuid] where nullif(
        coalesce(current_setting('request.headers', true), '{}')::json ->> 'x-business-id', '') is not null),
    '{}'::uuid[]
  );
$function$;

-- ── Políticas por tabla core (patrón idéntico; se ENABLE recién en C3) ───────────────────────────
-- Nota: cada bloque asume `alter table X enable row level security;` hecho en el paso C3.
-- Se escriben como CREATE POLICY (idempotencia real vía drop-if-exists en el runner de C3).

-- orders — el corazón. INSERT anónimo del cliente debe traer el claim (header hoy).
create policy orders_tenant_iso on public.orders
  for all
  using (business_id = any(public.fn_request_business_ids()))
  with check (business_id = any(public.fn_request_business_ids()));

-- customers
create policy customers_tenant_iso on public.customers
  for all
  using (business_id = any(public.fn_request_business_ids()))
  with check (business_id = any(public.fn_request_business_ids()));

-- staff (cadetes/encargados por negocio)
create policy staff_tenant_iso on public.staff
  for all
  using (business_id = any(public.fn_request_business_ids()))
  with check (business_id = any(public.fn_request_business_ids()));

-- delivery_zones
create policy delivery_zones_tenant_iso on public.delivery_zones
  for all
  using (business_id = any(public.fn_request_business_ids()))
  with check (business_id = any(public.fn_request_business_ids()));

-- delivery_settlements
create policy delivery_settlements_tenant_iso on public.delivery_settlements
  for all
  using (business_id = any(public.fn_request_business_ids()))
  with check (business_id = any(public.fn_request_business_ids()));

-- delivery_locations (GPS ring buffer)
create policy delivery_locations_tenant_iso on public.delivery_locations
  for all
  using (business_id = any(public.fn_request_business_ids()))
  with check (business_id = any(public.fn_request_business_ids()));

-- print_jobs (los crea un trigger server-side, pero el print-server los lee por REST con su x-business-id)
create policy print_jobs_tenant_iso on public.print_jobs
  for all
  using (business_id = any(public.fn_request_business_ids()))
  with check (business_id = any(public.fn_request_business_ids()));

-- ============================================================
-- PENDIENTES DE AUDITORÍA (por qué esto es borrador y no migración):
--   · Tablas core que faltan revisar/incluir: printers, dining_tables, dining_sections, vespa_corrections
--     (merchant_id, no business_id), geocode_queue, order_driver_changes, cadete_plus, cadete_business_terms.
--   · El rol `service_role` (edges/crons) hace BYPASS de RLS por diseño → OK, pero listar qué edges escriben
--     cada tabla para confirmar que ninguno depende de RLS para scopear (ya lo hacen por business_id explícito).
--   · INSERT anónimo del cliente final (Online público) al retirar el fallback header: definir la vía
--     (business del slug público / edge intermedia). Bloqueante de "retirar fallback", no de habilitar RLS.
--   · `alter table ... force row level security` para que el OWNER también respete RLS (o no, según se decida
--     para los backfills). Decisión de C3.
--   · Orden de habilitación: una tabla a la vez, en shadow-comparado, midiendo denies antes de enforcing global.
-- ============================================================
