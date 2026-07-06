# Adaptador FORMULARIO / LINK / QR — la puerta #1 (comercio sin sistema)

> Puerta #1 del ranking de `PUENTES-UNIVERSALES.md`: **el comercio sin e-commerce**
> (farmacias, corralones, veterinarias, rotiserías) que hoy recibe pedidos por teléfono/WhatsApp.
> Barrera de entrada **cero**, mercado real enorme en ciudades chicas. Parte del PoC ya validado
> (`poc-intake.html`, formulario dos puntas) y desemboca en el **intake canónico** compartido con
> todos los demás adaptadores (VERDE, Tiendanube, Woo…).
>
> Estado: **SOURCE listo, NO deployado** — gated a etapa 2 multi-tenant (mismos gates del addendum
> 06-jul del roadmap: tenant + triggers de `orders` scopeados antes del primer origen externo).

## Archivos

| Archivo | Qué es |
|---|---|
| `intake-form.html` | El formulario que llena el comercio (o su cliente). Mobile-first, blindado para teléfonos viejos (JS conservador, sin optional chaining / nullish). Dos puntas + cliente + items + cobro 3 estados. POSTea al intake canónico. |
| `intake-qr.html` | Generador de link + QR por comercio. Reusa `lib/qrcode.js` (vendoreada, sin CDN). Copiar link / WhatsApp / descargar PNG / imprimir cartel. |
| `docs/ADAPTADOR-FORMULARIO.md` | Este documento. |

Ambas páginas son standalone en la raíz (patrón del repo: `onboard.html`, `reset.html`). No tocan
`index.html` / `sw.js` / `onboard.html` ni el service worker.

## Flujo de punta a punta

```
1. ALTA DEL COMERCIO (una vez)
   El operador da de alta el comercio → obtiene una api_key/slug (fila en merchant_integrations,
   source='form', scoped a business_id). En intake-qr.html carga:
     · clave del comercio (api_key/slug)   · nombre visible
     · dirección de retiro                   · teléfono (opcional)
   → genera su link propio + QR.

2. DISTRIBUCIÓN
   El comercio pega el QR en el mostrador / lo imprime / lo manda por WhatsApp / lo cuelga en su
   Instagram. Cada negocio tiene SU link:
     /intake-form?comercio=<api_key>&nombre=<Farmacia%20del%20Centro>&origen=<105%20bis%20y%2026>

3. CARGA DEL PEDIDO
   El cliente (o el comercio por teléfono) abre el link → el formulario ya trae:
     · origen fijo = la dirección del comercio (editable con "usar otra dirección de retiro")
     · destino = dirección del cliente con geocode + pin arrastrable (puerta vs cuadra)
     · nombre + teléfono del cliente
     · items como texto libre + comentarios de retiro y de entrega
     · cobro en 3 estados: PAGADO / A COBRAR / CUENTA CORRIENTE (el método sugiere, no fuerza)
     · total opcional

4. INTAKE
   Al enviar → POST a POST /functions/v1/merchant-intake con el contrato canónico (abajo).
   external_id estable por carga ⇒ idempotencia (reintento = mismo pedido, nunca duplicado).

5. CONFIRMACIÓN HUMANA (notify_only)
   El pedido ENTRA pero en estado a confirmar: el comercio confirma antes de que salga el cadete.
   El formulario muestra "¡Pedido recibido! El comercio lo va a confirmar" — no promete despacho
   automático. (Mismo patrón notify_only del auto-entregado: el humano cierra el loop.)

6. CADETE
   Confirmado el pedido, entra al núcleo Cadete OK como cualquier otro: driver_id, GPS, TSP,
   entregado, cierre. La app del cadete NO cambia por sumar esta puerta.
```

## Parametrización por comercio

El link se parametriza 100% por querystring, sin build ni deploy por negocio:

| Param | Rol | Ejemplo |
|---|---|---|
| `comercio` | **api_key / slug** de `merchant_integrations`. El intake resuelve `business_id` desde acá. Viaja también en el header `x-merchant-key`. | `farmacia-centro-a1b2c3` |
| `nombre` | Nombre visible del comercio (título del form y del cartel del QR). | `Farmacia%20del%20Centro` |
| `origen` | Dirección de retiro guardada (se geocodea al abrir; el cliente no la toca salvo que cambie el retiro). | `105%20bis%20y%2026` |
| `tel` | Teléfono del comercio (para el botón WhatsApp del generador). Opcional. | `2302...` |

El QR apunta a `/intake-form` **sin `.html`** porque `vercel.json` tiene `cleanUrls: true` — así el
QR no gasta un hop de redirect (crítico en WebViews viejos; mismo criterio que el QR de alta de
`encargado.js`).

## Contrato del POST (intake canónico)

Fuente de verdad: `PUENTES-UNIVERSALES.md §"El intake canónico (v1)"`. La edge `merchant-intake` la
construye otro agente; hasta entonces el endpoint está centralizado en el bloque `CONFIG` de
`intake-form.html` (`INTAKE_ENDPOINT`) para que el orquestador lo ajuste en un solo lugar.

```json
{
  "source": "form",
  "external_id": "form-<ts>-<rand>",
  "api_key": "<comercio param>",
  "customer": { "name": "…", "phone": "2302…" },
  "pickup":   { "address": "105 bis y 26", "lat": null, "lng": null, "precision": "door", "notes": "…" },
  "delivery": { "address": "14 e/13 y 15", "lat": null, "lng": null, "precision": "block", "notes": "timbre 2", "scheduled_for": null },
  "items_text": "una caja de remedios",
  "total": 12345,
  "payment": { "method": "efectivo", "status": "a_cobrar" }
}
```

Notas de contrato:

- **`pickup` es la extensión "dos puntas"** sobre el contrato base (que sólo trae `delivery`). El
  mandado del comercio sin sistema necesita origen + destino; el origen es la dirección del comercio,
  conocida por el `business_id` pero se envía explícita por si el retiro cambió.
- **`payment.status`** ∈ `pagado` / `a_cobrar` / `cuenta_corriente` — la info crítica del cadete es
  si maneja plata. El método (`efectivo`, `transferencia`, `mp_app`, `qr`, `cuenta_corriente`)
  **sugiere** el estado mientras el humano no toque; una vez que toca, manda el humano.
- **Respuesta esperada `{ ok, order_id?, error? }`** — nunca throw enmascarado
  (`feedback_server_action_throw_enmascarado_skew`). El form muestra error claro + permite reintentar;
  con `ok:true` pasa a la pantalla de confirmación.
- **Idempotencia:** `UNIQUE (business_id, source, external_id)`. El `external_id` se genera una vez por
  carga y se reusa en reintentos; se regenera sólo tras un envío OK ("Cargar otro pedido").
- **Geocode:** el form geocodea con la edge `geocode` (v10, cache) y manda `lat/lng` + `precision`
  (`door` / `block` / `manual` / `none`). Si cae en la cuadra, el pin arrastrable lo corrige a puerta.

## Qué se reusó del PoC (`poc-intake.html`)

- Estructura visual (cards, badges de precisión puerta/cuadra/manual, dark theme Cadete OK).
- Mapa Leaflet con **pin arrastrable** de dos puntas (origen verde / destino rojo) + `fitBounds`.
- Geocode contra la edge real + heurística `blockish()` (esquina/entre-calles ⇒ badge "cuadra").
- Lógica de cobro **método-sugiere / humano-manda** (`cobroTouched`).
- Origen guardado del comercio con opción "usar otra dirección de retiro".

## Qué se agregó sobre el PoC (para ser productivo)

- **POST real** al intake canónico (el PoC sólo imprimía JSON) con manejo `{ok,error}` + reintento.
- **Parametrización por comercio** (`?comercio/nombre/origen/tel`) ⇒ link/QR propio por negocio.
- **Campos de cliente** (nombre + teléfono) y **total**, exigidos por el contrato.
- **Cobro con 3 botones explícitos** (el PoC derivaba cuenta corriente del método).
- **Pantalla de confirmación notify_only** + idempotencia por `external_id`.
- **JS conservador** (sin `?.` / `??`, `var` + funciones, `DOMContentLoaded`-safe) para WebViews
  viejos — misma disciplina que `onboard.html` (lección `feedback_telefonos_viejos_webview_flota_barata`).
- **Generador de QR** (`intake-qr.html`) con `lib/qrcode.js` vendoreada (sin CDN), cartel imprimible.

## Por qué esta es la puerta de mayor mercado en ciudades chicas

De `PUENTES-UNIVERSALES.md §4`: los sistemas de gestión de farmacia argentinos (Zetti/Farmatronic,
SIAF, Sifar, DataFarma) **no publican API abierta de pedidos ni marketplace de delivery** — son
software de mostrador. La farmacia de ciudad chica recibe pedidos por teléfono y WhatsApp, los anota,
y el delivery es el cadete de siempre. Lo mismo el corralón, la veterinaria y la rotisería.

- El **90% del comercio de una ciudad de 60k habitantes NO tiene e-commerce** — para todos ellos la
  única integración realista es esta: link + QR, barrera cero.
- Las **3 patas del cobro** (`pagado` / `a_cobrar` / `cuenta_corriente`) existen justamente porque la
  farmacia y el corralón viven de la **cuenta corriente**.
- El caso farmacia fue **literalmente el caso difícil con el que se validó `poc-intake.html`**
  (mandado dos puntas: "retiro farmacia 105 bis y 26, llevar a 25 648") — este adaptador lo clava con
  el formulario en vez de adivinarlo del texto.

## Verificación local

- `intake-form.html` abre en el browser y renderiza el formulario completo (header con nombre del
  comercio, origen guardado, cliente, destino con mapa Leaflet, items, cobro 3 estados, botón enviar).
- `intake-qr.html` genera el link `/intake-form?comercio=…` y dibuja el QR en canvas con
  `lib/qrcode.js`.
- Encoding UTF-8 verificado (grep `Ã` = 0), REGLA 5.

## Pendientes / gated a etapa 2

- Endpoint `merchant-intake` real (otro agente) + tabla `merchant_integrations` con api_key/HMAC/
  callback por integración.
- Triggers de `orders` scopeados por tenant ANTES del primer INSERT externo (hoy
  `create_print_jobs_for_order` imprimiría en la cocina de 7Tres7 con un pedido ajeno).
- Estado `a confirmar` (notify_only) en el modelo de pedidos.
- Opcional futuro: 2ª entrada WhatsApp (bot → link) con número central de la plataforma; snippet JS
  embebible; branding por negocio en el propio form.
