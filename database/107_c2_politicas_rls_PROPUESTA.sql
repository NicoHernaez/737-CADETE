-- =============================================================================
-- Migración 107 — F0 Etapa C2 · Políticas RLS de aislamiento por business_id
--
-- *** PARTE 0+1 APLICADA 16-jul-2026 (dale de Nico, mig `c2_parte01_extractor_y_politicas_sombra`).
-- *** PARTE 2 (FLIP) SIGUE SIN APLICAR — requiere ventana supervisada + dale por tabla. ***
-- *** Parte de F0-C2 / PLAN-REGISTRO-ABIERTO.md + docs/PLAN-F0-MULTITENANT.md §Etapa C ***
--
-- QUÉ ES ESTE ARCHIVO
--   Las políticas RLS scopeadas por tenant que REEMPLAZAN a las policies abiertas
--   actuales (USING true). Está partido en 3 partes deliberadamente:
--
--   PARTE 0/1 (crear extractor + políticas scopeadas) — INOCUA de aplicar:
--     las tablas ya tienen RLS habilitado con policies PERMISIVAS abiertas; las
--     policies permisivas se combinan con OR, así que agregar una scopeada al
--     lado de una abierta NO restringe nada. Crear ≠ enforcar.
--
--   PARTE 2 (FLIP por tabla = DROP de las policies abiertas) — ESTO es el
--     enforcing real. Se ejecuta TABLA POR TABLA, en ventana supervisada
--     (local cerrado), en el orden recomendado de abajo, con la PARTE 3
--     (rollback) abierta en otra pestaña. NUNCA todo junto.
--
--   PARTE 3 (ROLLBACK por tabla) — recrea las policies abiertas EXACTAMENTE
--     como existen hoy (dump de pg_policies del 16-jul-2026), para revertir
--     el flip de una tabla en segundos.
--
-- ESTADO INSPECCIONADO (read-only, 16-jul-2026, proyecto yfdustfjfmifvgybwinr):
--   · RLS habilitado (relrowsecurity=true, force=false) en: orders, staff,
--     delivery_zones, delivery_settlements, business_config, delivery_events,
--     order_handoffs. Todas con policies abiertas salvo order_handoffs (0 policies).
--   · service_role tiene rolbypassrls=true (verificado en pg_roles) → edges,
--     pg_cron y print-server con service key BYPASEAN RLS. postgres y
--     supabase_admin también bypasean. anon y authenticated NO.
--   · Backfill: staff 11/11, delivery_zones 9/9, delivery_settlements 129/129 y
--     delivery_events 233/233 con business_id poblado. orders: 3147/4161 en NULL
--     → C0 (backfill) es PRE-REQUISITO del flip de orders (ver FRENO 2: el
--     NOT NULL va aparte, después).
--   · Estampado server-side ya vivo: trg_orders_stamp_business_id (BEFORE INSERT
--     en orders) y trg_stamp_business_id (BEFORE INSERT en delivery_settlements,
--     deriva de driver_id). WITH CHECK corre DESPUÉS de los BEFORE triggers →
--     ve el business_id ya estampado aunque la app no lo mande.
--   · Los 2 tenants: 7tres7 d162fbc2-7dfc-4afb-88d0-75c491876ca5 ·
--     grupo-pico 5638a931-ce0c-452b-a9fb-2e05cd662376.
--
-- EL CLAIM (de dónde sale el tenant del que llama):
--   MISMO mecanismo que fn_rls_shadow_check (mig 85, probado en sombra desde
--   mayo): primero request.jwt.claims->>'business_id' (futuro, etapa 2 JWT),
--   fallback header 'x-business-id' vía el GUC JSON request.headers (REGLA 3:
--   nunca request.header.x-...; PostgREST expone UN solo GUC JSON con todos
--   los headers, keys en minúscula). Encapsulado en fn_business_claim() para
--   que policies y shadow no puedan divergir.
--
-- HONESTIDAD SOBRE EL MODELO DE AMENAZA (documentado a propósito):
--   El header x-business-id lo pone el CLIENTE (la anon key es pública). Un
--   atacante que edite el header ve el tenant que declare. C2 NO es defensa
--   contra un atacante deliberado: es la red estructural contra el bug de
--   siempre — la query sin .eq('business_id') que leakea al 2º tenant
--   (REGLA 6, incidente zonas 15-jul). La defensa contra atacante llega en
--   etapa 2 (doble-login: business_id DENTRO del JWT firmado; el extractor ya
--   prioriza el JWT, no hay que tocar estas policies ese día).
--
-- FAIL-SAFE GLOBAL (qué pasa SIN header):
--   fn_business_claim() devuelve NULL → toda comparación con NULL es NULL →
--   fila invisible / write rechazado. Es decir: anon sin header = BLOQUEADO.
--   Eso es INTENCIONAL post-flip. Los paths server-side legítimos (edges,
--   pg_cron, print-server) usan service_role y no pasan por RLS. El pre-flip
--   check por tabla es: v_rls_shadow_daily sin sin_claim de la app en esa
--   tabla durante una semana limpia.
--
-- ORDEN RECOMENDADO DEL FLIP (una tabla por ventana, ver riesgos por tabla):
--   1. delivery_zones          (riesgo bajo; ya leakeó una vez — mayor ganancia)
--   2. delivery_settlements    (riesgo bajo; estampado server-side vivo)
--   3. delivery_events         (riesgo bajo; solo se cierra el SELECT)
--   4. business_config         (solo escrituras; SELECT sigue público)
--   5. orders                  (ALTO tráfico; PRE-REQ: backfill C0 + revisar Realtime)
--   6. staff                   (ÚLTIMA; PRE-REQ: RPC 108 probada en sombra +
--                               front migrado a login_por_telefono — FRENO 1)
--
-- FUERA DE ALCANCE: print_jobs (módulo Caja).
-- Tablas que QUEDAN COMO ESTÁN (decisión justificada):
--   · order_handoffs (mig 105): RLS enabled + CERO policies + acceso solo por
--     RPCs security definer con p_business_id validado adentro. Ya es MÁS
--     estricto que cualquier policy scopeada — agregar policies solo abriría
--     acceso directo que hoy no existe. No se toca.
--   · geocode_queue, feedback, login_attempts (mig 108): mismo patrón 0-policies.
-- =============================================================================


-- ─────────────────────────────────────────────────────────────────────────────
-- PARTE 0 — Extractor del claim (idéntico a fn_rls_shadow_check, mig 85)
-- ─────────────────────────────────────────────────────────────────────────────
-- JWT primero, header después; NULLIF('') distingue presente-vacío de ausente;
-- COALESCE('{}') banca GUC NULL (REGLA 3). El guard de formato uuid evita que
-- un header basura ("x-business-id: hola") tire 22P02 y rompa la query entera:
-- basura = claim NULL = mismo fail-safe que sin header.
CREATE OR REPLACE FUNCTION public.fn_business_claim()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN v::uuid
  END
  FROM (
    SELECT COALESCE(
      NULLIF(COALESCE(current_setting('request.jwt.claims', true), '{}')::json ->> 'business_id', ''),
      NULLIF(COALESCE(current_setting('request.headers',   true), '{}')::json ->> 'x-business-id', '')
    ) AS v
  ) s
$$;

COMMENT ON FUNCTION public.fn_business_claim() IS
  'F0-C2: tenant del request (jwt.business_id > header x-business-id). Mismo extractor que fn_rls_shadow_check. NULL si no hay claim o no es uuid.';


-- ─────────────────────────────────────────────────────────────────────────────
-- PARTE 1 — Políticas scopeadas (crear al lado de las abiertas = NO enforcea nada)
-- ─────────────────────────────────────────────────────────────────────────────
-- Nota de perf: el claim va como (SELECT fn_business_claim()) para que Postgres
-- lo evalúe UNA vez por query (InitPlan) y no por fila.

-- ── 1.1 orders ───────────────────────────────────────────────────────────────
-- NULL-tolerancia: los 3147 legacy con business_id NULL están verificados como
-- 7Tres7 (FRENO 2 del plan). El COALESCE(business_id, '7tres7') los mapea al
-- claim de 7Tres7 mientras dura la transición: NO son visibles para grupo-pico
-- ni para anon sin claim. El backfill C0 va ANTES del flip igual; el COALESCE
-- es cinturón + tirantes. Post backfill + NOT NULL: simplificar a igualdad pura.

-- Protege: que un tenant lea pedidos de otro (la clase del leak REGLA 6).
CREATE POLICY orders_tenant_select ON public.orders
  FOR SELECT TO anon, authenticated
  USING (COALESCE(business_id, 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid) = (SELECT public.fn_business_claim()));

-- Protege: que un insert quede estampado en el tenant del que llama (el BEFORE trigger estampa; el CHECK lo verifica).
CREATE POLICY orders_tenant_insert ON public.orders
  FOR INSERT TO anon, authenticated
  WITH CHECK (COALESCE(business_id, 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid) = (SELECT public.fn_business_claim()));

-- Protege: que un tenant marque entregado / edite pines / re-asigne pedidos de otro.
CREATE POLICY orders_tenant_update ON public.orders
  FOR UPDATE TO anon, authenticated
  USING      (COALESCE(business_id, 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid) = (SELECT public.fn_business_claim()))
  WITH CHECK (COALESCE(business_id, 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid) = (SELECT public.fn_business_claim()));

-- Protege: delete cross-tenant. Solo authenticated (hoy anon tampoco puede borrar orders — paridad).
CREATE POLICY orders_tenant_delete ON public.orders
  FOR DELETE TO authenticated
  USING (COALESCE(business_id, 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'::uuid) = (SELECT public.fn_business_claim()));

-- ── 1.2 staff ────────────────────────────────────────────────────────────────
-- staff.business_id: 11/11 poblado — sin NULL-tolerancia. OJO: el SELECT scopeado
-- sigue exponiendo pin_hash DENTRO del tenant → el flip de staff (Parte 2.6)
-- incluye el REVOKE de columna pin_hash. El login deja de leer staff directo:
-- pasa por la RPC login_por_telefono (mig 108, security definer) — FRENO 1.

-- Protege: leer cadetes/teléfonos/pines de otro tenant (hoy SELECT público total).
CREATE POLICY staff_tenant_select ON public.staff
  FOR SELECT TO anon, authenticated
  USING (business_id = (SELECT public.fn_business_claim()));

-- Protege: dar de alta staff en un tenant ajeno (insert_merchant es definer y no pasa por acá).
CREATE POLICY staff_tenant_insert ON public.staff
  FOR INSERT TO anon, authenticated
  WITH CHECK (business_id = (SELECT public.fn_business_claim()));

-- Protege: pisar GPS/status/tarifas de staff de otro tenant (hoy UPDATE público USING true).
CREATE POLICY staff_tenant_update ON public.staff
  FOR UPDATE TO anon, authenticated
  USING      (business_id = (SELECT public.fn_business_claim()))
  WITH CHECK (business_id = (SELECT public.fn_business_claim()));

-- (Sin DELETE: hoy tampoco existe policy de DELETE en staff — se borra solo server-side.)

-- ── 1.3 delivery_zones ───────────────────────────────────────────────────────
-- 9/9 poblado. Es LA tabla del incidente REGLA 6 (leak de zonas Grupo Pico al
-- editor de 7Tres7, v120): el enforcing acá hace ese leak imposible a nivel DB.

-- Protege: ver/cotizar con anillos de otro negocio.
CREATE POLICY delivery_zones_tenant_select ON public.delivery_zones
  FOR SELECT TO anon, authenticated
  USING (business_id = (SELECT public.fn_business_claim()));

-- Protege: crear zonas dentro de un tenant ajeno desde el editor.
CREATE POLICY delivery_zones_tenant_insert ON public.delivery_zones
  FOR INSERT TO anon, authenticated
  WITH CHECK (business_id = (SELECT public.fn_business_claim()));

-- Protege: la corrupción cruzada del editor (save que pisa anillos del otro tenant).
CREATE POLICY delivery_zones_tenant_update ON public.delivery_zones
  FOR UPDATE TO anon, authenticated
  USING      (business_id = (SELECT public.fn_business_claim()))
  WITH CHECK (business_id = (SELECT public.fn_business_claim()));

-- Protege: borrar anillos de otro negocio.
CREATE POLICY delivery_zones_tenant_delete ON public.delivery_zones
  FOR DELETE TO anon, authenticated
  USING (business_id = (SELECT public.fn_business_claim()));

-- ── 1.4 delivery_settlements ─────────────────────────────────────────────────
-- 129/129 poblado; trg_stamp_business_id estampa en BEFORE INSERT desde el
-- driver → el WITH CHECK ve el valor estampado aunque index.html no lo mande
-- (verificado: el INSERT del cierre en index.html NO manda business_id — no
-- hace falta tocar el front). Sin UPDATE/DELETE: hoy tampoco existen (paridad).

-- Protege: leer rendiciones/plata de cadetes de otro tenant.
CREATE POLICY delivery_settlements_tenant_select ON public.delivery_settlements
  FOR SELECT TO anon, authenticated
  USING (business_id = (SELECT public.fn_business_claim()));

-- Protege: insertar cierres estampados en otro tenant.
CREATE POLICY delivery_settlements_tenant_insert ON public.delivery_settlements
  FOR INSERT TO anon, authenticated
  WITH CHECK (business_id = (SELECT public.fn_business_claim()));

-- ── 1.5 business_config ──────────────────────────────────────────────────────
-- Acá el tenant ES la fila: no hay business_id, el scope es id = claim.
-- El SELECT público ("Public read business_config", USING true) SE MANTIENE:
-- las apps anon leen su config por slug ANTES de tener claim (bootstrap) y la
-- fila no guarda secretos (los secrets viven en edge secrets). Lo que se
-- cierra es la ESCRITURA: hoy cualquier authenticated edita cualquier config.
-- INSERT queda SIN policy para anon/authenticated: el alta de merchants es
-- SOLO vía insert_merchant (RPC security definer, mig 66) — a propósito.

-- Protege: que un tenant edite la config (fees, horarios, flags autodeliver) de otro.
CREATE POLICY business_config_tenant_update ON public.business_config
  FOR UPDATE TO anon, authenticated
  USING      (id = (SELECT public.fn_business_claim()))
  WITH CHECK (id = (SELECT public.fn_business_claim()));

-- (Sin DELETE: nadie borra merchants desde el cliente. Server-side only.)

-- ── 1.6 delivery_events ──────────────────────────────────────────────────────
-- 233/233 poblado. Se escribe SOLO server-side (fn_order_to_event,
-- fn_staff_status_to_event, autodeliver — todas SECURITY DEFINER, verificado
-- prosecdef=true) → no necesita policy de INSERT: los definer no pasan por RLS
-- del caller. Lo único abierto hoy es delivery_events_select_all (USING true);
-- se reemplaza por SELECT scopeado — la app lo usa en _renderAutoStrip (tira
-- de auto-entregados con Deshacer).

-- Protege: leer el timeline de eventos de entrega de otro tenant.
CREATE POLICY delivery_events_tenant_select ON public.delivery_events
  FOR SELECT TO anon, authenticated
  USING (business_id = (SELECT public.fn_business_claim()));


-- ─────────────────────────────────────────────────────────────────────────────
-- PARTE 2 — FLIP por tabla (DROP de las policies abiertas) — VENTANA SUPERVISADA
-- ─────────────────────────────────────────────────────────────────────────────
-- Ejecutar UN bloque por ventana, en el orden 1→6. Antes de cada bloque:
--   a) v_rls_shadow_daily sin sin_claim de las apps propias en esa tabla (7 días).
--   b) Rollback de esa tabla (Parte 3) abierto en otra pestaña.
-- Después de cada bloque: smoke con la app real (cadete + panel + Caja).

-- ── FLIP 2.1 · delivery_zones ────────────────────────────────────────────────
-- Riesgo: match_zone_by_coords es SECURITY INVOKER (verificado) → si algún
-- CLIENTE la llama sin header, ve 0 zonas (los edges la llaman con
-- service_role, esos siguen). Smoke: cotizar un delivery + abrir el editor.
-- DROP POLICY "delivery_zones anon all"    ON public.delivery_zones;  -- (ALL, authenticated, USING true)
-- DROP POLICY "delivery_zones anon select" ON public.delivery_zones;
-- DROP POLICY "delivery_zones anon insert" ON public.delivery_zones;
-- DROP POLICY "delivery_zones anon update" ON public.delivery_zones;
-- DROP POLICY "delivery_zones anon delete" ON public.delivery_zones;

-- ── FLIP 2.2 · delivery_settlements ──────────────────────────────────────────
-- Riesgo: bajo. Cierre manual del cadete lleva header (cliente v99+); el cron
-- auto-close-shifts usa service_role. Smoke: "Mis cierres 30d" + un cierre real.
-- DROP POLICY "settlements anon select" ON public.delivery_settlements;
-- DROP POLICY "settlements anon insert" ON public.delivery_settlements;

-- ── FLIP 2.3 · delivery_events ───────────────────────────────────────────────
-- Riesgo: bajo. Solo lectura de la tira auto-entregados; los writes son definer.
-- Smoke: _renderAutoStrip con un auto-entregado del día.
-- DROP POLICY "delivery_events_select_all" ON public.delivery_events;

-- ── FLIP 2.4 · business_config ───────────────────────────────────────────────
-- Riesgo: medio-bajo. El SELECT público queda. Se pierde el write "full" de
-- authenticated → Admin/Caja deben mandar x-business-id en TODO update de
-- config (pusheado 6-jul; verificar en shadow ANTES). Los flips de flags por
-- SQL directo (autodeliver, pin_detector) van como postgres → bypasean, siguen.
-- DROP POLICY "Authenticated full access" ON public.business_config;

-- ── FLIP 2.5 · orders ────────────────────────────────────────────────────────
-- PRE-REQUISITOS DUROS:
--   1) C0 backfill de orders.business_id COMPLETO (hoy 3147 NULL). El COALESCE
--      de la policy tolera NULLs (los mapea a 7Tres7), pero flipear con la
--      deuda viva es pedir sorpresas — backfill primero igual (FRENO 2: el
--      NOT NULL va después, aparte).
--   2) REALTIME: la suscripción realtime de orders (app cadete + Caja) evalúa
--      RLS en el contexto del socket, DONDE NO HAY request.headers → claim
--      NULL → los eventos realtime DEJAN de llegar al anon hasta que el
--      business_id viaje en el JWT (etapa 2). Decidir ANTES del flip:
--      (a) aceptar degradación a polling (verificar que los refresh por
--      intervalo cubren la operación), o (b) flipear orders recién con el
--      doble-login JWT vivo. NO flipear orders sin decidir esto.
-- Riesgo restante: es la tabla de mayor tráfico del ecosistema (Online, Caja,
-- Mozo, Admin, Cadete). El shadow debe estar limpio para TODAS las apps, no
-- solo Cadete.
-- DROP POLICY "Anon select own orders"      ON public.orders;
-- DROP POLICY "Anon insert orders"          ON public.orders;
-- DROP POLICY "orders anon update tracking" ON public.orders;
-- DROP POLICY "Authenticated full access"   ON public.orders;

-- ── FLIP 2.6 · staff — ÚLTIMA (FRENO 1) ──────────────────────────────────────
-- PRE-REQUISITOS DUROS:
--   1) RPC login_por_telefono (mig 108) aplicada y PROBADA EN SOMBRA contra
--      logins reales (Nico encargado con PIN + un cadete sin PIN).
--   2) Front (index.html) migrado: el login usa la RPC, NO lee staff directo.
--   3) Auditar los otros lectores de staff sin header: onboard.html paso 3
--      (lista de cadetes por fetch REST) y cualquier SELECT del panel.
-- staff es la única "tabla que mata" de Cadete OK: si esto sale mal no entra
-- nadie. Por eso va última y con la puerta de servicio (RPC definer) ya viva.
-- DROP POLICY "Staff lectura publica"        ON public.staff;
-- DROP POLICY "Staff insert autenticados"    ON public.staff;
-- DROP POLICY "Staff update autenticados"    ON public.staff;
-- DROP POLICY "staff anon update cadete app" ON public.staff;
--
-- En la MISMA ventana del flip de staff: pin_hash deja de ser legible por
-- clientes incluso dentro del tenant (la RPC definer sigue leyéndolo):
-- REVOKE SELECT (pin_hash) ON public.staff FROM anon, authenticated;
-- (Rollback del revoke: GRANT SELECT (pin_hash) ON public.staff TO anon, authenticated;)


-- ─────────────────────────────────────────────────────────────────────────────
-- PARTE 3 — ROLLBACK por tabla (revierte el flip: recrea las abiertas tal cual hoy)
-- ─────────────────────────────────────────────────────────────────────────────
-- Definiciones copiadas del dump de pg_policies del 16-jul-2026. Cada bloque
-- también dropea las scopeadas por si se quiere volver a foja cero total.

-- ── ROLLBACK delivery_zones ──────────────────────────────────────────────────
-- DROP POLICY IF EXISTS delivery_zones_tenant_select ON public.delivery_zones;
-- DROP POLICY IF EXISTS delivery_zones_tenant_insert ON public.delivery_zones;
-- DROP POLICY IF EXISTS delivery_zones_tenant_update ON public.delivery_zones;
-- DROP POLICY IF EXISTS delivery_zones_tenant_delete ON public.delivery_zones;
-- CREATE POLICY "delivery_zones anon all"    ON public.delivery_zones FOR ALL    TO authenticated USING (true);
-- CREATE POLICY "delivery_zones anon select" ON public.delivery_zones FOR SELECT TO anon USING (true);
-- CREATE POLICY "delivery_zones anon insert" ON public.delivery_zones FOR INSERT TO anon WITH CHECK (true);
-- CREATE POLICY "delivery_zones anon update" ON public.delivery_zones FOR UPDATE TO anon USING (true) WITH CHECK (true);
-- CREATE POLICY "delivery_zones anon delete" ON public.delivery_zones FOR DELETE TO anon USING (true);

-- ── ROLLBACK delivery_settlements ────────────────────────────────────────────
-- DROP POLICY IF EXISTS delivery_settlements_tenant_select ON public.delivery_settlements;
-- DROP POLICY IF EXISTS delivery_settlements_tenant_insert ON public.delivery_settlements;
-- CREATE POLICY "settlements anon select" ON public.delivery_settlements FOR SELECT TO anon USING (true);
-- CREATE POLICY "settlements anon insert" ON public.delivery_settlements FOR INSERT TO anon WITH CHECK (true);

-- ── ROLLBACK delivery_events ─────────────────────────────────────────────────
-- DROP POLICY IF EXISTS delivery_events_tenant_select ON public.delivery_events;
-- CREATE POLICY "delivery_events_select_all" ON public.delivery_events FOR SELECT USING (true);

-- ── ROLLBACK business_config ─────────────────────────────────────────────────
-- DROP POLICY IF EXISTS business_config_tenant_update ON public.business_config;
-- CREATE POLICY "Authenticated full access" ON public.business_config FOR ALL
--   USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');
-- ("Public read business_config" no se toca en el flip → no necesita rollback.)

-- ── ROLLBACK orders ──────────────────────────────────────────────────────────
-- DROP POLICY IF EXISTS orders_tenant_select ON public.orders;
-- DROP POLICY IF EXISTS orders_tenant_insert ON public.orders;
-- DROP POLICY IF EXISTS orders_tenant_update ON public.orders;
-- DROP POLICY IF EXISTS orders_tenant_delete ON public.orders;
-- CREATE POLICY "Anon select own orders"      ON public.orders FOR SELECT USING (true);
-- CREATE POLICY "Anon insert orders"          ON public.orders FOR INSERT WITH CHECK (true);
-- CREATE POLICY "orders anon update tracking" ON public.orders FOR UPDATE TO anon USING (true) WITH CHECK (true);
-- CREATE POLICY "Authenticated full access"   ON public.orders FOR ALL
--   USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- ── ROLLBACK staff ───────────────────────────────────────────────────────────
-- GRANT SELECT (pin_hash) ON public.staff TO anon, authenticated;  -- revierte el REVOKE del flip
-- DROP POLICY IF EXISTS staff_tenant_select ON public.staff;
-- DROP POLICY IF EXISTS staff_tenant_insert ON public.staff;
-- DROP POLICY IF EXISTS staff_tenant_update ON public.staff;
-- CREATE POLICY "Staff lectura publica"        ON public.staff FOR SELECT USING (true);
-- CREATE POLICY "Staff insert autenticados"    ON public.staff FOR INSERT WITH CHECK (true);
-- CREATE POLICY "Staff update autenticados"    ON public.staff FOR UPDATE USING (true);
-- CREATE POLICY "staff anon update cadete app" ON public.staff FOR UPDATE TO anon USING (true) WITH CHECK (true);

-- ── ROLLBACK total (además de lo anterior, si se quiere borrar el extractor) ──
-- DROP FUNCTION IF EXISTS public.fn_business_claim();
-- (Solo si NINGUNA policy scopeada quedó viva — las policies dependen de la función.)

-- =============================================================================
-- FIN — PROPUESTA NO APLICADA. Nada de este archivo corrió contra la DB.
-- =============================================================================
