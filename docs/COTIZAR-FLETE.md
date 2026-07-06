# COTIZAR FLETE — el precio del envío como servicio de Cadete OK

> Contraparte de la decisión **"las zonas viven en Cadete OK, no en los merchants"**
> (`docs/PUENTES-UNIVERSALES.md`). El intake canónico (`docs/INTAKE-CANONICO.md`) mete pedidos;
> **este endpoint responde cuánto sale el envío ANTES de que el pedido exista** — en el checkout, en
> el formulario, en el bot. Un solo lugar calcula el flete → los merchants no reimplementan zonas ni
> tarifas. Lo reusan todos los adaptadores de puente (VERDE, Tiendanube, form/QR, WhatsApp).

## ⚠️ Estado: SOURCE versionado — NO deployado (gated a etapa 2)

La edge existe en `supabase/functions/cotizar-flete/` pero **no está deployada**. Depende de:

1. **`delivery_zones.business_id` poblado por negocio.** Hoy **sólo 7Tres7** tiene zonas
   (`d162fbc2-7dfc-4afb-88d0-75c491876ca5`, 5 anillos concéntricos). El segundo negocio carga las
   suyas en su onboarding (`insert_merchant` ya las crea: 5 defaults o las del wizard). Sin zonas
   propias, un negocio cotiza `fuera_de_cobertura` en todos lados (ver §Multi-tenant).
2. **Alta de la integración en `merchant_integrations`** (api_key) — mismo gate que el intake, etapa 2.
3. Migración 92 (`merchant_integrations` + enum de orígenes) aplicada.

Nada de esto bloquea el SOURCE: la edge está lista para deployarse el día que el gate cierre.

## Endpoint

```
POST https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/cotizar-flete
Content-Type: application/json
Authorization: Bearer <API_KEY_DE_LA_INTEGRACIÓN>     # o "business_id" en el body (server-to-server)
```

- `verify_jwt: false`. La auth es la **api_key de la integración** (una por `merchant_integrations`,
  hasheada SHA-256), en `Authorization: Bearer …` o en el campo `api_key` del body.
- **Camino de confianza server-to-server:** un adaptador que ya resolvió su negocio (ej. el
  `tnube-adapter`, que mapea `store_id → business_id`) puede mandar `business_id` directo, sin api_key.
- CORS abierto (`*`): lo llama tanto un adaptador server-side como un checkout desde el browser.

## Request

```json
{
  "api_key": "opcional si va en el header Authorization",
  "business_id": "opcional; sólo para el camino server-to-server de confianza",
  "direccion": "Calle 18 n° 737, General Pico",
  "ciudad": "General Pico, La Pampa, Argentina",
  "lat": null,
  "lng": null
}
```

| Campo | Requerido | Notas |
|---|---|---|
| `api_key` **o** `business_id` | **sí (uno de los dos)** | `api_key` (header Bearer o body) resuelve el negocio contra `merchant_integrations`. `business_id` directo = camino server-to-server. Alias del negocio en el header: `Authorization: Bearer <api_key>`. |
| `direccion` **o** `lat`+`lng` | **sí (uno de los dos)** | Si viene `direccion` (texto, ≥3 chars), se **geocodea con el edge `geocode`** (cache + Google + Nominatim + capa GP de General Pico). Si vienen `lat`+`lng`, se usan tal cual (el form/QR manda el pin del mapa). Alias: `address` / `delivery_address`. |
| `ciudad` | no | Ciudad para el geocode. Default `General Pico, La Pampa, Argentina`. Alias: `city`. |

`source` y `business_id` los resuelve la api_key — el cliente no los manda (y si manda `source`, la
integración manda).

## Response

Siempre `200` con JSON estructurado. **Nunca 5xx por "fuera de cobertura" ni por dirección no
geocodificable** — el checkout del merchant decide qué hacer (regla circuit-breaker del rates callback
de Tiendanube + `feedback_server_action_throw_enmascarado_skew`).

### Dentro de cobertura

```json
{
  "ok": true,
  "fuera_de_cobertura": false,
  "flete": 500,
  "zona_nombre": "Zona 1 (sin agregado)",
  "surcharge": 0,
  "base": 500,
  "surcharge_paid_by": "business",
  "surcharge_cobrado": 0,
  "lat": -35.6566,
  "lng": -63.7568,
  "business_id": "d162fbc2-7dfc-4afb-88d0-75c491876ca5",
  "source": "verde",
  "geocode_source": "cache",
  "zone_id": "…uuid…",
  "outside_max_radius": false
}
```

### Fuera de cobertura (nunca 5xx — `flete: null`)

```json
{
  "ok": true,
  "fuera_de_cobertura": true,
  "flete": null,
  "zona_nombre": null,
  "surcharge": null,
  "base": 500,
  "lat": -35.71,
  "lng": -63.80,
  "business_id": "…",
  "source": "verde",
  "outside_max_radius": true,
  "motivo": "fuera_del_radio_maximo"
}
```

### Campos de la respuesta

| Campo | Qué es |
|---|---|
| `ok` | `true` salvo error de auth/validación/interno. |
| `fuera_de_cobertura` | `true` si el punto cae fuera del radio máximo del negocio, o si el negocio no tiene zonas propias que lo cubran. Con `true`, `flete` es `null`. |
| `flete` | **Lo que se le cobra al comprador por el envío** = `base` + `surcharge_cobrado`. `null` fuera de cobertura. |
| `zona_nombre` | Nombre de la zona que contiene el punto (ej. `Zona 2`). |
| `surcharge` | Recargo **crudo** de la zona (informativo, aunque el negocio lo absorba). |
| `base` | Base del flete (foso fijo de Cadete OK; default $500). |
| `surcharge_paid_by` | `business` (el local absorbe el recargo, no se suma al flete — modelo 7Tres7) \| `customer` (el comprador paga el recargo). |
| `surcharge_cobrado` | Lo que **efectivamente** se sumó al flete (`= surcharge` si lo paga el cliente, `0` si lo absorbe el negocio). |
| `lat` / `lng` | Coords resueltas (geocodeadas o las provistas). |
| `geocode_source` | `provided` (vinieron en el request) \| `cache`/`google`/`nominatim`/`manual_pin` (del edge geocode). |
| `outside_max_radius` | Copia cruda del flag de `match_zone_by_coords`. |
| `motivo` | Sólo cuando `fuera_de_cobertura`: `fuera_del_radio_maximo` \| `sin_zonas_del_negocio`. |

### Errores blandos (`ok:false`)

| HTTP | `error` | Cuándo |
|---|---|---|
| 401 | `api_key_or_business_id_required` | No vino ni api_key ni business_id. |
| 401 | `api_key_invalid` | La api_key no matchea ninguna integración activa. |
| 400 | `invalid_json` | Body no es JSON. |
| 400 | `direccion_o_coords_required` | Ni dirección (≥3 chars) ni lat+lng. |
| 200 | `no_se_pudo_geocodificar` | Vino dirección pero el geocode no la ubicó → no hay cómo cotizar. **HTTP 200** (error blando: el checkout decide). |
| 405 | `method_not_allowed` | No es POST. |
| 500 | `auth_lookup_failed` / `zone_lookup_failed` / `exception` | Error interno; el body igual trae `{ ok:false, error, detail }`. |

## Cómo se calcula (reusa lo que ya existe, no reconstruye)

```
direccion ──edge `geocode`──► (lat,lng) ──RPC `match_zone_by_coords`──► (zone_id, outside_max_radius)
                                                                              │
   delivery_zones[zone_id].surcharge + business_config.zone_surcharge_paid_by │
                                                                              ▼
                              flete = base + (paga el cliente ? surcharge : 0)
```

1. **`geocode`** (`supabase/functions/geocode`) — el mismo edge que usan la app del cadete y Caja.
   Cache `geocode_cache` + Google + Nominatim + capa GP (direccionales norte/sur/este/oeste). Este
   endpoint **no** reimplementa geocoding: le pega al edge.
2. **`match_zone_by_coords(p_lat, p_lng)`** (RPC, migración 23) — loop sobre las zonas circulares
   activas por `radius ASC` (la zona más chica que contenga el punto gana). Fallback a la más grande
   con `outside_max_radius=true` si ninguna lo cubre. **STABLE, read-only.** Este endpoint **no**
   reimplementa la geometría de zonas: llama la RPC.
3. **`delivery_zones`** — con el `zone_id` de la RPC, se leen `name` + `surcharge` + `business_id`.
4. **`business_config.zone_surcharge_paid_by`** — decide si el `surcharge` se le cobra al comprador
   (`customer`) o lo absorbe el negocio (`business`, como 7Tres7).

**Base del flete:** hoy es la base de plataforma (`$500`, override por env `COTIZAR_FLETE_BASE`),
igual que el `BASE_PRICE` del `tnube-adapter`. Una base **por negocio** (columna
`business_config.delivery_base_fee` / `merchant_pricing`) es etapa 2 — mismo `TODO(pricing)` que
`handleRates()`. Cuando exista, la edge la lee de ahí sin cambiar el contrato.

## Multi-tenant — el gate real

`match_zone_by_coords` **hoy NO filtra por `business_id`**: recorre TODAS las zonas activas. Con **un
solo negocio con zonas (7Tres7)** eso es correcto. Con dos o más, la RPC podría devolver la zona de
otro negocio. Mientras tanto, este endpoint aplica un **guard**: si la zona matcheada no pertenece al
`business_id` cotizado, responde `fuera_de_cobertura: true` con `motivo: "sin_zonas_del_negocio"` (en
vez de cotizar con la tarifa de otro). Es conservador y correcto: un negocio sin zonas propias no
tiene cobertura hasta cargarlas.

**Etapa 2 (cuando haya 2+ negocios con zonas):** agregar un parámetro `p_business_id` a
`match_zone_by_coords` (o una variante `match_zone_by_coords_for_business`) que filtre el loop por
negocio. Es un cambio aditivo en la RPC; este endpoint sólo cambia la llamada. **No se hace hoy**
(la instrucción es reusar la RPC, no reconstruirla; y con 1 tenant no hace falta).

## Cómo lo consume cada puente

### VERDE (verdulería) — en el checkout

Antes de confirmar el pedido, el checkout de VERDE le pregunta el flete a Cadete OK con la dirección
que cargó el cliente. Muestra `flete` en el total; si `fuera_de_cobertura`, ofrece retiro en local o
avisa que no llega. Cuando el cliente confirma, VERDE hace el `POST /merchant-intake` (el pedido real).
Misma api_key para cotizar y para intake.

```bash
curl -sS -X POST \
  "https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/cotizar-flete" \
  -H "Authorization: Bearer $CADETEOK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "direccion": "Calle 18 n° 737, General Pico" }'
# → { "ok": true, "fuera_de_cobertura": false, "flete": 500, "zona_nombre": "Zona 1 (sin agregado)", ... }
```

### Tiendanube — en el rates callback

El `handleRates()` del `tnube-adapter` (`supabase/functions/tnube-adapter/index.ts`) hoy calcula el
flete inline (geocode + haversine sobre `delivery_zones`). **Este endpoint es la implementación
canónica que ese callback debería llamar**: en el POST de cotización de Tiendanube, el adaptador ya
resolvió `store_id → business_id`, así que llama a `cotizar-flete` con `business_id` directo y arma el
`rates[]` con el `flete` devuelto (`accepts_cod: true` para el efectivo contra entrega del interior).
Fuera de cobertura → `rates: []` (200, nunca 5xx: no abre el circuit breaker de Tiendanube).

```bash
curl -sS -X POST \
  "https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/cotizar-flete" \
  -H "Content-Type: application/json" \
  -d '{
    "business_id": "d162fbc2-7dfc-4afb-88d0-75c491876ca5",
    "direccion": "9 Norte 237",
    "ciudad": "General Pico, La Pampa, Argentina"
  }'
```

> Alineación de shape: `cotizar-flete` devuelve `flete`/`zona_nombre`/`surcharge`/`fuera_de_cobertura`;
> el adaptador Tiendanube mapea `flete → rates[].price`, `zona_nombre → rates[].name/reference`,
> `fuera_de_cobertura → rates: []`. Reconciliar `handleRates()` para que llame a este edge (en vez de
> su cálculo inline) es tarea de etapa 2, cuando ambos se deployen.

### Form / QR / WhatsApp (comercio sin sistema) — al ubicar el destino

El formulario de intake (F3) o el bot: cuando el cliente ubica su dirección (pin en el mapa o texto),
se llama a `cotizar-flete` con `lat`+`lng` (pin) o `direccion` (texto) y se le muestra el costo del
envío en el acto, antes de confirmar. El QR de un negocio ya trae su `business_id`/api_key fijado.

```bash
curl -sS -X POST \
  "https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/cotizar-flete" \
  -H "Content-Type: application/json" \
  -d '{
    "business_id": "d162fbc2-7dfc-4afb-88d0-75c491876ca5",
    "lat": -35.6566, "lng": -63.7568
  }'
```

## Dependencias GATED a etapa 2 (no se resuelven en este endpoint)

- **`delivery_zones.business_id` poblado por negocio.** Hoy sólo 7Tres7. El 2º negocio las carga en
  su onboarding. Sin zonas propias → `fuera_de_cobertura` en todos lados (por diseño, con el guard).
- **`match_zone_by_coords` scopeado por `business_id`** (parámetro nuevo) — cuando haya 2+ negocios
  con zonas. Cambio aditivo en la RPC; este endpoint sólo ajusta la llamada.
- **Base del flete por negocio** (`business_config.delivery_base_fee` / `merchant_pricing`) — hoy base
  de plataforma ($500, env). Mismo `TODO(pricing)` que el `tnube-adapter`.
- **Alta de `merchant_integrations`** (api_key + hmac_secret + webhook_url) por negocio/origen.
- **Deploy de la edge `cotizar-flete`** — recién cuando el gate del intake cierre (semana shadow RLS).
