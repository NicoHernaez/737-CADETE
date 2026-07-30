# SPEC — Onboarding + Navegación

## §0 · PRINCIPIO RECTOR DEL PRODUCTO (Nico, 28-jul — arriba de todo, mide TODO lo demás)

> **"El flujo te lleva — nunca te frena. Intuitivo, simple, cero burocracia. Cada
> pantalla se mide por cuántos toques y cuántas decisiones le pide al usuario antes
> de dejarlo avanzar. Ante la duda: sacar, fundir, posponer. Ese es el norte de las
> apps de Nico."

> **Fuente de verdad de DISEÑO de la entrada al producto (login, alta, navegación, grupos,
> intake del cadete solo).** Cerrada por Nico + Claude el 21-jul-2026. Vive en el repo
> (lección de la spec fantasma). Ante conflicto entre esta spec y lo construido, manda la
> spec — lo construido se lista como divergencia en el Apéndice A y se converge por etapas.
> **NO construir UI desde este doc sin dale explícito.**
>
> **ALCANCE (separación de superficies, 21-jul):** los rediseños de esta spec aplican a la
> **superficie SaaS** (app.cadeteok.com: despacho/onboard). La experiencia de 7Tres7
> (737-cadete.vercel.app: index/encargado) NO se toca salvo decisión explícita de Nico —
> 7Tres7 = primer cliente del producto, no banco de pruebas de UI.

---

## 1. ENTRADA — dos puertas

1. **"Ya tengo cuenta"** → SOLO teléfono (+ PIN si el rol lo pide). **NO pregunta tipo de
   usuario.** Un tenant → entra directo. Varios → **chooser "¿a cuál entrás?"** (la RPC
   multi-fila de `login_por_telefono` ya lo soporta — prueba S9).
2. **"Soy nuevo"** → DOS opciones, no tres: **"Tengo un negocio"** / **"Soy cadete"**.
   **El GRUPO NO es un tipo de cuenta — es un modo de trabajo** (ver §2).

## 2. MODELO DE GRUPOS (definición de Nico)

- **Cualquier cadete puede crear un grupo.** El creador = **administrador** (puede haber
  más de uno).
- El grupo es **ENTIDAD PERSISTENTE** (tenant con su config); **la participación es POR
  TURNO**.
- **Roster de turno:** lista de disponibles con **TILDE** de quiénes trabajan hoy. Sumar
  uno nuevo = fácil, y queda en la memoria de disponibles para futuros turnos.
- **Fase 2 (no ahora):** el cadete busca grupo y pide permiso para entrar.
- **Precios del grupo:** HEREDA los del admin al crearse; si los modifica, modifica los
  del **GRUPO**, no los de su cuenta individual.

## 3. PRINCIPIO DE DISEÑO — "HEREDAR PARA ARRANCAR, SEPARAR PARA PERSONALIZAR"

- El cadete solo **hereda zonas del negocio que lo contrata** (luego override propio).
- El grupo **hereda precios del admin** (luego config propia).
- **El override nunca contamina la fuente.**

## 4. CADETE SOLO — dos bocas de intake

1. **Manual asistida:** pega texto de WhatsApp o sube captura → el agente desglosa
   (origen / destino / monto) → **TODO editable antes de confirmar** ("se lee un pedido de
   envío en vez de una factura" — reusa la maquinaria de lectura de Vespa).
2. **Directa:** su **enlace de intake** (la intake-key ya construida) que le da a los
   negocios que le mandan laburo seguido → el pedido llega desglosado.

- **Zonas / cobro:** círculos **sugeridos desde el negocio de ORIGEN del pedido** (cobro
  por origen móvil — Modelo A decidido de facto); luego puede definir su propia manera.

### Enlace corto con nombre + página que invita (Nico, 21-jul)

- El enlace de intake es **CON NOMBRE** (`app.cadeteok.com/envio-para-manuel`) — la key
  larga asusta; el nombre invita. El slug es la puerta con nombre; por atrás es una
  **credencial de solo-carga** que apunta a la integración (la key hasheada nunca se expone;
  rotación de key e historial de renombres con período de gracia soportados por diseño).
- La página del intake lleva **header sobrio** ("{Nombre} usa Cadete OK") e **invitación
  suave** al negocio que la abre (bajo el form y en el éxito): *"¿Tenés tu propio delivery?
  Organizá tus envíos gratis 60 días"* — sin pop-ups, sin datos. La atribución del alta se
  guarda (`referred_by`), sin programa de referidos todavía.
- **PRINCIPIO: "el link del cadete es SU herramienta primero, nuestra puerta después"** —
  la invitación jamás degrada la experiencia de carga. Convivencia, no venta agresiva.

## 4-bis. ALTA DEL CADETE SOLO — el alta ES la venta (ajustes de Nico, 21-jul)

**Espíritu:** cada pantalla del alta le muestra al cadete una **PÉRDIDA DE TIEMPO que ya
sufre** y cómo la app se la saca. **El alta vende mientras configura.** Palabras de calle,
cero jerga. Recorrido dolores→soluciones, 4 pantallas, todas confirmá-o-seguí:

1. **Existir** (30 seg): teléfono + nombre + PIN **opcional-recomendado** (ver §PIN).
2. **"Así cobrás":** zonas/anillos con precios base YA cargados (defaults sugeridos).
   Explicación en una línea, palabras de calle: los envíos se cobran según la distancia
   **DESDE DONDE TE PIDEN el envío** (origen del pedido, no un local fijo). En esa MISMA
   pantalla modifica precio base + arrastra anillos (**precios y anillos juntos, nunca en
   pantallas separadas**). Puede seguir de largo sin tocar nada y editar después desde su
   tab Precios/Zonas — **misma pantalla reusada como tab: un solo componente, dos entradas**.
   - *Nota honesta:* hoy la pantalla configura base+anillos del cadete (reales, se usan);
     el **MOTOR de cálculo por origen móvil pedido-a-pedido es la obra aparte ya anotada
     (Modelo A)**. La pantalla ya habla ese idioma para no reeducarlo después.
3. **"Así cerrás el día":** PREVIEW del cierre de turno con datos de EJEMPLO — división
   por forma de pago (efectivo/MP/transferencia) y balance "Cuadrado / estamos a mano".
   Reusar la pantalla real del cierre en modo demo (no construir cierre nuevo). Una línea:
   *"al final del turno la app te hace las cuentas — se acabó el 'cuánto te debo' a las 2 AM"*.
4. **"Así te llegan los pedidos":** SU enlace de intake (auto-provisionado) con copy simple
   (*"mandáselo una vez al negocio y cada pedido te llega armado"*) + copiar/compartir por
   WhatsApp. Mencionar (sin construir) que también podrá pegar el texto del pedido y la app
   lo lee — la boca 1 es obra aparte (§4).

Estructural: el alta crea tenant propio (`independent_courier`) + su fila `staff` como dueño.

## PRINCIPIO PIN — "el PIN aparece cuando aparece la responsabilidad sobre otros" (Nico, 21-jul)

- **Cadete común** (empleado / miembro de grupo): **SIN PIN** — entra con teléfono solo.
- **Negocio y admin de grupo:** PIN **OBLIGATORIO** (ven plata y config de otros — no se
  reabre el agujero cerrado en v126).
- **Cadete solo** (dueño de su tenant): PIN **OPCIONAL con invitación** en el alta —
  "¿Querés proteger tu cuenta con un PIN? (recomendado)", salteable.
- **REGLA DE ESCALADA:** si más adelante suma cadetes o crea un grupo (pasa a admin), el
  PIN se vuelve **OBLIGATORIO y se le pide EN ESE momento**, antes de completar esa acción.

## 5. NAVEGACIÓN CADETE — tabs POR ROL (no fijos)

- **Todos:** Envíos (principal) · Mi Turno/Cierre · Perfil · Historial.
- **Online/Offline:** estado SIEMPRE visible arriba — **no es tab**.
- **Solo dueño de tenant** (cadete solo / admin de grupo): tab **Precios/Zonas**.
  Empleado o miembro de grupo NO lo ve (los pone su negocio/organizador).
- **"Extra" y "Pasar pedido":** ya existen — ubicarlos en el rediseño.
- **Historial premium / estadísticas pagas:** futuro. NO rompe **"el cadete no paga
  nunca"** — lo operativo es gratis siempre; las stats avanzadas son opt-in.

## 6. ONBOARDING NEGOCIO — dos velocidades

- **Mínimo para operar (3 pantallas):**
  1. nombre + rubro + teléfono
  2. dirección (a mano o GPS)
  3. zonas automáticas (círculos) + precio base sugerido
- **Decisiones finas CON DEFAULT preseleccionado y explicado en una línea**
  (confirmá-o-cambiá, no decidí-de-cero):
  - Extra por zona y QUIÉN lo paga — default **cliente**: *"el que vive lejos paga un poco
    más"* / opción **comercio**: *"precio único de envío, lo pago yo"* (persiste en
    `zone_surcharge_paid_by`, ya existe).
  - Medios de pago aceptados.
- **Mostrar en el onboarding:** preview del cierre de turno (formas de pago, que no
  confunda) · trial **60 días** · PIN del dueño mostrado **UNA vez** · pantalla final
  **"así te queda"** (mapa + resumen).
- **Palabras simples y agradables en todo.**

## 6-bis. AJUSTES DEL RECORRIDO REAL DE NICO (22-jul)

- **Zona 0 FUERA del alta** (negocio Y cadete solo): el alta queda base + 4 anillos de
  recargo, todo positivo, sin números negativos que explicar. **La Zona 0 con descuento
  vuelve como feature de PROMOCIÓN en el Perfil del negocio:** *"¿Querés premiar a los
  clientes cercanos?"* — se presenta como beneficio, no como configuración. (Pendiente
  de construir en el Perfil del negocio.)
- **Medios de pago del alta negocio:** Efectivo · MercadoPago · Transferencia ·
  **"QR en el momento"** (key `qr` — mismo concepto y nombre que el botón "Cobrar con QR"
  de la app del cadete). Débito FUERA (no aplica a domicilio). Default: todos tildados.
- **Preview del cierre ("Así te queda") = DOS rendiciones de ejemplo** calculadas con la
  config que el dueño acaba de cargar (su base, sus extras por anillo, sus medios
  tildados): extras por distancia SIEMPRE en línea separada de la base; un cadete
  "te debe $X" y otro "Cuadrado ✓" (enseña ambas situaciones); segunda rendición
  colapsada. Volver Atrás y cambiar la base recalcula.
- **Pin del mapa arrastrable SIEMPRE** (también post-confirmar) = red de corrección si
  el geocode pinta mal; geocodificar al salir del input para que el punto se VEA antes
  de confirmar; el texto nuevo re-geocodifica (nunca coords viejas pisando dirección nueva).

## 6-ter. AJUSTES DEL RECORRIDO DE CADETE (Nico, 22-jul)

- **REORDEN del alta cadete — espeja el ORDEN DEL LABURO** (primero se toma el pedido,
  después se cobra, al final se rinde): 1) Existir → 2) **"Así te llegan los pedidos"**
  (tres bocas con jerarquía y honestidad de estado: enlace protagonista con preview EN
  VIVO del nombre tipeado — sin botones, "se crea al final" — + pegar-texto y foto
  ANUNCIADAS como "pronto", nunca prometidas como vivas) → 3) "Así cobrás" → 4) "Así
  cerrás el día" → Crear. **Éxito corto y de pura acción:** link REAL + Copiar +
  WhatsApp + Entrar a mi app, sin re-explicar.
- **Teléfono SIN 0 y SIN 15 en TODO campo de alta** (alta cadete, alta negocio,
  sumar-cadete del despacho): normalizar (strip +54/549, 0 inicial, 15 tras área) o
  rechazar con "Sin 0 y sin 15. Ej: 2302515656". Un alta con 0/15 = usuario que después
  no matchea en el login.
- **"Así cobrás" sin scroll en celu común** (vara login v128-v131): sin Zona 0
  (§6-bis), mapa bajo (ilustrativo).

### 📐 FORMATO ESTÁNDAR DE RENDICIÓN (lenguaje del producto — 22-jul)

Todo desglose de cierre (demos Y cierres REALES) usa este formato:
- **Cantidad entre paréntesis en cada medio de pago** — y las cantidades SUMAN el total
  de entregas del bloque (auto-consistencia verificable a ojo).
- **Viajes y extras por distancia SIEMPRE en líneas separadas** + subtotal por bloque
  (por negocio en la vista del cadete / por cadete en la vista del negocio).
- **"Total ganado" (viajes+extras) y "Total cobrado" (medios) son dos historias
  distintas que el Balance conecta al final.**
- **🔴 REGLA (corrección Nico 22-jul): la rendición SIEMPRE se desglosa POR CONTRAPARTE**
  — negocio por negocio en la vista del cadete ("cobré $X · lo mío $Y → le rindo $Z"),
  cadete por cadete en la vista del negocio. Cada contraparte es una cuenta individual;
  **los totales del final son SUMAS de esas cuentas, jamás una bolsa consolidada.**
  (El demo del negocio ya cumplía — balance por cadete; el del cadete se corrigió.)
- ⏳ **Los cierres REALES lo adoptan en la obra de tabs** (tab Mi Turno del cadete /
  Pozo-cierres del despacho) — pendiente, no construido aún.

### 📤 COMPARTIR / IMPRIMIR CIERRE (spec 22-jul — pedido de la operación real; construir con dale)

**Origen:** la conciliación de caja necesita el cierre del cadete EN LA MANO. Dos piezas:

**PIEZA A — Compartir por WhatsApp (universal, va PRIMERO):**
- Botón en el cierre de turno y en Mi historial. Texto plano con el FORMATO ESTÁNDAR (§6-ter):
  desglose POR CONTRAPARTE, cantidades entre paréntesis, subtotales, Total ganado / Total
  cobrado / Balance.
- **Dos modos:** (1) cierre completo (encargado/grupo) · (2) POR CONTRAPARTE: el cadete le
  manda a CADA negocio solo SU rendición — cuentas individuales, jamás bolsa.
- **Mecánica DECIDIDA: `wa.me/?text=` como acción primaria** ("📤 Mandar por WhatsApp") —
  funciona en TODO WebView de la flota barata, cero permisos, y el destino real ES WhatsApp.
  `navigator.share` solo como botón secundario "Otras apps…" cuando la API existe (en WebViews
  viejos es la clase J7 de fallas mudas — no se apuesta el camino principal ahí).

**PIEZA B — Imprimir (enchufe del módulo Caja; NO es feature base de Cadete OK):**
- **Diseño: mismo canal que los pedidos, CERO cambios en el print-server** — INSERT en
  `print_jobs` con `ticket_type='full_ticket'` + `raw_data._raw_text` (texto plano del formato
  estándar) + `_manual_print:true` a la impresora BARRA default del tenant. El handler
  `_raw_text` YA EXISTE (print-server v3.7+, nació para el ticket del arqueo de Caja).
- **Gating por tenant:** el botón Imprimir solo aparece si el tenant tiene `printers` activas
  (los tenants sin Caja ni lo ven).
- **Tenants sin Caja (opinión, NO construir):** `window.print()` con vista limpia (@media print)
  es el fallback correcto si algún día se pide — genera PDF desde el diálogo del sistema sin
  librerías (client-side PDF = peso + riesgo WebView viejo). Con la Pieza A viva, valor marginal.

### 📥 REGLA DEL INTAKE — "no preguntar lo que el canal ya sabe" (Nico, 22-jul)

El form de intake solo pide lo que NO puede deducir del alias/origen:
- **Origen GUARDADO** (dropdown de aprendidos): dirección y teléfono ya los tiene el
  canal → NO se piden. Cero fricción para el recurrente.
- **Origen NUEVO** (a mano o chip Casa/Depto/Oficina): teléfono de contacto OPCIONAL
  con hint "si lo cargás, el cadete puede llamar al llegar a buscar el pedido" — y se
  guarda JUNTO al origen que aprende: la próxima carga del mismo origen no lo pide.
- Espejo del principio en el destinatario: teléfono opcional pero visible (llave del
  botón Llamar y del reconocimiento por tenant).

### 💳 QR en el momento — SINCERADO (22-jul)

- **Evidencia #4395 (foto de Nico, J7 de Manuel):** el modal de cobro abría pero el QR
  nunca renderizaba, EN SILENCIO. Diagnóstico: edge + credenciales MP **sanos** (probado
  directo: `success:true`, initPoint de producción); la falla era cliente — `functions.invoke`
  SIN timeout (cuelgue mudo con señal mala) y/o lib QR sin cargar en WebView viejo.
- **Fix 22-jul (regla fail-loudly):** timeout 15s + pantalla que lo DICE fuerte ("No
  pudimos generar el QR — cobrale por transferencia o efectivo") + botón 🔄 Reintentar.
  Nunca más un área muda.
- **El chip "QR en el momento" del alta queda en PRONTO** hasta que haya **UN pago real
  verificado de punta a punta** (QR escaneado → pago → mp-webhook flipea el pedido).
- **Regla UX futura (anotada, NO construida):** mientras un modal de COBRO está abierto,
  los toasts se ENCOLAN y aparecen al cerrarlo (en la foto, el toast del auto-entregado
  pisó el modal de cobro).

### 👁️ Observación ABIERTA (Nico, 22-jul — NO tocar todavía)

La pantalla 1 del alta cadete ("Existir") **"no convence, no sé qué le falta"**. Hipótesis
de trabajo: es la única pantalla ABSTRACTA (campos + promesa) entre pantallas concretas
(tu link con tu nombre, tus números). No se ajusta ahora — se resuelve observando los
primeros registros reales (dónde abandonan, qué preguntan).

## 7-quater. ACEPTAR + ASIGNAR EN UN GESTO — diseño fino APROBADO (Nico 28-jul; construir al reanudar el laudo)

> Reemplaza la descripción anterior del "mini-popup de ETA". Rastro verificado en la
> auditoría 28-jul: el mockup aprobado original (`mockup-aceptacion-v1.jpeg`, dale
> 23-jul) tenía SOLO la fila de tiempos — el panel de dos filas es definición nueva
> de Nico (28-jul), no una pieza perdida.

**PANEL ÚNICO sobre la card pendiente, dos filas:**
- Fila ARRIBA — tiempo: `[5'] [15'] [30'] [45'] [otro]`
- Fila ABAJO — cadetes: los chips del equipo (online primero, MISMO componente de
  chips ya construido en despacho v25)
- Tocar tiempo + tocar cadete = **aceptado con ETA + asignado, en dos toques**, sin
  modales encadenados. El orden de los toques es libre (tiempo→cadete o cadete→tiempo).
- **Cadete solo (sin equipo):** la fila de cadetes no aparece — solo tiempo, un toque.
- **El aviso al remitente pasa a incluir el QUIÉN:** "✓ Aceptado — [Cadete] lo busca
  en [X] min" (formato wa.me-safe de siempre: solo dingbats de texto).

## 7-quinquies. AVISO AL DUEÑO DE PEDIDO PENDIENTE — decisión de diseño (Nico 28-jul, hueco Ana)

- **(b) CONSTRUIDA (form v25 + edge v11):** en estados vivos, tras ~5 min pendiente →
  "¿Tarda? Avisale por WhatsApp →" con wa.me al teléfono del tenant y mensaje armado.
  Cero infra, el remitente es el canal.
- **(c) OBRA ESTRUCTURAL SIGUIENTE — registrada:** push PWA real al dueño (suscripción
  en el SW + tabla de subscriptions + trigger pg_net → edge). **Nota de diseño: el ALTA
  pide el permiso de notificaciones — cada cuenta nueva nace con la campana.**
- **(a) DESCARTADA-ANOTADA:** WhatsApp automático server-side (Twilio template). Rompe
  la regla "wa.me, nunca API" y cuesta por mensaje. **Se reevalúa SOLO si el SaaS
  escala, con ingresos.**

### Caso 3 del ciclo de avisos — negocio → cadetería AJENA (registrado 28-jul, NO existe como flujo)

Mapeo de Nico verificado: hoy el despacho del negocio carga SOLO contra su propia key
(pedido propio, confirmed). **No existe puente "cargar desde MI despacho hacia un
cadete/grupo ajeno".** Si un negocio le manda a un cadete ajeno, lo hace por el LINK
público del cadete = cae en el circuito del caso 1 (remitente con estados vivos + wa.me
al aceptar + reclamo a los 5') — NO queda ciego. Cuando exista el puente
despacho→tenant-ajeno (el corazón del modelo Alejandro: cadetes que trabajan para
varios negocios), el aviso de aceptación se EXTIENDE al teléfono del tenant remitente
(`business_config.phone`), mismo wa.me, mismo mensaje "✓ Aceptado — [cadete] lo busca
en [X] min", y el despacho muestra el estado del pedido enviado.

## 8. MAPA DE SUPERFICIES — UNA entrada, N sectores (corrección estructural 23-jul; respetar SIEMPRE)

> **23-jul (freno de Nico a la fragmentación de logins):** el producto se había desviado
> construyendo un login por superficie (app, despacho) y la gente caía en la puerta
> equivocada — le pasó al propio Nico la noche del 22. La spec SIEMPRE dijo puerta única;
> desde hoy está construida: **`/entrar` (la del casco)**.

**PUERTA ÚNICA `/entrar`** (ambos hosts; raíz de app.cadeteok.com → `/entrar` — murió el 307 a /despacho):

1. Teléfono → PIN solo si el rol lo pide (RPC `login_por_telefono`, multi-fila S9).
2. **Ruteo por rol** tras autenticar (corregido 28-jul, mig 126): cadete → su app (tabs si
   `ui_tabs`) · encargado → **panel SOLO si `business_config.panel_enabled`** (hoy: únicamente
   7Tres7) · todo otro encargado/organizador (grupo, negocio, comercio) → **despacho**.
   El teléfono decide, nadie elige puerta. **El proxy "restaurant_with_fleet → panel" MURIÓ**:
   el alta de negocio defaultea ese tipo y mandaba a todo comercio nuevo a la app de
   cadete-empleado (caso Panadería Don Pedro, capturas 28-jul). La capability vive POR
   TENANT en el server; un negocio NUNCA ve la app de cadete.
3. **Multi-fila → chooser "¿A cuál entrás?"** listando los sombreros. Los defaults
   automáticos ("app prefiere 7Tres7", "despacho prefiere courier_group") **MURIERON** acá.
4. "¿Sos nuevo? Crear cuenta" → `/onboard` (selector "¿Qué sos?").
5. Con sesión válida, `/entrar` (y `/app`, `/despacho`) pasan DIRECTO al sector — no se
   re-loguea al que ya estaba. Sin sesión, `/app` y `/despacho` redirigen a `/entrar`
   (el despacho preserva su query vía `?next=`, ej. `intake_key`).

| Desde | "Volver" / salida lleva a | Nunca a |
|---|---|---|
| Onboarding (cualquier pantalla, cualquier puerta) | **`/entrar`** (links `class="applink"`, mismo destino en ambos hosts) | Despacho |
| `/entrar` | — (ES la puerta: teléfono → el sistema te manda donde pertenecés) | — |
| App del cadete (tabs) / panel encargado | Logout → `/entrar` | Despacho |
| Despacho | Logout → `/entrar` · sin sesión → `/entrar?next=/despacho…` | — |
| Página de intake/alias | Invitación → `/onboard?ref=` | Despacho |

**Mecánica de handoff:** cadete = sesión persistida (`737cadete_session_v1`, mismo contrato
de siempre) · encargado = handoff one-shot `sessionStorage cadeteok_handoff_v1` (la regla
Sprint 6.1 "el encargado re-autentica con PIN por apertura" sigue intacta) · organizador =
`despacho_session_v0` persistida. Los logins locales de index/despacho quedan DORMIDOS
(no son puertas; el guard redirige antes). El slug `entrar` quedó RESERVADO en
`intake_aliases` (mig `puerta_unica_reserva_slug_entrar`).
**Adopción de los tabs por 7Tres7 = flag por persona `staff.ui_tabs`, decisión de Nico**
(la experiencia de Manuel/Fernando no cambia hasta ese dale).

## 8-bis. FRONTERA DE PRODUCTO — el despacho es de ENVÍOS (pasada de producto 23-jul)

El despacho lista SOLO pedidos de envío (`delivery_type='delivery'`). **Salón, mostrador y
pickup NUNCA aparecen, en ningún tenant.** 7Tres7 es full-restaurante pero esa realidad no
contamina el molde SaaS: sus otras superficies (Caja/Mozo/panel) manejan lo demás. El intake
crea siempre `delivery_type='delivery'`, así que ningún pedido SaaS queda afuera del filtro.

## 9. PATRÓN HOME CANÓNICO — "Cargá arriba, mirá abajo, nunca te vas." (Nico 28-jul, regla de TODAS las superficies de carga)

> Norte explícito de Nico: **"nuestras apps son como norte intuitivas."** El producto se
> construyó por piezas y cada superficie cargaba distinto; la vista del cadete
> independiente (carga arriba + estados abajo, todo inline) es la más clara y pasa a
> ser EL patrón.

**Esqueleto canónico del home de carga:**
1. **Bloque de carga ARRIBA** — 3 bocas: 📷 Foto · 📋 Pegar texto · ✍️ A mano.
2. **Estados ABAJO** — pendientes / en curso / entregados del día.
3. **CERO navegación para cargar** — todo pasa inline en el mismo home. Un botón que
   navega a otra página para cargar es un BUG de patrón (error señalado por Nico en
   el despacho 28-jul).

**Despliegue progresivo del form (cascada — vale en TODAS las superficies de carga):**
- Estado inicial: SOLO las 3 bocas visibles. Nada de campos.
- ✍️ A mano → se despliega el form VACÍO (cascada ya definida: retiro → entrega → pago).
- 📷 Foto / 📋 Texto → el agente lee → el form se despliega YA LLENO (confianza <0.8
  marcada "⚠️ REVISÁ ESTE") solo para revisar y enviar.
- El form que muestra todos los campos de entrada, antes de elegir boca, MURIÓ.

**Adopción:** vista del cadete independiente (referencia) · despacho negocio/grupo
(tab Pedidos: carga arriba + pedidos del día abajo; murió el "➕ Cargar pedido" que
navegaba) · toda superficie de carga futura nace con este esqueleto.

**Desktop ≥1024px (despacho):** mismo patrón con layout consistente — tabs arriba (o
sidebar), carga y estados aprovechando el ancho en columnas. Coherencia, no rediseño.
(El negocio real usa el despacho en compu: dejó de ser "pulido no urgente".)

**LÍMITE EXPLÍCITO:** el modelo de identidad del cadete (selector de fuente, sombreros,
chooser) sigue CONGELADO esperando definición Nico+Claude. Este patrón es UI pura,
compatible con cualquier modelo. Si una obra del patrón parece necesitar esa
definición: PARAR y preguntar.

## 8-ter. SESIONES EN PARALELO — ✅ LAUDADO Y CONSTRUIDO 30-jul (mig 131, entrar v7, app v161)

**Evidencia original:** Nico abrió la misma cuenta en celu + compu simultáneamente (28-jul,
alta Panadería Don Pedro). Hasta el 30-jul nada lo impedía ni lo detectaba.

**LAUDO Nico 30-jul: HÍBRIDO POR ROL.**
- **CADETE → invalidar la anterior** (opción 3, session_epoch last-login-wins): el estado
  vivo (GPS/driver_status, turno, settlements) no tolera dos sesiones — familia del caso
  "dos teléfonos corrompen GPS".
- **ORGANIZADOR/ENCARGADO → multi-sesión permitida**: el despacho en celu+compu es uso
  legítimo (el propio caso de Nico); no trackea GPS ni cierra turno propio. Cero cambios.

**Mecánica construida:** `staff.session_epoch` + RPC `cadete_claim_session` (bump en el
login de /entrar, exige id+teléfono+rol; fail-soft — el candado jamás rompe un login) →
la app compara su epoch al boot + foreground + cada 60s → distinto = logout SIN marcar
offline (el online es el dispositivo nuevo) → `/entrar?otra_sesion=1` con aviso "entraste
desde otro dispositivo". Sesiones legacy ADOPTAN el epoch en su próximo boot (nadie se
deslogueó por el deploy). E2E prod 30-jul con dos contextos browser: boot-kick ✓ +
guard vivo sin reload ✓ + re-entrada ✓ + RPC con teléfono ajeno = NULL sin bump ✓.

Relacionado pero distinto: el fix del chooser/sesión-viva (`hats`, bug 28-jul) decide a
qué SECTOR entrás — ese sigue CONGELADO por el modelo de identidad.

## 7. PENDIENTES BLOQUEADOS POR LA CHARLA CON LOS 8 (no diseñar a ojo)

- Mecánica fina del roster (quién tilda, qué pasa con el que llega tarde).
- Reparto del pozo.
- Pulido del despacho según uso real.

### 7-bis. Agregados de spec registrados 22-jul (obra futura, NO construir sin dale)

- **Variante negocio del despacho** (el despacho hoy habla idioma cadetería).
- **Pase de pedido con ACEPTACIÓN del que recibe** (hoy el pase ya existe; falta el
  consentimiento explícito del receptor).
- **Co-admins de grupo** (la spec §2 ya dice "puede haber más de uno"; falta UI/RPC).
- **Ventanas de turno** (definición de horarios de turno por tenant).

### 7-ter. Agregados de la pasada de producto 23-jul (a spec, NO construir sin dale)

- **REGLA DE ASIGNACIÓN (junto a ventanas-de-turno):** la asignación muestra SOLO
  el roster de HOY del tenant — no todo el equipo, no "los online" (online ≠ trabaja con
  ESTE grupo hoy: puede estar laburando para otro). Mientras no exista roster (7Tres7 hoy):
  todos los activos, como ahora.
- **ASIGNAR POR CHIPS — CONSTRUIDO en el despacho (23-jul cierre, despacho v25; réplica
  del patrón de los botones de minutos):** el dropdown murió — chips [🟢 Manuel]
  [⚪ Fernando]: un toque = asignado. Online primero (verde), offline después (gris
  atenuado, asignable igual — a veces asignás al que está por conectarse). El asignado
  queda "✓ Nombre"; tocar OTRO chip reasigna (mismo flujo, el audit de
  order_driver_changes registra igual); tocar el propio ✓ desasigna. DESBORDE: hasta 6
  chips enteros; con más, 5 + "+N más" que despliega inline (equipo chico = cero
  despliegues). **Cuando el roster del día exista, los chips muestran SOLO el roster —
  los chips son la UI natural de esa regla (lista corta por diseño); el dropdown muere
  definitivamente ahí.** Solo despacho: la asignación de Caja/panel 7Tres7 es dialecto
  de esa superficie y no se toca.
- **ACEPTACIÓN CON TIEMPO — CONSTRUIDA Y VIVA (23-jul, dale de Nico; réplica del flujo
  de confirmación de 737 Online, MISMO vocabulario de estados):** pedido externo vía
  ALIAS público nace `pending` → card destacada ARRIBA (despacho v19 pulsante si pasa
  `acceptance_alert_minutes`=10 · app v146 gated fuera de 7Tres7) → aceptar con
  [5'][15'][30'][45'][otro] → `confirmed` + `accepted_eta_minutes` (app: aceptar
  auto-asigna `driver_id`=yo; despacho: solo acepta) → el que cargó VE estados vivos en
  la página del intake (polling 8s, corte 40 min): enviado → "Aceptado — lo buscan en X
  min" → en camino → entregado. Rechazar → `cancelled` + `rejected_reason` visible con
  el motivo. **Regla server-side sin flags spoofeables:** credencial API KEY = pedido
  PROPIO → nace `confirmed`; alias público → `pending` si el tenant es
  `intake_acceptance_mode='required'` (default SaaS). **7Tres7 = 'direct': ni un pixel
  cambió.** Timeout = ALERTA visual, jamás auto-rechazo. **Teléfono WhatsApp del
  REMITENTE:** 4º lugar sin-0-sin-15, obligatorio en required-vía-alias, memoria de
  frecuente en `intake_senders` ("¡De vuelta, X!" + origen preseleccionado) — queda
  listo como destino del AVISO POR WHATSAPP (obra corta futura, NO construida).
  Mig 121 · merchant-intake v7 · intake-form v11 · despacho v19 (polling 30s) · app
  v146. E2E completo 23-jul con residuo cero. Resta hermana: pase de mano con
  aceptación (§7-bis, aparte).
- **AVISO WHATSAPP AL ACEPTAR/RECHAZAR — CONSTRUIDO (23-jul cierre; mig 122,
  merchant-intake v8, despacho v21, app v148):** tras registrar la decisión se abre
  `wa.me` al remitente con el mensaje armado (el humano toca enviar — cortesía, no
  transacción: si no se manda, la decisión vale igual). Patrón Caja/rendición: wa.me,
  NUNCA API. Sin teléfono (direct) → nada. Los dos canales conviven (página de estados
  vivos + WhatsApp). Con hora pactada el tiempo se lee contra ella ("Lo busco 21:15
  para tu pedido de las 21:30"). `orders.sender_phone_digits` la escribe el edge
  normalizada sin-0-sin-15 server-side. **Regla wa.me: solo dingbats de texto (✓ ✕ — ·)
  — los emojis con presentación emoji llegan como "�".** Pie "· Cadete OK" en cada
  mensaje (marca en el WhatsApp comercial, patrón rendición).
- **BOCA 1 (agente lector de foto/texto) — CONSTRUIDA Y VIVA EN SOMBRA (23-jul noche,
  dale de Nico):** edge `intake-vision` v2 deployado (claude-opus-4-8, structured output,
  contexto por tenant desde business_config, cap $10/mes en vespa_api_usage, la imagen NO
  se persiste) + UI en intake-form v9 (que sirve a TODAS las superficies: link público,
  despacho y app del cadete vía su intake-link): 📷 foto / 📋 texto pegado → "Leyendo…
  (~10 seg)" con voz y timeout 20s → campos llenos, confianza <0.8 marcada "⚠️ REVISÁ
  ESTE" → el humano SIEMPRE envía. Botón visible SOLO en tenants de sombra
  (`business_config.intake_vision_enabled`: nico + 7Tres7) vía list_origins.vision_enabled.
  Telemetría `intake_vision_reads`: extraído vs enviado (shadow_feedback al enviar).
  **GATE DE DESTAPE (aprobado por Nico, POR BOCA — no todo-o-nada):** dirección ≥85% y
  monto ≥95% sobre ≥30 lecturas reales, de las cuales AL MENOS 10 deben ser FOTOS de
  papel físico (ticket/manuscrito con celu de la flota, J7 incluido) — el texto pegado es
  el caso fácil; el gate lo decide el papel arrugado con mala luz. Si solo el texto rinde,
  se destapa la boca de texto y la foto sigue en sombra. Nico junta las lecturas en la
  calle; el destape se decide con la telemetría a la vista.
- **REGLA DEL VISTAZO (refinamiento de Nico, 23-jul):** el encabezado COLAPSADO de una
  card de pedido contesta las preguntas del vistazo — ¿a dónde? ¿para cuándo? — NUNCA
  hay que expandir para saber la hora. Expandir es para el detalle (nombre, items,
  botones), no para los datos que deciden el orden de trabajo. Aplica en las DOS
  superficies (cards del despacho Y Envíos de la app del cadete). Los "para ya" no
  muestran nada (ausencia de hora = lo antes posible).
- **REGLA DE POSICIÓN DEL TIEMPO (ajuste de Nico, 23-jul noche):** la hora pactada es
  metadata del PEDIDO y vive en la ESQUINA SUPERIOR DERECHA de la card — el territorio
  del tiempo (junto a "hace X min" / "FALTAN XM") — NUNCA en el cuerpo junto a las
  direcciones (pegada al HASTA se lee como hora de LLEGADA, que nadie puede prometer).
  El cuerpo es espacio (DESDE/HASTA); la esquina es tiempo. Formato "🕐 21:30" simple,
  amarillo, sin "para las". Convivencia de dos datos de tiempo: pactada primero,
  antigüedad después ("🕐 21:30 · hace 2 min"); en cards angostas (app) va un solo
  dato (el countdown contra la pactada YA es la esquina).

---
---

# Apéndice A — Auditoría de coincidencia (SNAPSHOT 21-jul-2026, no es parte de la spec)

> Contraste spec ↔ construido al día del registro. Este apéndice ENVEJECE; la spec de
> arriba no. Divergencias conocidas también anotadas en `PLAN-REGISTRO-ABIERTO.md`.

## ✅ COINCIDE (ya está así)

| Spec | Lo construido |
|---|---|
| §1 "Ya tengo cuenta" = solo teléfono, sin preguntar tipo | Login app (v125) y despacho (v1): teléfono primero, cero pregunta de tipo de usuario |
| §1 "+ PIN si el rol lo pide" | Política por rol de la RPC `login_por_telefono`: cadete sin PIN directo, encargado/a siempre PIN (app v125 + despacho v1 21-jul) |
| §2 grupo = entidad persistente con su config | Tenant `courier_group` en `business_config` (zonas, orígenes, intake propios) |
| §5 Online/Offline siempre visible arriba, no-tab | Header de la app cadete: status Online/Offline sticky |
| §5 "Extra" existe | Plus Fase 2: botón "➕ Extra" + modal declarar (migs 69/70, 3 modos) |
| §5 "Pasar pedido" existe | Pase de mano (mig 105 + `docs/PASE-DE-MANO-DISENO.md` + UI en app) |
| §6 quién-paga-el-recargo con default cliente + una línea | Onboard P3: radio `zone_surcharge_paid_by`, default `customer`, explicación breve — patrón confirmá-o-cambiá |
| §6 PIN del dueño una vez | Desde 21-jul: PIN obligatorio en el alta, "no se muestra de nuevo" (matiz: la spec dice *mostrado* una vez; hoy es *elegido* una vez — decidir en el rediseño) |
| §6 zonas automáticas al alta | `insert_merchant`: 5 círculos default si el wizard no manda zonas |
| §4 boca 2 (enlace intake directo) | intake-key auto-provisionada (mig 109) + `intake-form.html` + orígenes que aprenden (`business_config.origins`) |

## 🟡 LO SOPORTA PERO FALTA UI

| Spec | Qué existe / qué falta |
|---|---|
| §1 chooser "¿a cuál entrás?" | La RPC devuelve TODAS las filas del teléfono (multi-fila S9). Falta el chooser: hoy el front elige solo (ver PENSAMOS DISTINTO) |
| §2 roster de turno con tilde | `driver_status` online/offline + sección Equipo del despacho (alta por teléfono, queda en memoria). Falta el tilde "trabaja hoy" y la noción participación-por-turno (mecánica fina bloqueada por la charla con los 8, §7) |
| §2 grupo hereda precios del admin | Piezas: `staff.trip_fee` + `cadete_business_terms.base_trip_fee` (mig 70, dormida). Falta el copiar-al-crear y el editor de precios del grupo |
| §3 cadete hereda zonas del negocio que lo contrata | Zonas por tenant + `fn_detect_zone_for_business` existen. Falta el mecanismo de herencia con override que no contamina |
| §4 boca 1 (pegar texto/captura → agente desglosa → editable) | PoC LLM de intake validado (roadmap F4, "engancha con límites") + maquinaria Vespa de direcciones + form editable. Falta el flujo integrado en producto |
| §5 tab Historial | "Mis cierres 30d" existe como modal — falta como tab |
| §5 tab Perfil (cadete) | Perfil del NEGOCIO existe (panel, mig 98). Falta perfil del cadete |
| §5 Precios/Zonas solo dueño de tenant | Editor de zonas multi-tenant existe (`_z2Save` estampa `business_id`) pero vive en el panel gated por teléfono de Nico. Falta gating por rol dueño-de-tenant generalizado (despacho no tiene editor) |

## 🔴 PENSAMOS DISTINTO (hoy vs spec)

| Hoy | La spec dice |
|---|---|
| Onboard P1 con TRES puertas y "Creá tu grupo / cadetería" como **tipo de alta**; el creador nace rol `encargado` | El grupo NO es tipo de cuenta: es un **modo de trabajo** que un **cadete** crea desde su cuenta; el creador es cadete + admin (puede haber varios admins) |
| "Soy cadete" en onboard = **lead** (`interested_couriers`, "te avisamos") — dead-end | "Soy cadete" es una puerta REAL de alta (cuenta operativa del cadete solo) |
| Login multi-tenant elige **solo**: app prefiere 7Tres7 (`LOGIN_PREFER_BIZ`), despacho prefiere `courier_group` (21-jul) | **Chooser**: el usuario elige a cuál entra. Ambas preferencias = **PARCHE TEMPORAL** anotado (→ chooser Etapa E) |
| `insert_merchant` setea trial **14 días** | Trial **60 días** (ya estaba anotado como brecha en el plan; ahora es decisión de spec) |
| Onboarding negocio: 4 pantallas con decisiones abiertas; sin rubro, sin precio base sugerido, sin preview de cierre, sin pantalla "así te queda" | Mínimo de 3 pantallas + decisiones finas con default preseleccionado + preview cierre + "así te queda". (La maquinaria de datos coincide; el FLUJO es el que difiere) |
| Zonas con **centro fijo del tenant** | Cadete solo: círculos sugeridos desde el **negocio de ORIGEN de cada pedido** (cobro por origen móvil, Modelo A). El intake ya lleva `origin` por pedido; la zonificación desde origen no existe |
| Membresía del grupo = fila `staff` permanente (`is_active`) | Participación **POR TURNO** sobre un roster persistente de disponibles |
