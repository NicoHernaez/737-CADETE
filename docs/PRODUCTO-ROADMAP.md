# Cadete OK — Roadmap de producto (single-tenant hoy → SaaS vendible)

> Norte de los próximos meses. Ordena la visión completa que definió Nico en fases con
> dependencias. **Separado** de las mejoras del tenant actual (auto-entregado/Vespa/segment/
> backfill — esas van aparte, NO están en el camino de escala).
> Última actualización: 2026-07-01. Estado de partida verificado (DB `yfdustfjfmifvgybwinr` + repo).

## Estado base (dato)
- **1 merchant** en `business_config`. `business_id` en `orders/staff/customers/delivery_zones`; **falta** en `delivery_settlements/delivery_locations/vespa_corrections/print_jobs/dining_tables`.
- **0 políticas RLS** aíslan por `business_id` (de 87). Hoy seguro solo porque hay 1 tenant.
- Plugin Transistorsoft v9.1.1 integrado (servicio nativo, foreground service, autoSync). APK carga la web en vivo de Vercel.
- Canal WhatsApp: schema `whatsapp_messages` (vacío, con `intent/entities/ai_response`) + `lucy_conversations` (vacío). Twilio = número **sandbox**. NO hay pipeline entrante vivo. Meta Cloud API existe en OTROS proyectos del ecosistema (esplus/brigada-sorteos), no cableado acá.
- `cadete_business_terms` (cadete↔business) YA existe. `insert_merchant`, `register_interested_courier` existen.

## Fases

### FASE 0 — Cimiento multi-tenant (D) · bloquea todo lo vendible
- Existe: puente `fn_singleton_business_id`, `business_id` en 4 tablas, `cadete_business_terms`, `insert_merchant`.
- Falta: `business_id` en las 5 tablas que faltan · **RLS de aislamiento (0 hoy)** · estampado REAL del merchant en Caja/Online/Mozo (reemplazar singleton) · apps merchant-aware.
- ✅ **DECISIÓN TOMADA (Nico, 2026-07-02): resolución de tenant = A→D POR ETAPAS.**
  - **Destino = D**: Supabase Auth + JWT con `business_id`/membership vía `cadete_business_terms`, RLS con `auth.jwt()`.
  - **Camino por etapas, con GATE EXPLÍCITO de Nico entre cada una:**
    1. `business_id` + backfill en las tablas faltantes + **RLS en modo SHADOW** (loguea violaciones, NO bloquea — misma filosofía que notify_only).
    2. **Doble-login transitorio** en Cadete/Online (phone-login → identidad autenticada, sin lockouts).
    3. RLS **enforcing**.
  - Nada pasa de etapa sin dale explícito. La etapa 1 arrancó con auditoría (2026-07-02), no con código.

### FASE 1 — Confiabilidad por dispositivo (A+B) · paralelo a F0
- Existe: plugin Transistorsoft, web-en-vivo + version-checker, wizard v95.
- Falta: licencia Transistorsoft + build release + **re-test OEM-kill** (A03/TCL) · Play Store + piso Android/WebView.
- 📱 **iOS NO tiene motor nativo hoy (hallazgo 2/3-jul, Nico en su iPhone):** probó la cuenta suplente
  en iPhone (iOS 18.7) y el GPS de background muere. Confirmado en `gps_debug`: la sesión corrió como
  **PWA web** (`isNativeApp:false`, `hasCapacitor:false`, UA Safari) — Safari mata `watchPosition` en
  background, igual que el problema Android pre-Transistorsoft. **NO es OEM-kill: es PWA sin motor
  nativo — distinto problema, distinta solución.** Solución = **build iOS con Capacitor** (frente
  futuro de F1): la licencia Transistorsoft ya cubre iOS+Android; suma Apple Developer USD 99/año +
  build en Mac + distribución App Store (iOS no permite sideload como Android). Hasta entonces, un
  cadete con iPhone solo trackea con la app abierta en pantalla.
- 🔴 Decisión: ¿un APK multi-tenant o white-label por comercio? (licencia $399/bundle + distribución).
- ✅ **Decisión applicationId (DECIDIDA por Nico, 3-jul-2026): `com.cadeteok.app`** — el dominio
  `cadeteok.com` ya es suyo (registrado por 3 años). Descartado `com.brigadaai.cadeteok`. El actual
  `com.sietetres7.cadete` NO sirve para el APK único del SaaS: ata licencia + Play Store al primer tenant.
  - **Ejecución del rename: en la PRÓXIMA redistribución natural del APK** (no urgente, sin fecha) —
    2 líneas (`capacitor.config.ts` appId + `build.gradle` applicationId; el namespace puede quedar)
    + rebuild + redistribución sideload, **coordinado con aviso a los cadetes** (app nueva: reinstalar
    + re-login por teléfono + re-permisos con el wizard).
- ⛔ **GATE F1 (sigue): LA LICENCIA TRANSISTORSOFT SE COMPRA POST-RENAME, cuando Nico decida — sin
  fecha** (la licencia queda atada al id; debug sigue gratis mientras tanto — no hay plata quemada).

### FASE 2 — Asociación + alta bidireccional · depende de F0
- Existe: `cadete_business_terms`, `register_interested_courier` (lead), `insert_merchant`.
- Nuevo: tabla `business_wa_identities` (BSUID-ready, ver `FASE2-MODELO-ASOCIACION.md`) · alta bidireccional (negocio suma cadete por tel / cadete suma negocio por tel = misma relación dos puntas) · verificación.
- 🔴 Decisión: cómo se verifica el alta (código WA / confirmación de la otra punta).

### FASE 3 — Intake por FORMULARIO (sin LLM) · depende de F0 + F2 + canal
- Existe: schema `whatsapp_messages`, `geocode` v10, distinción retiro/entrega en ruteo, patrón `onboard.html`.
- Nuevo: número central único (Meta Cloud API, Nico 1 vez, invisible al usuario) · webhook · auto-reply con link al formulario · **formulario dos puntas** (origen fijo+"nueva dirección" / destino / comentarios en ambas / retiro-entrega) · **confirmación humana** (patrón notify_only).
- 🔴 Decisión: proveedor de canal (Meta Cloud API vs Twilio) + costo de conversaciones.
- **PoC temprano (barato, sin canal ni D):** formulario dos puntas standalone + geocode contra 7Tres7 → valida el caso difícil (farmacia). → `poc-intake.html`. **Enganchó** (Nico lo probó). Métodos: efectivo / transferencia / MP-app / QR / **cuenta corriente**. Badge de estado con **3 valores** (`pagado` / `a_cobrar` / `cuenta_corriente`, o null) separado del método (info crítica para el cadete: ¿maneja plata o solo entrega? → conecta con el plus por manejo de plata, F6). **El método auto-sugiere el estado pero NUNCA lo fuerza** (MP→pagado, CC→ninguno, resto→a_cobrar; el humano corrige, ej. efectivo pagado en el local → método=efectivo + estado=pagado).

#### Diseño-objetivo de Fase 3 — INTAKE DESDE LA APP (negocio logueado) · app-first
> Diseño cerrado por Nico (jul-2026). **NO construido.** Se apoya en Fase 0 (multi-tenant): sin el
> cimiento no hay negocio logueado ni aislamiento. Se documenta ahora, se construye cuando F0 esté.
> Orden interno: **primero la entrada-app** (más barata, se apoya en F0), **WhatsApp como 2ª puerta después.**

1. **Formulario ÚNICO, dos entradas (misma pieza reusada, NO dos formularios):**
   - (a) desde la **app** con el negocio logueado · (b) desde **WhatsApp** vía bot→link.
   - **La WhatsApp Business API la monta la PLATAFORMA una sola vez (número central).** El negocio
     **nunca** toca API/token/config — manda un WhatsApp normal. Una API montada una vez sirve a
     **todos** los negocios → escalable. (El miedo "cada negocio necesita API" es infundado: no es el diseño.)
2. **Formulario ya validado (PoC `poc-intake.html`):** dos puntas (origen fijo + "nueva dirección" /
   destino) + comentarios en ambas + precisión de pin ajustable (cuadra→puerta) + cobro de 3 estados
   (ya pago / a cobrar / cuenta corriente; auto-sugerido por método, editable a mano).
3. **Asignación (nuevo):** el negocio **ELIGE** a qué cadete manda el pedido, de su lista de cadetes
   asociados (`cadete_business_terms`). Sin auto-asignación por ahora (comodidad futura posible).
4. **Varios pedidos por cadete (nuevo):** el negocio puede mandar **más de un pedido** al mismo cadete
   (una tanda). Se apoya en el **ruteo multi-pedido que YA existe** en el auto-entregado (retiros al
   frente, entregas al final).
5. **Borradores pendientes (nuevo, clave para el mundo real):** un pedido a medio crear se guarda
   **automático** como pendiente → se puede terminar, editar o eliminar. Conecta con el paso de
   **confirmación** (borrador → confirmado → sale al cadete). **El cadete nunca recibe un mandado a
   medias.** Estado intermedio limpio (mismo espíritu notify_only: nada sale sin confirmar).
6. **Panel de lista del negocio (nuevo):** el negocio logueado **VE todos sus pedidos** (estado, cadete
   asignado) y abre cada uno al detalle (origen/destino/comentarios/cobro). Es el **panel del comercio**,
   equivalente al del encargado pero del lado del negocio.

**Dependencias:** todo esto **requiere Fase 0** (negocio logueado = multi-tenant + aislamiento). Reusa
lo que ya existe: el formulario del PoC, `cadete_business_terms` (asignación), el ruteo multi-pedido
(tandas). La 2ª puerta (WhatsApp) suma Fase 2 (asociación identidad→merchant) + el canal.

### FASE 3+ — QR de cobro vía OAuth Mercado Pago (feature, NO monetización)
- **Qué es:** el negocio conecta su **propia** cuenta de MP (botón "conectar con Mercado Pago", **OAuth una vez**) → la app genera QR de cobro **a nombre del negocio**. La plata va derecho **cliente→negocio**. La plataforma **NO** toma tajada, **NO** es intermediario, **NO** hay split. Cumple "cero API para el usuario" (da OK una vez, sin pegar tokens).
- Es una **herramienta** para el negocio, no un modelo de ingresos.
- **⛔ FUERA DE SCOPE (idea futura separada, NO hoy):** marketplace / split / comisión por transacción. Nico lo mencionó explícitamente como "algo a futuro que no está en mi cabeza ahora". No confundir con el QR-OAuth de arriba.

### FASE 4 — REDEFINIDA (14-jul-2026): Intake MULTIMODAL por agente · depende de F3 + catálogo/clientes de F0
> Reencuadre de Nico: en el interior el pedido NO llega como texto libre prolijo — llega como **imagen,
> audio o captura**. La vieja "F4 texto libre" queda subsumida acá.

- **Qué es:** el negocio sube **foto/captura/audio/texto** del pedido (lista manuscrita de WhatsApp, foto
  de la receta, foto del repuesto, audio transcripto, texto libre) → un **agente Claude API** extrae
  ítems/cantidades/dirección/pago → **pedido pre-armado** que el negocio confirma y despacha (mismo borrador
  editable del intake por formulario = F3; el agente sólo llena el borrador, el humano confirma).
- **Modalidades:** imagen → **visión nativa de Claude** (foto de lista/receta/repuesto); audio → transcripción
  previa → texto; texto libre → directo. (Claude no toma audio crudo: se transcribe antes.)
- **Casos canónicos:** verdulería (lista manuscrita) · ferretería (foto del repuesto) · **farmacia (foto de
  receta — ⚠️ ANOTAR: verificar qué exige la regulación de farmacia antes de prometer ese vertical).**
- Existe como cimiento: patrón Claude-estructurado (vespa), `parseGpAddress`, geocode, PoC parser (`POC-PARSER-INTAKE.md`).
- Gated por: F3 (el formulario es el paso confiable; el agente llena el borrador) + per-tenant (catálogo/clientes) + madurez alias/dirección (Vespa). Es la ÚLTIMA del orden recomendado.

### FASE 5 — Combo gastronómico + impresión sin fricción · depende de F0; impresión transversal
- Existe: `print_jobs/printers`, print-server (PC-based = fricción), repos Caja/Online.
- Nuevo: impresión térmica directa (BT/USB) o posnet MP → sacar el print-server de las PCs. Venta como paquete Cadete+Online+Caja.
- 🔴 Decisión: camino de impresión (térmica BT vs API posnet MP vs ambas).
- PoC temprano: térmica barata + app → validar sacar el print-server.

### FASE 6 — Extras del cadete · depende de F2 + parte cadete
- Existe: `cadete_plus` + modos manual/auto/cobro_directo (backend dormido, mig 69/70).
- Retomar al atacar la experiencia del cadete.
- La UI del editor de zonas v2 reserva el recuadro "Extras" (placeholder) desde el día uno — se
  activa en esta fase. Ver `SPEC-EDITOR-ZONAS-V2.md` §3.

### CONCEPTO — Modo Grupo / Pozo (14-jul-2026) · vinculado a Etapa E · TERCER TIPO DE CLIENTE
> Estado: **CONCEPTO. BLOQUEADO por Fase 0 + por el PASO 0 obligatorio (charla de relevamiento).** Nada se diseña antes.

**El tercer tipo de cliente:** además del cadete **empleado** (modelo A) y el cadete **independiente
multi-negocio** (modelo B), aparece el **GRUPO de cadetes con pozo común** (mini-cooperativa informal).
**Caso real identificado:** grupo de **8 cadetes en General Pico** — candidato a **piloto de Etapa E**.

**Concepto en 2 piezas (visión de Nico):**
1. **Roster de turno:** al iniciar el turno, el grupo marca de forma simple **quiénes trabajan hoy** (subset de
   los miembros). El turno YA existe en el sistema; el roster es la lista de presentes del grupo.
2. **Pozo del turno:** las ganancias del turno se consolidan a nivel **GRUPO** (no cadete individual), y el
   **reparto entre los presentes es visible para todos** — transparencia total del pozo como **feature central**.
   El sistema ya tiene entrega / viaje / extras / quién; falta la **entidad grupo** + **cierre consolidado** + **vista de reparto**.

**⛔ PASO 0 obligatorio (antes de diseñar NADA):** **charla de Nico con el grupo real** para relevar sus reglas
actuales — ¿reparto igualitario o por entregas? ¿cómo manejan el efectivo? ¿qué conflictos tienen hoy?
**Sus reglas reales = la spec.** No se diseña una línea antes de esa charla.

**Nota estratégica:** un piloto con este grupo valida de una **la tesis cadete-céntrica** (8 cadetes = 8 puntas
de adquisición en Pico) + el **multi-negocio real** + la **primera estructura social** del sistema.

**Visión de expansión por grupos (12-18 meses, POST-validación del interior) — NADA se da por entendido hasta
detallar/relevar cada función con casos reales:**
- **Entrada por GRUPO, no por negocio:** a BsAs / ciudades grandes se entra **grupo-por-grupo**, no
  negocio-por-negocio. Las estructuras ya existen (grupos de mensajería, cooperativas de moto) → cada grupo
  trae **SUS negocios** = **adquisición apalancada**.
- **Incentivo al organizador (decisión de diseño CERRADA):** el organizador del grupo **NO cobra de Cadete OK**
  — riesgo legal de relación encubierta + rompe la regla *"el cadete nunca cobra/paga de nosotros"* + sube el costo.
  Cobra **DEL POZO**, con reglas del grupo: el modo grupo soporta **reparto NO igualitario configurable**
  (X% o $X por viaje al organizador, definido y **visible para todos los miembros**).
  **Cadete OK facilita el incentivo, no lo paga.**

### FEATURE (sin fase asignada) — Remito de control opcional (14-jul-2026)
- **Qué es:** vista mostrable/imprimible con el detalle de ítems del pedido, **activable por negocio**
  (`business_config`). El cadete lo muestra al entregar, o se imprime con la **infra de print existente** →
  el cliente **verifica lo que recibe**.
- **Por qué:** clave para el segmento **no-gastronómico** (multi-ítem, trazabilidad).
- **Sin fase asignada** — candidata a construirse con el **primer cliente no-gastronómico real**.

## Modelo comercial (registrado 3-jul-2026 — HIPÓTESIS a validar con los primeros 2-3 clientes)

> **Reencuadre de mercado (Nico, 14-jul-2026):** el blanco NO es sólo "negocios con delivery gastronómico"
> — es **TODO comercio del pueblo que reparte** (verdulería, ferretería, farmacia, etc.), un segmento que
> las plataformas grandes IGNORAN. El 1-pager y la landing lo incorporan cuando toque su iteración.

- **Embudo de leads (landing cadeteok.com):** dos forms → edge `landing-lead` → `landing_leads`
  (`type` business/courier). **Confirmación por WhatsApp — v1 barata (14-jul):** botón "Confirmá por
  WhatsApp 📲" en la pantalla de éxito de ambos forms → `wa.me` con prefill "Hola! Soy {nombre}, me anoté
  en Cadete OK como {negocio/cadete}". Doble beneficio: teléfono verificado de verdad + conversación de
  venta abierta en el WhatsApp de Nico. **v2 futura (NO hoy):** confirmación automática SALIENTE (WhatsApp
  API/n8n) + **notificación a Nico por cada lead nuevo** (n8n candidato natural, lee `landing_leads`).
- **Trial = 60 DÍAS (por TIEMPO, no por pedidos)** — decisión Nico 14-jul, reemplaza el rango "1-3 meses".
  Mensaje público: **"Probalo gratis 60 días"** (con fecha calculable/visible desde el alta, nunca "gratis"
  a secas). La fecha exacta se pacta en cada alta, pero el mensaje público es 60. Ya vive en la landing v2.
- **$500 por envío, punto. Sin mensualidad y SIN TOPE mensual** (ajuste Nico 3-jul: se descartó el
  techo). Racional: el costo viaja DENTRO de cada envío y escala con las ventas del negocio (~1,8%
  constante del ticket) — la simpleza del mensaje vale más que el seguro anti-susto. **Descuento por
  volumen: se negocia caso por caso si algún día un grande lo pide — no se diseña de antemano.**
- **El cadete NO paga NUNCA** — regla permanente, no promoción de lanzamiento. El cadete es el motor
  de adquisición (ver tesis del 1-pager): cobrarle mataría el círculo.
- **Marketplace (Sprint 10+): se cobra al negocio** (~$800-1.000 por entrega conseguida vía
  marketplace, hipótesis) — el cadete sigue gratis también ahí.
- **Comandamiento: el consumidor final JAMÁS ve a Cadete OK** — ni marca, ni fee, ni línea en el
  ticket. Cadete OK le cobra al negocio; la relación negocio↔cliente no se toca.
- **Principio anti-tentación: el precio bajo ES el foso.** Crecimiento por volumen + suite (Caja/
  Online/impresión), **nunca comisión porcentual** sobre el ticket — la comisión % es el modelo de
  las apps grandes que este producto viene a NO ser, y subirla después destruye la confianza que lo
  diferencia.
- **POSICIONAMIENTO (regla de comunicación, permanente): NUNCA "anti-PedidosYa".** Son productos DISTINTOS
  — ellos venden **demanda** (clientes nuevos), nosotros vendemos **gestión** (de tu reparto propio). El
  discurso es **convivencia**: *"PedidosYa para los clientes que no tenés; Cadete OK para los tuyos."*
  El comparativo de la landing es sobre el **costo por pedido propio**, no un ataque. Regla del pitch.
- **PRICING en ciudades grandes: el $500 es HIPÓTESIS de interior — NO extrapolar.** Se re-valida por mercado
  (BsAs/GBA piden tarifa por km + modifiers horario/vehículo, ver §10.4). El número del interior no viaja solo a la ciudad grande.
- 📋 **Material comercial PENDIENTE: "cuadro comparativo por pedido"** — PedidosYa 18-33% del ticket
  vs Cadete OK $500 fijo, calculado sobre el ticket real (~$28.000 → PedidosYa $5.000-9.200 vs $500
  = ~1,8%). Versión imprimible/mostrable para la carpeta de venta del **segundo cliente**.
  Referenciado en el 1-pager.

## Orden recomendado (desbloqueo / costo de validar / riesgo)
1. F0 núcleo (D) — desbloquea todo.
2. F1 (A/B) en paralelo — no depende de D; baja riesgo GPS + habilita Play Store.
3. **PoC formulario dos puntas** (F3, sin canal ni D) — validación barata, YA.
4. F2 (asociación).
5. F3 (intake form completo) — el diferenciador vendible.
6. F5 (impresión/combo) — adelantar si la impresión es bloqueante comercial.
7. F4 (LLM) y F6 (extras cadete) — evolución.

## Patrón registrado (2026-07-02): la telemetría GPS como fuente de features de calidad de datos
El evaluador del auto-entregado (clusters de llegada/parada + eventos would_deliver/dudoso + métrica v2)
no es solo el motor de auto-marca: es **infraestructura de observación de la realidad física**. Primer
consumidor más allá del auto-entregado: el **detector de pin sospechoso** (`docs/DETECTOR-PIN-SOSPECHOSO.md`,
aprobado 2-jul) — la entrega real lejos del pin dispara corrección humana. Candidatos futuros del mismo
patrón: validación de zonas por paradas reales, tiempos de entrega reales por zona, detección de
direcciones duplicadas por cluster. Regla: estas features consumen la telemetría en read-only, nunca
tocan el evaluador ni el notify_only.

## Cobro con QR al entregar (14-jul-2026) — CHECKOUT único (camino estático descartado)
**Principio rector (registrado):** *"en cobros, el sistema pone los números; el humano solo confirma."*
El cadete no tipea ni verifica montos a mano — el sistema arma el cobro por el total exacto y el cliente
paga; la app no le pide al cadete que "verifique que entró bien".

**Alcance construido — UN solo camino:** botón **"Cobrar $X con QR"** (monto desde la DB, protagonista
único del modal) → `create-mp-preference` (ítem sintético = total) → `initPoint` → QR con `qrcode.js` →
el cliente escanea → checkout MP → paga el **monto exacto** → `mp-webhook` flipea `payment_method='mercadopago'`
(verificado, líneas 193-195) → el cierre lo trata como **digital**, no como efectivo a rendir → cuadra solo.

**Camino estático (QR de la cuenta del negocio) — DESCARTADO CON RAZÓN (14-jul):** implicaba
`business_config.mercadopago_qr_static_url` + imagen de MP + un flujo manual "cobré por QR" que rompe el
principio de arriba (el humano confirmaría un monto a ojo). **Se re-evalúa SOLO si el caso "transferime al
QR de siempre" aparece con frecuencia real en la calle.** No se construye — ni como estructura deshabilitada.

**Instore/Point (QR dinámico nativo):** fase 2 (requiere POS/caja en la cuenta MP).

## Vespa — Vara de sugerencias (14-jul-2026) — implementado
**Item 1 (tempo 1, activo):** (a) `vespa-resolve` con vara alta para reformateos + confianza honesta
+ filtro noop; (b) confianza baja no llega a la bandeja. Bandeja real: 4 → 1.

**Item 1 (tempo 2, activo — palanca DURA):** umbral **dinámico por tipo** (`recommended_action`). Los
rechazos recientes de un tipo suben el umbral de confianza que ese tipo necesita para entrar a la bandeja.
3 cerrojos: muestra mínima ≥5, techo 0.85 (un 0.9 de un tipo "malo" IGUAL pasa), ventana móvil (últimas 20
o 30 días → decay). Fuente única del umbral: **`v_vespa_reputacion`** (la respuesta a "¿por qué Vespa no
sugiere más X?" es una query). Nada de descarte silencioso: lo suprimido se persiste con
`status='suppressed'` + `surface_threshold` + `suppressed_reason` (auditable, alimenta el loop). Gating en
el edge; el panel solo carga `status='pending'`. Mig 102.

**PARQUEADA — palanca BLANDA (reputación en el prompt):** inyectar la tasa de aceptación reciente por tipo
en el system prompt de `vespa-resolve` para que Claude se auto-suprima en la generación. **Diseñada, NO
activa** — un experimento por vez; se suma SOLO si el ruido persiste con la palanca dura sola.

## SPEC (papel, 14-jul-2026) — Modo Navegación con ZÓCALO (burbuja sobre Google Maps)
> Estado: **SPEC registrada, gated a Fase 1 (ciclo APK).** Visión de Nico.

**Problema:** cuando el cadete abre Google Maps para el giro-a-giro, **pierde a Cadete OK** de vista
(el pedido, la dirección, el botón Entregado). Vuelve a la app, mira, sale a Maps, ida y vuelta.

**Concepto:** overlay / **burbuja flotante** de Cadete OK **encima de Google Maps** (patrón Uber Driver /
WhatsApp): pedido actual + dirección + botón **Entregado**, **siempre visible** durante la navegación.
Google Maps real hace el giro-a-giro (**embeberlo es imposible por política de Google → descartado explícito**).

**Técnica:** feature **NATIVA del APK** — plugin Capacitor de overlay + permiso `SYSTEM_ALERT_WINDOW`
(**sumarlo al wizard de alta de dispositivos**). Vincularla al **ciclo de rename/rebuild
`com.cadeteok.app`** (mismo momento natural del APK).

**Evolución:** la burbuja como **cara del futuro Vespa de recorrido** ("la próxima que te conviene es X").
Cross-ref con [Vespa aprende asignación y recorrido](#) (abajo).

**iOS:** el overlay es **Android-only** (iOS no permite burbujas). El equivalente iOS es
**Live Activity / notificación persistente** — diseño aparte.

## SPEC (papel, 14-jul-2026) — Vespa aprende ASIGNACIÓN y RECORRIDO (evolución mayor)
> Estado: **SPEC para diseño detallado post-Fase 0.** Visión de Nico. Reemplaza CONCEPTUALMENTE al batch TSP.

**El problema con el batch TSP:** el modal "Ordenar viajes" (TSP óptimo) tiene **0 usos en 30 días** (377
asignaciones individuales). Es un óptimo matemático que el encargado/cadete no adoptó porque no habla su
idioma ni aprende de cómo ELLOS realmente despachan. La respuesta no es un mejor TSP: es que **Vespa aprenda
el recorrido real** y lo sugiera con variables **explicadas en lenguaje del encargado**.

**Qué aprende Vespa (evolución del motor de correcciones actual):**
- El **orden real de despacho** (la secuencia 1,2,3 con que el encargado asigna en Caja).
- Los **reordenamientos manuales** del cadete (`set_order_delivery_position`) **y sus resultados** (¿llegó antes/mejor?).
- Patrones tipo **"el más lejos primero"**, "agrupá por barrio", "el que cierra caja al final".

**Meta futura:** **recorrido sugerido** con las variables EXPLICADAS ("te sugiero arrancar por #3769 porque
está a 2,6 km y es contra-entrega; el resto queda de paso") — no un número TSP opaco.

**Fuentes de datos (ya existen):** orden de asignación · `order_driver_changes` (reordenamientos + audit) ·
GPS real del recorrido (`delivery_locations`) · marca de entrega (`delivered_at`, cluster de parada real).

**⏳ Puede entrar ANTES (evaluar como mejora del loop actual):** las **preguntas de Vespa sobre pines
movidos / ubicaciones cambiadas** (lo que Nico SÍ quiere que Vespa pregunte). Eso es evolución directa del
loop de correcciones vivo (`vespa_corrections` + detector de pin), no depende de Fase 0. Ver items 1 y 2 (UX).

## 5 decisiones de arquitectura ANTES de construir
1. ✅ Resolución de tenant (F0) — **DECIDIDA 2026-07-02: A→D por etapas con gates** (ver Fase 0).
2. APK multi-tenant vs white-label (F1).
3. Proveedor de canal WA + número central + costo (F3).
4. Camino de impresión (F5).
5. Verificación del alta bidireccional (F2).

## ADDENDUM 06-jul-2026 — VERDE como primer merchant externo (decisión de Nico)

**La verdulería de VERDE (repo `Verdu-App`, Supabase propio `uevcohaytcumwtmuncew`) va a ser el
merchant #2 de Cadete OK**: VERDE no construye logística propia — sus pedidos online confirmados
con envío cruzan un puente evento→edge→`orders` y el cadete opera con la app de siempre (GPS,
entregado, cierre, batch TSP — la tanda de verdulería es EL caso de uso del batch). Spec completa
del puente y mapa de estados: **`Verdu-App/docs/PUENTE-CADETE-OK.md`**.

- El endpoint de intake del puente ES la Fase 3 de este roadmap, construida con el primer caso real.
- **Gates (en orden):** etapa 2 multi-tenant (semana limpia de shadow desde el 06-jul, headers ya
  deployados en Online/Mozo/Admin/print-server) → triggers de `orders` scopeados por tenant
  (`create_print_jobs_for_order` HOY imprimiría en la cocina de 7Tres7 con un INSERT ajeno) →
  alta de la verdulería vía onboarding self-service → edge del puente + webhook de vuelta.
- Regla: ninguna sesión construye REPARTO pesado en VERDE ni un intake paralelo acá — es la misma pieza.
