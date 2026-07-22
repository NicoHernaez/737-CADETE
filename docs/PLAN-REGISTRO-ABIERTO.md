# Plan — Registro Self-Service Abierto (cadeteok.com)

> Vive en el repo, no en la conversación (lección de la spec fantasma).
> Creado 2026-07-16. Estado verificado en DB `yfdustfjfmifvgybwinr`.
>
> **Meta (decisión de Nico, definitiva):** cualquiera —negocio, cadete individual o grupo— se
> registra solo desde cadeteok.com y opera. Sin demos, sin listas, sin Nico en el medio. Todo lo
> demás se ordena detrás de esto.

## Principio de orden
**Primero blindar (aislamiento por DB = C3 enforcing), después abrir las puertas.** Tenants
desconocidos exigen aislamiento estructural, no buena conducta por-query. C3 no es paralelo al
registro abierto: es su **pre-condición dura**.

## Alcance (definiciones duras)
- **Base compartida por ahora.** Cadete OK sigue en la DB compartida del ecosistema 7Tres7.
  **Base propia = migración planificada post-masa de negocios, NO ahora.**
- **`print_jobs` / print-server = FUERA DE ALCANCE (módulo Caja / 737).** No se escribe política RLS
  para esa tabla, no entra al flip de C3, no es "tabla que mata" de Cadete OK. Se resuelve por fuera,
  otro día, con criterio del módulo Caja. El pendrive del print-server **no es tarea de este plan**.

## Prioridad GTM (decisión de Nico): GRUPO PRIMERO
El objetivo comercial es el **grupo de cadetes**, no el negocio. El grupo se da de alta
**MANUALMENTE (Nico)**, así que **NO depende de captcha ni del relink público de la landing**.
**El grupo puede ir a producción antes del lanzamiento público de negocios.**
- **✅ 16-jul noche: `_z2Save` PROBADO contra la base** (post-cierre de ventana, REST como anon =
  camino real del browser): GP insertó SU zona con SU business_id y SU centro (201) · cross-tenant
  RECHAZADO por RLS (42501) · regresión 7Tres7 OK (201, su centro) · cada tenant lee 0 ajenas ·
  residuo 0. **Paso 1 del camino crítico del grupo: CERRADO.**
- **✅ 16-jul noche — PASOS 2 y 3 del grupo CERRADOS (flujo probado en el deploy real sobre GP):**
  - **Paso 2:** intake-key auto-provisionada (mig 109: `provision_intake_integration` sin grant a
    clientes + `insert_merchant` v3 devuelve la key UNA vez + despacho la persiste). Probado: alta
    courier_group en rollback (hash autentica) + E2E real GP vía edge (pedido nace GP, 0 print_jobs).
  - **Paso 3:** onboard con "Creá tu grupo / cadetería" (courier_group) + éxito muestra key/link ·
    despacho gatea organizador (encargado/a; cadete rebota con mensaje) + Equipo por teléfono
    (alta scopeada, duplicado rechazado). Flujo browser completo: org entra → 2 cadetes por tel →
    pedido intake con `origin` (aprende en `business_config.origins`) → asignación UI (REGLA 1)
    → 0 print_jobs → residuo cero. Detalle contrato edge: origen = `body.origin`/`origen`
    (NO `origin_label` top-level).
- **🏁 PASO 4 COMPLETO (16-jul noche) — app.cadeteok.com VIVO: la app del grupo está operativa
  punta a punta (alta → key → cadetes por teléfono → pedidos → asignar), aislada de 7Tres7.**
  Verificación final: `app.cadeteok.com/` → 307 → `/despacho` · 200 con SSL válido
  (`ssl_verify: 0`) · login organizador por el dominio nuevo OK (browser real) · dominio viejo
  200 en paralelo · captura tomada. Nota de origen: la intake_key persiste en localStorage POR
  ORIGEN — el organizador real la recibe en el link del onboarding (que ya emite el dominio
  nuevo), no hay bug. **Mejoras de la primera prueba de Nico → `docs/REDISENO-DESPACHO-V2.md`
  (CONCEPTO, 3 cajones: A UX / B producto-bloqueado-por-charla / C estética).**
- **(histórico) 16-jul — PASO 4 (lado código) APLICADO:** `vercel.json` con redirect `/`→`/despacho`
  SOLO para host `app.cadeteok.com` (307, el dominio viejo intacto — verificado: /despacho 200,
  app 200 v125, /onboard 200, query preservado) + onboarding emite
  `https://app.cadeteok.com/despacho?intake_key=…`. **Pendiente: pasos manuales de Nico**
  (Vercel→Settings→Domains agrega `app.cadeteok.com` + CNAME `app`→`cname.vercel-dns.com` en
  name.com) → al confirmar "Valid Configuration", verificación final del subdominio y cierre:
  **app del grupo operativa punta a punta (alta → key → cadetes por teléfono → pedidos → asignar),
  aislada de 7Tres7.**
  Aclaración histórica: `cleanUrls` NO fue cambio fantasma — está en `vercel.json` desde el commit
  fundacional (`1affea2`, 15-abr-2026); los checks por curl deben usar URLs limpias.
- **📌 PRÓXIMO PASO (al retomar):** (1) llenar el grupo REAL por el camino pavimentado — Nico da
  el alta en `/onboard` → "Creá tu grupo" y suma a los 8 por teléfono desde `app.cadeteok.com/despacho`
  (+ charla con los 8 = destraba cajón B del rediseño); (2) `docs/REDISENO-DESPACHO-V2.md` cajón A
  (diseño primero); (3) la ventana corta de abajo para flipear `orders`/`staff`.
- **📋 PRÓXIMA VENTANA CORTA (pre-req del registro PÚBLICO, NO del grupo) — AVANCE 21-jul:**
  - **Online claim: EVIDENCIA DE RESUELTO.** Shadow 17→20-jul: **cero** INSERTs `online/orders/sin_claim`
    con tráfico real (13-25 pedidos web_app/día). El 16-jul eran 9/9 sin claim.
    - **📋 CHECKLIST PRE-FLIP — ÍTEM OBLIGATORIO: ✅ RESUELTO 21-jul.** El commit es **`ff2815a`
      de 7Tres7-Online (16-jul 10:19 ART)** — "fix(P1): scope business_config por slug". Root del
      claim caído: el alta de Grupo Pico (15-jul) rompió el `.single()` sin filtro de
      `business_config` → `businessConfig = null` → el wrapper no tenía `id` para armar
      `x-business-id` → checkout sin claim. El fix scopeó por slug y el claim volvió de rebote
      (shadow limpio desde el 17-jul, día UTC).
      **QUÉ LO PUEDE ROMPER DE NUEVO:** el claim de Online DEPENDE de que `businessConfig` cargue —
      cualquier falla de carga de config (otro tenant nuevo + query sin scope, 406, blip de red en
      la pre-carga) vuelve a dejar INSERTs sin claim. Post-flip esa clase de regresión **ROMPE el
      checkout visible** (RLS rechaza el INSERT), no degrada silencioso → razón extra para el
      monitoreo post-flip y para decidir el fallback ANTES del flip.
  - **Login RPC en despacho: ✅ HECHO 21-jul** (`despacho.html` v1: 2 pasos vía `login_por_telefono`,
    PIN obligatorio del organizador, SELECT directo a staff RETIRADO del login).
    - **⚠️ PARCHE TEMPORAL (divergencia conocida, decisión Nico 21-jul):** ante un teléfono organizador
      en 2 negocios, el despacho hoy PREFIERE el tenant `courier_group` automáticamente (y la app
      prefiere 7Tres7 vía `LOGIN_PREFER_BIZ`). La spec `SPEC-ONBOARDING-NAVEGACION` §1 manda
      **CHOOSER** ("¿a cuál entrás?") — el usuario elige, no la app. Se resuelve con el chooser de
      **Etapa E**; NO cambiar hoy.
  - **RPC definer para onboard-equipo: ✅ APLICADA 21-jul** (mig `wizard_equipo_staff_rpc`, smoke
    W1-W5 verde). El wizard ya la consume RPC-first; el fallback al SELECT directo muere solo con el flip.
  - **PIN del organizador en el alta: ✅ HECHO 21-jul** (`onboard.html`: campo obligatorio en P4 →
    `manager.pin_hash`; cerraba el agujero de encargados self-service que nacían sin PIN = bloqueados por la RPC).
  - **Diagnóstico pre-flip de `orders`: ✅ mig 111 APLICADA 21-jul** (`shadow_rol_diagnostico`:
    `rol` del JWT en el contador shadow → distingue service_role benigno vs anon-que-se-rompe en los
    40-70 UPDATEs/día sin claim). **Lectura del veredicto: 22-jul** (query en el archivo de la mig).
  → restan para la ventana de flip: lectura 111 verde + commit Online identificado (obligatorio) +
    F5 en las 5 PCs de Caja + decisión Realtime + retiro del fallback legacy de index.html.
- **🟢🟢 VENTANA EJECUTADA 22-jul (dale de Nico, PCs de Caja apagadas) — `orders` Y `staff` ENFORCING:**
  - **Lectura 111 = VERDE con servicio real** (25 pedidos 21-jul): todo sin_claim de `orders` fue
    `service_role`/(interno), **cero anon** → flip habilitado por datos.
  - **Migs aplicadas:** `c3_flip_orders_enforcing` (DROP de las 4 abiertas + **NOT NULL de
    `orders.business_id`** — FRENO 2 cerrado, 0 NULL sobre 4396) y `c3_flip_staff_enforcing`
    (DROP de las 4 abiertas). Rollback por tabla = 107 PARTE 3, intacto.
  - **Smokes (rol anon simulado + rollback en writes):** orders con claim 7Tres7 = 4396 / sin claim
    = 0 / claim GP = 0 · UPDATE con claim 1 fila, sin claim 0 · staff con claim = 11 / sin claim = 0 /
    GP = 0 · `login_por_telefono` como anon → `requiere_pin` · **E2E browser prod: login v136 →
    "Hola Nico, ingresá tu PIN"**.
  - **Decisión Realtime: polling puente CAD-01 alcanza** (30s app cadete + Caja; Mozo 45s). No se
    espera C1/JWT para esto.
  - **Fixes de lectores/escritores sin claim que el flip destapó (4 repos, pusheados y vivos):**
    Cadete v136 (fallback legacy del login RETIRADO — RPC-only — + `initFromSession` siembra el claim
    antes del SELECT de restore) · Mozo v2.0.7 (`businessId` se resuelve ANTES del `Promise.all` de
    `loadAll` — el primer load leía orders/staff sin claim) · Admin (`addWaiter` estampa `business_id`
    — staff no tiene trigger de estampado) · Brigada AI (`getBusinessId` scopeado por slug, REGLA 7).
  - **⚠️ CHOOSER ETAPA E — PRIORIDAD SUBE OTRO ESCALÓN (22-jul):** SEGUNDO caso real
    multi-fila: el teléfono de Nico (2302515656) ahora vive en 7Tres7 (encargado) Y en el
    tenant "nico" (`cadete-nico-424ba0`, cadete-solo, SE CONSERVA como dogfooding suyo del
    lado intake). Hoy: la app lo prefiere encargado-7Tres7 (panel) · el despacho lo rebota
    (rol cadete) · su sombrero "dueño nico" solo opera por el alias `envio-para-nico`. La
    vista cadete del tenant "nico" queda INACCESIBLE hasta el chooser.
  - **⚠️ DEUDA NOMBRADA (22-jul, rediseño intake): `customers` → RLS enforcing** — red doble
    del lookup por teléfono del form público (hoy la garantía es el WHERE por tenant del edge)
    + cierre del legacy `Anon select customers` (cualquier anon del ecosistema puede leer la
    tabla). Misma familia que el REVOKE de `pin_hash`: no urgente, no olvidable. Pre-req del
    flip: barrer lectores/escritores de `customers` en los 4 repos (Caja/Online la usan VIVA).
  - **⚠️ DEUDA NUEVA — REVOKE de `pin_hash` DIFERIDO:** Caja(:7210)/Mozo(:531)/Admin(:2672) hacen
    `select('*')` sobre staff → el column-level REVOKE les rompería la query entera. Además existe la
    columna **`pin` plana** (Caja/Admin la leen) que habría que revocar junta. Pasada dedicada
    cross-repo: select explícito en las 3 apps → REVOKE `pin` + `pin_hash`. Mientras tanto ambos
    quedan legibles SOLO dentro del tenant (igual que ayer; cross-tenant ya es imposible).
  - **Monitoreo post-flip:** servicio de esta noche = primera prueba real (Caja F5 implícito al
    prender, Online checkout, Manuel login). Ante emergencia: rollback por tabla en 107 PARTE 3.
- **Camino crítico del grupo (c):** C3 (aislamiento) + fix edición de zonas (`_z2Save` con
  `business_id`) + auto-provisionar intake-key + rol de organizador + agregar-cadete-por-teléfono.
  (Ver inventario §Inventario-c.)

---

## Gate B4 — veredicto (leído 16-jul contra `v_rls_shadow_daily` + `rls_shadow_violations`, historia completa)
- **Cero fugas cross-tenant reales.** En toda la historia, solo dos `claim_mismatch`, ninguno es una
  app de un tenant tocando datos de otro:
  - **print-server → `print_jobs`** (12, hoy): el print-server físico manda `x-business-id` de
    grupo-pico pero toca `print_jobs` de 7Tres7 = misconfig del pendrive. **FUERA DE ALCANCE (Caja).**
    No cruzó ningún dato (toca filas propias de 7Tres7 con etiqueta equivocada). No es problema de
    este plan.
  - **encargado → `customers`** (9, viejo 2-3 jul, `row_business_id=null`): tabla compartida legacy,
    benigno.
- Resto = `sin_claim` server-side (catálogo B3) + online orders/customers de browser convergiendo.
- **Verdicto: leak-verde.** El único blocker que el shadow marcó era de Caja (print_jobs), fuera de
  nuestro alcance. Para las tablas de Cadete OK: sin fugas.

---

## ORDEN DE FUEGO

### FASE 0 — C3: la red de aislamiento (gate de todo)
Pre-requisitos y pasos (nada se flipea sin ventana de local cerrado + rollback):
1. **C0 · Backfill `orders.business_id` — ✅ HECHO 16-jul** (dale de Nico): 3147 NULL → 7Tres7 con
   `SET LOCAL session_replication_role='replica'`. Verificado: 0 NULL restantes, total 7Tres7 = 4162
   (cuadra exacto), 0 triggers disparados (`updated_at` intacto), 0 reprints (los únicos print_jobs
   de la ventana eran del pedido #4232 en vivo). **`NOT NULL` sigue SIN aplicar** (FRENO 2) — va en
   la ventana del flip. Hallazgo del Agente A que lo hace doblemente seguro: existe
   **`trg_orders_stamp_business_id`** (BEFORE INSERT) que estampa `fn_singleton_business_id()`
   cuando viene NULL → ningún INSERT vivo puede meter NULL. Las 12+ superficies auditadas: riesgo
   cero (Mozo y merchant-intake estampan explícito; Online/Caja se apoyan en el trigger — hardening
   white-label = estampar tenant de sesión, deuda post-NOT-NULL). Empírico: 0 NULL desde 25-jun
   (970 pedidos).
2. **C2 · Políticas RLS de aislamiento — ✅ REDACTADAS 16-jul (PROPUESTA, NO aplicadas):**
   `database/107_c2_politicas_rls_PROPUESTA.sql` (extractor `fn_business_claim()` calcado de
   `fn_rls_shadow_check`; PARTE 1 crear = inocua, PARTE 2 flip por tabla comentada, PARTE 3
   rollback exacto) + `database/108_login_por_telefono_PROPUESTA.sql` (FRENO 1: RPC 2 pasos con
   `login_status`, rate-limit 5/min, nunca devuelve `pin_hash`, prueba en sombra S1-S8).
   **Riesgo mayor documentado: Realtime de `orders`** — el socket no lleva `request.headers`, así
   que post-flip los eventos realtime al anon dejan de llegar hasta que el claim viaje en JWT.
   Decidir ANTES del flip de orders (¿polling alcanza? ¿esperar doble-login C1?).
   **Honestidad:** el header es spoofeable (anon key pública) — C2 protege contra la clase REGLA 6
   (query sin scope), no contra un atacante; esa defensa llega con el JWT (C1).
   **✅ APLICADO 16-jul (dale de Nico, paso ①):** 107 PARTE 0+1 (extractor + 15 policies permisivas
   que se OR-ean = nada enforcea) + 108 completa (RPC + rate-limit; nadie la llama aún). Prueba en
   sombra S1-S9b: **todas verdes** contra logins reales (Nico encargado + Manuel cadete + multi-fila
   + encargado-sin-pin, fixtures auto-revertidas, residuo cero, policies abiertas intactas).
   **✅ Paso ② COMPLETO 16-jul (dale de Nico):** login de `index.html` migrado a la RPC (build
   **v125**, commit `a42e070`), con `USE_LOGIN_RPC=true` y el camino viejo INTACTO como fallback
   automático (warn `[login] ⚠️ … FALLBACK` grepeable). El browser ya no recibe `pin_hash`.
   Multi-fila prefiere 7Tres7 (TODO chooser = Etapa E). Probado en vivo: PIN tipeado E2E (fixture
   temporal, keypad real), cadete sin PIN directo (suplente), fallback forzado con red rota — y
   **cierre definitivo: Nico entró con su PIN real en producción (16-jul, confirmado por él).**
   Pendiente antes de ③: un par de días de observación (grep del warn de fallback) → retirar el
   fallback → recién ahí `staff` queda candidata a su flip (107 FLIP 2.6, ventana cerrada).

## GATE del registro público (decisión de Nico, 16-jul)
**Registro público 100% abierto ⟶ requiere C1 (JWT).** C2 (header) mata bugs de scope, NO atacante
spoofeando anon key. Grupo-first = alta manual, sin terceros hostiles todavía → C2-ahora/C1-después
es válido; **abrir registro anónimo sin C1 es prematuro.**

**Decisión pendiente pre-flip-orders:** Realtime post-flip: ¿polling puente o esperar C1? —
resolver **antes de flipear `orders`**, no antes.
3. **C3 · Flip a enforcing** tabla por tabla, en ventana de local cerrado, rollback por tabla.
   - **`staff` es la única "tabla que mata" de Cadete OK → se flipea ÚLTIMA**, con su pre-req
     verificado (la RPC de login probada en sombra contra logins reales).
   - (`print_jobs` NO participa: fuera de alcance, Caja.)
   - **🟢 VENTANA 16-jul (local cerrado, Nico presente) — FLIPEADAS 4/6:**
     `delivery_zones` ✅ (7Tres7=5/0 ajenas · GP=4/0 · sin claim=0 — el leak del 15-jul ya es
     imposible a nivel DB) · `delivery_settlements` ✅ (129/129 con claim, 0 sin claim) ·
     `delivery_events` ✅ (233/233, motor definer intacto) · `business_config` ✅ (SELECT público
     queda, UPDATE propia=1/ajena=0). Pre-checks que lo habilitaron: cadena de zonificación
     DEFINER, cero clientes llamando funcs de zona, Caja/cadete/encargado con claim dinámico.
   - **🔴 `orders` NO FLIPEADA — blocker encontrado en el pre-check:** el 16-jul el **100% de los
     INSERTs de Online entraron SIN claim** (9/9; 15-jul 6/10) — el wrapper arma `x-business-id`
     desde `businessConfig.id` y no está resuelto al momento del checkout. Flipear = matar el
     checkout de Online. **Pre-req nuevo:** fix en Online (resolver el claim antes del INSERT o
     fetch de id por slug) + días de shadow limpio. El polling puente SÍ existe (CAD-01, 30s,
     app cadete + Caja). Caja además tiene pestañas viejas sin header (26 UPDATEs el 16-jul) →
     F5 en las 5 PCs antes del flip.
   - **🟡 `staff` — los 2 lectores sin claim, RESUELTOS EN CÓDIGO 21-jul:** `despacho.html`
     migrado a la RPC `login_por_telefono` (2 pasos + PIN, SELECT directo retirado del login) y
     **`onboard.html?equipo`** cableado a la RPC definer `wizard_equipo_staff` (mig 110 PROPUESTA,
     falta dale + apply; mientras tanto cae al SELECT directo, que muere solo el día del flip).
     Pre-req restante para flipear staff: aplicar mig 110 + decidir el retiro del fallback legacy
     del login de `index.html` (observación del warn desde el 16-jul).

### FASE 1 — Primera puerta pública: NEGOCIO (a) — **motor COMPLETO 21-jul (B1)**
Flujo dos velocidades vivo (n1-n3: rubro + email opcional + cascada + PIN + trial 60 + payment_methods).
Falta SOLO para abrirla al público: relink landing→`onboard` [S] + captcha/rate-limit [M] (y C1/JWT
según el GATE del registro público).

### FASE 2 — Segunda puerta: GRUPO (c) — **REDISEÑADA 21-jul (B2): ya no es puerta del onboard**
El grupo se crea desde la cuenta del CADETE ("👥 Crear grupo" en su app, RPC
`crear_grupo_desde_cadete`): PIN por escalada + herencia de precios + un grupo por creador v0.
El grupo real entra así: el cadete que lidera se registra en "Soy cadete" → crea el grupo → suma
a los 8 por teléfono desde el despacho. Membresía única v0 sigue igual.
**⚠️ Consecuencia:** el creador de grupo es multi-fila REAL desde el día uno (fila cadete + fila
admin) → la divergencia del chooser (abajo) quedó AGRAVADA: la app cadete elige fila arbitraria
fuera de 7Tres7. El chooser de Etapa E sube de prioridad.

### FASE 3 — CADETE multi-negocio de verdad (b) = la tesis (Etapa E de F0)
El refactor de identidad (separar persona de membresía, login multi-tenant, cablear
`cadete_business_terms`). Va último; (a) y (c) abren con membresía única sin él.

---

## Blocker estructural que ordena (b) al final
- **Identidad = fila = tenant.** `staff.business_id` es un solo uuid; un cadete en 2 negocios = 2
  filas. El login `.in('phone').limit(1)` agarra un tenant arbitrario, y los guards
  `.maybeSingle()` de `encargado.js` **explotan con 2 filas**. "Una cuenta, varios negocios" está
  roto **por código**, no por schema.
- **`staff.phone` NO es UNIQUE** (solo `staff_pkey`, `chk_encargado_email`, `staff_role_lowercase` +
  índice plano `idx_staff_phone`). El CONTEXT-PACK decía "phone (UNIQUE)" — **corregido**.
- **RLS de `staff` abierta de par en par:** `SELECT` público, `INSERT` público `WITH CHECK true`,
  `UPDATE` anon. Cualquier anónimo lee/inserta staff de cualquier tenant. **Cerrarlo es parte de C2**
  (con la RPC de login, FRENO 1).

---

## Inventario fino

### Inventario-a — NEGOCIO
- **EXISTE:** `insert_merchant(payload jsonb)` (`database/66`, `security definer`, anon) crea atómico
  `business_config` + encargado `staff` + zonas scopeadas + primer cadete opcional. Wizard
  `onboard.html` lo ejerce. B-thin `despacho.html` scopeado usable. Tab Perfil (`set_business_profile`,
  mig 98) scopeada.
- **FALTA (rojo):** landing manda leads no crea tenant [S relink]; sin auth del dueño [M PIN / L JWT];
  sin captcha/rate-limit [M]; trial 14≠60 y nadie lo hace valer [S+M]; `_z2Save` no estampa
  `business_id` + centro hardcodeado 7Tres7 → no edita zonas post-alta [M]; Perfil phone-gated a Nico
  [M]; intake-key no auto-aprovisionada [M].

### Inventario-c — GRUPO (prioridad GTM)
- **EXISTE:** enum `courier_group` vivo; `insert_merchant` acepta `operator_type`; B-thin
  `despacho.html` = panel de organizador funcional (login teléfono→`business_id`, pedidos/asignar/
  flota/pozo v0); `merchant_integrations` (intake de pedidos); `business_config.origins`.
- **FALTA (rojo, = camino crítico):** onboard.html no ofrece "Creá tu grupo" (fuerza
  `restaurant_with_fleet`) [S]; sin rol/gating de organizador (cualquier `staff` con la URL entra al
  B-thin) [M]; sin link/token de invitación de cadetes [M-L]; sin "agregar por teléfono" desde el
  B-thin [S-M]; intake-key no auto [M]; `_z2Save` (compartido con a) [M].

### Inventario-b — CADETE INDIVIDUAL
- **EXISTE:** login por teléfono; `cadete_business_terms` (tabla de membresía, mig 70, **dormida**,
  0 filas); funnel de leads (`interested_couriers`, `landing_leads type=courier`).
- **FALTA (rojo):** no existe self-registro (login dead-end "pedile al encargado"); **modelo
  identidad=fila=tenant** roto por código (login arbitrario + `.maybeSingle()` explota) [L refactor];
  asociación bidireccional no operativa [L]. = **Etapa E de F0**.

---

## Los tres frenos (auditoría de Nico, incorporados)

### FRENO 1 — `staff` sin romper login
Al cerrar la RLS de `staff`, el ingreso NO puede romperse: hoy el front lee `staff` por teléfono con
anon key ANTES de saber su tenant. Si cerramos staff "por tenant", no entra nadie.
- **Reemplazo:** RPC `security definer` `login_por_telefono(p_phone, p_pin_hash)` rate-limited que
  devuelve SOLO la(s) fila(s) del que llama (nunca `pin_hash`, nunca staff ajeno). El front ya
  hashea el PIN con SHA-256 (`hashPin`, `index.html:1400`) → la RPC recibe el **hash**, no el PIN.
- **`staff` y su RPC se prueban en SOMBRA contra logins reales** (Nico encargado con PIN + un cadete)
  ANTES de que staff se flipee. **`staff` se flipea ÚLTIMA.**
- (La otra "tabla que mata", `print_jobs`, es de Caja y está FUERA de alcance — no aplica.)

### FRENO 2 — backfill separado de NOT NULL
- **Pre-check (hecho, read-only):** de los 3147 `orders` con `business_id NULL`, **CERO no-7Tres7**
  (todos 24-feb→24-jun; 0 con external_source/origin_label/external_order_id; 0 posteriores a
  grupo-pico). No hay ni uno que no sea 7Tres7 → no freno (lección mig 88 respetada).
- **Backfill:** HOY, con Nico, `SET LOCAL session_replication_role='replica'` (no dispara
  reprints/stats/events). Ver SQL abajo.
- **`NOT NULL`: NO hoy.** Va en la ventana de local cerrado junto al flip, O recién cuando la sombra
  pruebe **cero INSERTs con `business_id NULL` en un período limpio** — y antes de proponerlo,
  confirmar que **las 7 superficies de escritura estampan `business_id`**: Online, Caja, Admin, Mozo,
  app Cadete (`index.html`), panel encargado (`encargado.js`), despacho B-thin (`despacho.html`) +
  edges/crons. (print-server queda afuera: Caja.)

### FRENO 3 — grupo-primero documentado
Registrado arriba (§Prioridad GTM). El grupo va a producción antes del lanzamiento público de
negocios; su camino crítico no depende de captcha/relink público.

---

## SQL propuesto (PROPUESTA — nada aplicado sin mostrar + commit previo)

### P0 — Backfill C0 (candidato a aplicar HOY tras el OK)
```sql
BEGIN;
  SET LOCAL session_replication_role = 'replica';   -- no dispara triggers (stats/events/reprints)
  UPDATE orders
     SET business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'  -- 7tres7 (único tenant de esos NULL)
   WHERE business_id IS NULL;
  -- verificación in-tx (debe dar 0):
  -- SELECT count(*) FROM orders WHERE business_id IS NULL;
COMMIT;
-- NOT NULL: NO acá (FRENO 2). Va aparte, después.
```

### P1 — RPC de login (C2 · FRENO 1) — se prueba en sombra, NO flipea staff
```sql
-- rate-limit store
CREATE TABLE IF NOT EXISTS public.login_attempts (
  phone_norm text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_phone_at ON public.login_attempts(phone_norm, at DESC);

CREATE OR REPLACE FUNCTION public.login_por_telefono(p_phone text, p_pin_hash text DEFAULT NULL)
RETURNS TABLE(id uuid, name text, role text, business_id uuid, is_active boolean,
              driver_status text, trip_fee numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_norm text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  v_recent int;
BEGIN
  IF length(v_norm) < 8 THEN RAISE EXCEPTION 'phone_invalido'; END IF;
  -- rate limit: max 5 intentos / minuto por teléfono
  SELECT count(*) INTO v_recent FROM login_attempts
   WHERE phone_norm = v_norm AND at > now() - interval '1 minute';
  IF v_recent >= 5 THEN RAISE EXCEPTION 'rate_limited'; END IF;
  INSERT INTO login_attempts(phone_norm) VALUES (v_norm);

  RETURN QUERY
    SELECT s.id, s.name, s.role, s.business_id, s.is_active, s.driver_status, s.trip_fee
    FROM staff s
    WHERE right(regexp_replace(coalesce(s.phone,''),'\D','','g'), 10) = right(v_norm, 10)
      AND s.is_active IS NOT FALSE
      AND (
        s.pin_hash IS NULL           -- cadete sin PIN → entra directo
        OR s.pin_hash = p_pin_hash   -- con PIN → debe coincidir el SHA-256 que manda el front
      );
  -- Devuelve 0 filas si el PIN no coincide → el front muestra "PIN incorrecto".
  -- Multi-fila (mismo teléfono en 2 tenants) → devuelve ambas = base del chooser (refactor Fase 3).
  -- NUNCA devuelve pin_hash ni filas de otro que no matchee el teléfono del que llama.
END; $$;
REVOKE ALL ON FUNCTION public.login_por_telefono(text,text) FROM public;
GRANT EXECUTE ON FUNCTION public.login_por_telefono(text,text) TO anon;
```

### P2 — Política RLS de `staff` (C2) — se ESCRIBE y prueba en sombra; `staff` se flipea ÚLTIMA
Pendiente de redactar junto al cambio de front (que el login use la RPC en vez de leer `staff`
directo). Patrón: SELECT/UPDATE restringidos al `business_id` del claim; INSERT controlado (no
`WITH CHECK true`). No se aplica hasta que la RPC esté probada en sombra contra logins reales.

---

## Gates y guardrails (heredados de F0)
- **Nada se aplica sin mostrar el SQL primero + commit previo del plan.**
- Cambios de trigger/función con smoke transaccional (BEGIN→ROLLBACK), **cero pedidos sintéticos**
  (regla `feedback_no_test_orders_en_7tres7`).
- RLS enforcing solo en ventana de local cerrado + rollback por tabla.
- `staff` = última tabla en flipear, con la RPC de login verificada en sombra.
- Cross-repo se coordina con sus repos; al tocar función compartida, listar todos los llamadores (REGLA 4).
