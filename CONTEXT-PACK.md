> **Si sos Claude leyendo esto al arrancar una sesión: este archivo es la fuente de verdad del estado de Cadete OK. Las decisiones importantes, los sprints terminados, los pendientes, y la deuda registrada viven acá. Leé hasta el final antes de tocar nada.**

---

# Cadete OK · Context Pack

> Documento autocontenido para compartir con cualquier modelo (ChatGPT, Claude.ai, etc) y darle el contexto completo de la app **Cadete OK** + integraciones con **7Tres7 Caja** en una sola subida.
>
> Última actualización: **2026-09-30** — 🔐 **PIN/clave de carga sin exponer (app v191, despacho v86, entrar v12, intake-form v26 — SOLO LOCAL, rama `feat/pin-por-rpc`)**: con la mig 00093 de Brigada `staff.pin_hash` deja de ser legible por anon/authenticated (panel/despacho leen el flag generado `pin_hash_configurado`; los UPDATE de `pin_hash` no cambian) y `recover_intake_key` pasa a ROTAR la clave de carga (la base ya no guarda `api_key_plain`): `/entrar` marca la rotación, el despacho avisa con toast, el intake-form traduce `api_key_invalid` a "volvé a entrar". Orden: mig PARTE A → deploy (junto con Caja v48/Admin/Mozo v2.0.15) → PARTE B. Pendiente en ESTADO-REAL.
> (Anterior: **2026-09-08** — ✅ **ENTREGADOS ABAJO + ↶ DESHACER ENTREGA 15 MIN + ORDENAR VIAJES SE GUARDA AL SOLTAR (app v188, mig 149)**. (A) Tab Envíos: sección "✅ Entregados hoy (N)" SIEMPRE visible DEBAJO de las cards en curso — todos los entregados del día operativo (auto y a mano, `delivered_at` desc, chip auto/a mano/en cierre); la tira "Auto-entregados hoy" murió fundida ahí. (B) Cada entregado: Llamar · WhatsApp · Navegar + **"↶ Deshacer entrega · X min" solo dentro de los 15 min y si no está en un cierre** (laudo Nico; vale para auto Y manual) → RPC nueva **`delivery_undo` (mig 149)** atada a la sesión (id + teléfono + `session_epoch`, encargado = mismo negocio), RAISE claro (>15 min · en cierre · no entregado), revierte + descuenta `total_deliveries`, 'undone' por trigger 119 (el motor no re-marca → toast "marcá Entregado a mano"); **`autodeliver_undo` (anon sin checks) DROPEADA**. Print v7 no reimprime en delivered→delivering (leído en DB). (C) Ordenar viajes: el orden se guarda AL SOLTAR y con ▲▼ (44 px), toast "Orden guardado ✓", drag no bloqueado por el recálculo (encola), fila sigue al dedo; "Abrir en Maps" separado. Probado en browser con sesión fake (`screenshots/test-v188-*`) + smoke SQL con rollback (8/8). **⚠ Corrección de calendario: 7Tres7 ABRE los martes (solo cierra LUNES) — la mig se aplicó 13:30 ART en servicio (benchmark 0,48 s, PostgREST 200 después); DDL solo lunes o 02:00-10:00 de acá en más.** Detalle: `docs/ESTADO-REAL.md` sesión 8-sep + PENDIENTES.
> (Anterior: **2026-09-02** — 🎨 **ONBOARDING DEL CADETE: diseño laudado (12 pasos) + ARRANQUE construido (onboard v21 + `arranque.js`)**. Primera sesión con Superdesign: capítulo "Dejá tu teléfono listo" diseñado completo (canvas proyecto `abeb4227`, estado en `.superdesign/resume.json`) y laudado por Nico en este orden: alta → instalar → **arranque** (te llegan los pedidos · te ordena los viajes · cerrás el día) → **permisos** (ubicación → verificado → batería → retoques por marca con "Cómo llegar" → probá tu GPS) → listo · re-entrada. **Construido hoy: el ARRANQUE** — módulo `arranque.js` (ES5, sin deps) con 4 pantallas interactivas: copiás el chat COMO EN WHATSAPP (menú Copiar) → pegás en Cadete OK → el pedido se arma solo → guardás y sumás · mapa con 4 pedidos, ruta punteada y reorden arrastrando (demo automática primero) · **plano de distancias y precios** con los anillos REALES del negocio (RPC definer `wizard_equipo_zonas`, **mig 144** — `delivery_zones` tiene RLS y la anon key no las ve) y los 4 pedidos con su zona/extra · cierre con pills mediodía/noche/todo, formas de pago en los colores de `PAY_CATEGORIES` y desglose POR NEGOCIO plegable (formato §6-ter), tarifa base del tenant (fallback ruidoso). Vive como paso 2 del alta de teléfono (`/onboard?equipo=1`, wizard 5→6 puntos, `eqGo` renumerado). E2E Playwright móvil sobre el archivo real: flujo completo hasta permisos, 0 errores. **Misma sesión, onboard v22: capítulo de PERMISOS construido (`permisos.js`)** — un permiso por pantalla (historia → así tiene que quedar → abrir el ajuste → verificación al volver → festejo): Ubicación VERIFICADA por Permissions API con re-check al volver de Ajustes · Batería confirmada por el cadete (en el APK abre el diálogo del sistema vía `BackgroundGeolocation.showSettings`) · Retoques de tu marca desde `guias-gps.js` (hecho plegado / pendiente abierto con "Cómo llegar" y "Ya lo hice", pills para corregir marca, quirks) · cierra en "Probá tu GPS" (E3). Verde honesto: "Verificado" ≠ "Confirmado por vos". iOS/módulo ausente → lista legacy. Después, v23: "Probá tu GPS" con el tono y la mascota del capítulo; **v24: telemetría de abandono POR PASO (mig 145 `onboarding_events`)** — una fila por evento (wizard/arranque/permisos/gps), `session_id` por carga, `is_test` para pruebas (**todo E2E abre `/onboard?equipo=1&e2e=1`**; `navigator.webdriver` no alcanza) y `device_checks` ya no se escribe en pruebas (lección: un E2E escribió un "fail" a nombre de ale, borrado). **v25: el arranque también en el alta de cadete INDEPENDIENTE** (`/onboard` → "Tengo una moto": CS1 → arranque [te llegan · te ordena] con enlace propio → cs2 "Así cobrás" → arranque [cerrás el día] con la base/zonas elegidas → "Crear mi cuenta"); `arranque.js` acepta `pantallas`/`enlace`/`ctaFinal`/`prefijo`. Build-id `onboard-arranque-cadete-solo-2026-09-02-v25`. **🎨 LAUDO de marca: "Cadete OK" único nombre, 7Tres7 adentro → APK shell v1.2 "Cadete OK" (casco) publicado en `/apk`**, misma firma y appId que v1.1 (actualiza encima). El APK carga la web EN VIVO de Vercel (`server.url`), o sea el onboarding nuevo ya les llega sin reinstalar; el rebuild fue solo por nombre/ícono. Receta y JDK 21 en ESTADO-REAL. ⏳ Nico reparte el link `/apk` · copy "modo empleado" del arranque para 7Tres7 (marca de Nico) · re-entrada (paso 13) en la app · vista del embudo en el despacho · arranque de NEGOCIO (mockups) · **unificación de julio = FCM nativo, EN OBRA (dale Nico 2-sep)**: mig 147 `push_tokens` + edge `push-notify` v2 (Web Push + FCM v1 con cuenta de servicio) + app v187 (plugin push, canal "pedidos"; RPC de registro atadas a la sesión del cadete, mig 148) + **APK v1.3 con Firebase (`google-services.json` local, ignorado en git) publicado en `/apk`**; falta el secret `FCM_SERVICE_ACCOUNT` (Nico) y que la flota instale. Nico usa iPhone; la flota es toda Android → el APK es el canal único; la web instalada queda para iPhone. Detalle: `docs/ESTADO-REAL.md` sesión 2-sep + PENDIENTES.
> (Anterior: **2026-08-19** — 💳📊 **CTA. CORRIENTE fuera del efectivo (app v185 + encargado.js) + RENDICIÓN EN VIVO POR CADETE (despacho v85)**. (1) Bug del cierre 18-ago de Manuel: `getPayCategory` (index.html:3850) y `_payCategory` (encargado.js) mandaban todo método NO reconocido a `'efectivo'` en silencio → la cta. corriente #5889 ($37.500) infló `cash_collected` a $55.500 y el balance dio "te rinde $16.000" cuando **el local le debía $21.500**. Fix: `PAY_CATEGORIES` con `cta_cte` (📒) y `otros` (❔) explícitos; débito/crédito/prepaga→efectivo pasa a regla EXPLÍCITA; desconocido → `otros` visible + console.warn, jamás efectivo; `other_collected = cta_cte+otros` en el cierre (antes 0 hardcodeado); despacho `flPayCat` clasifica `cuenta_corriente` propio (día en vivo lo muestra aparte). Único settlement contaminado en toda la tabla (auditado unnest) = `8a0c8967` — corrección de datos PENDIENTE de dale (ESTADO-REAL). (2) Reporte Nico "si Manuel no cierra el turno no veo su resumen": NO era regresión de v84 (poll/loadPozo intactos) — el resumen individual nunca existió sin cierre, y el gate `!POZO_CADETE` de v72 encima OCULTABA el desglose vivo al filtrar por un cadete. despacho v85: bloque **"RENDICIÓN DE [cadete] · ⏳ EN VIVO · SIN CERRAR"** al filtrar por un cadete con entregas de hoy (misma matemática del cierre: viajes × trip_fee con `pozoBaseFee()` una-fuente, extras por zona, te-rendiría; borde ámbar + leyenda "NO es el cierre oficial"; fallas ruidosas: error en rojo, sin-zona avisa), gate muerto (desglose expandible también con filtro), empty-state de cierres explicativo. Verificado EN PROD con la sesión real de Nico (Manuel hoy: viajes $4.000 + $500 vs efectivo $31.000 → rendiría $26.500) + curls externos `v185`/`despacho-v85`/sw `737-cadete-v185`. Capturas en Downloads. Aparte, mismo día: 7Tres7-Online v64 (input teléfono dominante en el embed de Caja). ⏳ dale de Nico + UPDATE del settlement.)
> (Anterior: **2026-08-18** — 📊 **RENDICIÓN VIVA (despacho v84)** tras el relevamiento del finde: la tab Rendición mostraba data congelada del boot (capturas de Nico 17-ago 00:10: "Todos 7/$178.000" = estado de las 15:36, mientras los chips por cadete re-consultaban y daban números vivos $572.400/$369.100 — NO había filtros cruzados, verificado contra DB al minuto). Fix: `switchTab('pozo')` → `loadPozo()` siempre · el poll de 30s refresca Rendición con el tab abierto · sello "· HH:MM" en la card El día en vivo (regla fallas-ruidosas). Probado en browser (sesión fake) + curl externo `despacho-rendicion-viva-2026-08-18-v84`. Relevamiento finde: sáb 16 récord 140 pedidos/0 cancelados, cierres al peso; pin drag v83 tuvo bautismo real (#5787, audit con Nico como autor); guard re-marcado absorbió 13 intentos; cron 16:30 corre HOY su primera vez real (el sáb aún corrió 15:30). Pendientes nuevos barridos a ESTADO-REAL (captura v84 de Nico · #5590-5599 borrados a confirmar · camino pedido-madrugador · vigilar cron 16:30). ⏳ captura de Nico.)
> (Anterior: **2026-08-16 (3ª parte)** — 📌 **PIN ARRASTRABLE EN EL DESPACHO (v83, migs 142-143) + regla de plata RUIDOSA + tab Plata→"Rendición"** (dale directo de Nico "lo quiero solucionado ahora, haz todo"): pines de activos Y entregados draggable en el Mapa → confirm → RPC `correct_delivery_pin` v2 (devuelve `zone_frozen`; vía cliente nuevo `dbAudit()` con x-encargado-id → `corrected_by` real, sin tocar CORS de edges) → edge `geocode set_manual` (cache aprende). Resolutor 📍 ahora enseña el cache, audita, y verifica post-write si la zona tomó (toast ruidoso). Mig 142: trigger zone_turno v3 respeta zona humana explícita (`zone_source` manual/barrio_alias — barrio-fija estaba rota al escribir) + WARNING al congelar; Caja v34: el guardado de zona relee el row final y grita si la regla de plata lo deshizo (la mentira "guardado" del #5748 murió). Mig 143 (cazada por E2E): x-encargado-id no-staff ya no tumba correcciones por FK. Cron `auto-close-mediodia` movido 15:30→16:30 ART (laudo). $500 de Manuel: laudo = saldar a mano. E2E prod browser ZZTEST grupo-pico residuo cero + curls v83/Caja v34. ⏳ captura de Nico.)
> (Anterior: **2026-08-16 (2ª parte)** — 🔎 **AUDITORÍA panel viejo vs despacho v82** (pedido de Nico tras no poder mover el pin del #5748 en servicio): informe completo en `docs/AUDITORIA-PANEL-VS-DESPACHO-2026-08-16.md` — pin-drag NO portado (Fase 2, urgencia subida), set-zona-en-entregados ❌, resolutor sin `set_manual` ⚠️, y **forense #5748**: `auto-close-mediodia` (cron 15:30 ART, existe aunque el acta decía que no) liquidó el pedido EN CALLE → la regla de plata (mig 77) congeló la zona EN SILENCIO ante el re-geocode (que calculó Zona 2 +$500) y ante el cambio manual desde Caja → Manuel quedó $500 abajo (laudo pendiente). + overload `match_zone_by_coords` 2-args = leak cross-tenant vivo. 11 pendientes nuevos barridos a ESTADO-REAL. Aparte: **Ventas de Caja rota desde v31 (embed ambiguo PGRST201) arreglada → Caja v33** (repo 7Tres7-Caja).)
> (Anterior: **2026-08-16** — 🔥 FUEGO madrugada: tab Pedidos cortaba a MEDIANOCHE y a las 00:00 "arrancó de cero" en servicio (sesiones NUNCA se cerraron; cron limpio) → **despacho v70** (día operativo 6 AM + `artDay()` eliminado) + **app v183**+sw (tira auto-entregados, misma clase). Evidencia SQL: 23 pedidos del día operativo vs 1 con el corte viejo. Luego 🎨 **despacho v71/v72** (dale Nico con mockups): Mapa **CLÁSICO (Voyager cálido) DEFAULT + NEÓN (3 capas screen-blend) en el selector**, pin violeta 3D protagonista con base de anillos, gotas rojas 3D, chip 🏘 barrios manual (default off), mapa muestra SOLO cadetes en servicio (chip 👻 todos), etiquetas con halo blanco en claros + **Plata: desglose por cadete EN VIVO expandible sin esperar cierre**. ⏳ captura de Nico. Después, 🌌 **TEMA AURORA (v73/v74, dale sobre 3 mockups)** y el resto de la MARATÓN hasta **v82 + app v184**: bucle en vivo con Nico (regla nueva: PROBAR renderizado ANTES de deploy, `feedback_bucle_probar_cada_cosa`) — v75-v78 paleta/brillos/entregados · v79 arranca en MAPA + ↻ con toast · v80/v81 Negocio 3 columnas REALES (.pcol) + cards Pedidos = contrato del mockup (#num+$+chips estado) + KPIs · v82 chips AUTO en Plata (cuáles auto-entregados, feature del panel viejo restaurada) + gate de aceptación por `intake_acceptance_mode` (tenants 'direct' = "entrando, lo confirma la Caja" SIN botones; app v184 gatea por flag, hardcode de cinturón). 🎬 Aparte: repo aislado `gemini-playground` con REPLAY 3D MapLibre de la noche real (mascota en moto por cadete) — demo para el pendiente marketing. Detalle: `docs/ESTADO-REAL.md` sesión 16-ago partes 1-5.)
> (Anterior: **2026-08-15** — 🎨 Mapa look GEMINI (despacho **v69**): Nico trajo imagen+código de Gemini como mockup aprobado; calles del fondo oscuro pasan de azul a VERDE NEÓN (hue-rotate del pane), local = pin violeta 3D pulsante con anillo amarillo (murió el 🏪), pines de pedidos con gloss 3D (color POR CADETE conservado — desvío declarado del mockup todo-rojo), anillos más presentes, sidebar Cadetes estilo slate (#0f172a, EN VIVO chip esmeralda, cards de pedidos con precio esmeralda). Selector de fondos/zoom fluido/semáforo APK intactos. ⏳ captura de pantalla de Nico. Detalle: `docs/ESTADO-REAL.md` sesión 15-ago.)
> (Anterior: **2026-08-14 CIERRE** — el día completo llevó el despacho **v45→v68** y la app cadete **v180→v182**. Además de los 5 frentes (abajo): 🗺️ Mapa look COMANDO (fondo negro, calles azules, nombres de calle amarillos, 24 barrios reales OSM en lila — Frank Allan incluido; deslizamiento suave tipo Uber; selector 4 fondos; full-bleed desktop borde-a-borde; zoom fraccional fluido — filtros por PANE, no por tile; labels anti-colisión) · 📵 **SEMÁFORO DE APK** (señal = evento nativo del motor GPS, 48h dormido; chips en Equipo + avisos en Mapa solo roster de hoy + wa.me manual) · 💰 Plata con conteos "(n)" y colores por método · 🛵 app cadete **Ordenar Viajes v181** (pin 38px con Nº de parada, origen inteligente local/posición con &origin= en el link, reorden arrastrando con registro delivery_order para el sombra Vespa) · 📤 cierre/rendición a DINGBATS (v182/v67 — el redirect de WhatsApp mangleaba emojis; wa.me limpio verificado) · ✅ receptor GPS verificado SANO (el 13 no se usó el teléfono) · 🧹 **regla nueva: sección PENDIENTES única en ESTADO-REAL** [qué|quién|gatillo] — barrida en cada cierre. Detalle canónico: `docs/ESTADO-REAL.md` sesión 14-ago partes 1-14.)
> (Frentes del día, primera tanda: 🔧 **REPARACIÓN POST-MIGRACIÓN AL DESPACHO — 5 frentes auditados por Nico con capturas, todos cerrados**: Mapa = Fleet COMPLETO portado (v46-v48: cadetes vivos, pines, rutas por calles, detalle con rendición, alertas GPS, Panel avanzado a 1ª card de ⚙️ Negocio) · Plata EN VIVO desde orders + filtro por cadete + día operativo 6 AM (v49-v51) · pactada = UN botón "Confirmar para las HH:MM" + semáforo contra la pactada (v52) · zonas mapa-protagonista + desktop de Negocio/Plata/Equipo + fix tabs resize (v53). **Reglas nuevas de Nico EN MEMORIA PERMANENTE:** (1) toda obra de UI cierra con CAPTURA de la pantalla de Nico — curl no alcanza; (2) mockup + dale ANTES de código; (3) sin scroll lateral — chips/cards envuelven en filas. ⚠️ Hallazgo: 13-ago no se usó el teléfono en servicio → `delivery_locations` sin filas y 0 auto-entregas; acción pendiente: re-login del APK de Manuel al volver al servicio. Detalle canónico: `docs/ESTADO-REAL.md` sesión 14-ago partes 1-4.)
> (Anterior: 2026-08-13 — 🏁 **SESIÓN GIGANTE — despacho SUPERFICIE ÚNICA COMPLETA**: despacho v38→v43 (semáforo · Historial · KPIs · Equipo completo · resolutor de direcciones · Precios con anillos arrastrables · Perfil+alias) + migs 134-141 + Vespa 3 piezas (pin-only real · bandeja expediente v178 · rutas sombra cron 06:25) + hats DESCONGELADO opción B (entrar v9) + guard re-marcado #5527 (app v180) + Histórico panel unificado v179. **Detalle canónico: `docs/ESTADO-REAL.md` sesión 13-ago partes 1-11.** Deuda con gatillo: FCM nativo (push nació huérfano — `feedback_unificacion_apk_barrer_pwa`), switch quién-paga=6.7, horarios=Capa 2).
> (Anterior: 2026-07-22 — FLIP RLS ENFORCING en `orders`/`staff` + NOT NULL business_id + login RPC-only; build v136.)
>
> Estructura: 1) panorama del producto, 2) arquitectura técnica, 3) automatizaciones, 4) schema Supabase, 5) lo último que se sumó, 6) lo que se está puliendo + deuda registrada, 7) lo que falta. Densidad alta, pensado para que un modelo nuevo pueda dar respuestas correctas sin pedir información extra.

---

## 🔒 Coordinación casa ↔ negocio (regla desde 6-oct-2026)
- **Antes de trabajar:** `git fetch` + `git pull` y leer [COORDINACION.md](https://github.com/NicoHernaez/737-Gestion-Admin.BrigadaAI/blob/main/COORDINACION.md) en Brigada.
- **Antes de publicar:** reservar el repo y la versión en COORDINACION.md (commit + push) — si la otra PC lo tiene ocupado, no se publica.
- **Al terminar:** registrar el despliegue en "Últimas publicaciones" y liberar el repo.

---

## 1. Panorama del producto

**Cadete OK** es la app de delivery del ecosistema gastronómico de Nico Hernáez.

- **Repo:** `NicoHernaez/737-CADETE` · **Deploy:** `737-cadete.vercel.app`
- **⚖️ SEPARACIÓN DE SUPERFICIES (regla, 21-jul — EVOLUCIONADA 22-jul):** `737-cadete.vercel.app` (app de 7Tres7) y `app.cadeteok.com` (producto SaaS) comparten repo+deploy+base. **DECISIÓN 22-jul (dogfooding): la regla "7Tres7 no se toca" evoluciona a "7Tres7 ADOPTA por decisión de Nico, ESCALONADO y REVERSIBLE"** — la navegación por tabs se activa POR PERSONA vía `staff.ui_tabs` (UPDATE, sin deploy, reversible al instante; false = vista vieja). Secuencia: (a) Nico mañana post-servicio-limpio del estreno RLS → (b) tras 1-2 servicios OK, Manuel (avisado por Nico) → (c) tras un par de servicios de Manuel, la flota. Si algo confunde EN SERVICIO: flag a false y se arregla en frío. **El panel de encargado (Fleet/Intel/Histórico/Editor) NO está en alcance.** 7Tres7 = primer cliente usando el producto real.
- **Single-tenant** para 7Tres7 (restaurante en General Pico, La Pampa) — diseñada con foco multi-tenant a futuro pero hoy hardcodeada al merchant.
- **Stack:** HTML single-file (`index.html`), Tailwind CDN, Leaflet maps, Supabase JS v2, vanilla JS, sin build step.
- **Supabase compartido** (mismo proyecto que toda la suite 7Tres7): `yfdustfjfmifvgybwinr`.
- **💰 TARIFA BASE = UNA FUENTE (30-jul, build v159 — cierra la clase de bug $3000/$3500/$4000):** la base del viaje vive en **`business_config.delivery_base_fee`** (7Tres7 backfilleada a 4000, script `20260730_delivery_base_fee_7tres7.sql`; la mig 128 no backfilleaba). Lectores: `getTenantBaseFee()` en index.html (cacheada, fallback `BASE_PAY_PER_DELIVERY=4000` con console.warn) → heatmap de precios (antes hardcode 3500) · `Z2_DEFAULTS.base` de encargado.js (antes 3500; poda del 3500 viejo horneado en localStorage `cadete_z2_formula_v1`) · `runningPay` del mapa · alta rápida de despacho.html (antes insertaba `trip_fee: 0` → Caja lo excluía del arqueo en silencio) · entrar.html propaga `trip_fee: null` (no 0) para que apliquen los fallbacks. **Regla: NUNCA más un precio base hardcodeado — se lee `getTenantBaseFee()`/`delivery_base_fee`.** `staff.trip_fee` sigue siendo el valor POR CADETE (Caja arqueo + app cadete lo leen directo).
- **Build actual:** v167 (sw.js + meta build-id — 30 jul 2026: ✏️ editar visible v167 · fijo-manda-hoy + Dispositivos col. izquierda v166 · fijos mig 133 v165 · cadetes 2 col v164 · roster panel + no-pisa v162/v163 · sesión única cadete v161 · avisos push + badge v160 · base fee por tenant v159; 28 jul: ícono casco v152 … frecuentes en Perfil v158). despacho-v36 (fijo-manda-hoy; v35 fijos mig 133; v34 toggle solo su flag; v33 día operativo 6 AM; v32 roster mig 130) · entrar-v7 (claim de sesión cadete + aviso otra_sesion; v6 trip_fee null). Otras superficies: entrar-v5 · despacho-v29 (motor embebido + fix altura + desktop) · wa-relay-v2 · **intake-form-v20 (3 bocas + embed + buscador de origen + PAGO EN CASCADA + aviso de precio wa.me + memoria remitente)** · intake-qr-v2 · **onboard-v15 (alta sin PIN + copy "Buscamos que sea rápido" + paso frecuentes CS-F)**. Edges: merchant-intake v9 (save_origin) · cotizar-flete v3 (intake_slug) (¡TODO archivo tocado bumpea su build-id!).

### ⚖️ TABLA CANÓNICA rol → superficie (28-jul, mig 126 — TODO ruteo respeta esto)

| Fila de `staff` | Tenant | Superficie | Cómo |
|---|---|---|---|
| rol `cadete` | cualquiera | **App cadete** (`index.html`; tabs si `ui_tabs`/SaaS) | sesión persistida `737cadete_session_v1` |
| rol `encargado/a` | `business_config.panel_enabled = true` (hoy SOLO 7Tres7) | **Panel Fleet** (`index.html` panel) | handoff one-shot, re-PIN por apertura |
| rol `encargado/a` | `panel_enabled = false` (**default** — todo negocio/grupo/comercio SaaS) | **Despacho** (`/despacho`: Pedidos/Equipo/Flota/Pozo) | sesión `despacho_session_v0` + intake_key recuperable por RPC (mig 127) |

**Regla:** la capability de superficie vive POR TENANT en el server (`panel_enabled`), NUNCA se infiere de `operator_type` (ese proxy mandó al primer negocio real a la app de cadete — capturas 28-jul). Un negocio JAMÁS ve la app de cadete-empleado. Multi-fila → chooser en `/entrar`, sin defaults por rol.

### 📒 ESTADO-REAL.md — LA fuente de verdad de qué existe (Nico 28-jul, freno de reconciliación)

**`docs/ESTADO-REAL.md` se actualiza en CADA cierre de obra** — inventario de 4 columnas (✅ vivo-como-se-aprobó · ⚠️ vivo-pero-distinto · ❌ aprobado-nunca-construido · 📋 solo-spec), cada ✅/⚠️ con verificación EJECUTADA en prod. **Un reporte de cierre que no lo actualiza está incompleto.** Nació del freno del 28-jul (3 casos de "reportado como cerrado" que no era verdad).

### 🔁 BUCLE PERMANENTE — repaso fricción-y-coherencia (Nico 28-jul)

**Cada N semanas (o post-etapa de construcción), una vuelta de repaso fricción-y-coherencia.** Los productos engordan de a un campo por vez; el antídoto es el bucle. Dos barridos: (1) TÉCNICO — E2E por cada tipo de cuenta contra los mockups aprobados, lista de lo roto/viejo/inconsistente; (2) FRICCIÓN — por pantalla: toques, decisiones, ruido, texto, con la vara del principio §0 de la spec ("el flujo te lleva — nunca te frena"). Salida: listas para laudo de Nico, nunca construcción directa del barrido 2.

### 🧪 LECCIÓN — obra que muda un motor → E2E contra los mockups aprobados, sección por sección (28-jul)

Cuando una obra grande muda un motor (ej. el intake-form al modo embebido), el E2E DEBE comparar contra los mockups aprobados **sección por sección** — el "funciona" no alcanza; tiene que funcionar **COMO SE APROBÓ**. La obra del patrón conservó un Pago plano y aplanó cascadas aprobadas sin que ningún E2E lo detectara, porque los E2E validaban flujo, no contrato visual.

### 📐 REGLA DE PROCESO — "LO QUE QUEDÓ AFUERA del mockup" (Nico 28-jul, por el botón de precio que desapareció en silencio)

**El mockup aprobado es un CONTRATO.** Cuando una construcción entrega MENOS que el mockup aprobado (piezas afuera), el cierre lo declara EXPLÍCITO en una sección titulada "LO QUE QUEDÓ AFUERA del mockup", listando cada pieza no entregada y por qué. Nunca más una pieza aprobada que desaparece sin declararse. Corolario: una regresión declarada por Nico = buscar sus hermanas (comparar TODO el mockup aprobado contra lo construido, no solo la pieza señalada).

### 1.1 Vista cadete (PWA mobile)

Flujo: **Login → Home con pedidos asignados (ordenados por `delivery_order` ASC) → Navegar / Entregar → Cierre de turno → Mis cierres 30d**.

| Pantalla | Qué hace |
|---|---|
| Login | Teléfono (8+ dígitos), sin PIN por ahora. Valida contra `staff` (role `cadete` + `is_active=true`). |
| Home | Header sticky con wordmark Cadete OK + avatar + status (Online/Offline). Lista de pedidos asignados ordenada por `delivery_order ASC` (Sprint 2.5 — los despachados en batch desde Caja aparecen ya en el orden TSP óptimo). |
| Pedido asignado | Card por pedido: nombre, dirección + hint cyan de `address_notes`, items, total, método de pago. Botones: 📞 Llamar, 💬 WhatsApp, 🗺️ Navegar, ✓ Entregado, ⚠️ Reportar problema. |
| Modal "Ordenar viajes" | Cuando hay 2+ pedidos: llama Routes API con `optimize=true`, calcula orden óptimo (TSP) + ETA por parada + botón "Abrir en Google Maps" multi-stop. **Útil cuando el cadete recibe pedidos individuales** (los batches ya vienen ordenados). |
| Cierre de turno | Settlement: entregas, base pay, zone bonuses, balance condicional ("Debe al local" / "El local te debe" / "Cuadrado" — Sprint 2.3). Tabs mediodía/noche/todo. INSERT en `delivery_settlements` **siempre con shift explícito** (Sprint 2.1A). |
| Modal "Mis cierres (30d)" | Sprint 2.2 — solo cadete: lista de cierres últimos 30 días, tabs mediodía/noche/todo, fila compacta con fecha, shift, deliveries, balance, breakdown 💵💳📱. |
| PWA install banner | Android: prompt nativo después de 3s. iOS: instrucción "Tocá Compartir → Agregar a inicio" después de 5s. No reaparece por 7 días si descartó. |

### 1.2 Panel encargado (desktop, exclusivo Nico)

Acceso: **solo el teléfono `2302515656`** (Nico) ve este panel. `isEncargado(session) → session.phone === ENCARGADO_PHONE`.

4 tabs principales en la parte superior con wordmark Cadete OK al inicio:

| Tab | Qué tiene |
|---|---|
| **🛵 Fleet** | Mapa Leaflet con cadetes en vivo (markers animados con CSS `transition: transform 0.6s linear`), breadcrumb del recorrido último 30 puntos / últimos 30 min ajustado a la calle vía Google Roads API, pedidos activos como markers de destino, sidebar derecho fijo con cadetes/pedidos/stats del día. Click en cadete abre detail panel con pills mediodía/noche/todo + 3 admin actions (cerrar turno, editar dirección, set zona). |
| **🧠 Inteligencia** | Panel BI completo. KPIs (pedidos, revenue, ticket promedio, clientes únicos). 4 modos de mapa: Heatmap / Por barrio / Por zona / Por hora. 7 rankings en sidebar (tabs internos): Barrios / Zonas / Horas / Días / Cadetes / Clientes top 25 / Pagos. Filtros combinables: período, día puntual, zona, barrio, cadete, método pago. Export CSV. |
| **📊 Histórico** | Tabla de cierres con 2 vistas: "Por cierre (resumen)" y "Por pedido (detalle)". Filtros: rango (7/30/90/todo), día puntual, turno, cadete, en por-pedido también método pago + zona. Export CSV adapta columnas según vista. |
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
| Ver "Mis cierres 30d" | ✅ | ❌ (usa Histórico) |
| Ver tabs Fleet / Inteligencia / Histórico / Editor | ❌ | ✅ |

---

## 2. Arquitectura técnica

### 2.1 Frontend (single-file HTML)

```
737-CADETE/
├── index.html          ← App cadete + screen-encargado
├── encargado.js        ← Panel admin (Fleet, Inteligencia, Histórico, Editor)
├── geofence.js         ← Histéresis 50m enter / 150m exit, MIN_INSIDE_SEC 30
├── geocoding.js        ← Cliente del edge function geocode (cache localStorage L1, edge L2, Nominatim L3)
├── heatmap.js          ← Legacy
├── barrios.js          ← Polígonos hardcoded antiguos (legacy)
├── sw.js               ← Service Worker network-first
├── manifest.json       ← PWA: name "Cadete OK", theme #dc2626
├── reset.html          ← Helper para forzar unregister del SW
├── assets/brand/       ← Logo wordmark + icon + 3 mascots
├── database/           ← Migrations SQL versionadas (29 hasta el 33 al 21-may)
│   ├── scripts/        ← Scripts DML one-shot (backfills, seeds), separados de migrations
│   └── README_vespa_learnings.md  ← Patrones observados para Vespa Sprint 4
└── supabase/functions/ ← Source versionado de las edge functions
    ├── process-geocode-queue/
    └── auto-close-shifts/
```

### 2.2 Backend (Supabase)

**Proyecto:** `yfdustfjfmifvgybwinr` (compartido con todo el ecosistema 7Tres7).

**6 edge functions deployadas con `verify_jwt: false`:**

| Función | Body | Devuelve | Usada por |
|---|---|---|---|
| `geocode` | `{ address, city?, force_refresh? }` | `{ lat, lng, source, cached, found, formatted_address, directional_recognized }` | Cliente cadete, Caja, RPC interno |
| `snap-to-road` | `{ points: [[lat,lng]...] }` (max 100) | `{ snapped: [...], source }` | Encargado breadcrumb (Roads API) |
| `routes-eta` | `{ origin, destinations, optimize? }` | `{ totalDurationSec, totalDistanceMeters, legs, optimizedOrder, polyline }` | Caja (ETA WhatsApp individual + batch), Cadete (modal Ordenar viajes) |
| `auto-close-shifts` (v3) | `{ shift: 'mediodia'/'noche', dryRun? }` | `{ shift, settlementDate, window, created, skipped }` | pg_cron `auto-close-noche` 02:00 ART. Sprint 2.1B fix idempotencia: settlements de un shift no bloquean al cron del otro shift. |
| `process-geocode-queue` (Sprint 1.4) | sin body, opcional `?dry_run=true` | `{ processed, done, needs_review, failed, retried, cache_hits, google_hits, nominatim_hits, duration_ms }` | pg_cron cada 1 min. Drena `geocode_queue` con batch SIZE=10, FOR UPDATE SKIP LOCKED. |
| `weekly-pasta-report` | — | reporte | cron semanal |

`GOOGLE_MAPS_KEY` en Supabase secrets — nunca expuesta al cliente. Degradan a Nominatim/haversine si Google falla.

### 2.3 PWA + offline

- Service Worker network-first con cache fallback
- Pre-cache de assets brand
- Tiles de mapa cacheados al navegar
- Banner de instalación

### 2.4 Tracking GPS

- `navigator.geolocation.watchPosition` arranca al login
- Posición se inserta en `delivery_locations` ring buffer cada ~15s
- Histéresis geofence 50m enter / 150m exit
- **Limitación conocida**: `watchPosition` se throttlea en background del browser. Solución estructural pendiente: Capacitor (Sprint 5).

---

## 3. Automatizaciones activas

### 3.1 pg_cron jobs (Supabase)

| Job | Cron (UTC) | Cron (ART) | Llama | Estado |
|---|---|---|---|---|
| `auto-close-noche` | `0 5 * * *` | 02:00 | edge `auto-close-shifts` con `shift=noche` | ✅ activo. Sprint 2.1B fix idempotencia live. |
| `process-geocode-queue` (Sprint 1.5) | `* * * * *` | cada 1 min | edge `process-geocode-queue` (sin auth, patrón canónico Supabase) | ✅ activo. Drena pendientes de `geocode_queue` con batch 10. |

**Nota Sprint 2.1**: `auto-close-mediodia` NO existe (decisión Sprint 2.1: el cierre del mediodía se hace manual cuando el operador físicamente cobra al cadete; un cron auto crearía settlements antes de que el cobro real termine).

### 3.2 Triggers SQL en Supabase

| Trigger | Tabla | Evento | Qué hace |
|---|---|---|---|
| `create_print_jobs_for_order` (v7) | `orders` | AFTER INSERT/UPDATE | Crea print_jobs según `print_categories` |
| `trg_orders_assign_zone` (Sprint 1.3) | `orders` | AFTER INSERT | Si `delivery_type='delivery'` + address no vacía + `delivery_zone_id IS NULL` → encola en `geocode_queue`. Fire-and-forget envuelto en EXCEPTION. **Resuelve el problema histórico de pedidos sin zona cuando el cadete no abre la app.** |
| `update_*_updated_at` | varias | BEFORE UPDATE | Auto-actualiza `updated_at` |
| `trigger_update_customer_stats` | `orders` | AFTER INSERT/UPDATE | Recalcula stats del customer |
| `trigger_update_customer_retention` | `customers` | BEFORE UPDATE | Recalcula retention/churn |

### 3.3 Refrescos en frontend

- `_updateFleet` cada 8s en panel encargado (cadetes online + breadcrumb + pedidos activos)
- `_updateSidebar` cada 15s (cadetes resumen + pedidos del día)
- Supabase Realtime sobre `orders`: insert/update auto-refresca lista en cadete + Caja
- Caja Sprint 2.5: header sticky de selección batch reactivo a `selectedForDispatch` Set. Realtime deselecciona automático si otro cajero despacha el mismo order (toast "se quitó de tu selección").
- Service Worker: reload automático al detectar nuevo controlador

---

## 4. Schema Supabase relevante

> Anon key hardcodeada en `index.html` de cada repo (no es secreto). Service role solo en edge functions secrets.

### 4.1 Tablas core

**`staff`** — cadetes y encargados
- `id`, `name`, `phone` (**NO es UNIQUE** — solo `staff_pkey`+índice plano `idx_staff_phone`; un cadete en 2 negocios = 2 filas), `pin_hash` (SHA-256 hex del PIN, sin salt), `role`, `is_active`, `driver_status`, `trip_fee`, `business_id`, `last_location_lat/lng/at`
- 5 cadetes activos hoy: ale, Bauti, Cami, Fernando, Manuel. Encargado: Nico (`f013fdbd...`).

**`orders`** — pedidos
- `id`, `order_number`, `customer_id`, `driver_id`, `assigned_to`
- `delivery_type` (`delivery`/`pickup`/`local`)
- `status` (`pending`/`confirmed`/`preparing`/`delivering`/`delivered`/`cancelled`/`ready`)
- `delivery_address`, `delivery_lat/lng`, `delivery_zone_id`, `delivery_problem_type`, `delivery_photo_url`
- `delivery_order` INT (Sprint 2.5 — posición 1..N dentro del batch TSP de despacho. NULL para individuales)
- `items` JSONB, `subtotal`, `discount`, `delivery_fee`, `total`, `payment_method`, `payment_status`
- `scheduled_for` TEXT
- `confirmed_at`, `delivering_at`, `delivered_at`, `created_at`, `updated_at`
- **UNIQUE PARTIAL INDEX** sobre `(driver_id, delivery_order)` WHERE active (Sprint 2.5 migration 32)

**`delivery_zones`** — 5 zonas circulares hoy:
- Zona 0 (1000m, -$500), Zona 1 (1500m, $0), Zona 2 (2200m, +$500), Zona 3 (2800m, +$1000), Zona 4 (3500m, +$1500)

**`delivery_locations`** — ring buffer GPS

**`delivery_settlements`** — cierres de turno
- `id`, `driver_id`, `settled_by`, `date`, `total_deliveries`, `cash_collected`, `transfer_collected`, `mp_collected`, `other_collected`, `base_pay`, `zone_bonuses`, `balance`, `order_ids[]`, `notes`, `created_at`
- `shift` TEXT (`mediodia`/`noche`/NULL=manual) — **Sprint 2.1A**: el INSERT desde Cadete OK ahora siempre llena este campo. Settlements con `shift=NULL` solo existen en histórico pre-fix (25 filas pendientes de backfill en Sprint 2.1C).

**`geocode_cache`** — cache compartido del edge geocode
- 1.884+ entries al 21-may. Sirve a múltiples productos del ecosistema.

**`geocode_queue`** (Sprint 1.1) — cola async para asignar lat/lng/zone_id
- `id`, `order_id` FK orders ON DELETE CASCADE, `address`, `attempts`, `status` (`pending`/`processing`/`done`/`failed`/`needs_review`)
- `result_lat/lng/zone_id/source/confidence/outside_max_radius`
- `created_at`, `updated_at`, `started_processing_at`, `processed_at`, `next_attempt_at`
- Partial UNIQUE INDEX evita duplicar orden activo
- RLS enabled + zero policies (solo service_role accede)

**`order_driver_changes`** (Sprint 2.5 migration 30) — audit log
- `id`, `order_id` FK orders, `old_driver_id`, `new_driver_id`, `old_assigned_to`, `new_assigned_to`
- `changed_by`, `source` (`individual`/`batch`), `batch_id` (agrupa cambios del mismo despacho batch)
- `changed_at`
- RLS enabled, SELECT abierta para Vespa/reports, INSERT solo service_role

### 4.2 Tablas relacionadas (otras apps)

- `customers` (CRM, 2.200+, con `retention_status`, `churn_risk_score`)
- `lucy_addresses` (Sprint 5 may del proyecto 7Tres7 — 924 direcciones con coords + comments)
- `printers`, `print_jobs` (impresión multi-PC)
- `dining_tables`, `dining_sections` (salón)
- `business_config`, `categories`, `subcategories`, `products`

### 4.3 RPCs importantes

| RPC | Sprint | Qué hace |
|---|---|---|
| `lookup_customer_by_digits(p_digits text)` | base | Búsqueda por teléfono con índice expression reverse. |
| `match_zone_by_coords(p_lat, p_lng)` | 1.2 | Devuelve `(zone_id, outside_max_radius)` para un punto. Loop sobre zonas circulares por radius ASC. STABLE. |
| `enqueue_geocode_for_order(p_order_id)` | 1.3 | Helper manual para encolar un pedido en `geocode_queue`. Returns boolean. |
| `lock_and_claim_geocode_batch(p_limit)` | 1.4 | SELECT FOR UPDATE SKIP LOCKED + UPDATE a processing atomic. `lock_timeout=5s`. |
| `dispatch_orders_batch(p_driver_id, p_driver_name, p_orders jsonb)` | 2.5 | Despacha N pedidos (1..8) en orden TSP atómico. FOR UPDATE evita race multi-cajero. Audit en `order_driver_changes`. Hard cap 8. |
| `set_order_delivery_position(p_order_id, p_new_position)` | 2.5 | Cambia `delivery_order` con swap automático si la posición está ocupada por otro pedido activo del mismo cadete. Idempotente. **v188: la app del cadete la llama al soltar / ▲▼ en Ordenar viajes.** |
| `delivery_undo(p_order_id, p_staff_id, p_phone_digits, p_epoch)` | mig 149 (8-sep) | Deshacer entrega (auto o manual): caller = driver con sesión viva (teléfono + epoch) o encargado del mismo negocio · RAISE si no entregado / >15 min / en `delivery_settlements.order_ids` · status delivering + delivered_at NULL + total_deliveries −1; 'undone' por trigger 119. Reemplaza `autodeliver_undo` (dropeada). |

---

## 5. Lo último que se sumó

### Jornada 30 jul 2026 (cierre 5) — 📌 CADETES FIJOS: plantilla semanal + roster diario como OVERRIDE (mig 133; panel/app v165, despacho v35, Caja v23)

- **Pedido de Nico:** "Manuel trabaja todos los días excepto excepción, Fernando los
  findes". Modelo: **`roster_template`** (staff × día de semana, chips 📌 L M X J V S D;
  RLS claimless espejo mig 132) + **`daily_roster` pasa a flags NULLEABLES**: NULL = vale
  la plantilla · true/false = override explícito del día, POR FLAG. **Efectivo(turno) =
  override ?? plantilla[dow]** — destildar SOLO la noche de un fijo no le toca el
  mediodía (verificado REST: patch {noche:false} deja `{mediodia:null,noche:false}` →
  mediodía sigue del fijo). No-se-pisan intacto.
- **Dónde se edita el fijo:** panel (Cadetes → Mis cadetes, chips bajo cada nombre) y
  despacho (Equipo). **Caja solo resuelve** (los fijos aparecen ya prendidos con 📌;
  destildar ahí = la excepción de hoy). Toggles ☀️/🌙 en las 3 superficies muestran lo
  EFECTIVO; "· hoy 📌" cuando viene del fijo. Dispositivos del panel filtra por efectivo.
  "Repetir los de ayer" (despacho) solo aparece si no hay NADIE efectivo (con fijos es
  redundante). Fallback intacto: sin nadie efectivo → lista completa.
- **Cadena de deploys verificada por curl:** app/sw v165 · despacho v35 · Caja v23 +
  sw v12. Datos de prueba borrados; la marca REAL de Nico (Manuel hoy, ambos turnos)
  quedó intacta. ⏳ Ojo de Nico: poner los fijos reales (Manuel L-D, Fernando S-D) desde
  el panel y verificar el modal 🛵 ENVIAR esta noche.
- **+ v169 (pedido Nico: "una sola lista, por qué otras filas más"):** la sección
  Dispositivos MURIÓ — el estado del equipo es un CHIP en la fila de cada cadete
  (detalle completo en el tooltip: modelo, Android/WV, APK, app viva, fecha) y el botón
  **QR** de alta vive al final de la misma fila. "QR de alta" general pasó al header de
  Mis cadetes; WhatsApp de soporte quedó abajo de "+ Agregar cadete". Una lista, una
  columna (max 720px). `_renderDevicesSection` → `_loadDeviceData`/`_devChipHtml`/`_supportWaHtml`.
- **+ v168/despacho-v37/Caja-v24 (2º tropiezo de Nico con overrides invisibles):** al
  destildar ☀️/🌙 quedaban excepciones "hoy no" que pisaban al fijo SIN verse. Tres
  fixes de raíz en las 3 superficies: (1) **excepción visible** — borde ROJO + tooltip
  "excepción de hoy, tocá para volver a lo de siempre" cuando el override difiere del
  fijo; (2) **auto-limpieza** — tildar hacia lo que ya dice el fijo guarda NULL (sin
  excepción pegajosa), no un true/false; (3) etiqueta "hoy" junto a ☀️/🌙. Overrides
  del 30-jul limpiados por SQL (Manuel vuelve a regirse por su fijo L-D).
- **+ v167:** botón ✏️ visible por fila en Mis cadetes (el editor con Desactivar solo se
  abría tocando la fila y con los chips ya no era obvio — reporte Nico).
- **+ v166/despacho-v36 (reporte Nico con capturas, causa diagnosticada en DB):** Manuel
  fijo L-D pero la lista seguía completa — un override viejo de sus pruebas
  (`noche:false` = "hoy a la noche no") le ganaba al fijo EN SILENCIO. **REGLA nueva:
  tocar un chip del fijo del día de HOY resetea el override de hoy a NULL ("tocaste el
  fijo → hoy manda el fijo")** — en panel y despacho; el override de Manuel se limpió a
  mano por SQL. Además layout: 📱 Dispositivos pasa a columna ANGOSTA a la IZQUIERDA
  (grid 280-340px + 1fr; media query <900px = 1 columna con Mis cadetes primero).

### Jornada 30 jul 2026 (cierre 4) — 📋 roster TAMBIÉN en el panel (Cadetes → Mis cadetes, v163) + "no se pisan" (despacho v34, Caja v22)

- **Nico buscó "admin cadetes" en el PANEL de Cadete OK (captura)** → el roster ahora
  también se marca ahí: tab **Cadetes → Mis cadetes**, toggles ☀️/🌙 por fila + chip
  "· hoy" + contador "X hoy · N en el equipo" + leyenda ("en Caja, al elegir cadete se
  muestran solo esos"). Misma tabla `daily_roster`; el panel usa `dbEncargado` sin claim
  → RLS claimless→7Tres7 (mig 132). El panel MARCA; la selección filtrada vive en Caja.
- **"Que se pueda seleccionar de los lados, conectado, sin pisarse" (pedido Nico):**
  (a) Caja refresca el roster al abrir modal Enviar / Administrar / batch (lo marcado en
  el panel llega sin F5; el panel re-lee al entrar al tab). (b) **Cada toggle upsertea
  SOLO su flag** (`Prefer: merge-duplicates` con columnas parciales) → dos superficies
  abiertas a la vez no se pisan el flag que no tocaron — probado por REST: {mediodia:true}
  + {noche:true} con "cache vieja" = ambos true. (c) En el panel se guarda ANTES de
  re-renderizar (el re-render re-lee de la DB = autoridad).
- Builds verificados por curl: app/sw **v163** · despacho **v34** · Caja **v22** + sw
  **v11**. Fila de prueba del roster borrada (roster_rows=0 — arranca virgen esta noche).
- ⏳ Ojo de Nico: marcar el roster de esta noche desde el panel y abrir el modal 🛵
  ENVIAR en Caja — debería listar solo los marcados.
- **+ v164 (pedido Nico con capturas):** tab Cadetes en DOS COLUMNAS — 📱 Dispositivos a
  la PAR de Mis cadetes (estaba abajo, "dividido confunde"; grid auto-fit, 1 columna en
  angosto) y Dispositivos lista **SOLO los del roster de hoy** (hint "Mostrando solo los
  que trabajan hoy"; sin marcados → todos, para que la columna no parezca rota). Se
  actualiza en vivo al tocar los toggles.

### Jornada 30 jul 2026 (cierre 3) — 🔐 SESIONES §8-ter CONSTRUIDA (mig 131, v161) + 📋 roster en CAJA (mig 132) + fix roster 6 AM (despacho v33)

- **🔐 §8-ter LAUDADA Y CONSTRUIDA — laudo Nico: HÍBRIDO POR ROL.** Cadete = UNA sesión
  viva (`staff.session_epoch`, last-login-wins): /entrar bumpea el epoch vía RPC
  `cadete_claim_session` (fail-soft) y la app compara al boot + foreground + cada 60s →
  distinto = logout SIN marcar offline → `/entrar?otra_sesion=1` ("entraste desde otro
  dispositivo"). Organizador/encargado = multi-sesión permitida (celu+compu del despacho,
  caso real de Nico — cero cambios). Sesiones legacy ADOPTAN epoch en su próximo boot
  (la flota 7Tres7 no se deslogueó por el deploy). **E2E prod (2 contextos browser,
  fixture ZZTEST grupo-pico, residuo cero):** A entra (epoch 1) → B entra (epoch 2) → A
  expulsado al boot con aviso ✓ → A re-entra (epoch 3) → B expulsado por el guard EN VIVO
  sin reload ✓ · RPC con teléfono ajeno = NULL sin bump ✓. Captura
  `screenshots/e2e-sesion-otra-sesion-aviso-v161.png`. Detalle canónico: spec §8-ter.
  El fix `hats` (chooser/sesión viva) sigue CONGELADO — es otro problema (sector, no cantidad).
- **📋 ROSTER LLEGÓ A CAJA (7Tres7-Caja v20 + sw v9, mig 132):** misma tabla
  `daily_roster`. Se marca en ⚙️ Administrar cadetes (nombre = día entero, ☀️/🌙 por
  turno) y filtra los 3 puntos de selección de Caja: modal ENVIAR CON CADETE (+ pie
  "Solo los de hoy"), dropdown Cadete-y-orden, despacho batch. **Mig 132 = RLS claimless
  al tenant default** (patrón exacto del fix Realtime 24-jul; Caja NO suma headers —
  REGLA 4 CORS intacta). E2E REST: claimless escribe/lee SOLO 7Tres7 ✓ · claim
  grupo-pico no ve filas ajenas ✓ · INSERT claimless cross-tenant = 42501 ✓.
- **🐛 FIX cazado en auto-revisión (despacho v33): fecha del roster = día operativo 6 AM.**
  v32 usaba corte a medianoche → a las 00:00 de un turno noche el roster "desaparecía" y
  los chips volvían al equipo completo en pleno servicio. `rosterDay()` = ART − 6h en
  despacho Y Caja (los dos escriben la misma fecha).

### Jornada 30 jul 2026 (cierre 2) — 📋 ROSTER DEL DÍA en el despacho (mig 130, despacho v32) — spec §7-ter CONSTRUIDA

**Pedido directo de Nico (= el dale):** "si el equipo tiene 7-10 y esa noche trabajan 1-2,
que al asignar aparezcan ESOS, no toda la lista" — para negocio con flota Y grupos. Es la
regla §7-ter que estaba anotada; el placeholder "bloqueado por la charla con los 8" del tab
Equipo MURIÓ (la charla bloqueaba el roster de la flota 7Tres7/pozo — el despacho SaaS no
la necesitaba y Nico lo pidió explícito).

- **Laudo de diseño (30-jul):** arranca VACÍO cada día operativo (sin marcados → chips con
  el equipo completo, nunca frena) + botón "⟳ Repetir los de ayer" (solo aparece si hoy está
  vacío y ayer hubo marcados; repite solo filas ACTIVAS) · granularidad HÍBRIDA día/turno:
  tocar el NOMBRE = día entero (ambos flags), toggles ☀️/🌙 afinan por turno — un negocio
  sin turnos ni se entera.
- **Mig 130:** tabla `daily_roster` (business_id, staff_id FK CASCADE, roster_date,
  mediodia, noche; UNIQUE por día; trigger `update_updated_at`). RLS espejo EXACTO de
  `staff` (`fn_business_claim`), sin policy DELETE — ambos flags false ≡ no trabaja (soft).
- **Despacho v32:** la lista de Equipo ES el roster (chip "· hoy" + contador "X hoy · N en
  el equipo") · `cadetesParaAsignar()` alimenta los chips de asignación Y el panel
  aceptar+asignar: marcados del turno en curso (mediodía 10-16 / resto noche, espejo
  `_currentShift` de la app, reloj ART por UTC-3) · **el asignado aparece SIEMPRE** aunque
  salga del roster (para verlo/desasignar) · guardado optimista con rollback ruidoso.
- **E2E prod browser (fixtures ZZTEST en grupo-pico: org con PIN + 3 cadetes + 2 pedidos,
  residuo cero):** login /entrar→PIN→despacho ✓ · sin roster = 3 chips en ambas cards ✓ ·
  nombre→"· hoy"+contador ✓ · 🌙 individual ✓ · chips filtrados a 2 (Tres desapareció) en
  panel aceptar Y asignación ✓ · asignar desde chip filtrado ✓ · desmarcar al asignado →
  su ✓ sigue visible y el pool de aceptar queda en 1 ✓ · día siguiente (simulado) arranca
  vacío → equipo completo ✓ · "Repetir los de ayer" aplica solo filas activas y el botón
  muere ✓ · DB consistente + updated_at ✓ · consola limpia. Capturas
  `screenshots/e2e-roster-*.png`. Curl externo: `despacho-roster-2026-07-30-v32`.
- **Fuera de alcance (sin cambio):** panel 7Tres7 / Caja siguen sin roster (la asignación
  de 7Tres7 vive en Caja, otro repo — si Nico lo quiere ahí, es obra aparte con su dale).

### Jornada 30 jul 2026 — 🔔 AVISOS PUSH al cadete con la app cerrada + badge en el ícono (mig 129, edge push-notify v1, sw/app v160)

**La obra "(c) push PWA" registrada en ESTADO-REAL el 28-jul. Circuito:** Caja/despacho/app
asigna (`orders.driver_id` INSERT o cambio) → trigger `trg_orders_notify_driver_push`
(pg_net fire-and-forget, WARNING ruidoso si falla, JAMÁS bloquea la asignación) → edge
**`push-notify`** (service role) → Web Push VAPID (`jsr:@negrel/webpush@0.5.0`) a las
suscripciones activas del cadete → `sw.js` muestra la notificación (casco, vibración,
tag `pedido-<id>`).

- **El "número tipo WhatsApp" en el ícono:** Chrome Android NO expone `setAppBadge`
  (verificado en docs 30-jul) — el globito/número lo pone el LAUNCHER de Android por
  notificación NO LEÍDA, que es exactamente el comportamiento WhatsApp. `setAppBadge`
  se usa además donde existe (desktop, iOS PWA): el push manda `count` (activos del día
  operativo 6AM) y `renderOrders` lo gobierna con la app abierta (= pedidos sin entregar).
  Al volver a la app, las notificaciones `pedido-*` se cierran solas.
- **App VISIBLE = sin notificación:** el SW detecta ventana visible y le pasa el evento a
  la página (`postMessage`) — la app ya toast+vibra por Realtime; el push con app abierta
  solo refresca la lista (red de seguridad del Realtime mudo).
- **Permiso:** banner "🔔 Activá los avisos de pedidos [Activar/Ahora no]" (estilo banner
  PWA, re-ofrece a los 7 días, NO se apila con el banner PWA ni compite con el wizard GPS
  — demora 6s). Con permiso ya dado: re-sync silencioso en cada apertura (el endpoint
  puede rotar). Logout → `push_deactivate_subscription` (soft; si entra otro cadete en el
  mismo teléfono, el upsert por endpoint re-asigna la suscripción).
- **Seguridad (mig 129):** `push_subscriptions` RLS ON + CERO policies; RPCs SECURITY
  DEFINER (`push_save_subscription` valida staff activo y falla ruidoso). El edge NO
  confía en el body: relee el pedido y solo manda si `driver_id` coincide (spoof = como
  mucho un aviso legítimo duplicado). **Claves VAPID en Supabase Vault** (secret
  `cadete_push_vapid`, NUNCA en el repo; `push_get_vapid()` solo service_role; el
  appServerKey público vive en index.html). Suscripciones muertas (410/404) →
  `is_active=false` + `last_error` (soft-delete, regla robusto-no-parche).
- **E2E prod (fixture ZZTEST en grupo-pico, residuo cero):** RPC por PostgREST anon
  guarda ✓ y rechaza staff inexistente ruidoso ✓ · INSERT pedido + UPDATE driver_id →
  trigger → pg_net → edge → **FCM real respondió 410** al endpoint fake (410 = VAPID JWT
  válido y procesado) → sub soft-desactivada `gone 410` ✓ · respuesta
  `{"sent":0,"gone":1,"failed":0,"subs":1}` en `net._http_response` ✓ · fixtures
  borrados (orders GP=0, subs=0, staff zztest=0). Curl externo: build-id v160 + sw v160
  + handlers en prod.
- **🕓 Pendiente físico (lo que el server-side no puede probar):** tap real en un celu —
  cadete activa avisos desde el banner y recibe la notificación con la app cerrada. Ideal:
  dogfooding de Nico (2302999999) + una asignación real. **NOTA APK Capacitor:** el
  WebView no tiene PushManager → todo queda dormido sin ruido; avisos en APK = FCM nativo
  (obra aparte, no arrancada).

- **🪟 Ajuste del aviso (molestia de Nico: N pestañas de WhatsApp acumuladas en desktop).**
  El pedido original era `window.open(url, 'cadeteok-wa')` — NO ALCANZA y quedó demostrado
  en E2E: **api.whatsapp.com (COOP `same-origin-allow-popups`) y web.whatsapp.com
  (`same-origin`) DESPOSEEN la pestaña del opener** — `closed` pasa a true, `location` se
  vuelve inmutable (set silenciosamente tragado), `close()` imposible, y el name muere.
  Reusar una pestaña DE WhatsApp es imposible a nivel browser. **Solución (v24): la
  pestaña viva es NUESTRA** — `wa.html` (`/wa`, mismo origen, nunca navega): muestra
  destinatario + mensaje, salta a la app de escritorio vía `whatsapp://` (lanzamiento
  externo, NO navega la pestaña) y deja botón fallback a WhatsApp Web. El despacho la
  reusa por referencia (`_waWin.location.href`) → **verificado: 2 aceptaciones = 1 sola
  pestaña que cambia de chat**. Móvil intacto (UA-check → wa.me directo, el SO intercepta).
  Captura `screenshots/aviso-wa-relay-pestania-unica-v24.jpeg`.
- **🎛️ ASIGNAR POR CHIPS (mini-obra, réplica del patrón de los botones de minutos; el
  dropdown del despacho MURIÓ):** [🟢 Manuel][🟢 Cami][⚪ Ale] — un toque = asignado.
  Online primero (verde), offline después (atenuado, asignable igual). El asignado queda
  "✓ Nombre"; tocar OTRO chip reasigna (audit `order_driver_changes` verificado: NULL→A,
  A→B) · tocar el propio ✓ desasigna (hereda el "—" del dropdown). **Desborde:** hasta 6
  chips enteros; con más, 5 (online primero) + "+N más" que despliega INLINE sin refetch
  (verificado con equipo de 8). Solo despacho — Caja/panel 7Tres7 no se tocó. **A spec
  §7-ter: cuando exista el roster del día, los chips muestran SOLO el roster** (los chips
  son la UI natural de esa regla). Capturas `screenshots/chips-*`.

### Jornada 23 jul 2026 (cierre 2) — 📲 AVISO WHATSAPP al aceptar/rechazar (mig 122, merchant-intake v8, despacho v21, app v148)

- **Hueco cazado por Nico:** la aceptación se registraba pero el remitente solo se enteraba
  si dejaba la página de estados vivos abierta — y el kiosquero la cierra y se va a atender.
- **Mecánica (patrón Caja/rendición — wa.me, NUNCA API de WhatsApp):** tras registrar la
  aceptación/rechazo se abre `wa.me/549<remitente>` con el mensaje armado y el humano toca
  enviar. **El aviso es cortesía, no transacción**: se abre DESPUÉS del UPDATE — si no se
  manda, la decisión vale igual. Sin teléfono (modo direct) → no se abre nada. La página de
  estados vivos convive (dos canales). Pie "· Cadete OK" = la marca entrando al WhatsApp
  comercial (mismo caballo de Troya que la rendición).
- **Mensajes:** aceptar → "✓ ¡Pedido aceptado! Lo busco en X min. — [nombre] · Pedido #N ·
  Cadete OK"; con hora pactada el tiempo se lee contra ELLA → "Lo busco 21:15 para tu
  pedido de las 21:30". Rechazar → "✕ No pude tomar tu pedido — [motivo]. Reintentá más
  tarde o llamame. — [nombre] · Cadete OK". En ambas superficies (despacho + app).
- **Mig 122:** `orders.sender_phone_digits` (aditiva, NULL en no-intake) — el teléfono del
  remitente viaja EN el pedido. Edge v8 lo escribe + **normaliza sin-0-sin-15 TAMBIÉN
  server-side** (espejo exacto de argPhoneD; cazado en E2E: una integración por API que
  mande "0299915…" rompía el wa.me).
- **⚠️ Lección wa.me (cazada en E2E):** el redirect de WhatsApp MANGLEA los emojis con
  presentación emoji (✅, 🛵 → "�"); los dingbats de TEXTO (✓ ✕ — ·) sobreviven.
  Mensajes wa.me = solo esos.
- **E2E (4 escenarios, residuo cero):** aceptar 5' → wa.me correcto al número normalizado ·
  aceptar con pactada → "Lo busco 21:15 para tu pedido de las 21:30" · rechazo con motivo →
  texto honesto · pedido SIN teléfono → no se abre nada. La decisión queda registrada
  aunque el WhatsApp no se envíe (stub de window.open en el test). Captura
  `screenshots/aviso-wa-abierto-mensaje-v21.jpeg`.

### Jornada 23 jul 2026 (cierre) — ✅ ACEPTACIÓN CON TIEMPO (réplica de la confirmación de Online; mig 121, merchant-intake v7, intake-form v11, despacho v19, app v146)

- **Flujo (dale de Nico con 3 agregados):** pedido externo vía ALIAS público nace
  `pending` → card destacada ARRIBA (despacho: ámbar pulsante si pasa
  `acceptance_alert_minutes`=10 — alerta visual, JAMÁS auto-rechazo · app: gated fuera
  de 7Tres7) → aceptar con **[5'][15'][30'][45'][otro]** → `confirmed` +
  `accepted_eta_minutes` (chip ✓15' en la card) → **el que cargó VE estados vivos en la
  misma página del intake** (polling 8s, corte 40 min): enviado → "Aceptado — lo buscan
  en X min" → en camino → "Entregado 🎉". Rechazar → `cancelled` + `rejected_reason`
  visible ("No pudieron tomarlo · motivo"). App acepta = auto-asigna (`driver_id`=yo);
  despacho acepta = solo acepta.
- **Regla server-side (sin flags spoofeables):** credencial API KEY = pedido PROPIO →
  nace `confirmed` (nadie se acepta a sí mismo); alias público → `pending` solo si el
  tenant es `intake_acceptance_mode='required'` (default SaaS). **7Tres7 = 'direct': ni
  un pixel cambió** (verificado en DB + cero pending).
- **Teléfono WhatsApp del REMITENTE (agregado 2):** input propio en el form, 4º lugar de
  la normalización sin-0-sin-15 (`0299915777666`→`2999777666` verificado), OBLIGATORIO
  en required-vía-alias (400 `sender_phone_required` server-side), memoria de frecuente
  en tabla nueva **`intake_senders`** (espejo de intake_recipients; RLS cerrada, solo
  edge) → segunda carga: "✓ ¡De vuelta, Kiosco ZZTEST!" + origen preseleccionado. Queda
  LISTO como destino del aviso por WhatsApp (obra corta futura, NO construida).
- **Mig 121:** `business_config.intake_acceptance_mode` ('required' default / 7Tres7
  'direct') + `acceptance_alert_minutes` (10) + `orders.accepted_eta_minutes` +
  `orders.rejected_reason` + tabla `intake_senders`. Edge v7: acciones `order_status`
  (polling scoped por tenant) y `sender_lookup` (rate-limited). Despacho v19 ganó
  polling 30s (antes no tenía auto-refresh).
- **E2E completo en prod (tenant Grupo Pico + alias temporal, residuo cero):** carga con
  teléfono nuevo → obligatorio+normalizado → pending → card en despacho → acepta 5' →
  página muestra "en 5 min" → delivering → entregado 🎉 · segunda carga autocompleta
  remitente · rechazo con motivo visible · POST con api_key nace `confirmed` · 7Tres7
  intacto. Capturas `screenshots/acept-*`. Curl externo: form v11 · despacho v19 · app
  v146 · sw v146.
- **Hermanas anotadas (NO construidas):** aviso WhatsApp al remitente · pase de mano con
  aceptación (spec §7-bis).

### Jornada 23 jul 2026 (noche) — 🕐 RELOJ vivo + 🤖 guard del motor + 📖 BOCA 1 en sombra

- **🕐 HORA PACTADA CONSTRUIDA (dale de Nico; v144, despacho v17, intake-form v7, edge
  merchant-intake v5):** reloj = cuadrito EN el bloque de retiro + zócalo "¿Algún horario
  especial?" (vacío = lo antes posible; validación ≥ ahora+45 min, patrón Online UI-04b) →
  `orders.scheduled_for` (REUSA la columna de Online). Cards: "🕐 21:30" AMARILLO en el
  colapsado (despacho + app, regla del vistazo) · programados NO compiten (suben a
  pactada−45) · timer contra la pactada ("faltan Xm" / "+Xm" rojo). E2E prod por el link
  real (16:37 persistido) + rechazo de acortado + orden + timers, residuo cero. Capturas
  `screenshots/*hora-pactada*`.
- **🤖 MIG 119 (a/b/c): "cuando un humano deshace, el robot se retira"** — caso 8979923e
  resuelto por Nico (dirección errada → des-entregas del panel → 4 re-marcas). Trigger
  genérico: TODA des-entrega humana (panel/Caja/edición — el hueco: solo el Deshacer del
  cadete insertaba 'undone') → evento que el motor respeta · RE-ARME al corregir la
  dirección (evalúa contra el pin NUEVO — ya lo hacía) · guard = undone posterior al último
  rearmed · clock_timestamp() intra-tx. Smoke 6 pasos con asserts VERDE, residuo cero.
- **📖 BOCA 1 — intake-vision v2 DEPLOYADO EN SOMBRA (mig 120):** foto O texto pegado →
  Claude (claude-opus-4-8, elección mostrada: visión hi-res para manuscritos; el borrador
  gated de Etapa 2 decía haiku por costo) + structured output → campos + confianza por
  campo + hora_pactada. Contexto desde business_config (ciudad/address_system/orígenes —
  nada Pico-hardcodeado) · credencial del intake (key/alias) · gate
  `business_config.intake_vision_enabled` (nico + 7Tres7) · cap $10/mes en vespa_api_usage
  · telemetría de sombra `intake_vision_reads` (extraído vs enviado, fields_corrected vía
  shadow_feedback) · la imagen NO se persiste. **E2E real: texto WhatsApp → extracción
  perfecta (incluido "norte" fiel y "para las 21 30"→21:30) a $0.0198/lectura.**
  **UI CONSTRUIDA (dale de Nico; intake-form v9 + merchant-intake v6):** 📷/📋 dos bocas →
  "Leyendo… (~10 seg)" con voz + timeout 20s + Reintentar → campos llenos (confianza <0.8
  = "⚠️ REVISÁ ESTE", se limpia al tocar) → el humano SIEMPRE envía · botón solo visible
  en tenants de sombra (list_origins.vision_enabled) · shadow_feedback al enviar.
  **E2E FOTO de punta a punta:** nota manuscrita (cursiva) → 8 campos llenos FIELES
  ("108 oeste 743, dpto B" · "Para las 20 hs"→20:00 · "ya pagó x transf."→YA PAGÓ) →
  pedido real con scheduled_for → sombra con fields_corrected → residuo cero. $0.0226 la
  lectura de foto. Captura `screenshots/boca1-foto-campos-llenos-390x844-v9.jpeg`.
  **GATE DE DESTAPE APROBADO (matiz de Nico): POR BOCA, no todo-o-nada** — dirección ≥85% ·
  monto ≥95% · ≥30 lecturas reales con AL MENOS 10 FOTOS de papel físico (celu de la
  flota, J7 incluido). El texto es el caso fácil; el gate lo decide el papel arrugado.
  **⏳ Nico junta las lecturas en la calle** → destape con telemetría a la vista
  (`SELECT fields_corrected, source_kind FROM intake_vision_reads`).

### Jornada 23 jul 2026 (tarde) — 🧹 PASADA DE PRODUCTO DEL DESPACHO (8 piezas, despacho v9→v16 + intake-form v6, conventional commits por pieza)

**El paquete completo de la pasada de Nico (incluye los 3 pulidos viejos). Todo con curl
externo + capturas + E2E prod con ZZTEST en Grupo Pico (3 pedidos en 3 estados, 0
print_jobs, residuo cero). Spec §8-bis y §7-ter nuevas.**

1. **FRONTERA DE PRODUCTO (spec §8-bis):** el despacho lista SOLO `delivery_type='delivery'`
   — salón/mostrador/pickup nunca, en ningún tenant (el intake siempre crea delivery).
2. **"Intake no configurado" MURIÓ:** con key → botón compacto "➕ Cargar pedido"; sin key →
   nada (y el vacío de Pedidos no promete botones que no están).
3. **ORDEN POR URGENCIA:** 🔴 sin asignar ARRIBA con contador · 🛵 en curso (cadete + timer
   "hace X min") · ✅ entregados al final con badge, SIN dropdown.
4. **ENCABEZADO = DIRECCIONES (decisión Nico):** DESDE:/HASTA: si el origen varía (grupos,
   cadetes solos) · solo HASTA: en origen fijo (restaurantes). Sin "DESDE: —" si no hay
   origen. Número + nombre del cliente (join `customers(name)`) al expandir. `TENANT_META`
   (operator_type + centro de zonas) se carga en enterApp.
5. **EQUIPO:** online arriba con 🟢, offline abajo atenuados. Roster sigue preparado sin construir.
6. **POZO:** tabs ☀️ Mediodía / 🌙 Noche / 📅 Todo (espejo de Mi Turno).
7. **FLOTA:** sin GPS fresco el mapa centra en la ciudad del tenant (centro de sus zonas —
   verificado E2E: GP → -35.6566,-63.7568; nunca el planisferio) · GPS viejo = gris +
   "hace X hs" · horas en 24h.
8. **Botón foto del intake SINCERADO a "Pronto":** verificado que NO existe edge
   `intake-vision` (boca 1 sin construir) — el botón vivo hacía sacar la foto y fallar.
   Mismo tratamiento que el chip QR; flujo handlePhoto dormido. (intake-form v6)
- **A SPEC (§7-ter, no construir):** regla de asignación = SOLO roster de hoy (online ≠
  trabaja con este grupo) · aceptación con tiempo (concepto post-birra; hora pactada =
  su input natural) · boca 1 en dos superficies · **REGLA DEL VISTAZO** (el colapsado
  contesta ¿a dónde? ¿para cuándo?; nunca expandir para saber la hora).
- **✅ Monitor mig 117 CONFIRMADO** (corrida madrugada 23): turn_start 18:00 ART del 22 (ya
  no cae en futuro), 95 hist/42 orders/39 delivered, ~10 auto-entregas de Manuel 21-22:30
  ART. Observación: pedido `8979923e` flapeó 4× delivered en 5 min (alguien des-entregaba,
  el motor recerraba) — puntual, no falla.
- **⏳ HORA PACTADA (reloj) — MOCKUP v2 esperando dale de Nico** (`docs/mockup-hora-pactada.html`
  + captura): reloj DENTRO del bloque de retiro (cuadrito + zócalo "¿Algún horario
  especial?", vacío = lo antes posible, validación ≥ ahora+45min — patrón Online) · en cards
  = "🕐 21:30" AMARILLO en el colapsado junto a la dirección (ambas superficies) · orden por
  hora efectiva (pactada − 45) · timer contra la pactada · REUSA `orders.scheduled_for`
  (TEXT HH:MM de Online). NO construido — espera el dale.

### Jornada 23 jul 2026 — 🚪 PUERTA ÚNICA `/entrar` (corrección estructural de Nico; v142, entrar-v1, despacho-v7, onboard-v11, mig 118)

**Freno a la fragmentación de logins: anoche el propio Nico cayó en la puerta equivocada al
abrir app.cadeteok.com desde el negocio. La spec siempre dijo puerta única; ahora está
construida. Detalle canónico: spec §8 reescrita (UNA entrada, N sectores).**

- **`entrar.html` NUEVO** = la puerta del casco (base visual del login del despacho, dale 22-jul).
  Teléfono → PIN solo si el rol lo pide (RPC `login_por_telefono` multi-fila S9, se reusa entera)
  → **RUTEO POR ROL**: cadete → su app (tabs los decide la app con `ui_tabs`/tenant) · encargado
  de `restaurant_with_fleet` → su panel (gate `ENCARGADO_PHONE` de encargado.js intacto) ·
  organizador de grupo/negocio → despacho. **Multi-fila → chooser "¿A cuál entrás?"** listando
  sombreros con su destino — **MURIERON los defaults** (`_pickLoginRow` prefiere-7Tres7 de la app
  y prefiere-courier_group del despacho quedan dormidos con sus logins). "¿Sos nuevo?" → /onboard.
- **Handoffs (contratos existentes, nada nuevo):** cadete = `737cadete_session_v1` persistida ·
  encargado = one-shot `sessionStorage cadeteok_handoff_v1` que index consume y borra (regla 6.1
  re-PIN por apertura INTACTA) · organizador = `despacho_session_v0` persistida.
- **Redirects:** raíz app.cadeteok.com → `/entrar` (murió el 307 a /despacho; vercel.json) ·
  `/app` e index de 7Tres7 sin sesión → `/entrar` (guard; excepciones: handoff en curso y
  `?pin_reset=`) · `/despacho` sin sesión → `/entrar?next=` (query preservado, ej `intake_key`,
  que además ya persiste en localStorage antes del redirect) · logouts de app/panel/despacho →
  `/entrar` · con sesión válida `/entrar` pasa DIRECTO al sector (no re-loguea) · applinks de
  onboard → `/entrar` en ambos hosts (murió la lógica por host del 22-jul).
- **Mig 118 aplicada** (`puerta_unica_reserva_slug_entrar`): slugs `entrar` y `error` reservados
  en `intake_aliases`.
- **E2E prod browser (residuo cero, sin tocar a Manuel ni PIN de Nico):** multi-fila ZZTEST
  (mismo tel = cadete 7Tres7 + org Grupo Pico) → chooser → cadete = app VISTA VIEJA / org = PIN
  (incorrecto rebota) → despacho Grupo Pico scopeado ✓ · encargado ZZTEST 7Tres7 → handoff →
  entra como encargado (home; el panel es gate por teléfono de Nico, comportamiento pre-existente) ✓
  · tel real de Nico → chooser con sus 2 sombreros → "Encargado → tu panel" pide su PIN
  (tramo final = handoff probado + gate intacto; el pass completo lo da Nico) ✓ · dogfooding
  2302999999 → DIRECTO → tabs ON ✓ · sesión viva + /entrar → rebota al sector ✓ · /despacho
  sin sesión → /entrar?next=… ✓ · 737-cadete.vercel.app sin sesión → /entrar mismo host ✓ ·
  "Soy nuevo" → selector onboard ✓ · alias intake `/envio-para-nico` 200 ✓. Capturas
  `screenshots/entrar-*-v1.png`. Curl externo: raíz 307→/entrar + builds v142/v7/v11/v1 + sw v142.
- **Nota conocida:** PRIMERA visita de un encargado en un browser virgen puede rebotar a la
  puerta una vez (auto-reload del primer install del SW consume el handoff one-shot) — paridad
  con el login viejo (el encargado re-logueaba igual); cadetes no lo sufren (sesión persistida).
- **Fix v143 (mismo día, reporte de Nico):** el login viejo "saltaba" un frame antes del
  redirect — el guard de v142 corría en el script principal con el HTML ya pintado. Ahora el
  guard es INLINE EN `<head>` (index v143 + despacho v8): sin sesión, redirect ANTES del primer
  paint. Verificado browser: sin sesión → /entrar directo · sesión dogfooding → entra normal
  (el instante de login visible DURANTE el restore async de una sesión válida es comportamiento
  pre-existente y se asienta solo).
- ⏳ Los pulidos del despacho pedidos el 22 (zoom Flota, filtro pedidos, intake no configurado)
  siguen EN PIE — esta corrección fue primero porque desbloquea el dogfooding de Nico esta noche.

### Jornada 22 jul 2026 (tarde 6-7, CIERRE DEL DÍA) — 🍽️ dogfooding ACTIVADO + 📤 compartir cierre por WhatsApp (v141)

- **Dogfooding de Nico ACTIVADO:** staff "Nico (prueba tabs)" tel **2302999999** (7Tres7, rol
  cadete SIN PIN, `ui_tabs=true`) — verificado en prod: tabs ON (primer flag real en 7Tres7).
  Reversión: `UPDATE staff SET ui_tabs=false WHERE phone='2302999999'`. Aparece en el dropdown
  de Caja (avisado). Secuencia sigue: Manuel con dale tras 1-2 servicios OK de Nico.
- **Tenant "nico" (`cadete-nico-424ba0`) SE CONSERVA** = dogfooding cadete-solo/intake de Nico
  (alias `envio-para-nico`). 2º caso real multi-fila → **chooser Etapa E sube otro escalón**
  (detalle en PLAN-REGISTRO-ABIERTO).
- **📤 PIEZA A CONSTRUIDA (v140→v141):** "Mandar por WhatsApp" en el cierre + 📤 por fila en
  Mi historial. Formato estándar POR CONTRAPARTE (chooser si hay varias) · **wa directo al
  número del negocio si el origen lo aprendió** (`origins_meta`) · navigator.share secundario.
  **REGLA cazada por Nico, explícita en el mensaje: el cadete SOLO rinde efectivo − lo suyo**
  (MP/transf no pasan por él; la fórmula va en la línea del balance). E2E: texto íntegro
  encode/decode + generación real en prod. Captura `screenshots/share-cierre-boton-v141.png`.
  Deuda menor: settlements no guardan cantidades por medio → share del historial sin paréntesis.
  **Pieza B (imprimir vía print_jobs `_raw_text`) = plan aprobado en spec, construir con dale.**
- Intake v5: geocode al salir del campo (patrón único de dirección con el onboarding).
- **⏳ AL RETOMAR:** (1) veredicto del PRIMER SERVICIO con flip RLS (noche 22-jul: shadow +
  Caja/Online/Manuel) · (2) corrida del monitor de la MADRUGADA DEL 23 (valida mig 117) ·
  (3) pass de Nico en celu (alta + share WhatsApp real + un pago QR real para des-sincerar el
  chip) · (4) dale Manuel tabs · (5) Pieza B · (6) charla con los 8 / alta grupo real.

### Jornada 22 jul 2026 (tarde 5) — 📥 INTAKE REDISEÑADO con reconocimiento por teléfono (intake-form-v4, edge merchant-intake v4, mig intake_recipients)

**Pasada de consistencia COMPLETA (3 tandas deployadas) + rediseño del form del alias, todo con
dale por captura. E2E prod + residuo cero (quedó el tenant "nico" = alta de prueba del PROPIO
Nico con su teléfono, 13:13 ART — no se tocó, decisión suya).**

- **Consistencia visual SaaS (3 tandas):** selector con glow + "Arranquemos. ¿Qué sos?" + íconos
  SVG de línea rojos (chau emojis) · éxitos de ambos altas con casco+glow · mascota en n1 ·
  vacíos amables (Pedidos del despacho con casco) · wordmark en headers de despacho e intake
  (el "C" genérico MURIÓ en toda la superficie) · hints "Sin 0 y sin 15" en los 3 campos ·
  **punto 2 resuelto sin tocar**: el login de la app YA usaba las letras sueltas (correcciones
  honestas de auditoría documentadas en el hilo).
- **📥 Form de intake v4 (estructura final de Nico):** Foto → **Retiro UN bloque DOS estados**
  (chips 🏪🏠🏢💼; guardado = cero fricción sin teléfono; nuevo = dirección + tel opcional que
  el origen APRENDE en `business_config.origins_meta`) → **Entrega fusionada teléfono-primero**
  (cliente conocido = la sección se resuelve en un campo) → Pago → Enviar. Comentarios
  desplegables; el de entrega ABSORBE "qué se lleva" (viaja como items).
- **Reconocimiento por teléfono (freno correcto + opción b):** `customers` tiene UNIQUE GLOBAL
  por teléfono (identidad del ecosistema, dedup 4-jul) → NO se tocó. Nace **`intake_recipients`**
  = LIBRETA por tenant (UNIQUE compuesto `business_id+phone_digits`, RLS cerrada, solo edge) +
  **`intake_lookup_log`** (tenant/match/IP/last4). Edge v4: acción `lookup_customer` (≥8 dígitos,
  rate-limit 20/min/IP, scope explícito por tenant) con **fallback SOLO-LECTURA a `customers`
  del MISMO tenant** (7Tres7 arranca con memoria) + upsert de la libreta al crear pedido.
- **E2E prod completo:** 1ª carga aprende origen (meta con addr+tel+tipo) y destinatario → 2ª
  carga: dropdown con el origen (guardado, sin re-pedir tel, chip restaurado) + banner verde
  autocompletando · **privacidad: tel de cliente 7Tres7 desde alias ZZTEST = NO reconocido y
  LOGUEADO como matched=false** · clave compuesta: mismo tel en 2 tenants = 2 filas ·
  fallback historial con credencial temporal de 7Tres7 = `source:"historial"` ✓ · customers
  intacta (la única alta nueva fue "laura", cliente real de Caja en vivo) · 0 print_jobs ·
  limpieza total. Captura: `screenshots/intake-form-v4-rediseno-390x844.png`.
- Spec: regla "no preguntar lo que el canal ya sabe" + separación identidad/libreta registradas.
  Deuda nombrada en plan: customers → RLS enforcing (red doble del lookup).

### Jornada 22 jul 2026 (tarde 4) — 🍽️ DOGFOODING: 7Tres7 adopta tabs por persona + QR fail-loudly (v138, onboard-v7)

- **Decisión de Nico:** se levanta "no tocar 7Tres7" para los tabs — adopción ESCALONADA
  POR PERSONA y reversible (ver regla §1 evolucionada). **Mig `staff_ui_tabs_flag_dogfooding`
  aplicada** (`staff.ui_tabs` boolean default false = HOY nadie cambia; esta noche = estreno
  flip RLS, una variable a la vez). Activar: `UPDATE staff SET ui_tabs=true WHERE phone='<tel>'`
  → el cadete reabre la app y ve tabs. Revertir: `=false`. SaaS ignora el flag (tabs siempre).
  La adopción arranca MAÑANA con el dale de Nico (secuencia Nico → Manuel → flota).
- **🐛 QR de cobro #4395 (foto de Nico, J7 de Manuel) — diagnóstico + fix:** edge
  `create-mp-preference` + credenciales MP **SANOS** (probado directo: success + initPoint
  de PRODUCCIÓN). La falla era cliente y MUDA: `functions.invoke` sin timeout (cuelgue con
  señal mala) y/o lib QR sin cargar. **Fix fail-loudly (v138): timeout 15s + cartel fuerte
  "No pudimos generar el QR — cobrale por transferencia o efectivo" + 🔄 Reintentar.**
  Chip "QR en el momento" del alta SINCERADO a "pronto" (onboard-v7) hasta UN pago real
  E2E. Regla UX anotada en spec (toasts se encolan con modal de cobro abierto — no construida).

### Jornada 22 jul 2026 (tarde 3) — Rendición POR CONTRAPARTE + login del despacho con identidad (onboard-v6, despacho-v4)

- **🔴 Corrección de Nico al formato estándar (spec §6-ter):** la rendición SIEMPRE se
  desglosa POR CONTRAPARTE — cada negocio/cadete es una cuenta individual ("cobré $X ·
  lo mío $Y → le rindo $Z"); los totales del final son SUMAS de cuentas, jamás una bolsa.
  Demo del cadete corregido (verificado E2E: auto-consistente y recalcula); el del negocio
  ya cumplía. **Los cierres reales heredan la regla.**
- **👁️ Observación ABIERTA en spec:** pantalla 1 del alta cadete "no convence" — hipótesis:
  única pantalla abstracta entre pantallas concretas. NO tocar; se resuelve con los
  primeros registros reales.
- **🎨 Login del despacho con identidad (dale de Nico sobre captura real, solo piel):**
  casco en círculo blanco + glow rojo, `wordmark-v2-trans` (letras) centrado sobre el
  dark sin pill, chip "Despacho" eliminado (no cumplía función), "Entrá a tu despacho".
  Flujo teléfono→PIN intacto. Captura previa servida por artifact; verificado curl externo.
- **⏳ Consistencia visual SaaS pendiente (listado, sin dale):** header interno del
  despacho usa el cuadrado "C" genérico · página de intake/alias también · flujo alta
  negocio sin mascota y éxito sobrio vs 🎉 del cadete. Referencia de identidad = login
  app + alta cadete.

### Jornada 22 jul 2026 (tarde 2) — Recorrido de CADETE de Nico: reorden del alta + teléfono sin 0/15 + formato estándar de rendición (onboard-v5, despacho-v3)

**Todos los ajustes del recorrido real ejecutados, E2E móvil 360×640 en prod + residuo cero
(se limpió también el alta de prueba de Nico, tenant "Nicolas"/cadete-nicolas-62c81b).**

- **REORDEN del alta cadete — espeja el orden del laburo:** Existir → **"Así te llegan los
  pedidos"** (nueva pantalla csA: enlace protagonista con preview EN VIVO del nombre tipeado,
  bocas pegar-texto/foto anunciadas como "Pronto") → "Así cobrás" → "Así cerrás el día" →
  crear → **éxito corto de pura acción** (link real + Copiar + WhatsApp + Entrar a mi app).
- **Teléfono SIN 0 y SIN 15 en los 3 lugares** (alta cadete, alta negocio, sumar-cadete del
  despacho): normaliza +54/549, 0 inicial y 15 tras el área; si no queda válido rechaza con
  "Sin 0 y sin 15. Ej: 2302515656". Verificado E2E: input `0299915000333` → DB `2999000333`.
- **"Así cobrás" SIN SCROLL en 360×640 (640/640 exacto, medido en prod):** sin Zona 0 (los
  defaults compartidos ya quedaron en 4 anillos positivos), mapa 96px (ilustrativo), reset
  como link, filas compactas.
- **📐 FORMATO ESTÁNDAR DE RENDICIÓN (spec §6-ter) aplicado a AMBOS demos:** cantidad entre
  paréntesis por medio (SUMAN las entregas — auto-consistencia a ojo), viajes y extras en
  líneas separadas, subtotal por bloque, **Total ganado vs Total cobrado → Balance**. Demo
  cadete = DOS NEGOCIOS con SU base/extras ("A rendir a los negocios" + "Lo tuyo ✓"); demo
  negocio = por cadete ("Te debe $X" / "Cuadrado ✓"). Ambos recalculan al volver Atrás
  (verificado E2E). ⏳ Los cierres REALES adoptan el formato en obra futura (Mi Turno/Pozo).
- Capturas del flujo nuevo en `screenshots/alta-cadete-*-360x640-v5.png`.

### Jornada 22 jul 2026 (tarde) — 🧭 NAVEGACIÓN POR TABS (obra cajón A + spec §5) + ajustes onboarding del recorrido de Nico (v137, despacho-v2, onboard-v4)

**La obra que venía pedida hace una semana, CONSTRUIDA con dale sobre mockup. Solo
reorganización de lo que existe; gating POR TENANT (7Tres7 = Manuel/Fernando/Nico intactos).
E2E prod completo con ZZTEST (2 tenants de prueba + pedidos por alias, 0 print_jobs) + residuo cero.**

- **App del cadete (SaaS): 3 tabs** — 🛵 Envíos (cards colapsadas dirección+timer, UNA
  expandida a la vez con todos los botones incl. ✏️ Editar y 💬 WhatsApp) · 💰 Mi Turno
  (cierre + Extra + Mi historial) · 👤 Perfil (link corto de intake vía localStorage —
  patrón intake_key, lo persiste el alta — + Crear grupo mudado del footer + **Mi PIN**
  + **💲 Precios y zonas SOLO dueño** con base+recargos editables [radio read-only v1] +
  mapa offline + feedback). Online/Offline sigue en el header. Screenshots en `screenshots/`.
- **Despacho: 4 tabs** — 📦 Pedidos (intake arriba + lista colapsada con Asignar SIEMPRE
  visible) · 👥 Equipo (con fila fantasma del roster bloqueado) · 🗺️ Flota · 💰 Pozo.
- **🐛 Bug de navegación cazado en la obra:** en app.cadeteok.com la raíz redirige al
  despacho → "Entrar a mi app" y "← Volver al login" del onboarding caían en el login del
  despacho (que rechaza rol cadete). **Fix: `/app` = la app del cadete en el host SaaS**
  (rewrite antes del alias) + links `class="applink"` por host + **MAPA DE SUPERFICIES en
  la spec §8** (regla: al despacho solo DESPUÉS de loguearse como organizador).
- **Ajustes del recorrido real de Nico sobre el onboarding negocio (onboard-v4):**
  Zona 0 FUERA del alta (4 anillos positivos; la promo "premiar cercanos" va al Perfil
  del negocio — spec §6-bis) · medios de pago sin Débito y con **"QR en el momento"**
  (key `qr`) · pin del mapa ARRASTRABLE siempre (red de corrección) + geocode al salir
  del input + texto nuevo re-geocodifica (antes coords viejas pisaban la dirección nueva)
  · **preview del cierre = DOS rendiciones calculadas con la config del dueño** (te debe /
  Cuadrado ✓, extras por distancia en línea separada, 2ª colapsada, recalcula al volver
  Atrás — verificado E2E). Nota: camino texto→geocode verificado en browser (es
  device-independent, edge por texto); el pass en celu físico queda para el próximo
  recorrido de Nico.
- **Deudas/spec nuevas registradas (§7-bis, NO construir sin dale):** variante negocio
  del despacho · pase con aceptación del receptor · co-admins · ventanas de turno ·
  Zona 0 como promo en Perfil del negocio · radio de anillos editable en Precios/zonas.
- **Protocolo nuevo (permanente):** todo "deployado" se prueba con **curl EXTERNO a prod
  + string único del build** — y el build-id de TODO archivo tocado se bumpea (la causa
  del "no veo cambios" de la mañana fue el build-id de onboard congelado desde el 4-jul).

### Jornada 22 jul 2026 — 🔒 FLIP: `orders` y `staff` con RLS ENFORCING (v136)

**La ventana que venía preparándose desde el 16-jul, ejecutada completa con dale de Nico (PCs de
Caja apagadas). El aislamiento multi-tenant a nivel DB quedó VIVO en las 6 tablas de Cadete OK.**
Detalle fino y deudas: `docs/PLAN-REGISTRO-ABIERTO.md` §VENTANA EJECUTADA 22-jul.

- **Lectura 111 VERDE** (servicio real de 25 pedidos el 21-jul): todo `sin_claim` de `orders` era
  `service_role`/(interno), cero `anon` → el fix de Online (`ff2815a`) confirmado con datos.
- **Flips aplicados** (`c3_flip_orders_enforcing` + `c3_flip_staff_enforcing`): DROP de las policies
  abiertas; rigen las scopeadas `*_tenant_*` de la 107. **NOT NULL en `orders.business_id`**
  (FRENO 2 cerrado). Rollback por tabla en 107 PARTE 3 sigue disponible.
- **Smokes todos verdes** (anon simulado + rollback): claim propio ve lo suyo, sin claim ve 0,
  cross-tenant ve 0, UPDATEs de entrega/GPS pasan con claim y rebotan sin claim, login RPC anda
  como anon. **E2E prod browser: login v136 → "Hola Nico, ingresá tu PIN".**
- **v136:** fallback legacy del login RETIRADO (RPC-only) + `initFromSession` siembra el claim de
  la sesión guardada ANTES del SELECT de restore (sin eso, post-flip todos los cadetes re-logueaban
  en cada apertura).
- **El flip destapó 3 lectores/escritores sin claim en OTROS repos (fixeados y deployados):**
  Mozo v2.0.7 (`loadAll` leía `orders`/`staff` antes de resolver `businessId` → salón vacío en la
  primera carga) · Admin (alta de mozo sin `business_id` → rebotaría el INSERT) · Brigada AI
  (`getBusinessId` sin scope de slug = REGLA 7). Brigada lee `orders` con service_role → inmune.
- **Decisión Realtime:** polling puente CAD-01 (30s) alcanza; no se espera C1/JWT.
- **⚠️ Deuda nueva:** REVOKE de `pin_hash` (y de la columna `pin` plana) DIFERIDO — 3 apps hacen
  `select('*')` sobre staff y el REVOKE por columna les rompe la query. Pasada dedicada cross-repo.
- **Manuel 21-jul:** el 1er delivery sin auto-entrega fue porque se olvidó el teléfono (0 puntos
  GPS en el viaje) — comportamiento esperado, no bug; a la noche el GPS volvió (13-18 pts/viaje).

### Jornada 21 jul 2026 (tarde 3) — ENLACES CORTOS con nombre + página de intake que invita (v134-v135)

**Dale de Nico al diseño completo (alias = credencial de solo-carga; superior a traducir la key). E2E prod + residuo cero.**

- **Mig 116 APLICADA (3 partes):** tabla `intake_aliases` (slug PK → `integration_id`; N alias
  activos por integración = período de gracia en renombres; rotación de key inmune; nombres
  reservados + formato por CHECK; RLS cerrada) · `resolve_intake_alias` (público mínimo: SOLO
  `display_name`) · `fn_generar_intake_alias` (colisiones nunca-error: base → -1..-9 → hash) ·
  `business_config.referred_by_business_id` (atribución) · `insert_cadete_solo` v2 (genera alias,
  devuelve `intake_alias`, acepta `ref_slug`) · `insert_merchant` v5 (`ref_slug`).
- **Edge `merchant-intake` v3 DEPLOYADO:** acepta `intake_slug` como alternativa a la api_key —
  misma capacidad exacta (crear pedido / list_origins), la key hasheada nunca viaja. Repo y deploy
  verificados sincronizados antes de pisar (lección Vespa).
- **Routing (2 lecciones de Vercel cazadas con rewrites de control):** (1) el patrón `{1,58}` de
  path-to-regexp NO matchea → regex simple en el source, la validación fina vive en el CHECK de la
  DB; (2) con `cleanUrls`, el destination de un rewrite debe ir SIN `.html` (la URL interna con
  extensión no resuelve). Y el `?c=` del rewrite es SERVER-SIDE → el form deriva el slug del
  pathname (bonus: la URL visible queda solo el nombre).
- **Página del intake:** header sobrio "{Nombre} usa Cadete OK" (vía resolver) + invitación suave
  bajo el form y en el éxito → `/onboard?ref=<slug>`. Principio registrado en la spec: **"el link
  del cadete es SU herramienta primero, nuestra puerta después"**. CS4 del alta cadete muestra el
  LINK CORTO como protagonista (key larga = fallback si el alias no se generó).
- **E2E prod completo:** alta ZZTEST → alias `envio-para-zztest-manuel` → `app.cadeteok.com/<alias>`
  200 con header con nombre → pedido real enviado por el alias → cayó en el tenant correcto,
  `confirmed`, **0 print_jobs** → atribución verificada (alta con `ref_slug` → `referred_by` correcto,
  rollback) → limpieza total (2 tenants, 0 alias, 0 pedidos ZZTEST). `/despacho` y `/onboard` intactos.
- **Deuda nueva:** negocios y grupos adoptan el alias después (mismo molde, hoy solo cadete solo) ·
  email-capture sentinel sigue pendiente.

### Jornada 21 jul 2026 (tarde 2) — BLOQUE B: onboarding negocio 3 pantallas + "Crear grupo" del cadete (v132-v133)

**B1 y B2 EJECUTADOS con dale de Nico (ajustes B1-1 email opcional + B1-2 cascada). E2E browser en prod + residuo cero en ambos.**

- **B1 · Onboarding negocio dos velocidades (mig 114 APLICADA + flujo n1-n3, v132):**
  `insert_merchant` v4 con **email OPCIONAL** (teléfono = identidad, email = rescate; sin email →
  sentinel `negocio-<tel>@alta.cadeteok.com`) + columnas aditivas `payment_methods jsonb` (dale) y
  `rubro text` (⚠️ agregada sin dale explícito — necesaria para el chip aprobado de P1; avisada).
  Flujo: **"Tu negocio"** (nombre + chips rubro + tel + email opcional con línea de rescate) →
  **"Dónde estás"** con REVELACIÓN PROGRESIVA (dirección/GPS/mapa → al confirmar: anillos+base en el
  MISMO mapa → quién paga (default cliente) → medios de pago chips default todos) → **"Así te queda"**
  (mapa read-only + resumen + preview cierre demo + PIN una vez + trial 60 visible) → éxito con link
  del panel. "Primer cadete" mudado a post-alta. **E2E prod:** alta ZZTEST sin email → sentinel ✓,
  rubro comida ✓, débito destildado persistió ✓, 60 días ✓, login dueño requiere_pin→ok ✓.
- **B2 · "Crear grupo" = acción del cadete (mig 115 APLICADA + botón/modal en la app, v133):**
  onboard público quedó con **DOS puertas** (negocio/cadete; el flujo viejo p2-p4 + modal lead =
  DORMIDOS sin referencias → limpieza aparte). RPC `crear_grupo_desde_cadete`: autentica tel+PIN con
  **ESCALADA** (sin PIN → debe elegir uno = primera aplicación real del principio), reusa
  `insert_merchant` (courier_group, sentinel `grupo-<tel>@`, un grupo por creador v0), **HEREDA
  zonas + trip_fee** del tenant propio del creador. Botón "👥 Crear grupo" en el footer de la app
  (solo rol cadete; interino hasta tab Perfil), modal de 2 fases (la RPC dice qué falta).
  **E2E prod:** cadete solo sin PIN → botón → modal → pidió PIN de admin (9999) → grupo creado con
  zonas Cerca/Lejos y fee 4200 HEREDADOS · su fila cadete quedó con el MISMO pin (un solo PIN) ·
  link del despacho con intake_key mostrado una vez.
- **⚠️ CONSECUENCIA CONOCIDA (anotar en la charla del chooser):** el creador de grupo es
  **multi-fila REAL desde ya** (fila cadete + fila admin, mismo teléfono). El despacho prefiere
  `courier_group` (el parche juega a favor), pero la app cadete elige fila arbitraria fuera de
  7Tres7 → **el chooser de Etapa E subió de prioridad**.
- **Deudas nuevas registradas:** limpieza del flujo viejo p2-p4/lead modal de onboard ·
  email-capture suave que reconozca los sentinels `@alta.cadeteok.com` (hoy el capture de
  encargados no dispara si hay sentinel) · pantalla CS2 reusada como tab Precios/Zonas (spec).

### Jornada 21 jul 2026 (tarde) — BLOQUE A: trial 60 + "Soy cadete" puerta real (v127)

**Método del día: preparar en paralelo, aplicar en serie con gate. A1+A2 EJECUTADOS y verificados; B1/B2 (rediseño onboard negocio + mudanza "crear grupo") esperan dale sobre mockups.**

- **A1 · Trial 60 días (mig 112 APLICADA):** `insert_merchant` seteaba 14 días desde la mig 66;
  la promesa es 60. Verificado transaccional: alta nueva nace `dias_trial=60`, rollback, residuo cero.
- **A2 · "Soy cadete" dejó de ser dead-end (mig 113 + onboard v127):** alta REAL del cadete solo,
  4 pantallas dolores→soluciones (spec §4-bis: **el alta vende mientras configura**): existir (30s,
  PIN opcional-recomendado) → "Así cobrás" (base+anillos JUNTOS, editables ahí mismo, idioma
  "desde donde te piden"; misma pieza que será el tab Precios/Zonas) → "Así cerrás el día" (preview
  demo del cierre) → "Así te llegan los pedidos" (SU intake-link + WhatsApp + mención boca 1 futura).
  RPC `insert_cadete_solo`: tenant `independent_courier` trial 60 + staff dueño **rol cadete** (la
  política por rol de la RPC de login da el PIN opcional exacto de la spec — principio **"el PIN
  aparece cuando aparece la responsabilidad sobre otros"**, escalada al sumar gente) + zonas +
  intake-key. Email = sentinel `cadete-<tel>@alta.cadeteok.com` (columna NOT NULL, alta sin email).
  **E2E verificado en PROD (browser real):** alta ZZTEST con PIN → login teléfono+PIN → app vacía
  con **su** base $4.000 rigiendo la rendición (screenshot `screenshots/alta-cadete-solo-app-vacia.png`)
  · camino SIN PIN por RPC anon → `ok` directo · duplicado → `ya_tenes_cuenta` · **residuo cero**
  (solo quedan 7Tres7 + Grupo Pico). Nota: "entra logueado" quedó como login de 1 paso con teléfono
  (inyectar la sesión de index.html desde onboard = acople frágil entre superficies; pulido futuro).
- **C2 · Commit de Online IDENTIFICADO (ítem obligatorio pre-flip, RESUELTO):** `ff2815a` 16-jul —
  scope de `business_config` por slug; el claim caído era colateral del incidente REGLA 7 (GP rompió
  el `.single()`). Riesgo de regresión anotado en el plan: el claim DEPENDE de que config cargue.
- **C1 · Lectura 111:** hoy sin tráfico de `orders` aún (martes; el instrumento SÍ funciona — los
  writes del propio test aparecieron desglosados `anon` vs `(interno)`). **Veredicto flip: leer con
  el servicio de esta noche / mañana.**
- **UI sin scroll (pedido de Nico en vivo, v128→v131):** nueva dirección del dueño (reemplaza la del
  4-jul): **SIN SCROLL manda sobre "marca grande"**. Login: mascota 150/128/104px por altura + keypad
  40px. Inicio: mascota 96px y **oculta en ≤760px de alto** (celu común = inicio limpio sin logo),
  MI TURNO compacto. **Medido en browser real:** PIN 360×640 = 640/640 · inicio 360×640 = 640/640 ·
  360×740 = 740/740. Screenshots `login-pin-360x640-v128.png` + `inicio-cadete-360x740-v131.png`.
- **📌 PRÓXIMO PASO (cierre de jornada, actualizado tarde 2 — B1/B2 YA EJECUTADOS):**
  (1) **lectura 111 con el servicio nocturno → veredicto flip de `orders`** (query en la mig);
  (2) ventana de flip `orders`+`staff` (checklist en PLAN-REGISTRO-ABIERTO);
  (3) **alta del grupo real — ahora por el camino nuevo:** el cadete que lidera los 8 se registra
  en "Soy cadete" (o Nico le da el alta) → botón "👥 Crear grupo" en su app → suma a los demás por
  teléfono desde el despacho; (4) charla con los 8 (destraba roster/pozo/rediseño despacho);
  (5) deudas nuevas: limpieza flujo viejo onboard · email-capture sentinel · CS2 como tab Precios/Zonas · chooser Etapa E (prioridad subida).

### Sesión 21 jul 2026 — VENTANA CORTA pre-flip `orders`/`staff` (build v126, sin flip)

**Objetivo: dejar `orders` y `staff` listas para su ventana de RLS enforcing. Nada flipeado.**
Fuente de verdad del estado: `docs/PLAN-REGISTRO-ABIERTO.md` (§PRÓXIMA VENTANA CORTA, actualizado).

- **Lectura de datos vivos que ordenó la sesión:** (a) shadow 17→20-jul SIN INSERTs `online/orders/sin_claim`
  con Online vendiendo 13-25 pedidos/día → **el blocker del flip de orders (checkout Online sin claim)
  tiene evidencia de resuelto** (el 16-jul era 9/9; confirmar commit en repo Online). (b) El grupo real
  AÚN NO fue dado de alta (solo 7Tres7 + sandbox Grupo Pico con 0 staff). (c) `login_attempts` muestra
  el login RPC en uso real (19/20-jul).
- **`despacho.html` v1 (`despacho-bthin-2026-07-21-v1`):** login migrado a `login_por_telefono` (mig 108)
  en 2 pasos con **PIN obligatorio del organizador** (política Sprint 6.1: encargado/a siempre PIN; antes
  entraba cualquiera con el teléfono = agujero). Multi-tenant: si el mismo teléfono es organizador en 2
  negocios, prefiere el `courier_group`. El SELECT directo a `staff` quedó RETIRADO del login → pre-req
  del flip de staff cumplido en este archivo.
- **`onboard.html` — PIN del organizador en el alta:** campo obligatorio (4-6 dígitos) en P4 → SHA-256
  (mismo `hashPin` de index.html) → `manager.pin_hash` de `insert_merchant` (que ya lo aceptaba y nadie
  mandaba). **Cerraba un agujero vivo:** todo encargado self-service nacía sin PIN = bloqueado por la RPC
  (`pin_no_configurado`) en app y despacho. Como el grupo real todavía no existe, cero deuda de migración.
- **`onboard.html?equipo` (wizard):** la lista de cadetes va RPC-first (`wizard_equipo_staff`, mig 110)
  con fallback al SELECT directo hasta que la mig se aplique; scopeada por `?staff_id=` o `?biz=`.
  `encargado.js` suma `&biz=<_bizId>` a los QR de alta. ES5-safe (sin arrows en el bloque conservador).
- **Migs 110 + 111 APLICADAS mismo día (dale de Nico):** `wizard_equipo_staff_rpc` (smoke W1-W5 verde,
  el wizard ya la consume) y `shadow_rol_diagnostico` (`rol` del JWT en el contador shadow → distingue
  service_role benigno vs anon-que-se-rompe en los 40-70 UPDATEs/día sin claim de `orders`).
  **Lectura del veredicto flip de orders: 22-jul.**
- **⚠️ PARCHE TEMPORAL anotado (decisión Nico):** la preferencia automática de tenant en el login
  (despacho→`courier_group`, app→7Tres7) DIVERGE de la spec (manda chooser). Se resuelve con el
  chooser de Etapa E, no hoy. Detalle en `PLAN-REGISTRO-ABIERTO.md`.
- **📐 SPEC registrada: `docs/SPEC-ONBOARDING-NAVEGACION.md`** (fuente de verdad de DISEÑO de
  entrada/onboarding/navegación/grupos/intake cadete solo, cerrada Nico+Claude 21-jul) + **Apéndice A =
  auditoría de coincidencia** spec↔construido (COINCIDE / SOPORTA-FALTA-UI / PENSAMOS DISTINTO).
  Alcance: superficie SaaS (despacho/onboard); la experiencia 7Tres7 no se toca (regla §1 del pack).
- **Pendientes para el flip (ventana con Nico, local cerrado):** leer 111 (22-jul) → **identificar el
  commit de Online que cerró los INSERTs sin claim (ÍTEM OBLIGATORIO, decisión Nico)** → F5 en las
  5 PCs de Caja → decidir Realtime post-flip (polling puente CAD-01 existe) → retirar fallback legacy
  del login de index.html → FLIP 107 de `orders` y después `staff` (última), rollback por tabla.
- Verificación: 0 mojibake (REGLA 5) · node --check encargado.js/sw.js · vm compile de los inline de
  despacho (1) y onboard (3) OK · bump sw v125→**v126** + build-id (`2026-07-21-qr-biz-v126`).

### Sesión 16 jul 2026 (noche) — CAMINO DEL GRUPO pasos 1-2-3 + RLS enforcing 4/6 + login RPC v125

**🏁 PASO 4 COMPLETO — app.cadeteok.com VIVO, app del grupo operativa punta a punta (alta → key → cadetes por teléfono → pedidos → asignar), aislada de 7Tres7.** Verificado 16-jul noche: 307→/despacho, SSL válido, login organizador por dominio nuevo, dominio viejo en paralelo. **PRÓXIMO: rediseño despacho v2 (`docs/REDISENO-DESPACHO-V2.md`, CONCEPTO — cajón A UX tras aprobar diseño · cajón B bloqueado por charla con los 8 · cajón C estética al final) + próxima ventana corta orders/staff (pre-req registro público). Fuente de verdad: `docs/PLAN-REGISTRO-ABIERTO.md`.**

- **C3 parcial (ventana supervisada):** RLS **ENFORCING en 4 tablas** — `delivery_zones`, `delivery_settlements`, `delivery_events`, `business_config` (escritura; SELECT público queda). `orders` y `staff` NO (blockers documentados en el plan: Online inserta sin claim 100% + onboard-equipo/despacho leen staff sin claim → próxima ventana corta). Rollback por tabla en `database/107_...sql` PARTE 3.
- **Login por RPC (v125):** `index.html` usa `login_por_telefono` (2 pasos, hash SHA-256, nunca `pin_hash` al browser), camino viejo de fallback tras flag `USE_LOGIN_RPC`. Nico entró con su PIN real en prod. `login_attempts` = rate-limit 5/min.
- **Paso 1 grupo — `_z2Save` multi-tenant:** estampa `business_id` + centro del tenant (`_z2Center()`). Probado REST: GP guarda su zona (201), cross-tenant rechazado por RLS (42501), regresión 7Tres7 OK.
- **Paso 2 grupo — intake-key auto-provisionada (mig 109):** `provision_intake_integration()` (sin grant a clientes) + `insert_merchant` v3 devuelve `intake_key` UNA vez. `despacho.html` la persiste de `?intake_key=` en localStorage. OJO pgcrypto: en funciones con `search_path=public`, calificar `extensions.digest`/`extensions.gen_random_bytes`.
- **Paso 3 grupo — alta + organizador + equipo:** `onboard.html` con opción "Creá tu grupo / cadetería" (`operator_type=courier_group` a `insert_merchant`) + éxito muestra la key con link del despacho; `despacho.html` gatea por rol organizador (encargado/a) + sección **Equipo** (sumar cadete por teléfono, guard duplicado con `.limit`). **Flujo completo probado en el deploy real sobre Grupo Pico:** org entra / cadete rebota / 2 altas por teléfono / duplicado rechazado / pedido por intake con `origin` (→ `origin_label` + GP aprende el origen en `business_config.origins`) / asignado por UI (REGLA 1: driver_id → assigned_to derivado) / 0 print_jobs / residuo cero.
- **Vercel del proyecto ahora tiene `cleanUrls`**: `/despacho.html` → 308 → `/despacho`. Los checks por curl deben usar URLs limpias.
- Monitores cloud de la noche: pase de mano (`trig_01Bkekk...`) + verificación mig 106 (`trig_017fgW...`), logs en `docs/`.

### Sesión 14 jul 2026 — AUTO-ENTREGADO GRADUADO A REAL (gate 10-jul leído) + lever pendrive confirmado

**Solo DB (business_config.autodeliver), sin cambio de código. App v112 en prod ya trae los guardrails del cadete.**

- **Gate 10-jul leído con datos vivos (ventana de telemetría cerró en `autodeliver_telemetry_daily.dia_art=10-jul`, completa):**
  - **Auto-entregado — 0 falsos positivos.** Sobre 91 `would_deliver` en 16 días: los 91 pedidos terminaron `delivered`, 0 cancelados. **Todos llegaron a ≤50m del destino (máx 47.7m).** El "41% a >150m" que asustaba era **artefacto de medición**: descompuesto por camino → `exit` (37, guarda la distancia del punto de SALIDA del domicilio, >150m por definición, llegada real 26m avg) + `dwell_only` (54, ≤50m, 80s de permanencia). No había nada que afinar.
  - **Multi-tenant (RLS shadow) LIMPIO:** `claim_mismatch` = 9 total, todos 2–3 jul, todos `encargado→customers` (mismo tenant). **Cero cross-tenant desde el 3-jul.** Residual = `sin_claim` benigno (trigger server-side de print_jobs + Online/Mozo/Admin sin headers aún).
- **ACCIÓN: flip `business_config.autodeliver.notify_only` true→false** (`UPDATE ... SET autodeliver = autodeliver || '{"notify_only":false}'`). Verificado en vivo: `enabled=true`, `notify_only=false`, `dwell_s=45`, trigger `trg_autodeliver_on_location` vivo, cron `autodeliver-sweep` activo `*/2`. **Auto-marca real VIVO.** Pausa instantánea: `... || '{"enabled":false}'`.
- **Pendrive print-server actualizado (Nico, 14-jul):** el residual `print_jobs` era 100% `op=UPDATE` sin header (print-server marcando impreso) → el pendrive era el lever correcto; los UPDATEs ahora llevan `x-app='print-server'`. Efecto medible en el shadow del 15-jul.
- **Flota (corrige memoria 8-jul):** Fernando (Samsung Galaxy A03 / SM-A035M) **GPS vivo de nuevo** tras reinstalación 4-jul; blindaje pendiente = pasarlo por el wizard (`onboard?equipo=1&staff_id=eaed1385-...`) para matar suspensión profunda + llenar `device_checks` (aún vacía). Manuel frío 32h = ritmo diario, no incidente.

### Sesión 4 jul 2026 (mañana, pieza 3) — DETECTOR DE PIN SOSPECHOSO + NAVEGAR AL PIN CORREGIDO (build/sw v109, SIN push — revisa el orquestador)

**Los dos "dale" de Nico de la mañana del 4-jul, implementados juntos. Zonas prohibidas intactas:**
cero cambios en auto-entregado/notify_only, cron mediodía (debut hoy 15:30 — ni se miró), zonas
V2/editor, GPS/APK, fechas/cierres.

**1) Detector de pin sospechoso (mig 91 aplicada + panel; spec `docs/DETECTOR-PIN-SOSPECHOSO.md` con gate cumplido):**
- **Migración 91** (`database/91_pin_detector_sospechoso.sql`): columna `business_config.pin_detector`
  (jsonb calibrable SIN migración, patrón autodeliver) + vista read-only **`v_pines_sospechosos`**
  (security_invoker). Señal: cluster de detención real del cadete (islas en `delivery_locations`:
  ≥3 fixes, ≥60s, acc ≤50m, corte >40m/gap >120s; el más cercano a `delivered_at` ±10min) a más de
  `umbral_m` (300) del pin del pedido. **6 filtros anti-falso:** cluster requerido · would_deliver/
  auto_delivered excluido · GPS mudo excluido · tandas (cluster = pin de otro pedido ±3min <100m) ·
  dedup por dirección + `ya_corregida` (reincidencia post-manual_pin, badge "no re-corregir a ciegas") ·
  **F6 NUEVO con datos: `local_excl_m` 150m — el dry-run real mostró 31/43 candidatos con "parada" en
  el LOCAL = marca tardía del cadete, no pin corrido**. Resultado: 10 direcciones en 14 días (lista
  accionable, no muro de ruido). Local del negocio = centro del círculo de menor radio en
  `delivery_zones` (business_config.location está NULL). Perf: ~370ms, fire-and-forget.
- **Panel (encargado.js + sidebar Intel en index.html):** sección "📍 Pines sospechosos" en el tab
  Inteligencia (oculta si 0 filas): `dirección · N× · peor distancia · último pedido` + badge morado
  "ya corregida antes" + botón **"🗺️ Corregir"** → salta a Fleet con DOS marcadores: **pin actual
  (ROJO, draggable = flujo v99 con confirm + RPC `correct_delivery_pin` + edge `geocode set_manual`,
  vía `_savePinCorrection` de siempre)** y **parada real (VERDE 🛵) con popup "✅ Usar esta posición"**
  (un click = corrige a la sugerencia) + línea punteada entre ambos. `_attachPinDrag` ganó un callback
  opcional `onSaved` (retrocompatible). Audit trail: `_db` del panel ES `dbEncargado` con
  `x-encargado-id` (REGLA 2) → `vespa_corrections.corrected_by` real.
- **Auto-limpieza verificada con smoke transaccional (BEGIN→corregir→ver vista→ROLLBACK):** al corregir,
  el pedido queda `manual_pin` → la fila desaparece de la vista (0 filas post-corrección) → rollback,
  producción intacta. Un pedido corregido a mano nunca se re-acusa.
- **Dónde corre:** SOLO al abrir el tab Inteligencia del panel. Nada en el flujo del cadete, nada
  bloquea entregas, ningún cron nuevo.
- **Limitación conocida (documentada, la spec la acepta):** marcas en tanda lejos de ambos destinos
  (cadete marca 2 pedidos juntos desde un tercer punto) pueden listar las 2 direcciones — el criterio
  de reincidencia (`veces`) es el juez; primera semana Nico observa y calibra
  (`UPDATE business_config SET pin_detector = pin_detector || '{"umbral_m":400}'::jsonb;`).

**2) "Navegar" del cadete usa el pin corregido (cierra el loop del pin):**
- Hoy el botón navegaba SIEMPRE por texto → una corrección manual jamás llegaba al cadete. Ahora:
  si el pedido tiene `delivery_geocode_source='manual_pin'` (+ coords), el link de navegación va a
  **lat,lng exactos** (`geo:lat,lng?q=lat,lng(Pedido #N)` + fallback maps `query=lat,lng`); si no,
  sigue por TEXTO como siempre (los coords de google/nominatim son justamente los que a veces están
  corridos — no se navega a ellos a ciegas). Señal mínima al cadete: el botón dice **"🗺️ Navegar 📍"**
  (+ title) solo cuando va al pin exacto. `loadOrders` ahora trae `delivery_geocode_source`. El resto
  del flujo de entrega intacto (minimapa/entregado/geofence sin cambios).

**Verificación:** node --check encargado.js/sw.js + compile vm de los 2 inline de index.html OK ·
0 mojibake (REGLA 5) · vista probada con rol anon (10 filas reales) · smoke rollback del ciclo
corregir→desaparecer · EXPLAIN ANALYZE 370ms. Bump sw v108→**v109** + build-id.

### Sesión 4 jul 2026 — Evaluación 10x + quick wins visuales/UX (build/sw v107, SIN push — revisa el orquestador)

**Contexto:** evaluación de producto estilo auditoría Brigada (repo + datos vivos) + implementación de
SOLO quick wins de riesgo bajo. **Zonas prohibidas respetadas:** cero cambios en auto-entregado
(telemetría notify_only corriendo), cron mediodía (debut hoy 15:30), zonas V2/editor/detector pin,
GPS/APK, fechas/día-operativo.

**Datos leídos (estado real):** 984 delivery entregados histórico, 384 en junio · flota REAL = Manuel
74% de las entregas de junio (264) + Fernando (90); ale/Cami/Bauti inactivos de facto (≤2) · Cami
`driver_status=online` FANTASMA desde el 11-may (flag localStorage) · 102 settlements · GPS vivo:
16.583 pts en 7d · `geocode_queue`: 4 abiertos + 4 needs_review · Vespa: 42 lecciones activas, 0
pendientes · `feedback`: **0 filas desde que existe el botón (v94)** · telemetría notify_only 27-jun→hoy:
48 would_deliver / 23 aviso_sin_confirmar / 6 dudoso.
**Contadores shadow noche 3-jul (pendiente de §3 del cierre anterior, LEÍDOS):** `delivery_locations`
sin_claim PLANCHADO (1886 fijo el 3-jul, **0 hits el 4-jul** = ingest v3 con claim funcionando 🟢).
`orders`/`customers`/`print_jobs` siguen sumando sin_claim (dia 4-jul UTC = noche 3-jul ART: orders 52,
customers 32, print_jobs 77) — **no hay ninguna fila CON claim en los contadores** (el contador solo
registra sin_claim), así que el veredicto Caja+claim necesita la lectura fina por hora/op que planeó el
orquestador; lo esperable es que lo restante venga de Online/Mozo/print-server (sin headers aún) + F5
pendiente de alguna pestaña Caja vieja.

**Quick wins implementados (v107):**
1. **Marca v2** — Nico dropeó 4 assets el 3-jul en la raíz (+ referencia `ej-potenciadorde APP.jpg`).
   Movidos a `assets/brand/` (`mascot-moto-v2.webp` 896×1344, `mascot-casco-v2.webp`, `wordmark-v2.webp`,
   `logo-pin-v2.webp` — VP8 opacos, sin alpha). Integrados: login + empty state (moto v2, fondo negro se
   funde con #0a0a0f, border-radius) + modal "¡Turno cerrado!" (casco v2 en el círculo blanco,
   object-fit:cover). Wordmark/pin v2 quedan versionados SIN cablear (el wordmark trae mucho padding
   blanco → cablearlo pide crop CSS; decisión estética para Nico). Precache sw actualizado.
2. **WhatsApp prellenado al cliente** (card del cadete): `wa.me?text=` "¡Hola! Soy el cadete de 7Tres7 🛵
   Te llevo tu pedido #N." — el cadete no tipea nada. 1 línea, cero lógica.
3. **Timer con urgencia visual** (card): ≥20 min naranja, ≥30 min rojo. Solo color.
4. **Empty state dinámico**: si ya entregó hoy → "¡Todo entregado! 💪 Hoy hiciste N entregas." en vez
   de "Sin pedidos asignados" (id nuevo `empty-state-title`).
5. **"Online fantasma" honesto** (panel encargado, sidebar): el banner ámbar "GPS frío" solo muestra
   staleness ≤24h (incidente real de hoy); >24h va a bloque gris informativo "online fantasma (estado
   viejo) — sin señal hace Nd" sin CTA. Mata el banner-blindness de 2 meses del caso Cami. Display-only.
6. **`_gpsDebug.build` deriva del meta build-id** (estaba hardcodeado 'v95' con la app en v106 — misma
   clase de drift que causó el falso "v81 trabado" del GATE 1). Fix de raíz, no otro bump a mano.

**Verificación:** node --check en encargado.js/sw.js + compile vm de los 2 bloques inline de index.html
OK · 0 mojibake (`Ã`) en los 3 archivos (REGLA 5) · diff quirúrgico (80 líneas) · flujo del cadete sin
cambios de lógica (login/loadOrders/settlement/geofence intactos).

**➕ Misma sesión (pieza 2, build/sw v108): "ALTA DE TELÉFONO EN 3 MINUTOS" — onboarding self-service de dispositivos.**
Mata el "encargado configura cada teléfono a mano" (caso J7 = días de diagnóstico) con un wizard que el
cadete corre solo desde un QR. Todo display-only sobre lo operativo; cero cambios en GPS/auto-entregado/cierres.

1. **Wizard `onboard.html?equipo=1[&staff_id=X]` (5 pasos, marca v2, mobile-first):** el archivo quedó
   **DUAL-MODO** — sin query sigue siendo el registro de comercios SB2 INTACTO (el link del login no cambia);
   con `equipo=1`/`staff_id` muestra el wizard de dispositivos. Pasos: **0** detección del equipo por
   userAgent (modelo/Android/WebView/iOS/dentro-del-APK; WebView <90 = clase J7 → aviso + botón
   `market://details?id=com.google.android.webview`) · **1** app (APK detecta si ya está adentro; link
   `APK_URL` configurable, hoy vacío = "lo pasa el encargado"; iOS = guía "Agregar a inicio") · **2**
   permisos por MARCA detectada (MIUI sin-restricciones+autostart / Samsung suspensión profunda / Motorola /
   TCL-clase con warning honesto "config manual, la app no puede abrir esta pantalla" — lección del T506A /
   genérico), con mini-diagramas CSS (toggles) · **3** "Probar mi GPS": elige su nombre de `staff` (o llega
   pre-resuelto por `?staff_id=`), `watchPosition` ~20s, clasifica ✅≤60m / ⚠️ aprox ≤150m / ❌ (denied/
   timeout/WiFi-triangulación con el porqué) y **POSTea el chequeo a la tabla NUEVA `device_checks`**
   (migración 89; NO se reusa `delivery_locations` a propósito: tiene triggers de auto-entregado +
   last_location → un ping de prueba movería el marker vivo) · **4** resumen + aviso por WhatsApp.
   **Blindaje WebView viejo (la razón de ser):** el JS del wizard es deliberadamente conservador (sin `?.`/
   `??`, sin Tailwind/Leaflet/supabase-js — fetch REST directo) + un bloque ES5 puro decide el modo antes de
   pintar + fallback estático "actualizá WebView desde Play Store" visible si el JS ni parsea. Los CDN del
   modo local pueden tirar SyntaxError en un WebView viejo sin afectar al wizard (scripts separados).
2. **🆘 WhatsApp de soporte por negocio (migración 90):** `business_config.cadete_support_whatsapp`
   (seed 7Tres7 `+5492302515656`) + RPC `set_cadete_support_whatsapp` (security definer, valida 10-15 díg;
   el panel usa anon y RLS solo deja UPDATE a authenticated). En el wizard: todo paso que falla (WebView
   viejo, permisos TCL, GPS ❌/⚠️) muestra "🆘 Escribir a soporte" → wa.me PRELLENADO con auto-diagnóstico
   (cadete, modelo, SO, WebView, resultado GPS, build) — el que recibe ya sabe qué pasa. Paso final: con
   soporte configurado dice "¿Listo? Avisá por WhatsApp" (cadete independiente, sin encargado); sin número,
   el texto clásico "avisale al encargado". En el LOGIN de la app: link discreto "¿Problemas para entrar?
   Soporte" (fail-soft, oculto sin número) con build+userAgent prellenados.
3. **Panel → tab Cadetes → card "📱 Dispositivos" (display-only):** por cadete, último chequeo del wizard
   (modelo, Android/WebView con flag ámbar si <90, resultado GPS + precisión, fecha, badge APK) + "versión
   de app viva" (último `info.build` de `gps_debug`) + botón **QR** por cadete y "QR de alta" general →
   modal con QR generado client-side (lib `qrcode-generator` MIT **vendoreada en `lib/qrcode.js`**, sin CDN,
   verificada round-trip con jsQR) apuntando a `/onboard?equipo=1&staff_id=X` (sin `.html`: cleanUrls,
   cero hops) + copiar link + mandar por WhatsApp al cadete. Abajo, input "WhatsApp de soporte" (único
   control editable de la card, vía el RPC).
4. **📱 Rama iPhone honesta:** el wizard explica que en iOS la app corre como web con GPS SOLO con la app
   activa/pantalla prendida (limitación de Apple para webs) + guía "Agregar a inicio" + misma prueba de GPS
   foreground. **Nota para Nico:** la build iOS NATIVA = Capacitor+Transistorsoft (soporta iOS) queda
   GATEADA en la licencia Transistorsoft + cuenta Apple Developer (mismo gate del applicationId — decisión
   de Nico, no comprar antes de renombrar).
5. **Verificado en vivo (Chrome emulando Samsung A03/J7/desktop, server local):** detección por marca OK ·
   staff list real (5 cadetes) · POST real a `device_checks` asociado a Manuel (borrado post-test, tabla
   queda en 0) · rama fail del GPS honesta · card Dispositivos renderizando data viva (Manuel: modelo +
   "app v95" real de gps_debug) · QR modal dibujado y decodificable · RPC soporte normaliza "+549 2302
   51-5656" → "+5492302515656" · link soporte del login con build v108. Screenshots:
   `screenshots/wizard-alta-webview-viejo.png` + `screenshots/panel-dispositivos-qr.png`.
   **Pendiente config:** `APK_URL` en onboard.html cuando haya link estable del APK (hoy WhatsApp).
6. **Login sin scroll + wordmark fundido (misma sesión, iteración con dirección del dueño):** el scroll
   para llegar al PIN era PREEXISTENTE a v107 (header ~390px + teclas cuadradas `aspect-ratio:1` de
   82-106px = card PIN ~500px → ~900px totales; con `justify-center` el excedente se cortaba por ARRIBA).
   **Dirección del dueño aplicada: la MARCA queda GRANDE (mascota 270px intacta) y el presupuesto se gana
   del NUMPAD y los espacios utilitarios** (teclas 44/42px alto + grid denso max-width 264, paddings/
   márgenes/textos secundarios compactos vía `@media (max-height: 820px/660px)`; mascota solo se achica
   <560px = teclado abierto). Y el wordmark: **NADA de pill/zócalo blanco** (un zócalo intermedio fue
   rechazado explícitamente) → se generó **`assets/brand/wordmark-v2-trans.png`** (wordmark-v2.webp
   procesado con sharp: flood-fill de blancos desde bordes —los counters de letras y el check del pin se
   distinguen por frontera roja vs oscura—, texto recolor a BLANCO, pin rojo intacto, fondo transparente)
   y vive FUNDIDO dentro del hero negro de la mascota, un solo bloque de marca. Resuelve de paso el
   pendiente estético "wordmark v2 con crop". Verificado con mediciones reales en 360×640 y 1366×768
   (paso teléfono y paso PIN completos sin scroll, "¿Olvidaste tu PIN?" incluido). Screenshots:
   `screenshots/login-pin-360x640-sin-scroll.png` + `login-pin-1366x768-sin-scroll.png`.

**Backlog 10x — actualización:** "wordmark v2 con crop (decisión estética Nico)" quedó RESUELTO por el
punto 6 (wordmark-v2-trans.png fundido en el hero del login).

**Backlog 10x propuesto (prioridad, NO ejecutado — detalle en el reporte de la sesión):**
- *Seguro ya:* wordmark v2 con crop (decisión estética Nico) · ~~"Navegar" priorizando coords del pin
  manual sobre texto~~ **RESUELTO 4-jul v109 (pieza 3)** ·
  aviso/nudge del feedback (0 usos en 10 días = botón invisible) · onboard.html con marca v2.
- *Gateado (post 10-jul / graduación):* graduación notify_only + recalibrar `max_gap_s`/`no_arrival` ·
  ~~detector pin (gate YA cumplido, falta dale)~~ **RESUELTO 4-jul mig 91 + v109 (pieza 3)** ·
  segment-eval shadow · headers Mozo/Admin/Online +
  print-server (etapa 1) · limpieza `gps_debug` cuando Transistorsoft quede confirmado.
- *Apuesta grande (multi-tenant/SaaS):* rename `com.cadeteok.app` + licencia Transistorsoft · Fase 0
  etapa 2 (doble-login) · onboarding operativo end-to-end de un merchant real · Plus fases 2-3 ·
  cadete independiente como cliente primario (Fase 2 asociación) · landing cadeteok.com.



El panel del encargado **subcontaba en silencio**: PostgREST topa cada request en **1000 filas** y varias
lecturas traían filas para agregarlas en el front sin paginar. Afectados (todos arreglados con helper
**`_fetchAllPaged`** en `encargado.js` y `heatmap.js` — hojas de 1000 con `.range()` + `.order('id')`):
- **tab Inteligencia** (el peor): KPIs + 7 rankings con período *todo/año/6 meses* → **3.351 entregados, veía 1.000**.
  El `.limit(5000)` era **falsa protección** (no sube el cap).
- **Histórico** (por pedido + cierres), **heatmap** ('all'), **mapa clientes Lucy** (`.limit(2000)`),
  **`geocode_cache`** (2.036) en Fleet/heatmap/intel, y **background geocoding** de `customers`.
- Fleet (pedidos de hoy) y breadcrumb GPS (`.limit(30/120`) ya estaban bien (acotados). El badge Vespa usa
  `count:'exact',head:true` — es el patrón modelo a replicar.

Bump **SW v97→v98** + build-id `2026-07-01-v98` (PWA → cadetes/encargado necesitan recargar; `/reset.html`
si hace falta). Commit `c09b708`. Parte de la auditoría cap-1000 (Brigada/Caja también arreglados;
Admin/Online/Mozo ok). Regla: toda lectura que sume/cuente/rankee en el front sobre tablas >1000 debe
paginar con `.range()` o agregar server-side. Ver memoria `feedback_supabase_1000_row_cap`.

> Nota: la cabecera "última actualización" venía en v91; el código real ya iba por v97 → ahora **v98**.

### Sesión 23 jun 2026 (cont.) — Cuenta del cadete "Plus" del mandado · FASE 0 (spec) + FASE 1 (backend DORMIDO)

**Plus** = monto extra que el cadete suma a un mandado (manejo de dinero / tiempo / otro), MONTO A MANO
(no se calcula en v1). Producto para el cadete independiente. Modelo **declara/aprueba**. Spec completa en
`docs/CADETE-PLUS-SPEC.md`.

- **FASE 1 — backend DORMIDO (migración 69 aplicada).** Tabla `cadete_plus` (cadete_id, order_id nullable,
  business_id, tipo, monto, nota, estado declarado/aprobado/rechazado, approved_via manual/auto, approved_by,
  approved_at, settlement_id). RPCs: `declarar_plus` (respeta el flag del negocio), `aprobar_plus`/
  `rechazar_plus` (solo encargado), `cadete_plus_pendientes` (aprobados sin liquidar = caso C1).
- **Aprobación CONFIGURABLE POR NEGOCIO (ajuste de Nico):** `business_config.plus_approval_mode`
  = `'manual'` (default, el encargado aprueba) | `'auto'` (declarado→aprobado directo, `approved_via='auto'`,
  sin persona, igual logueado). **7Tres7 = `auto`** (Nico dueño+cadete; no se aprueba a sí mismo) — confirmar.
- **2 columnas aditivas en `delivery_settlements` (`plus_total`, `plus_ids[]`) DORMIDAS** — NO se integran al
  cálculo del balance todavía. La integración real (`balance = cash − basePay − zoneBonuses − plusAprobado`)
  es **Fase 3**, con smoke aparte porque toca plata.
- **Smoke Fase 1 (real, con limpieza):** AUTO → aprobado directo ✅ · MANUAL → declarado → Nico aprueba/
  rechaza ✅ · guard no-encargado ✅ · pendientes Manuel $2.300 (auto+aprobado, rechazado excluido) ✅ ·
  **85 settlements intactos, plus_total=0, 7Tres7 sin tocar** ✅. Datos de prueba borrados, flag revertido.
- **v2 anotado (no construido):** cálculo automático por tiempo (taxímetro) usando `orders.arrived_at`
  (ya existe) cuando el GPS sea confiable.
- **FASE 1b — modelo CADETE-CÉNTRICO (`cobro_directo`), migración 70 aplicada, DORMIDO.** Spec corregida a
  DOS MODELOS (negocio-céntrico A / cadete-céntrico B). El modo vive en la **RELACIÓN** (tabla nueva
  `cadete_business_terms`: cadete_id, business_id, plus_mode manual/auto/cobro_directo, `base_trip_fee`
  dormido = precio por negocio). **Cascada de resolución:** término de la relación → default del negocio
  (`business_config.plus_approval_mode`) → manual. `cobro_directo` = el cadete cobra directo (aprobado sin
  intervención, `approved_via='cobro_directo'`); el negocio **VE con transparencia** (`negocio_plus_view`,
  read-only, sin aprobar). RPCs: `declarar_plus` (ahora con `p_business_id` + cascada), `set_cadete_business_terms`,
  `negocio_plus_view`. **Smoke OK:** cascada Manuel sin término→auto (= hoy) / con término→gana / al quitarlo→auto ·
  Modelo B aislado (cliente ve $3000 read-only, 7Tres7 NO lo ve, negocio no puede aprobar) · 85 settlements
  intactos, plus_total=0, base_trip_fee dormido · todo limpiado. Commits `6bde5a1`/`dc41b3c`.
- **PROPINA (anotada, construir DESPUÉS del plus):** `docs/PROPINA-SPEC.md` — categoría APARTE del plus
  (tabla propia, NO `cadete_plus`). La decide el cliente, **NO suma al balance** (el cadete ya la tiene en
  efectivo en la puerta; sumarla = pagar 2 veces). Registro informativo en el cierre, separado del balance.
- **🧭 VISIÓN MARKETPLACE DE CADETES (no construir):** `docs/MARKETPLACE-CADETES-VISION.md` — directorio
  público (precios + semáforo `driver_status` + proximidad opt-in). Cimientos ya existen (GPS, driver_status,
  motor de tarifas, `cadete_business_terms`). Es la culminación del modelo cadete-céntrico. Dependencias:
  multi-tenant operativo (Sprint 6 fase 2), privacidad configurable, búsqueda, reputación. Visión norte, no corto plazo.
- **Próximo:** Fase 2 (app cadete: declarar, los 3 modos) → Fase 3 (encargado aprobar + transparencia B + integrar al balance + base_trip_fee).

### Sesión 23 jun 2026 (cont.) — Onboarding self-service (SB1+SB2+SB3) + caja de feedback (app v94)

**Registro self-service de comercios nuevos** (lo vendible a escala). Alcance: REGISTRO, no operación
(multi-tenant operativo = Sprint 6 fase 2). `business_config` ES la tabla de merchants (no hay tabla
`merchants`; convención `business_id`). Construido en 3 sub-bloques con smoke entre cada uno:

- **SB1 — backend (migración 66 aplicada):** RPC `insert_merchant(jsonb)` security definer crea ATÓMICO
  un merchant nuevo = fila `business_config` + encargado en `staff` (email→CHECK 58) + zonas en
  `delivery_zones` (5 defaults o las del wizard), scopeado por el `business_id` nuevo. Solo INSERT de
  filas nuevas → **no toca 7Tres7 ni otro tenant** (verificado por snapshot antes/después). Validaciones
  (nombre/email/phone/ubicación/encargado), email único, slug único. + RPC `register_interested_courier`
  (lead path cadete independiente → `interested_couriers`). + columna `business_config.cuit`. grant anon.
- **SB2 — `onboard.html` (página STANDALONE, no toca el login):** 4 pantallas mockup, identidad Cadete OK,
  mobile-first. P1 tipo operador · P2 datos + dirección híbrida (Places opcional con **fallback**:
  ubicación + reverse-geocode + mapa Leaflet con marker arrastrable + geocode de fallback) · P3 5 zonas
  concéntricas con **handles arrastrables** + surcharge + quién paga · P4 primer cadete opcional →
  `insert_merchant`. **Migración 67:** `insert_merchant` acepta `first_courier` (cadete de P4). Smoke
  end-to-end real en el navegador (crear→verificar→borrar): OK, 7Tres7 intacto.
  - **⚠️ Pendiente Nico:** browser key de Google Places (Maps JS + Places API, restringida a
    `737-cadete.vercel.app/*` + `localhost/*`) → cargar en `PLACES_KEY` de `onboard.html`. Sin ella el
    fallback funciona; con ella se activa el Autocomplete solo.
- **SB3 — enganche (único cambio a `index.html`):** link discreto "¿Tenés un local? Registralo" en el
  `step-phone` del login → `/onboard.html` (anchor puro). El CHECK 58 + email-capture v67 YA existían →
  SB3 quedó reducido a esto. **SMOKE EXHAUSTIVO del login verificado en vivo (navegador, prod):** Manuel
  (cadete s/PIN → home OK) · Fernando (cadete → home OK, status revertido a offline post-test) · Nico
  (encargado → pide PIN, motor intacto) · link abre onboard.html · **auto-entregado intacto** (trigger
  VIVO + flag + cron). El login NO se rompió.

**Caja de feedback "💬 Ayudanos a mejorar" (migración 68):** botón en vista cadete (footer) + panel
encargado (junto a Salir) → modal con textarea → RPC `submit_feedback`. El usuario solo escribe texto;
el sistema adjunta solo: `role` (resuelto de staff), `business_id` (default 7Tres7), `context` (pantalla),
`build` (build-id). Tabla `feedback` nueva (RLS, sin policies; lee Nico cuando quiera). Verificado en vivo
(role=cadete, context=app_cadete, build=v94, quien=Manuel). **Sin notificaciones** (mejora futura: avisar
por WhatsApp/email). Builds: sw v94, build-id v94. Commits hasta `c9a6f31` (+ doc).

### Sesión 23 jun 2026 (cont.) — Auto-entregado FASE 3: enchufe + activación (migración 65 + app v92)

**Nico decidió ACTIVAR el auto-marca real** (no notify_only) con la data de Fase 2 (0% falsos en 96
entregas, asociación limpia). Umbrales **D = 50/150/45**. Construido con guardrails:

- **Migración 65 (`database/65_autodeliver_fase3_activate.sql`)** — ✅ **APLICADA a Supabase el 23-jun, AUTO-MARCA VIVO.**
  Verificado post-aplicación: trigger `trg_autodeliver_on_location` enabled · cron `autodeliver-sweep` jobid=7
  `*/2` active=true · flag `enabled=true/notify_only=false/dwell=45` · RPC `autodeliver_undo` existe:
  - **Trigger** `trg_autodeliver_on_location` AFTER INSERT en `delivery_locations` (fast path) → evalúa
    los pedidos en camino del cadete con `fn_autodeliver_eval_order(p_apply=true)`. Envuelto en EXCEPTION.
  - **Sweep** `fn_autodeliver_sweep` + **pg_cron `autodeliver-sweep` cada 2 min** → red de seguridad +
    emite `aviso_sin_confirmar` (una vez) para pedidos viejos en `delivering` que caen en wait (caso Manuel/GPS-mudo).
  - **RPC `autodeliver_undo`** (security definer, grant anon) → el "Deshacer" revierte + descuenta
    `total_deliveries` + inserta evento `undone`. **Guard nuevo en el eval: NO re-marcar un pedido con
    evento `undone`** (si no, el siguiente punto GPS lo re-marcaba).
  - Eventos idempotentes (1 por orden por tipo: dudoso/would_deliver/aviso).
  - **Activa** el flag del merchant: `business_config.autodeliver` → `enabled:true, notify_only:false, dwell_s:45`.
  - Pausa instantánea: `UPDATE business_config SET autodeliver = autodeliver||'{"enabled":false}'`.
- **App v92 (`index.html`)**: (1) **neutraliza el auto-confirm del cliente** (`startGeofenceForOrder` ya no
  llama `confirmDeliveryFinal` → el server es autoritativo, evita doble marca/doble conteo); (2) detecta la
  auto-marca por **realtime** y muestra la **barra "Deshacer" (5 min)** (`_showAutoUndoBar`/`_undoAutoDeliver`
  vía RPC); (3) marca las entregas manuales (`_manualDeliveredIds`) para no confundirlas; (4) **tira
  "Auto-entregados hoy"** con Deshacer/Problema (`_renderAutoStrip`) — ventana hasta cierre de turno (guardrail 3).
- **Panel (`encargado.js`)**: (1) **banner de avisos** "No se pudo auto-confirmar (revisá/marcá a mano)" en
  el sidebar; (2) línea **"Auto-entregados (N): #X #Y"** en el detalle del cadete (visibilidad guardrail 4).
- **⛔ BOTÓN DE PAUSA (botón rojo, a mano de Nico) — surte efecto al instante (próximo punto GPS), sin deploy:**
  `UPDATE business_config SET autodeliver = autodeliver || '{"enabled":false}'::jsonb;` · reanudar con `'{"enabled":true}'`.
  Verificado: el eval lee el flag en cada llamada y solo marca si `enabled && !notify_only`; el sweep filtra `enabled=true`.
- **No hay doble marca con impacto en plata:** una orden es 1 fila (idempotente); el settlement cuenta órdenes
  (`delivered.length × trip_fee`), NO `staff.total_deliveries`. Un cliente con caché v91 vieja solo podría sumar
  al contador cosmético `total_deliveries` + pisar `delivered_at` — no afecta plata, se autocorrige al llegar v92.
- **VIGILANCIA PASIVA (acordada, sin loop):** cuando caigan las primeras 20-30 `auto_delivered` reales, cruzar
  cada una con su pedido (destino + hora vs entrega real) para validar el 0% falsos EN VIVO; reportar también los
  `aviso_sin_confirmar` del sweep (caso GPS-mudo/Manuel). Si aparece UN falso → Nico dispara la pausa. Query de
  vigilancia: `select event_type, order_id, dist_to_dest_m, accuracy, health_detail->>'max_gap_s', created_at from delivery_events order by created_at desc limit 20;`
- **Cobertura ~8% hoy** (techo por salud GPS de la flota, no por umbrales) → sube sola conforme mejore el GPS
  (wizard v91 + Manuel al J7). La lógica no se toca para que suba.

### Sesión 23 jun 2026 (cont.) — Auto-entregado por geofence: FASE 0 (spec) + FASE 1 (lógica aislada, aplicada)

**FASE 0 — spec completa** en `docs/AUTOENTREGADO-GEOFENCE-SPEC.md` (server-side autoritativo, app =
feedback, conservador + aviso, regla 50/150m + dwell 60s, criterio GPS-sano S1-S5, casos borde, shadow).
Decisiones cerradas con Nico: timestamp de entrega = momento de salida (t2).

**FASE 1 — lógica server-side AISLADA, aplicada a Supabase (migración 64, DORMIDA).** Crea:
- `delivery_events` (tabla nueva append-only, RLS select abierto) — log de toda decisión.
- `business_config.autodeliver` (jsonb, **default OFF** + `notify_only:true` + umbrales).
- `fn_autodeliver_eval_order(order_id, p_apply=false, p_shadow=false, p_cfg_override)` — núcleo de la
  regla + GPS-sano. PURA por defecto (no escribe); `p_shadow` evalúa histórico read-only; `p_apply` marca
  solo si `enabled && !notify_only`. + helpers `fn_haversine_m`, `fn_detect_zone_for_business`, `fn_autodeliver_config`.
- **NO hay trigger ni pg_cron** — nada corre solo. El enchufe es Fase 3 (gate de Nico).
- **SUPERSEDE la migración 61** (Sprint 5.9): era un archivo NUNCA aplicado, marcaba delivered sin
  criterio GPS-sano. Quedó con banner ⛔ NO APLICAR.

**Tests Fase 1 (shadow read-only sobre data real, 0 escrituras / 0 orders tocadas):** los 2 pedidos de
Manuel que murieron en ruta (#3189/#3191) → **wait/no_arrival** (el GPS mudo nunca generó punto de
llegada → IMPOSIBLE auto-marcar; el aviso de "stale delivering" lo dará el sweep de Fase 3). Entregas
limpias #3173/#3175 → **auto_delivered**. #3177 (llegó pero GPS discontinuo) → **dudoso/S5**. #3176
(sin punto de llegada) → **wait**. Comportamiento conservador confirmado: el caso peligroso jamás marca.

**FASE 2 — shadow de calibración (2026-06-23, read-only, 0 escrituras).** Harness en
`docs/AUTOENTREGADO-SHADOW-FASE2.sql`. Corrida sobre la era nativa (≥15-jun, 96 entregas reales; la era
web <15-jun se descartó: avg 1.6 pts/entrega, contamina). **Resultados:**
- **TASA DE FALSOS = 0.0% en TODAS las combinaciones** probadas (50/150/60 · 40/120/90 · 60/200/45 ·
  50/150/45 · 40/150/60). La geometría conservadora aguanta: todo lo que auto-marcó cayó cerca del
  `delivered_at` real. **El diseño es seguro.**
- **PERO cobertura bajísima: tope ~8%** (mejor set D 50/150/45 = 8 de 96 bien). **El cuello de botella es
  la cobertura GPS, NO los umbrales** (aflojar enter a 80/150 suma 2-5 pedidos, marginal). Desglose de
  los 96: **38 sin un punto GPS** (40%, GPS muerto = OEM-kill) · **33 nunca <150m del destino** (34%, min
  dist prom **550m**, GPS murió en la parada) · **20 llegaron a ≤50m** (21%, techo real de auto-marcables;
  de esos ~8 marcan limpio, el resto → dudoso por salida discontinua).
- **Asociación punto→pedido validada:** 47 rutas multi-pedido solapadas con destinos >150m aparte, **0
  cross-assignment** (geométricamente imposible: enter 50m + destinos >150m aparte ⇒ disjuntos).
- **Filtro WiFi OK:** 5.832 puntos nativos, solo 10 con acc>100 (6 a ~2000m), todos excluidos por
  `acc_max=100`. Riesgo de falso enter/exit por triangulación = despreciable en era nativa.

**LECTURA / DECISIÓN PARA NICO:** la feature es **segura (0% falsos)** pero hoy **solo cubriría ~8-21%**
de las entregas — limitada por la salud GPS de la flota (40% sin GPS, 34% sin punto cerca del destino),
que es justo lo que el wizard-honesto v91 + sacar a Manuel del TCL vienen a mejorar. **La cobertura
crecerá a medida que mejore el GPS, sin tocar la regla.** Opciones: (a) enchufar YA en `notify_only`
(nunca marca mal; empieza a loguear decisiones reales y la cobertura sube sola con el GPS), o (b) esperar
mejor cobertura. **Decisión de umbrales + cuándo enchufar = gate de Nico.** Recomendación: **D 50/150/45**
(mejor cobertura con 0% falsos) cuando se enchufe.

**Próximo:** Fase 3 = enchufe (trigger + cron) en modo `notify_only` primero + construir el **sweep**
(cron) que emite el aviso "dudoso" para pedidos que quedan en `delivering` sin confirmarse (caso
Manuel-mute, que cae en wait). **Auto-marca real: gate de Nico.**

### Sesión 23 jun 2026 — Causa del kill-en-ruta de Manuel + WIZARD HONESTO (build v91)

**Se reabrió y se refutó la conclusión del Gate 3 sobre la dormida de Manuel (21-jun, 21:35→22:11 ART,
~36 min).** El viernes se cerró como "idle inofensivo en el local" infiriendo de que las coords antes y
después del hueco eran iguales (el local). **Era falso.** Evidencia independiente del GPS: en esa franja
exacta Manuel pasó los pedidos **#3189 y #3191** a `delivering` (21:48-21:49) y los entregó (22:09) en
domicilios a **1.212 m y 932 m** del local. Las coords iguales solo probaban "arrancó en el local y
volvió", no "estuvo quieto". **El GPS murió EN RUTA, no en idle.** (Lección: "no vi movimiento" ≠ "no
hubo movimiento" — un GPS mudo solo tiene los 2 puntos de los extremos.)

**CAUSA RAÍZ (precisa, vía `gps_debug`):** el equipo de Manuel **no es un Samsung Tab A7 Lite — es un
`TCL T506A`, Android 12** (user-agent). El 21-jun el paso `pm` del wizard falló con error explícito:
`wizard_pm_intent_failed: "Failed to find POWER_MANAGER screen for device TCL T506A@12"` →
**Transistorsoft no mapea el power-manager del TCL** → el flag `pm` se marcaba verde ("seen") **sin abrir
nada = no-op silencioso**. El `bat` estaba real-verde (getter `isIgnoringBatteryOptimizations`) **desde
antes** de la muerte → la causa **NO fue batería**, fue el **deep-sleep del TCL que el wizard nunca pudo
desactivar**. Fernando (Samsung A03) nunca tuvo `intent_failed` → su wizard sí abrió → por eso anda.

> **GATE 3 — versión HONESTA (corrige la nota optimista del 21-jun):** el GPS funciona en teléfonos
> **cubiertos por el wizard** (Fernando / Samsung A03: 91 min, cero huecos moviéndose). El **kill-en-ruta
> se observó en el TCL T506A de Manuel** — CAUSA: el wizard no mapea el power-manager del TCL
> (`intent_failed`), el deep-sleep nunca se desactivó y el flag `pm` quedaba verde-mentiroso. El
> **"moving = 0 huecos" del 21-jun fue cierto para Fernando y la 1ª tanda de Manuel** (20:45→21:28
> logueó), pero **la 2ª tanda de Manuel murió en ruta** → **NO es universal, es por-teléfono.** NO es
> arquitectura rota; es un equipo barato fuera del mapeo del plugin. `preventSuspend` **NO es la causa**
> → no se implementó (gastaría batería a todos por un cacharro).

**FIX DE PRODUCTO — wizard honesto (v91, más importante que el caso Manuel: es escala).** A escala, un
comercio con cadetes en teléfonos baratos del interior (TCL/Hisense/ZTE…) tendría el mismo no-op
silencioso → semáforo verde falso. El fix:
- **El paso `pm` solo marca verde si `showSettings` ABRIÓ de verdad.** Si el intent falla
  (`wizard_pm_intent_failed`) → se guarda `cadete_gps_pm_blocked_v1`, el flag `pm` **queda en falso** y
  el semáforo en ⚠️ honesto (`index.html`: `_wizPowerManager` con `opened` + `_gpsPermState`/`_reportPerms`
  reportan `pm_blocked`+`model`).
- **Guía manual de fallback** (`fbPm`) cuando el intent falla: "Tu equipo (modelo X) no abre esta pantalla
  solo → Ajustes → Apps → Cadete OK → Batería → desactivá suspensión profunda…".
- **Panel encargado** (`encargado.js`): el tooltip del ⚠️ ahora dice *"Equipo {model}: el wizard NO pudo
  abrir el ajuste de suspensión — configurar a mano"* cuando `pm_blocked`. Verde mentiroso → ⚠️ honesto + instrucción.
- Convención de versionado: sw `v90→v91`, build-id `2026-06-23-v91`, constante de log `build:'v91'`.

**PENDIENTE (verificación de la próxima ruta de Manuel):** Nico le configuró el deep-sleep del TCL **a
mano el 23-jun** (puede o no haber alcanzado — no verificable por código). Query montada en
`docs/VERIFY-MANUEL-NEXT-ROUTE.sql`: cuando Manuel haga un reparto (delivering→delivered a destino lejos
del local), correrla. **Sin huecos** → la config manual alcanzó → Gate 3 cerrado también para Manuel.
**Murió en ruta otra vez con los 3 verdes** → el TCL no se pudo domar → decisión de Nico (cambiar el
equipo de Manuel por un Samsung, o convivir). **NO se frena el producto — Fernando prueba que anda.**
**Auto-entregado NO se arranca hasta cerrar esto** (una geocerca sobre un GPS que muere en ruta marca
entregas mal).

**Plan de fondo para Manuel (decisión de Nico, acción futura):** si el TCL sigue fallando, Manuel pasa
al teléfono **suplente J7 (Samsung, Android 8.1)** — es el MEJOR caso de la flota (8.1 no tiene el Doze
agresivo de Android 12/13, anduvo impecable sin config; era el "cadete suplente" y quedó 🛡️ verde real).
Pasa del peor equipo (TCL fuera del mapeo) al mejor. Checklist cuando suceda: (1) confirmar que el J7
sigue con los 3 permisos OK bajo el login de Manuel; (2) **clave — el motor GPS arranca por LOGIN, no por
equipo**: verificar en `gps_debug` que Manuel loguea con su `driver_id` desde el J7 y que el motor
arranca (`native_ready` + `native_http 201`) → Manuel-en-J7 hereda el buen comportamiento del J7; (3) NO
borrar los eventos del TCL en `gps_debug` — son la evidencia del caso "equipo no soportado".

**Aprendizaje de producto — el wizard NO cubre todos los OEM (anotado, no se resuelve hoy):** el caso
TCL revela que el mapeo de power-manager de Transistorsoft no incluye TCL (y probablemente Hisense/ZTE/
otras marcas baratas del interior). Para el producto vendible, dos caminos: (a) mantener una lista de
"equipos no soportados → config manual obligatoria", o (b) priorizar que el cadete use equipos
soportados. El **wizard-honesto (v91) ya mitiga** (⚠️ en vez de verde falso + guía manual + modelo en el
panel), pero a escala el mix de teléfonos del interior es una variable real de onboarding.

### Sesión 21 jun 2026 — Wizard de permisos GPS (camino A) + version-checker + semáforo (builds v89→v90, commits hasta `61a3fdb`)

**Qué es (camino A, escalable):** asistente DENTRO de la app que guía al cadete a otorgar los 3 permisos
que Android exige para que el GPS sobreviva en background — **ubicación "siempre"**, **batería sin
restricción**, **sacar de "suspensión profunda" del fabricante** (Samsung/Xiaomi). Usa la API
`DeviceSettings` de Transistorsoft (ya en el APK, sin plugins nuevos) que abre la pantalla EXACTA por
marca. Se abre solo tras el login del cadete si falta algún permiso. **Reemplaza el "tocar teléfonos a
mano" (no escala) por onboarding app-driven (escala a miles).** El encargado ve un **semáforo por
cadete** (🛡️ los 3 OK / ⚠️ falta) en el panel (`encargado.js`), leído de `gps_debug` — nunca más adivina.

**Decisiones de diseño confirmadas en campo (21-jun):**
- **GATE 1 — los deploys LLEGAN ✅:** Manuel subió **v81→v89 solo** al reabrir. El "v81 trabado" era la
  **constante de log vieja hardcodeada** (`build:'v81'`), NO un SW roto. El SW es network-first +
  skipWaiting + clients.claim + auto-reload en controllerchange = sano. **Bache #2 descartado.** Igual se
  agregó un **version-checker** (chequea sw.js no-store al volver a foreground + cada 5min → fuerza update)
  como blindaje para PWA abierta horas.
- **GATE 2 — wizard funcional ✅ (validado end-to-end en el suplente):** bug v89 corregido en **v90** — los
  botones de batería y anti-suspensión **no abrían nada** porque llamaban `requestSettings({action})` (solo
  AVERIGUA, devuelve un objeto) en vez de **`showSettings({action})`** (ABRE la pantalla). Patrón oficial
  Transistorsoft: `requestSettings` → `showSettings`. (Misma lección que el `rootProperty`: confirmar la API,
  no asumir que el nombre del método hace lo que sugiere.) Fix v90 + try/catch con rastro a `gps_debug`
  (`wizard_battery_intent_failed`) + fallback de guía manual. **NO bloqueante** (funcionar antes que insistir).
  Validado 21-jun en el suplente (J7/Android 8.1): v90 → botón abre (0 intent_failed) → `bat=true` por
  getter REAL (`isIgnoringBatteryOptimizations` detectó la config manual de Nico) → semáforo 🛡️ VERDE →
  motor `native_ready` + `native_http 201`. **Primera cadena completa en verde end-to-end.**
- **`loc` y `bat` son REALES** (getters `getProviderState` / `isIgnoringBatteryOptimizations`). El **`pm`
  es un flag "seen"** de localStorage (bump `_v1→_v2` en v90 invalidó los flags FALSOS que el botón roto
  seteaba sin abrir nada).

> **⚠️ GAP DE VERIFICACIÓN del `pm` (deep-sleep / Monitor de energía Samsung):** el semáforo lo marca verde
> cuando el cadete ABRE la pantalla (flag "seen"), NO cuando confirma que destildó. Samsung no expone API
> para leerlo → no se puede verificar por código. Implicación: un cadete puede quedar 🛡️ verde con el pm en
> falso (abrió pero no destildó el deep-sleep), que es justo una capa que mata el GPS en 12/13. El `bat` SÍ
> se verifica (getter real); el `pm` se confía. El JUEZ FINAL es el tracking en calle: si un 12/13 con
> semáforo verde igual tiene huecos → sospechar pm falso. Mitigación posible (futura, no ahora): wizard
> insistente en ese paso con captura de qué destildar + pedir confirmación. Evaluar recién en el test del gate 3.

**ESTADO de los gates:** GATE 1 (deploys llegan) ✅. GATE 2 (wizard funcional + permisos reales) ✅ validado.
GATE 3 (**¿el whitelisting alcanza en Android 12/13 en la calle?**) ⏳ ÚNICO PENDIENTE. Test válido: Manuel
o Fernando (Android 12/13) con los **3 permisos reales en verde** → calle, pantalla apagada, a batería →
query de huecos vs los gaps de hoy (Fernando 6→18min). El **suplente (8.1) NO cuenta** (sobrevive solo, como
Anabella). Si con permisos completos IGUAL hay huecos → recién ahí código (`preventSuspend`/heartbeat). Si se
cierran → GPS resuelto, pregunta 2 cerrada. **No hay código pendiente — solo el test operativo.**

> **✅ GATE 3 — RESULTADO DE CAMPO (21-22 jun, 2 cadetes reales en la calle):** con el wizard COMPLETO
> (los 3 permisos en verde, sobre todo batería real por getter), el **tracking ACTIVO/moviéndose quedó
> RESUELTO en Android 12 Y 13:** Manuel (A12) 88min/0 huecos moviéndose 2km · Fernando (A13) 91min/0
> huecos moviéndose. **Gran mejora vs el OEM-kill de ayer** — control antes/después en el MISMO teléfono
> de Fernando (A13): ayer SIN permiso de batería = huecos 11-18min aun moviéndose → hoy CON permiso = 0
> huecos. **El permiso de batería era el cuello de botella; el wizard arreglado (v90, showSettings) lo
> aplica.** RESIDUAL honesto: durante IDLE largo el proceso igual puede morir — Manuel tuvo 1 hueco de
> 36min parado (murió→cold-start al retomar); Fernando fue matado 2× pero revivió en <60s (sin huecos).
> → **El whitelisting es NECESARIO y resuelve el caso operativo (cadete en ruta, que es el que importa),
> pero NO garantiza 100% en idle prolongado.** `preventSuspend`/heartbeat queda a EVALUAR solo para el
> idle (no urgente — la ruta está cubierta). **GATES: 1✅ (deploys llegan) · 2✅ (wizard funcional,
> permisos reales) · 3 = activo✅ / idle-residual⚠️.** Próximo paso = producto, no código: que TODOS los
> cadetes lleguen a 🛡️ verde (semáforo del panel) + el wizard como onboarding de cada cadete nuevo.

> Diagnóstico OEM-kill (20-jun, sigue válido): los 3 cadetes tienen motor Transistorsoft v81+, POST OK
> (`native_http 201`). El mute en background = OEM-kill Samsung; 2 modos — proceso MATADO (cold-restart) o
> Doze CONGELA sin matar (gaps sin cold-start, lo ataca el permiso batería). `is_charging` NO se guarda
> (cargador descartado con battery_level: Anabella 81→73% = no cargaba). Anabella/suplente en WiFi/8.1 = NO
> controles válidos.

### Sesión 20 jun 2026 — Vespa: CAPA determinística de normalización de direcciones GP (parser cerrado, NO enchufado aún — commits hasta `a0724f6`)

**Qué es:** una capa de código **determinístico (NO LLM)** que normaliza direcciones de General Pico a un
canónico limpio ANTES de geocodear, para (a) matar el bug §6 (mismo lugar escrito distinto → Google lo
ubica en puntos a km) y (b) que Vespa solo intervenga cuando la capa no puede. Es la gramática de la
ciudad codificada. Vive en `lib/gp-address-parser.js` (función pura `parseGpAddress`), con batería de
tests `lib/gp-address-parser.test.js` (24/24) y shadow read-only `lib/shadow-geocode.js`.

**Modelo CERRADO (3 rangos, frontera sacada de la DATA real, no asumida):**
- **CENTRO BAJO (calle 1-99, casco 1-58):** 4 cuadrantes. `calle 1`=eje Norte/Sur, `calle 2`=eje
  Este/Oeste. Altura = +100 por cuadra desde el eje. **San Martín = UNA transversal par más** (posición 8
  en la secuencia del eje E/O, entre la 16 y la 18 — NO es offset especial; cruzar 16→18 son 2 cuadras).
  Por eso las **alturas 8xx existen** (cuadra San Martín→18). Cardinal DERIVADO por paridad: impar a-secas
  → Este, par a-secas → Sur (cualquier altura). **El canónico OMITE el cardinal cuando es a-secas** (no
  afirmar lado con falsa certeza; Google desambigua por la altura). Cardinal explícito (oeste/norte) SÍ va
  al canónico (P90). Explícito que contradice paridad (`4 este`, `25 norte`) → `cardinal_imposible`→Vespa.
- **CENTRO ALTO (calle 100-199):** ramas Norte (impares 101,103,105…) / Oeste (pares 102,104,106…). **SON
  CENTRO.** Primer número = calle, segundo = **casa directo** (NO cuadra, sin aritmética de ejes). Canónico
  `calle N casa`. (Corrigió el error previo de tratarlas como anómalas o como afueras.)
- **AFUERAS (calle ≥ 200):** otro sistema. Calle + altura directo, sin cardinal/ejes/entre. Google resuelve.
- **Frontera de la data (2026-06-20):** centro bajo hasta 58, centro alto 100-188, afueras 217+, **hueco
  limpio 189-216** → `AFUERAS_MIN=200`, `CENTRO_ALTO_MIN=100`. Constantes aisladas/tuneables.
- **Hardening:** `n`/`nro`/`n°`/`numero` = NÚMERO (marca la altura), NO el cardinal Norte (solo la palabra
  `norte` es Norte). Maneja "X y Y" suelto vs "entre X y Y".

**Validación (shadow read-only sobre 1000 direcciones reales de `geocode_cache.found=true`, cero Google):**
- **parse_ok 85.1%.** El ~15% restante es **Vespa legítimo**: `falta_altura` 11.4% (sin número),
  `no_parseable` 3.4% (basura), `cardinal_imposible` 0.1% (1 caso eje-calle "2 oeste"). NO son falsos rechazos.
- **§6 confirmado masivo:** 82 grupos normalizan al mismo canónico con coords reales dispersas >500m (211
  direcciones), hasta **5.959 m** (ej. `"Calle 221 NRO 3742"` vs `"Calle 221 nro 3742, General Pico"` →
  texto casi idéntico, Google a 6 km). Canonizar antes de geocodear lo elimina. **Ese es el ROI.**

**Estado (20-jun): ENCHUFADO al flujo real — opción (A), DEPLOYADO.** La edge `geocode` (v9, verify_jwt=false)
canoniza las direcciones GP ANTES de geocodear (parser como módulo `supabase/functions/geocode/gp-address-parser.ts`,
espejo de `lib/` — si cambia la gramática actualizar AMBOS). Cambio quirúrgico: try/catch blindado (parse_ok=false
o error → comportamiento viejo), cache key = canónico (variantes colapsan → mata §6), "never worse" (reintenta el
original si el canónico no matchea), GUARD no-calle (lote/manzana/avenida → geocode viejo). Migración 63 aplicada
(`geocode_cache.canonical_address` telemetría + mandamiento Vespa priority 95). **Verificado post-deploy (6/6):**
3 sistemas OK · P100 safe por arquitectura (correcciones manuales viven en `orders.delivery_lat/lng`, no en el
cache → geocode no las toca) · §6 dedup en vivo (3 variantes de "calle 34 648" → coord idéntica) · guard OK ·
cache viejo intacto (claves "calle N M" canonizan a sí mismas → mismo key) · shape backward-compatible para Caja.
Rollback = 1 redeploy a v8. **Nota:** algunas afueras (ej. calle 221) ahora dan `found:false` (Google no las ubica;
antes daban coords del bug §6 a 6km) → caen a manual/Vespa, que es lo correcto (P90 fuera de radio).
Pendiente: alias (componente 1). Approach canario DESCARTADO (se borró `address-layer` + migración _capa).

_(Artefactos históricos del canario, ya borrados — el enchufe real vive en la edge `geocode`):_
- `database/63_capa_normalizacion_canario.sql`: campos `_capa` en `orders` (separados de delivery_lat/lng,
  P100 ✓) + `vista_comparacion_capa` (vieja vs capa, distancia haversine) + mandamiento Vespa nuevo
  (`vespa_commandments`, priority 95: "GP → capa primero; Vespa solo si no puede; nunca recalcula
  altura/cuadra que la capa resolvió") + trigger fire-and-forget con `EXCEPTION→RETURN NEW`.
- `supabase/functions/address-layer/index.ts`: edge que porta el parser (espejo de `lib/`, **si cambia la
  gramática actualizar AMBOS**), geocodea el canónico reusando la edge `geocode` (cache), escribe `_capa`.
- **Decisión de integración pendiente (fork):** Nico eligió "directo" (sin canario). El enchufe más limpio
  y P100-safe sería **modificar la edge `geocode` para canonizar GP antes de geocodear** (toda llamada
  Caja/Online/Cadete se beneficia; las correcciones manuales no pasan por geocode → P100 natural). La
  alternativa (trigger+address-layer escribiendo coord real) necesita un flag de "corrección manual" para
  no pisar. A resolver con el director antes de aplicar.
- **NO hecho aún:** alias (componente 1: Arcor=Del Centro, Trisquelia=Cardenal=Hornero, San Martín,
  Circunvalación) — va después del enchufe. `"Avenida San Martín 100"` hoy se mal-lee como calle 100 (es la
  avenida → caso de alias).
- **Spec:** `docs/CAPA-NORMALIZACION-DIRECCIONES-GP.md`.

> ⚠️ GPS sigue CONGELADO esperando la corrida de calle de Nico (build v81/v88, clean install). El §6 ya
> quedó cuantificado acá. Ruteo ("Ordenar viajes") y limpieza de filas test siguen sin tocar.

### Sesión 19 jun 2026 — Sprint 5.8.1: causa raíz del "la app me saca al abrir" RESUELTA (build/sw v81, commit `6d44a50`)

**El crash de v79/v80 NO era nada de lo que se sospechaba** (ni motor nativo en sí, ni ABI, ni
SDK 36, ni WebView viejo, ni la pantalla offline). Era un **bug de marshaling determinístico de 1 línea**.

**Causa raíz exacta (capturada con logcat en emulador Android 12):**
```
FATAL EXCEPTION: CapacitorPlugins
java.lang.NullPointerException: Attempt to invoke virtual method
'boolean com.getcapacitor.JSObject.has(java.lang.String)' on a null object reference
    at com.transistorsoft.bggeo.capacitor.BackgroundGeolocationPlugin.ready(BackgroundGeolocationPlugin.java:132)
→ Process exited due to signal 9 (Killed)
```
El JS de `_startNativeTracking` llamaba al plugin **crudo** `Capacitor.Plugins.BackgroundGeolocation.ready(cfg)`
pasando la config **plana**, salteándose el wrapper oficial `@transistorsoft/capacitor-background-geolocation`
que **envuelve la config en `{ options: config }`** (ver `node_modules/.../dist/index.js:611`). El método
nativo hace `call.getObject("options")` → recibe `null` → `null.has("reset")` → **NPE no atrapado en el
hilo `CapacitorPlugins`** → mata el proceso. Por eso la promesa de `ready()` nunca resolvía ni rechazaba
(y `_startNativeTracking` moría sin loguear `native_ready`/`native_ready_err`/`native_threw`).

**Fix (1 línea):** `BgGeo.ready({ options: cfg })` — idéntico a lo que hace el wrapper oficial. Bump
build-id + sw cache `v79 → v81`. Como el APK carga la web en vivo (`server.url`), **se auto-deployó por
Vercel: NO hay que rebuildear ni redistribuir el APK.** Los cadetes con el v80 instalado solo reabren con
internet → toman v81 → deja de crashear, y **recién ahí corre el GPS nativo de fondo** (que nunca había
llegado a andar porque la app se caía antes de arrancarlo). El APK original (sin Transistorsoft) también
sigue sirviendo.

**Por qué "andaba en el emulador y lo rebotaban TODOS los teléfonos" (lección de método, no repetir):**
`ready()` solo se llama **después del login** (`initFromSession` auto-loguea cadetes desde
`localStorage['737cadete_session_v1']` → `enterHome` → `startBackgroundTracking` → `_startNativeTracking`).
El test del 18-jun se hizo con **instalación limpia, sin sesión guardada** → la app se quedaba en la
pantalla de login → **nunca llamaba a `ready()`** → falsa señal de "anda". Los teléfonos de los cadetes
tienen sesión persistida → auto-login al abrir → `ready()` → crash inmediato. **Regla: para validar un APK
Capacitor que auto-loguea hay que LOGUEARSE de verdad en el emulador, no alcanza con ver la pantalla de
inicio.** La tabla `gps_debug` (Supabase, eventos `native_*`) fue la caja negra que lo destrabó: TODAS las
sesiones nativas morían en `native_plugin_lookup` sin llegar a `native_ready`; tras el fix la secuencia
sana `native_plugin_lookup → start → native_ready (build v81)` quedó verificada en el mismo emulador.

**Validación end-to-end (misma sesión):** emulador Android 12 + APK v80 cargando la web v81 → login con
cadete real → app sobrevive, llega al Home, dispara el permiso nativo de ubicación, `native_ready`
registrado. Screenshots en `C:\Users\Nico\cadete_debug\`.

**Estado del Sprint 5.8 tras esto:** el motor Transistorsoft por fin arranca en device real. Quedan los
pendientes que ya estaban: (1) validar en la calle que el trail nativo llega denso con pantalla bloqueada
(con APK v80 + web v81); (2) Sprint 5.9 auto-entrega server-side (diseñado, no activar hasta validar el
trail); (3) limpiar instrumentación `gps_debug`.

### Sesión 18 jun 2026 — "el v79 no deja entrar": diagnóstico en emuladores + red de seguridad offline (APK v80, versionCode 2)

**Reporte de Nico:** el APK `7tres7-cadete-v79-debug.apk` "no deja entrar" — ni en el J7 (Android 8.1)
ni en el de Manuel (Android 12), mientras el APK original sí se podía usar. Se temía un crash nativo
del motor Transistorsoft.

**Diagnóstico real (reproducido en emuladores locales, con screenshots):**
- Se instaló y abrió el v79 EXACTO en emuladores Android **14**, **12** (la versión de Manuel) y **8.1**
  (la del J7). **v79 NO crashea ni está roto en Android moderno:** en 12 y 14 abre perfecto, login
  estilado, todos los plugins (incluido Transistorsoft) registran OK. El "LICENSE VALIDATION FAILURE"
  del log es **solo un warning** ("BGGeo is fully functional in DEBUG builds without a license"), no un crash.
- En **Android 8.1 (J7)** la página carga **rota/sin estilos**: el WebView viejo **no parsea el JS
  moderno** (`?.` / `??`) ni Tailwind/Supabase desde CDN → `Uncaught SyntaxError` en cascada. Esto le
  pasa **igual al APK original**, porque los dos cargan la MISMA web en vivo de Vercel. No es algo que
  el rebuild del APK arregle (es la web). El J7 queda confirmado como no soportado (WebView demasiado viejo).
- En **Android 12** se probó también **offline**: tras el primer load, el Service Worker sirve la shell
  cacheada y abre bien sin internet. **El único hueco real:** la **PRIMERA apertura sin internet** (antes
  de que el SW cachee) → pantalla en blanco = "no me deja entrar". Esa es la causa más probable de lo de
  Manuel (cadetes con datos justos), NO un bug nativo de v79.

**Fix robusto aplicado (APK v80) — red de seguridad offline:**
- `capacitor.config.ts` → `server.errorPath: 'error.html'`. Cuando el WebView falla a cargar la web en
  vivo (main frame, `onReceivedError`), en vez de quedar en blanco carga una página **local bundleada**
  `error.html` con mensaje claro "Sin conexión a internet" + botón **Reintentar** (navega de nuevo a la
  URL en vivo). 100% autocontenida (sin CDN ni JS moderno) para funcionar offline y en WebViews viejos.
- `error.html` nuevo en la raíz del repo + agregado al `build:web` (se bundlea en `www/` → APK).
- **Verificado end-to-end en emulador Android 12:** instalación limpia + modo avión → muestra la pantalla
  "Sin conexión" (log: `Handling local request: https://localhost/error.html`); reactivando internet +
  "Reintentar" → carga el login normal. Screenshot de la prueba: `Downloads/cadete-v80-offline-limpio.png`.
- **NO se tocó el motor GPS, ni server.url, ni el SDK target** (target 36 no afecta a los teléfonos de
  campo: ningún cadete tiene Android 16). El APK abre igual que el v79 en Android 12/14, ahora con la red
  de seguridad. Entregable: `Downloads/7tres7-cadete-v80-debug.apk` (versionCode 2, versionName 1.1).
- **Pendiente real para soportar Android viejo (≤8.1):** transpilar el JS de la web a ES5 + bundlear
  Tailwind/Supabase (no CDN). Es trabajo de la WEB, no del APK, y afecta a todos los repos del ecosistema
  que cargan JS moderno. Hoy no se hizo (el J7 no es representativo; los cadetes están en Android 12+).

**Pendientes / próximos pasos (estado al 18-jun, fin de sesión):**
1. **Validación física del motor GPS con Manuel (Android 12) — agendada para la NOCHE del 18-jun.**
   Es el bloqueante de toda la cadena GPS. Instalar `7tres7-cadete-v80-debug.apk` (desinstalando el
   v79 antes), con WiFi prendido. Verificar: abre OK + trail denso en la calle con pantalla bloqueada.
2. **J7 Prime (Android 8.1) = NO soportado por WebView viejo.** No es bug del v80 (le pasa igual al APK
   original; los dos cargan la misma web en vivo). Antes de descartarlo del todo: en el J7 probar
   **actualizar "Android System WebView" + "Chrome" desde Play Store** (Android 8.1 puede correr Chrome
   ≥80 que sí parsea `?.`/`??`). Si aun así no anda → es demasiado viejo, no perseguirlo. La solución
   definitiva para soportar Android viejo sigue siendo transpilar la web a ES5 (ver arriba), no se hizo.
3. **Tras validar el trail (2-3 días estable):** (a) distribuir APK v80 + permisos por teléfono a
   Manuel/Fernando/Cami/ale/Bauti ("Permitir siempre" + batería sin restricciones + autostart MIUI);
   (b) activar **Sprint 5.9 auto-entrega server-side** (diseñado, NO activado); (c) limpiar
   instrumentación `gps_debug`. (Ver Sprint 5.8 §PENDIENTE y Sprint 5.9 más abajo, sin cambios.)
4. **Sección 7 del CONTEXT-PACK tiene items con fechas de mayo** (ej. Sprint 2.1C backfill 25 settlements
   `shift=NULL`) que pueden estar hechos o caducos — NO verificados en DB esta sesión. Revisar y limpiar
   cuando se retome.

### Sesión 15 jun 2026 — Sprint 5.8: GPS motor nativo Transistorsoft + Anabella cadete (build v79)

**"La solución hablada" / motor nativo definitivo — ejecutada.** El auto-entregado y la moto en vivo
no andaban porque el plugin anterior (`@capacitor-community/background-geolocation`) entrega ubicaciones
a un **callback JS**, y MIUI/Xiaomi **congela la WebView** con pantalla bloqueada → posiciones en ráfagas
solo al tocar el teléfono. Ningún parche JS lo arregla (el JS no corre en background).

- **Motor:** migrado a **`@transistorsoft/capacitor-background-geolocation` v9.1.1** (+ `background-fetch`
  8.1.3). El servicio nativo postea cada fix **directo a Supabase (HTTP POST nativo + autoSync)**, inmune
  a la WebView congelada. Es lo que usan las apps de tracking pro (PedidosYa/Uber). **mauron85 descartado**
  (plugin Cordova muerto: 22 archivos `android.support.*`, no compila en AndroidX/Capacitor 8).
- **Costo (decisión Nico):** **modo DEBUG = gratis** (el SDK es 100% funcional en debug; licencia solo
  para RELEASE firmado). Cadetes usan APK debug sideloaded → $0 en el trial de 1-3 meses. Pasar a licencia
  paga (~US$399, v9 key) recién al ir a Play Store/release; migración < 30 min (license key + assembleRelease),
  cero retrabajo de código. Ver memoria `cadete_gps_motor_transistorsoft.md`.
- **Arquitectura engine-agnostic (NO se tira al cambiar de motor):** POST → `delivery_locations`
  (anon key en headers, RLS ya permite anon insert; `rootProperty:'.'`, `locationTemplate` con driver_id
  literal + lat/lng/accuracy/speed/heading, `distanceFilter:20`, `desiredAccuracy:-1 HIGH`). **Migration 60**
  (`fn_sync_staff_last_location` + trigger AFTER INSERT) propaga cada punto a `staff.last_location_*`
  (marcador en vivo), con guard anti-retroceso por batches offline. Smoke rollback-safe OK.
- **`_startNativeTracking` reescrito** (index.html): `ready()`+`start()` de Transistorsoft. Guard
  `typeof BgGeo.ready==='function'` → el APK VIEJO (community, sin `ready`) cae a web foreground sin romper
  al desplegar el JS v79 (rollout seguro). Listeners `location` (geofence foreground) + `http` (telemetría
  trial). `stopBackgroundTracking` usa `stop()`.
- **Build local OK** (esta máquina, JDK21 + SDK36): `assembleDebug` = BUILD SUCCESSFUL, APK **17.9 MB** con
  `TSLocationManager` foreground service `foregroundServiceType=location` + permisos background mergeados.
- **PENDIENTE:** (1) **auto-entrega server-side** (geocerca en DB, R=60m/D=45s a confirmar) — secuenciar
  DESPUÉS de validar que el trail nativo llega denso en la calle; (2) distribuir APK + permisos por teléfono
  ("Permitir siempre" + batería sin restricciones + MIUI autostart); (3) limpiar instrumentación `gps_debug`
  cuando el motor nuevo quede confirmado.

**Anabella = cadete real multipropósito (cuenta compartida).** Se repurposeó la fila dormida `5a07bc9c…`
(era `encargada` placeholder sin teléfono → no podía loguear) a **cadete**: tel `2302649797`, **sin PIN
intencional** (acceso compartido), `trip_fee 3500`, `business_id d162fbc2…`. Casos de uso: Nico cubriendo
pedidos (su iPhone no corre la app), cadetes nuevos en prueba, temporales por cobertura, smoke de features.
Trazabilidad: los settlements registran "Anabella" como entregador, Nico administra la plata internamente.
Patrón estándar (Uber/Cabify usan cuentas similares) — replicable en merchants nuevos. **NO crear segunda
fila Anabella**: la canónica es `5a07bc9c…`.

**Cierre del día 15-jun (estado real):** el código del motor está **deployado y verificado a nivel build**
(commit + Vercel v79 en vivo + APK 17.9 MB). La **validación física quedó pendiente para mañana** con el
celular de Manuel (Android 12, representativo). Se intentó el smoke con el teléfono disponible (Samsung
**J7 Prime SM-G610M, Android 8.1**) pero **se descartó**: la app **crasheaba al abrir** ("7tres7 cadete se
detuvo" = crash nativo en el arranque del plugin, antes del login) y **el USB no enumeraba** para ADB
(error de descriptor con 2 cables distintos) → imposible capturar el logcat. El J7 es el peor caso (2016,
Android 8.1 = el mínimo de Transistorsoft, hardware viejo); no es representativo y no bloquea. **OJO:** no
sabemos si ese crash es solo del J7 o un bug general — **hay que mirarlo en el smoke de Manuel** (si crashea
en Android 12 también, hay bug real; el USB de un equipo moderno sí conecta para el logcat).

- **Artefactos para el smoke:** APK nuevo `7tres7-cadete-v79-debug.apk` (17.9 MB) + APK rollback
  `7tres7-cadete-PRE-TRANSISTOR-debug.apk` (6.2 MB, plugin community, jun-4) — ambos en `C:\Users\Nico\Downloads\`.
  Guías: `docs/SMOKE-MANUEL-FERNANDO.md` (instalación + permisos por marca + rollback) y
  `docs/SMOKE-VALIDATION-QUERY.sql` (queries de validación + baseline). **Rollback rápido (web):**
  `git revert 9ca23ec && git push` → Vercel vuelve a pre-v79, sin tocar teléfonos.
- **PENDIENTE post-validación:** (1) si smoke OK → distribuir APK + permisos a Manuel/Fernando/Cami/ale/Bauti;
  (2) **auto-entrega server-side = Sprint 5.9** (abajo); (3) limpiar instrumentación `gps_debug`.

### Sprint 5.9 (DISEÑADO, NO activar hasta validar el trail) — auto-entrega server-side

Mueve la geocerca de auto-entrega al **lado servidor**, porque el geofence JS (`geofence.js`) muere en
background igual que moría el GPS — por eso el auto-entregado "no disparaba". Con el trail llegando confiable
vía POST nativo, la confirmación se hace en la DB.

- **Diseño:** función + trigger AFTER INSERT en `delivery_locations`. Para cada pedido activo del cadete
  (`status='delivering'`, `delivered_at IS NULL`, con `delivery_lat/lng`), si el cadete está dentro de
  **R=60 m** del destino por **D=45 s** (≥2 lecturas dentro del radio que abarquen el dwell, anti drive-by)
  → `UPDATE orders SET status='delivered', delivered_at=now()`. Idempotente. El catch-all "volver al local"
  (`_checkReturnToBase`) sigue como red.
- **Por qué NO se activa hoy:** no auto-confirmar entregas (afecta plata/settlements/cliente) sobre datos
  GPS que todavía no validamos en la calle con el motor nuevo.
- **Trigger para activar:** 2-3 días con APK v79 estable en Manuel/Fernando dando trail denso.
- **Ajuste posible de R/D según data real:** centro denso (casas pegadas) puede pedir R menor; barrios
  abiertos, R mayor. Calibrar con los primeros días de trail.

### Sesión 14 jun 2026 — "cierre a las 00" (3 bugs), orden por tanda, direcciones que se pegan, cron (builds v76→v78)

Sesión grande (Cadete + Online + Caja). Lo de **Cadete**:

- **El "turno noche cierra a las 00" eran TRES bugs distintos**, no uno:
  1. **La que Nico veía: el PANEL del encargado se vaciaba a las 00.** `encargado.js`
     (`_updateFleet` / `_updateSidebar` / `_openCadeteDetail`) filtraba `created_at >= medianoche
     calendario` (`new Date().setHours(0,0,0,0)`) → a las 00:00 ART los pedidos de la noche caían
     en "ayer" y las cuentas de los cadetes se vaciaban. El fix Sprint 5.6 (`startOfOperationalDayART`)
     estaba SOLO en `index.html`, nunca en `encargado.js`. **Por eso sobrevivió los ~5 intentos.**
     Fix: helper `_startOfOperationalDayART` en encargado.js (día operativo 6 AM). Ver
     [[feedback-cadete-fix-fecha-doble-archivo]].
  2. **Cierres datados al día siguiente:** `encargado.js _adminCloseShift` usaba
     `new Date().toISOString()` (UTC) → cierre nocturno post-21h ART quedaba con fecha de mañana.
     Fix: `_operationalDateART()` en el insert + dedup. El self-close de index.html ya estaba bien.
  3. **Settlements duplicados:** cada noche tenía self-close (~23:45) + cron auto-close (02:00) =
     2 settlements. Se limpiaron **8 duplicados históricos** (may-jun) conservando 1 correcto por
     noche (el 30-may se preservó el del cadete con 9 entregas y se le corrigió la fecha). Guard
     anti doble-tap + dedup agregados al self-close (index.html).
- **Cron `auto-close-noche` reactivado a las 02:00 ART** (`0 5 * * *`; estaba en 03:00 y DESACTIVADO).
  Con las fechas arregladas ya no duplica (encuentra el self-close y lo skipea). Red de seguridad.
- **Item 4 — orden por recorrido en el celu (v77):** `dispatch_orders_batch` numera `delivery_order`
  1..N POR TANDA (reinicia en 1 cada batch) → con 2 tandas activas el celu las intercalaba (1,1,2,2).
  Fix del lado cadete: `renderOrders` ordena por clave compuesta `(delivering_at de la tanda →
  delivery_order → created_at)`; el batch setea el mismo `delivering_at` a todos sus pedidos → cola
  continua. Agregado `delivering_at` al SELECT de `loadOrders`. **Esto cubre también "el casillero de
  Caja no actualiza el orden": Caja escribe bien (`dispatch_orders_batch` + `set_order_delivery_position`);
  era el celu que no respetaba el orden. → los cadetes deben RECARGAR para tomar v77.**
- **Item 1a — la corrección de dirección AHORA SE PEGA al cliente** (decisión de Nico "que se pegue
  siempre"): el trigger `orders_to_lucy_addresses`, cuando se EDITA `delivery_address` (UPDATE),
  propaga a `customers.address` (antes solo backfilleaba NULLs). Smoke rollback-safe OK. Si Nico
  corrige una dirección, el cliente la toma (no la cacheada).
- Lección de método: [[feedback-cadete-fix-fecha-doble-archivo]] (fixes de fecha van en index.html
  Y encargado.js — son archivos separados con lógica de fecha propia).

### Sesión 3 jun 2026 — C1: fecha del cierre manual en ART (build v49, commit `b189eb8`)

Parte de la planilla de mejoras prod (Tier 2; el grueso fue en repo 7Tres7-Caja).

- **C1 — turno noche del cadete "cerraba a las 00hs".** Causa raíz (auditada): el INSERT
  manual a `delivery_settlements` (botón "Cerrar turno", ~línea 2390) NO enviaba `date` →
  Postgres usaba `CURRENT_DATE` en **UTC**. Un cierre a las 00:xx ART (03:xx UTC) quedaba
  con la fecha del día siguiente → la noche se partía en dos fechas. `_shiftForDate` ya
  clasificaba bien 00:00–01:59 como noche, y el cron `auto-close-shifts` ya calculaba la
  fecha en ART correctamente (noche → ayer); **solo el cierre manual estaba mal**.
- **Fix:** nuevo helper `_operationalDateART()` (día operativo 6 AM; antes de las 6 = día
  anterior) + `date: _operationalDateART()` en el INSERT. Sin cambios de DB ni de cron.
  Mejora de yapa: ahora el cron encuentra el settlement manual y no duplica.
- **Bump:** sw.js CACHE + build-id v48 → v49 (consolida cambios acumulados sin bumpear de
  Sprint 4 — el "Task 0" que estaba pendiente).
- **C5 + C2 (geo en vivo / auto-entrega):** auditado en esta misma sesión → confirmado que
  es el throttling de `watchPosition` en background (gaps GPS reales de 8–35 min). Única
  solución = Capacitor/Background Geolocation (este Sprint 5). Sale de la tanda de mejoras.

### Sesión 3 jun 2026 (cont.) — Tier 4 (C3 + C4), build v51, commit `9f7cd6b`

- **C3 — ruta del cadete respeta el orden manual.** "Ordenar viajes" (app cadete,
  `openRouteOrderModal`) re-optimizaba SIEMPRE con Google (`optimize=true`), pisando la
  posición que el encargado setea desde Caja (`delivery_order`). Ahora si 2+ pedidos tienen
  `delivery_order`, se ordena por ese campo y se llama `routes-eta` con `optimize=false`. Sin
  orden manual, optimiza TSP como antes.
- **C4 parte 1 — sidebar del Fleet ensanchable** (commit `190894d`/v50): handle de drag en el
  borde izq, `var(--enc-sidebar-w)` (min 180 / max 65vw), persiste en localStorage, oculto en mobile.
- **C4 parte 2 — atenuar en vez de ocultar:** seleccionar un cadete en Fleet ya no oculta los
  markers/pedidos de los demás; se atenúan (opacity baja) para mantener contexto. Aplica a
  markers de cadetes, activos, entregas y líneas. Breadcrumb sí se limpia para no-seleccionados.
- **C4 fix ícono (build v52, commit `58c2cf1`):** al seleccionar un pedido el ícono DESAPARECÍA
  en vez de resaltarse. Causa: `.enc-order-focused` hacía `transform:scale()` en el elemento
  RAÍZ del marker, pisando el `translate3d` de posicionamiento de Leaflet → el marker se iba de
  pantalla. Fix: la escala va en el hijo (`.enc-order-focused > div`, origin center bottom); el
  glow/z-index/animación-de-filter quedan en el raíz. **Regla:** nunca poner `transform` en el
  elemento raíz de un marker Leaflet.

### Sprint 5 — Capacitor / GPS background EN CURSO (3 jun, commit `8a7c313`, build v53)

Arrancado. Resuelve C2 (auto-entrega geofence) + C5 (moto en vivo) — ambos son el mismo problema: `watchPosition` web se muere en background.

- **Plugin:** `@capacitor-community/background-geolocation` v1.2.26 (gratis, MIT). Servicio en primer plano que mantiene el GPS vivo con pantalla bloqueada.
- **Puente GPS** (`index.html`): `_isNativeApp()` (detecta `window.Capacitor.isNativePlatform()`) → `_startNativeTracking()` registra `BackgroundGeolocation.addWatcher`. Cada ubicación alimenta `_bgSavePosition` (C5: `staff.last_location`) y `state.geofence._onPosition` si hay geofence activo (C2). En web sigue `_startWebTracking()` (watchPosition de siempre). `stopBackgroundTracking` remueve el watcher nativo.
- **`capacitor.config.ts`:** `server.url = https://737-cadete.vercel.app` → el APK carga la WEB EN VIVO. **Cambios web NO requieren re-distribuir APK** (se auto-deployan); solo se rebuildea el APK si cambia algo nativo (plugins/permisos). El bridge Capacitor se inyecta igual en la página remota.
- **Build:** **GitHub Actions** `.github/workflows/build-apk.yml` (no hace falta Android SDK local). Buildea `assembleDebug` y sube el APK como artifact `cadete-debug-apk`. Dispara en push a main que toque package.json/capacitor.config/android/workflow, o manual (workflow_dispatch).
- **AndroidManifest** ya tenía permisos (FINE/COARSE/BACKGROUND location, FOREGROUND_SERVICE(_LOCATION), WAKE_LOCK, POST_NOTIFICATIONS). El scaffold (appId `com.sietetres7.cadete`) era pre-existente.

**APK v1 BUILDEADO OK (4 jun):** `app-debug.apk` 6.22 MB → copiado a `C:\Users\Nico\Downloads\7tres7-cadete.apk`. **GitHub Actions está DESHABILITADO en la cuenta de Nico** → se buildea LOCAL.

**RECETA DE BUILD LOCAL (Windows, reproducible):**
- Android SDK en `C:\Android\Sdk` (cmdline-tools + `platform-tools` + `platforms;android-36` + `build-tools;36.0.0`; licencias pre-aceptadas en `C:\Android\Sdk\licenses\`).
- **JDK 21** en `C:\Android\jdk21\jdk-21.0.11+10` (Capacitor 8 exige toolchain languageVersion=21; con JDK 17 el build FALLA en `ToolchainProvisioningException`).
- `android/local.properties` con `sdk.dir=C:/Android/Sdk` (gitignored, por máquina).
- Comandos: `npm install` → poblar `www/` (manual en Windows: `mkdir www` + copiar los .js/.html; el script `build:web` usa `cp` de Unix) → `npx cap sync android` → en `android/` con `$env:JAVA_HOME='C:\Android\jdk21\jdk-21.0.11+10'` + `$env:ANDROID_HOME='C:\Android\Sdk'`: `.\gradlew.bat assembleDebug --no-daemon`. Salida en `android\app\build\outputs\apk\debug\app-debug.apk`. (NO pasar `-Dorg.gradle.java.home` por CLI en PowerShell: lo rompe; alcanza con JAVA_HOME.)

**PENDIENTE Sprint 5:**
1. **Instalar el APK en un celular de cadete** → login con teléfono → permiso de ubicación **"Permitir siempre"** (clave para background) + permiso de notificaciones → probar moto en vivo con pantalla bloqueada + auto-entrega.
2. **Distribuir** a los cadetes por WhatsApp (es debug-APK, sin firma release; sirve para instalación directa, no Play Store).
3. **v2 mapa offline — HECHO (4 jun, commit `2e4b603`, sw v54):** botón "📥 Descargar mapa de GP" en el home del cadete pre-cachea los tiles de Google de la zona (z13-16, ~900 tiles/~12MB) en `TILE_CACHE`. Fix clave en sw.js: cacheaba solo `response.ok`, pero los tiles de Google son OPACOS (no-cors) → ahora cachea `type==='opaque'`. Como el APK carga la web en vivo, se auto-deployó por Vercel (NO hace falta rebuildear el APK). El cadete lo toca 1 vez en WiFi antes de salir. La nav turn-by-turn real sigue siendo Google Maps externo. **El "punto 5" (Sprint 5 Capacitor + GPS background + mapa offline) queda COMPLETO en v1+v2.**
4. (Futuro, no crítico) firma release del APK para distribución más prolija.

**Dónde se instala:** el APK va en los **celulares de los cadetes** (Android). El encargado ve la moto en la **web** (sin instalar nada). Las PCs del local NO tienen nada que ver.

### Sesión 4 jun 2026 — Vespa "ACTÚA" v1 (edge `vespa-resolve`, sw v55)

Vespa pasó de APRENDER (Sprint 4) a ASISTIR. Estado al 4-jun: 25 lecciones (muchas 0.95 conf), 183 correcciones, 158/183 Q&A respondidas, $2.11 de $8/mes.

- **Edge function `vespa-resolve`** (deployada, `verify_jwt:false`, Claude Haiku, structured output vía tool-use, cap $8/mes, log en `vespa_api_usage` con `edge_function='vespa-resolve'`): toma `{order_id}` → carga lecciones activas (skill 'zones') + mandamientos + historial de zonas del cliente + zonas → sugiere `{suggested_zone_id, zone_name, confidence, reasoning (argentino), reformatted_address, recommended_action: apply_zone|retry_geocode|ask_customer}`. Valida el zone_id contra zonas reales. NO aplica solo. Smoke OK (#2326 "Calle 411 bis 1835" → aplicó lección del bis, reformateó, ask_customer, $0.0074).
- **UI (`encargado.js`):** botón **🐝** al lado de "Set zona" en cada pedido del panel de cadete-detail → `_vespaSuggestZone(orderId)`: apply_zone→confirmar→set `delivery_zone_id` (vía `_db`=dbEncargado, audita); retry_geocode→confirmar→update `delivery_address` al reformateado (dispara trigger C6 que re-geocodifica); ask_customer/baja confianza→alert informativo.
- **Decisión:** suggest+approve (NO auto-aplica zonas, porque definen recargo = plata). On-demand (botón), no pipeline automático.
- Como el APK carga la web en vivo, se auto-deployó por Vercel (sin rebuild APK). Commit `a63a2cc`.
- **Posible v2:** pipeline automático (sugerir solo cuando geocode falla) + tabla de sugerencias + feedback loop (si el encargado acepta/rechaza, ajustar confianza de la lección usada).

### Sesión 4 jun 2026 — Vespa v2: auto-pipeline + feedback loop + sub-tab Sugerencias (sw v56)

Cerró lo "posible v2" de arriba: Vespa ahora propone **sola** cuando una dirección falla la ubicación, guarda la propuesta, y **aprende del veredicto del encargado**.

- **Tabla `vespa_suggestions`** (migration `vespa_v2_suggestions_feedback_autopipeline`): `order_id`, `suggested_zone_id`, `zone_name`, `confidence`, `reasoning`, `reformatted_address`, `recommended_action` (apply_zone|retry_geocode|ask_customer), `applied_lesson_ids` (uuid[]), `source` (auto|manual), `status` (pending|accepted|rejected).
- **Edge `vespa-resolve` v2** (redeployada, version 2): además de sugerir, ahora **INSERTA** la sugerencia en `vespa_suggestions`. Devuelve `applied_lesson_numbers` que mapea a IDs de lecciones (para el feedback). Acepta `{order_id, source?}`.
- **Auto-pipeline:** trigger `fn_vespa_resolve_on_geocode_fail()` en `geocode_queue` AFTER UPDATE OF status → cuando una dirección queda en `needs_review`/`failed`, hace `net.http_post` a `vespa-resolve` con `{order_id, source:'auto'}`. Guarda contra duplicados (no re-sugiere si ya hay una pending para ese pedido).
- **Feedback loop — RPC `vespa_resolve_suggestion(p_suggestion_id, p_accept, p_zone_id, p_resolved_by)`:** si ACEPTA → aplica zona + `times_confirmed++` + `confidence = LEAST(0.95, +0.10)` en las lecciones de `applied_lesson_ids`; si RECHAZA → `times_contradicted++` + `confidence = GREATEST(0.10, -0.20)` + `is_active=(nueva_conf>0.10)`. Marca la sugerencia accepted/rejected. **Las lecciones se afinan solas con el uso.**
- **UI (`encargado.js` + `index.html`):** nueva sub-tab **🐝 Sugerencias** en el panel Vespa (`_renderVespaSuggestions` + `_resolvePendingSugg`): lista las pending con #pedido, dirección, acción propuesta, reasoning, confianza, badge auto/manual + botones Aceptar/Rechazar. Aceptar `retry_geocode` actualiza `delivery_address` al reformateado (dispara C6) y confirma lecciones; resto va por el RPC. El badge del tab Vespa ahora suma preguntas + sugerencias pendientes.
- **El botón 🐝 on-demand de v1 sigue** (ahora `_vespaSuggestZone` resuelve vía el mismo RPC para cerrar el feedback). Commit `20232e0`, build/sw v56. Auto-deploy Vercel (APK lo toma en vivo).

### Sesión 12 jun 2026 — Vespa v3: triage + ingeniera de tránsito + multi-ciudad (build/sw v74)

Upgrade integral del agente Vespa pedido por Nico: "que sea independiente, que aprenda mejor,
que no haga preguntas básicas, inteligente como ingeniero de tránsito, lista para otra ciudad".

- **Triage en vespa-ask (v6 deployada):** ANTES preguntaba por CADA corrección (350 preguntas /
  364 correcciones en 3 semanas). AHORA una llamada con structured output decide:
  `SILENT_CONFIRM` (calza con lección → +0.05 conf sin molestar) / `SILENT_LEARN` (patrón evidente
  → lección nueva conf 0.40 sin preguntar) / `ASK` (SOLO si contradice lección ≥70%, pedido sin
  zona inexplicable, excepción genuina, o cambio de prioridad de recorrido con criterio nuevo) /
  `SKIP`. Tope 5 preguntas pendientes (ASK se degrada a silencioso = `ASK_SUPPRESSED`). Auditoría
  en `vespa_corrections.triage_action/triage_reasoning` (badge en tab Correcciones).
- **Modelos (decisión de arquitectura por el cap $8/mes):** vespa-ask triage queda en
  **claude-haiku-4-5** (~25 calls/día × $0.01; en Opus serían ~$25/mes y reventaría el cap).
  **vespa-resolve y vespa-learn pasan a claude-opus-4-8** con adaptive thinking + effort
  (high/medium) + structured outputs vía `output_config.format` (resolve dejó el tool_choice
  forzado, incompatible con thinking). Pricing actualizado en los calcCost.
- **vespa-resolve v3 "ingeniera de tránsito" (v3 deployada):** ahora ve FOTO DE LA FLOTA (pedidos
  activos por cadete con paradas y zonas) + hora/día + lecciones de routes, y devuelve
  `priority_note` (observación de recorrido, null si no hay nada valioso — anti-ruido explícito).
  Smoke real #2634: Zona 2 conf 95% por historial, lección correcta mapeada, priority_note null.
  ~$0.06/call.
- **Skill 'routes' (Migration 59):** CHECKs ampliados a ('zones','routes');
  `fn_vespa_capture_corrections` captura reordenamientos MANUALES de `delivery_order`
  (excluye alta inicial NULL→n y batch TSP vía GUC skip_audit_trigger) con contexto
  driver/posiciones/activos; trigger recreado con delivery_order en el OF. Vespa aprende
  criterios de prioridad de recorrido y pregunta solo cuando el criterio no se deduce.
- **Gates SQL sin costo de API (`fn_vespa_ask_async`):** zona-OK-automático (ya existía, ahora
  solo aplica a 'zones') + dedupe por pedido 15 min (ajustes en ráfaga del mismo pedido) +
  dedupe routes 2 min (un swap genera 2 updates).
- **Multi-ciudad:** `business_config.address_system` ('numbered_grid' Pico / 'named_streets'
  default ciudades nuevas) + los 3 system prompts se arman desde business_config (nombre,
  dirección, ciudad, timezone) — nada hardcodeado a General Pico. Lecciones filtradas por
  `merchant_id` (or null). vespa-learn instruye redactar lecciones generalizables.
- **vespa-learn v3 (v6 deployada):** nueva acción `REFINES_EXISTING_LESSON` — reescribe el
  summary de una lección existente en vez de acumular casi-duplicadas (había 3 variantes de
  "Calle X NNNN compacto"). Smoke sintético OK (CONFIRMS correcto, estado revertido).
- **UI (encargado.js):** `priority_note` 🛵 en cards de sugerencias y en los confirm del botón 🐝;
  badge de triage en Correcciones (🤫 confirmó solo / 💡 aprendió solo / ❓ preguntó / 🔕
  contenida); copy de Preguntas actualizado.
- **NOTA repo:** el `vespa-resolve/index.ts` del repo estaba en v1 (la v2 deployada nunca se
  versionó) — v3 se escribió partiendo de la v2 real bajada de Supabase; repo y deploy quedan
  sincronizados.
- Migration en repo: `database/59_vespa_v3_triage_routes_multicity.sql` (+ patch
  `vespa_v3_ask_async_entity_dedupe` aplicado vía MCP, integrado en el archivo 59).

### Sesión 12 jun 2026 (cont.) — v75: feedback honesto en panel Vespa (commit `28ae7a0`)

Nico reportó "no puedo aceptar las sugerencias / no anda la tecla de responder".
**Auditoría completa: el backend funcionaba** — sus clicks de las 15:20 ART entraron
(sugerencia #2643 "arcor" accepted + Zona 2 aplicada al pedido; pregunta answered con
su UUID + vespa-learn procesó a los 8s). RPC con grants OK, v74 deployado, cero errores
en logs API/Postgres. El problema era la UI que tragaba fallos y no daba señales:

- **Fail-open 1:** `vespa_resolve_suggestion` devuelve errores blandos
  (`already_resolved`/`not_found`) como HTTP 200 → la UI mostraba éxito sin mirar
  `data`. Nuevo helper `_rpcResolveSuggestion` los eleva a error visible.
- **Fail-open 2:** UPDATE a `vespa_questions` que matchea 0 filas (RLS sin header /
  pregunta ya resuelta) no es error en PostgREST → toast "Respuesta enviada" sin
  guardar nada. Ahora `.select('id')` verifica filas reales y avisa honesto.
- **Botones sin estado en vuelo** → parecían muertos. Ahora se deshabilitan con
  "⏳ Enviando/Aplicando…" hasta que vuelve la llamada.
- **Enter en el textarea envía** la respuesta (Shift+Enter = salto de línea).
- `alert()` de validación → toast. Toast del 🐝 avisa que Opus+thinking tarda ~1 min.
- El RPC ahora recibe `p_resolved_by` = UUID del encargado (antes quedaba NULL).

Si vuelve a "no andar": primero recargar la pestaña (o `/reset.html`) — una pestaña
abierta a través de deploys corre JS viejo; el fix de feedback ahora hace visible
cualquier fallo real con toast de error.

### Sesión 9 jun 2026 — Capa 4 + Capa 5 + Sprint 5.5 + Sprint 5.6 (build/sw v57)

Todo en `encargado.js` / `index.html` (auto-deploy Vercel, el APK lo toma en vivo). Cero rebuild de APK.

- **Capa 4 — marker direccional del cadete (Fleet).** Disco con color+inicial que **NO rota** (identidad
  siempre legible) + **beak** (triángulo) que rota al **rumbo**. El rumbo se deriva **en el cliente**
  del desplazamiento entre samples (cero migración, cero `heading` en DB, cero rebuild APK).
  Smoothing con histéresis de 3 deltas (`_headingState`): beak si ≥2 de 3 deltas ≥6m, círculo si 0,
  zona intermedia mantiene estado previo (anti-parpadeo en semáforos). Beak solo si EN VIVO
  (`secAgo<120`) y moviéndose. `setIcon` solo se rebuildea si cambia la firma visual (`_markerSig`);
  el rumbo se actualiza in-place sobre `.enc-rot` → anima con `transition .6s` en vez de saltar.
  Mockup en `docs/mockup-capa4-flecha.html`.
- **Capa 5 — ruta proyectada multi-stop (Fleet).** Para el cadete **seleccionado**, solo pedidos en
  `delivering`, ordenados por `delivery_order` (NULLS last → created_at), `routes-eta` con
  `optimize=false` (respeta orden manual, consistente con C3). Polyline encoded de Google decodificado
  (`_decodePolyline`), estilo punteado color cadete (opacity 0.6, weight 4). **Cache en memoria**
  (`_routeCache`, NO en DB — ver Deuda registrada), recálculo cada 60s o si el cadete se movió >120m.
  Se borra en deselección / delivered / cierre de panel / pedido fuera de delivering. Fallback a línea
  recta si Google no devuelve polyline. Conector recto previo se suprime para el cadete seleccionado.
- **Sprint 5.5 — orden de pedidos Caja↔Cadete.** Bug raíz: `loadOrders` (cadete) **no traía**
  `delivery_order` en el SELECT, pero `renderOrders` ordenaba por él → `undefined ?? 9999` → sort no-op,
  el orden del batch/casillero nunca se reflejaba. Fix mínimo (solo Cadete): agregar `delivery_order` al
  SELECT + desempate por `created_at`. Caja ya escribía bien (`dispatch_orders_batch` + `set_order_delivery_position`);
  el handler de Realtime ya refetcheaba+reordenaba, solo le faltaba el dato. **NO** hizo falta Migration 52
  (`delivery_order` ya existía de Sprint 2.5). Individuales (`assignStaff`, NULL) van al final — decisión
  Opción (a); si en uso real necesitan orden auto, Sprint 5.7.
- **Sprint 5.6 — cierre de turno "se cierra a las 00hs".** Bug raíz: `startOfTodayISO()` usaba
  **medianoche calendario**; `loadOrders` filtraba `created_at >= medianoche` → a las 00:00 ART los
  pedidos de la noche desaparecían de la lista. El cron (02:00 ART) y el fix C1 NO eran la causa.
  Fix: nueva `startOfOperationalDayART()` (día operativo 6 AM; si <6 AM → ayer 6 AM), reemplaza
  `startOfTodayISO` en `loadOrders` + `loadAllCadetes`. La rendición del cadete hereda el fix (usa
  `state.orders`). **Robustez extra:** cron `auto-close-noche` movido 02:00 → **03:00 ART**
  (`cron.alter_job(2, schedule := '0 6 * * *')`) como red de seguridad para cierres tardíos de finde.
  Botón "cerrar cadete X desde Caja" POSTPUESTO (redundante con los 2 cierres manuales que ya existen).
- **Fix:** `staff` Maria → **Genesis** (role moza).

### Sesión 9 jun 2026 (cont.) — Sprint 6.1: schema marketplace + login PIN-por-rol

Schema multi-tenant **aditivo** (decisión: reusar `business_config`, NO tabla `merchants`; clave
`business_id`) + fix del login. Migration `51` (aplicada vía MCP). Builds v63 + v64.

- **Schema (Migration 51, todo aditivo, sin breakage):** `business_config` += `operator_type` (enum
  restaurant_with_fleet|independent_courier), `locale`, `timezone`, `region`, `plan`, `trial_ends_at`,
  `monthly_fee_ars`, `commission_pct_per_order`, `is_active`, `zone_surcharge_paid_by`
  (customer|business). 7Tres7 = enterprise/$0/`business`/email. `business_id` (nullable, FK) en
  `orders`/`customers`/`staff`/`delivery_zones` — backfill SOLO staff/zones/vespa; **orders+customers
  quedan NULL a propósito** (backfill masivo dispara print/stats triggers → Sprint 6 fase 2). Tablas
  nuevas `interested_couriers` + `pin_recovery_tokens` (RLS service_role-only). 7Tres7 `business_id` =
  `d162fbc2-7dfc-4afb-88d0-75c491876ca5`.
- **Login PIN-por-rol (v63) + fix bug cache (v64):** encargado SIEMPRE pide PIN y **no** persiste/
  auto-restaura sesión (fix "entra con cache sin PIN"); cadete igual que antes (directo si `pin_hash`
  NULL). Fix del PIN que se revalidaba solo al reabrir pestaña (bfcache): `verifyPin` se dispara solo
  al completar el 4º dígito real + resetea `pinDraft` al éxito. **El PIN es un keypad + var JS, NO un
  `<input>`** (por eso no era autocomplete ni localStorage). Path del cadete intacto.
- **Staged para ventana supervisada** (no se deployó en vivo al mediodía): onboarding UI, email-capture
  forzado, panel Mis cadetes, UI recovery + sus edge functions.

### Sesión 9 jun 2026 (ventana supervisada) — Sprint 6.1 SUB-BLOQUE 1/2/3 (builds v65→v67)

- **Edge functions nuevas (todas `verify_jwt:false`, smokeadas):** `pin-recovery-request` (email →
  token hash + expiry 30min, genérico no-reveal, `// TODO: Resend`), `pin-recovery-complete` (valida
  token + `sha256hex(new_pin)` = mismo `hashPin` del frontend → UPDATE pin_hash), `merchant-onboard-barrios`
  (OSM Overpass → 25 barrios GP; necesita header User-Agent), `geocode-reverse` (lat/lng → formatted_address,
  cache `rev:<lat>,<lng>`; SEPARADA de la `geocode` crítica para no arriesgarla).
- **Panel "Mis cadetes" (v65, `encargado.js`):** tab `👥 Cadetes`, lista filtrada por `business_id`+role,
  agregar (tel único + hash PIN), editar (resetear/quitar PIN, desactivar), desactivados + reactivar.
- **UI recovery de PIN (v66, login):** link "¿Olvidaste tu PIN?" en step-pin SOLO para encargados +
  pantalla email (genérico no-reveal) + pantalla reset por `?pin_reset=<token>`.
- **Email-capture forzado (v67):** `enterHome` bloquea a encargados sin `staff.email` con overlay
  "Activá tu cuenta" hasta cargarlo. Nico cargó `nicohernaez22@gmail.com`.
- **Migration 58** (`chk_encargado_email`): encargados activos con teléfono deben tener email. Exime
  inactivos y sin-teléfono (Anabella, encargada placeholder sin tel) para no romper.
- **PENDIENTE (próximo build enfocado):** las 4 pantallas del **onboarding** (PARTE 1 dirección
  geocode-al-confirmar + GPS via `geocode-reverse` + mapa; PARTE 2 zonas Leaflet arrastrables; PARTE 3
  selector `zone_surcharge_paid_by`; PARTE 4 PIN generado + primer cadete + auto-login). Decisión: NO
  Google Places en vivo (sin key cliente; backlog). Solo afecta a merchants nuevos (sin usuarios reales hoy).

### 5.OLD-21may. Lo del 21 may 2026

Sesión grande, ~25 commits entre repos, build v34 → v47. Sprint 1 completo + Sprint 2 al 90%.

### 5.1 Sprint 1 — Pipeline de zonas async (cerrado, 98% cobertura)

Resuelve el problema histórico "78% de pedidos delivery sin `delivery_zone_id` cuando el cadete no abría la app". Diseño nuevo:

1. **Trigger SQL** al INSERT en `orders` encola en `geocode_queue`
2. **Edge `process-geocode-queue`** invocada por cron c/1 min llama edge `geocode`, calcula zona via `match_zone_by_coords`, escribe `delivery_lat/lng/zone_id` en orders
3. **Backfill** de 113 órdenes históricas drenado en 12 min: 110 done + 1 needs_review + 2 failed (patrones tipo "calle AVENIDA" sin nombre real — documentados en `README_vespa_learnings.md` como training data Vespa Sprint 4)
4. Cron pausado→activado controladamente con observación 14 min, smoke test 5 casos

**Migrations 20-28** + 5 edge functions deployadas + 113 órdenes recuperadas.

### 5.2 Sprint 2.1 A+B — Fix cierre nocturno

Bug reportado: "se cierra a las 12pm los turnos nocturnos". Causa raíz: el INSERT del botón "Cerrar turno" del cadete NO incluía `shift`, todos los cierres manuales quedaban con `shift=NULL`. La idempotencia del cron noche trataba cualquier `shift=NULL` del mismo día como bloqueante.

- **2.1A** (`5dc3708`): INSERT cadete ahora siempre con shift explícito ('mediodia'/'noche'/NULL solo si shiftView=='all' con confirm guard).
- **2.1B** (edge v3): `existingKey` agrega 1 key por fila (no fallback siempre `|manual`). Settlement de mediodía YA NO bloquea cron noche.
- **2.1C** pendiente: backfill de 25 settlements `shift=NULL` históricos por horario ART. Ejecuta jueves 24-may post-observación 48h.

### 5.3 Sprint 2.2 + 2.3 — UX cadete

- **Modal "Mis cierres 30d"** (`c0b8c96`): tabs mediodía/noche/todo, fila compacta con balance condicional, breakdown 💵💳📱. Solo cadete; encargado tiene su tab Histórico.
- **Copy balance condicional**: `balance > 0 → "Debe al local"` (ámbar) / `< 0 → "El local te debe"` (esmeralda) / `= 0 → "Cuadrado"`. Antes mostraba "Debe al local -$500" cuando el local debía.

### 5.4 Sprint 2.5 — Despacho batch desde Caja

El feature más grande del Sprint 2. Nico despacha N pedidos juntos (1-8) a un cadete con orden TSP optimizado por Google Routes + ETA real por parada.

Implementación bidireccional Caja+Cadete:
- **Backend**: migrations 29 (col `delivery_order`), 30 (audit `order_driver_changes`), 31 (RPC `dispatch_orders_batch` atómico con FOR UPDATE), 32 (UNIQUE PARTIAL INDEX), 33 (RPC `set_order_delivery_position` con swap). 5 smoke tests dispatch + 5 swap, todos verdes.
- **Caja UI** (commit `4a44d46`, +410 líneas): checkboxes en lista delivery confirmed/preparing, header sticky con cap 8 + warning ≥5, modal "ENVIAR JUNTOS" con orden TSP + hora absoluta de llegada por parada + dropdown cadetes 🟢/🟡/🔴 + preselección. Post-confirm: modal botones individuales "💬 Avisar a Cliente N" con ETA real específica (uno por uno para no abrir 5 tabs simultáneas). Realtime deselecciona si otro cajero despacha. Bloque "Cadete y orden" en sidebar: dropdown posición editable junto al cadete con swap automático.
- **Cadete OK** (commit `fc25e7d`): sort de `undelivered` por `delivery_order ASC`. Bump sw.js v47.

### 5.5 Sprint 3 — Sync Caja↔Cadete + audit individual (22-may, cerrado)

Bug raíz #1448/#1531: cuando Caja reasignaba un pedido de cadete A → B, A no se enteraba vía Realtime y seguía viendo la card. Causa real (después de investigación): el fix CAD-01 ya estaba en `subscribeRealtime` pero `payload.old` venía con solo PK (REPLICA IDENTITY DEFAULT).

Visión arquitectónica de Nico: **`driver_id` es fuente de verdad**, `assigned_to` es campo derivado. Multi-tenant + API pública futura exigen UUIDs estables, no nombres de cadetes mutables.

Vectores cubiertos:
- **A (Migration 34):** `ALTER TABLE orders REPLICA IDENTITY FULL` — activa CAD-01 fix existente, ahora `payload.old` trae todos los campos.
- **B (Migrations 36+37):** Trigger `trg_sync_assigned_to_from_driver` BEFORE INSERT/UPDATE estricto — RAISE EXCEPTION en escrituras inconsistentes. Backfill 16 órdenes históricas con `assigned_to` inconsistente. Sub-fix Caja: `assignStaff(orderId, staffId)` ahora usa UUID, dropdown migrado a IDs (commit `9173cee` en `7Tres7-Caja`).
- **C (Migration 35):** Trigger `trg_audit_order_driver_changes` AFTER UPDATE OF driver_id, assigned_to con `source='individual'`. Coordinación con `dispatch_orders_batch` vía GUC `cadete.skip_audit_trigger='true'` dentro del RPC.

Smokes: 7/7 verdes Migration 36, 5/5 verdes Migration 35, 4/4 verdes fix Caja.

### 5.6 Sprint 4 — Vespa MVP completo (22-may, cerrado 100% con smoke E2E real)

Agente inteligente para Skill 1 (zones/addresses). Schema 4 tablas + 13 migrations + 2 edge functions + UI tab + pipeline async + Sprint 4.1 audit Caja (ver `7Tres7-Caja/CONTEXT-PACK.md`).

**Schema (Migrations 38-50 + ALTER error_details):**
- `vespa_commandments`: 10 commandments seed (priority 80-100). `directive_type` IN ('commandment'|'tip'|'note').
- `vespa_corrections`: audit append-only de correcciones manuales del encargado. Trigger Migration 44 captura UPDATE OF delivery_zone_id/lat/lng. `corrected_by` lee GUC `cadete.current_user_id` (Migration 35) o header `x-encargado-id` (Migration 46) — Opción A canónica Supabase.
- `vespa_lessons`: 4 lessons seed (confidence 0.50) de `README_vespa_learnings.md`. Confidence asimétrica: +0.10 confirm cap 0.95, -0.20 contradict floor 0.10 (desactiva).
- `vespa_questions`: Q&A entre Vespa y encargado. CHECK answered_fields. Column `learn_processed_at` (Migration 48) audit + idempotency.
- `vespa_api_usage`: telemetría Claude API por edge function, cap mensual $8 USD. `error_details jsonb` defensivo.
- RLS Migration 42: SELECT abierto anon, INSERT/UPDATE service_role only (bypassed por edge functions).
- **Migration 49** (supseded por 50): policy UPDATE for anon con condición header `request.header.x-encargado-id`. Bug raíz: Postgres no permite GUCs con guiones en nombre → policy nunca pasaba.
- **Migration 50** (fix root cause): policy + trigger `fn_vespa_capture_corrections` reescritos para usar `current_setting('request.headers', true)::json ->> 'x-encargado-id'` — patrón canónico PostgREST. Validado via curl directo: con header → 1 row updated, sin header → 0 rows.

**Edge functions (Claude Haiku 4.5, source en `supabase/functions/vespa-*/index.ts`):**
- `vespa-ask`: genera pregunta corta argentina rioplatense + sin jerga técnica. ~$0.002/call.
- `vespa-learn` v2: clasifica respuesta (CONFIRMS / CONTRADICTS / NEW_PATTERN) vía structured output json_schema. Mutación atómica de lesson o INSERT nueva. ~$0.005/call.

**Pipeline async (Migration 48):**
- Trigger `trg_vespa_ask_on_correction_insert` AFTER INSERT vespa_corrections → pg_net call vespa-ask fire-and-forget.
- Trigger `trg_vespa_learn_on_question_answered` AFTER UPDATE OF status (pending→answered) → pg_net call vespa-learn.

**Frontend (`encargado.js` +237 líneas):**
- Tab `🐝 Vespa` con 4 sub-secciones (Mandamientos / Lecciones / Correcciones / Preguntas).
- Badge dinámico de preguntas pendientes (rojo si >0).
- Polling 30s + refresh manual.
- `dbEncargado` cliente dedicado con header `x-encargado-id=session.id` (index.html línea 1230).

**Validación:**
- Primer call vespa-ask con corrección dummy: 5/5 criterios SÍ (argentino, sin jerga, concreta, útil, 27 palabras).
- Primer call vespa-learn con respuesta dummy: NEW_PATTERN correctamente clasificado, summary generaliza "obstáculos físicos: vías, río, puentes". Fricción menor: "geocoding" en reasoning → fixed en v2 con tabla de reemplazos explícita.
- **Smoke E2E real (22-may noche):** Nico cambió zona del pedido #1736 ("arcor") desde Caja, pero `corrected_by=NULL` (Caja no tenía header). Bug RLS de vespa_questions identificado, fix inicial Migration 49 falló, root cause descubierto (GUCs con guiones inválidos), Migration 50 fix definitivo aplicado. Nico respondió pregunta sobre "Arcor": *"Es la distribuidora de golosinas, ya el cadete sabe dónde queda porque varios empleados nos piden todas las semanas al mediodía."* Vespa generó lección NEW_PATTERN excelente: *"Direcciones de negocios conocidos sin altura específica (ej. 'Arcor', 'PAMI', nombres de comercios) pueden resolverse por reconocimiento local del cadete si el lugar es destino recurrente..."* — generalizó de Arcor a categoría + citó PAMI (de un commandment) como ejemplo paralelo. Segundo cambio de zona desde Cadete OK: `corrected_by=Nico.UUID` ✅ Migration 46+50 confirmado end-to-end.

**Costo proyectado:** ~$0.10/mes (20 roundtrips × $0.007). Cap $8/mes = 80x margin.

**Lección aprendida (documentar para Sprint 6 multi-tenant + futuro):**
PostgREST expone headers HTTP como un único GUC JSON `request.headers` (plural, válido en Postgres) en lugar de GUCs por header. La intuición de leer `current_setting('request.header.<name>', true)` es **incorrecta** — Postgres prohíbe guiones en GUC names (`x-encargado-id` invalida el GUC). Patrón correcto: `current_setting('request.headers', true)::json ->> 'x-encargado-id'`. Defensive: COALESCE con `'{}'` si la GUC es NULL.

### 5.OLD Sesiones históricas

- Sesión 5 may 2026: brand Cadete OK, sprints 1-5 originales (geocoding, geofence, lookup, routes, tracking), backlog cadete 6/6, items Caja 5/7, PWA banner, auditoría visual. Build v21 → v34. Detalle en `~/.claude/projects/.../memory/cadete_session_5may_completa.md`.

---

## 6. Lo que se está puliendo / observando ahora

- **Hito 1 ✅ pasado 22-may 02:00 ART**: cron `auto-close-noche` corrió limpio, creó settlement de Manuel (shift='noche', 5 deliveries, $32.700). Sprint 2.1 A+B validados en producción real.
- **Hito 2 48h en curso**: observar que cierres manuales del cadete (Sprint 2.1A) sigan siempre con shift correcto. Cierra jueves 24-may en la mañana.
- **Hito 3 jueves 24-may**: ejecutar backfill 2.1C (25 settlements `shift=NULL` históricos → 'mediodia'/'noche' por horario ART).
- **Sprint 4 smoke E2E real ✅ exitoso 22-may noche**. Primera lección genuina generada por Vespa sobre "Arcor → negocios conocidos sin altura". Pipeline pg_net + RLS + structured output validado end-to-end. Sprint 4.1 (audit Caja) commit `4f89f5f` en `7Tres7-Caja`.
- **Sprint 2.5 en uso real**: validar que Nico usa el nuevo flujo batch al despachar y que el orden TSP funciona en operación real.

### 6.1 Deuda registrada

Items abiertos documentados para no olvidar (no urgentes, no bloqueantes):

| Deuda | Origen | Plan |
|---|---|---|
| RLS `delivery_settlements` abierta a anon SELECT (`using=true`) | Sprint 2.2 — `c0b8c96` body | Apretar a `using (driver_id::text = auth.jwt() ->> 'sub')` cuando exista auth real de cadetes. Riesgo operativo bajo hoy. |
| Telemetría `cache_hits` del edge `process-geocode-queue` muestra 0 | Sprint 1.4 — bug cosmético | Edge `geocode` devuelve `source: c.source ?? "cache"` que preserva 'google' en cache hits. Bullet en `database/README_vespa_learnings.md`. No afecta funcionamiento ni billing. |
| `delivering_at` marca despacho de operador, no inicio físico | Sprint 2.5 observación | Cuando cadete tarda en levantar, hay "ghost time" antes del delivery real. Vespa Sprint 4 va a tener que aprender de breadcrumb GPS (Capacitor Sprint 5) para tiempo real. |
| WhatsApp batch usa `wa.me` individual (1 tab por cliente) | Sprint 2.5 limitación | Edge nueva `send-whatsapp-batch` server-side via Twilio/Meta = Sprint 2.6. Sumar templates Meta aprobados + secret. |
| Color/pin marker raro en mapa Fleet | Reporte original Nico | Auditoría de código no encontró bug reproducible. Movido a Backlog UX Polish — esperando capturar caso real con cadete + pedido + timestamp para diagnosticar. |
| System prompt vespa-learn usa términos técnicos en summaries (geocoding, haversine) por las lecciones seed | Sprint 4 vespa-learn v2 | Mitigado en v2 con tabla de reemplazos explícita para `reasoning`. Si en producción se filtra a UX del usuario, escalar. |
| Pipeline async pg_net fire-and-forget | Sprint 4 Migration 48 | Si vespa-ask o vespa-learn fallan, no se reintenta automáticamente. `learn_processed_at` permite identificar questions sin learn. UI de reintento manual pendiente Sprint futuro. |
| Edge function `probe-env` deployada para diagnóstico Sprint 4 | Sprint 4 verificación API key | Limpiar antes de Sprint 5. Función trivial que solo retorna boolean `has_anthropic_key`. |
| Prompt cache Anthropic no activa con system prompt actual (<4096 tokens Haiku 4.5) | Sprint 4 vespa-ask/learn | `cache_control` marker presente forward-compat. Cuando crezcan mandamientos+lecciones, auto-activa. Costo actual ya trivial ($0.10/mo). |
| Cache de polylines de Capa 5 en memoria (`_routeCache` en `encargado.js`), NO en DB | Sprint 5 Capa 5 (9 jun) | Decisión deliberada: la ruta cambia cada 60s (no es valor estable) y escribir `orders` cada 60s dispararía `create_print_jobs_for_order` + `trigger_update_customer_stats` (print jobs espurios). Solo Nico ve la vista → memoria alcanza; F5 recomputa en ~1s. Si en futuro se necesita **tracking público del cliente** (link sin login con la ruta), recién ahí considerar: (1) `ALTER TABLE orders ADD COLUMN delivery_polyline text NULL`; (2) patchear `create_print_jobs_for_order` con `WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.delivery_zone_id IS DISTINCT FROM NEW.delivery_zone_id)`; (3) patchear `trigger_update_customer_stats` con guard similar; (4) todo en una migration dedicada atómica. |
| `delivery_locations` sin `business_id` | Sprint 5.8 / Sprint 6 fase 2 | Hoy single-tenant, no bloqueante. El POST nativo inserta sin `business_id`. Cuando se onboardee el primer merchant nuevo, decidir: ¿filtrar el tracking por business o mantenerlo global? Si se filtra → agregar columna + sumarla al `locationTemplate` del POST nativo. |
| `battery_level` type mismatch en el POST nativo | Sprint 5.8 | Se omite hoy (Transistorsoft manda `battery.level` float 0-1; la columna es `integer`). Para alertar batería <20% en turno: Opción A `ALTER COLUMN battery_level TYPE numeric(3,2)`; Opción B multiplicar ×100 en el template (más simple, queda integer 0-100). |
| Instrumentación `gps_debug` activa | Sprint 5.8 | Tabla `gps_debug` + `_gpsDebug` en index.html siguen vivos (sirven para validar el motor nuevo en la calle). Limpiar (tabla + función + llamadas) cuando Transistorsoft quede confirmado = limpieza Sprint 5.9. |
| J7 Prime descartado para Anabella permanente | Sprint 5.8 (15-jun) | Hardware viejo (2016, Android 8.1 al límite + USB que no enumera + crash al abrir). El patrón Anabella sigue válido, solo cambia el hardware: Nico evaluará comprar un Android usado moderno (~$30-60k ARS) o usar otro disponible. |

---

## 7. Lo que falta hacer

### 7.1 Sprint 2 cierre (esta semana)

- **Sprint 2.1C** — Backfill 25 settlements `shift=NULL` históricos a 'mediodia'/'noche' por horario ART (22 clasificables auto, 3 ambiguos manual). Jueves 24-may post Hito 1+2.

### 7.2 Sprint 2.6 (backlog)

- Edge `send-whatsapp-batch` server-side con Twilio/Meta + templates aprobados. Reemplaza el clickeo manual de N tabs `wa.me` del post-dispatch.

### 7.3 Sprint 3 — ✅ DONE (ver 5.5)

Cerrado el 22-may. Migrations 34-37 + fix Caja (`assignStaff` usa UUID).

### 7.4 Sprint 4 — Vespa MVP ✅ DONE (ver 5.6)

Cerrado el 22-may. Schema + RLS + seed + triggers async + edge functions + UI tab. Smoke E2E real pendiente con Nico.

### 7.5 Sprint 5 — Capacitor + GPS background (viernes/sábado 25-26 may)

**Task 0 (antes de Capacitor): bump consolidado sw.js + build-id.**
Hoy 22-may acumulamos cambios en encargado.js (Sprint 4 UI + Sprint 4.1 showToast feedback) sin bumpear el CACHE/build-id. Decisión: F5 directo de Nico durante el día evita el ciclo de invalidación del SW para 1 usuario. Al arrancar Sprint 5 hacer:
- sw.js: `CACHE = '737-cadete-v48'` → `'737-cadete-v49'` (o lo que corresponda)
- index.html: `build-id 2026-05-22-v48` → `2026-05-XX-v49`
- Reason: cualquier cadete que abra la app después de hoy va a tener cache stale si no bumpeamos. F5 funciona pero no es garantía. Bumpear es la solución limpia.

Para resolver:
- Auto-entregado por geofence (50/150m) que hoy no se dispara solo (watchPosition muere en background)
- Tracking moto en tiempo real en mapa encargado
- Stack: Capacitor 5+ wrap + `@capacitor/geolocation` + `leaflet-offline` + tiles cacheados GP. Distribución APK por WhatsApp / TestFlight iOS.

### 7.6 Multi-tenant

Cuando se necesite generalizar a otros restaurantes: `merchants` table + `merchant_id` en orders/staff/zones/etc + lógica condicional brand assets.

### 7.7 Política de PIN diferenciada por rol (backlog, prioridad media)

Hoy el login flow chequea `pin_hash IS NULL` → login directo. La política definitiva acordada con Nico:

- **Cadetes** (`role='cadete'`): NO requieren PIN. Login solo con teléfono. Info no sensible (sus propios pedidos).
- **Encargados** (`role='encargado'` o `'encargada'`): SÍ requieren PIN obligatorio. Acceden a audit, settlements, Vespa, datos financieros.

Implementar:
1. **Login flow**: detecta `role` del staff lookup por teléfono. Si `role='cadete'`, skip PIN entry, login directo (incluso si `pin_hash IS NOT NULL` — el PIN del cadete queda ignorado). Si `role IN ('encargado','encargada')`, requiere PIN obligatorio (incluso si `pin_hash IS NULL` → bloquear con mensaje "PIN no configurado, contactá soporte").
2. **UI**: ocultar input de PIN cuando se reconoce teléfono de cadete. Mostrar solo cuando es encargado.
3. **Migración de datos**: chequear que todos los cadetes activos tengan `pin_hash NULL` (consistente con la política). Si alguno tiene PIN viejo, decidir si limpiarlo.
4. **Seguridad**: validar que el código del backend (RLS, edge functions) NO depende del PIN para identificar al usuario, solo para autenticar.
5. **Recovery flow**: si encargado olvida PIN, ¿cómo se resetea? (probable: query SQL manual ad-hoc por ahora, UI de reset en sprint futuro).

**Estimado:** 2-3h con tests.
**Prioridad:** media. No bloquea producción. Vale tener antes de Sprint 6 (multi-tenant) para mostrar el producto a otros merchants.
**Estado actual:** Nico tiene PIN '1980' cargado manualmente (22-may) — encargado único, sin política activa todavía.

### 7.8 Otras features pendientes

- Foto de entrega (campo `delivery_photo_url` ya existe)
- Crear barrios en Editor (hoy 0 barrios)
- WhatsApp al cliente vía Lucy/n8n estados intermedios
- Tracking público para cliente (link "seguí tu pedido") — pendiente decisión

---

## 8. Reglas operativas

- **Push directo a `main`** en repos del ecosistema 7Tres7. NO branches feature/PRs salvo pedido explícito.
- **Bumpear sw.js CACHE + index.html build-id** en cada deploy.
- **No abreviar** ciudades ni bancos.
- **Nunca `void X(...)`** antes de `redirect()` en Next.js.
- **Estilo de respuesta**: conciso, sin filler. No emojis salvo que el usuario los pida.
- **Trabajar en español**.
- **Modo iterativo paso-a-paso para DB producción**: mostrar SQL → confirmar → aplicar. Smoke test obligatorio antes de tocar UI.
- **Scripts DML en `database/scripts/`** separados de `database/migrations/` (las migrations son schema reproducible; los scripts son one-shot).

---

## 9. Stack del ecosistema

| Producto | Repo / Deploy | Rol |
|---|---|---|
| **Cadete OK** (este) | `NicoHernaez/737-CADETE` → `737-cadete.vercel.app` | Delivery |
| **7Tres7 Caja** | `NicoHernaez/7Tres7-Caja` → `7-tres7-caja.vercel.app` | Panel cajero (Sprint 2.5 vive aquí también) |
| **7Tres7 Online** | `NicoHernaez/7Tres7-Online` → `7tres7.com` | Menú cliente / cajero telefónico |
| **7Tres7 Mozo** | `NicoHernaez/7Tres7-Mozo` | App mozos del salón |
| **7Tres7 Admin** | `NicoHernaez/7Tres7-Admin` | Panel admin |
| **Print Server** | `NicoHernaez/7Tres7-Proyecto/7tres7-print-server` | Impresión ESC/POS multi-PC |
| **6to Sentido** | `NicoHernaez/6to.Sentido` | SaaS contenido |
| **Brigada AI** | `NicoHernaez/737-Gestion-Admin.BrigadaAI` | Sistema operativo restaurantes con agentes IA |

Todos los productos 7Tres7 comparten el mismo Supabase `yfdustfjfmifvgybwinr`. Cualquier cambio a `customers`, `orders`, `staff`, `delivery_zones`, etc impacta a múltiples apps.

---

## 10. Visión del producto + roadmap marketplace (Sprint 6+)

### 10.1 Modelo de tenancy (decisión arquitectónica 9-jun)
**`business_config` es la tabla de merchants/tenants** del ecosistema (la usan Online/Caja/Brigada
AI). NO se creó tabla `merchants`. Clave canónica = **`business_id`**. Internamente se dice
"business"; "merchant" solo para marketing externo. `business_config.operator_type` (enum) soporta 2
modelos **desde el día uno sin refactor**:
- **`restaurant_with_fleet`** (ACTIVO): dueño de local + flota propia (caso 7Tres7). SaaS B2B.
- **`independent_courier`** (POSTERGADO a Sprint 10+): el cadete es el operador central, los locales
  chicos son sus clientes. Ver `docs/SPRINT-10-CADETE-MARKETPLACE-VISION.md` (visión + economía +
  datos de mercado + preguntas estratégicas). Decisión: enfoque en SaaS (ingresos día uno), posponer
  marketplace hasta 20+ merchants rentables (falta de capital para sostener 18-24 meses sin ingresos).

### 10.2 Roadmap (deuda registrada con plan)

| Sprint | Qué | Estado / plan |
|---|---|---|
| **6 fase 2** | Aislamiento tenant cross-app | **Pre-requisito:** las 7 apps setean `business_id` en sus INSERTs. Luego, en madrugada (local cerrado): backfill `orders`/`customers.business_id` con `SET LOCAL session_replication_role='replica'` (evita tormenta print/stats/events) → `NOT NULL` en `business_id` → RLS por header `x-business-id` (patrón PostgREST `request.headers`) → smoke cross-app. ~3-4h supervisado. |
| **6.5** | Historial del cadete empleado | Vista mobile-first: sus entregas por día/turno/rango (viajes vs extras, total bruto, efectivo a rendir, balance). Solo sus datos (RLS `driver_id`=sesión), sin ver otros cadetes/clientes/agregados. Sin export ni ranking en MVP. Mockup `docs/mockup-cadete-historial.html` previo. ~4-5h. Prioridad media (después de validar Sprint 5 + bugs Caja). |
| **6.6** | "Perfil del negocio" editable | Sección en encargado.js, 5 tabs (Info / Zonas mapa-arrastrable / Precios y comisiones / Cadetes / Avanzado). Edita `business_config` con audit en tabla nueva `business_config_changes`. Mockup `docs/mockup-perfil-negocio.html`. |
| **6.7** | Caja/Online/Print respetan `zone_surcharge_paid_by` | Si `customer`: `delivery_fee = base + zone_surcharge` (cliente paga). Si `business`: cliente paga solo base, el bonus de zona al cadete sale de la caja del local (modelo 7Tres7 actual). Toca Caja (cálculo), Online (muestra), Cadete (settlement), Print (desglose). Cross-app + smoke. |

### 10.3 Mejoras de onboarding planificadas (ventana supervisada, junto al onboarding base)
- **PARTE 1 — Dirección híbrida:** Google Places Autocomplete (país=AR) como primario + botón "📍 Usar
  mi ubicación actual" (`getCurrentPosition` + **reverse geocoding** — extender edge `geocode` con
  `{lat,lng,reverse:true}`, cache key `rev:<lat>,<lng>`) + mapa de confirmación con marker.
- **PARTE 2 — Zonas arrastrables:** mapa Leaflet con 5 círculos concéntricos editables por drag del
  handle del borde (label de metros en vivo), en vez de inputs numéricos. Gris(z0)→verde(z1)→
  amarillo/rojo(z2-4). Mockup `docs/mockup-onboarding-zonas.html`. INSERT en `delivery_zones` al
  confirmar.
- **PARTE 3 — Selector "¿quién paga el recargo de zona?":** cliente (default) / mi local. Persiste en
  `business_config.zone_surcharge_paid_by` (columna ya creada en Migration 51). Impacto operativo =
  Sprint 6.7.

### 10.4 Investigación pendiente — pricing en ciudades grandes (Sprint 7+)
El modelo de anillos+base $3.500 es para General Pico. CABA/GBA necesitan tarifa por km + modifiers
por horario/vehículo. Caso a relevar: tío de Nico (cadete en auto, Berazategui). Detalle completo en
`docs/SPRINT-10-CADETE-MARKETPLACE-VISION.md` §4. **BLOQUEANTE** para onboarding CABA/GBA, no para interior.

### 10.5 Vespa locale-aware (preparación lista, deploy diferido a Sprint 7+)
Diseño completo y validado, deploy diferido por seguridad:
- Función `localeDirective(locale)` que devuelve `''` para `'es-AR'` (→ system prompt **byte-idéntico**
  al actual) y, para locales no-AR, **anexa** un override de dialecto al system prompt.
- Diccionario `localeInstructions` con es-AR / es-UY / es-MX / es-ES / pt-BR.
- Cambio quirúrgico: ~5 líneas en cada una de `vespa-ask`, `vespa-learn`, `vespa-resolve` (leer
  `business_config.locale` + concatenar el directive).
- **Deploy diferido:** las 3 edge functions son grandes y operativas; el deploy reemplaza el archivo
  completo → reenviar verbatim = riesgo de typo que tira Vespa en prod, **para cero beneficio hoy**
  (solo existe 7Tres7 = es-AR). **Trigger para activar:** primer merchant con `locale != 'es-AR'`.
  Estimado 30-60 min con foco. NO bloqueante.

### 10.6 Sprint 6 fase 1 — estado real (cierre 9-jun) + próximo build

| Componente | Estado |
|---|---|
| Schema marketplace (`business_config`+`business_id`, Migrations 51/58) | ✅ 100% (aditivo, sin breakage) |
| Backend infra (edges recovery x2 + OSM + geocode-reverse) | ✅ 100% (smokeadas) |
| Login PIN-por-rol + fix cache (v63/v64) | ✅ 100% |
| Panel "Mis cadetes" (v65) | ✅ 100% |
| UI recovery de PIN (v66) | ✅ 100% (falta solo Resend API key para envío real) |
| Email-capture forzado (v67) | ✅ 100% (Nico cargó su email) |
| **Onboarding 4 pantallas** | ⏳ **0% deployado.** Mockups aprobados + decisiones técnicas registradas |

**Onboarding — decisiones técnicas ya cerradas (para el build dedicado):**
- PARTE 1 dirección: **Opción 1 (geocode al confirmar)** — input texto + `geocode` (texto→latlng) +
  botón GPS via `geocode-reverse` + mapa de confirmación Leaflet. NO Google Places en vivo (sin key
  cliente; backlog: "Places Autocomplete en vivo" cuando haya fricción real de merchants).
- PARTE 2: 5 círculos Leaflet concéntricos arrastrables (handle en borde, label metros en vivo,
  min 200m / max 10000m, zona N+1 > zona N). PARTE 3: selector `zone_surcharge_paid_by` (radio,
  default 'customer'). Pantalla 4: PIN 4-díg autogenerado mostrado 1 vez + primer cadete + auto-login.
- Crea fila `business_config` (operator_type='restaurant_with_fleet', plan='trial', trial_ends_at=+30d)
  + 5 `delivery_zones` + `staff` encargado con `business_id`.

**Próximo build dedicado (estimado 1.5-2.5h):** onboarding 4 pantallas completo → smoke con Nico
simulando merchant nuevo → CLEANUP del business de test (DELETE zones+staff+business_config) → bump
v68 + commit. **Trigger:** Nico con 1-2h y cabeza fresca, idealmente fuera de horario operativo (riesgo
cero porque solo se dispara con teléfonos no registrados, pero mejor por enfoque). Con esto Sprint 6.1
queda al 100%.

---

## Sesión 2026-07-02 — FASE 0 ETAPA 1 EJECUTADA (decisión de tenant + cimiento multi-tenant)

**Fuente de verdad del detalle: `docs/SESION-CIERRE-2026-07-01.md` § ADDENDUM 2026-07-02** (incluye el runbook de la ventana 3-jul). Resumen ejecutivo:

- **Decisión de tenant (Nico): A→D POR ETAPAS con gate explícito entre etapas** (roadmap §F0). Etapa 1 = business_id + backfill + RLS SHADOW (loguea, NO bloquea — filosofía notify_only).
- **Migs 81-86 APLICADAS y verificadas**: `business_id` nullable+FK en 7 tablas (settlements/locations/print_jobs/dining_tables/dining_sections/printers + los 557 NULL de `vespa_corrections.merchant_id`) · backfill → `d162fbc2` (0 NULLs) · estampado fail-soft BEFORE INSERT (deriva de `staff.business_id` del driver / `orders.business_id`; singleton+WARNING solo layout) · **RLS shadow** (`rls_shadow_daily_counts` sin_claim masivo + `rls_shadow_violations` forense mismatch, view `v_rls_shadow_daily`, cleanup 30d) · **telemetría métrica Q2 v2** (mig 86: exit_dist = primer fix post-exit_at; la v1 estaba ROTA — muestreaba al momento del sweep) + cron re-armado hasta 10-jul.
- **Headers `x-app` + `x-business-id`** (observabilidad shadow, claim de sesión SIN hardcodeo): **Cadete v99 EN PROD** · Caja en branch `f0/headers-caja` (repo 7Tres7-Caja) · edge ingest-location en branch `f0/ingest-location-headers` — ambos gated a la **ventana 3-jul 09-11 ART con dales dados** (cadena: ingest → Caja → mig 87, una pieza a la vez, freno ante rareza).
- **Mig 87** (limpieza vespa: 850 origin + 96 ruido zones, backup+rollback) escrita, re-validada, gate bloqueante en verde — se aplica en la ventana.
- **Cron mediodía**: el job viejo JAMÁS creó un cierre (ventana terminaba 12:00 ART, antes del almuerzo; borrado ~10-may). $998k diurnos sin cierre en 35d → **conciliación con Manuel RESUELTA por Nico en el mundo real, sin backfill**. Dry-run real 3-jul 15:33 vía rutina cloud `trig_01UvADB6dnWdkWPAG6PfiKX4` → si coincide, `cron.schedule` 15:30 ART pre-autorizado.
- **Gates vivos**: graduación notify_only = **lectura telemetría v2 el 10-jul** (preview noche 1/2-jul, primera noche J7: **73% cobertura, 0 misfires** 🟢, dudosos = huecos GPS afueras) · licencia Transistorsoft = **applicationId sin decidir** (`com.cadeteok.app` vs `com.brigadaai.cadeteok`; actual `com.sietetres7.cadete` NO sirve para el APK único — no comprar antes de renombrar) · **detector pin sospechoso APROBADO, no construido** (`docs/DETECTOR-PIN-SOSPECHOSO.md`, umbral parametrizable en `business_config.pin_detector`, gate = quíntuple 3-jul verde) · pin real post-fix sigue abierto (lo del 1-jul fue editar-dirección con build v95 cacheada — falta drag real con v99).
- Migs 79/80 **validadas con datos reales** (ediciones de Nico del 1-jul: address_format + coords_effect correctos). J7/cuenta única **CERRADO**.

---

## Nota 5-jul-2026 (madrugada) — reinstalaciones v109 EXITOSAS + Fernando volvió

- Nico reinstaló la app en los teléfonos de AMBOS cadetes la noche del 4-jul: **Manuel y Fernando reportan build v109** (gps_debug: Fernando 4-jul 23:21, Manuel 5-jul 00:32). El gap v95-en-calle vs v109-en-repo quedó CERRADO. `device_checks` sigue en 0 (reinstalación directa, sin pasar por el wizard).
- **Fernando volvió** tras 6 días ausente (última entrega previa 28-jun): 10 entregas la noche del 4-jul, señal GPS muy superior post-reinstalación (238 puntos en la noche vs ~145/día que venía mandando).
- Manuel: 13 entregas; su reinstalación fue sobre el final del servicio (~23:14) → **la noche del 5-jul es su primera jornada completa con v109: verificar si desaparecen los `aviso_sin_confirmar`** (12 en la ventana del 4-jul, mayoría pre-reinstalación).
- Cron mediodía DEBUTÓ verde el 4-jul 15:30 (cierre de Manuel: 3 entregas $78.700 todo MP, cuentas exactas contra pedidos). Caso "efectivo+mediodía" aún no visto en prod.
- Del análisis nocturno 4-jul (perfiles 30 días + salud): gate 10-jul en modo sombra con cobertura 61-73% y 7 casos de "sistema habría marcado antes" a juzgar · **batch TSP: 0 usos en 30 días** (377 asignaciones individuales — repensar/simplificar) · **13 pedidos TEST de $1 del 3-jul ensucian métricas** (marcar/limpiar de día) · headers multi-tenant faltan en Mozo/Admin/Online (Caja ya limpia: 0 sin claim el 4-jul).

---

**Fin del context pack.** Archivos canónicos para info más detallada:

- `737-CADETE/CLAUDE.md` (instrucciones específicas del proyecto)
- `737-CADETE/database/` (migrations 19-33 numeradas)
- `737-CADETE/database/README_vespa_learnings.md` (training data Vespa + TODOs Sprint 2 final)
- `737-CADETE/assets/brand/README.md` (uso de cada asset)
- `~/.claude/projects/C--Users-Nico/memory/cadete_session_5may_completa.md` (sesión 5 may histórica)
- `~/.claude/projects/C--Users-Nico/memory/7tres7_impresoras_playbook.md` (sistema de impresión)
