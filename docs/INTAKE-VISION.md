# INTAKE POR FOTO/VISIÓN — el atajo transversal de los PUENTES UNIVERSALES

> Capa de intake por visión de Cadete OK. Núcleo del intake: `docs/INTAKE-CANONICO.md`.
> Arquitectura de puentes: `docs/PUENTES-UNIVERSALES.md`. Evolución del PoC de texto:
> `docs/POC-PARSER-INTAKE.md` (de texto libre → VISIÓN).
> **Pedido explícito de Nico:** es TRANSVERSAL a TODAS las integraciones.

## ⚠️ Estado: GATED a etapa 2 — SOURCE versionado, NO deployado

Como el resto de los puentes. Falta, antes de encender:

1. **Setear el secret `ANTHROPIC_API_KEY`** en Supabase (`yfdustfjfmifvgybwinr`). Sin él, el edge
   responde `{ ok:false, error:"vision_not_configured" }` (503) y el form cae de forma blanda a
   carga a mano — nunca rompe.
2. **Deployar la edge `intake-vision`** (`supabase functions deploy intake-vision`). Hoy solo vive el
   source.

Artefactos:

| Artefacto | Ruta |
|---|---|
| Edge de visión | `supabase/functions/intake-vision/index.ts` |
| Botón de foto en el form del comercio | `intake-form.html` |
| Este documento | `docs/INTAKE-VISION.md` |

---

## El flujo

```
  📷 foto / captura          🧠 visión (Claude)          ✏️ campos editables         ✅ confirmación humana        📦 intake canónico
┌─────────────────────┐   ┌──────────────────────┐   ┌───────────────────────┐   ┌─────────────────────────┐   ┌────────────────────┐
│ operador saca foto  │   │ edge intake-vision   │   │ el form se prellena    │   │ el humano REVISA,       │   │ POST merchant-intake│
│ o sube captura de   │──►│ · claude-haiku-4-5   │──►│ (origen, destino,      │──►│ corrige lo marcado ✨,  │──►│ (contrato de siempre)│
│ WhatsApp / nota /   │   │ · structured output  │   │  cliente, tel, items,  │   │ y recién ahí toca       │   │ → entra a la cola    │
│ ticket              │   │ · JSON por campo      │   │  monto, cobro, notas)  │   │ "Enviar pedido"         │   │   del cadete         │
└─────────────────────┘   └──────────────────────┘   └───────────────────────┘   └─────────────────────────┘   └────────────────────┘
```

La visión NO crea el pedido: solo **prellena un borrador**. El pedido lo crea el mismo camino de
siempre (`merchant-intake`) cuando el humano confirma. La foto es un **atajo, nunca un paso
obligatorio** — si la visión falla, cae mal setup, o no hay red, el formulario se sigue usando a mano.

### La regla de oro: el humano SIEMPRE confirma y edita (patrón notify_only)

Mismo principio que el resto de Cadete OK (auto-entregado, Vespa que sugiere y no aplica): **el modelo
propone, el humano dispone.** Cada campo prellenado queda claramente editable, con un marcador sutil
`✨ leído de la foto` que desaparece apenas el operador toca ese campo. El PoC de texto ya lo dejó
escrito (`docs/POC-PARSER-INTAKE.md`): el alias de cliente no se resuelve solo, "entre calles" cae a
cuadra no puerta, items ambiguos hay que preguntarlos → **borrador editable, confirmación humana.**

---

## El edge `intake-vision`

`POST https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/intake-vision`
`verify_jwt: false` · CORS abierto · es un atajo del browser, sin auth propia.

### Request

```json
{
  "image_base64": "data:image/jpeg;base64,/9j/4AAQ...",   // base64 crudo o data URL
  "media_type": "image/jpeg",                              // opcional si mandás data URL
  "comercio_context": {                                    // opcional, ayuda a resolver el origen
    "nombre": "Farmacia del Centro",
    "origen": "Calle 105 bis 234, General Pico"
  }
}
```

- `image_base64`: acepta el base64 pelado **o** un data URL (`data:image/…;base64,…`). El front manda
  el data URL directo tras achicar la imagen en canvas.
- `media_type`: `image/jpeg` | `image/png` | `image/gif` | `image/webp`. Si mandás data URL, se deduce.
- `comercio_context`: si el retiro es la dirección del comercio, el modelo deja `origen_texto` en null
  (no lo repite); solo lo completa si el retiro es en otro lado (mandado de dos puntas).
- Tope defensivo: base64 > ~7,5 MB → `413 image_too_large`. El front achica a 1400px/JPEG 0.8 antes de
  mandar, así que en la práctica no se toca.

### Response — el JSON extraído (shape)

Éxito:

```json
{
  "ok": true,
  "model": "claude-haiku-4-5",
  "cost_usd": 0.0041,
  "data": {
    "es_pedido": true,
    "origen_texto": null,
    "destino_texto": "Calle 14 e/ 13 y 15",
    "cliente_nombre": "La Gordi",
    "cliente_telefono": "2302512345",
    "items_texto": "2 docenas surtidas · 1 coca 1.5",
    "monto": 12500,
    "cobro_estado": "a_cobrar",
    "metodo_pago_sugerido": "efectivo",
    "notas": "timbre 2, llamar antes",
    "confianza_por_campo": {
      "origen_texto": 0, "destino_texto": 0.6, "cliente_nombre": 0.4,
      "cliente_telefono": 0.9, "items_texto": 0.8, "monto": 0.9, "cobro_estado": 0.7
    }
  }
}
```

- `cobro_estado` ∈ `pagado` | `a_cobrar` | `cuenta_corriente` | `null` — **los mismos 3 estados del
  form** (`docs/INTAKE-CANONICO.md`: el estado del cobro es lo crítico para el cadete).
- `metodo_pago_sugerido` ∈ `efectivo` | `transferencia` | `mp_app` | `qr` | `cuenta_corriente` | `null`
  — los mismos valores del `<select>` de método del form.
- `monto`: entero en pesos, sin símbolos ni puntos de miles.
- `cliente_telefono`: solo dígitos.
- `confianza_por_campo`: 0 a 1 por campo. El operador la usa como pista de qué revisar primero.

Errores blandos (siempre JSON `{ ok:false, error }`, nunca 500 opaco —
`feedback_server_action_throw_enmascarado_skew`):

| HTTP | `error` | Cuándo |
|---|---|---|
| 400 | `invalid_json` / `image_required` | Body no es JSON / no vino imagen. |
| 413 | `image_too_large` | Base64 supera el tope. |
| 415 | `unsupported_media_type` | Formato de imagen no soportado. |
| 422 | `vision_refused` | El clasificador de seguridad declinó (raro). |
| 200 | `not_an_order` | La imagen no parece un pedido (selfie, paisaje). El form avisa y sigue a mano. |
| 502 | `vision_api_failed` / `json_parse_failed` | Falló la llamada a Claude o la salida no parseó. |
| 503 | `vision_not_configured` | Falta `ANTHROPIC_API_KEY` (estado GATED actual). |

### Modelo elegido y costo estimado por foto

**`claude-haiku-4-5`** — extracción estructurada **económica** con visión. Elegido sobre
`claude-sonnet-5` porque:

- Soporta **visión** + **structured outputs** (`output_config.format`, JSON garantizado contra el
  schema) — las dos cosas que necesita esta capa.
- El **humano confirma y edita SIEMPRE**, así que no hace falta la precisión premium de Sonnet: el
  costo de un error lo absorbe la revisión humana.
- Es un atajo **transversal y de alto uso** → la economía manda.
- Haiku 4.5 **no** soporta `effort` ni thinking adaptativo → no se setean (no hacen falta para
  extracción).

**Costo por foto ≈ US$ 0,004 – 0,005** (medio centavo de dólar). Desglose típico: imagen achicada a
1400px ≈ ~1.600 tokens de entrada + system prompt ~600 → ~2.200 tokens in × $1/1M ≈ $0,0022; salida
JSON ~350 tokens × $5/1M ≈ $0,0018. La respuesta trae `cost_usd` real para monitoreo.

> **Escalar a Sonnet:** si la lectura de notas manuscritas o tickets sucios no alcanza en la práctica,
> cambiar `MODEL` en el edge a `claude-sonnet-5` (soporta visión de alta resolución 2576px +
> `effort`) — el costo sube ~3×, a ~US$ 0,012–0,015 por foto.

---

## El botón de foto en `intake-form.html`

Arriba del formulario: **"📷 Sacá una foto del pedido"**. Abre
`<input type="file" accept="image/*" capture="environment">` → en el celular abre la **cámara**
directo; en desktop / o eligiendo galería, permite **subir una captura**.

Al elegir la imagen:

1. La **achica en canvas** (máx 1400px, JPEG 0.8) → baja tokens/costo y aliviana la subida en
   teléfonos flojos.
2. Muestra la **miniatura** + "Leyendo el pedido…".
3. POST a `intake-vision` con la imagen + `comercio_context` (nombre y origen del comercio, de los
   query params `?nombre=&origen=`).
4. Con la respuesta, **prellena los campos**: destino (y geocodea el pin), origen si vino un retiro
   distinto, cliente, teléfono, items, monto, notas, estado de cobro y método de pago.

### Prellenado editable

Cada campo prellenado recibe un borde violeta y un marcador `✨ leído de la foto` justo debajo. El
marcador y el resaltado **desaparecen apenas el operador edita ese campo** (listener `input`/`change`
de una sola vez). El estado del cobro se marca como elección explícita (`cobroTouched`) para que la
lógica de auto-sugerencia del método no lo pise.

### Blindaje y fail-soft

- **WebView viejo (flota barata):** JS conservador (`var` + `function()`, sin CDN nuevo pesado), canvas
  nativo, sin dependencias extra. Mismo lenguaje que el resto del form.
- **Fail-soft total:** cualquier fallo (visión caída, `vision_not_configured` por el gate, sin red,
  `not_an_order`) deja un mensaje ámbar claro ("Cargá los datos a mano") y **el formulario sigue
  100% usable**. El botón es un atajo, nunca un paso obligatorio.

---

## Transversal a TODAS las integraciones

El edge `intake-vision` es **independiente del adaptador**: recibe una imagen y devuelve el JSON
canónico de campos. Cualquier frente de intake puede ofrecer el mismo botón de foto:

- **Form/QR (`intake-form.html`)** — ya integrado (esta entrega).
- **Tiendanube / WooCommerce / panel del comercio** — el operador que carga un pedido "para llevar por
  Cadete OK" puede sacarle una foto a la comanda y prellenar los mismos campos antes de despachar.
- **2ª entrada WhatsApp (bot → link)** — el link de intake abre el form con el botón de foto ya
  disponible.

El contrato es siempre el mismo: **foto → visión → campos editables → confirmación humana → intake
canónico (`merchant-intake`)**. Un solo edge de visión sirve a todos los puentes.

---

## LAUDO 28-jul (Nico) — el gate de 30 lecturas MUTA de barrera a MONITOREO

El destape del 28-jul (mig 125, "carga al 100%") SE MANTIENE — re-tapar sería quitarle
a los tenants algo que funciona. El airbag del diseño acota el riesgo que el gate
protegía: el agente llena y JAMÁS envía; el humano revisa; los dudosos van marcados.

**El gate no murió: cambió de rol.** La telemetría de sombra (`intake_vision_reads` +
`shadow_feedback`) sigue midiendo cada lectura real. Regla de monitoreo:
- Si en las primeras ~30-50 lecturas reales de cualquier tenant la dirección acierta
  <85% o el monto <95% → se evalúa RE-TAPAR **la boca que falle** (foto o texto por
  separado), con datos, por tenant o global según el patrón.
- Query de control: `SELECT source_kind, fields_corrected FROM intake_vision_reads`.
