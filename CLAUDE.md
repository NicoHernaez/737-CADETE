# 737-CADETE — Instrucciones para Claude

## Contexto
App de delivery para cadetes/repartidores de 7Tres7 (restaurante en General Pico, La Pampa).
Cierra el ciclo: Online/Caja crean pedido -> Caja confirma -> **Cadete entrega**.

- **Repo:** `NicoHernaez/737-CADETE`
- **Deploy:** Vercel (737-cadete.vercel.app)
- **Stack:** HTML single-file + Tailwind CDN + Leaflet maps + Supabase JS v2
- **Supabase:** `yfdustfjfmifvgybwinr` (compartido con todo el ecosistema 7Tres7)
- **Patrón:** mismo que los otros repos (Caja, Online, Mozo) — HTML monolítico, sin build step

## Arquitectura

```
index.html          — App cadete (login, pedidos, entrega, settlement)
encargado.js        — Panel desktop para Nico (Fleet map, Heatmap, Editor zonas)
geofence.js         — GPS enter+exit auto-confirm delivery (50m radius, 30s min)
geocoding.js        — Nominatim geocoder con cache localStorage (1.1s rate limit)
barrios.js          — Polígonos de barrios hardcodeados (legacy, reemplazado por DB)
heatmap.js          — Mapa de calor (legacy, integrado en encargado.js)
sw.js               — Service Worker PWA (network-first, cache fallback)
database/           — Migrations SQL
```

## Roles

- **Cadete** (rol `cadete`/`Cadete` en `staff`): Ve sus pedidos asignados, navega, confirma entrega. GPS se activa al loguearse.
- **Encargado** (tel `2302515656`, Nico): Panel desktop con mapa Fleet (cadetes en tiempo real, destinos, entregas), Heatmap, Editor de zonas.

## Flujo del cadete

1. Login con teléfono (8+ dígitos) — sin PIN por ahora
2. GPS background arranca automático (watchPosition + keepalive cada 20s)
3. Ve pedidos asignados por Caja (filtro: `driver_id` o `assigned_to`, hoy, no cancelados)
4. "Navegar" abre Google Maps, "Entregado" auto-detecta zona por distancia haversine al local
5. Geofence arranca para el primer pedido activo (auto-confirm al salir después de 30s adentro)
6. Settlement muestra desglose por forma de pago y cálculo de rendición

## Zonas de delivery

4 zonas circulares desde el local (Calle 18 n 737):
- Zona 1: 1500m, sin recargo
- Zona 2: 2200m, +$500
- Zona 3: 2800m, +$1000
- Zona 4: 3500m, +$1500

Auto-detección: geocodear dirección -> haversine al local -> zona más chica que contenga el punto.
Base pay cadete: $3000/entrega + bonus de zona.

## DB tables relevantes

- `staff` — cadetes con `phone`, `pin_hash`, `driver_status`, `last_location_lat/lng/at`
- `orders` — `driver_id`, `assigned_to`, `delivered_at`, `delivery_zone_id`, `delivery_lat/lng`
- `delivery_zones` — círculos con `polygon: {type:"circle", center, radius}`, `surcharge`
- `delivery_locations` — ring buffer GPS (para tracking histórico, fase futura)
- `delivery_settlements` — cierres de turno con balance
- `geocode_cache` — cache de Nominatim geocoding (339+ direcciones)

## Limitaciones actuales (GPS)

El tracking GPS depende de que Chrome esté abierto con la app visible. Cuando el cadete bloquea pantalla o minimiza Chrome, el navegador throttlea/mata `watchPosition`. El keepalive (getCurrentPosition cada 20s) mitiga parcialmente pero no resuelve.

## PRIORIDAD: App nativa + mapa offline

### Por qué es necesario
- Los cadetes no siempre tienen crédito/datos en el teléfono
- El navegador no puede mantener GPS en background de forma confiable
- La app necesita funcionar sin conexión a internet para navegación

### Lo que hay que implementar

**1. Convertir a app nativa (Capacitor/Ionic o React Native)**
- Wrap del HTML actual con Capacitor (menor refactor) O reescribir en React Native
- Plugin de geolocation nativo: GPS corre en background service, no se throttlea
- Push notifications nativas para pedidos nuevos (reemplazar vibración web)
- Capacitor es el camino más rápido: misma base HTML, solo agregar native shell

**2. Mapa offline**
- Descargar tiles de OpenStreetMap/Google Maps de la zona de General Pico para uso offline
- Usar MBTiles o similar para almacenamiento local
- Leaflet soporta tile layers offline con plugins (leaflet-offline, localforage)
- Área a cachear: ~10km alrededor del local (-35.66, -63.75), zoom levels 12-18
- Alternativa más simple: cachear solo las rutas frecuentes en el Service Worker

**3. Modo offline completo**
- Cachear pedidos asignados en localStorage/SQLite cuando hay conexión
- Queue de updates (entrega confirmada, ubicación) que se sincroniza al recuperar red
- Indicador visual de "sin conexión" + "pendiente de sincronizar"
- La navegación GPS funciona sin internet si los tiles están cacheados

**4. Distribución**
- Android: APK via Capacitor -> distribuir por WhatsApp o link directo (no necesita Play Store)
- iOS: TestFlight o ad-hoc (si hay iPhones)
- Auto-update: Capacitor Live Update o simplemente re-buildear y redistribuir

### Stack sugerido para nativa
```
Capacitor 5+ (wrap del HTML existente)
@capacitor/geolocation (background GPS)
@capacitor/local-notifications (pedido nuevo)
@capacitor/network (detectar offline)
leaflet-offline + localforage (tiles offline)
```

## Convenciones

- No exponer `total_orders` como número visible al operador (Nico). Solo tono cálido por segmento.
- El usuario (Nico) quiere que Claude EJECUTE, no guíe paso a paso.
- Service Worker cache version debe bumpearse en cada deploy (sw.js `CACHE` + index.html `build-id`).
- Siempre editar tanto el repo como verificar que el push llegue a Vercel.

## Reglas inmutables del ecosistema (lecciones consolidadas)

Reglas técnicas / arquitectónicas que NO cambian con cada sprint. Si vas a escribir código que toca estos temas, leelas primero — cada una costó tiempo de debug real.

### REGLA 1 — `driver_id` UUID es fuente de verdad para asignación de cadete

**Sprint 3 (22 may 2026, repo Cadete + Caja).**

- `orders.driver_id` (uuid, FK a `staff.id`) es **fuente de verdad** para qué cadete tiene un pedido.
- `orders.assigned_to` (text con nombre) es **campo derivado**, mantenido automáticamente por el trigger DB `trg_sync_assigned_to_from_driver` (Migration 36 estricto).
- **NO escribir directo a `assigned_to`** desde la app. Si lo hacés, el trigger te tira `RAISE EXCEPTION` con mensaje claro indicando que uses `driver_id`.
- Caso de uso típico: dropdown de selección de cadete usa `value="${s.id}"` (UUID, no nombre). Handler hace `UPDATE orders SET driver_id = ?` y el trigger deriva `assigned_to`.
- Razones: multi-tenant (dos cadetes "Manuel" en merchants distintos no colisionan), API pública (UUIDs son contratos estables), `staff.name` puede cambiar (typo, cambio legal).
- Aplica en: `7Tres7-Caja/index.html assignStaff()`, `enviarConCadete()`, RPC `dispatch_orders_batch`, y cualquier UPDATE futuro a `orders` que asigne cadetes.

### REGLA 2 — Cliente dedicado con header `x-encargado-id` para audit trail Vespa

**Sprint 4 + 4.1 (22 may 2026, repo Cadete + Caja).**

- En cualquier panel que opera el encargado (no el cadete cliente), crear un **segundo cliente Supabase** además del global, con header `x-encargado-id=staff.id` del operador:
  ```js
  const dbEncargado = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { 'x-encargado-id': session.id } }
  });
  ```
- Razón: el trigger DB `fn_vespa_capture_corrections` (Migration 50) lee este header para popular `vespa_corrections.corrected_by` con el UUID real del operador. Sin header, queda `NULL` y la UI lo muestra como "🤖 Automático".
- En Caja, el cliente se llama `dbAdmin` y se inicializa post-login con un mapping `EMAIL_TO_STAFF_ID` (Caja usa Auth email-based, staff no tiene columna email).
- En Cadete OK encargado.js, el cliente es `dbEncargado` y se pasa via `init({ db: dbEncargado, session })`.
- Usar el cliente con header SOLO en los paths que escriben campos auditados (`delivery_zone_id`, `delivery_lat`, `delivery_lng`). Para queries comunes (SELECT, otros UPDATEs no audited), el cliente global sin header está bien.
- Aplica también en Sprint 6 multi-tenant: el mismo patrón sirve para `x-merchant-id`.

### REGLA 3 — Patrón PostgREST headers JSON (NUNCA GUCs con guiones)

**Sprint 4.1 (22 may 2026 noche, Migration 50 root cause fix).**

PostgREST expone los headers HTTP recibidos como **un único GUC JSON** llamado `request.headers` (plural). Para leer un header específico desde policies, triggers, o cualquier SQL server-side:

```sql
-- ✅ CORRECTO:
current_setting('request.headers', true)::json ->> 'x-encargado-id'

-- ❌ ROTO (no funciona, error 42602 al setear el GUC):
current_setting('request.header.x-encargado-id', true)
```

**Por qué el patrón con guiones NO funciona:** Postgres prohíbe guiones en nombres de GUCs (custom parameters). Error literal del catalog:

```
ERROR: 42602: invalid configuration parameter name "request.header.x-encargado-id"
DETAIL: Custom parameter names must be two or more simple identifiers separated by dots.
```

PostgREST está sujeto a la misma regla → no puede setear ese GUC tampoco aunque reciba el header HTTP correctamente. La intuición de "un GUC por header" es **incorrecta** — PostgREST usa el patrón **un GUC JSON con TODOS los headers** (keys lowercased).

**Patrón defensivo completo** (handles GUC NULL y empty string):

```sql
USING (
  NULLIF(
    COALESCE(current_setting('request.headers', true), '{}')::json ->> 'x-encargado-id',
    ''
  ) IS NOT NULL
)
```

`COALESCE` con `'{}'` evita errores cuando `request.headers` es NULL (ej. SET LOCAL desde SQL sin request context). `NULLIF` con `''` distingue header presente-pero-vacío vs ausente.

**Aplicado en:** `Migration 50` (policy `vespa_questions_anon_answer` + trigger `fn_vespa_capture_corrections`).
**Va a aplicar en:** Sprint 6 multi-tenant (lectura de `x-merchant-id`), cualquier futura policy/trigger que lea headers HTTP.

### REGLA 4 — Headers custom en el cliente ⇒ ampliar el allow-list CORS de los edges EN EL MISMO COMMIT

**3 jul 2026 (root cause del pin que nunca persistía `manual_pin`).**

Todo header custom que se agregue a un cliente Supabase del browser (`global.headers` o fetch wrapper)
viaja también en los `functions.invoke()` de ese cliente. El browser hace **preflight CORS** (OPTIONS
con `Access-Control-Request-Headers`) y si el edge no lista esos headers en su
`Access-Control-Allow-Headers`, **el fetch nunca sale**: supabase-js lo reporta como
`Failed to send a request to the Edge Function` — parece caída de red, es CORS.

- **Regla:** el commit que agrega un header custom al cliente DEBE ampliar el allow-list de TODOS los
  edges que ese cliente invoca (y redeployarlos). Revisar con `grep functions.invoke` qué edges toca.
- **Caso real:** `x-encargado-id` (mayo, dbEncargado) y `x-app`/`x-business-id` (v99) nunca se
  reflejaron en `geocode`/`routes-eta`/`snap-to-road` → el `set_manual` del pin falló 6/6 la noche
  2/3-jul (y silenciosamente desde el 28-jun); breadcrumb y ETA degradaban callados. Fix 3-jul:
  allow-list ampliado en los 3 edges.
- PostgREST (REST/RPC) **no** tiene este problema (su CORS refleja los headers pedidos) — por eso el
  RPC del pin andaba y el edge no. No inferir de "el RPC anda" que "el edge anda".
- Server-side (curl, service-role, pg_cron) tampoco lo tiene — CORS es solo browser. Un smoke por
  curl NO valida el camino browser: validar con preflight OPTIONS real o desde la UI.
- **Corolario de auditoría:** al modificar un cliente Supabase compartido, listar TODOS sus
  consumidores (grep de imports/usos, incluidos los `functions.invoke`) como parte del diff — el
  radio de impacto es la lista de llamadores, no el archivo tocado. (v99 tocó el cliente y nadie
  miró los 4 edges que lo reciben: geocode, routes-eta, snap-to-road, vespa-resolve.)

### REGLA 5 — En Windows, TODO write/redirección de archivo especifica UTF-8 explícito + verificación de acentos en el diff

**3 jul 2026 (mojibake en producción: "EnvÃ­os", "FÃ³rmula" en todo el panel, build v100).**

PowerShell 5.1 es una trampa de encoding doble: `Get-Content -Raw` SIN `-Encoding` lee un archivo
UTF-8 **sin BOM** asumiendo Windows-1252 (cada byte de una secuencia multibyte se vuelve un carácter
suelto), y `Set-Content -Encoding utf8` re-escribe ESO como UTF-8 → mojibake horneado en el archivo
("í" → "Ã­"). Un reemplazo de una línea reescribió los 4.000+ renglones de `index.html` corrompiendo
los 319 que tenían acentos/emojis. La pista que se ignoró: **el diff mostró el archivo entero
cambiado para un cambio de 1 línea** — eso SIEMPRE es encoding o line-endings, frenar ahí.

- **Regla:** todo write/redirección de archivo en Windows especifica UTF-8 explícito. En PowerShell:
  `-Encoding utf8NoBOM` (PS 7) o evitar PowerShell para editar archivos con no-ASCII (PS 5.1 no
  tiene utf8-sin-BOM nativo — su `utf8` mete BOM). **Preferir siempre las herramientas Edit/Write
  del agente**, que preservan encoding. Los here-strings/`Out-File` para contenido nuevo: `-Encoding utf8`.
- **Verificación post-write obligatoria antes de commitear:** `git diff --stat` (¿cambió el archivo
  entero para un cambio chico? → frenar) + grep de `Ã` en el archivo tocado (0 esperado) + ojo a
  acentos/emojis en el diff.
- Mismo modo de falla, variante shell: el `$500` comido en un mensaje de commit con comillas dobles
  (3-jul). Montos y caracteres especiales en argumentos → comillas simples o here-string.

### REGLA 6 — El panel nació single-tenant: TODA query existente es sospechosa de leak hasta auditarse

**15 jul 2026 (incidente: zonas de "Grupo Pico" leakearon al editor de 7Tres7, build v120).**

El panel encargado (`encargado.js`) y la app cadete (`index.html`) se escribieron cuando 7Tres7 era el
ÚNICO negocio → muchas lecturas consultan sin `business_id` (`_loadZones`, cargas de Fleet/Intel, etc.).
Eso fue invisible por 1 tenant. **El día que apareció el 2º tenant real (Grupo Pico, alta sandbox), sus
filas activas leakearon al panel de 7Tres7** (el editor mostró 9 anillos = "duplicación"), y peor: el editor
quedaba **inseguro para guardar** (su set `existing` mezclaba tenants → corrupción cruzada al save).

- **Regla:** en un sistema que pasa de single- a multi-tenant, **toda query existente es sospechosa hasta
  auditarse**. Antes de dar de alta cualquier 2º tenant (aun sandbox), o al tocar una pantalla que lee datos,
  verificar que la query filtra por el tenant correcto (`business_id`, o un campo que ya la acote como
  `driver_id`). Un `.eq('business_id', ...)` faltante es un leak esperando al 2º tenant.
- **Corolario (oro):** **todo 2º tenant nuevo es un DETECTOR DE LEAKS gratis.** El sandbox Grupo Pico hizo
  exactamente lo que tenía que hacer — exponer un agujero de F0 el día uno. Usar altas de tenant de prueba
  como parte del testing multi-tenant.
- **Contracara de la REGLA de escrituras:** la Etapa A de F0 scopeó los TRIGGERS (escrituras). Esta regla es
  la de las LECTURAS. Ambas hacen falta. El fix estructural definitivo es **RLS enforcing** (Etapa C3): una
  query sin filtro devolvería solo las filas del tenant del claim → el leak sería imposible a nivel DB. El
  parche por-query (agregar `.eq('business_id')`) es la mitigación; el enforcing es la red.
- **Aplicado en:** `_loadZones` + carga inicial de zonas (v120). **Pendiente:** auditoría del resto
  (`docs/AUDITORIA-LECTURAS-PANEL-F0.md`) + el mismo barrido en la app cadete.

### REGLA 7 — Toda query `.single()`/`.limit(1)` sobre una tabla COMPARTIDA lleva scope explícito

**15-16 jul 2026 (incidente ecosistema: crear la fila `business_config` de Grupo Pico rompió 4 apps).**

"Hay uno solo" es el supuesto que el **2º tenant rompe** — y lo rompe con su sola **fila**, sin datos.
- **`.single()`** sobre una tabla compartida (`business_config`, …) **ERRA con 2 filas** (PostgREST 406) →
  `data=null` → la app cae a su default hardcodeado (Online: envío $3000; Admin: config/horarios rotos).
- **`.select().limit(1)` / `[0]`** sin `business_id` → **agarra la fila EQUIVOCADA** (orden físico arbitrario)
  → Caja tomó `delivery_fee=0` de GP y cobró envío $0 / pidió el monto a mano.

- **Regla:** toda lectura single-row de una tabla compartida lleva `.eq('slug', …)` / `.eq('business_id', …)`
  ANTES del `.single()`/`.limit(1)`. No existe "el negocio" — existe "ESTE negocio".
- **Alcance = ECOSISTEMA, no un repo:** el barrido es sobre los 4 repos (Online/Caja/Admin/Mozo) + panel +
  edges + print-server. Un fix en un repo no cierra la clase. Barrido: `grep -rE "business_config[^;]*(\.single\(\)|\.limit\(1\))"`.
- **GATE MULTI-TENANT CORREGIDO:** la condición peligrosa de dar de alta un 2º tenant **NO es "que tenga
  datos reales"** (cadetes/pedidos) — es **la EXISTENCIA de su fila** en cualquier tabla compartida. Barrer
  y arreglar TODAS las queries single-row ANTES de insertar la fila del tenant #2. Esto amplía la REGLA 6.
- **Corolario build/deploy:** `build-id` (index.html) y la versión de `sw.js` se mueven SIEMPRE juntos —
  desalinearlos hace que el version-checker lea "versión nueva" para siempre → reload-loop (expulsó al
  encargado el 16-jul). Ver `feedback_segundo_tenant_rompe_single_row`.

## Fixes registrados

### 2026-05-02 — encargado.js trip_fee dinámico desde DB (commit `0e40446`)

**Síntoma**: el operador (rol encargado, tel `2302515656`) actualizó la
tarifa por viaje de Cami de $3000 a $3500 desde el admin staff. La
vista mobile del cadete (index.html) ya mostraba $3500 (lee
`staff.trip_fee` de la DB). Pero al abrir desde su celular el panel
Fleet → cadete detail, el encargado seguía viendo "Base 2 entregas x
$3.000" → balance $11.000 vs $10.000 que veía Cami en su mobile.

**Causa raíz**: `encargado.js` tenía `const BASE_PAY = 3000` hardcoded
en la sección "Cadete Detail Panel" (línea 1220) y `runningPay += 3000
+ surcharge` (línea 400 del mapa). Inconsistente con la mobile que sí
leía DB.

**Fix**:
- `_openCadeteDetail` agrega `trip_fee` al SELECT de `staff` y usa
  `cadeteTripFee = parseFloat(cadete.trip_fee ?? BASE_PAY_FALLBACK)`.
- `BASE_PAY` constante renombrada a `BASE_PAY_FALLBACK = 3500` (default
  si DB tiene NULL).
- `runningPay` del mapa actualizado a $3500 default (refactor mayor para
  per-cadete fee en el mapa queda fuera de scope; el caso crítico es
  el panel detalle de rendición individual).
- `sw.js` CACHE `v19 → v20`.
- `index.html` `build-id` meta `2026-04-19-v14` → `2026-05-02-v20`.

**Lección**: el constante `BASE_PAY_PER_DELIVERY = 3500` ya estaba
correcto en `index.html` línea 775 desde un fix previo, pero
`encargado.js` quedó atrás. Cualquier ajuste de tarifa requiere
revisar AMBOS archivos. Idealmente ambos leen DB y la constante es
solo fallback — esa es la dirección del fix actual.

**Reset.html** ya existía del commit `0150622` para forzar unregister
del SW en cadetes con caché vieja. Útil ante "no veo el cambio".

## Sesión 2026-05-05 — Sprints 1-5 completos + Backlog cadete + Brand Cadete OK

Sesión grande (~30 commits, build v21 → v33) que cubre 5 sprints
del plan original + 6 items del backlog usuario + integración completa
de la marca **Cadete OK**.

### Edge functions deployadas

Las 4 viven en Supabase del proyecto `yfdustfjfmifvgybwinr` con
`verify_jwt: false`:

| Función | Body | Devuelve | Usada por |
|---|---|---|---|
| `geocode` | `{ address, city?, force_refresh? }` | `{ lat, lng, source: 'cache'/'google'/'nominatim', cached, found, formatted_address }` | Cadete (`geocoding.js`), Caja (`_ensureZoneForDelivery`) |
| `snap-to-road` | `{ points: [[lat,lng]...] }` (max 100) | `{ snapped: [...], source: 'google'/'fallback' }` | Encargado (`_updateBreadcrumb`) |
| `routes-eta` | `{ origin, destinations, optimize? }` | `{ totalDurationSec, totalDistanceMeters, legs, optimizedOrder, polyline, source }` | Caja (`_calcDeliveryEtaMinutes`), Cadete (`openRouteOrderModal`) |
| `auto-close-shifts` | `{ shift: 'mediodia'/'noche', dryRun? }` | `{ shift, settlementDate, window, created, skipped }` | pg_cron (auto cierre 12:00 / 02:00 ART) |

`GOOGLE_MAPS_KEY` en Supabase secrets (no expuesta cliente). Ambas
edge functions tienen fallback a Nominatim/haversine si Google falla.

### Migrations aplicadas

Sprint 1 — `sprint1_lookup_perf_and_geocode_cache_enrich`:
- Index expression `idx_customers_phone_digits_rev` sobre
  `reverse(regexp_replace(phone, '[^0-9]', '', 'g'))` con
  `text_pattern_ops` para que `LIKE '<digits>%'` use B-tree.
- Reescritura de `lookup_customer_by_digits(p_digits text)` como
  PLPGSQL que usa el índice (antes era seq scan).
- Columnas a `geocode_cache`: `source`, `formatted_address`, `updated_at`.

Item 6 backlog — `backfill_delivery_zone_id_apr29_may3`:
- 24 pedidos con coords pero sin zone_id → asignados por haversine.

Item 6 backlog — `backfill_coords_and_zones_apr29_may3`:
- 14 pedidos sin coords geocodeados via edge function (Google).
- Reasignación de zonas a esos 14 después del fix coords.

Item 6 backlog — `backfill_settlements_ale_apr30_may3`:
- 3 settlements de ale: 30 abr, 2 may, 3 may. Total $74.500 a pagarle.
- Pago resuelto por bug histórico de zonas no asignadas cuando el
  cadete no usaba la app.

Item 1 backlog — `delivery_settlements_add_shift_column`:
- Columna `shift TEXT` (`mediodia`/`noche`/NULL=manual).
- Index `idx_delivery_settlements_driver_date_shift`.

Item 1 backlog — `enable_pg_cron_pg_net_for_auto_close`:
- `CREATE EXTENSION pg_cron, pg_net`.
- 2 jobs cron: `auto-close-mediodia` (15:00 UTC = 12:00 ART) y
  `auto-close-noche` (05:00 UTC = 02:00 ART).

### Cambios funcionales en frontend

**`geocoding.js`** — pipeline cliente: localStorage L1 → edge function
`geocode` (cache + Google + Nominatim) L2 → Nominatim directo L3
fallback. Misma firma `window.geocodeAddress(addr)`.

**`geofence.js`** — histéresis 50m enter / 150m exit. Sin esta histéresis,
cruzar la calle al portal de enfrente disparaba exit-drift falso.
`MIN_INSIDE_SEC = 30` para confirmar entrega.

**`encargado.js`**:
- Cuando se selecciona pedido en cadete-detail: solo highlight CSS,
  sin pan/zoom (item 3 backlog).
- `_openCadeteDetail` con pills mediodía/noche/todo (item 5).
- 3 admin actions: `_adminCloseShift` (cierre forzado), `_adminEditAddress`
  (re-geocoding automático), `_adminSetZone` (asignar zona manual)
  — items 2a/2b/2c.
- Tab nueva **Histórico** con filtros (rango, día puntual, turno, cadete)
  + 2 vistas (cierres / por pedido) + filtros adicionales método pago
  y zona en por-pedido + export CSV (item 4).
- Tab nueva **🧠 Inteligencia** (reemplaza heatmap):
  - 4 modos de mapa: heatmap / por barrio / por zona / por hora
  - 7 rankings: barrios, zonas, horas, días, cadetes, clientes, pagos
  - KPIs: pedidos, revenue, ticket promedio, clientes únicos
- Sprint 5 — breadcrumb GPS del cadete con `snap-to-road` (Google
  Roads API) + animación marker `transition: transform 0.6s linear`.
- Tracking en vivo: `_breadcrumbLayers[cadeteId]` con polyline de
  últimos 30 puntos en últimos 30 min, refrescados cada 8s.

**`index.html` cadete**:
- Modal "📍 Ordenar viajes" cuando hay 2+ pedidos pendientes
  (Sprint 4 parte 2): geocodea, llama `routes-eta` con `optimize=true`,
  muestra orden óptimo + ETA por parada + botón Google Maps multi-stop.
- Modal "¡Turno cerrado!" con mascot-helmet (reemplaza toast efímero).

**Caja (en repo `7Tres7-Caja`)**:
- `_calcDeliveryEtaMinutes` llama Routes API → reemplaza "45 min"
  hardcoded en WhatsApp por minutos reales.
- `_ensureZoneForDelivery` antes de `markDelivered` — geocodea +
  asigna zona si quedó sin (CAJA-09). Resuelve definitivamente el
  bug histórico de zonas perdidas cuando el cadete no usa la app.
- Nuevos helpers `_detectZoneFromCoords`, `_haversineMeters`,
  `LOCAL_LAT`/`LOCAL_LNG` constantes (local 7Tres7).
- `posLookupCustomer` simplificado: 1 RPC en vez de 3 queries
  cascada + sequence number anti-race + sin renderNewOrderModal()
  destructivo (CAJA-08).

**Online (en repo `7Tres7-Online`)**:
- `lookupCustomerByPhone` simplificado a 1 RPC (mismo patrón Caja),
  preserva validación anti-colisión por last10.

### Brand Cadete OK (5 may)

Identidad visual completa integrada en `assets/brand/`:

- **5 originales** (4 con fondo blanco, 1 con gradiente oscuro radial
  reemplazó a la versión de cuadritos checkered).
- **18 versiones optimizadas** (logo-icon en 9 tamaños 16-1024,
  logo-wordmark @1x/@2x/@3x, mascots @1x/@2x). Generadas con
  PowerShell System.Drawing (`Resize-Image` con `HighQualityBicubic`).
- **manifest.json**: name "Cadete OK", `theme_color: #dc2626` (rojo),
  iconos PWA apuntan a `/assets/brand/logo-icon-{192,384,512,1024}.png`.
- **sw.js**: cache `v32 → v33`, pre-cache de assets críticos.
- **index.html**:
  - Login: mascot-moto-7tres7 + wordmark en pill blanco.
  - Header sticky home: wordmark al lado del avatar.
  - Empty state: mascot-moto-7tres7 sin envoltorio (gradiente integra
    con dark theme).
  - Modal cierre: mascot-helmet en círculo blanco rounded.
  - Footer "Cadete OK · deploy 7Tres7".
  - Favicon + apple-touch: logo-icon-{32,192}.png.
- **encargado.js header**: wordmark en pill blanco al inicio de las
  4 tabs (Fleet / Inteligencia / Histórico / Editor).
- **`assets/brand/README.md`** con guía de uso de cada asset, reglas
  de plan B (cards blancas) para los assets con fondo blanco, y
  pendientes futuros (SVG vectorizado, multi-tenant `merchant_id`).

**Plan B aplicado**: como 4/5 originales tenían fondo blanco sólido
(no transparente como pretendía el prompt), se contienen en
pills/cards blancos rounded en lugar de hacerles alpha-keying
(que dejaría halos artificiales en bordes anti-aliased). El
mascot-moto y -7tres7 se reemplazaron con la versión de gradiente
oscuro radial que se integra naturalmente con el `#0a0a0f` del dark.

### Auditoría visual (5 may pm)

Verificado en local + producción tras deploy:
- 11 assets brand HTTP 200 ✅
- 4 edge functions live ✅
- 5 zonas activas, 2 cron jobs activos, 5 cadetes activos ✅
- Geocode cache: 373 puntos (17 con Google) ✅
- Sesión Cami (cadete): 6/6 imágenes cargadas, 0 falladas ✅
- Sesión Nico (encargado): 21/21 imágenes visibles cargadas, panel
  encargado OK con tabs + mapa + sidebar ✅

Screenshots de validación en `/screenshots/`:
`login-mobile-v2.png`, `home-cadete-empty.png`,
`modal-cierre-exitoso.png`, `encargado-tabs.png`,
`audit-cami-cadete.png`, `audit-nico-admin.png`.

### Backlog cadete (5 may) — 6/6 cerrados

| # | Item | Resuelto en |
|---|---|---|
| 1 | Cierre auto 12:00/02:00 | edge `auto-close-shifts` + pg_cron |
| 2 | Admin superpoderes (cerrar turno, editar dir, set zona) | `_adminCloseShift`, `_adminEditAddress`, `_adminSetZone` en encargado.js |
| 3 | Sin zoom al elegir pedido | `_focusOrder` solo highlight CSS |
| 4 | Tabla histórica análisis | Tab Histórico con filtros + export CSV |
| 5 | Dividir admin por turno | Pills en `_openCadeteDetail` |
| 6 | Bug zonas Mica/ale (plata real perdida) | Backfill SQL + edge geocode + fix preventivo en Caja `markDelivered` |

### Caja — pendientes (NO atacar hasta que cadete esté en producción real con uso)

Items 7-13 del backlog 5may. Ver
`memory/cadete_pendientes_lista_5may.md`.

### Reglas operativas

- **Push directo a main** en repo 737-CADETE (regla del usuario para
  repos 7Tres7). Excepción: `feature/brand-assets` fue branch a
  pedido explícito del usuario para ver diff antes de mergear.
- **Bumpear sw.js CACHE + index.html build-id** en cada deploy. Cadetes
  con cache vieja tienen `/reset.html` para forzar unregister del SW.
- **Múltiples tabs en panel encargado**: solo accesibles para
  `phone === '2302515656'` (Nico). Cadetes ven solo su app, no las tabs.

## Pipeline de direcciones (5 may 2026 noche, commits `be40403` + `b383693`)

### Hint de delivery debajo de la dirección (sw v36, build-id v36)

`renderDeliveryCard` muestra una linea cyan `💡 ...` debajo de la
direccion del pedido. Combina:
- `order.delivery_notes` (especifico del pedido — lo escribe Caja u Online)
- `customers.address_notes` (historico — backfilleado por Trigger A)

Prioridad: si difieren, concatena con " · ". Si solo hay uno, ese.

**`loadOrders` SELECT** extendido para incluir:
- `delivery_notes` de orders
- `customers(name, phone, address_notes)` (joined)

### Modo "📍 Mapa de clientes (Lucy)" en encargado.js (sw v35→v36)

Tab Inteligencia tiene un nuevo modo en el dropdown que carga las
~924 filas de `lucy_addresses` con coords y las dibuja como heatmap +
markers proporcionales coloreados por `retention_status` dominante.
Popup con nombre + ordenes + gasto + zona. KPIs sidebar.

### Edge function `geocode` (este repo es donde vive)

Deployada en Supabase de 7Tres7 (`yfdustfjfmifvgybwinr`). Cliente:
`geocoding.js` (cache localStorage L1 → edge function L2 → Nominatim
directo L3). Edge function:
- Cache server: tabla `geocode_cache` (1.884 entries al 5may)
- Google Geocoding API + Nominatim fallback
- `GOOGLE_MAPS_KEY` en secrets

### Tabla central `lucy_addresses`

Vive en mismo Supabase. 924 filas, 764 con `customer_id`, 164 con
`address_comment` parseado. Triggers SQL bidireccionales sincronizan
automaticamente con `customers` y `orders`. Detalles completos en
`~/.claude/projects/.../memory/7tres7_address_pipeline.md`.

## Sesion 2026-06-04 — GPS Manuel + warning panel + fix agregados zona

Sesion nocturna debugeando dos cosas en vivo con Manuel al lado.

### Diagnostico GPS Manuel (causa raiz identificada, fix definitivo pendiente)

Manuel figuraba `driver_status=online` pero "Sin señal GPS" hace 3 dias en
el panel encargado. Verificado en DB: `staff.last_location_at` ultimo
update 2026-06-01 02:14. `driver_status=online` es flag fantasma de
`localStorage` — se queda activo aunque la app este cerrada, no implica
que `startBackgroundTracking()` este corriendo.

Manuel reabrio la app: el GPS arranco (`01:28:50 UTC`), duro ~40s y
congelo otra vez. `accuracy: 2000m` en `delivery_locations` →
triangulacion WiFi/celdas, no fix satelital (estaba adentro del
edificio). Cuando salio en moto, el GPS estabilizo a coords exactas del
local.

**Causa raiz:** Manuel tiene **APK v3 de abril** (anterior a Sprint 5).
El codigo usa `navigator.geolocation.watchPosition()` que en el WebView
de Capacitor se duerme con pantalla bloqueada / app en background. El
plugin nativo `@capacitor/geolocation` del Sprint 5 (commit `8a7c313`)
SI resuelve el throttling de fondo, pero su APK no lo tiene.

**Fix definitivo (PENDIENTE):** recompilar APK desde `main` y darselo a
Manuel. Build setup ya documentado para BARRA: JDK 21 + Android SDK 34.
`npm run build:android` → APK en `android/app/build/outputs/apk/debug/`.

### Warning panel WhatsApp para cadetes con GPS frio (commit `e4141c6`, v57)

UI permanente en el sidebar de Cadetes del panel encargado. Detecta
cualquier cadete con `driver_status` online/busy pero `last_location_at`
stale >5min, y muestra banner amarillo con boton WhatsApp prellenado
(`wa.me/549<phone>?text=...`). Util para cualquier APK vieja u otra
causa futura de stale GPS — no es parche para el caso especifico de
Manuel.

### Bug agregados de zona en rendicion (commit `201f5e5`, v58)

**Sintoma:** los surcharges de zona (Z2 +500/Z3 +1000/Z4 +1500/Z0 -500)
aparecian en "Detalle entregas" (badges por pedido) pero NO en el bloque
"Rendicion" del panel detalle del cadete cuando los positivos y negativos
se compensaban exactamente.

**Causa raiz:** `encargado.js _openCadeteDetail` renderizaba el bloque
de zona solo si `zoneBonuses !== 0`. Cuando el neto daba 0 (ej. turno
noche Manuel 2026-06-04: Z0 -500 + Z0 -500 + Z3 +1000 = 0), el `if`
ocultaba el bloque entero — desglose por pedido incluido. El cierre de
turno (`_adminCloseShift`) recibia `zoneBonuses=0` y perdia info.

**Fix:** cambiar la condicion a `zoneDetails.length > 0` — el desglose
se muestra cuando hay al menos un pedido con surcharge ≠ 0,
independiente del neto. Label adaptativo:

- Neto > 0 → "Extras por zona" en rojo (cadete debe pagar al local)
- Neto < 0 → "Descuento por zona" en verde
- Neto = 0 → "Extras/descuentos por zona" en gris (info por pedido sigue visible)

**Pendiente schema:** `delivery_settlements.zone_bonuses` guarda solo el
neto como un numero. Cierres ya guardados con neto=0 perdieron el
breakdown (reconstruible via `order_ids` pero no trivial). Mejora futura:
agregar columna `zone_bonuses_breakdown jsonb` o tabla relacionada para
preservar el desglose por pedido en el cierre.

### Reglas / preferencias consolidadas

**Soluciones robustas sobre parches:** el usuario aclaro explicitamente
durante esta sesion: cualquier cambio que quede guardado en GitHub debe
ser solucion robusta y duradera, no parche temporal. Antes de pushear,
distinguir si es **fix de raiz** o **mitigacion** y avisar. Si es
mitigacion, dejar marcado el TODO del fix de fondo. Ejemplo de esta
sesion: el warning panel WhatsApp es UI permanente (suma para siempre),
no parche. El watchdog que escribi inicialmente en `index.html` para
detectar stale GPS desde la app del cadete NO se pusheo porque iba a
duplicar logica de `_requestWakeLock()` + `_updateGpsIndicator()` ya
existentes en main.

**No preguntar definiciones obvias del dominio:** cuando el usuario
reporta un bug ("X dejo de aparecer"), no pedir clarificaciones de
conceptos basicos del negocio (ej. "que son agregados" cuando son
surcharges de zona, base de toda la app). Leer memoria + DB + codigo,
deducir el contexto, accionar.
