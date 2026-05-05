# Cadete OK · Context Pack

> Documento autocontenido para compartir con cualquier modelo (ChatGPT, Claude.ai, etc) y darle el contexto completo de la app **Cadete OK** en una sola subida.
>
> Última actualización: **2026-05-05**.
>
> Estructura: 1) panorama del producto, 2) arquitectura técnica, 3) automatizaciones, 4) schema Supabase, 5) lo último que se sumó, 6) lo que se está puliendo, 7) lo que falta. Densidad alta, pensado para que un modelo nuevo pueda dar respuestas correctas sin pedir información extra.

---

## 1. Panorama del producto

**Cadete OK** es la app de delivery del ecosistema gastronómico de Nico Hernáez.

- **Repo:** `NicoHernaez/737-CADETE` · **Deploy:** `737-cadete.vercel.app`
- **Single-tenant** para 7Tres7 (restaurante en General Pico, La Pampa) — diseñada con foco multi-tenant a futuro pero hoy hardcodeada al merchant.
- **Stack:** HTML single-file (`index.html`), Tailwind CDN, Leaflet maps, Supabase JS v2, vanilla JS, sin build step.
- **Supabase compartido** (mismo proyecto que toda la suite 7Tres7): `yfdustfjfmifvgybwinr`.
- **Build actual:** v34 (sw.js + meta build-id).

### 1.1 Vista cadete (PWA mobile)

Flujo: **Login → Home con pedidos asignados → Navegar / Entregar → Cierre de turno**.

| Pantalla | Qué hace |
|---|---|
| Login | Teléfono (8+ dígitos), sin PIN por ahora. Valida contra `staff` (role `cadete` + `is_active=true`). |
| Home | Header sticky con wordmark Cadete OK + avatar + status (Online/Offline). Lista de pedidos asignados (filtro `driver_id` o `assigned_to`). Empty state con mascot. |
| Pedido asignado | Card por pedido: nombre, dirección, items, total, método de pago. Botones: 📞 Llamar, 💬 WhatsApp, 🗺️ Navegar (deep link Google Maps), ✓ Entregado, ⚠️ Reportar problema. |
| Modal "Ordenar viajes" | Cuando hay 2+ pedidos: llama Routes API con `optimize=true`, calcula orden óptimo (TSP) + ETA por parada + botón "Abrir en Google Maps" multi-stop. |
| Cierre de turno | Settlement: entregas, base pay, zone bonuses, balance. Tabs mediodía/noche/todo. Botón "Cerrar turno" inserta en `delivery_settlements`. Modal de éxito con mascot-helmet. |
| PWA install banner | Android: prompt nativo después de 3s. iOS: instrucción "Tocá Compartir → Agregar a inicio" después de 5s. No reaparece por 7 días si descartó. |

### 1.2 Panel encargado (desktop, exclusivo Nico)

Acceso: **solo el teléfono `2302515656`** (Nico) ve este panel. `isEncargado(session) → session.phone === ENCARGADO_PHONE`.

4 tabs principales en la parte superior con wordmark Cadete OK al inicio:

| Tab | Qué tiene |
|---|---|
| **🛵 Fleet** | Mapa Leaflet con cadetes en vivo (markers animados con CSS `transition: transform 0.6s linear`), breadcrumb del recorrido último 30 puntos / últimos 30 min ajustado a la calle vía Google Roads API, pedidos activos como markers de destino, sidebar derecho fijo con cadetes/pedidos/stats del día. Click en cadete abre detail panel con pills mediodía/noche/todo + 3 admin actions (cerrar turno, editar dirección, set zona). |
| **🧠 Inteligencia** | Panel BI completo. KPIs (pedidos, revenue, ticket promedio, clientes únicos). 4 modos de mapa: Heatmap / Por barrio / Por zona / Por hora. 7 rankings en sidebar (tabs internos): Barrios / Zonas / Horas / Días / Cadetes / Clientes top 25 / Pagos. Filtros combinables: período, día puntual, zona, barrio, cadete, método pago. Export CSV. Reemplazó al tab "Dónde piden" viejo. |
| **📊 Histórico** | Tabla de cierres con 2 vistas: "Por cierre (resumen)" y "Por pedido (detalle)". Filtros: rango (7/30/90/todo), día puntual, turno, cadete, en por-pedido también método pago + zona. Export CSV adapta columnas según vista. Cards de resumen agregadas. |
| **✏️ Editor** | 3 sub-modos: Mapa (ajustar overlay del plano municipal), Zonas (anillos concéntricos desde el local con surcharge editable), Barrios (polígonos con Leaflet.draw). |

### 1.3 Roles y matriz de permisos

| Permiso | Cadete normal | Encargado (Nico) |
|---|:---:|:---:|
| Ver sus propios pedidos asignados | ✅ | ✅ |
| Ver pedidos de otros cadetes | ❌ | ✅ |
| Marcar entregado | ✅ (sus pedidos) | ✅ (cualquier pedido) |
| Cerrar su propio turno | ✅ | ✅ |
| Cerrar turno de otro cadete | ❌ | ✅ (botón en cadete detail) |
| Editar dirección de pedido | ❌ | ✅ (con re-geocoding automático) |
| Asignar zona manual | ❌ | ✅ |
| Ver tabs Fleet / Inteligencia / Histórico / Editor | ❌ | ✅ |

---

## 2. Arquitectura técnica

### 2.1 Frontend (single-file HTML)

```
737-CADETE/
├── index.html          ← App cadete (login → home → pedidos → cierre) + screen-encargado
├── encargado.js        ← Panel admin (Fleet, Inteligencia, Histórico, Editor)
├── geofence.js         ← Histéresis 50m enter / 150m exit, MIN_INSIDE_SEC 30
├── geocoding.js        ← Cliente del edge function geocode (cache localStorage L1, edge L2, Nominatim L3)
├── heatmap.js          ← Legacy (reemplazado por Inteligencia)
├── barrios.js          ← Polígonos hardcoded antiguos (legacy, hoy se usa delivery_zones)
├── sw.js               ← Service Worker network-first, cache fallback, pre-cache de brand assets
├── manifest.json       ← PWA: name "Cadete OK", theme #dc2626, iconos 192/384/512/1024
├── reset.html          ← Helper para forzar unregister del SW (útil cuando se actualiza)
├── assets/brand/       ← Logo wordmark + icon + 3 mascots (originales + 18 versiones optimizadas)
└── screenshots/        ← Capturas de validación visual de la sesión 5 may
```

### 2.2 Backend (Supabase)

**Proyecto:** `yfdustfjfmifvgybwinr` (compartido con todo el ecosistema 7Tres7).

**4 edge functions deployadas con `verify_jwt: false`:**

| Función | Body | Devuelve | Usada por |
|---|---|---|---|
| `geocode` | `{ address, city?, force_refresh? }` | `{ lat, lng, source: 'cache'/'google'/'nominatim', cached, found, formatted_address }` | Cliente cadete (geocoding.js), Caja (auto-zona al ENTREGADO) |
| `snap-to-road` | `{ points: [[lat,lng]...] }` (max 100) | `{ snapped: [...], source }` | Encargado breadcrumb (Roads API) |
| `routes-eta` | `{ origin, destinations, optimize? }` | `{ totalDurationSec, totalDistanceMeters, legs, optimizedOrder, polyline }` | Caja (ETA WhatsApp), Cadete (modal Ordenar viajes con TSP) |
| `auto-close-shifts` | `{ shift: 'mediodia'/'noche', dryRun? }` | `{ shift, settlementDate, window, created, skipped }` | pg_cron 12:00 / 02:00 ART |

`GOOGLE_MAPS_KEY` en Supabase secrets — nunca expuesta al cliente. Todas las edge functions degradan graciosamente si Google falla (fallback a Nominatim / haversine).

**APIs Google habilitadas en GCP:**
- Server (key `BrigadaAI-Server` en Supabase secret): Geocoding, Routes, Roads, Address Validation, Maps Static
- Frontend (key `BrigadaAI-Frontend` con HTTP referrers): Maps JS, Places (New), Geolocation, Maps SDK Android/iOS

### 2.3 PWA + offline

- Service Worker network-first con cache fallback
- Pre-cache de assets brand: logo-wordmark-80, logo-icon-192, mascot-moto-7tres7-256, mascot-helmet-256
- Tiles de mapa (Google + OpenStreetMap + Carto) cacheados al navegar para tener mapa offline básico
- Banner de instalación (Android prompt nativo + iOS instrucción manual)

### 2.4 Tracking GPS

- `navigator.geolocation.watchPosition` arranca al login
- Posición se inserta en `delivery_locations` ring buffer cada ~15s
- Encargado consulta `staff.last_location_lat/lng/at` + `delivery_locations` para breadcrumb
- Histéresis geofence 50m enter / 150m exit evita falsos entregados por cruzar la calle
- Auto-confirm entrega al salir del radio si estuvo >=30s adentro

---

## 3. Automatizaciones activas

### 3.1 pg_cron jobs (Supabase)

| Job | Cron (UTC) | Cron (ART) | Llama | Qué hace |
|---|---|---|---|---|
| `auto-close-mediodia` | `0 15 * * *` | 12:00 | edge `auto-close-shifts` con `shift=mediodia` | Para cada cadete activo con entregas en el turno mediodía y sin settlement creado, inserta `delivery_settlements` con shift='mediodia'. Idempotente. |
| `auto-close-noche` | `0 5 * * *` | 02:00 | edge `auto-close-shifts` con `shift=noche` | Idem para turno noche. |

**Idempotencia:** detecta duplicados por `(driver_id, date, shift)` o `(driver_id, date, shift IS NULL)` (manual). No crea si ya hay cierre del día.

### 3.2 Triggers SQL en Supabase

| Trigger | Tabla | Evento | Qué hace |
|---|---|---|---|
| `create_print_jobs_for_order` (v7) | `orders` | AFTER INSERT/UPDATE | Cuando `status` pasa a `confirmed`/`preparing`, crea `print_jobs` para cada impresora activa filtrado por `print_categories`. En delivery/pickup, MINUTA se skipea y PARRILLA absorbe todas las categorías de cocina. En salón, ruteo estricto. |
| `update_*_updated_at` | varias | BEFORE UPDATE | Auto-actualiza `updated_at`. |
| `trigger_update_customer_stats` | `orders` | AFTER INSERT/UPDATE | Recalcula `customers.total_orders`, `last_order_at`, `total_spent`. |
| `trigger_update_customer_retention` | `customers` | BEFORE UPDATE | Recalcula `retention_status` y `churn_risk_score` según días desde last order. |

### 3.3 Refrescos en frontend

- `_updateFleet` cada 8s en panel encargado (cadetes online + breadcrumb + pedidos activos)
- `_updateSidebar` cada 15s (cadetes resumen + pedidos del día)
- Supabase Realtime sobre `orders`: insert/update auto-refresca lista en cadete + Caja
- Service Worker: reload automático al detectar nuevo controlador (`controllerchange`) → cadetes con cache vieja toman versión nueva sin pedir refresh manual

---

## 4. Schema Supabase relevante

> No compartir credenciales acá. Anon key está hardcodeada en `index.html` (no es secreto). Service role key vive solo en edge functions secrets.

### 4.1 Tablas core

**`staff`** — cadetes y encargados
- `id` UUID (PK)
- `name`, `phone` (UNIQUE), `pin_hash`, `role` (`cadete`/`encargado`/`encargada`/`mozo`/...)
- `is_active`, `driver_status` (`online`/`offline`/`busy`)
- `trip_fee` numeric (precio por entrega — antes hardcodeado, ahora per-cadete)
- `last_location_lat/lng/at` (último ping GPS)

5 cadetes activos hoy: ale, Bauti, Cami, Fernando, Manuel. Encargado: Nico (id `f013fdbd...`).

**`orders`** — pedidos
- `id`, `order_number` (auto-incrementing visible al cliente)
- `customer_id` FK customers
- `driver_id` FK staff (cadete asignado), `assigned_to` (nombre por compatibilidad)
- `delivery_type` (`delivery`/`pickup`/`local`)
- `status` (`pending`/`confirmed`/`preparing`/`delivering`/`delivered`/`cancelled`/`ready`)
- `delivery_address`, `delivery_lat/lng`, `delivery_zone_id` FK delivery_zones
- `delivery_problem_type`, `delivery_photo_url`
- `items` JSONB array (cada item con `category`, `_category`, `_for_this_printer`)
- `subtotal`, `discount`, `delivery_fee`, `total`, `payment_method`, `payment_status`
- `scheduled_for` TEXT (horario diferido HH:MM, opcional)
- `confirmed_at`, `delivering_at`, `delivered_at`, `created_at`, `updated_at`

**`delivery_zones`** — zonas + barrios (en la misma tabla)
- 5 zonas circulares activas hoy:
  - Zona 0 (1000m, surcharge **-$500** descuento por cerca)
  - Zona 1 sin agregado (1500m, $0)
  - Zona 2 (2200m, +$500)
  - Zona 3 (2800m, +$1000)
  - Zona 4 (3500m, +$1500)
- Barrios = mismas tabla pero `description='barrio'` con `polygon` tipo `rectangle` o array de `[lat,lng]`. **0 barrios cargados al 5 may**, hay que crearlos en Editor.
- `polygon` JSONB: para zona = `{type:'circle', center:[lat,lng], radius:meters}`, para barrio = `{type:'rectangle', bounds:[[s,w],[n,e]]}` o array.
- `surcharge` integer

**`delivery_locations`** — ring buffer GPS
- `id`, `driver_id`, `latitude`, `longitude`, `accuracy`, `speed`, `heading`, `battery_level`, `active_order_ids[]`, `created_at`

**`delivery_settlements`** — cierres de turno
- `id`, `driver_id`, `settled_by`, `date`
- `total_deliveries`, `cash_collected`, `transfer_collected`, `mp_collected`, `other_collected`
- `base_pay`, `zone_bonuses`, `balance`
- `order_ids[]`, `notes`
- `shift` TEXT (`mediodia`/`noche`/NULL=manual) — agregada 5 may para auto-cierre idempotente
- `created_at`

**`geocode_cache`** — cache compartido del edge function geocode
- `address_key` (UNIQUE, normalizado: lowercase + city), `original_address`
- `lat`, `lng`, `found` boolean
- `source` (`google`/`nominatim`), `formatted_address`
- `created_at`, `updated_at`

373 puntos al 5 may (17 con Google, resto con Nominatim histórico).

### 4.2 Tablas relacionadas (otras apps del ecosistema)

- `customers` (2.200 clientes con CRM, acquisition_source, retention_status, churn_risk_score)
- `printers`, `print_jobs` (sistema de impresión multi-PC con Supabase Realtime)
- `dining_tables`, `dining_sections` (salón)
- `business_config`, `categories`, `subcategories`, `products`

### 4.3 RPCs importantes

- `lookup_customer_by_digits(p_digits text)` — búsqueda por teléfono con índice expression sobre `reverse(regexp_replace(phone, '[^0-9]', '', 'g'))` y `text_pattern_ops`. Devuelve top 5 por exact match + total_orders DESC.

---

## 5. Lo último que se sumó (sesión 5 may 2026)

Sesión grande, ~15 commits, build v21 → v34. Resumen ejecutivo:

### 5.1 Sprints del plan original (5/5 completos)

1. **Geocoding compartido** (5 productos del ecosistema): edge function `geocode` con Google + cache + Nominatim fallback. Reemplaza al cliente que iba directo a Nominatim.
2. **Histéresis geofence 50/150m**: cruzar la calle al portal de enfrente ya no dispara entregado falso.
3. **Lookup teléfono más rápido**: índice expression + RPC mejorado + simplificación frontend a 1 RPC. Cierra el "se cae continuamente" que reportó el usuario en Caja.
4. **Routes API**: ETA real en WhatsApp del cliente (reemplaza "45 min" hardcoded por minutos calculados) + modal "Ordenar viajes" en cadete con TSP optimization de Google.
5. **Tracking moto en vivo**: breadcrumb del cadete con polyline + snap-to-road (Google Roads API) + animación CSS del marker.

### 5.2 Backlog cadete (6/6 items completos)

| # | Item | Solución |
|---|---|---|
| 1 | Cierre auto 12:00 / 02:00 | edge `auto-close-shifts` + pg_cron + columna `shift` en settlements |
| 2 | Admin (Nico) hace y deshace todo | 3 admin actions en cadete detail: cerrar turno, editar dirección con re-geocoding, set zona manual |
| 3 | Sin zoom al elegir pedido | `_focusOrder` solo aplica highlight CSS, mapa queda donde está |
| 4 | Tabla histórica análisis | Tab Histórico con filtros + 2 vistas + CSV export |
| 5 | Dividir admin por turno | Pills mediodía/noche/todo en `_openCadeteDetail` |
| 6 | Bug zonas Mica/ale ($74.500 perdidos) | Backfill SQL retroactivo (24 + 14 pedidos) + edge function geocode + fix preventivo en Caja `markDelivered` (geocodea + asigna zona ANTES del UPDATE de status) |

### 5.3 Items Caja resueltos (5/7)

7-bis. ETA real en WhatsApp · 9. Tab "🥔 GUARNI Y+" · 10. Horario formato HH:MM + impresión `Cliente: Juan (21:30)` · 12. Botón +2 empanadas · 13. CCC/JyQ/Pollo a MINUTA solo en salón

Postpuestos: 8 (ticket cuenta delivery — código OK en repo, requiere actualizar PCs locales con .bat) · 11 (pedido antes pago MP — cambio arquitectura mayor).

### 5.4 Brand Cadete OK

Identidad visual completa: logo wordmark + pin con check + 3 mascots (moto, helmet, moto-7tres7). Integrada en login, header, empty state, modal cierre exitoso, header de admin tabs, favicon y PWA icons. 5 originales + 18 versiones optimizadas con PowerShell System.Drawing. Plan B (cards blancas envolventes) aplicado a assets sin transparencia. Mascot moto reemplazado por versión con gradiente oscuro radial que se integra al dark theme.

`assets/brand/README.md` documenta uso de cada asset y limitaciones.

### 5.5 PWA install banner

Estilo 7Tres7-Online adaptado: Android prompt nativo a los 3s, iOS instrucción manual a los 5s, no reaparece por 7 días si descartado, solo se muestra fuera de standalone.

### 5.6 Auditoría visual

Verificada en producción tras deploy:
- 11 brand assets HTTP 200 ✅
- 4 edge functions live ✅
- 5 zonas activas, 2 cron jobs activos ✅
- 0 pedidos sin zona últimas 24h (vs 42 antes del fix) ✅
- Sesión Cami: 6/6 imágenes ✅
- Sesión Nico admin: 21/21 imágenes ✅ panel completo OK

Screenshots en `/screenshots/`.

---

## 6. Lo que se está puliendo ahora mismo

- **Print server v3.8.0 al pendrive**: archivos copiados a `D:\737 app\PC BARRA/BARRA2/COCINA\`. Backup pre-v3.8 en `_backup_pre-v38-20260505-142634/`. Las PCs del local todavía corren v3.4 hasta que se ejecuten los `ACTUALIZAR-{BARRA,BARRA2,COCINA}.bat` (acción manual física en cada PC).
- **Pago retroactivo a ale**: $74.500 en 3 settlements creados (30 abr + 2 may + 3 may). Cash que ella debe traer al local: $127.900.
- **Validación en uso real**: cadetes con cache vieja deben abrir `737-cadete.vercel.app/reset.html` UNA vez para tomar v34.

---

## 7. Lo que falta hacer

### 7.1 Caja (postpuestos consciente)
- **Item 8** — Bug intermitente del full_ticket auto que a veces no llega a BARRA. Código del repo OK; bug es físico (PCs con printer.js v3.4). Cuando vuelva a ocurrir, log del server.js + order_number para diagnóstico.
- **Item 11** — Pedido entra antes de pago MercadoPago. Pasar la creación de la orden a una edge function pos-webhook MP. Cambio arquitectura mayor; no urgente.

### 7.2 Multi-tenant
Hoy single-tenant para 7Tres7. Para generalizar a otros restaurantes se necesita:
- Tabla `merchants` con id, name, brand_assets_path, business_config_overrides, supabase_project_id
- `staff.merchant_id`, `orders.merchant_id`, `delivery_zones.merchant_id`, etc
- Lógica condicional en el frontend para elegir mascot/wordmark/logo según merchant_id
- Auth aislamiento entre tenants

Mascot genérico (`mascot-moto.png` sin marca de caja) ya está reservado en `assets/brand/` para este caso.

### 7.3 Caso 7Tres7 PDF
TBD — generar reporte PDF mensual con métricas del local: revenue, top clientes, mejores cadetes, zonas más rentables, comparativo interanual.

### 7.4 Regenerar wordmark + icon como SVG real
PNG @1x/@2x/@3x cubre retina. Falta SVG verdadero para escalado infinito y tickets impresos. Requiere reexportar desde editor original (Illustrator/Figma).

### 7.5 App nativa (Capacitor)
Para resolver el problema de Chrome matando GPS en background. Stack sugerido: Capacitor 5+ (wrap del HTML existente) + @capacitor/geolocation (background service real) + leaflet-offline (tiles cacheados de GP). Distribución: APK directo por WhatsApp (Android), TestFlight (iOS).

### 7.6 Otras features pendientes
- **Foto de entrega**: campo `delivery_photo_url` ya existe; falta UI de captura
- **WhatsApp al cliente** notifs Lucy/n8n: "en camino", "llegando", "entregado"
- **Asignar pedidos desde panel encargado** (hoy se hace solo desde Caja)
- **Tracking público para cliente** (link "seguí tu pedido"). Decisión actual: WhatsApp con estados es suficiente.
- **Crear barrios** en el Editor para activar la tab "🏘️ Por barrio" del Inteligencia (hoy 0 barrios cargados)

---

## 8. Reglas operativas (para que el modelo sepa cómo trabajar)

- **Push directo a `main`** en repos del ecosistema 7Tres7 (Cadete, Caja, Online, Mozo, Admin). NO branches feature/PRs salvo pedido explícito.
- **Bumpear sw.js CACHE + index.html build-id** en cada deploy. Cadetes con cache vieja tienen `/reset.html` para forzar unregister.
- **No abreviar** ciudades (General Pico, no GP) ni bancos (Banco de La Pampa, no BLP).
- **Push directo a main autorizado** en `brigada-sorteos` específicamente. Otros repos requieren confirmación.
- **Nunca `void X(...)`** antes de `redirect()` o response en Next.js (Vercel mata promises pendientes). Usar `after()` de `next/server`.
- **Estilo de respuesta**: ferrari sobre garaje (concisa, directa, sin filler). Italiano contable y conciso. No emojis salvo que el usuario los pida.
- **Trabajar en español**. Inglés solo si el usuario cambia primero.

## 9. Stack del ecosistema (contexto que rodea al cadete)

| Producto | Repo / Local | Rol |
|---|---|---|
| **Cadete OK** (este) | `NicoHernaez/737-CADETE` | Delivery |
| **7Tres7 Caja** | `NicoHernaez/7Tres7-Caja` (`7-tres7-caja.vercel.app`) | Panel cajero |
| **7Tres7 Online** | `NicoHernaez/7Tres7-Online` (`7tres7.com`) | Menú cliente / cajero telefónico |
| **7Tres7 Mozo** | `NicoHernaez/7Tres7-Mozo` | App mozos del salón |
| **7Tres7 Admin** | `NicoHernaez/7Tres7-Admin` | Panel admin (productos, horarios, staff, descuentos) |
| **Print Server** | `NicoHernaez/7Tres7-Proyecto/7tres7-print-server` (Node.js + Supabase Realtime, distribuido por pendrive a 3 PCs del local) | Impresión ESC/POS |
| **6to Sentido** | `NicoHernaez/6to.Sentido` | SaaS contenido + Lucy WhatsApp futuro |
| **Brigada AI** | `NicoHernaez/737-Gestion-Admin.GASTRO-360` | Sistema operativo restaurantes con agentes IA (donde el cadete eventualmente se generalice) |

Todos los productos 7Tres7 comparten el mismo Supabase `yfdustfjfmifvgybwinr`. Cualquier cambio a `customers`, `orders`, `staff`, `delivery_zones`, etc impacta a múltiples apps.

---

**Fin del context pack.** Si el modelo necesita info más detallada, los archivos canónicos en disco son:

- `737-CADETE/CLAUDE.md` (instrucciones específicas del proyecto)
- `737-CADETE/assets/brand/README.md` (uso de cada asset)
- `~/.claude/projects/C--Users-Nico/memory/cadete_session_5may_completa.md` (resumen ejecutivo de la sesión 5 may)
- `~/.claude/projects/C--Users-Nico/memory/7tres7_impresoras_playbook.md` (sistema de impresión completo del ecosistema)
