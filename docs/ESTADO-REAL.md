# ESTADO-REAL.md — Inventario de reconciliación (28-jul-2026)

## Tramo 17-dic-2026 — v230, v231, migs 00172 y 00173

- **v230 «Ubicar PIN»** (despacho): se sigue exigiendo en entregados, rendición en vivo y turnos cerrados. Mig **00172** aplicada: ubicar después del cierre suma el extra y corrige el saldo del cadete. Arnés `test-harness-ubicar-pin.mjs` 12/12.
- **v231 «Estoy afuera»** (app, despacho, seguimiento v6) + Caja v47.48 + mig **00173**. ✅ ENCENDIDO en 7Tres7 el 17-dic 14:39 (migs 00173-00175; exige sesión firmada): se enciende por comercio o por persona en `estoy_afuera_config`. El cadete toca, el local manda el WhatsApp desde el teléfono del negocio, el cliente lo ve en su enlace. Con la función activa se van los 💬 al cliente. Arnés `test-harness-estoy-afuera.mjs` 24/24 (las cuatro pantallas).
- Pendientes: en la tabla de abajo.

## 📌 PENDIENTES (sección ÚNICA — regla Nico 14-ago: todo ítem anotado en sesión entra acá con [qué | quién | gatillo]; ningún cierre de sesión está completo sin barrer esta lista; lo que no está acá NO EXISTE)

> Barrido inicial 14-ago sobre las sesiones 12-13-14 ago. 🔥 = huérfano al momento del barrido (gatillo asignado recién ahora).

| Qué | Quién lo pidió | Gatillo o fecha |
|---|---|---|
| «Estoy afuera»: primer uso real en la calle + captura de la franja en Caja/despacho | Nico | primer pedido con delivery |
| «Abortar viaje»: 4 definiciones (¿se reasignan todos los pedidos?, ¿a quién se le paga si ya retiró?, reasignación manual con alerta a los 3 min, teléfonos 911/local). Sin código | Nico | cuando responda |
| Aviso urgente de Manuel: la repetición está apagada en `driver_alert_repeat_off` desde el 1-oct (se caía la app en el J7); reactivar y probar con la app cerrada | Nico + Claude | con el teléfono de Manuel al lado |
| Ana/Nico: volver a iniciar sesión y probar un aviso urgente | Nico | cuando abra la app |
| Ubicar #11409, #11453, #11462 y #11472 con «Ubicar PIN» + captura en producción | Nico | cuando entre a la Rendición |
| ✅ **Capturas de Nico RECIBIDAS 14-dic** (10 capturas, despacho v221–v229: ⚙️ Ajustes, 🧭 Avanzado ×3 + PIN, 🧠 Vespa ×5) → pestañas nuevas CERRADAS | Regla Nico | — |
| ✅ **26 pedidos entregados sin zona → LAUDO Nico 14-dic: quedan como están** (no se corrige pin, zona ni plata). A futuro: **v229** chip rojo «📍 sin ubicación — poné el pin» en el despacho · **Caja v47.41** franja roja cuando Google no ubica · **process-geocode-queue v17 + mig 00168** reusa el pin a mano del mismo cliente (misma calle y número) · **213 pines a mano viejos** grabados como ubicación fija en `geocode_cache` (manual_pin). Puntos naranjas dentro del anillo verde (zona ≠ distancia): sigue para mirar | Claude 13-dic, laudo Nico 14-dic | 👁 próximo servicio: contar pedidos ubicados por pin conocido |
| ⏳ **Verificar `routes-eta` v21 con Google respondiendo** (v18 cache compartido + freno de cupo, mig 00166 · v19 freno de 30 min SOLO con cupo diario agotado, otro rechazo 60 s · v20 límite 40/min por conexión y 120/min total, mig 00167 · v21 contador en memoria si la base no responde). **Bloqueado: desde el 14-dic 06:25 Google responde 403 en rutas/geocoder/snap — Nico: «google no lo estoy pagando»** → las rutas salen en línea recta con ETA estimado. Falta ver `source:google` + 2ª igual con `cached:true` y comparar rechazos vs 518 del 13-dic. Rollback = redeploy v17 | Claude 14-dic | Cuando Nico pague Google Cloud |
| 🏷 **v206 MANIFIESTO DE VERSIÓN (rama `feat/manifiesto-version`, SIN publicar)**: `version.json` = fuente única (web/sw/despacho v206, APK actual 1.3 + mínimo 1.3, web mínimo v203, esquema = mig 149) · `tools/bump-version.mjs` propaga a build-id/sw.js · `test-harness-manifiesto.mjs` falla si divergen (incl. build.gradle, /apk, migración, capacitor.config). La app manda `info.apk` en gps_debug (huella de plugins: push ⇒ 1.3; el próximo APK lo dice por UA `CadeteOKAPK/x.y`). Despacho: chip ⬆️ en Equipo + aviso en el Mapa (roster de hoy) si el cadete está bajo el mínimo — SOLO aviso, nunca bloquea; valores de gps_debug escapados. Límite: gps_debug es anon → un tercero puede tapar/inventar el aviso (es informativo). Laudar mínimos con Nico antes de publicar | Pedido Nico 8-oct | Publicar después de v204/v205; próximo rebuild del APK = subir `apk.actual` + build.gradle juntos |
| ✅ **PUBLICADA 1/2-oct (app v194→v196, despacho v195, migs 00099/00104/00105 — registro 6-oct, ver "Tramo 16-sep → 6-oct" al final)**. Texto original: 🚨 **ALERTA URGENTE al cadete v2 (rama `feat/alerta-urgente`, SIN publicar en ese momento) — rediseño por LAUDO de Nico 30-sep noche:** NO pantalla que tape. App **v193**: tecla fija abajo "🚨 URGENTE DEL LOCAL · N" que TITILA, suena+vibra al LLEGAR cada alerta (recordatorio corto c/60 s si queda alguna sin ver); tocarla abre una HOJA desde abajo (≤72%) con los mensajes del día, cada uno con SU "✓ VISTO"; cerrar (×, afuera, tecla ATRÁS) deja pedido/scroll/card/navegación exactamente donde estaban (la hoja no re-renderiza nada). Visto ≠ resuelto: al ver todo la tecla deja de titilar pero queda ("Mensajes del local · N"). Sin señal: el VISTO se encola con su hora y se manda al volver (RPC acota `seen_at`, guarda `seen_ack_at`). Realtime se re-suscribe solo (CHANNEL_ERROR/TIMED_OUT/CLOSED → backoff) y al volver re-lee sin duplicar; también poll 30 s, vuelta al frente, `online`, push. Tecla/hoja por encima de los banners de instalar (z 99999). Minimapa sin animaciones (race `_leaflet_pos` cazada por el arnés). Despacho **v193** (`despacho-alerta-urgente-estados-…-v193`; upstream ya usó -v192): panel "🚨 Alertas de hoy" POR CADETE con cada mensaje: "⏳ sin ver" / "👁 visto HH:MM" (+"avisó HH:MM (sin señal)", "desde el aviso", "encargado") y **"📵 no recibido por push · motivo"** (sin dispositivo / sin configurar / falló) o "sin confirmación de push" si queda queued >90 s; chip en la card. Edge **push-notify v3.1** (archivo): veredicto por destinatario en `driver_alerts.push_status` (sent/not_delivered/skipped) + `push_result.reason` + `push_at`. Mig **00099 v2** (Brigada, PREPARADA, re-aplicada en sombra): sin `resolved_at`; `push_status`/`push_at`/`seen_ack_at`; trigger escribe queued+request_id o error; `driver_alert_ack(..., p_seen_at)`. Pruebas: arnés Playwright 31/31 (iPhone 13 + desktop, Realtime falso con caída/vuelta, red cortada) + REST real en sombra 13/13 (staff ZZTEST, residuo cero). Hoy en prod: `FCM_SERVICE_ACCOUNT` existe (nombre verificado); tokens FCM activos solo Manuel y Fernando; Ana/Nico sin token → sus alertas saldrán "no recibido por push (sin dispositivo)". Informe: `scratchpad/agente-alerta2/INFORME-ALERTA-URGENTE-V2.md`. Orden de publicación: **edge v3.1 → mig 00099 (lunes o 02-10 h) → web app v193 + despacho v193 + sw v193 juntos → prueba real** (el trigger apunta al edge de prod: edge primero). Panel Fleet sin botón (solo despacho). | Agente 30-sep (laudo Nico) | dale de Nico sobre capturas v2 |
| 🔴 **Seguridad P1 (auditoría 6-oct, INFERIDO del código):** `auto-close-shifts` sin auth · `fn_autodeliver_eval_order`/`fn_autodeliver_sweep` ejecutables por anon (el eval acepta `p_cfg_override`) · `ingest-location` solo valida el UUID del cadete · 16 RPCs definer de Cadete sin guard · proxies de Google sin tope | Hoja de ruta Nico/Claude/ChatGPT 6-oct | Etapa 1, ítem por ítem con dale |
| 🟡 Cron `autodeliver-telemetry-daily` zombie (RETURN desde el 10-jul) · `delivery_locations.active_order_ids` 0 % poblado · trazado del día con `LIMIT 1000` (INFERIDO: corta la noche) | Auditoría 6-oct | Fuera de la tanda actual (telemetría) / Etapa 3 (active_order_ids) |
| 🔐 **Cadete v191 / despacho v86 / entrar v12 / intake-form v26 EN LOCAL (rama `feat/pin-por-rpc`, sin push)** — mig 00093 (Brigada): `staff.pin_hash` deja de ser legible por anon (panel y despacho muestran "con PIN" por la columna generada `pin_hash_configurado`; escribir `pin_hash` sigue igual) y `recover_intake_key` ROTA la clave de carga en cada recuperación (ya no se guarda en claro): entrar avisa, despacho muestra toast, intake-form explica el `api_key_invalid`. Publicar junto con Caja v48/Admin/Mozo v2.0.15 — mig PARTE A → deploy → PARTE B. Después: resetear los 4 PIN de cadete desde el despacho (estuvieron expuestos como sha256 sin sal). Informe: scratchpad `agente-pin/INFORME-PIN-RPC-Y-API-KEY.md` | Informe de credenciales 30-sep (agente) | Laudo de Nico → ventana sin servicio |
| 🔥 Botón único de pactados en la APP CADETE (hermana del frente 3; hoy la app sigue con chips 5/15/30/45 en pactados) | Regla laudada Nico 14-ago | Próxima obra de app cadete (proponer con mockup) |
| ~~Emojis del cierre mangleados por el redirect de WhatsApp~~ → ✅ **MUERTO 14-ago (app v182 + despacho v67, dale Nico)**: formato §6-ter a dingbats de texto (· » + → = ✓ ×) en las DOS fábricas (`_cierreTexto`/`_bloqueRendicion`/`shareCierreHistorial` de la app y `cierreTextoWA` del Pozo). E2E ZZTEST GP: el wa.me pre-fix tenía 12× `%EF%BF%BD`; el post-fix CERO — la página de WhatsApp previsualiza el mensaje limpio ("CIERRE DE TURNO — vie 14-08 · » El local · Efectivo (1): $8.500 → TE RINDO $4.500"). Captura `zz-v182-wame-limpio.png`. Residuo cero. | — | — |
| ~~Share del cierre desde la APP del cadete~~ → ✅ **MUERTO CON EVIDENCIA 14-ago**: E2E browser ZZTEST GP (3 entregas, 2 contrapartes, tarifa $4.000). (1) TEXTO íntegro y matemática verificada línea por línea: por contraparte "Viajes (N×$4.000)" + extras por zona + "Cobrado: 💵 Efectivo (1) $12.000 · 📱 MercadoPago (1) $6.000" + "➡️ TE RINDO $3.000 (efectivo − lo mío — MP/transf. no pasan por mí)" + TOTALES suma-de-cuentas $13.000/$26.500/$7.500 ✓✓. (2) DESTINO: "Cierre completo" → `wa.me/?text=` SIN destinatario (el cadete ELIGE el chat); por contraparte con teléfono aprendido en origins_meta → chat DIRECTO (`wa.me/5492999555444` capturado); + "Otras apps…" (navigator.share). Modal de elección solo con 2+ contrapartes. Capturas `zz-cierre-mi-turno.png` / `zz-cierre-modal-elegir.png`. Residuo cero (orders 3/staff 1/gps 4 borrados, origins_meta restaurado a {}). Confirmación física opcional: Manuel esta noche. | — | — |
| 👁 OBSERVAR el flujo de aceptación con negocios que confirman DESDE Cadete OK (tenants `intake_acceptance_mode='required'`): Nico quiere ver qué pasa en la práctica cuando se conecten — la card [5'][15'][30'][45'] del despacho/app quedó gateada por flag (v82/v184) y en 'required' sigue completa; falta verla con un negocio real | Nico 16-ago (dale 2) | Primer tenant 'required' activo con pedidos reales |
| 🌐 Mapa 3D MapLibre GL (WebGL, sin API key): migrar el motor del tab Mapa de Leaflet a MapLibre para la vista INCLINADA 3D real — interés declarado de Nico: **vista al público / publicitar la app** (demo espectacular, no urgencia operativa). Referencia viva: https://raw.githack.com/NicoHernaez/gemini-playground/main/index.html (repo aislado gemini-playground). Obra grande: rehacer markers/rutas/anillos/barrios sobre el motor nuevo | Nico 16-ago | Futuro — proponer cuando se arme la cara pública/marketing de Cadete OK (spec §NORTE SaaS); NO antes del asentamiento del look aurora |
| ~~Fase 2 del Mapa: arrastrar pines para corregirlos~~ → ✅ **CONSTRUIDA 16-ago (despacho v83 + migs 142-143, dale directo de Nico "lo quiero solucionado ahora")**: pines de activos Y entregados draggable → confirm con distancia → RPC `correct_delivery_pin` v2 (vía `dbAudit()` con x-encargado-id) → edge `geocode set_manual`. E2E prod browser ZZTEST grupo-pico (residuo cero): render+draggable ✓ · RPC+trigger recalculó a la Zona 2 DEL TENANT ✓ · cache aprendió `manual_pin` ✓ · `corrected_by` auditado con staff real ✓ · captura `screenshots/e2e-pin-drag-despacho-v83.png`. **Queda de la Fase 2: sugerencia de zona Vespa en el detalle** (sin dale) | Nico 16-ago | ⏳ captura de pantalla de NICO (tenant 7Tres7 real) + Vespa-en-detalle con dale |
| ~~Regla de plata MUDA (causa #5748)~~ → ✅ **MUERTA 16-ago (mig 142 + Caja v34 + despacho v83)**: RPC v2 devuelve `zone_frozen` → toast ruidoso en despacho; Caja relee el row post-triggers y avisa si la zona no tomó (y el estado local muestra la verdad de la DB); el trigger además `RAISE WARNING` al congelar. E2E SQL: frozen_flag=true con settlement ✓ | — | — |
| ~~auto-close-mediodia liquida pedidos en calle~~ → **LAUDO Nico 16-ago: correr el cron más tarde** — ✅ movido de 15:30 a 16:30 ART (`30 19 * * *` UTC, verificado en cron.job). La clase (liquidar in-flight) queda ABIERTA por decisión — si reincide, re-plantear excluir no-entregados | Nico 16-ago | Vigilar próximos mediodías |
| ~~#5748: los $500 de Manuel~~ → ✅ **SALDADO A MANO 18-ago** (confirmado por Nico; la DB no se tocó, settlement `5d47daff` intacto) | Nico 16-ago | — |
| 🔴 **CORRECCIÓN DE CALENDARIO (8-sep):** 7Tres7 ABRE los martes desde hace 2 meses — el único cierre es el LUNES (mediodía 10-16, noche 16:01-02:00). La sesión del 8-sep arrancó con la premisa "martes cerrado" y la **mig 149 se aplicó a las 13:30 ART EN SERVICIO** (DDL liviano: CREATE FUNCTION + DROP FUNCTION; benchmark generate_series 0,48 s antes; PostgREST 200 en ~0,2 s a las 13:42 ART después, RPC responde). Sin daño, pero la regla queda: **DDL solo lunes o 02:00-10:00** | Nico 8-sep (aclaración) | ✅ registrado — regla para toda sesión futura |
| 👁 Captura de NICO/Manuel de la app v188: sección "✅ Entregados hoy" debajo de las cards (auto/a mano, Llamar/WhatsApp/Navegar, "↶ Deshacer entrega · X min") + modal Ordenar viajes con ▲▼ y "✓ Orden guardado" al soltar. Probado solo en browser con sesión fake (`screenshots/test-v188-*.png`); falta el ojo en celu real. Primer "Deshacer" real → verificar en DB: `delivery_events` 'undone' (decided_by human_undo) + `total_deliveries` −1 | Obra 8-sep | Próximo servicio con teléfono (esta noche) |
| 🧹 Copia horneada `android/app/src/main/assets/public/index.html` (tracked) sigue llamando `autodeliver_undo` (dropeada en mig 149). NO se usa (el APK carga la web viva por `server.url`), pero es deuda: regenerar o sacar del árbol en el próximo rebuild del APK | Obra 8-sep | Próximo `npx cap copy` / rebuild APK |
| ⚠ Cadetes con la app v187 abierta durante el deploy de v188: la barra "Deshacer" de 5 min llamaría a la RPC vieja (ya no existe) → toast de error hasta que el SW recargue (automático al volver a foreground). Ventana de minutos, sin plata en juego | Obra 8-sep | Se cierra sola con la recarga del SW |
| 🔴 Overload `match_zone_by_coords(lat,lng)` de 2 args matchea zonas de TODOS los tenants (devuelve Zona 2 de cadete-ana para un punto 7Tres7); el trigger vivo ya no lo usa pero sigue ejecutable — barrer llamadores y droppear/scopear | Forense 16-ago | Próxima obra DB (clase `feedback_segundo_tenant_rompe_single_row`) |
| Set zona manual EXPLÍCITA de un pedido entregado desde el despacho — el drag del pin (v83) ya cubre el caso "pin corrido" (recalcula zona si no está liquidado); falta el picker de zona a dedo estilo `_adminSetZone` para el caso "coords bien, zona mal" | Auditoría 16-ago | Con dale — el drag bajó la urgencia |
| ~~Resolutor 📍 no ENSEÑA ni audita~~ → ✅ **CERRADO 16-ago (v83)**: pin-a-mano dispara `geocode set_manual` (chequeo `error` Y `data.ok`, log `gps_debug` si falla) · update vía `dbAudit()` → `corrected_by` real · post-check de zona con toast ruidoso si el server la congeló/recalculó. La mig 142 además respeta la zona humana (`zone_source` manual/barrio_alias) que antes el trigger pisaba en silencio (barrio-fija estaba rota al escribir) | — | — |
| Mig 78 (`protect_manual_pin`) revierte EN SILENCIO una re-corrección del RESOLUTOR sobre un pedido que ya tiene `manual_pin` (el resolutor escribe por REST, sin el GUC del RPC): si la zona difiere el post-check de v83 lo grita, pero si la zona coincide los coords revertidos pasan mudos. El DRAG no lo sufre (usa el RPC). Cazado en E2E 16-ago | E2E 16-ago | Próxima obra resolutor: rutear coords por el RPC |
| 🆕 Mig 143: header `x-encargado-id` con uuid que no es staff TUMBABA toda corrección (FK de vespa_corrections) → guard: degrada a NULL + WARNING. Cazado por E2E browser | E2E 16-ago | ✅ aplicada — solo registro |
| Aviso "no se pudo auto-confirmar / dudoso" (delivery_events) en el despacho — el banner rojo del panel no se portó | Auditoría 16-ago | Próxima obra Mapa despacho (proponer) |
| Warning GPS IMPRECISO (accuracy COARSE >150 m) en el despacho — el caso "todo verde pero permiso aproximado" que mata auto-entregado | Auditoría 16-ago | Próxima obra Mapa despacho (proponer) |
| Detector de pines sospechosos en el despacho (mitigado en parte por vespa-pin-learn 06:20) | Auditoría 16-ago | Con dale — baja urgencia |
| Anillos de Negocio→Precios sin anti-cruce entre vecinos (el Z2 del panel clampaba, `_z2RadiusBounds`) — config de precios inconsistente posible | Auditoría 16-ago | Próxima obra Negocio |
| Reactivar cadete desactivado desde el despacho (hoy solo panel viejo) | Auditoría 16-ago | Próxima obra Equipo |
| WhatsApp de soporte al cadete editable desde el despacho (hoy solo `_saveSupportWa` del panel) | Auditoría 16-ago | Próxima obra Negocio |
| 🔥 Vespa fase 2: botón mecánico "Mover pin al propuesto" en el expediente | Plan pieza 2 (13-ago) | Junto al informe sombra (~27-ago) |
| 🔥 "Las 3 del sombra" (¿distancias/tiempos confiables? ¿calles reales?) — sin respuesta registrada en actas | Nico 13-ago | Responder EN el informe de calibración del sombra (~27-ago) |
| 🔥 bats print-server v3.9.9/v3.9.10 físicos (repo+pendrive listos desde 30-jul/7-ago) | Obra impresión | Próxima visita física al local |
| ~~.aab v1.0.2 a Play Console + probar QR tracking en Android~~ → ✅ **PUBLICADA 18-ago**: ficha de Play live (verificada por curl externo: 200 + Install) · redirect `/r/*` Android→Play probado en prod con los QR nuevos folleto/tripode (scans de prueba registrados y borrados). Falta solo el gustito: un escaneo físico real con un Android de carne y hueso | 12-ago (7Tres7) | Primer escaneo real de Nico o un cliente |
| ~~Captura de la pantalla de NICO del Mapa look v69~~ → ✅ **RECIBIDA 15-ago noche** ("eeee, años luz"): `screenshots/nico-v69-mapa-look-gemini.png` — servicio real (21 entregados, $777.600, Manuel EN VIVO). | — | — |
| ⏳ 1ª noche POST-fix medianoche: verificar a las 00:xx del 17-ago que el tab Pedidos NO se vacía (fix v70/v183 entró EN SERVICIO el 16-ago 00:3x) | Fuego 16-ago | Próxima madrugada de servicio |
| ~~Ajustes candidatos v70 del Mapa~~ → ✅ **CONSTRUIDOS 16-ago como v71/v72** (dale "clásico default y neón en el selector") — ver sesión 16-ago. | — | — |
| Captura de la pantalla de NICO del despacho v82 (estado final de la maratón 15/16-ago: AURORA + brillos + cards mockup + KPIs + Negocio 3 col + chips auto + gate aceptación) + su dale/ajustes | Obras 16-ago | Cuando Nico abra el despacho (↻ si ve el viejo) |
| Replay 3D (gemini-playground): hornear la noche que Nico pida ("horneá la noche de ayer" = regenerar data.js con el script del acta) · si gusta como demo, alimenta el pendiente MapLibre marketing | Nico 16-ago | A pedido |
| Rutas por calles + pines de pedidos ACTIVOS vistos con reparto vivo | Cierre frente 1 (14-ago) | Esta noche 14-ago con servicio |
| Manuel: APK transmitiendo (semáforo dice activo; verificar trail por SQL apenas reparta) | Hallazgo GPS 14-ago | Esta noche 14-ago |
| Captura en celu REAL de Manuel de la obra Ordenar Viajes v181 | Laudo cierre físico (14-ago) | Nico/Manuel post-servicio |
| Reportes de cadetes de la 1ª noche real con tabs (la del 13 no se usó el teléfono) | Dale tabs flota (13-ago) | Próxima noche con teléfono en servicio |
| Tab Vespa → Preguntas: ver el expediente con la pendiente real #5549 | Ojo Nico (13-ago) | Próxima vez que Nico abra el panel |
| 1er DIR⚠/⭐ real en Caja (obra direcciones) | Ojo Nico (13-ago) | Primer caso real en servicio |
| Probar las 2 entradas (CADETE/NEGOCIO) en el celu de Nico + mini-chooser hats (app+despacho vivos) | Ojo Nico (13-ago) | Cuando Nico agarre su celu |
| Informe sombra de rutas (≥4 semanas, ≥30 tandas) + destape | Plan pieza 3 (13-ago) | ~27-ago, por SQL |
| ~~FCM nativo (push huérfano post-gate APK)~~ → 🟡 **EN OBRA 2-sep (dale Nico "avancemos igual", sin esperar el dato de calle)**: mig 147 `push_tokens` + RPC `push_save_token`/`push_disable_token` (espejo de la 129, RLS cero policies) ✅ aplicada · edge `push-notify` **v2** deployada: Web Push (PWA/iPhone) + **FCM v1** con cuenta de servicio (JWT RS256 → OAuth → messages:send, canal `pedidos`, ttl 1 h; tokens muertos → is_active=false); sin `FCM_SERVICE_ACCOUNT` responde `fcm:"not_configured"` y loguea ✅ · app v186: en el APK registra el token con `@capacitor/push-notifications` 8 (permiso del sistema, canal alta importancia, listeners; logout = `push_disable_token`) ✅ · Android: plugin sincronizado, meta-data de ícono/color/canal, `ic_stat_cadete` ✅. **Firebase creado por Nico (proyecto `cadete-ok`, app `com.sietetres7.cadete`) → `google-services.json` en `android/app/` (ignorado en git; se re-baja de la consola) → APK v1.3 compilado (versionCode 4, label Cadete OK, misma firma, Firebase adentro) y publicado en `/apk`.** **Secret `FCM_SERVICE_ACCOUNT` cargado por Nico (2-sep, noche) y VERIFICADO contra Google: edge `push-notify` v2.1 suma `{probe:"fcm"}` (lee el secret → OAuth RS256 → `messages:send` con `validate_only` y token inválido; nunca devuelve el secret) → `{configured:true, ok:true, project_id:"cadete-ok", oauth:"ok", api:"ok"}`.** FALTA: que la flota instale v1.3 (`push_tokens` tiene 0 filas hasta que abran el APK logueados). Prueba de fuego: asignar un pedido con la app cerrada → suena. **Revisión de seguridad post-commit (IDOR / notification hijacking): `push_save_token` y `push_save_subscription` (129) aceptaban cualquier staff id → mig 148 las ata a la SESIÓN (teléfono + `session_epoch` vivo, misma credencial que el login), firmas viejas dropeadas, app v187 manda ambos. Smoke curl anon con teléfono/epoch falsos → «sesion no valida»; firma vieja → 404.** | Nico 2-sep | ⏳ secret (Nico) → flota instala v1.3 → primer aviso real |
| Switch quién-paga-recargo | Dale 13-ago | Obra 6.7 (Caja/Online/Print lo respeten) |
| Horarios del negocio | Mig 98 + dale 13-ago | Capa 2 / storefront |
| Spec multi-sucursal "base + tablero" | Laudo 13-ago | Primer dueño multi-sucursal real — NO construir antes |
| Reparto del pozo + mecánica fina del roster | Anotado 30-jul | La charla con los 8 |
| ~~Rediseño onboarding-permisos como EXPERIENCIA (spec lista)~~ → 🟡 **EN OBRA 2-sep**: diseño laudado completo (12 pasos, canvas Superdesign + storyboard) y **ARRANQUE construido (onboard v21 + `arranque.js` + mig 144)**: te llegan (copiar chat WA → pegar → guardar y sumar) · te ordena (mapa + ruta punteada + reorden arrastrando) · **cobrás por distancia** (plano con los anillos REALES del negocio vía RPC definer `wizard_equipo_zonas` — nombre/radio/recargo + tarifa base; los 4 pedidos de ejemplo con su zona y su extra) · cerrás el día en el **formato aprobado por Nico** (captura del alta cadete-solo: por negocio viajes × base · extras · cobraste en efectivo → le rendís/te debe · lo tuyo → cómo pagaron con cantidades → Total cobrado → Total a rendir / Te deben (suma por negocio) · Lo tuyo ✓; matemática del cierre real: solo el efectivo pasa por el cadete) + noche grande de ejemplo plegable (13 viajes, 2 negocios, los dos sentidos). **UN solo mapa** (1 px = 10 m) para ruta y plano: los 4 pedidos llevan dirección · zona (calculada por distancia real a los anillos) · forma de pago · monto, y esos mismos datos alimentan el cierre — concordancia de punta a punta (pedido de Nico). Vive como paso 2 del alta de teléfono (`/onboard?equipo=1`), entre "la app" y "permisos". Probado E2E con Playwright móvil (flujo completo hasta permisos, 0 errores). **Capítulo de permisos CONSTRUIDO (onboard v22 + `permisos.js`)**: un permiso por pantalla con la fórmula historia → así tiene que quedar → abrir el ajuste → verificación al volver → festejo. Ubicación VERIFICADA (Permissions API + re-check por visibilitychange), Batería confirmada por el cadete (APK: `BackgroundGeolocation.showSettings IGNORE_BATTERY_OPTIMIZATIONS`; web: camino a mano), Retoques por marca desde `guias-gps.js` (lo hecho plegado, lo pendiente abierto con "Cómo llegar" + "Ya lo hice"; pills para corregir marca; quirks), y cierra en "Probá tu GPS" (E3). Verde honesto: "Verificado en tu teléfono" ≠ "Confirmado por vos". iOS y módulo-ausente caen a la lista legacy (`renderPermsLegacy`, con warn). Probado E2E Playwright: loc → skip → bat confirmado → retoques Samsung 2/4 → GPS, chips correctos al cambiar de marca (bat en cajón común), 0 errores | Nico 8-ago / laudo 2-sep | ⏳ captura de Nico del capítulo completo en su celu (`/onboard?equipo=1`) · falta la RE-ENTRADA (paso 13 del storyboard) en la app (`index.html`), que detecte un ajuste apagado y reabra SOLO ese paso · ~~restyle de "Probá tu GPS"~~ ✅ v23 (chips, mascota que reacciona al resultado, "qué pasa ahora") · laudo de Nico sobre los dos íconos |
| ~~Dos íconos en los teléfonos de los cadetes~~ → ✅ **LAUDO Nico 2-sep: "Cadete OK" único nombre, 7Tres7 adentro** → **APK shell v1.2 "Cadete OK"** publicado en `/apk` (redirect movido; v1.1 retirado del árbol, queda en el historial). Cambios nativos: `appName`, `strings.xml`, íconos del launcher (legacy + round + adaptive foreground, generados con sharp desde `casco-icon-1024.png`, fondo blanco), `iconColor` de notificaciones rojo, versionCode 3 / versionName 1.2. **Mismo `appId` y misma firma (debug keystore de esta PC, SHA-256 `2d87…a407` = la de la flota) → los cadetes actualizan encima sin perder nada.** Verificado con `aapt dump badging` + `apksigner verify`. Receta de build (Windows): `mkdir -p www && cp … && npx cap copy android` en Git Bash (el script npm `build:web` usa `mkdir -p` y falla en cmd) · Capacitor 7 exige **Java 21**: `settings.gradle` ahora trae el plugin foojay (Gradle baja el JDK a `~/.gradle/jdks`) y Gradle debe correr con `JAVA_HOME` apuntando a ese JDK 21 (con el 17 falla "invalid source release: 21"). Las 3 identidades que convivían: PWA "Cadete OK" (casco) · APK "7Tres7 Cadete" (azul 737) · PWA vieja "737 Cadete" en el iPhone de Nico (instalación congelada, se borra a mano) | Nico 2-sep | ⏳ Nico avisa a la flota (link `/apk` desde Equipo, jamás automático) · Nico borra el ícono viejo de su iPhone |
| ✅ iOS: la instrucción "Abrí X en Safari" ahora usa el dominio en el que está parado el cadete (`location.host`), no uno fijo (Nico lo vio como vercel en vez de su dominio) | Nico 2-sep | — |
| ~~Telemetría de abandono POR PASO~~ → ✅ **CONSTRUIDA 2-sep (onboard v24 + mig 145 `onboarding_events`)**: una fila por evento (wizard/arranque/permisos/gps), `session_id` por carga, `staff_id` cuando el cadete elige su nombre, `is_test=true` si el navegador es automatizado (Playwright) → filtrar en las lecturas. INSERT anon con RLS acotada, SELECT solo authenticated. Query de embudo en la mig. Falta la VISTA (despacho/panel: embudo por semana y último paso por cadete) | Obra arranque 2-sep | Vista en el despacho: próxima obra Equipo (proponer) |
| 🔒 Revisión de seguridad del commit v24 (automática) → **mig 146 aplicada**: (1) SELECT de `onboarding_events` scopeado por tenant con `fn_business_claim()` (la 145 dejaba `USING (true)` para authenticated) · (2) INSERT anónimo con integridad: `business_id` obligatorio, `staff_id` NULL o del mismo negocio (`fn_onboarding_staff_ok` definer), topes de tamaño en data/model/brand/build/platform · (3) `?e2e=1` como gate de prueba: **riesgo ACEPTADO** — la bandera solo suprime escrituras del propio usuario (device_checks) y marca su telemetría como prueba; no eleva ningún acceso ni toca datos ajenos. Residual por diseño: telemetría anónima puede recibir eventos inventados con un business_id válido (ruido, no acceso) | Revisión 2-sep | ✅ — solo registro |
| 🧪 LECCIÓN 2-sep: el E2E de Playwright llegó a "Probá tu GPS" y escribió un `device_checks` "fail" a nombre de un cadete real (ale) — borrado a mano. Fix: `saveCheck()` no escribe si es prueba; la telemetría marca `is_test`. ⚠️ `navigator.webdriver` NO lo expone el Playwright del plugin (dio false) → la guardia real es **`?e2e=1` en la URL: todo E2E de este repo abre `/onboard?equipo=1&e2e=1`**. La primera corrida de telemetría (sesión `1788363851079-6itkml`, 16 eventos desktop) se marcó `is_test` a mano. Regla: todo INSERT que nombre a un cadete real lleva guardia anti-automatización | E2E 2-sep | ✅ aplicado (v24) — solo registro |
| ~~Arranque en el camino "cadete solo"~~ → ✅ **CONECTADO 2-sep (onboard v25)**: Nico lo abrió desde su iPhone y vio el "Crear mi cuenta" viejo — era este camino. Ahora CS1 (nombre+tel) → **arranque [te llegan · te ordena]** en modo independiente (enlace propio `envio-para-<slug>`, varios negocios) → cs2 "Así cobrás" (plano configurable, intacto) → **arranque [cerrás el día]** remontado con la base y las zonas recién elegidas, CTA "Crear mi cuenta" → `csCreate()` → frecuentes → éxito. `arranque.js` gana `pantallas` (subconjunto), `enlace`, `ctaFinal`, `prefijo` y conserva el id del contenedor. csA (bocas) y cs3 (demo vieja) murieron; `csDemoCierre` queda sin uso. E2E Playwright: enlace `envio-para-juan-perez` ✓, base $4.500 tomada de cs2 en el cierre ✓, CTA ✓ (sin crear cuenta) | Nico 2-sep | ⏳ el copy "modo empleado" para 7Tres7 (sin enlace ni varios negocios) — esperando la marca de Nico |
| 🕓 crónicos re-listados sin dueño: pago QR real escaneado · impresión física del cierre · relay /wa desktop · re-verificación auto-entregado geofence · panel 7Tres7 sin E2E fresco | Barridos 13-ago | 🔥 sin gatillo — asignar en el próximo barrido E2E |
| Captura de NICO de la Rendición VIVA (v84): entrar al tab debe mostrar números frescos + sello "· HH:MM" en la card El día en vivo (el bug del finde era data congelada del boot, NO filtros cruzados — verificado contra DB al minuto de las capturas del 17-ago 00:10) | Relevamiento 18-ago | Cuando Nico abra el despacho (↻ si ve algo anterior a v85 — v85 suma la Rendición EN VIVO por cadete) |
| ~~Pedidos #5590–5599 hard-deleted~~ → ✅ **CONFIRMADO por Nico 18-ago: eran fixtures de la sesión dev del 13-ago** — caso cerrado, sin investigación | Forense juan2 18-ago | — |
| Camino robusto para el "pedido madrugador programado" (caso juan (2) 8:15 del 16-ago: NUNCA entró al sistema — local cerrado, cero writes; se recreó a las 21:10 como #5818): hoy depende de memoria humana. Proponer: carga en Caja con scheduled_for aunque el local esté cerrado, o recordatorio | Forense juan2 18-ago | Con dale de Nico — proponer diseño |
| Primera corrida REAL del cron auto-close-mediodia a las 16:30 ART con servicio (el sáb 16 aún corrió 15:30 — la mig llegó esa noche; el dom 17 corrió 16:30 pero sin servicio) | Relevamiento 18-ago | Hoy lun 18-ago 16:30 ART — verificar settlement |
| 🔴 Corregir settlement `8a0c8967` (Manuel, 18-ago noche): la cta. cte. #5889 ($37.500) quedó contada como efectivo → guardado cash $55.500 / other $0 / balance +$16.000 "te rinde"; lo correcto es cash $18.000 / other $37.500 / balance −$21.500 = **el local le debe $21.500 a Manuel**. Único cierre contaminado de toda `delivery_settlements` (auditado con unnest(order_ids)). El código ya no lo repite (v185/v85); falta el UPDATE de datos + saldar con Manuel | Bug Nico 19-ago | Dale de Nico |
| Dale/ajustes de Nico sobre las obras 19-ago: Rendición EN VIVO por cadete (despacho v85, aparece al filtrar por UN cadete con entregas de hoy) + cta. corriente con categoría propia 📒 en cierre/día-en-vivo (app v185 + encargado + despacho). Verificadas en PROD con la sesión de Nico; capturas: `Downloads/captura-rendicion-viva-v85-prod.png` | Obras 19-ago | Cuando Nico abra el despacho (↻ si ve v84) |


> **CIERRE 18-ago (relevamiento finde + Rendición VIVA v84):** relevamiento sáb 16 (140 pedidos
> récord, 0 cancelados; delivery Manuel 19/$583.400 + Fernando 11/$369.100; cierres cuadrados al
> peso; dom 17 = 0 pedidos, día de cierre semanal — normal). Migs 142-143 funcionaron en servicio:
> pin arrastrable usado en el #5787 con `corrected_by` = Nico real; guard re-marcado absorbió 13
> intentos (bursts #5840 y #5867). "Rendición rota" del finde = NO era bug de queries: `switchTab`
> no re-consultaba y el render del boot quedaba congelado horas (el "Todos 7/$178.000" era el estado
> exacto de las 15:36; Manuel 18/$572.400 y Fernando 11/$369.100 eran correctos y frescos por el
> click del chip). **Fix v84:** entrar al tab Rendición → `loadPozo()` · poll 30s la refresca con el
> tab abierto · sello "· HH:MM" en El día en vivo (fallas-ruidosas). Verificado en browser con sesión
> fake (switchTab dispara loadPozo, panes conmutan) + curl externo `despacho-rendicion-viva-2026-08-18-v84`.
> Dato de gestión: los 3 peores tiempos del sáb (218/138/113 min) = los 3 pedidos con quilombo de
> dirección/pin — el cuello sigue siendo direcciones, no flota.

> **CIERRE 30-jul (obra push):** la "(c) push PWA" del cierre 28-jul pasó de anotada a
> **construida y deployada (v160, mig 129, edge push-notify v1)** — ver fila 29 de ✅ y
> el 🕓 nuevo. Aviso al cadete con la app cerrada + globito en el ícono por notificación
> no leída (Android launcher; Chrome Android no expone setAppBadge — verificado en docs).

> **ACTUALIZACIÓN post-laudo final (28-jul ~21:00 UTC)** — todo verificado E2E hoy:
> - ❌1 (props 1/2/4/7) → ✅ deployado (form v24: re-ubicar link · WhatsApp junto a
>   Enviar · tipos plegados con "otro tipo ▾" — dos bugs de pliegue cazados y muertos
>   en E2E · pie muerto) + recuperar-cuenta en el alta (onboard v18).
> - ❌2 (prop. 5) → ✅ **PANEL DE DOS FILAS vivo** (despacho v30, §7-quater): tiempos
>   arriba + chips abajo; 1 toque no dispara, 2 toques = aceptado+asignado (DB:
>   confirmed + driver_id + assigned_to por trigger). Captura `e2e-panel-dos-filas-v30.png`.
> - ⚠️1 → ✅ firma honesta: con cadete "✓ Pedido aceptado — ZZTEST Manu lo busca en
>   15 min · #4830 · [Negocio] · Cadete OK"; sin equipo "— lo buscan en 15 min" (sin
>   firma personal). Ambos wa.me capturados.
> - ⚠️2 → ✅ mig 128 + cotizar-flete v4: `delivery_base_fee` por tenant, altas la
>   escriben ($4.000 default), cotizador la lee (E2E: base 4000 + Zona 0 −500 = $3.500 ✓).
> - ⚠️4 → ✅ defaults del alta en $4.000 (cs-fee/n-fee + payload negocio).
> - ⚠️3 → ✅ interpretación APROBADA como diseño (laudo): dirección primero + contacto plegado.
> - ⚠️5 → ✅ E2E positivo: sender=dueño vía alias → confirmed + auto-asignado ✓.
> - ❌3 (prop. 8 aviso al dueño) → propuesta de opciones presentada, espera dale de diseño.
> - Los 🕓 → compromiso registrado: E2E de cada uno en el próximo cierre (o ✅ o roto).
>
> **CIERRE FINAL 28-jul (~21:45 UTC):**
> - ❌3 (aviso al dueño, opción b) → ✅ **construida y E2E**: pending 6+ min → botón
>   "¿Tarda? Avisale por WhatsApp →" con wa.me al teléfono del tenant y mensaje íntegro
>   (form v25 + edge v11, captura `e2e-reclamo-pendiente-v25.png`). (c) push PWA
>   registrada como obra siguiente (el alta pedirá el permiso); (a) descartada-anotada.
> - **Chooser 3+ sombreros (cabo suelto sumado al inventario)** → columna ⚠️: el chooser
>   en sí es N-ILIMITADO y está SANO — E2E de hoy con 3 sombreros lo muestra perfecto
>   (`e2e-chooser-3-sombreros.png`). La causa de lo que vio Nico es `bootWithSession()`
>   en `/entrar`: cualquier SESIÓN DE APP PERSISTIDA redirige antes de mirar
>   teléfono/sombreros (+ prioridad oculta app>despacho con dos sesiones vivas).
>   **Fix (`hats`) diseñado pero CONGELADO** hasta cerrar el modelo de identidad
>   (Manuel/Alejandro) — no se cimenta con el molde viejo.
> - **Caso 3 del ciclo de avisos (pregunta de Nico)** → mapeado con evidencia: NO existe
>   como flujo (el despacho solo carga contra su propia key). Negocio → cadete ajeno =
>   vía el link público = circuito del caso 1 completo (no queda ciego). Registrado en
>   spec §7-quinquies para el modelo Alejandro. Caso 2 (flota propia) correcto sin
>   auto-avisos.

> **Por qué existe:** 3 casos de "reportado como cerrado" que no era verdad (botón
> avisar-precio ausente del mockup · cascadas aplanadas · wizard viejo con key viva).
> Este documento es LA fuente de verdad de qué existe. **Regla: se actualiza en cada
> cierre de obra — un cierre que no lo actualiza está incompleto** (registrada en
> CONTEXT-PACK).
>
> **Método:** cada ítem ✅/⚠️ fue EJECUTADO HOY en producción (E2E browser, curl o SQL
> con evidencia — capturas en `screenshots/`, la mayoría `e2e-*` y `audit-*` de hoy).
> Lo no ejecutado hoy va aparte en 🕓, con su última evidencia — NO se marca vivo.
>
> **Estado congelado al momento del freno (declarado):** edge `merchant-intake` v10
> (pedido-propio auto-confirmado, laudo prop. 3) quedó DEPLOYADO en prod antes del
> freno y verificado (pedido de tercero sigue naciendo pending). Los edits de
> `intake-form` v22 (props 1/2/4/7: re-ubicar, WhatsApp junto a Enviar, tipos
> plegados, pie muerto) y `onboard` v17 (recuperar-cuenta) quedaron **en el working
> tree, SIN commitear ni deployar** — congelados hasta el laudo. Prod hoy = form v21 ·
> onboard v16 · despacho v29 · app v158 · entrar v5.

---

## ✅ VIVO Y COMO SE APROBÓ (verificado hoy, 28-jul)

| # | Ítem | Evidencia de hoy |
|---|---|---|
| 1 | **Puerta única `/entrar`**: teléfono → PIN si corresponde → ruteo por rol | E2E logins múltiples (fixtures + captura `e2e-alta-limpia-despacho-directo-v5`) |
| 2 | **Chooser multi-sombrero** (2+ filas → "¿A cuál entrás?", N ilimitado, sin defaults) | E2E `e2e-chooser-2-sombreros-v5.png` |
| 3 | **Ruteo por capability `panel_enabled`** (mig 126): negocio → despacho SIEMPRE; panel solo 7Tres7 | E2E alta limpia → despacho directo + DB backfill (1 corregido) |
| 4 | **Recuperación de credenciales post-login**: alias del cadete (RPC mig 124) + intake_key rotada (RPC mig 127) | E2E: botón Cargar pedido con key rotada + Perfil con link en dispositivo virgen |
| 5 | **Patrón Home §9 en despacho**: motor embebido, 3 bocas arriba, pedidos abajo, sin navegación | E2E ciclo completo `e2e-patron-despacho-ciclo-completo.png` |
| 6 | **Patrón Home en app del independiente** (gate `independent_courier`, alias propio embebido) | E2E `e2e-patron-app-independiente.png` |
| 7 | **Despliegue progresivo del form**: inicial solo 3 bocas; ✍️ vacío; 📷/📋 lo llenan | E2E `e2e-patron-standalone-*.png` |
| 8 | **Cascada por secciones retiro→entrega→pago** (restaurada hoy, form v21) | E2E `e2e-cascada-secciones-v21.png` |
| 9 | **Cascada de Pago**: 3 chips → A COBRAR (monto+método chips+hint) / YA PAGÓ (sin monto) / CTA CTE (nada) | E2E 3/3 `e2e-pago-cascada-acobrar-v20.png` |
| 10 | **Para-quién progresivo** (contacto plegado tras la dirección; visión/lookup lo abren) | E2E v21 (interpretación declarada en el cierre — sin mockup literal) |
| 11 | **Boca 1 foto/texto DESTAPADA** (mig 125, laudo: gate→monitoreo) — lee y llena con confianza | E2E texto+foto reales hoy (~$0.02/lectura), `e2e-vision-despliega-todo-v21.png` |
| 12 | **Buscador de origen con autocompletado** (tenant-scoped, candado cross-tenant verificado) | E2E `e2e-buscador-origen-despacho.png` + candado en tenant ajeno |
| 13 | **Frecuentes — 3 puertas a una libreta**: aprende sola / buscador / precarga (alta CS-F + Perfil) | E2E alta→2 negocios→Perfil→buscador `e2e-alta-paso-frecuentes-v15.png`, `e2e-perfil-frecuentes-v158.png` |
| 14 | **Botón "Avisar precio al comercio"** (embed + origen con tel; cotizar-flete v3 con slug) | E2E $500 + wa.me íntegro `e2e-aviso-precio-boton-v20.png`; sin tel → sin botón |
| 15 | **Aceptación con tiempo (ciclo por link)**: pending → card arriba → [5/15/30/45] → wa.me con tiempo → estados vivos | Trace de hoy `audit-trace-card-pendiente-hoy.png` + wa.me capturado (ver foco abajo) |
| 16 | **Alta cadete sin PIN** (tel+nombre; escalada crear-grupo exige PIN server-side) | E2E alta completa + `pin_requerido` verificado en RPC |
| 17 | **Copy nuevo del alta "Buscamos que sea rápido"** (bocas protagonistas, enlace a la mitad) | E2E `e2e-alta-copy-rapido-v15.png` |
| 18 | **Pantalla de éxito del alta de negocio** (sin key, sin warning, Entrar ahora / Lo hago después) | Verificación visual prod `e2e-exito-alta-negocio-v13.png` |
| 19 | **Éxitos sin key en Crear-grupo (app) y wizard viejo (onboard)** — clase completa (3/3) | grep prod = 0 "se muestra UNA sola vez" (el 3º cazado y muerto HOY, onboard v16) |
| 20 | **Asignación por chips en despacho** (online primero, reasignación) | E2E chip → "en curso · ZZTEST Cade" (recorrido negocio de hoy) |
| 21 | **Fix bucle de altura del embed** (creció +12px/latido → estable) | Medición 5×"270" y 393 constante 35s |
| 22 | **Desktop del despacho** (tabs arriba, 2 columnas) | Captura `e2e-patron-despacho-desktop-1280.png` |
| 23 | **Ícono de app = casco** en manifest + todas las superficies; nombre "Cadete OK" | curl v152/entrar-v3 (hoy más temprano) |
| 24 | **Banner PWA debajo del teclado del PIN** + sin promo Chrome en `/entrar` | Deploy v154 + código verificado (visual pendiente en celu real) |
| 25 | **Base $4.000** (DB 8 cadetes + fallbacks) | SQL + curl constantes en prod |
| 26 | **Teléfono del remitente**: `autocomplete=tel` + memoria por dispositivo (precarga 2ª carga) | E2E `senderPrecargado` ✓ |
| 27 | **Regla pedido-propio (laudo 3, edge v10)**: remitente=staff cadete → confirmed+auto-asignado; tercero → pending intacto | curl de hoy: tercero → pending ✓ (el caso self quedó verificado solo por código — ver 🕓) |
| 28 | **Rescates de datos**: #4822/#4823 cancelados con motivo · Ana viva / Anabella (typo) soft-inactiva | SQL con RETURNING |

| 29 | **Avisos push al cadete (mig 129, 30-jul)**: asignación → trigger pg_net → edge push-notify → Web Push VAPID → notificación; banner de permiso + badge + limpieza al abrir | E2E prod 30-jul (fixture ZZTEST grupo-pico, residuo cero): trigger→edge→FCM 410→sub soft-desactivada `{"sent":0,"gone":1,"failed":0,"subs":1}` + curl externo v160. El TAP REAL en celu queda en 🕓 |
| 30 | **Roster del día en despacho (mig 130, 30-jul, §7-ter)**: Equipo marca quiénes trabajan hoy (nombre=día entero, ☀️/🌙 por turno) → chips de asignar y panel aceptar muestran SOLO esos; vacío→equipo completo; "repetir los de ayer"; asignado siempre visible. **v33: fecha = día operativo 6 AM** (v32 cortaba a medianoche en pleno turno noche) | E2E prod browser 30-jul (org ZZTEST + 3 cadetes + 2 pedidos en grupo-pico, residuo cero): filtrado en ambas superficies + fallback + repetir-ayer, capturas `e2e-roster-*.png` + curl externo despacho-v33 |
| 31 | **Roster en CAJA + PANEL 7Tres7 + 📌 FIJOS (migs 132-133; Caja v23, panel v167, despacho v36)**: plantilla semanal por cadete (chips L-D en panel y despacho — "Manuel todos los días, Fernando los findes") + roster diario como OVERRIDE por flag (NULL = vale el fijo); **regla fijo-manda-hoy**: tocar el fijo del día de hoy resetea el override (un "hoy no" viejo no bloquea en silencio — caso Manuel diagnosticado en DB); Caja resuelve lo EFECTIVO en modal Enviar + dropdown + batch; no se pisan entre superficies; panel: Dispositivos columna ANGOSTA izquierda filtrada por efectivo + ✏️ editar visible por fila | E2E REST 30-jul: claimless solo 7Tres7 ✓, aislamiento ✓, 42501 ✓, merge parcial ✓, override parcial = mediodía sigue del fijo ✓ + curls v167/v36/v23/sw12. Manuel fijo L-D cargado por Nico y override limpio — el filtrado real se ve esta noche |
| 32 | **Sesiones §8-ter (mig 131, laudo híbrido 30-jul)**: cadete = una sesión viva (epoch, last-login-wins, logout sin marcar offline, aviso "otro dispositivo"); organizador = multi-sesión OK; legacy adopta epoch sin desloguear | E2E prod 2 contextos browser (residuo cero): boot-kick ✓ + guard vivo sin reload ✓ + re-entrada ✓ + RPC teléfono ajeno NULL ✓, captura `e2e-sesion-otra-sesion-aviso-v161.png` + curl entrar-v7/app v161 |

**32 ítems vivos y conformes** (28 del inventario 28-jul + push, roster ×2 y sesiones 30-jul).

## ⚠️ VIVO PERO DISTINTO (funciona, pero no como se aprobó — la diferencia exacta)

| # | Ítem | Diferencia |
|---|---|---|
| 1 | **Aviso de aceptación desde el DESPACHO** | Dice "Lo busco en X min — [organizador]" aunque quien va puede ser OTRO cadete (se asigna después). En la APP es veraz (auto-asigna al aceptador). El diseño aprobado hoy (§7-quater) lo corrige con el panel de dos filas + "— [Cadete] lo busca". |
| 2 | **Precio del envío (cotizar-flete)** | El botón de precio usa base de PLATAFORMA ($500 + zona), no la tarifa del negocio — `business_config` no tiene aún tarifa-base-por-tenant (TODO(pricing) registrado en el edge). El alta del cadete SÍ configura su base ($4.000 sugerido) pero el cotizador no la lee. |
| 3 | **"Para-quién progresivo"** | Restaurado por interpretación (dirección primero + contacto plegado) — no había mockup literal de esta pieza; declarado en el cierre, flip barato si el aprobado era otro. |
| 4 | **Defaults del alta SaaS** | cs-fee/n-fee sugieren $3.500 mientras 7Tres7 pasó a $4.000 — decisión pendiente de si la sugerencia SaaS acompaña. |
| 5 | **Independiente: pedido propio por SU app embebida** | Con edge v10 nace confirmed+auto-asignado (laudo 3) — pero el flujo del despliegue de la app aún muestra la card de aceptación para pendings de terceros; el propio ya no pasa por ahí. Comportamiento nuevo de hoy sin captura E2E del caso self (ver 🕓). |

## ❌ APROBADO Y NUNCA CONSTRUIDO (la clase del botón de precio)

| # | Ítem | Rastro del dale |
|---|---|---|
| 1 | **Laudo props 1/2/4/7** (re-ubicar como link · WhatsApp junto a Enviar · tipos plegados con matiz · pie muerto) | Laudo 28-jul — **editado en working tree, congelado sin deploy por el freno** (form v22 + onboard v17 listos para commitear al reanudar) |
| 2 | **Prop. 5 — aceptar+asignar en un gesto (panel único 2 filas + aviso con QUIÉN)** | Laudo 28-jul + diseño fino §7-quater (registrado hoy) — pausado por el freno |
| 3 | **Prop. 8 — aviso al dueño de pedido pendiente** (hueco Ana) | Laudo P1: pide DISEÑO antes de construir — propuesta de opciones pendiente de presentar |
| 4 | **Pase de mano CON aceptación** (spec §7-bis, anotado con dale de spec 23-jul) | Nunca tuvo dale de construcción explícito posterior — frontera con 📋; listado acá porque la spec lo da por "hermana anotada" |

## 📋 SOLO SPEC (hablado/anotado, correcto que no exista)

- ~~Roster del día en 7Tres7/Caja~~ → **CONSTRUIDO 30-jul** (fila ✅31, Caja v20 + mig
  132). La "mecánica fina del roster con los 8" (quién tilda, el que llega tarde) sigue
  siendo charla pendiente — pero la herramienta ya existe y no bloquea.
- Reparto del pozo — bloqueado por la charla con los 8.
- Boca 1 en DOS superficies del despacho (concepto §7-ter).
- ~~Sesiones en paralelo~~ → **LAUDADA Y CONSTRUIDA 30-jul** (fila ✅32, laudo híbrido por rol — ver spec §8-ter).
- Fix `hats` del chooser/sesión viva — CONGELADO explícito (modelo de identidad).
- Cadete Plus / propina / GPS replay / marketplace (specs propias, sin dale).
- Pieza B: imprimir cierre vía print_jobs en despacho — plan aprobado en spec, "construir con dale" (el botón existe solo si hay impresora; imprimir cierre del POZO sí está vivo desde v149 — no re-verificado hoy).
- "Así cobrás" (cs2) queda COMO PANTALLA por decisión de diseño (laudo: es VENTA, no fricción — NO volver a proponer su fusión).
- Grupo Pico sin staff: "el organizador se crea el día del piloto con el líder real delante" (laudo).

## 🕓 EXISTE EN CÓDIGO, NO EJECUTADO HOY (última evidencia citada — honestidad: hoy no se corrió)

- Auto-entregado geofence + monitoreo (evidencia 23-24 jul, migs 117-123).
- Hora pactada E2E por link (evidencia 23-jul; el reloj se vio hoy en el form, sin envío programado hoy).
- Share cierre WhatsApp cadete + imprimir cierre pozo (evidencia 22-24 jul).
- QR de cobro MP (fail-loudly v138; "pago QR real" sigue pendiente desde el 22-jul).
- Pase de mano (mig 105) · relay `/wa` desktop (evidencia 23-jul; hoy los wa.me se capturaron interceptados, sin abrir el relay).
- Panel encargado 7Tres7 (Fleet/Intel/Histórico/Editor) — no tocado hoy; 7Tres7 verificado solo en: ruteo panel_enabled ✓, cero pedidos sintéticos ✓, gates de tabs/pending intactos por código.
- Caso SELF de la regla v10 (remitente=dueño → confirmed+auto-asignado): deployado hoy, verificado el camino negativo; el positivo quedó sin E2E por el freno.
- **Push en celu REAL (30-jul):** el circuito server-side está E2E (fila ✅29), pero nadie
  tocó todavía "Activar" en un teléfono ni recibió la notificación con la app cerrada.
  Camino de prueba: dogfooding 2302999999 → banner 🔔 → asignarle un pedido desde Caja.
  APK Capacitor: sin PushManager, módulo dormido (avisos FCM nativos = obra aparte).

---

## FOCO ESPECIAL — Ciclo de aceptación/confirmación HOY (trace con capturas)

**Qué pasa hoy cuando entra un pedido por link (trace ejecutado 28-jul, fixture ZZTEST Audit):**
1. POST vía alias con remitente tercero → `pending` (#4827) ✓.
2. **Quién ve qué:** el DUEÑO ve la card ámbar arriba de todo en su app/despacho ("🟡 1 esperando aceptación", timer, alerta roja a los 10') — captura `audit-trace-card-pendiente-hoy.png`. El REMITENTE ve la página de estados vivos (polling 8s): enviado → aceptado → en camino → entregado.
3. **Aceptar 15' →** wa.me al remitente capturado: **"✓ ¡Pedido aceptado! Lo busco en 15 min. — ZZTEST Audit · Pedido #4827 · Cadete OK"**.
4. **¿Incluye tiempo?** SÍ (y contra hora pactada cuando existe). **¿Incluye QUIÉN va?** A MEDIAS: primera persona + firma del que acepta — veraz en la app (auto-asigna), NO garantizado en despacho (asigna después) → fila ⚠️#1.

**Comparaciones:**
- (a) **Mockup aprobado** (`mockup-aceptacion-v1.jpeg`, dale 23-jul): card con SOLO fila de tiempos + estados vivos + rechazo honesto → lo construido COINCIDE con ese mockup. **El "quién va" NO estaba en el mockup aprobado** → no es pieza perdida; el panel dos-filas es **definición nueva de Nico (28-jul)**, registrada como §7-quater = EL diseño a construir al reanudar.
- (b) **737 Online (referencia):** confirma con tiempo al cliente por WhatsApp; tampoco dice qué cadete va. Cadete OK ya está a paridad y el §7-quater lo supera.
- (c) **Laudado pendiente:** prop. 5 pausada; diseño fino ya en spec.

## Sesión 7-ago-2026 — Diagnóstico de regresión (4 problemas) + fixes de la clase

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Bis-guard geocode (bis_lost / cardinal fantasma → needs_review, no cachea) | ✅ vivo | edge geocode v12 + queue v7; smoke real: "444 Bis Esq 415" → suspect bis_lost, no cacheado; "22 560" limpio; manual_pin intacto |
| Guard radio nominatim (>15km GP → suspect) | ✅ vivo | smoke "ruta 1 1636" → suspect nominatim_out_of_radius, no cacheado |
| Sticky miss muerto (found=false TTL 24h) + purga 492 entries | ✅ vivo | edge v12 + DELETE verificado |
| Fallbacks $ alineados (auto-close-shifts v9: trip_fee → delivery_base_fee → 4000 con warn; z2-base 4000) | ✅ vivo | deploy v9 + curl v170 |
| Badge fail-loud "trazado aproximado" en breadcrumb (cubre source:fallback del impago GCP) | ✅ vivo | curl externo build v171 + sw v171 |
| Pin manual #5240 "444 bis esq 415" → -35.63550,-63.75122 (stop cluster GPS) | ✅ | set_manual OK, key canónica manual_pin |
| delivery_fee CLIENTE 3500→4000 en business_config (fuente única; ≠ delivery_base_fee CADETE) | ✅ | smoke 4444 en Online/Caja/wa.me/ticket + revert a 4000 |
| 🕓 Verificación nocturna auto-entregas (GPS Manuel sano hoy: 1.199 pts gap 31s; 5-6 ago 0 auto por GPS bufferizado) | pendiente 8-ago temprano | query delivery_events |

## Sesión 8-ago-2026 — Verificación nocturna auto-entregas + recorrido a demanda v2 (v172)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Verificación nocturna 7-ago (pendiente de ayer) | ✅ CERRADA | `delivery_events` de la noche: **6 auto_delivered sanos** (#5299/5313/5314/5312/5320/5335, dwell_only, gps_healthy) + 1 dudoso S2_hueco (#5326, gap 278s) + 2 aviso no_arrival (#5310/#5337). El motor funciona. |
| ¿Por qué #5304 y #5337 (calles 400) NO auto-entregaron? | ✅ DIAGNOSTICADO — pin corrido, NO bug | Trail denso (30s): en #5304 el cadete paró a **71-87m** del pin y en #5337 a **~180-230m** → nunca entraron al radio de 50m. Geocoding flojo del barrio 400 (familia del "bis"). |
| Pin manual de ambas casas (stop cluster real) | ✅ | "Calle 403 Bis 3721" → -35.64137,-63.73273 · "Calle 409 3444" → -35.63855,-63.73633; actualizado en `geocode_cache` (source=manual_pin, 4 variantes) + `lucy_addresses` (4 filas). Próximo pedido de esas casas hereda el pin bueno. |
| 🧭 Recorrido a demanda v2 (panel encargado) | ✅ vivo | Seleccionar cadete YA NO dibuja el breadcrumb (Nico: "el mapa se ve sucio"). Botón "🧭 Recorrido" en el detalle (junto a los pills de turno), arranca apagado, muere al cambiar de cadete/deseleccionar. Ruta proyectada (capa 5) intacta. Curl externo: build v172 + sw v172. |

## Sesión 8-ago-2026 (2ª parte) — 🤖 VESPA APRENDE PINES SOLA (edge vespa-pin-learn v2 + cron diario)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Edge `vespa-pin-learn` (v2) | ✅ viva | Cada mañana (cron `vespa-pin-learn-daily`, 06:20 ART) analiza los entregados SIN auto_delivered: stop cluster del trail (excluye hangout del local, gana el más cercano al pin) vs pin. 45-400m + trail sano + sin ambigüedad de batch → aprende el pin vía geocode `set_manual` (clave canónica, source manual_pin protegido) + audita en `vespa_corrections` (🤖 Automático) + `delivery_events` 'pin_aprendido'. Dudas (>400m, parada ambigua, pin manual HUMANO existente) → `vespa_questions` (tab Preguntas), jamás silencio ni pisa una corrección humana. |
| Dry run contra la noche real del 7-ago | ✅ PASS | #5304 detectado a 75m y #5337 a 210m → ambos a "pregunta" PORQUE ya tienen pin manual de hoy (guard anti-pisada probado); sin ese pin habrían sido APRENDERÍA. Resto filtrado sano: 4× pin_ya_bien (15-29m), 4× trail_pobre (cadete con GPS ralo), 1× sin_stop_cluster. 0 errores. |

## Sesión 8-ago-2026 (3ª parte) — ⏱️ GPS HORA REAL: recorded_at mata los "dudoso" por ráfaga (v173)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Causa raíz mediodía 8-ago (#5345/#5347/#5352 sin auto-entrega con pin PERFECTO, arr_dist 12-40m) | ✅ DIAGNOSTICADA | Trail crudo: en el local 1 punto/30s; en viaje SILENCIO 6-18 min y ráfaga de ~30 puntos en 10s al volver (autoSync bufferizado). created_at = hora de SUBIDA → dwell 1s + hueco 1060s → S2/S5. NO era el pin (ayer sí lo era). |
| `delivery_locations.recorded_at` (mig) + eval por hora real | ✅ vivo | fn_autodeliver_eval_order usa coalesce(recorded_at, created_at) en todo; health_detail suma time_base. Filas viejas/clientes sin actualizar → fallback = comportamiento anterior, nunca peor. |
| ingest-location v4 (mapea it.timestamp del plugin → recorded_at, valida futuro/basura) | ✅ vivo | E2E: fix de hace 17 min → recorded_at real (min_buffered=17) ✓ · timestamp 2030 → NULL ✓. **Manuel NO necesita tocar su celu: su plugin YA manda timestamp, solo lo tirábamos.** |
| Eval con ráfaga sintética (fixture ZZTEST grupo-pico, residuo cero) | ✅ PASS | 15 pts recorded_at cada 30s / created_at todos iguales + eval shadow → auto_delivered/ok, gps_healthy true, max_gap 30. El patrón exacto del mediodía. |
| geofence.js manda pos.timestamp + vespa-pin-learn v3 clustering por hora real | ✅ vivo | build v173 + sw v173; edge v3 deployada. |
| 🕓 Verificación próxima al servicio | pendiente | query: filas nuevas de delivery_locations con recorded_at poblado + próximo reparto de Manuel con buffer → debería auto-entregar al aterrizar la ráfaga. |

## Sesión 8-ago-2026 (4ª parte) — 📱 GUÍA DE PERMISOS VIVA POR EQUIPO (guias-gps.js; onboard v19, app v174)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Causa del reporte de Nico ("a Fernando le mostró un paso a paso hardcodeado") | ✅ DIAGNOSTICADA | Fernando entra por Chrome (PWA): el UA moderno miente el modelo ("K") → la detección de marca del onboard caía a "genérico" → tarjeta estática. El wizard bueno (el del J7 de Manuel) es solo del APK y para web había un `return` seco. |
| `guias-gps.js` (módulo compartido) | ✅ vivo | Detección REAL vía User-Agent Client Hints (modelo+Android reales) + guías por marca investigadas con 4 agentes (8-ago): Samsung One UI (incl. suspensión profunda/"nunca se suspenden"), Motorola My UX, Xiaomi MIUI/HyperOS (autostart+candado), TCL/ZTE (Smart Manager). Pasos en lenguaje cadete, notas por versión de Android, quirks por marca. |
| Onboard v19 — paso 2 "permisos" INTERACTIVO | ✅ vivo | Equipo detectado en header + pills para corregir marca + checklist "Ya lo hice" persistente + permiso de ubicación VERIFICADO en vivo (Permissions API, re-check al volver de Ajustes por visibilitychange = el bucle) + progreso X/N + quirks. Murió la tarjeta genérica. |
| App v174 — wizard GPS también en WEB | ✅ vivo | `_maybeOpenGpsWizard` ya no hace return en web: abre el mismo checklist por marca en el modal, con loop por visibilitychange y reporte `web_wizard_status` a gps_debug (el panel ve avance/modelo/marca por cadete). El wizard NATIVO conserva sus intents y sus fallbacks manuales ahora salen de la guía de la marca (no más texto genérico). |
| 🕓 Pendiente físico | — | Reenviar el enlace de alta a Fernando (mismo link) → ahora ve SU guía con verificación; y al entrar a la app por Chrome le aparece el asistente. |

## Sesión 8-ago-2026 (5ª parte) — ⚡ EL APK EXIGE TODO (laudo Nico; app v175, onboard v20)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Laudo Nico: "nadie navega en paralelo — lo único escalable es potenciar desde lo que exige el APK" | ✅ aplicado | El asistente NATIVO ahora, después de las 3 pantallas con botón, lista los AJUSTES FINOS de la marca (suspensión/nunca-se-suspenden, autostart, candado, datos 2do plano — desde guias-gps.js) con "Ya lo hice ✓" persistente, TODO adentro de la app. `permissions_status` reporta también `fine: {brand, done, total}` → el panel ve el avance completo por cadete. |
| Onboard v20 degradado a respaldo | ✅ vivo | Para no-nativos, el paso de permisos abre con la card "⚡ El camino de verdad es LA APP → instalala y abrila" (botón a instalación); el checklist queda explícitamente como respaldo/verificación. |

## Sesión 11-ago-2026 — 🛣️ Rutas por calles para TODOS los cadetes (panel, v176)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Capa 5 generalizada (pedido Nico con capturas del domingo: "siempre por calles, esté seleccionado o no, y en simultáneo") | ✅ vivo | `_updateProjectedRoute` dibuja la polyline de Google (routes-eta, optimize=false) para CADA cadete con pedidos en `delivering`, cada uno con su color; seleccionado resalta, ajenas se atenúan (espejo _dimC). El conector recto cadete→parada MURIÓ; la recta solo queda como fallback gris ruidoso con tooltip si Google no responde. Cache por cadete intacto (60s/120m/set) + guard anti-solape. Curl externo: build-id `2026-08-11-rutas-por-calles-todos-v176` + sw v176 + 10 refs `_routeLayers` en encargado.js de prod. 🕓 Verificación visual queda para el próximo servicio con 2 cadetes en calle a la vez. |
| Informe domingo 9-ago (pedido Nico) | ✅ | 21 deliveries; Manuel noche 8/8 auto-entregas (`recorded_at` 95% poblado → pendiente 9-ago cerrado); Fernando 3 dudoso con PWA Chrome → 1 auto (#5490) tras instalar APK; #5498 manual (le ganó por segundos, pero hueco GPS 194s>180 lo habría hecho "dudoso"); vespa-pin-learn 1ª corrida real domingo 06:20 aprendió 2 pines "bis" (#5386/#5361), lunes-martes sin nada que aprender (pines ya buenos). |

## Sesión 11-ago-2026 (2ª parte) — 📦 Matar la clase "apk viejo circulando" (v177)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Diagnóstico "diseño viejo en el APK" | ✅ | Los APK de la flota cargan prod al día (gps_debug: Fernando v176 el mismo día del deploy, Manuel v175 = última al abrir). El APK actual NO puede quedar viejo (server.url remoto desde Sprint 5 + SW network-first + version-checker v89). Lo visto = APK pre-Sprint-5 (bundle local de abril, incurable por deploy) o build may-jun sin checker con proceso pinneado. Test: modo avión — si abre igual, es bundle viejo. |
| Ruta canónica `/apk` | ✅ vivo | `apk/cadete-shell-v1.1.apk` (18MB, shell 1.1 build 20-jun, el de la flota) + redirect `/apk` en vercel.json + Content-Type/attachment. Curl externo: 307 → archivo 200, 18.766.862 bytes, `application/vnd.android.package-archive`. Al shipear shell nuevo: sumar `cadete-shell-vN.apk` + mover el redirect (el link NO cambia). |
| Gate del banner por rol (dale Nico) | ✅ vivo | Dentro del APK: nada. Rol cadete (o login sin sesión en Android): banner "Instalá la app" → `/apk`, también en standalone (la PWA casco instalada es el usuario a migrar), sin depender de beforeinstallprompt. No-cadete: PWA como siempre. iOS intacto (no hay APK iPhone). Push banner no se apila. Curl externo: build `2026-08-11-apk-canonico-gate-pwa-v177` + sw v177 + `apk-banner` en prod. 🕓 tap visual en celu real pendiente. |

## Sesión 13-ago-2026 — 🐝 Vespa piezas 1+2: pin-only real + bandeja con expediente (migs 135-136, v178)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Pieza 1 — regla pin-only (mig 135) | ✅ vivo | Auditoría: la regla NUNCA existió; 15/17 preguntas de 28d eran `zones` (9 = ruido del regeocode al editar texto). `fn_vespa_ask_async` ganó 2 gates ANTES del pg_net: GATE B config `business_config.vespa_ask_skills` (7Tres7=`["geocode","pin_learn"]`; NULL=WARNING ruidoso+legacy) + GATE A colateral (zones con new_value todo-null jamás pregunta). Fixture E2E: corrección zones 7Tres7 sintética → 0 preguntas, 0 llamadas al edge (el único pg_net de la ventana era el cron de geocode) → fixture borrado, residuo cero. |
| Pieza 2 — expediente (mig 136 + vespa-ask v13 + vespa-pin-learn v4 + panel v178) | ✅ vivo | `vespa_questions` += `order_id` (sin FK, pedidos borrables) + `context` jsonb; backfill 358/358 con order+merchant+context (cierra la deuda merchant_id NULL de vespa-ask). Edges pueblan expediente al crear (pin_learn: cluster/pin_viejo/dist ESTRUCTURADOS, antes horneados en el texto). Panel: bandeja con chip skill + #pedido + estado VIVO (join al render) + 📂 Expediente colapsable con dirección, qué intentó, y mapita Leaflet lazy 🔴 actual / 🟢 propuesto. Responder/Descartar intactos. `node --check` OK. 🕓 ojo de Nico: abrir tab Vespa→Preguntas con la pendiente real (#5549) y ver el expediente. |
| Pieza 2 — "Mover pin al propuesto" (botón mecánico) | 📋 solo-spec | Diferido a fase 2 como preveía el plan (acción vía edge geocode set_manual + dbEncargado). El expediente ya muestra todo; la acción sigue siendo responder con texto. |
| Nota alcance | — | "Link al pedido" = detalle inline en el expediente (estado/dirección/cadete); no abre Caja (auth cruzada). Desvío declarado del mockup. |
| Pieza 3 — rutas MODO SOMBRA (mig 137 + edge vespa-route-shadow v3 + cron 06:25 ART) | ✅ vivo | Tabla `vespa_route_shadow` (RLS claimless→7Tres7, sin DELETE — verificado REST) + `business_config.route_shadow` (solo 7Tres7 on). Corrida REAL 12-ago: 8 tandas, 8 computadas, 0 errores de edge — 3 empates (100% match), 2 divergencias donde el sombra dice "sugerido gana" (5527/5528 y 5542/5544 — en la 2ª Manuel siguió el plan TSP y el sombra lo hubiera invertido: m2 25' vs 39'), 1 error RUIDOSO por coords incompletas (#5526, el delivery sin dirección del gate de Caja), 2 singles triviales. 2 bugs cazados iterando: `optimizedOrder:[-1]` de routes-eta con 1 intermedio + sesgo haversine-vs-Google en secuencias idénticas. Cero UI, destape con ≥4 semanas y ≥30 tandas. 🕓 revisar por SQL en ~2 semanas (primer informe de calibración). |

## Sesión 13-ago-2026 (2ª parte) — 🚪 Despacho superficie única: pieza 1 (entrar v8)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Chooser: negocio como principal + muere subtítulo de plomería | ✅ vivo | `stitle` = nombre del negocio, `ssub` = rol; el "Tu teléfono te lleva a tu sector..." eliminado. Curl externo: build `entrar-negocio-principal-2026-08-13-v8`, `bizName` en prod, 0 ocurrencias del subtítulo viejo. Teléfono mono-rol sigue directo sin chooser (entrar.html:199, sin cambio). |
| Home semáforo (pieza 0) | 📋 solo-spec | Mockup entregado a Nico 13-ago — espera dale antes de construir. |

## E2E pendientes 13-ago (agente)

E2E browser real contra prod (`737-cadete.vercel.app`) de los 🕓 sin evidencia fresca, TODO en el
tenant sandbox Grupo Pico (fixtures ZZTEST: org+PIN, 2 cadetes, settlement, printer GP, alias
`zztest-gp-e2e`, pedidos #5553/#5554). 7Tres7: cero pedidos, cero print_jobs, impresoras intactas
(el print-server físico ignora printers ajenas — verificado en server.js:439). Residuo cero
verificado con counts (13 tablas en 0, `business_config.origins` de GP vaciado, api_key de la
integración GP restaurada al hash pre-rotación del login).

| 🕓 Ítem | Veredicto | Evidencia ejecutada (13-ago) |
|---|---|---|
| **Share cierre WhatsApp desde el Pozo del despacho** | ✅ VIVO | Pozo → cierre ZZTEST CadA expandido (detalle completo en pantalla) → 📤 WhatsApp → wa.me capturado ÍNTEGRO: "📋 CIERRE DE TURNO — jue 13-08 · noche … Total cobrado: $24.000 … ➡️ TE RINDE: $2.500 … Cadete OK · despacho". Números = fixture exacto. Nota: el 🕓 original decía "share cierre WhatsApp cadete" — lo verificado es el share desde el POZO del despacho (pieza B §6-ter); el share desde la app del cadete quedó fuera de este barrido. |
| **Imprimir cierre desde el Pozo** | ✅ VIVO | Mismo detalle → 🖨️ Imprimir → `print_jobs` row real: printer ZZTEST GP, `ticket_type=full_ticket`, `_raw_text` = ticket ASCII 32-col ("CIERRE DE TURNO / Cadete OK / RENDICION (solo efectivo) / TE RINDE AL LOCAL: $2.500"), `business_id` GP, status pending. Botón solo aparece con impresora del tenant (`ensureTenantPrinter`). La impresión FÍSICA no se probó (no hay PC escuchando printers GP) — eso sigue NO-TESTEABLE-SIN-FÍSICO, pero el circuito software está entero. |
| **QR de cobro MP (fail-loudly v138)** | ✅ VIVO hasta el punto seguro | App cadete (ZZTEST CadB, pedido #5553 $7.000) → 📲 Cobrar con QR → edge `create-mp-preference` 200 con preferencia MP REAL (`preferenceId 311803591-dd054844-c465-422b-bf7e-b04f3afc2f56`, `init_point` checkout mercadopago.com.ar) → QR renderizado con el monto. SIN pago (la preferencia expira sola en 24h). ⚠️ Conocido: el edge usa el token MP GLOBAL de 7Tres7 y el ítem dice "- 7Tres7" horneado → multi-tenant MP pendiente (un cobro de otro tenant entraría a la cuenta de 7Tres7). El "pago QR real" (escaneo + webhook flip) sigue pendiente de humano. |
| **Pase de mano (mig 105)** | ✅ VIVO E2E completo | 2 contextos browser: CadA (dueño de #5553) → 🤝 Pasar → modal lista CadB online → ofrecer (confirm) → fila `order_handoffs` 'ofrecido' exp. 120s → en el browser de CadB apareció el modal "🤝 Te pasan un pedido" con countdown vivo (97s), #5553, remitente y pago → Aceptar → DB: handoff 'aceptado', `driver_id` flip A→B atómico, `assigned_to` derivado "ZZTEST CadB" (REGLA 1), audit `order_driver_changes` source='handoff' + batch_id=handoff_id. El pedido apareció en la lista de B y desapareció de A. |
| **Hora pactada E2E por link** | ✅ VIVO E2E completo | `intake-form?c=zztest-gp-e2e` (alias GP) → boca ✍️ → retiro + reloj 13:30 (ART, ≥45') → entrega → YA PAGÓ → WhatsApp remitente → enviar → `orders` #5554 pending con `scheduled_for='13:30'`, sender normalizado. Despacho: card pendiente con chip "🕐 13:30" → aceptar 15' + chip CadA (panel dos filas) → wa.me capturado: "✓ Pedido aceptado — ZZTEST CadA lo busca 13:15 **para tu pedido de las 13:30** · Pedido #5554 · Grupo Pico · Cadete OK" (lee contra la pactada ✓). Página de estados vivos del remitente: "Aceptado — lo buscan en 15 min · pedido para las 13:30" ✓. |

**No cubierto por este barrido (siguen 🕓):** share cierre desde la APP del cadete · pago QR real
escaneado (webhook flip payment_method) · impresión física del cierre · auto-entregado geofence ·
relay `/wa` desktop · panel encargado 7Tres7 · push tap en celu real.

**Hallazgo colateral (sin fix, para laudo):** el login de organizador en `/entrar` ROTA la
`intake_key` del tenant en CADA login (`recover_intake_key`) — dos organizadores del mismo negocio
logueándose se pisan la key mutuamente (el despacho la re-persiste en localStorage, pero cualquier
integración externa con la key vieja muere en silencio). En el E2E se restauró el hash original de GP.

## Sesión 13-ago-2026 (3ª parte) — 🚦 Semáforo + 📊 Histórico unificado (despacho v38, panel v179)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Home semáforo en despacho (dale + ajuste antigüedad) | ✅ vivo | Tira arriba de Pedidos: ⚠ ámbar pulsante "N demorado(s) hace X min" (el más viejo; causas: pendiente > alert_minutes O promesa accepted_at+eta vencida) con "ver ↓" que salta a la card · 🟢 "Todo en orden" · 😴 sin actividad. Pie 🛵 en curso · ✅ entregados hoy. Se refresca con el polling existente. Sintaxis verificada; curl del build v38. 🕓 ojo visual en servicio. |
| Histórico UNIFICADO del panel (dale, mockup laudado) | ✅ vivo | Murieron: selector Por cierre/Por pedido, filtros pago/zona, conflicto rango-vs-día, botón global "▶ Ver el turno". Ahora: UNA vista de cierres expandibles (pedidos con dirección/zona/método/total + pie de rendición, lazy por order_ids) · período único 7/30/90/"Un día…" (calendario solo ahí) · Replay GPS DENTRO de la fila expandida (día+turno+cadete exactos, murió el prerrequisito) · CSV único cierres+pedidos anidados. Filtros siguen aplicando solos. node --check OK; curl build v179. 🕓 ojo de Nico con datos reales. |
| Historial del despacho (calcado, sin Replay v1) | ✅ vivo | El Pozo ganó período único [Hoy/7/30/90/Un día…] (Hoy = comportamiento de siempre, título cambia a "Historial" fuera de hoy) + fecha por fila + pedidos del cierre en la fila expandida (lazy, zona por embed delivery_zones(name)). WhatsApp/imprimir intactos. Sin Replay (declarado v1). Curl build despacho v38. |

## Sesión 13-ago-2026 (4ª parte) — 🛡️ Guard clase re-marcado (#5527) + diagnóstico iOS tabs

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Guard "re-marcar un delivered es invisible" (mig 138 + Caja v30 + app v180) | ✅ vivo | 3 capas: trigger DB preserva delivered_at original + evento `re_marked` RUIDOSO (cubre APKs viejos) · app cadete y Caja con UPDATE condicional `.neq(status,'delivered')` + select() — 0 filas = toast + SIN doble incremento de total_deliveries. Fixture GP 4 casos: re-marca preserva T1 + re_marked ✓ · undo→re-marca legítimo acepta T3 sin evento ✓ · residuo cero. + `delivery_events.delivery_type` (sugerencia "undo de mostrador" aprobada — undone de pickup ya no parece anomalía de delivery). Curl: Caja v30, app v180. |
| Diagnóstico iOS/Safari sin tabs (solo estado) | ✅ explicado | NO es detección Android/Capacitor ni cache: los tabs se gatean por `staff.ui_tabs` POR PERSONA (index.html:5488) y **Manuel tiene ui_tabs=false** (toda la flota; solo la fila "Nico (prueba tabs)" está en true). El Safari de Nico reporta build v179 (al día — /reset.html era innecesario). Veredicto: DECISIÓN REGISTRADA (adopción escalonada 22-jul Nico→Manuel→flota, reversible por UPDATE) que quedó a mitad de camino, no hueco iOS. Activar a Manuel = `UPDATE staff SET ui_tabs=true` (decisión de Nico, no construido). |

## Sesión 13-ago-2026 (5ª parte) — 🎩 HATS DESCONGELADO (opción B, entrar v9) + spec multi-sucursal

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Fix hats — opción B (laudo Nico: NO / SÍ-ambas / de-a-una) | ✅ vivo | `bootWithSession` de /entrar: murió la prioridad oculta app>despacho. Una sesión viva → directo · DOS vivas → mini-chooser con los dos sombreros guardados, sin re-login (caso Alejandro: despacha Y reparte mismo celu; quien solo despacha no abre la app) · `?next=` sigue directo. Cero DB, session_epoch intacto, index/despacho sin tocar (ya eran B de facto). Laudo completo en docs/DECISION-IDENTIDAD-CADETE.md. Curl: build entrar v9. 🕓 ojo: tel de Nico con app+despacho vivos debería ver el mini-chooser. |
| Spec multi-sucursal "base + tablero" | 📋 solo-spec | `docs/SPEC-MULTI-SUCURSAL-BASE-TABLERO.md` — N tenants separados, sucursal base con tablero SOLO-LECTURA (semáforo por sucursal), cambio de sucursal vía chooser sin re-login, N consultas x-business-id + agregación front (sin tocar claim/RLS). GATILLO: primer dueño multi-sucursal real. NO construir antes. |

## Sesión 13-ago-2026 (6ª parte) — 📊 KPIs mínimos (despacho v39) + 🔑 intake_key persistente (mig 139)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| KPIs mínimos en el Pozo (mockup aprobado) | ✅ vivo | Cards Hoy vs Esta semana (pedidos · $ · ticket promedio) arriba del Historial; delivered del tenant, día operativo 6 AM / 7 días; guard cap-1000 con aviso ⚠ si trunca; falla ruidosa en card roja. Curl build v39. 🕓 ojo visual. |
| intake_key persistente (mig 139) | ✅ vivo | El hallazgo del E2E cerrado: `recover_intake_key` ya NO rota — `api_key_plain` en merchant_integrations (mismo nivel de confianza que hmac_secret, ya en claro), provision la guarda, recover devuelve la guardada; fila legacy rota UNA última vez y persiste. GATE E2E (staff ZZTEST GP): 3 llamadas → misma key ✓, hash↔plain consistente ✓, validación por hash del edge intacta; integración GP restaurada al estado pre-test, residuo cero (staff/attempts en 0). |

## Sesión 13-ago-2026 (7ª parte) — 👥 EQUIPO COMPLETO en el despacho (v40, pieza 2 de la cola)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Equipo completo (port de "Mis cadetes" del panel) | ✅ vivo | Tab Equipo ganó: ✏️ editor por fila (nombre, teléfono, **tarifa trip_fee** — vacío = base del negocio, PIN asignar/resetear/quitar, **baja SOFT**) · 📲 QR de alta general (header) y por cadete (misma lib vendored /lib/qrcode.js, mismo destino /onboard?equipo=1&biz=) · botón WhatsApp con el link · **chip de dispositivos** (device_checks + build vivo de gps_debug, espejo del panel, WV_MIN 90). E2E REST en GP con el claim exacto del despacho: alta ✓ editar+tarifa ✓ PIN set/clear ✓ baja soft ✓ **cross-tenant negado** (claim GP no toca staff 7Tres7) ✓ residuo cero (nota: DELETE por REST da 204 con 0 filas — staff sin policy DELETE, correcto; limpieza vía SQL). Curl build v40. 🕓 ojo visual de Nico en el tab. |

## Sesión 13-ago-2026 (8ª parte) — 📍 Resolutor de direcciones en el despacho (v41, pieza 1)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Corregir dirección desde el despacho (port de Caja v29) | ✅ vivo | Botón "📍 Corregir dirección" en el detalle expandido de toda card no-entregada → modal con buscar inteligente (alias ⭐ del tenant → Places 🔎 con sesgo del centro del tenant → geocode con LA ciudad del tenant) → pin en mapa (Leaflet ya cargado) → ✓ Confirmar escribe dirección+coords+zona en un update scopeado (.eq business_id) · 📌 pin a mano (manual_pin protegido) · barrios fijan zona (`zone_source='barrio_alias'`) · 💾 guardar alias del tenant. Zonas por anillos DEL TENANT (cada anillo con su centro — multi-tenant real, no el centro 7Tres7). E2E REST GP: fixture draft → confirm escribe zona GP ✓ → alias guardado con claim GP ✓ → 7Tres7 claimless NO lo ve ✓ → residuo cero. Curl build v41. |

## Sesión 13-ago-2026 (9ª parte) — 💲 Tab PRECIOS en el despacho (v42, pieza 3 + mig 140)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Tarifa base editable (mig 140) | ✅ vivo | `set_business_profile` extendido con `delivery_base_fee` (>0, ≤100000, AUDIT en business_config_changes — primera UI de edición de la base; antes solo script). Gate GP: acepta 4500 ✓, rechaza 0 y "abc" ✓, audit limpiado, GP restaurado a null. |
| Anillos arrastrables + surcharge (tab 💲 Precios) | ✅ vivo | 5º tab del despacho: mapa con anillos del TENANT (molde del onboarding: handle blanco al este, drag 200-10000m paso 50) + lista con $ por zona + Guardar (UPDATE polygon+surcharge scopeado, invalida el cache del resolutor). E2E REST GP con claim: radio 1500→1600 + surcharge 123 ✓ → restaurado 1500/0 ✓ → cross-tenant negado (zona 7Tres7 intacta) ✓. |
| Switch quién-paga-recargo | 📋 diferido | SOLO LECTURA con nota ("se habilita con la obra 6.7") — dale explícito de Nico: no activar hasta que Caja/Online/Print lo respeten. El RPC ya lo acepta para ese día. |

## Sesión 13-ago-2026 (10ª parte) — ⚙️ PERFIL DEL NEGOCIO (v43, pieza 4 — COLA COMPLETA)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Perfil en tab Precios (mockup aprobado, SIN horarios) | ✅ vivo | Sección ⚙️ Mi negocio: nombre/WhatsApp/teléfono/dirección/ciudad + 📬 aceptación (required/direct) + alerta de demora (min, refresca TENANT_META → semáforo al toque). Todo vía RPC auditado (mig 141 extiende con `intake_acceptance_mode` + `acceptance_alert_minutes`, validados 1-120; gate GP: cambio ok + 2 audit, rechazos 'x'/999, restaurado, audit limpio). Errores POR CAMPO en pantalla. |
| ⭐ Mis lugares (ABM place_aliases) | ✅ vivo | Lista con tipo (⭐/🏘 + zona de cobro), ✏️ editar (nombre + dirección; pin/zona se corrigen desde el buscador — declarado), 🗑 **baja SOFT**, ➕ agregar (geocode en la ciudad del tenant → zona por anillos → insert). Cache del resolutor se invalida en cada ABM. E2E REST GP con claim: RPC no-op changed=[] ✓ alta ✓ edición ✓ baja soft desaparece de activos ✓ residuo cero. |
| 🏁 COLA DESPACHO-SUPERFICIE-ÚNICA: COMPLETA | ✅ | Semáforo (v38) · Historial (v38) · KPIs (v39) · Equipo completo (v40) · Resolutor (v41) · Precios/zonas (v42) · Perfil (v43). Pendiente estructural declarado: switch quién-paga (6.7) · horarios (Capa 2 storefront). |

## Sesión 13-ago-2026 (11ª parte) — 📌 Deuda registrada: push huérfano post-gate APK

| Qué | Estado | Detalle |
|---|---|---|
| Push de avisos al cadete (obra 30-jul) | ⚠️ vivo-pero-HUÉRFANO | Construido sobre PWA — y CORRECCIÓN con dato (13-ago, UAs de gps_debug): la flota ya era >99% APK la semana del 30-jul (Manuel 100%, Fernando solo 21 fixes Chrome accidentales después), o sea NACIÓ huérfano; v177 solo lo oficializó. La obra ejecutó un pendiente anotado ('push PWA') sin re-validar la superficie contra los datos de la flota, aunque su propia acta ya advertía el WebView sin PushManager. Atenuante: ~70% del circuito (trigger/edge/tabla/lógica app-visible) sirve tal cual para FCM. Para la flota real = **FCM nativo** (~2 días: plugin Capacitor + tabla tokens + edge a FCM + rebuild/redistribución vía /apk). **GATILLO: cuando se confirme que el cadete PIERDE pedidos con la app cerrada/guardada (dato de calle pendiente de Nico). No antes.** |
| Barrido "¿qué más quedó colgado del lado PWA?" (lección) | ✅ ejecutado | Huérfanos reales: push + setAppBadge (misma obra FCM; iOS = camino PWA instalada). Degradan sin daño operativo: wakeLock (el GPS del APK es plugin nativo) y navigator.share (botón secundario feature-detected). beforeinstallprompt ya gateado por v177. Lección permanente en memoria: `feedback_unificacion_apk_barrer_pwa.md` — toda unificación de superficie barre los features de la superficie que muere ANTES del gate. |

## Sesión 13-ago-2026 (12ª parte) — 🧭 Navegación de dueño (despacho v44)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Renombres de tabs (Flota→Mapa · Pozo→Plata · Precios→Negocio ⚙️) | ✅ vivo | Solo labels/títulos ("Plata de hoy"); ids y lógica intactos. E2E browser prod: tabbar muestra Pedidos/Equipo/Mapa/Plata/Negocio, scroll lateral = 0 (flex:1, los 5 entran siempre). |
| Cargar pedido COLAPSADO + lazy-load | ✅ vivo | Botón "➕ Cargar pedido ▾" (46px); el iframe queda en about:blank hasta el primer despliegue (src recién ahí, verificado), colapsa y re-expande. |
| E2E mobile (fixture GP #5563 pendiente hace 25') | ✅ | Login org ZZTEST → despacho → semáforo "⚠ 1 demorado hace 15 min" (ajuste antigüedad con dato real: 25'−10' umbral) → primera card top 314px = ABOVE-THE-FOLD (viewport 740) → "ver ↓" cae EN LA CARD (outline ámbar, en viewport), no en el form. Captura `scratchpad/e2e-nav-v44-mobile.png`. Nota honesta: Chrome desktop no baja de 500px de ancho de ventana (pedimos 360); entre 360-500 no hay breakpoints — columna única igual, conclusión sostenida. Residuo cero (order/staff/attempts=0, key GP restaurada ck_2da5a05). |

## Sesión 13-ago-2026 (13ª parte) — 🚪 DOS ENTRADAS: CADETE y NEGOCIO (entrar v11 + despacho v45) — mandato Nico, E2E con SU cuenta

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Puerta única = 2 conceptos | ✅ vivo | `/entrar` muestra SOLO 🛵 CADETE (repartir) y 🏪 NEGOCIO (operar → despacho SIEMPRE). Multi-negocio = paso 2 (elegir cuál). El desdoble v10 murió a las horas. Mini-chooser de sesiones con los mismos 2 conceptos. |
| Panel degradado a herramienta | ✅ vivo | El panel dejó de ser ENTRADA. Vive como "🧭 Panel avanzado" dentro de ⚙️ Negocio del despacho (solo tenants panel_enabled), con RE-PIN → handoff one-shot (contrato cadeteok_handoff_v1 intacto, regla Sprint 6.1). |
| E2E con la cuenta REAL de Nico (browser prod) | ✅ 4/4 | (1) 2302515656 → chooser = EXACTAMENTE 2 opciones · (2) NEGOCIO+PIN → despacho "7Tres7 Restaurante / Nico", semáforo y pedido real del día · (3) ⚙️→Panel avanzado+re-PIN → panel completo (Envíos/Inteligencia/…/Vespa, $38k, zonas) — nota: un intento previo rebotó por un prompt colgado del DRIVER del test, no del código; reproducido instrumentado = 0 errores · (4) CADETE → app nueva con tabs Envíos/Mi Turno/Perfil (ui_tabs=true aplicado a su fila cadete). Capturas nico-1..4 en scratchpad. |
| Causa raíz del "no veo nada" (auditoría) | ✅ explicada | Sus filas: cadete en la cadetería de PRUEBA de julio (tabs apagados → pantalla vieja) + encargado 7Tres7 (→ panel). La puerta le mostraba 3+ opciones y ninguna llevaba al despacho. |
| Efectos declarados | — | Su login NEGOCIO provisionó la integración de intake de 7Tres7 (primera vez; "Cargar pedido" del despacho ahora crea pedidos REALES que imprimen — es el comportamiento correcto de un negocio real). Su fila cadete vive en `cadete-nico-424ba0` (vacía): si quiere repartir EN 7Tres7, es un alta en Equipo. Epoch de SU fila cadete bumpeado por el test (sin víctimas). Sesiones del browser de prueba limpiadas. |

## Sesión 16-ago-2026 (madrugada, 5ª parte — CIERRE) — 🎬 Replay 3D de la noche real + mascota en moto (gemini-playground)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Repo AISLADO `NicoHernaez/gemini-playground` (público; SOLO demos, cero conexión con producción) con: index.html (mockup MapLibre Gemini) · **sim.html = REPLAY 3D de la noche del 15-ago con datos reales** (23 entregas + 601 pts GPS de Manuel/Fernando horneados en data.js estático — SIN nombres de clientes/direcciones completas/montos por ser repo público) · mascota Cadete OK en moto como marker (tinte hue por color de cadete, badge letra, sombra neón, espejo según rumbo) · fuentes Gemini en gemini-src/ | ✅ vivo | URL pinneada: https://rawcdn.githack.com/NicoHernaez/gemini-playground/f3d29be/sim.html — render verificado en browser (mascotas, trails, semáforo de pedidos, contadores cruzados vs DB: 20:34→3 ent+1 curso exacto). Capturas preview-sim-*.png. ⚠️ lección: raw.githack cachea /main/ agresivo → compartir SIEMPRE la URL con hash de commit (rawcdn). Receta para hornear otra noche: SQL de orders+delivery_locations → script python del 16-ago → data.js → push. |
| Timeline recortada al fin real del servicio (el GPS post-servicio inflaba el replay 2 h) | ✅ | data.js t1 = última entrega + 10 min. |

## Sesión 16-ago-2026 (madrugada, 4ª parte) — ✅ chips AUTO en Plata + 🔒 gate de aceptación por flag (v82 + app v184)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Auditoría SOLO-LECTURA pedida por Nico (2 dudas): (1) el panel viejo mostraba CUÁLES auto-entregados en el desglose; (2) ¿la card [5'][15'][30'] aparece en la app de Manuel? | ✅ diagnóstico | (1) encargado.js FASE 3 listaba "✅ Auto-entregados (N): #…" via delivery_events; el despacho no consultaba delivery_events — gap de migración. (2) La app tenía gate hardcodeado (business_id ≠ 7Tres7) → Manuel JAMÁS la vio (0 aceptaciones en DB); PERO el DESPACHO no gateaba: los pedidos de Online pasan por pending 0,5-5,8 min (medido) y le mostraban a Nico botones que pisaban a Caja. |
| Dale 1 (v82): chips "auto" + resumen "N de M se marcaron solas (geofence)" en el desglose EN VIVO de Plata y en el expandido de cierres; un `undone` posterior lo saca del set | ✅ vivo | Test pre-deploy con sesión solo-lectura sobre DATOS REALES: Manuel "7 de 14" con los 7 chips exactos vs delivery_events (8 autos − 1 undone #5732). Captura `test-v82-plata-auto-chips.png`. Curl v82. |
| Dale 2 (v82 + app v184+sw): gate por `intake_acceptance_mode` — despacho 'direct' = card "⏳ entrando · Lo confirma la Caja" SIN botones; 'required' = panel completo; app cadete gatea por el flag real (hardcode 7Tres7 queda de cinturón, fail-soft a 'required') | ✅ vivo | Test lado a lado direct/required con renderOrder real: `test-v82-gate-direct-required.png` (direct sin acceptBtn ✓, required completo ✓). Curls v82 + v184 + sw v184. |
| Auto-entregados de la noche 15-ago (consulta Nico) | ✅ informado | 9/23 autos (Manuel 8/14 = 57%, Fernando 1/9 = 11% — coincide con su APK dormido); 2 undone (uno con triple-tap, guard #5527 sin re-marca ✓); 2 "dudoso" avisados y resueltos a mano; 0 falsos positivos. |

## Sesión 16-ago-2026 (madrugada, 3ª parte) — 🌌 TEMA AURORA en todo el despacho (v73/v74, dale Nico)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Proceso mockup-primero: 3 opciones de estilo futurista (🧊 VIDRIO / 💡 FLOTANTE / 🌌 AURORA) en `docs/mockup-futurista.html`, armadas de las referencias Pinterest de Nico | ✅ | Capturas `preview-futurista-{A,B,C}*.png`. **Laudo Nico: AURORA** + "el ícono del negocio (pin violeta) es el estilo que me gusta, pero más chico" + "ojo que Cargar pedido no desaparezca". |
| v73: pin violeta 58→44px (base 74→56) | ✅ vivo | Curl `despacho-pin-achicado-2026-08-16-v73`. |
| v74: TEMA AURORA en las 5 pestañas — bloque CSS al FINAL del style (pisa tokens por cascada, cero cambios de estructura/lógica). Fondo #04050a + luces aurora (solo desktop por perf) · cards #0e1626/#1c2940 · tab activo neón azul · pendientes glow ámbar pulsante (reduced-motion ok) · CTA Cargar pedido brillante · Fleet retonado (sidebar/sheet/chips) | ✅ vivo | Deploy post-servicio ("ya terminaron los cadetes, dale para adelante"). Curl externo `despacho-aurora-2026-08-16-v74` + piezas (TEMA AURORA/pendGlow/auto-fill 310px). |
| Queja Nico con captura: Pedidos no entran + negro muerto → **grilla a todo el ancho** (`#app` suelta max-width en Pedidos; `#ordersList` = grid auto-fill 310px, cards colapsadas expanden en su celda) | ✅ vivo | CSS en el mismo bloque v74; el mockup lo demostró con 12 pedidos en 2 filas a 1920px. |
| v75 (3 ajustes de Nico sobre v74): paleta de cadetes → FAMILIA VIOLETA del pin (FL_COLORS: 8 tonos violeta/magenta/índigo/celeste, chau naranja/verde) · Pedidos desktop full-width real (cargador cerrado = 1 columna, botón compacto + grilla ~6×280px; abierto = split 420/resto) · tabs reordenados Mapa·Pedidos·Plata·Equipo·Negocio (ids/lógica intactos) | ✅ vivo | Curl externo `despacho-violeta-tabs-grid-2026-08-16-v75`. |
| v76 (aclaración de Nico sobre v75: "me refería al BRILLO, no a la familia del violeta"): FL_COLORS restaurada a la paleta variada (naranja/verde/amarillo… vuelven) y las fichas de cadete heredan el ACABADO del pin — gloss 3D + resplandor neón en el color propio (`.flCad::after` + glow currentColor) | ✅ vivo | Curl externo `despacho-cadetes-brillo-2026-08-16-v76`. Lección de proceso: "tonalidad o estilo" era ESTILO — ante ambigüedad de un dale estético, confirmar con una muestra antes de barrer una paleta entera. |
| v77: FIX cargador abierto (captura Nico — el formulario caía en la columna gigante; placement explícito: cargador IZQ 480px, semáforo+lista DER ancha) + pines de direcciones con glow reforzado | ✅ vivo | Curl `despacho-cargador-fix-pines-glow-2026-08-16-v77`. |
| v78: tildes de ENTREGADOS con el acabado del cadete que entregó (gloss + glow en su color; ya llevaban el color, faltaba el estilo) | ✅ vivo | Curl `despacho-entregados-brillo-2026-08-16-v78`. |
| 🧪 Playground Gemini aislado: repo `NicoHernaez/gemini-playground` (público, SOLO mockups para mirar) — mockup MapLibre 3D visible en https://raw.githack.com/NicoHernaez/gemini-playground/main/index.html | ✅ vivo | Render verificado en browser (canvas WebGL ok, captura `preview-gemini-playground-maplibre.png`). Dio origen al pendiente "Mapa 3D MapLibre para marketing". |
| v79/v80/v81 (bucle de reportes de Nico EN VIVO — regla nueva aplicada: "ejecutá y PROBÁ cada cosa"): arranca en MAPA + ↻ con toast y refresh del mapa (v79) · Negocio 3 columnas (v80) → v81 columnas REALES con wrappers .pcol (el grid desalineaba "Mi negocio" y dejaba huecos — 2 iteraciones de grid descartadas en test local) · CONTRATO del mockup en Pedidos: cards #num+$precio neón+cliente+chips de estado con color + KPIs del día (supersede el encabezado solo-direcciones del 23-jul) | ✅ vivo | **Testeado ANTES de deploy** con sesión local sembrada + renderOrder real inyectado: `test-v81-negocio-3col.png` / `test-v81-pedidos-cards.png`. Curls externos v79/v80/v81. |
| 🕓 Captura de Nico | ⏳ | Fila única en PENDIENTES (v81: aurora + brillos + cards mockup + KPIs + Negocio parejo). |

## Sesión 16-ago-2026 (madrugada, 2ª parte) — 🎨 Mapa CLÁSICO+NEÓN (v71/v72) + Plata desglose EN VIVO

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Dale de Nico sobre mockups: "clásico como default y neón en el selector" (+ 4 pedidos: contraste manzanas · barrios manuales · sin cadetes fuera de servicio · Plata sin candado de cierre) | ✅ construido | Selector: 🗺️ Clásico (default) · 🌙 Neón · 🛰️ Satélite · 🧭 Google; nombres viejos guardados migran solos (`FLV_LEGACY`). Filtros por variante en CSS via clase `flvClasico`/`flvNeon` en #fleetMap, SIEMPRE en el pane (lección v63). Curl externo: `despacho-mapa-clasico-neon-plata-vivo-2026-08-16-v72` + 12 hits de piezas nuevas (flvClasico/flLocalBase/pozoLiveToggle/voyager_nolabels). |
| Pin violeta 3D protagonista (58px + base anillos, z 340/360) · gotas ROJAS 3D con nº (sin asignar gris) · luz cálida solo Neón · halo blanco de etiquetas en claros | ✅ vivo | Mismo CSS/valores validados en el mockup comparador con tiles reales (capturas preview-mapa-v70-*). v69 enterraba el pin con zIndexOffset -100 — reporte Nico con captura. |
| 🏘 barrios = chip manual persistido (`despacho_barrios`, default OFF) — mata el duplicado con el nombre horneado del tile claro | ✅ vivo | flBarrioLabels ahora agrega/quita según flag; el tile claro conserva su nombre chico (inseparable de los nombres de calles). |
| 👻 todos los cadetes: mapa muestra SOLO en servicio (roster hoy ∨ pedidos activos ∨ señal <2h ∨ seleccionado) | ✅ vivo | `flCadEnServicio()` en flRenderCadMarkers; sidebar/Equipo siguen completos (el semáforo vive ahí). |
| Plata: desglose por cadete EN VIVO sin cierre (pedido Nico en servicio) | ✅ vivo | Filas del "día en vivo" expandibles → pedidos del día operativo desde orders (hora · dirección · método con color · total · en-curso ámbar); respeta ventana/turno/cadete; re-render del en-vivo re-llena el desglose abierto. |
| 🕓 Captura de Nico (mapa v72 + desglose abierto) | ⏳ | Fila en PENDIENTES. |

## Sesión 16-ago-2026 (madrugada) — 🔥 FUEGO en servicio: a las 00:00 el tab Pedidos "arrancó de cero" (despacho v70 + app v183)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Reporte Nico 00:xx EN SERVICIO ("se cerraron las sesiones" → corrigió: "los pedidos arrancaron, la cuenta sigue abierta, falta conexión entre tabs") | ✅ diagnosticado | Sesiones NUNCA se cerraron: cron de la DB limpio a las 00:00 (solo geocode/handoff/autodeliver/stock, todos succeeded; auto-close-noche NO corrió). Causa real: `loadOrders()` del tab Pedidos usaba `artDay()` = corte a MEDIANOCHE; Mapa/Plata ya cortaban 6 AM → a las 00:00 Pedidos se vació y los tabs "se desconectaron". Hermana del bug del roster (v33) que aquel fix no barrió. |
| Fix despacho v70: Pedidos = día operativo 6 AM + artDay() ELIMINADO (nadie puede reusar el corte a medianoche) | ✅ vivo | SQL de evidencia: pedidos delivery del día operativo = **23**, visibles con el corte a medianoche = **1**. Curl externo: `despacho-pedidos-dia-operativo-2026-08-16-v70`. |
| Barrido de hermanas (misma clase): tira "auto-entregados hoy" de la app cortaba a medianoche | ✅ vivo | app v183 + sw v183 (se mueven juntos): `_renderAutoStrip` → `startOfOperationalDayART()`. `loadOrders` de la app ya estaba bien (6 AM). Curl externo v183 + sw v183. |
| 🕓 Verificación física | ⏳ | Fila en PENDIENTES: próxima madrugada en servicio, Pedidos no se vacía a las 00:00. |

## Sesión 15-ago-2026 — 🎨 Mapa look GEMINI (despacho v69, dale Nico con imagen de referencia)

> Nico pidió cambiar la parte gráfica del Mapa en tiempo real y trajo el mockup: una imagen
> generada en Gemini + código React/react-leaflet de Gemini. El código NO se pegó (el despacho
> es vanilla single-file); se adaptó el LENGUAJE DE DISEÑO. La imagen fue el dale.

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Calles del fondo oscuro: AZUL → VERDE NEÓN (filtro del pane `flRoadsPane`, hue-rotate 178°→62°) | ✅ vivo | Preview con tiles reales de GP: `screenshots/preview-mapa-look-v69-gemini.png` (avenidas verde fuerte, calles chicas grafito, nombres amarillos intactos, barrios lila intactos). Curl externo prod: build `despacho-mapa-look-gemini-2026-08-15-v69` + 7 hits de las piezas nuevas (flLocal/hue-rotate(62deg)/flLive lv). |
| Local = pin VIOLETA 3D pulsante con anillo amarillo (`.flLocal`, reemplaza 🏪) | ✅ vivo | CSS adaptado del `custom-purple-pin` de Gemini; pulso con guard `prefers-reduced-motion`. Visible en el preview. |
| Pines de pedidos con brillo 3D (`.flPin::before` gloss + glow) | ✅ vivo | **LO QUE QUEDÓ AFUERA del mockup (declarado):** el mockup los tenía TODOS ROJOS; se conservó el color POR CADETE porque empareja pin↔ruta↔cadete (funcional). Si Nico los quiere rojos igual, es un toque. |
| Anillos de zona más presentes (weight 1.6→2, opacity .75→.8) | ✅ vivo | Colores verde→ámbar→rojo ya existían en `flApplyZones` y coinciden con la imagen — sin cambio de datos. |
| Sidebar Cadetes estilo slate (pedido explícito "que siga estilo") | ✅ vivo | `#fleetSide` #0f172a, cards #182234 con hover, stats centradas con Cobrado esmeralda, chip "EN VIVO" esmeralda con borde (clases nuevas en `flLiveLabel`), pedidos activos como cards con precio esmeralda, chips overlay con blur, carrusel mobile y `.flWarn.gry` al mismo tono. |
| Selector de 4 fondos + zoom fluido + flSmooth + semáforo APK | ✅ intactos | El cambio es solo filtros/CSS/markers — los filtros siguen EN EL PANE (lección v63), los otros 3 fondos no se tocaron. |
| Mockup de 6 paletas (obra previa al código de Gemini) | 📋 registrado | `docs/mockup-mapa-look.html` — paletas conmutables sobre tiles vivos; quedó como herramienta para futuros ajustes de tinte. |
| 🕓 Captura de la pantalla de NICO (regla 14-ago: curl no alcanza) | ⏳ | Fila nueva en PENDIENTES. |

## Sesión 14-ago-2026 — 🗺️ FRENTE 1 de la reparación post-migración: tab Mapa = Fleet completo (despacho v46-v48)

> Contexto: Nico auditó con capturas la migración al despacho superficie única y encontró 5
> frentes perdidos/rotos (Mapa cascarón · Plata en cero · chips vs hora pactada · zonas layout ·
> desktop). Orden laudado: Mapa → Plata → pactada → zonas → desktop. **Regla nueva NO NEGOCIABLE
> (en memoria permanente): cada frente lleva mockup + dale ANTES de código, y cada obra cierra
> con CAPTURA de la pantalla de Nico (cuenta real, tenant 7Tres7) — el curl solo no alcanza.**

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Tab Mapa v46: Fleet completo portado (mockup aprobado con dale + 2 ajustes) | ✅ vivo | Mapa protagonista full-height: cadetes con color/pulso/señal/beak · pines numerados por orden de reparto · entregados ✓ por zona (visibles de entrada, laudo) · rutas por calles (routes-eta, cache 60s/120m, fallback recta gris ruidosa) · zonas + pin local · refresh 8s SOLO con el tab abierto (el "hace 6 hs" congelado murió: el v45 nunca refetcheaba CADETES) · carrusel mobile / sidebar 316px desktop con números del día, alertas GPS con wa.me y pedidos activos CLICKEABLES→centra el mapa (ajuste A) · detalle bottom sheet: rendición por turno ☀️/🌙/todo, "te rinde $X", en curso con resolutor 📍 propio del despacho, entregadas, 🧭 Recorrido (snap-to-road + badge aproximado fail-loud), WhatsApp, imprimir cierre (ticket 32-col reusado), cerrar turno idempotente · día operativo 6 AM (rosterDay) — artDay cortaba el turno noche a medianoche. Multi-tenant real (centro del tenant, todo scopeado BIZ); panel intacto. **CAPTURAS CUENTA REAL NICO** (browser prod, sesión su fila encargado 7Tres7): mobile con 11 entregas reales de la noche 13-ago ($306.600) `scratchpad/nico-v46-mapa-mobile.png` · detalle Manuel "te rinde $154.300" (números cuadran: 200.800 ef − 44.000 base − 2.500 zonas) `nico-v47-detalle-manuel.png` · desktop mapa+sidebar `nico-v47-mapa-desktop.png` · ciudad completa `nico-v48-mapa-ciudad-completa.png`. Curls externos v46/v47/v48. |
| v47: fix z-index del bottom sheet | ✅ | Cazado EN la captura E2E: los panes de Leaflet (z 400-1000) tapaban el sheet (z 60). #fleetMapWrap gana stacking context (z-index:0) + sheet a z-1100. Captura post-fix. |
| v48: encuadre inicial = toda el área de reparto | ✅ | Reporte de Nico EN VIVO ("faltan los extremos de la ciudad y barrios"): fitBounds del anillo más grande + cadetes, ya no solo cadetes. Captura: Pueblo Nuevo/Barrio Sur/aeropuerto visibles, zoom 12. |
| Panel avanzado: PRIMERA card de ⚙️ Negocio | ✅ vivo | Veredicto de la auditoría: el botón EXISTÍA (v45) pero era el último elemento de la 3ª sección, gris, a 3 pantallas de scroll — Nico no lo encontró. Ahora: card destacada borde rojo arriba de todo, "Abrir con PIN →" (mismo re-PIN/handoff). El catch mudo de initPrecios ahora es ruidoso (toast). Captura `nico-v47-panel-avanzado.png` (getBoundingClientRect top=69px). |
| Fase 2 declarada (NO construida, no desapareció en silencio) | 📋 | Arrastrar pines para corregirlos + sugerencia de zona Vespa en el detalle (finas para touch). El resolutor 📍 ya cubre la corrección. |
| 🕓 pendiente de servicio real | — | Rutas por calles y pines de pedidos ACTIVOS no se pudieron ver con datos reales (0 en curso a la hora del E2E — madrugada); verificar esta noche con reparto vivo. Ídem 🧭 Recorrido (ver hallazgo GPS abajo: anoche no hubo trail que dibujar). |

## Sesión 14-ago-2026 (2ª parte) — 💰 FRENTE 2: tab Plata EN VIVO (despacho v49-v50)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Card "El día en vivo" (mockup aprobado + laudo KPIs-filtran) | ✅ vivo | Sale de `orders` entregados reales — con cero cierres ya no se ve cero (el bug del dale: "Nico veía todo en cero mientras Manuel repartía"). Desglose 💵🏦📱 + "por cobrar" ámbar de lo en curso (solo hoy) + fila por cadete con su color. Fuera de hoy = "Movimiento del período". Falla ruidosa en card roja; guard cap-1000. |
| Filtro por CADETE (chips) que filtra TODO el tab | ✅ vivo | En vivo + cierres + KPIs responden al chip (laudo: KPIs filtran). **CAPTURA CUENTA REAL:** chip Manuel → KPIs pasan a "HOY · MANUEL" y la semana baja de 92/$3.015.500 a 66/$1.958.700 — `nico-v50-plata-filtro-manuel.png`. Eje sucursal preparado como barra de dimensiones (spec multi-sucursal; se suma cuando exista el 2º local, no construido). |
| "Hoy" = día operativo 6 AM (rosterDay) en Plata y KPIs | ✅ vivo | artDay cortaba a medianoche → a las 00:30 del turno noche la Plata se vaciaba en pleno servicio. Evidencia real en la captura: 02-03 ART y el tab muestra las 11 entregas/$306.600 de la noche del 13 (el semáforo viejo con artDay muestra 0). `nico-v49-plata-en-vivo.png`. |
| Cierres como registro (sección propia + balance total) | ✅ vivo | Lista/expandir/WhatsApp/imprimir INTACTOS; header con "balance total $X"; los 3 totales viejos solo-de-cierres murieron (los reemplaza el en-vivo). Copy del vacío: "el movimiento de arriba no los espera". |
| v50: color de cadete estable entre tabs | ✅ | Cazado en captura (Manuel verde en Plata, ámbar en Mapa): flColor se asigna al cargar el equipo (orden por nombre), no por aparición. Curls externos v49/v50. |

## Sesión 14-ago-2026 (3ª parte) — 🕐 FRENTE 3: aceptación con hora pactada = UN botón (despacho v52)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Card pendiente CON pactada → botón único "✓ Confirmar para las HH:MM" (mockup aprobado) | ✅ vivo | Chips 5'/15'/30'/45' quedan SOLO sin hora; fila de cadetes §7-quater intacta. E2E browser prod en sandbox GP (fixture ZZTEST #5590 pactado 21:00, residuo cero verificado orders=0/staff=0): card ámbar SIN pulso rojo + botón único + 0 chips de minutos + semáforo "🟢 Todo en orden" con el pactado lejano en curso → captura `gp-v52-pactada-un-boton.png`. Un toque → toast "✓ Confirmado para las 21:00" → DB: `confirmed`, **`accepted_eta_minutes` NULL** (murieron los minutos ambiguos), `accepted_at` seteado. Curl externo v52. **Nota de método:** captura en sandbox GP y no en 7Tres7 porque 7Tres7 es modo `direct` (jamás ve pendientes) y rige `feedback_no_test_orders_en_7tres7` (pedido sintético = impresión física). |
| WhatsApp del pactado (laudo: con hora de búsqueda) | ✅ vivo | `msgAceptado`: "✓ Confirmado para las 21:00 — [Cadete] lo busca 20:45 · #N · [Negocio] · Cadete OK" (salida = pactada − 15' fijo). Verificado por código + toast; el texto wa.me exacto queda 🕓 de un envío real. |
| Semáforo y card ámbar: la pactada MANDA | ✅ vivo | Confirmado con pactada → demorado recién si pasó SU hora (antes: aceptado 18:00 "30'" → falso demorado 18:30). Pendiente pactado LEJANO (>45') → sigue arriba esperando aceptación pero sin pulso rojo ni semáforo ámbar. Evidencia en la misma captura (semáforo verde con 1 en curso pactado). |
| Hermana declarada (NO construida) | 📋 | La app cadete (index.html) tiene la misma card de aceptación con chips (gated fuera de 7Tres7) — el mismo patrón botón-único debe portarse ahí. No desaparece en silencio: obra corta aparte. |

## Sesión 14-ago-2026 (4ª parte) — 🗺️ FRENTES 4+5: zonas mapa-protagonista + desktop (despacho v53) — 🏁 LOS 5 FRENTES COMPLETOS

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Zonas: el mapa manda (frente 4, mockup aprobado, laudo "60% + lista abajo") | ✅ vivo | El mapa de 300px murió: celu 56dvh (los anillos enteros con sus 4 manijas — captura `nico-v53-zonas-mobile.png`, mapa real 473px) · compu mapa a TODA la altura (sticky) + columna de datos 320px: Panel avanzado, tarifa, $ por zona editables, perfil, lugares — captura `nico-v53-negocio-desktop.png` con las zonas reales de 7Tres7 (1600/2200/2800/3500m, $0/500/1000/1500). initPrecios sin cambios (ids intactos). |
| Desktop Plata y Equipo (frente 5, mockup aprobado) | ✅ vivo | Patrón columna-de-controles + contenido protagonista (molde de Pedidos): Plata = controles+en-vivo+KPIs izq (sticky) / cierres der (`nico-v53-plata-desktop.png` con el día real) · Equipo = alta+QR+leyenda izq / lista completa der con fijos 📌 y roster intactos (`nico-v53-equipo-desktop.png`, Manuel fijo L-D visible). Pedidos y Mapa ya tenían el suyo — declarado sin cambio. En celu todo se apila igual que siempre (secciones partidas con ids, misma DOM order). |
| Bug transversal de tabs desktop | ✅ muerto | La barra se decidía UNA vez al cargar → ventana angosta agrandada = tabs abajo para siempre. Ahora matchMedia con listener de change: verificado EN VIVO en el E2E (resize 390→1440 sin reload → `tabsArribaSinReload: true`). |
| 🎁 Texto wa.me del pactado (cierra el 🕓 del frente 3) | ✅ | La pestaña relay `/wa` del E2E capturada con el texto ÍNTEGRO: "✓ Confirmado para las 21:00 — lo buscan 20:45 · Pedido #5590 · Grupo Pico · Cadete OK". |
| 🏁 REPARACIÓN POST-MIGRACIÓN: COMPLETA | ✅ | Los 5 frentes del dale de Nico (14-ago) cerrados en el día: Mapa v46-v48 · Plata v49-v51 · pactada v52 · zonas+desktop v53. Todos con mockup+dale previo y captura verificada. |

## Sesión 14-ago-2026 (5ª parte) — 🌙 Mapa look comando + suave (despacho v54, dale Nico)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Fondo OSCURO default (CARTO dark) + selector de 4 fondos | ✅ vivo | El dale sumó el punto real: el mockup aprobado era oscuro estilo comando y el construido salió OSM claro (regresión declarada del contrato visual). Ahora CARTO dark default + selector Oscuro/Google/Satélite/Claro (bottomright), elección persistida por dispositivo (`despacho_map_base`). **Captura cuenta real Nico:** `nico-v54-mapa-oscuro.png` — mapa negro, calles finas, anillos y cadetes encima. |
| Deslizamiento suave tipo Uber | ✅ vivo | `.flSmooth` transition transform 1.1s linear en los markers de cadetes; apagada durante zoom (`.flZooming`) y con prefers-reduced-motion. Verificado: 5 markers con la clase en prod. Curl externo v54. |

## Sesión 14-ago-2026 (10ª parte) — 🖥️ Mapa borde a borde + zoom fluido + labels (despacho v59-v60, 4 ajustes Nico)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| 1 · Full-bleed desktop (dale original incumplido: "mapa a todo el ancho + sidebar 316px") | ✅ vivo | Con el Mapa abierto el contenedor suelta max-width/padding (`body:has(#pane-flota.on)`): mapa desde el píxel 0, 1589px de ancho a 1920 (viewport − sidebar 316 − scrollbar), sidebar como panel pegado al borde derecho, footer muere. v59 usó el truco 100vw y desbordaba 8px de scrollbar — cazado por medición y corregido en v60 (:has, exacto: scrollLateral 0). |
| 2 · Zoom fluido tipo Google Maps | ✅ vivo | zoomSnap 0.25 + zoomDelta 0.5 + rueda progresiva (wheelPxPerZoomLevel 90) + zoom/fade/marker animations. Verificado: options.zoomSnap 0.25 en prod. |
| 3 · Etiquetas anti-colisión | ✅ vivo | Nombre CORTO (primera palabra — "suplente cadete" tapaba media ciudad) + cadetes a <80px en pantalla reparten direcciones (abajo/arriba/der/izq), re-evaluado en cada render y zoom/paneo. En la captura: SUPLENTE arriba, ALE derecha, MANUEL abajo — sin pisarse. |
| 4 · Colores calles/nombres | — | NO tocados (dale: quedó bien). |
| Captura de cierre | ✅ | `nico-v60-mapa-fullbleed.png` (cuenta real, monitor 1920×1080): ciudad completa borde a borde con barrios en amarillo, anillos, cadetes, ✓ del día. Mediciones: left 0 / 1589px / sidebar 316 / scroll lateral 0. Curls v59/v60. |

## Sesión 14-ago-2026 (14ª parte — CIERRE DEL DÍA) — 📤 dingbats v182/v67 + ↻ v68

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Cierre a dingbats (dale Nico) | ✅ vivo | Detalle en la fila tachada de PENDIENTES: app v182 + despacho v67, wa.me pre-fix 12×� / post-fix CERO, preview de WhatsApp limpio capturado (`zz-v182-wame-limpio.png`). |
| ↻ refresca el tab activo (reporte Nico "no anda en negocio") | ✅ vivo | loadAll() no tocaba ⚙️ Negocio → el botón parecía muerto ahí. Ahora re-corre initPrecios si Negocio está abierto + invalida el cache del semáforo APK. Verificado browser cuenta real: click ↻ en Negocio → PRECIOS_MAP recreado, tarifa re-leída (4000), 4 zonas re-renderizadas. Captura `nico-v68-refresh-negocio.png`. Curl v68. |
| 🧹 BARRIDO DE PENDIENTES al cierre (regla nueva, 1ª aplicación) | ✅ | Tachados hoy con evidencia: share-cierre-app-cadete · emojis-mangleados. Sin ítems nuevos huérfanos. Quedan activos los gatillos de ESTA NOCHE (rutas/pines en vivo · trail Manuel · captura Ordenar Viajes · reportes 1ª noche tabs) y el resto según su fila. |
| **Estado final del día:** despacho v45→**v68** · app cadete v180→**v182** (+sw) | — | 24 builds en el día: 5 frentes de reparación + look comando (azul/amarillo/lila) + full-bleed + semáforo APK + Plata métodos + Ordenar Viajes + dingbats + fixes. Todo con mockup-dale-captura. |

## Sesión 14-ago-2026 (13ª parte) — 📤 Share del cierre del CADETE verificado + 💰 Plata: conteos y colores por método (v66)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Share del cierre de la APP del cadete (huérfano del barrido) | ✅ MUERTO con evidencia | E2E ZZTEST GP, detalle en la fila tachada de PENDIENTES. Respuestas a Nico: (1) texto ÍNTEGRO y matemática perfecta (conteos por método, TE RINDO explicado, TOTALES suma-de-cuentas); (2) destino: "Cierre completo" → wa.me SIN destinatario (el cadete elige el chat) · por contraparte con teléfono aprendido → chat DIRECTO al negocio · modal de elección solo con 2+ contrapartes · "Otras apps…" nativo. ⚠ Hallazgo nuevo a PENDIENTES: el redirect de WhatsApp manglea los emojis del cierre (�). Confirmación física opcional: Manuel esta noche. |
| Plata v66: conteo "(n)" por método (regresión 1 vs panel viejo) | ✅ vivo | "El día en vivo": 💵 (7) $200.800 · 🏦 (1) $18.400 · 📱 (3) $87.400 (7+1+3 = las 11 reales ✓, formato de la app cadete portado). Desglose del cierre: "(n)" rellenado al cargar los pedidos del expandido (settlements no guardan cantidades — el conteo sale de los orders, deuda conocida esquivada). |
| Plata v66: colores de siempre por método (regresión 2) | ✅ vivo | Efectivo VERDE · MercadoPago AZUL · transferencia VIOLETA en: día en vivo, desglose del cierre y columna método de PEDIDOS DEL CIERRE (antes todo gris). **CAPTURA CUENTA REAL** `nico-v66-plata-metodos.png`: cierre Manuel·mediodía expandido ("💵 Efectivo (1) $38.000" verde, "Te rinde al local $33.500") + de regalo el cierre REAL de la noche (Manuel · 10 ent. · $268.600, creado por el cron auto-close 02:00). Curl v66. |

## Sesión 14-ago-2026 (11ª parte) — 🔵🟡💜 Enroque final de colores + barrios reales (v61-v64)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Enroque aclarado: calles AZULES quietas · nombres de calle AMARILLO FUERTE · BARRIOS en LILA | ✅ vivo | v61 fue malinterpretación (calles doradas — "el azul no se movía") y se revirtió. Estado final: tinte de labels con brightness/contrast arriba (nombres de calle al dorado pleno) + **24 barrios REALES de GP curados desde OSM** (Frank Allan, Don Bosco, Pacífico, Carlos Berg, La Loma…) como capa propia lila en coordenadas exactas — la etiqueta lila con sombra negra tapa la amarilla del tile (imposible separar barrios/calles por CSS en un solo tile). barrios.js NO se usa (nombres del plano ≠ barrios reales). Guard multi-tenant <25 km del centro GP. Captura `nico-v64-mapa-final.png`. |
| Zoom bruto: causa raíz muerta | ✅ | Los filtros de color se aplicaban a CADA tile (cientos de imgs → jank). Ahora viven en UN pane por capa (createPane + will-change; ojo: Leaflet recorta el sufijo "Pane" de la clase — v63→v64) + zoomSnap 0 (fraccional continuo) + rueda fina. |

## Sesión 14-ago-2026 (12ª parte) — 📵 SEMÁFORO DE APK (despacho v65, dale + 2 laudos Nico)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Clasificación por evento NATIVO del motor GPS (la señal que no miente) | ✅ vivo | Estados: 🟢 activo (<48 h de motor nativo — laudo) · 🟡 dormido (lo tuvo, >48 h sin arrancar) · 🟡 APK viejo (WebView sin motor) · 🔴 usa navegador sin APK (pulsante) · ⚪ sin chequeo. El UA del último login NO se usa como señal primaria (la fila de Manuel figuraba Windows por la PC del local). Carga en loadDevData (cache TTL 10 min), también desde el Mapa. |
| Chip en Equipo (todos) + 💬 wa.me MANUAL prellenado | ✅ vivo | **CAPTURA CUENTA REAL con el estado de la flota:** ale 🔴 "usa navegador, sin APK" · Cami "sin chequeo" · Manuel "✓ APK activo" (motor habló hace 27 h — buena noticia para hoy) · Fernando "dormido desde el 11/8" · suplente "dormido desde el 20/7" — `nico-v65-semaforo-apk-equipo.png`. Mensajes: instalación (link /apk) o "abrí y entrá de nuevo". Jamás envío automático (laudo). |
| Mapa: grita SOLO por el roster de hoy (laudo) | ✅ verificado | Banda de alertas del Mapa consultada en vivo: 0 avisos APK — el roster de hoy es Manuel (activo); el rojo de ale queda en Equipo sin ruido en el Mapa. Cuando Fernando trabaje (fijo V/S/D) su "dormido" aparecerá solo. Curl externo v65. |

## Sesión 14-ago-2026 (9ª parte) — 🖥️ Vista monitor (despacho v58)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Monitores grandes usan el ancho | ✅ vivo | Nico mira el Mapa en el monitor de la compu: a 1920px el contenedor 1180px dejaba negro muerto. ≥1600px → max-width 1720px; el mapa pasó de ~815 a 1354px de ancho. Captura cuenta real 1920×1080: `nico-v58-mapa-monitor.png` (grilla azul de toda la ciudad + toponimia amarilla + anillos + sidebar). Curl v58. |

## Sesión 14-ago-2026 (8ª parte) — 🔵🟡 Calles azules + nombres amarillos (despacho v56-v57, dale Nico)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Calles AZULES + toponimia AMARILLA en el fondo oscuro | ✅ vivo | El pedido exacto de Nico ("amarillo para los nombres o números de las calles y azul para las calles"). Técnica: el fondo oscuro pasó a DOS capas CARTO (dark_nolabels = calles / dark_only_labels = nombres) teñidas por CSS por separado — sepia→hue-rotate 178° para el azul de calles, sepia+saturate para el dorado de nombres. v57 subió el brillo del trazado (en v56 la grilla quedaba apagada — cazado en captura). Captura cuenta real: `nico-v57-mapa-tron.png` — grilla de General Pico en azul eléctrico, "Calle 9/10/24/27", "General Pico", "PACÍFICO" en amarillo dorado. Curls v56/v57. El selector de fondos sigue: Google/Satélite/Claro intactos. |

## Sesión 14-ago-2026 (7ª parte) — 🌈 Mapa neón (despacho v55, dale Nico)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| Contraste neón sobre el negro ("amarillo fuerte claro, azul fuerte o verde claro fuerte en nombres y líneas") | ✅ vivo | Paleta neón (amarillo/azul/verde al frente) · nombre del cadete SIEMPRE visible bajo su ficha en su color con sombra negra (tooltip permanente sin globo, 5 labels en prod) · rutas weight 5 opacity .85 · anillos opacity .75 · tiles oscuros con brightness/contrast/saturate. Captura cuenta real: `nico-v55-mapa-neon.png`. Curl v55. |

## Sesión 14-ago-2026 (6ª parte) — 🛵 APP CADETE: Ordenar Viajes v181 (mockups + laudos Nico) + ✅ receptor GPS verificado SANO

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| ✅ Test URGENTE del receptor GPS (pedido Nico pre-servicio) | ✅ SANO | POST por el camino EXACTO del APK (edge ingest-location, anon key, body del plugin) con cadete ZZTEST → HTTP 201 `{"inserted":1}` → fila en `delivery_locations` con `recorded_at` mapeado (v4 intacto) → trigger propagó a `staff.last_location_at`. **Veredicto: ninguna migración del 13-14 rompió nada — faltó EMISOR** (el 13 no se usó el teléfono, dato de Nico). Esta noche con el APK logueado hay Mapa en vivo + auto-entregados. Probe borrado. |
| Pin del minimapa grande con Nº de parada (laudo) + etiqueta #pedido·$ | ✅ vivo | Pin 38px forma gota con el número de PARADA en 17px + etiqueta "#5593 · $12.000"; suelto = 📍; local del TENANT (no más 7Tres7 hardcodeado — multi-tenant) y más grande. Captura `zz-v181-minimapa-pin2.png`. |
| Origen inteligente (laudo: ≥1 en camino = posición actual) | ✅ vivo | Nada en camino → local del tenant · en camino → GPS <5min · sin fresco → local CON AVISO en el modal ("🏪 desde el local (sin GPS fresco)" — capturado). El link multi-stop lleva `&origin=` explícito + travelmode=driving — E2E: origin = centro de GRUPO PICO (multi-tenant ✓), no 7Tres7. |
| Reorden manual arrastrando (el humano manda) | ✅ vivo | ⠿ por pointer events (dedo/mouse) → al soltar, ETAs recalculadas por Google EN TU ORDEN (optimize:false; falla = badge estimado, nunca silencio) → chip "Tu orden ✏️" + "↺ Volver al orden original" + botón "Abrir MI orden". E2E prod browser (tabs GP): orden invertido → 13min/5,1km recalculado ✓ capturas `zz-v181-modal-orden.png` / `zz-v181-modal-mi-orden.png`. |
| Registro del orden elegido (alimenta el sombra Vespa) | ✅ vivo | Al abrir Google Maps con orden propio: `delivery_order` 1..N vía RPC set_order_delivery_position (verificado en DB: 5593=1/5592=2/5591=3, y la lista de la app se reordenó sola) + `gps_debug` ev `orden_manual_cadete` con `orden:[5593,5592,5591]` ✓. |
| Método/cierre | — | E2E ZZTEST en GP (laudo: NO tocar la fila real de Manuel — el login ajeno expulsa su APK). Residuo cero verificado (orders/staff/gps_debug/queue GP = 0). Build v181 + sw v181 JUNTOS (regla), curl externo ambos. **🕓 pendiente físico: captura en el celu real de Manuel — la hace Nico post-servicio.** |

### 🔴 HALLAZGO COLATERAL GRAVE (14-ago, cazado por el E2E del Recorrido): el ring buffer GPS murió el 13-ago

- **Dato duro:** `delivery_locations` no recibe NI UNA fila desde el 13-ago 02:16 ART (última de
  toda la tabla). Anoche (1ª noche con tabs): **0 auto-entregas vs 8 antenoche**; sin trail
  tampoco corren vespa-pin-learn, rutas sombra ni el Recorrido. `staff.last_location_at` de
  Manuel SÍ se actualizó hasta las 23:57 → corría el camino WEB (`_bgSavePosition`, que solo
  escribe staff), no el nativo.
- **Diagnóstico por telemetría (gps_debug):** último evento nativo = Manuel `native_http` 23:29
  ART del 12-ago, build v177, UA Android SM-G610M (su APK). Desde el 13-ago mediodía, TODOS los
  eventos de la fila "Manuel" vienen con UA iPhone/Windows (los dispositivos de las pruebas de
  tabs del 13-ago) — la fila real de Manuel se usó para probar. **Causa más probable: la sesión
  única (mig 131, last-login-wins) EXPULSÓ al APK de Manuel cuando su fila se logueó en otros
  dispositivos; el APK quedó deslogueado y el motor nativo Transistorsoft muerto.** No es bug del
  código de tabs; es el epoch + probar con filas reales. RLS de la tabla intacta (anon insert ok).
- **CORRECCIÓN de Nico (14-ago, en vivo): "al mediodía y a la noche hoy no se usó el
  teléfono"** — el 13-ago los repartos se marcaron sin la app del cadete. Eso simplifica el
  diagnóstico: trail vacío y 0 auto-entregas son consecuencia directa (no hay bug nuevo del
  APK); la "sesión Manuel" en Windows/iPhone eran las pruebas + la PC del local corriendo el
  tracking web (por eso staff.last_location_at se movía con el pin clavado en el local).
- **Acción física (ojo Nico):** cuando el teléfono vuelva al servicio, Manuel abre el APK y
  ENTRA DE NUEVO (por si el epoch de las pruebas lo expulsó) → verificar por SQL que
  `delivery_locations` recibe filas apenas entre.
- **Lecciones anotadas:** (1) NUNCA probar con filas reales de cadetes — fixtures ZZTEST (el
  13-ago se usó la fila de Manuel); (2) deuda falla-ruidosa: cuando el epoch expulsa a un APK,
  el tracking muere EN SILENCIO — el warning "sin señal" del panel/despacho lo muestra recién a
  los 5 min y nadie lo mira de noche; candidata: aviso explícito "X quedó deslogueado del APK".

## Sesión 13-ago-2026 (14ª parte) — 🛵 TABS PARA TODA LA FLOTA (dale Nico)

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| ui_tabs=true flota completa 7Tres7 | ✅ vivo | Manuel, Fernando, Cami, ale, suplente (los 5 activos; Bauti/Seba inactivos quedan para su reactivación). La app relee el flag en cada apertura → el APK lo toma sin reinstalar. Reversible POR PERSONA al instante (update → vista vieja) si alguien se marea en servicio. La adopción escalonada del 22-jul llegó a destino: Nico (13-ago) → flota (13-ago, mismo día). 🕓 primera noche de servicio con tabs = HOY — ojo a los reportes de los cadetes. |

## Sesión 8-sep-2026 — ✅ Entregados abajo + ↶ Deshacer entrega 15 min (mig 149) + Ordenar viajes se guarda al soltar (app v188)

> Contexto: obra pedida por el orquestador sobre el diagnóstico de la app cadete (entregados escondidos en el
> historial colapsado · tira de auto-entregados ENCIMA de las cards en curso · deshacer solo para auto y con RPC
> sin verificar al caller · orden de viajes que se perdía al cerrar el modal). Laudo Nico: **15 minutos** para
> deshacer, **bloqueado si el pedido ya está en un cierre**, vale para auto Y manual.
> ⚠ La sesión arrancó con la premisa "martes = local cerrado" y NO era así (ver PENDIENTES): la mig 149 se
> aplicó a las 13:30 ART en servicio; PostgREST verificado sano después.

| Qué | Estado | Verificación EJECUTADA |
|---|---|---|
| **A · "✅ Entregados hoy (N)" SIEMPRE visible debajo de las cards en curso** (tab Envíos; `section-delivered-today`, `_renderDeliveredToday` reemplaza `_renderAutoStrip`): todos los entregados del día operativo, auto Y a mano, `delivered_at` desc; card compacta hora 24h · # · cliente · dirección corta · $ con color de método · chip auto / a mano / en cierre. La tira "Auto-entregados hoy" (v92) murió fundida acá; "Historial de hoy" de Mi Turno intacto | ✅ vivo (v188) | Browser local, sesión fake + 6 pedidos inyectados a `renderOrders`: orden de secciones `section-deliveries → empty-state → section-delivered-today` ✓, 3 entregados (auto/a mano/en cierre) con chips correctos ✓, sin scroll lateral (scrollWidth 485 < 500) ✓, 44 px en todos los botones ✓. Captura `screenshots/test-v188-entregados-hoy.png` |
| **B · Acciones sobre entregado + ↶ Deshacer entrega (mig 149 `delivery_undo`)**: 📞 Llamar · 💬 WhatsApp · 🧭 Navegar (mismo `openNavigation`, pin exacto 📍 si `manual_pin`) y "↶ Deshacer entrega · X min" SOLO dentro de los 15 min y si no está en un cierre (`delivery_settlements` del día). La RPC re-verifica todo con la credencial de la sesión (id + teléfono + `session_epoch`; encargado = mismo negocio), rechaza con RAISE claro y revierte a delivering descontando `total_deliveries`; 'undone' lo pone el trigger 119 → el motor no re-marca. `autodeliver_undo` (anon sin checks) DROPEADA. La barra de 5 min de auto-marca usa la RPC nueva. `create_print_jobs_for_order` v7 leído en DB: solo imprime pending/draft→confirmed/preparing → delivered→delivering NO reimprime | ✅ vivo (v188 + mig 149 aplicada) | Smoke SQL transaccional con rollback (fixture ZZTEST grupo-pico, residuo cero = 0 staff / 0 orders / 0 undone): teléfono falso → "Sesión no válida" ✓ · epoch viejo → "Tu sesión venció" ✓ · otro cadete → "no es tuyo" ✓ · 40 min → "Pasaron más de 15 minutos… (hace 40 min)" ✓ (también para encargado) · en cierre → "ya está en un cierre" ✓ · OK → delivering + delivered_at NULL + 1 undone + total_deliveries 3→2 ✓ · repetir → "no figura entregado" ✓. Browser: click → `delivery_undo` con {id, teléfono, epoch 5} ✓ → toast "↶ #9903 volvió a "en camino". El auto-entregado no vuelve a dispararse en este pedido: marcá Entregado a mano." ✓ · RAISE → toast "No se pudo deshacer: …" ✓ · PGRST202 → "Deshacer entrega se activa después del cierre de hoy" ✓. Curl anon a la RPC con ids falsos → 400 P0001 "Sesión no válida" ✓ |
| **C · Ordenar viajes**: el orden se **guarda al soltar** y al tocar **▲▼** (RPC `set_order_delivery_position` 1..N + toast "Orden guardado ✓" + estado visible en el modal; falla = toast + aviso rojo), independiente de "Abrir en Maps" (que queda como acción separada + red de seguridad); botones ▲▼ de 44×44 por fila sin scroll lateral; el drag ya NO se bloquea durante el recálculo de ETA (se encola; una respuesta vieja para un orden que ya cambió se descarta; el render espera a que el dedo suelte); la fila **sigue al dedo** con `translateY` | ✅ vivo (v188) | Browser local con `routes-eta` y `db.rpc` stubbeados (1,5 s de latencia): ▼ en fila 1 → orden 2,1,3 + RPC `2→1, 1→2, 6→3` al instante ✓ · drag de la fila 3 DURANTE el recálculo (`busy=true`, `translateY(-25px)` a mitad de gesto) → orden 6,2,1, recálculo y guardado encolados ✓ → final: ETAs recalculadas en el orden nuevo, "✓ Orden guardado", RPC `6→1, 2→2, 1→3` ✓. Capturas `screenshots/test-v188-ordenar-viajes.png` / `-guardado.png` |
| Deploy | ✅ | curl externo 8-sep 16:47 UTC (13:47 ART): `build-id 2026-09-08-entregados-deshacer-orden-v188` + `sw.js` → `737-cadete-v188` + 12 hits de las piezas nuevas (`section-delivered-today`/`delivery_undo`/`_rtPersist`/`data-rt-up`) en prod · sw `737-cadete-v188` + build-id movidos juntos · 0 mojibake · `node --check` de los 3 inline OK |

**LO QUE QUEDÓ AFUERA (declarado):** (1) el ⚠️ "Problema" que tenía la tira vieja de auto-entregados no se portó a las cards de entregados (Problema vive en la card en curso; si hace falta sobre un entregado, es un toque); (2) sin captura de celu real todavía (fila en PENDIENTES); (3) ⚠ regla nueva de calendario (martes abierto) en PENDIENTES.

: diseño laudado + ARRANQUE construido (onboard v21 + arranque.js)

Contexto: primera sesión con Superdesign (plugin) y trabajo remoto (notebook/iPhone por RDP+Tailscale, ver memoria). Spec de origen: `docs/SPEC-ONBOARDING-PERMISOS-EXPERIENCIA.md` (8-ago).

| Pieza | Estado | Verificación |
|---|---|---|
| Diseño completo del capítulo (canvas Superdesign proyecto `abeb4227`, 8 drafts + storyboard de 12 pasos) | ✅ laudado por Nico | Orden: alta → instalar → **arranque** (te llegan · te ordena · cerrás el día) → **dejá tu teléfono listo** (ubicación · verificado · batería · retoques · probá tu GPS) → listo · re-entrada. Cierre con pills mediodía/noche/todo y formas de pago con los colores de `PAY_CATEGORIES`. Estado local: `.superdesign/resume.json` (versionado). |
| Prototipo interactivo del arranque (artifact privado, probado en Playwright móvil) | ✅ | Dale de Nico ("me encantó", "la de viajes quedó espectacular"). Copiado COMO EN WHATSAPP (menú Responder/Copiar/Reenviar), logo verde del otro lado del globo, guardar y sumar pedidos, ruta con drag y demo automática. |
| **`arranque.js`** (módulo nuevo, ES5, sin deps; `CADETE_ARRANQUE.mount(root,{baseFee,zones,multiNegocio,onDone,onSkip,onProgress})`) — 4 pantallas: te llegan · te ordena · **cobrás por distancia** (pedido de Nico mid-sesión: "faltó el plano de distancias y precios") · cerrás el día (+ desglose por negocio, pedido de Nico: "la página de diferentes negocios también está buena") | ✅ vivo en onboard v21 | Tarifa base + anillos del TENANT por **RPC definer `wizard_equipo_zonas` (mig 144, aplicada 2-sep)**: `delivery_zones` tiene RLS y la anon key veía 0 filas. Smoke anon: 7Tres7 → 4 anillos (1,6 / 2,2 / 2,8 / 3,5 km · +0/500/1000/1500) + base 4000 ✓ · NULL → 0 filas ✓. Fallback ruidoso (console.warn) con ejemplo genérico si la RPC falla. Progreso en `localStorage.onboard_arranque_v1`. |
| **onboard.html v21**: paso `e1b` entre "la app" y "permisos"; wizard pasa de 5 a 6 puntos; `eqGo` renumerado (permisos=3, GPS=4, listo=5); títulos "3 · Permisos" / "4 · Probar mi GPS"; `loadBaseFee()`; falla ruidosa si `arranque.js` no carga | ✅ | E2E Playwright 390px sobre el archivo real: E0→E1→**arranque** (menú WA ✓ copiar ✓ pegar ✓ armado ✓ guardar 1 ✓ → viajes con demo automática que reordena ✓ → cierre con base $4.000 de la DB ✓ → "Dale, dejemos el teléfono listo" → **permisos renderizado**, 4/6 puntos) · 0 errores de consola · sin scroll horizontal · `git diff --stat` chico (sin mojibake). |
| Deploy v21 | ✅ curl externo: build-id `onboard-arranque-2026-09-02-v21` + `arranque.js` 200 | — |
| **`permisos.js`** (módulo nuevo, ES5; `CADETE_PERMISOS.mount(root,{D,guides,bg,onDone,onGoInstall,onProgress})`) — capítulo "Dejá tu teléfono listo": Ubicación (verificable) → Batería (confirmada; APK abre el diálogo del sistema) → Retoques de tu marca (guias-gps.js, acordeón hecho/pendiente con "Cómo llegar") → Probá tu GPS (E3). Reusa el CSS `.ar-scope` de arranque.js (`injectCSS()` compartido). Estado en `localStorage.onboard_gps_steps_v1` (retoques por marca, `bat` en cajón `_comun`) + `onboard_brand_override` | ✅ vivo en onboard v22 (`renderPerms()` monta el módulo; legacy queda como fallback iOS/ausente) | E2E Playwright 390px: chips y estilo compartido ✓ · Ubicación "Figura sin permiso" con camino a mano abierto en web ✓ · Batería "Ya lo hice" → "Confirmado por vos" ✓ · Retoques: cambio de marca a Samsung → 4 retoques, 2 marcados → "2 de 4 hechos", CTA "Probá tu GPS igual → Te faltan 2" ✓ → E3 visible, 5/6 puntos ✓ · 0 errores · sin scroll horizontal. Subtítulo nuevo en "Así te llegan los pedidos": "Tenés 3 maneras de cargar tus envíos…" (pedido de Nico). |
| Deploy v22 | ✅ curl externo: build-id `onboard-permisos-2026-09-02-v22` + `permisos.js` 200 (24 KB) | commit `2115984` |

**LO QUE QUEDÓ AFUERA del mockup (declarado):** (1) el capítulo de permisos (pasos 6-10) sigue siendo el `renderPerms()` de v20 — es la próxima obra; (2) los chips con nombre del capítulo ("Tus pedidos · Ubicación · Batería · Retoques") todavía no reemplazan los puntos del wizard; (3) telemetría por paso solo local; (4) el camino "cadete solo" no usa el arranque nuevo. Todo en PENDIENTES.

## Tramo 16-sep → 6-oct-2026 — registrado el 6-oct desde la auditoría `ESTADO-ACTUAL-2026-10-06.md` (no se había anotado en ningún doc)

> Fuente: git `origin/main` + base (consultas SELECT del 6-oct). Marcas: VERIFICADO / INFERIDO / NO VERIFICADO.

| Fecha | Qué salió | Evidencia |
|---|---|---|
| 11–16 sep | Vespa e intake-vision caídos por **crédito de Anthropic agotado** (16 errores). OK desde el 17-sep | VERIFICADO (`vespa_api_usage`) |
| 16 sep | `intake-vision` de Opus 4.8 a **Sonnet 5** (edge v12) | VERIFICADO (commit `d8d6f45` + edge actualizada 16-sep) |
| 28–29 sep | **Hardening RLS P0** en Cadete: sesión firmada `x-sesion-token` (app/entrar/despacho), `cadete_claim_session_v2`, `comercios_publicos`; v189→v190 (merge `01b4d2f`), v191 (renovar firma; también arregló el drag del pin, que daba 401), v192 (el token no viaja a las edges: vuelve la ruta por calles). Base: Brigada 00071–00087 | VERIFICADO (commits + objetos en la base). Archivos SQL llevados a main de Brigada el 6-oct (`APLICADAS-HARDENING-2026-09-28.md`) |
| 29–30 sep | Cron `handoff-expirar` falló 1.418 veces hasta la 00087 | VERIFICADO (`cron.job_run_details`) |
| 30 sep | 00092/00095: anon pierde lecturas de `rls_shadow_*`, `business_config` (columnas sensibles) y `admin_users` · edges routes-eta/snap-to-road/places-lookup a v17/v17/v11 (+`x-sesion-token` en CORS) | VERIFICADO. Código de esos edges llevado a main el 6-oct |
| 1 oct | **Alerta URGENTE encargado→cadete**: 00099 (tabla `driver_alerts` + RPC), 00104 (repetición c/40 s, tope 15 min), 00105 (interruptor por cadete; **Manuel excluido**: su J7 muestra "Cadete OK se detuvo"). App v192→v195, despacho v87→v193→v195, push-notify v3→v14. Laudo Nico en la prueba real: tecla visible solo mientras haya algo sin ver | VERIFICADO (27 alertas desde el 1-oct, todas enviadas, vistas y con ack) |
| 2 oct | **v196** + push-notify v15: canal `pedidos_aviso` con sonido (el aviso de pedido nuevo sonaba mudo con la app cerrada) | VERIFICADO (`index.html:8` = `sw.js:1` = v196) |
| 30 sep → 6 oct | **Sin publicar:** v197 (`feat/pin-por-rpc-6oct`, mig 00093) · v198 (`fix/cadete-acceso-firmado`, mig 00121) · bloqueo de versión vieja (`feat/cadete-bloqueo-version-vieja`, sin reserva) | VERIFICADO (ramas + COORDINACION) |

**Métricas al 6-oct (30 días):** auto-entrega 58,1 % (211/363), 1 falso positivo (#8134), 74 avisos sin confirmar, 27 dudosos · Vespa US$2,23 (28 % del tope de 8) · 0 comercios externos reales · 0 altas de onboarding desde el 28-jul · Fernando transmite GPS 24/7 · Manuel sin GPS desde el 4-oct 15:04.

**Correcciones a esta lista:**
- El overload de 2 argumentos de `match_zone_by_coords` **ya no existe** en la base (VERIFICADO 6-oct).
- "Resetear los 4 PIN de cadete": hoy **ningún cadete activo tiene `pin_hash`** (solo Anabella, inactiva). El riesgo de pass-the-hash queda para los encargados.

### Etapa 0 de la hoja de ruta (6-oct) — trazabilidad, sin tocar la base
- Brigada: SQL 00071–00088 + `descartadas/` + `seguridad/` + `ventas_canon/oleada0` en **main** (`c3d1e8b`, 6-oct ~14:20 ART, dale Nico), con manifiesto `supabase/migrations/APLICADAS-HARDENING-2026-09-28.md`. Originales respaldados en `backup/hardening-rls-original` (`1bc382d`).
- Cadete: código desplegado de routes-eta v17 / snap-to-road v17 / places-lookup v11 en **main** (`4b3fe64`, 6-oct ~14:20 ART). **Verificado por sha256**: lo desplegado = main (bajado con `supabase functions download`).

### Etapa 1.1 (6-oct) — auto-close-shifts con secreto de cron
- Diagnóstico: la edge no exigía nada (`verify_jwt=false`, sin chequeo); solo la llaman los jobs 2 y 10 de pg_cron (`pg_net`, sin `Authorization`), confirmado en logs 3→6-oct. Con `dryRun` exponía la plata de todos los tenants.
- **A — Brigada 00124 APLICADA** (6-oct 14:17 ART, en servicio por decisión de Nico: sin efecto operativo): secreto `cron_auto_close` en Vault (generado adentro de la base) + `public.fn_edge_cron_secret_ok` (definer, solo service_role). Verificado: falso con valores inválidos, verdadero con el correcto, anon/authenticated sin EXECUTE.
- **B — Brigada 00125 APLICADA** (6-oct 14:18 ART): jobs `auto-close-noche`/`auto-close-mediodia` mandan `x-cron-secret` leído de Vault en cada corrida (el valor no queda escrito en `cron.job`). Horario/usuario/body sin cambios. ⏳ Verificar que la corrida de las 02:00 del 7-oct dé 200 en `net._http_response`.
- **C — PENDIENTE** (rama `feat/auto-close-cron-secret`, `4ec5268`): la edge exige el secreto; sin él → 401, incluido dryRun. Deploy 7-oct 02:10–10:00 ART, solo si la corrida de las 02:00 dio 200. Smoke: corrida 16:30 en vivo + llamada real SOLO con `dryRun:true` y sin secreto → 401 (autorizada por Nico). Rollback: redeploy del código de main (sha256 `84bda282…`).

> ⚠ Corrección de horas (6-oct 19:5x): las horas anotadas antes salían de Git Bash `TZ=America/Argentina… date`, que en esta PC devuelve UTC. Las reales (verificadas con `now()` de la base) son 3 h antes; ya corregidas arriba.

### Tanda "las cuatro en bucle" (6-oct 19:37–20:0x ART, dale Nico, en servicio por decisión de Nico)
- ✅ Verificación previa: la corrida de **auto-close-mediodia 16:30** ya salió con `x-cron-secret` y dio **200** (cerró Manuel, 3 entregas).
- ✅ **S1 — Brigada 00126 APLICADA 19:39 ART**: REVOKE a public/anon/authenticated de `fn_autodeliver_eval_order`, `fn_autodeliver_sweep`, `trg_fn_autodeliver_on_location`, `autodeliver_health`, `aprobar_plus`, `rechazar_plus`, `cadete_plus_pendientes`, `handoff_monitor`, `lock_and_claim_geocode_batch`, `enqueue_geocode_for_order`. Rollback probado antes en transacción (permisos idénticos por `aclexplode`; solo cambia el orden del texto). Verde: 6 ticks seguidos de autodeliver-sweep OK, `eval_order(p_apply=false)` OK como postgres, GPS entrando, anon sin EXECUTE.
- ⛔ **C — NO deployada**: el deploy de edge functions a producción quedó bloqueado por el control de permisos de la sesión. Código listo en `feat/auto-close-cron-secret`; requiere que Nico lo autorice o lo deploye. La edge actual sigue sin chequeo (el cron ya manda el secreto).
- ✅ **R-1 — Brigada 00127 APLICADA 19:47 ART**: `delivery_routes` (cortada, audiencia staff, sin legacy), `delivery_locations.route_id`, trigger fail-soft en `order_driver_changes`, trigger BEFORE fail-soft en `delivery_locations` (route_id + active_order_ids), cron `delivery-routes-sweep` (minutos impares). Probada completa en transacción descartada sobre el pedido de prueba #4820 (asignar/reasignar intactos, ruta abierta/cerrada `reassigned`, punto con route_id y active_order_ids, rollback limpio, residuo 0). La prueba cazó 2 bugs del diseño (orden FK transicion→cortes; alias `r` ambiguo). ⏳ falta la primera asignación real.
- ✅ **H1 — Brigada 00128 APLICADA ~19:50 ART**: hitos `arrived_pickup`/`left_pickup` en `delivery_events` (sombra; no toca orders ni sus triggers), cron `pickup-shadow-sweep`. Probado en transacción sobre 5 pedidos reales del 3-oct: 9 hitos con lat/lng/accuracy, segunda pasada 0 (idempotente), sweep sin errores. ⏳ falta el primer pedido real nuevo.
- ✅ **00129 APLICADA**: borrados 3 `pin_hash` no activos de 7Tres7 (decisión Nico), respaldo interno en `seguridad.respaldo_00129_pin_hash` (sin acceso anon) + rollback probado. Queda 1 (encargado activo de 7Tres7) → se rota en V1.

### Noche 6/7-oct (post-cierre, dale Nico)
- ✅ **C deployada ~20:09 ART**: auto-close-shifts exige `x-cron-secret`; dryRun con secreto 200 / sin secreto 401; sha256 desplegado = main `7787401`.
- ✅ **Vigilancia en vivo**: primera ruta real #8156 (20:47, +#8159), 17 asignaciones de la noche todas con ruta (0 `sweep_heal`), puntos GPS con `route_id`+`active_order_ids`, primera auto-entrega post-S1 #8156 (20:53, monitor 106 OK), hitos H1 desde 21:07. 0 errores de cron, 0 rollbacks.
- ✅ **00133 fix H1**: el hito solo vale entre asignación y entrega (`post_delivery_min=0`); 4 hitos falsos de #8156/#8159 (vuelta al local post-entrega) borrados con respaldo; los otros 15 pedidos re-evaluados: coinciden.
- ✅ **00130 sumar pedido a ruta** (posición = max activo + 1, fail-soft) · ✅ **Caja v47.24** (Enviar/dropdown/undo sueltan `delivery_order`) · ✅ **00131 settlement 8a0c8967** (cash 18.000 / other 37.500 / balance −21.500 → el local le debe $21.500 a Manuel; saldar a mano) · ✅ **00132** cron zombie dado de baja.
- ⏳ **En espera de Nico**: v200 `fix/navegar-ios` (Navegar en iPhone: `geo:` no existe en iOS → universal link de Google Maps; publicación bloqueada por permisos) · v199 `feat/despacho-excepciones-y-trazado` (preview, falta captura) · 00134 `aceptar_pase` suelta delivery_order (bloqueado por permisos, SQL listo) · V1 (00093) con Nico presente; la rama Caja 00093 (v47.23) quedó detrás de v47.24 → rebasar/renumerar.
- 🔎 **iPhone/auto-entrega (cuenta Ana/Nico)**: confirmado límite de iOS web — 13 puntos en ~80 min, huecos de 7–27 min, nada después de 22:04; solo #8158 tuvo puntos a <50 m (motor: dudoso por hueco). Mejoras posibles: max_gap del dwell medido desde la llegada (lógica, no config) y fix al volver a primer plano en la web.

## Tramo 13 → 14-dic-2026 — despacho v217 → v228: pestañas Ajustes, 🧠 Vespa y 🧭 Avanzado (registrado 14-dic)

- ✅ **v217–v218 ⚙️ Ajustes** (compacta, 3 columnas) · **v221** Negocio + Ajustes fusionados en una sola pestaña (Mi negocio · Envíos y zonas · Lugares); sin datos repetidos, un solo «Guardar cambios».
- ✅ **v222 reparto por afinidad**: 👥 Equipo recibe «Reglas del equipo» (extras de cadetes + WhatsApp de soporte) y «Rendimiento por cadete» (7/30/90 días); 💰 Rendición recibe el histórico de cierres (totales, planilla CSV, ▶ recorrido GPS). **v223** fixes de seguridad: CSV a prueba de fórmulas + nombre del cadete escapado en el recorrido.
- ✅ **🧠 Vespa aprende de los viajes** (Brigada migs 00160–00165): corpus de armado (329 viajes, noches de Manuel solo ×2), trayecto de 10 noches prolijas (32 viajes), Charla con preguntas diarias 06:50 que leen la respuesta de Nico y repreguntan solo para confirmar. **v220** sesión vencida → pide PIN de nuevo (el camino viejo sin token tapaba sesiones vencidas; su cierre va con el «corte final»). **v224** pestaña Vespa portada fiel a las maquetas (Lo que aprendió · La noche · Charla · Noches de Manuel · En vivo).
- ✅ **🧭 Avanzado** (PIN una vez, solo en memoria): **v225** 📋 Historial de pedidos (cualquier fecha, filtros, CSV, ✏️ Dirección / 🗺️ Pin con el resolutor del despacho, 📍 pines a revisar) · **v226** 📊 Números (KPIs + rankings zonas/barrios/horas/días/cadetes/clientes/pagos, hora AR y día operativo) + mapa de clientes mudado desde Vespa · **v227** ✏️ Zonas avanzado (vista de anillos con envío total + barrios; botón que abre el editor del panel directo en Editor sin re-pedir PIN vía `cadeteok_enc_tab_v1` one-shot en encargado.js; el editor NO se duplicó) · **v228** fix de seguridad: nombre del barrio escapado en el tooltip.
- Verificación: cada versión probada en local con datos reales (1440 y 390) y curl externo con el build-id en prod. **Sin captura de Nico todavía** (ver PENDIENTES).

## Tramo 14-dic-2026 (lunes, local cerrado) — v229 + Google caído + pines conocidos (registrado 14-dic)

- ✅ **despacho v229**: chip rojo en Pedidos para delivery sin zona (3 min de gracia): «📍 sin ubicación — poné el pin» / «⚠ sin zona — revisá el pin» → abre el resolutor. Solo avisa, no bloquea.
- ✅ **routes-eta v18 → v21** (ver PENDIENTES): cache compartido 3 min (10 min «Ordenar viajes»), freno de cupo, límite por conexión y total (migs 00166/00167), sin cambios en pantallas.
- 🔴 **Google 403 desde el 14-dic 06:25** en rutas, geocoder y snap (no pagado). El sistema sigue: rutas en línea recta, geocoder cae a Nominatim (casi no encuentra General Pico) → pin a mano.
- ✅ **Pines conocidos sin Google**: process-geocode-queue **v17** + mig **00168** `ubicacion_manual_conocida` (mismo cliente + misma calle y número, solo pines puestos a mano; en 60 días: 110 pedidos, 101/105 a <150 m) · **213 direcciones** con pin a mano desde junio grabadas como fijas en `geocode_cache` (se dejaron afuera 12 con un solo número).
- ✅ **geocode v22** + mig **00169** `geocoder_estado` (Google caído desde / volvió) → lo lee **Caja v47.41** (franja roja «Google no está ubicando direcciones», chip «PONÉ EL PIN», «📌 Ubicar pin a mano» como botón principal). UA de Nominatim sin datos personales (commit 5220bda).
- Caja del día (no es Cadete, solo contexto): v47.42 mesas se cobran en Salón · v47.43 categorías cruzadas («🥡 Para llevar» en mesa / «🍷 Productos de salón» en mostrador y delivery).
