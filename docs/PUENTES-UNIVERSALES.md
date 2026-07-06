# PUENTES UNIVERSALES — Cadete OK como capa de última milla enchufable

> Investigación de producto técnico · 06-jul-2026 · estado de las plataformas verificado con fuentes web reales.
> Tesis: **UN intake canónico + N adaptadores.** El contrato del puente VERDE
> (`Verdu-App/docs/PUENTE-CADETE-OK.md`) no es un caso especial: es la **primera instancia del
> contrato universal**. Cualquier comercio con presencia digital (tienda nube, WooCommerce, ML Flex,
> web propia, o NADA más que WhatsApp) debe poder enchufar sus pedidos y que Cadete OK haga la calle.

---

## Resumen ejecutivo — ranking de puertas

| # | Puerta | Esfuerzo | Barrera de entrada | Potencial ciudad chica | Veredicto |
|---|--------|----------|--------------------|------------------------|-----------|
| 1 | **Formulario / link / QR propio** (comercio sin sistema) | Bajo (PoC ya validado: `poc-intake.html`) | Ninguna | **Enorme**: farmacias, corralones, veterinarias, rotiserías — el 90% del comercio de una ciudad de 60k NO tiene e-commerce | **Construir YA** (es la F3 del roadmap) |
| 2 | **Tiendanube** (app de shipping carrier) | Medio | Aprobación del Platform Team + partner + revenue share en apps de envío | Alto: ~60.000 tiendas activas en Argentina; estimado 60-90 por ciudad de 60k hab | **LA puerta e-commerce.** Un solo desarrollo certificado sirve a todo el interior |
| 3 | **WooCommerce / web propia** (plugin liviano + snippet) | Bajo-Medio | Ninguna (no hay certificación) | Medio: long tail real pero disperso | Segundo adaptador e-commerce, sin gatekeeper |
| 4 | **Mercado Libre Envíos Flex** (operar la flota de N vendedores) | Medio-Alto | OAuth + alta de "mensajería" por formulario + **app Flex de ML obligatoria para escanear (no integrable)** | **HOY CERO en General Pico**: Flex solo cubre CABA/GBA, Gran Córdoba, Rosario, Mendoza, La Plata (+ Tucumán/Salta en expansión) | Guardar en la heladera; monitorear expansión de cobertura. Jugada grande si Flex llega al interior |
| 5 | **Shopify** (CarrierService API) | Medio | La TIENDA necesita plan Advanced+ o fee mensual para rates de terceros | Bajo en interior argentino (Shopify es marginal vs Tiendanube) | Solo si un cliente concreto lo pide |
| 6 | **PedidosYa / Rappi** | — | Jardín cerrado (sus APIs venden SU flota, no aceptan la tuya) | — | **Competencia, no integración.** Cadete OK es el anti-agregador: $500 fijo vs 18-33% del ticket |

**Estándar a adoptar como inspiración del contrato:** Open Delivery (Abrasel, Brasil) — el único
estándar real de APIs de logística de delivery en LATAM. No adoptarlo literal hoy, pero alinear el
vocabulario de estados con él y con los fulfillment events de Tiendanube (ver §Estándares).

**Las 3 sorpresas de la investigación:**

1. **Tiendanube tiene una API de shipping carriers hecha EXACTAMENTE para esto**: la tienda instala
   la app "Cadete OK", el checkout llama un callback nuestro para cotizar (las zonas/tarifas de
   Cadete responden en vivo, con soporte nativo de `accepts_cod` = pago contra entrega, clave en el
   interior), y el tracking vuelve por Fulfillment Events (`dispatched → out_for_delivery →
   delivered`). Un solo desarrollo certificado una vez = instalable por cualquier tienda nube del
   país. Nadie está siendo "el carrier local de ciudades chicas" — los carriers listados son OCA,
   Andreani, Correo, moto-mensajerías de AMBA.
2. **ML Flex tiene un endpoint específico para mensajerías** (`POST /flex/sites/{SITE}/users/
   {COURIER_USER_ID}/courier-shipment/v1`): una empresa de logística se registra por formulario,
   vincula su cuenta por OAuth y reporta los shipments que gestiona para ganar visibilidad y ser
   elegida por vendedores. O sea: **operar el Flex de N vendedores con UNA flota es un modelo que
   ML contempla formalmente**. El bloqueo: la app Flex de ML (escaneo QR) NO es integrable — los
   cadetes tendrían que usar dos apps — y Flex no cubre el interior chico todavía.
3. **PedidosYa expone una Courier API abierta** (crear envío punto a punto, tracking, webhooks) —
   es decir, vende su flota como servicio. Confirma el modelo de negocio de Cadete OK por el espejo:
   ellos cobran por su red en ciudades grandes; Cadete OK es la misma pieza donde ellos no llegan o
   cobran 18-33%. Y de yapa: su modelo de callbacks/estados es una referencia de diseño gratis.

---

## Arquitectura: intake canónico + N adaptadores

### Principio

El contrato VERDE ya definió la forma correcta: **evento del sistema origen → edge adaptador →
INSERT en `orders` → el cadete opera con la app de siempre → webhook de vuelta con el estado**.
Generalizar = separar lo que es **canónico** (idéntico para todos) de lo que es **del adaptador**
(traducción por plataforma).

```
 ORIGEN                    ADAPTADORES                NÚCLEO CADETE OK           VUELTA
┌──────────────┐        ┌──────────────────┐       ┌─────────────────────┐   ┌──────────────────┐
│ VERDE (bus   │──────► │ adapter-verde    │       │                     │   │ dispatcher de    │
│  eventos)    │        │ (ya diseñado)    │──┐    │  POST /intake-order │   │ status (trigger  │
├──────────────┤        ├──────────────────┤  │    │  (edge canónica)    │   │ orders.status →  │
│ Tiendanube   │──────► │ adapter-tn       │  ├──► │   · valida token    │──►│ cola de webhooks)│
│ (webhooks +  │        │ (webhook order/  │  │    │   · idempotencia    │   │        │         │
│  carrier cb) │        │  paid + rates cb)│  │    │   · geocode         │   │        ▼         │
├──────────────┤        ├──────────────────┤  │    │   · INSERT orders   │   │ cada adaptador   │
│ WooCommerce  │──────► │ adapter-woo      │  │    │     (business_id)   │   │ traduce al mundo │
├──────────────┤        ├──────────────────┤  │    │                     │   │ del origen:      │
│ Form/QR/WA   │──────► │ (ES el intake    │──┘    │  cadete: GPS, TSP,  │   │ · TN fulfillment │
│ (sin sistema)│        │  directo, F3)    │       │  entregado, cierre  │   │ · Woo status     │
└──────────────┘        └──────────────────┘       └─────────────────────┘   │ · bus VERDE      │
                                                                             │ · WhatsApp al    │
                                                                             │   comercio       │
                                                                             └──────────────────┘
```

Reglas de oro:

- **El núcleo no sabe de plataformas.** `orders` no gana columnas `tiendanube_*`. Todo lo específico
  del origen vive en `merchant_integrations` (credenciales/config) y en el par
  (`source`, `external_id`) del pedido.
- **Un adaptador = una edge function** (o un par inbound/outbound). Se agregan sin tocar el núcleo.
- **La app del cadete no cambia NUNCA por sumar una puerta.** Esa es la promesa del diseño.

### El intake canónico (v1) — generaliza el contrato VERDE

Endpoint: `POST /functions/v1/intake-order` (Supabase edge, proyecto `yfdustfjfmifvgybwinr`).
Auth: Bearer token por integración (tabla `merchant_integrations`, scoped a `business_id` — se apoya
en F0 multi-tenant, mismo gate que el puente VERDE).

```json
{
  "source": "verde | tiendanube | woocommerce | shopify | form | flex",
  "external_id": "id del pedido en el sistema origen",
  "business_id": "(implícito en el token; explícito solo para service-role)",
  "customer": { "name": "…", "phone": "+54923…" },
  "delivery": {
    "address": "Calle 18 nro 737, General Pico",
    "notes": "portón negro, tocar timbre",
    "lat": null, "lng": null,
    "scheduled_for": "2026-07-08T18:00:00-03:00"
  },
  "items_text": "2 kg papa · 1 atado acelga · 6 huevos",
  "total": 12345,
  "payment": {
    "method": "efectivo | transferencia | mp | qr | cuenta_corriente",
    "status": "pagado | a_cobrar | cuenta_corriente"
  }
}
```

Decisiones (todas ya validadas en VERDE / poc-intake):

- **Idempotencia:** UNIQUE (`business_id`, `source`, `external_id`). Reintento del origen = 200 con
  el mismo `order_id`, nunca pedido duplicado. (Los webhooks de Tiendanube reintentan hasta 18 veces
  en 48 h — sin esto, cada retry sería un pedido fantasma y un ticket impreso.)
- **`items_text` plano, no catálogo:** el cadete necesita saber QUÉ lleva, no un join de productos.
  El catálogo es problema del origen. (Lección VERDE: "items como texto".)
- **`payment.status` separado del método** (3 valores: `pagado`/`a_cobrar`/`cuenta_corriente`) — la
  info crítica del cadete es si maneja plata (roadmap F3/F6). El método sugiere el estado, nunca lo
  fuerza.
- **Geocode en el intake, no en el origen:** si no vienen `lat/lng`, la edge `geocode` (v10, con
  cache) resuelve. Los orígenes e-commerce mandan dirección estructurada; el form manda pin.
- **Respuesta siempre `{ok, order_id?, error?}`** — nunca throw enmascarado
  (regla `feedback_server_action_throw_enmascarado_skew`).
- **Triggers de `orders` scopeados por tenant ANTES del primer origen externo** — hoy
  `create_print_jobs_for_order` imprimiría en la cocina de 7Tres7 con un INSERT ajeno (gate ya
  documentado en el addendum 06-jul del roadmap).

### El webhook de vuelta canónico (status out)

Trigger sobre `orders.status` → cola (`pg_net`/tabla outbox) → POST firmado (HMAC-SHA256 con el
secret de la integración, mismo patrón `x-linkedstore-hmac-sha256` de Tiendanube) al
`callback_url` de la integración:

```json
{
  "event": "order.status",
  "order_id": "uuid Cadete OK",
  "external_id": "id del origen",
  "source": "tiendanube",
  "status": "confirmed | delivering | delivered | cancelled | failed",
  "happened_at": "2026-07-08T19:42:11-03:00",
  "proof": { "lat": -35.66, "lng": -63.75, "auto": true }
}
```

**Mapa de estados canónico** (el de VERDE + `failed` reservado para intento fallido, que Tiendanube
y todo el mundo real necesitan):

| Canónico Cadete OK | VERDE | Tiendanube (fulfillment event) | WooCommerce | Shopify |
|---|---|---|---|---|
| `confirmed` | confirmado | `dispatched` (al despachar) | processing | fulfillment created |
| `delivering` | en_reparto | `out_for_delivery` | (custom status) | out_for_delivery |
| `delivered` | entregado | `delivered` | completed | delivered |
| `cancelled` | cancelado | `failure` | cancelled | cancelled |
| `failed` (futuro) | — | `delivery_attempt_failed` | (nota) | attempted_delivery |

Retries de la vuelta: adoptar la política de Tiendanube como espejo (esperar 2xx, reintentos con
backoff exponencial, tope de intentos y ventana de 48 h) — es el estándar de facto razonable.

### Tabla nueva: `merchant_integrations`

`business_id` · `source` · `credentials` (jsonb cifrado: access_token de la plataforma, secrets) ·
`callback_url` · `hmac_secret` · `active`. Un negocio puede tener N integraciones (la verdulería:
`verde` + `form`; una tienda nube: `tiendanube` + `form`).

---

## 1. Tiendanube / Nuvemshop — LA puerta e-commerce del interior

**Qué es:** la plataforma e-commerce dominante en Argentina: ~**60.000 tiendas activas** en el país
(170.000+ en la región), facturación 2025 ≈ $2 billones. En Córdoba provincia hay ~3.500 tiendas.
Extrapolando per cápita (60k tiendas / 47M hab ≈ 1,3 cada 1.000 habitantes), **una ciudad de 60.000
habitantes como General Pico tendría del orden de 60-90 tiendas nube** (estimación propia, validar
caminando: buscar "General Pico" en tiendas nube es un ejercicio de una tarde).

**La API de shipping carriers** (documentada, madura, exactamente nuestra forma):

- `POST /shipping_carriers` — la app registra el carrier "Cadete OK" en la tienda con un
  `callback_url` y `types: "ship,pickup"`.
- **Callback de tarifas:** en cada checkout, Tiendanube hace POST a nuestro callback con origen,
  destino, items (peso/dimensiones) → respondemos `rates[]` con `price`, `type` ship/pickup,
  ventana de entrega (`min/max_delivery_date`) y — clave para el interior — **`accepts_cod`**
  (efectivo contra entrega, default true). Las 4 zonas circulares de Cadete OK + el $500 se cotizan
  acá en vivo. Respuestas cacheadas 15 min; hay circuit breaker (500+ reqs/30min con >50% de fallas
  lo abre) → responder 4xx para "fuera de cobertura", nunca 5xx.
- **Webhooks de órdenes:** `order/created`, `order/paid`, `order/packed`, `order/cancelled`… con
  HMAC `x-linkedstore-hmac-sha256` y retries (18 intentos / 48 h). El adaptador escucha `order/paid`
  (o `packed`, a definir con el primer merchant) y postea al intake canónico.
- **Tracking de vuelta:** `POST /orders/{id}/fulfillments` con estados `dispatched`,
  `out_for_delivery`, `delivered`, `delivery_attempt_failed`, `failure` — mapeo 1:1 con nuestro
  webhook de vuelta. El comprador ve el tracking dentro de Tiendanube.

**Alta / certificación:** crear app en el Partners Portal → completar el formulario de shipping
(https://forms.gle/oqP1BrtwMzNb7xCM9) → aprobación del Platform Team para acceder a los endpoints de
`shipping_carriers`. Requisitos de partner: acuerdo de colaboración, revisión técnica de la
integración, calidad mínima en reviews de la tienda de apps, soporte en horario local, y — atención —
**revenue share con Tiendanube aplica específicamente a apps de pagos y envíos**. Negociar/leer ese
acuerdo ANTES de comprometer el pricing de $500 (el revenue share podría comerse margen o forzar
un precio distinto para pedidos vía Tiendanube). Contacto: partners@tiendanube.com.

**Esfuerzo estimado:** el adaptador en sí es chico (2 edges: rates-callback + webhook-in; 1 llamada
saliente: fulfillments). Lo que lleva tiempo es el ciclo partner: alta, OAuth de instalación de la
app, revisión, publicación. Semanas de calendario más que de código.

**El factor sorpresa:** nadie ocupa el lugar de "carrier local de ciudades chicas" en la tienda de
apps — los carriers existentes (OCA, Andreani, Correo Argentino, envia.com, moto-mensajerías) son
nacionales o de AMBA. **"Cadete OK: entrega en el día en tu ciudad"** instalable por cualquier
tienda nube del interior es una categoría vacía. Y es auto-expansiva: la app publicada UNA vez
sirve para General Pico, Santa Rosa, Trenque Lauquen, Realicó… cada ciudad nueva solo necesita
flota + zonas (que el onboarding self-service `onboard.html` ya resuelve).

Fuentes: https://tiendanube.github.io/api-documentation/resources/shipping-carrier ·
https://tiendanube.github.io/api-documentation/resources/webhook ·
https://www.tiendanube.com/socios/tecnologicos ·
https://dev.tiendanube.com/docs/applications/overview ·
https://www.ambito.com/negocios/tiendanube-acelera-inteligencia-artificial-y-apunta-al-millon-marcas-latinoamerica-n6198958 ·
https://infonegocios.info/nota-principal/tiendanube-evolucion-la-apuesta-del-unicornio-argentino-para-captar-empresas-que-generen-mayor-volumen-de-transacciones-cuales-son-los-planes-en-cordoba

---

## 2. Mercado Libre — Envíos Flex

**Qué es:** Flex = el vendedor entrega con flota propia (o contratada) en el día / al día siguiente.
ML lo posiciona con mejor exposición de la publicación. El vendedor etiqueta el paquete con QR, un
driver lo escanea con **la app Flex de ML** y entrega.

**Lo que la API expone (developers.mercadolibre.com.ar/es_ar/envios-flex):**

- Suscripción del seller a Flex: `GET /flex/sites/{SITE}/users/{USER}/subscriptions/v1` (estados
  `creating/pending/activating/in/out`).
- Configuración de cobertura por zonas o radio:
  `GET|PUT /flex/sites/{SITE}/users/{USER}/services/{SERVICE}/configurations/coverage/zones/v1`
  (+ variante radio para Envíos Turbo), rangos horarios de entrega, feriados.
- Opt-in por ítem: `POST|DELETE /flex/sites/{SITE}/items/{ITEM}/v2`.
- Estados del envío: `GET /shipments/{SHIPMENT_ID}` (`shipped`, substatus `out_for_delivery`,
  `receiver_absent`, etc.) + notificaciones (topic de shipments; topic **flex handshakes** para
  transferencias de paquete entre transportistas).
- **La puerta para terceros:** `POST /flex/sites/{SITE}/users/{COURIER_USER_ID}/courier-shipment/v1`
  — una **mensajería** (cuenta de negocio ML propia, registrada mediante formulario + OAuth con la
  app integradora) reporta los shipments que gestiona; ML la procesa y posiciona según performance
  para que los sellers la elijan. `GET /flex/sites/{SITE}/shipments/{ID}/assignment/v2` identifica
  al driver asignado. Rate limit duro: 1000 rpm en recursos FLEX.

**Las dos barreras:**

1. **Cobertura: Flex NO existe en General Pico.** Disponible en CABA, GBA, Gran Córdoba, Rosario,
   Mendoza y La Plata, con expansión anunciada a Tucumán y Salta. En el mercado inicial de Cadete OK
   hay CERO vendedores Flex hoy. (Fuente: https://www.mercadolibre.com.ar/ayuda/5045)
2. **La app Flex de ML no es integrable**: el escaneo/entrega pasa por SU app; la documentación lo
   dice explícito — "las empresas logísticas deberán adaptarse". El cadete operaría con dos apps
   (Cadete OK para GPS/cierres/TSP + Flex para escanear), o Cadete OK queda como capa de gestión
   por encima.

**Veredicto:** la jugada "una flota opera el Flex de N vendedores" es real y está contemplada por ML
(el endpoint de mensajerías existe para eso), y en una ciudad mediana tipo Gran Córdoba habría
densidad de sellers para venderla. Pero para el mercado actual (interior chico) es **heladera**:
monitorear la expansión de cobertura de Flex; si ML abre ciudades de 50-100k habitantes, Cadete OK
ya tiene la flota instalada y el adaptador es incremental. No gastar esfuerzo hoy más que dejar el
`source: "flex"` reservado en el enum del intake.

Fuentes: https://developers.mercadolibre.com.ar/es_ar/envios-flex ·
https://www.mercadolibre.com.ar/ayuda/5045 ·
https://blog.rapiboy.com/mercado-libre/integrar-mercado-envios-flex-secretos/

**Mercado Shops:** corre sobre las mismas APIs de ML (orders/shipments); si un comercio local vende
por Mercado Shops sin Flex, su caso se resuelve con la puerta #1 (form) o esperando Flex. No es una
puerta separada.

---

## 3. E-commerce genérico — WooCommerce, Shopify, web propia

### WooCommerce (la web "seria" del comercio de ciudad chica que no usa Tiendanube)

- **Sin gatekeeper**: no hay certificación ni revisión. Un plugin PHP chico registra un shipping
  method ("Cadete OK — entrega en el día") vía la Shipping Method API y configura un webhook
  `order.created`/`order.updated` → adaptador → intake canónico. La vuelta escribe el estado del
  pedido (`completed`) o una order note vía REST API v3.
- Payload del webhook = la orden completa del REST API (dirección, teléfono, items, totales) —
  mapea directo al intake. Firma HMAC en header `X-WC-Webhook-Signature`.
- Realidad: instalar un plugin en el WordPress del comercio requiere tocar SU hosting → el
  onboarding es artesanal (o se les da un snippet de webhook manual desde el admin de Woo, que no
  requiere plugin para la parte de intake — solo para cotizar en el checkout).
- Fuentes: https://developer.woocommerce.com/docs/apis/rest-api/ ·
  https://developer.woocommerce.com/docs/features/shipping/shipping-method-api/ ·
  https://woocommerce.github.io/woocommerce-rest-api-docs/

### Shopify (por completitud — marginal en el interior argentino)

- CarrierService API (`write_shipping`): callback de rates igual que Tiendanube (Tiendanube se
  inspiró en este diseño). **Barrera del lado de la TIENDA:** rates de terceros solo con plan
  Advanced+, plan anual, o fee mensual extra ("third-party carrier-calculated shipping") — planes
  que un comercio de ciudad chica argentina rara vez tiene. Webhooks `orders/create` + Fulfillment
  API para la vuelta.
- Veredicto: adaptador reactivo (si aparece UN cliente que lo pide), nunca proactivo.
- Fuentes: https://shopify.dev/docs/api/admin-rest/latest/resources/carrierservice ·
  https://help.shopify.com/en/manual/fulfillment/setup/shipping-rates/third-party-carrier-calculated-shipping

### Web propia / long tail (el 90% real)

Tres niveles, todos desembocando en el MISMO intake:

1. **Link/QR de intake** (cero integración): el comercio tiene un link
   `cadete.ok/p/{slug-del-negocio}` — el formulario dos puntas del PoC con el origen ya fijado.
   Lo pega en su Instagram, lo imprime como QR en el mostrador, lo manda por WhatsApp al cliente
   ("cargá tu dirección acá"). Es la F3 del roadmap con branding por negocio.
2. **Snippet JS embebible**: un `<script>` que inyecta el botón "Envío por Cadete OK" en cualquier
   página propia y abre el mismo formulario prellenado (items/total por querystring). Costo: días.
3. **POST directo al intake** para el comercio con desarrollador propio: la API pública documentada
   (el contrato canónico de arriba, tal cual). VERDE es exactamente este nivel.

---

## 4. Farmacias y verticales de ciudad chica (corralones, veterinarias, rotiserías)

**Investigado (Zetti, SIAF, Sifar y el ecosistema):** los sistemas de gestión de farmacia argentinos
(Zetti/Farmatronic — 35+ años, líder; SIAF; Sifar; DataFarma) son software de mostrador: POS +
obras sociales + trazabilidad + receta electrónica. **Ninguno publica una API abierta de pedidos ni
un marketplace de integraciones de delivery.** Las integraciones que existen (e-commerce de farmacia
tipo NexoSmart) son proyectos a medida de meses. No hay puerta API realista acá.

**La realidad práctica** (coincide con la intuición del roadmap): la farmacia de ciudad chica recibe
pedidos por **teléfono y WhatsApp**, los anota, y el delivery es el cadete de siempre o el hijo del
dueño. Lo mismo el corralón (pedidos por teléfono, entrega con su camioneta), la veterinaria y la
rotisería sin sistema.

**El puente realista = la puerta #1**: formulario dos puntas + panel del negocio (F3 diseño-objetivo
ya cerrado) + la 2ª entrada WhatsApp (bot→link, número central de la plataforma). El caso farmacia
fue LITERALMENTE el caso difícil con el que se validó `poc-intake.html`, y las 3 patas del cobro
(`pagado`/`a_cobrar`/`cuenta_corriente`) existen porque la farmacia y el corralón viven de la cuenta
corriente. Particularidades del vertical a tener en el radar (NO construir hoy): cadena de frío
(insulinas), receta retenida (el cadete lleva Y trae papel — es un caso "dos puntas con vuelta"),
y en corralones el peso/volumen (queda fuera: Cadete OK es moto, no flete).

Fuentes: https://zetti.com.ar/ · https://www.siaf.com.ar/productos/siaf-sistema-para-farmacias ·
https://www.nexosmart.com.ar/soluciones/farmacia-online/

---

## 5. Agregadores — PedidosYa / Rappi: competencia, no integración

- **PedidosYa Courier API** (https://developers.pedidosya.com/): API abierta para que un comercio o
  integrador despache paquetes CON LA FLOTA DE PedidosYa — estimate → create → confirm → tracking →
  proof of delivery, con callbacks configurables y estados (`CONFIRMED`, `IN_PROGRESS`, …).
  Credenciales pidiéndolas a PedidosYa. Es la dirección INVERSA a Cadete OK: ellos alquilan su
  flota; Cadete OK le da flota propia barata al comercio. No hay endpoint para "enchufar tu flota
  a PedidosYa" — jardín cerrado del lado de la oferta de repartidores.
- **Rappi Cargo** (https://dev-portal.rappi.com/): mismo modelo — API para crear/cancelar/trackear
  envíos con flota Rappi, recomendada para 1.000+ pedidos/mes. También jardín cerrado del lado
  flota.
- **Conclusión:** no hay integración que valga. La relación es competitiva y el material comercial
  ya lo captura (cuadro comparativo del roadmap: PedidosYa 18-33% del ticket vs $500 fijo ≈ 1,8%).
  El único uso futuro imaginable es defensivo: si un cliente grande pide "fallback cuando no tengas
  cadetes", el adaptador OUTBOUND hacia la Courier API de PedidosYa existe — pero contradice la
  tesis (el foso es el precio fijo) y no se diseña hoy.

---

## 6. Estándares — ¿hay un contrato de facto que adoptar?

- **Open Delivery (Abrasel, Brasil — https://www.opendelivery.com.br/,
  https://abrasel-nacional.github.io/docs/):** el único estándar real de la región. Tres protocolos:
  Menú & Pedidos, **Logística** (cotizar, despachar, trackear entregas — incluso combinación de
  pedidos) y Contratación. Versionado (v1.7 en 2026), gobernado por la asociación de bares y
  restaurantes, con adopción creciente en el ecosistema brasileño (y Nuvemshop es brasileña…).
  **Decisión sugerida:** NO adoptarlo literal hoy (agrega superficie sin un cliente que lo pida),
  pero (a) mantener el intake canónico conceptualmente mapeable a su protocolo de Logística —
  nuestros campos ya son un subconjunto—, y (b) si Cadete OK algún día mira Brasil o quiere
  interoperar con POS gastronómicos, Open Delivery ES la puerta.
- **Fulfillment events de Tiendanube / Shopify:** el vocabulario de estados
  (`dispatched / out_for_delivery / delivered / delivery_attempt_failed / failure`) es el estándar
  de facto del e-commerce. El mapa de estados canónico de arriba ya lo cubre; la única deuda es
  `failed` (intento fallido) que hoy no existe en `orders.status` — reservarlo en el contrato v1,
  implementarlo cuando un origen lo exija.
- **Webhooks:** no hay estándar universal; la convención dominante (HMAC-SHA256 en header + retries
  con backoff + ventana de 48 h) es la que ya adoptamos por espejo de Tiendanube.

---

## Roadmap sugerido (3 pasos)

**Paso 1 — Endurecer el intake canónico como contrato público (con VERDE de conejillo).**
Es la F3 + el puente VERDE que YA están decididos, con dos agregados baratos que compran la
universalidad: (a) tabla `merchant_integrations` con token/HMAC/callback por integración en vez de
credenciales ad-hoc del puente, y (b) `source` + `external_id` + UNIQUE de idempotencia en `orders`
desde el día uno. Gates: los mismos del addendum 06-jul (etapa 2 multi-tenant + triggers scopeados).
Entregable extra: UNA página de docs del contrato (request, respuesta, estados, firma de la vuelta)
— esa página ES el producto "puentes".

**Paso 2 — Adaptador Tiendanube + alta de partner (la puerta e-commerce).**
En paralelo al calendario (el ciclo de aprobación es de semanas): alta en Partners Portal, formulario
de shipping apps, leer el acuerdo de revenue share de envíos ANTES de comprometer pricing. Código:
edge `tn-rates` (callback de cotización con las zonas del negocio), edge `tn-webhook` (order/paid →
intake), salida `fulfillments` desde el dispatcher de status. Piloto: 2-3 tiendas nube reales de
General Pico (validar primero cuántas hay — una tarde de research comercial). Éxito = una tienda
instala la app sola y su primer pedido sale a la calle sin que nadie toque nada.

**Paso 3 — Long tail (QR/snippet) + heladera vigilada.**
Branding del link/QR de intake por negocio (`cadete.ok/p/{slug}`) + snippet JS embebible → cubre
farmacias, corralones, veterinarias, rotiserías y cualquier Instagram-comercio. WooCommerce como
segundo adaptador e-commerce cuando aparezca el primer cliente Woo. ML Flex y Open Delivery quedan
en observación con triggers claros: Flex abre cobertura en ciudades chicas → construir el adaptador
mensajería; un cliente/mercado pide Open Delivery → mapear el contrato.

---

## Apéndice: fuentes principales

- Tiendanube Shipping Carriers: https://tiendanube.github.io/api-documentation/resources/shipping-carrier
- Tiendanube Webhooks: https://tiendanube.github.io/api-documentation/resources/webhook
- Tiendanube Partners: https://www.tiendanube.com/socios/tecnologicos · https://dev.tiendanube.com/docs/applications/overview
- Tiendanube en números: https://www.ambito.com/negocios/tiendanube-acelera-inteligencia-artificial-y-apunta-al-millon-marcas-latinoamerica-n6198958 · https://infonegocios.info/nota-principal/tiendanube-evolucion-la-apuesta-del-unicornio-argentino-para-captar-empresas-que-generen-mayor-volumen-de-transacciones-cuales-son-los-planes-en-cordoba
- ML Envíos Flex (API completa): https://developers.mercadolibre.com.ar/es_ar/envios-flex
- ML Flex cobertura Argentina: https://www.mercadolibre.com.ar/ayuda/5045
- Shopify CarrierService: https://shopify.dev/docs/api/admin-rest/latest/resources/carrierservice · https://help.shopify.com/en/manual/fulfillment/setup/shipping-rates/third-party-carrier-calculated-shipping
- WooCommerce REST/Webhooks/Shipping: https://developer.woocommerce.com/docs/apis/rest-api/ · https://developer.woocommerce.com/docs/features/shipping/shipping-method-api/
- PedidosYa Courier API: https://developers.pedidosya.com/ · https://developers.pedidosya.com/courier-api/v1
- Rappi API / Cargo: https://dev-portal.rappi.com/api/es/ · https://www.janiscommerce.com/en/blog/integracion-con-rappi-cargo-para-envios-de-ultima-milla
- Open Delivery (estándar Brasil): https://www.opendelivery.com.br/ · https://abrasel-nacional.github.io/docs/
- Farmacias: https://zetti.com.ar/ · https://www.siaf.com.ar/productos/siaf-sistema-para-farmacias · https://www.nexosmart.com.ar/soluciones/farmacia-online/
