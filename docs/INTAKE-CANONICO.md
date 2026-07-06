# INTAKE CANÓNICO — el contrato del puente universal de Cadete OK

> Núcleo de los PUENTES UNIVERSALES. Arquitectura y racional: `docs/PUENTES-UNIVERSALES.md`.
> Primer caso real: el puente VERDE (`Verdu-App/docs/PUENTE-CADETE-OK.md`).
> Este documento ES el producto "puentes": lo consumen todos los adaptadores (VERDE, Tiendanube,
> WooCommerce, form/QR, …). **Un intake canónico + N adaptadores.**

## ⚠️ Estado: GATED a etapa 2 multi-tenant — NO deployado todavía

El SOURCE está versionado, **la migración no está aplicada y la edge no está deployada.** Gates
(mismos del roadmap 06-jul y de `PUENTE-CADETE-OK.md`):

1. **Semana de contadores shadow de RLS por `business_id` limpia** (~13-14 jul).
2. **Triggers de `orders` scopeados por tenant ANTES del primer pedido externo.** Hoy
   `create_print_jobs_for_order` imprimiría en la cocina de 7Tres7 con un INSERT ajeno, y
   `trigger_update_customer_stats` recalcularía stats cruzadas. Esa dependencia **se resuelve en
   etapa 2, no en este núcleo** — el intake solo agrega la superficie; encenderla requiere los
   triggers filtrando por `business_id`.

Artefactos de este núcleo:

| Artefacto | Ruta |
|---|---|
| Migración (tabla + idempotencia + webhook de vuelta) | `database/92_merchant_integrations_intake_canonico.sql` |
| Edge del intake | `supabase/functions/merchant-intake/index.ts` |
| Este contrato | `docs/INTAKE-CANONICO.md` |

---

## Endpoint

```
POST https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/merchant-intake
Content-Type: application/json
Authorization: Bearer <API_KEY_DE_LA_INTEGRACIÓN>
```

- `verify_jwt: false`. La autenticación **no** es un JWT de Supabase: es la **API key de la
  integración** (una por `merchant_integrations`), en el header `Authorization: Bearer …` o, si el
  adaptador no puede setear headers, en el campo `api_key` del body.
- CORS abierto (`*`). Un adaptador server-side es el llamador típico; el form/QR llama desde browser.

## Autenticación

Cada integración vive en la tabla `merchant_integrations` con:

- `api_key_hash` — **SHA-256 (hex)** de la API key. La key en claro se entrega UNA vez al dar de alta
  la integración y **nunca** se guarda; el intake hashea lo que recibe y busca por igualdad.
- `hmac_secret` — secreto **independiente** con el que se firma el **webhook de vuelta** (ver abajo).
  No es la api_key (que es irrecuperable desde su hash).
- `external_config` jsonb — `{ "webhook_url": "...", ...credenciales/config del origen }`.
- `business_id` — a qué negocio pertenece. **La api_key resuelve el `business_id` y el `source`**: el
  cliente no los manda (y si los manda, la integración manda).

Alta de una integración (ejemplo, se corre server-side / manual en etapa 2):

```sql
INSERT INTO merchant_integrations (business_id, source, api_key_hash, hmac_secret, external_config)
VALUES (
  '<uuid business_config>',
  'verde',                                   -- enum: verde|tiendanube|woocommerce|shopify|form|mercadolibre|flex|otro
  encode(digest('<API_KEY_EN_CLARO>', 'sha256'), 'hex'),
  '<HMAC_SECRET_ALEATORIO>',
  '{"webhook_url": "https://<proyecto>.supabase.co/functions/v1/puente-verde-status"}'::jsonb
);
```

## Request — el pedido normalizado

```json
{
  "external_order_id": "id del pedido en el sistema origen (idempotencia)",
  "customer": {
    "nombre": "Juana Pérez",
    "telefono": "+542302512345",
    "direccion": "Calle 18 n° 737, General Pico"
  },
  "items": "2 kg papa · 1 atado acelga · 6 huevos",
  "total": 12345,
  "payment": {
    "metodo": "efectivo",
    "estado": "a_cobrar"
  },
  "notas": "portón negro, tocar timbre",
  "delivery_lat": null,
  "delivery_lng": null
}
```

Reglas de los campos:

| Campo | Requerido | Notas |
|---|---|---|
| `external_order_id` | **sí** | Idempotencia. Alias aceptado: `external_id`. |
| `customer.direccion` | **sí** | Alias: `customer.address`, o `delivery_address` en la raíz. |
| `customer.nombre` / `customer.telefono` | no | Alias: `name` / `phone`. Se guardan en `customer_notes` como `Nombre: … | Tel: …` (formato que parsea la app del cadete). |
| `items` | no | **Texto plano** o **array**. Un array se aplana a una línea (`qty`+`name` por ítem, unidos con ` · `). El catálogo es problema del origen; el cadete necesita saber QUÉ lleva. Alias: `items_text`. |
| `total` | no | Número. |
| `payment.metodo` | no | Se guarda en `orders.payment_method`. Alias: `payment.method`. |
| `payment.estado` | no | Se guarda en `orders.payment_status`. Sugerido: `pagado` / `a_cobrar` / `cuenta_corriente`. El método sugiere el estado, nunca lo fuerza. Alias: `payment.status`. |
| `notas` | no | `orders.delivery_notes`. Alias: `notes`, `delivery_notes`. |
| `delivery_lat` / `delivery_lng` | no | Si no vienen, el trigger de INSERT existente **encola el geocode async** (pipeline `geocode_queue` → zona por haversine). Si vienen, se usan tal cual. Alias anidados: `delivery.lat` / `delivery.lng`. |

`source` y `business_id` **no se mandan**: los resuelve la api_key.

## Response

Siempre `200` con `{ ok: true, ... }` en éxito; `{ ok: false, error }` en error. La respuesta
**siempre es JSON estructurado** — nunca un throw ni un 500 opaco (regla
`feedback_server_action_throw_enmascarado_skew`: el adaptador distingue "error de negocio" de "cayó
la red").

Éxito (pedido nuevo):

```json
{ "ok": true, "order_id": "uuid-cadeteok", "status": "confirmed", "external_order_id": "...", "idempotent": false }
```

Éxito idempotente (el pedido ya existía — reintento del origen):

```json
{ "ok": true, "order_id": "uuid-cadeteok", "status": "delivering", "external_order_id": "...", "idempotent": true }
```

Errores blandos (`ok:false`, con su HTTP status):

| HTTP | `error` | Cuándo |
|---|---|---|
| 401 | `api_key_required` | Falta la api_key (ni header ni body). |
| 401 | `api_key_invalid` | La api_key no matchea ninguna integración activa. |
| 400 | `invalid_json` | Body no es JSON. |
| 400 | `external_order_id_required` | Falta el id del origen. |
| 400 | `delivery_address_required` | Falta la dirección de entrega. |
| 405 | `method_not_allowed` | No es POST. |
| 500 | `insert_failed` / `*_lookup_failed` / `exception` | Error interno; el body igual trae `{ ok:false, error, detail }`. |

## Idempotencia

Clave: **`(business_id, source, external_order_id)`** — UNIQUE parcial en `orders`
(`idx_orders_external_idempotency`, solo filas con `external_order_id NOT NULL`; los pedidos nativos
de 7Tres7 quedan fuera).

- Reintento del origen (Tiendanube reintenta sus webhooks hasta 18 veces / 48 h) → el intake detecta
  el pedido existente y devuelve `{ ok:true, idempotent:true }` con el **mismo `order_id`**. Nunca un
  pedido duplicado, nunca un ticket impreso de más.
- Carrera (dos requests del mismo pedido a la vez): el UNIQUE rebota el segundo INSERT
  (`23505`) → el intake reintenta el lookup y devuelve el existente como idempotente.

## Estado inicial e inserción

- Se inserta con `status = 'confirmed'`, `delivery_type = 'delivery'`, `driver_id = NULL`. El origen
  ya confirmó el pedido → entra listo para el despacho (`dispatch_orders_batch` toma
  `status IN ('confirmed','preparing')`).
- **REGLA 1 (driver_id):** el intake **NO escribe `assigned_to`**. Ese campo lo deriva el trigger DB
  cuando se asigne `driver_id`. El cadete opera con la app de siempre.
- `order_number` = prefijo por origen + `external_order_id` (`VRD-…`, `TN-…`, `FORM-…`) — distingue
  visualmente los pedidos externos y no colisiona con la numeración de 7Tres7.

## Webhook de vuelta (status out)

Trigger `trg_notify_merchant_status` (AFTER UPDATE OF `status` ON `orders`). Cuando el estado
**canónico** de un pedido de origen externo cambia, postea un `POST` **firmado** al `webhook_url` de
la integración (si lo tiene; un QR de intake puro no lo tiene → no se avisa a nadie).

Mapa de estados (`orders.status` → canónico):

| `orders.status` | Canónico | VERDE | Tiendanube (fulfillment) | WooCommerce |
|---|---|---|---|---|
| `confirmed` / `preparing` / `ready` | `confirmed` | confirmado | `dispatched` | processing |
| `delivering` | `delivering` | en_reparto | `out_for_delivery` | (custom) |
| `delivered` | `delivered` | entregado | `delivered` | completed |
| `cancelled` | `cancelled` | cancelado | `failure` | cancelled |
| _(futuro)_ | `failed` | — | `delivery_attempt_failed` | (nota) |

- Solo dispara cuando el **canónico cambia** (`preparing → ready` no re-notifica: ambos mapean a
  `confirmed`).
- Cuerpo del POST:

```json
{
  "event": "order.status",
  "order_id": "uuid-cadeteok",
  "external_id": "id del origen",
  "source": "verde",
  "status": "delivering",
  "happened_at": "2026-07-08T19:42:11-03:00",
  "proof": { "lat": -35.66, "lng": -63.75, "auto": true }
}
```

- **Firma:** header `x-cadeteok-signature` = `HMAC-SHA256(body, integration.hmac_secret)` en **hex**.
  El receptor recomputa el HMAC sobre el body crudo y compara (mismo patrón que
  `x-linkedstore-hmac-sha256` de Tiendanube). Header extra `x-cadeteok-source` con el origen.
- **Entrega:** `net.http_post` (pg_net) asíncrono — no bloquea el UPDATE del pedido. v1 dispara una
  vez; los reintentos con backoff + ventana 48 h (política espejo Tiendanube) los pone el receptor.
- **Fail-soft:** si el webhook cae, el trigger hace `RAISE WARNING` y devuelve — un callback caído
  **nunca** tumba el UPDATE del pedido (la calle manda).

## Ejemplos curl

Crear un pedido:

```bash
curl -sS -X POST \
  "https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/merchant-intake" \
  -H "Authorization: Bearer $CADETEOK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "external_order_id": "verde-8842",
    "customer": { "nombre": "Juana Pérez", "telefono": "+542302512345",
                  "direccion": "Calle 18 n° 737, General Pico" },
    "items": "2 kg papa · 1 atado acelga · 6 huevos",
    "total": 12345,
    "payment": { "metodo": "efectivo", "estado": "a_cobrar" },
    "notas": "portón negro"
  }'
# → { "ok": true, "order_id": "…", "status": "confirmed", "external_order_id": "verde-8842", "idempotent": false }
```

Reintento (mismo `external_order_id`) → mismo `order_id`, `idempotent: true`:

```bash
curl -sS -X POST \
  "https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/merchant-intake" \
  -H "Authorization: Bearer $CADETEOK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "external_order_id": "verde-8842", "customer": { "direccion": "Calle 18 n° 737" } }'
# → { "ok": true, "order_id": "…", "status": "…", "external_order_id": "verde-8842", "idempotent": true }
```

Recibir el webhook de vuelta (lado adaptador, verificación de firma — pseudocódigo Deno):

```ts
const raw = await req.text();
const sig = req.headers.get("x-cadeteok-signature");
const expected = hmacSha256Hex(raw, HMAC_SECRET);
if (sig !== expected) return new Response("bad signature", { status: 401 });
const evt = JSON.parse(raw); // { event, order_id, external_id, source, status, happened_at, proof }
```

## Dependencias que quedan GATED a etapa 2 (no se resuelven en este núcleo)

- **Triggers de `orders` scopeados por tenant** (`create_print_jobs_for_order`,
  `trigger_update_customer_stats`) — deben filtrar por `business_id` **antes** del primer INSERT
  externo. Es el gate #2 de arriba.
- **Aplicar la migración 92** (tabla + columnas + idempotencia + trigger de vuelta) y **deployar la
  edge `merchant-intake`** — ambos recién cuando la semana shadow de RLS cierre limpia.
- **Alta de las integraciones reales** (`merchant_integrations`) con su api_key + hmac_secret +
  webhook_url — por negocio/origen, en etapa 2.
- **`source: 'flex'`** reservado en el enum (heladera: ML Flex no cubre el interior chico hoy).
