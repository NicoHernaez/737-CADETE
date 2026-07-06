# Adaptador Tiendanube / Nuvemshop — Cadete OK como carrier local

> Puerta e-commerce del ecosistema Cadete OK · 06-jul-2026 · doc REAL verificada
> contra la documentación oficial de Tiendanube (URLs citadas por sección).
>
> **Tesis:** una Tienda Nube instala la app de shipping carrier "Cadete OK" y sus
> pedidos salen a la calle con la flota local, en el día. La categoría "carrier
> local de ciudad chica" está VACÍA en la tienda de apps (los carriers listados
> son OCA, Andreani, Correo, mensajerías de AMBA). Un desarrollo certificado UNA
> vez sirve a cualquier tienda nube del interior.
>
> Este adaptador **no toca el núcleo**: traduce Tiendanube al **intake canónico**
> (`merchant-intake`) descrito en `docs/PUENTES-UNIVERSALES.md`. El núcleo (`orders`,
> app del cadete) no gana columnas `tiendanube_*`; todo lo específico vive en
> `merchant_integrations.external_config` y en el par `(source, external_id)`.

---

## 0. Archivos de este adaptador

| Archivo | Qué es |
|---|---|
| `supabase/functions/tnube-adapter/index.ts` | Edge function (Deno, `verify_jwt:false`). 3 rutas: `/oauth`, `/rates`, `/webhook` + `postFulfillmentEvent()` exportada para el tracking de vuelta. |
| `docs/ADAPTADOR-TIENDANUBE.md` | Este documento. |

**Estado:** SOURCE only. NO deployado, NO aplicado a DB. Gated a etapa 2
(multi-tenant + `merchant_integrations` + triggers scopeados por tenant). Ver §8.

---

## 1. El flujo completo, de punta a punta

```
INSTALACIÓN (una vez por tienda)
  Merchant hace clic "Instalar Cadete OK" en la tienda de apps de Tiendanube
    -> OAuth: TN redirige a /tnube-adapter/oauth?code=...&state=<business_id>
    -> adaptador cambia code por access_token (no expira)
    -> registra el carrier "Cadete OK" (POST /shipping_carriers, callback = /rates)
    -> registra webhooks order/paid + order/cancelled (POST /webhooks)
    -> guarda {store_id, access_token, carrier_id} en merchant_integrations.external_config
    -> redirige al merchant a onboard.html (asocia store <-> business si faltaba)

CHECKOUT (cada compra)
  Comprador ingresa su dirección en el checkout de la tienda
    -> Tiendanube hace POST a /tnube-adapter/rates con origen+destino+items
    -> adaptador geocodea el destino, mide haversine al local, elige zona
    -> responde rates:[{ price = $500 + surcharge de zona, accepts_cod:true,
                          type:"ship", min/max_delivery_date = hoy/mañana }]
    -> el comprador ve "Cadete OK — entrega en el día" y su precio
    (TN cachea la respuesta 15 min; fuera de cobertura = 200 rates:[] , NUNCA 5xx)

PEDIDO PAGADO
  Comprador paga -> Tiendanube dispara webhook order/paid
    -> POST a /tnube-adapter/webhook con {store_id, event, id}
    -> adaptador valida HMAC (x-linkedstore-hmac-sha256 con el client_secret)
    -> lee la orden completa (GET /orders/{id})
    -> traduce a contrato canónico (customer, delivery, items_text, total, payment)
    -> POST a merchant-intake -> INSERT en orders (business_id) -> el cadete la ve
    (idempotencia: UNIQUE(business_id, source, external_id) en el intake absorbe
     los hasta 18 reintentos de TN en 48h)

ENTREGA + TRACKING DE VUELTA
  El cadete opera con la app de siempre: confirmed -> delivering -> delivered
    -> el dispatcher de status del núcleo (trigger orders.status -> cola) llama a
       postFulfillmentEvent() del adaptador
    -> POST /orders/{id}/fulfillment-orders/{fo}/tracking-events con el status TN
    -> el comprador ve el tracking dentro de Tiendanube (dispatched ->
       out_for_delivery -> delivered)
```

---

## 2. Endpoints Tiendanube usados (con URL de doc oficial)

### 2.1 OAuth / instalación de la app
Doc: https://tiendanube.github.io/api-documentation/authentication

- **Autorización (el merchant instala):**
  `https://www.tiendanube.com/apps/{app_id}/authorize?state={csrf/business_id}`
- **Redirect de vuelta:** `https://.../tnube-adapter/oauth?code={code}&state=...`
  (el `code` expira en 5 minutos).
- **Intercambio code -> token:** `POST https://www.tiendanube.com/apps/authorize/token`
  body `{ client_id, client_secret, grant_type:"authorization_code", code }`.
  Respuesta: `{ access_token, token_type:"bearer", scope, user_id }`.
  **El `user_id` ES el `store_id`.** El `access_token` **no expira** (solo se
  invalida al renovar o desinstalar la app).
- **Llamadas autenticadas:** base `https://api.tiendanube.com/v1/{store_id}/`,
  header `Authentication: bearer {access_token}` (ojo: "Authenticatio**n**",
  no "Authorization") + `User-Agent: <nombre de la app>` (obligatorio).

### 2.2 Shipping Carrier (registro + rates callback)
Doc: https://tiendanube.github.io/api-documentation/resources/shipping-carrier

- **Registrar el carrier:** `POST /shipping_carriers`
  `{ name:"Cadete OK", callback_url:"https://.../tnube-adapter/rates", types:"ship", active:true }`.
  (callback_url debe ser HTTPS). Devuelve `{ id, ... }` = el `carrier_id`.
- **Rates callback (lo llama TN en el checkout):** TN hace `POST` a nuestro
  `callback_url` con `{ cart_id, store_id, currency, origin{...}, destination{...},
  items[{ grams, dimensions{width,height,depth}, quantity, ... }], carrier{options[]} }`.
- **Respuesta que devolvemos (200):**
  ```json
  {
    "rates": [
      {
        "name": "Cadete OK — entrega en el día (Zona 1)",
        "code": "cadeteok_sameday",
        "price": 500,
        "price_merchant": 500,
        "currency": "ARS",
        "type": "ship",
        "min_delivery_date": "2026-07-06T14:00:00-0300",
        "max_delivery_date": "2026-07-07T14:00:00-0300",
        "phone_required": true,
        "id_required": false,
        "accepts_cod": true,
        "reference": "biz:<uuid>;zone:Zona 1"
      }
    ]
  }
  ```
- **Caching / circuit breaker (regla dura de TN):**
  - 200 se cachea 15 min; 422 se cachea 1 min; otros no se cachean.
  - Cache key = MD5 de carrier_id + origen + destino + hash de items.
  - Circuit breaker se abre con ≥500 requests en 30 min y ≥50% de fallas
    (5xx o timeout >5s). **Fuera de cobertura se responde 200 `rates:[]` o 422,
    NUNCA 5xx** — un 5xx cuenta como falla y puede abrir el breaker para toda la
    tienda. El adaptador ya implementa esto.
- **Opciones del carrier:** `POST/GET/PUT/DELETE /shipping_carriers/{id}/options`
  (no usadas en V1; el adaptador cotiza dinámico desde el callback).

### 2.3 Webhooks de órdenes
Doc: https://tiendanube.github.io/api-documentation/resources/webhook

- **Registrar:** `POST /webhooks` `{ event:"order/paid", url:"https://.../tnube-adapter/webhook" }`.
  Eventos de orden disponibles: `order/created`, `order/updated`, `order/paid`,
  `order/packed`, `order/fulfilled`, `order/cancelled`, `order/edited`,
  `order/pending`, `order/voided`, `order/unpacked`. El adaptador escucha
  **`order/paid`** (dispara el intake) y **`order/cancelled`** (propaga cancelación).
- **Payload:** `{ store_id, event, id }` (`id` = número de orden). Es un puntero:
  hay que leer la orden completa con `GET /orders/{id}`.
- **HMAC:** header `x-linkedstore-hmac-sha256` = `HMAC-SHA256(raw_body, APP_SECRET)`
  en hex, donde APP_SECRET = el `client_secret` de la app. El adaptador valida en
  tiempo constante y **rechaza 401 si no coincide** (nunca procesa un webhook sin
  firma válida). Importante leer el **raw body** antes de `JSON.parse` (por eso el
  handler usa `req.text()` y no `req.json()`).
- **Reintentos:** TN espera un 2XX en 3 segundos. Si no: reintentos a ~5, 10, 15
  min y luego backoff exponencial (x1.4), hasta **18 intentos en 48h**. Sin
  idempotencia cada retry sería un pedido fantasma + un ticket impreso — la cubre
  el `UNIQUE(business_id, source, external_id)` del intake.

### 2.4 Order (lectura del pedido)
Doc: https://tiendanube.github.io/api-documentation/resources/order

- `GET /orders/{id}` -> `{ id, contact_name, contact_phone, contact_email,
  shipping_address{address,number,floor,locality,city,province,zipcode,country,
  latitude,longitude}, products[{name,quantity,price}], total, currency,
  payment_status ("paid"/"pending"/"authorized"), shipping_status,
  shipping_pickup_type ("ship"/"pickup"), shipping_option }`.
- El adaptador ignora las órdenes `shipping_pickup_type == "pickup"` (no van a la
  calle). El campo `reference` que devolvimos en el rate vuelve en la orden — sirve
  para reconstruir `business_id`/zona si hiciera falta.

### 2.5 Fulfillment / tracking de vuelta
Doc: https://tiendanube.github.io/api-documentation/resources/fulfillment-order

- **Reportar tracking:** `POST /orders/{id}/fulfillment-orders/{fo}/tracking-events`
  `{ status, description, happened_at, geolocation{latitude,longitude}, estimated_delivery_at }`.
- **Enum de status TN:** `dispatched`, `received_by_post_office`, `in_transit`,
  `out_for_delivery`, `delivery_attempt_failed`, `delayed`, `ready_for_pickup`,
  `delivered`, `returned_to_sender`, `lost`, `failure`, `custom_{status}`.
- **Comportamiento clave:** si el status es `delivered`, TN marca la fulfillment
  order como DELIVERED y setea `fulfilled_at` automáticamente.

**Mapa de estados canónico Cadete OK -> Tiendanube** (implementado en
`postFulfillmentEvent`):

| Canónico Cadete OK | Tiendanube fulfillment event |
|---|---|
| `confirmed`  | `dispatched` |
| `delivering` | `out_for_delivery` |
| `delivered`  | `delivered` |
| `cancelled`  | `failure` |
| `failed`     | `delivery_attempt_failed` |

---

## 3. Contrato canónico que produce el adaptador

El webhook traduce la orden Tiendanube a este payload y lo POSTea a
`merchant-intake` (contrato de `docs/PUENTES-UNIVERSALES.md`):

```json
{
  "source": "tiendanube",
  "external_id": "871254203",
  "business_id": "<uuid del negocio>",
  "customer": { "name": "John Doe", "phone": "+5493024..." },
  "delivery": {
    "address": "Evergreen Terrace 742 Bronx",
    "notes": "Envío: Cadete OK — entrega en el día",
    "lat": null, "lng": null, "scheduled_for": null
  },
  "items_text": "1 Mesa de Roble · 2 Silla",
  "total": 5400,
  "payment": { "method": "mp", "status": "pagado" }
}
```

- `payment.status`: `order/paid` con `payment_status:"paid"` -> `pagado`. Si el
  rate elegido acepta COD y el pago no confirmó -> `a_cobrar` (efectivo contra
  entrega). El intake geocodea si `lat/lng` vienen null.
- Cancelación (`order/cancelled`/`order/voided`): POST al intake con
  `{ source, external_id, business_id, status:"cancelled" }`.

---

## 4. Variables de entorno (Supabase secrets)

| Secret | Qué es |
|---|---|
| `TIENDANUBE_CLIENT_ID` | ID de la app en el Partners Portal. |
| `TIENDANUBE_CLIENT_SECRET` | Secret de la app. Doble uso: token exchange OAuth **y** APP_SECRET del HMAC de webhooks. |
| `TNUBE_ADAPTER_BASE_URL` | (opcional) URL pública del adaptador para armar callbacks. Default: `{SUPABASE_URL}/functions/v1/tnube-adapter`. |
| `MERCHANT_INTAKE_URL` | (opcional) URL del intake canónico. Default: `{SUPABASE_URL}/functions/v1/merchant-intake`. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Estándar (auto-inyectados). |
| `GOOGLE_MAPS_KEY` | Ya existe (usado indirecto vía el edge `geocode`). |

`GOOGLE_MAPS_KEY` no se toca acá: el rate callback llama al edge `geocode`
existente, que ya la tiene en secrets.

---

## 5. Tabla `merchant_integrations` (la construye el agente del intake)

El adaptador **lee/escribe** esta tabla; no la crea. Campos que usa:

| Campo | Uso en el adaptador |
|---|---|
| `business_id` (uuid) | Negocio Cadete OK dueño de la integración. |
| `source` (text) | `'tiendanube'`. |
| `external_config` (jsonb) | `{ store_id, access_token, scope, carrier_id, installed_at }`. |
| `credentials` (jsonb) | `intake_api_key` opcional (Bearer para llamar al intake). |
| `active` (bool) | La integración huérfana (sin business) queda `false` hasta que el onboarding la asocie. |

**Requisito de schema:** `UNIQUE(business_id, source)` para el upsert del OAuth.
El adaptador escribe con **service role** (bypassa RLS) — nunca desde el browser.

---

## 6. Requisitos del Partner Program y CERTIFICACIÓN (leer antes de pricing)

Fuentes: https://www.tiendanube.com/socios/tecnologicos ·
https://dev.nuvemshop.com.br/en/docs/applications/guidelines ·
https://ayuda.tiendanube.com/es_ES/socios-comerciales/ · partners@tiendanube.com

**Alta como Socio Tecnológico (apps/integraciones):**
1. Crear la app en el Partners Portal (https://partners.tiendanube.com/).
2. Completar el formulario de shipping apps (referencia previa:
   https://forms.gle/oqP1BrtwMzNb7xCM9) para pedir acceso a los endpoints
   `shipping_carriers` — están gateados por el Platform Team.
3. Firmar el **acuerdo de colaboración**.
4. **Firmar el acuerdo de revenue share** — aplica ESPECÍFICAMENTE a apps de
   **pagos y envíos** (ver §7). Este es el punto crítico para el pricing.
5. Revisión técnica del equipo (test de compatibilidad + calidad) y aprobación
   final. Mantener **calidad mínima en las reviews** de la tienda de apps.
6. Ofrecer **soporte en horario local, en el idioma local**.

**Scopes OAuth que la app declara** (nombres exactos a confirmar en el portal —
"si pedís un write, el read va implícito"):
- lectura/escritura de shipping carriers (para `POST /shipping_carriers`),
- `read_orders` (para `GET /orders/{id}` en el webhook),
- escritura de fulfillment / tracking events (para el tracking de vuelta),
- webhooks.

---

## 7. Revenue share — el número que decide el pricing

Fuentes: https://www.tiendanube.com/socios/tecnologicos ·
https://www.tiendanube.com/blog/tiendanube-partners/

- **Tiendanube aplica revenue share específicamente a apps de PAGOS y ENVÍOS**
  (no a apps de otras categorías). Cadete OK es una app de envíos -> **cae dentro
  del revenue share sí o sí.**
- **El porcentaje NO es público ni fijo:** se negocia caso por caso según el tipo
  de integración, el volumen de transacciones generado y la contribución al éxito
  de la alianza. TN dice buscar un acuerdo "equitativo y mutuamente beneficioso".
- **Implicancia directa para el pricing $500 fijo:** un revenue share sobre cada
  envío despachado vía Tiendanube se come margen. Con ticket de envío tan bajo
  ($500), un share porcentual puede ser material. **Acción antes de comprometer
  pricing:** negociar/leer el acuerdo y decidir si (a) se absorbe, (b) se suma al
  precio que ve el comprador (el `price` del rate; el adaptador ya tiene el TODO
  marcado en `handleRates`), o (c) se cobra un fee de plataforma distinto para
  pedidos originados en Tiendanube.
- **Referencia de magnitud (NO es el revenue share de apps):** en el Partners
  Program de Agencies, TN paga USD $25 fijos por cliente que activa productos
  estratégicos (Pago Nube, Envío Nube, etc.) + 20% de comisión sobre el plan.
  Eso es del programa de agencias, no el share de apps de envío — sirve solo
  como orden de magnitud de cómo TN estructura sus alianzas.

---

## 8. Qué falta para activar (GATES)

**Bloqueantes de código/DB (etapa 2, mismos gates del roadmap 06-jul):**
1. **Tabla `merchant_integrations`** creada por el agente del intake (con
   `UNIQUE(business_id, source)`).
2. **`merchant-intake` deployado** y su contrato final (`docs/INTAKE-CANONICO.md`).
   Si el contrato cambia, ajustar el objeto `canonical` de `handleWebhook`.
3. **`orders` con `source` + `external_id` + `UNIQUE`** de idempotencia y triggers
   scopeados por tenant ANTES del primer pedido externo (hoy
   `create_print_jobs_for_order` imprimiría en la cocina de 7Tres7 con un INSERT
   ajeno).
4. **`delivery_zones` con `business_id`** poblado por negocio (el rate callback
   filtra por `business_id`; hoy las zonas son del local 7Tres7).
5. **Dispatcher de status de vuelta** que invoque `postFulfillmentEvent()` — falta
   saber el `fulfillment_order_id` de cada orden (leerlo con
   `GET /orders/{id}?aggregates=fulfillment_orders` al despachar y guardarlo).

**Bloqueantes de negocio/partner (semanas de calendario, en paralelo al código):**
6. **Alta de partner + aprobación del Platform Team** para los endpoints
   `shipping_carriers` (formulario de shipping apps).
7. **Acuerdo de revenue share firmado** y decisión de pricing (§7) ANTES de
   publicar.
8. **App publicada + review** en la tienda de apps.
9. **`TIENDANUBE_CLIENT_ID` / `TIENDANUBE_CLIENT_SECRET`** en Supabase secrets
   (se obtienen al crear la app).

**Pendientes menores:**
- **Deploy del edge** `tnube-adapter` (`verify_jwt:false`). NO hecho (gated).
- **Place ID / geocoding** del destino: hoy el rate callback usa el edge
  `geocode` (Nominatim/Google). Para tiendas fuera de General Pico habrá que
  validar cobertura de geocoding por ciudad.
- **Pilotos:** 2-3 tiendas nube reales de General Pico. Validar primero cuántas
  hay (una tarde de research: buscar "General Pico" en tiendas nube). Éxito = una
  tienda instala la app sola y su primer pedido sale a la calle sin tocar nada.

---

## 9. Apéndice — fuentes

- Shipping Carrier: https://tiendanube.github.io/api-documentation/resources/shipping-carrier
- Webhooks: https://tiendanube.github.io/api-documentation/resources/webhook
- Authentication (OAuth): https://tiendanube.github.io/api-documentation/authentication
- Order: https://tiendanube.github.io/api-documentation/resources/order
- Fulfillment Order: https://tiendanube.github.io/api-documentation/resources/fulfillment-order
- Partners (Socios Tecnológicos): https://www.tiendanube.com/socios/tecnologicos
- Partners Portal: https://partners.tiendanube.com/
- Guidelines de publicación: https://dev.nuvemshop.com.br/en/docs/applications/guidelines
- Partners (blog / revenue): https://www.tiendanube.com/blog/tiendanube-partners/
- DevHub / API overview: https://dev.tiendanube.com/docs/applications/overview
