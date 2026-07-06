// ============================================================
// Edge Function: intake-vision
// ============================================================
// CAPA DE INTAKE POR FOTO/VISIÓN de los PUENTES UNIVERSALES de Cadete OK.
// Transversal a TODAS las integraciones (form/QR, Tiendanube, WooCommerce, ...):
// el operador saca una foto o sube una captura del celular (ej. un pedido que le
// llegó por WhatsApp, una nota escrita, un ticket) y un modelo de visión DESGLOSA
// los datos del envío para PRELLENAR el formulario. TODO queda editable: el humano
// SIEMPRE confirma y corrige antes de enviar (patrón notify_only). Esto es un ATAJO,
// nunca un paso obligatorio — si la visión falla, el form sigue usándose a mano.
//
// Flujo:
//   1. POST { image_base64, media_type, comercio_context? }.
//   2. Llama Claude (visión) con la imagen + un system prompt que instruye extraer
//      los campos de un pedido de delivery argentino, con structured output (JSON).
//   3. Devuelve { ok, data: {...campos...}, cost_usd }. El front prellena y el humano edita.
//
// Contrato del intake canónico que consume el form: docs/INTAKE-CANONICO.md.
// Flujo de esta capa: docs/INTAKE-VISION.md.
//
// Guardrails (feedback_server_action_throw_enmascarado_skew): SIEMPRE responde JSON
// { ok, ... }. Errores blandos → { ok:false, error } con su HTTP status, nunca un 500 opaco.
//
// ⚠️  GATED A ETAPA 2 (como el resto de los puentes): SOURCE versionado, NO deployado.
//     Falta setear el secret ANTHROPIC_API_KEY en Supabase antes de deployar.
//
// verify_jwt: false (es un atajo del browser, sin auth propia). CORS abierto.
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@0.98.0";

// ── Modelo: extracción estructurada ECONÓMICA con visión → claude-haiku-4-5.
//    Soporta visión + structured outputs (output_config.format). El humano confirma
//    y edita SIEMPRE, así que no necesitamos la precisión premium de Sonnet 5; la
//    economía manda porque este atajo es transversal y de alto uso. Si algún día la
//    lectura de notas manuscritas/tickets sucios no alcanza, subir a "claude-sonnet-5".
//    (Haiku 4.5 NO soporta el parámetro effort ni thinking adaptativo — no se setean.)
const MODEL = "claude-haiku-4-5";
const MAX_OUTPUT_TOKENS = 1024; // el JSON de salida es chico; cap de costo razonable

// Pricing Haiku 4.5 per 1M tokens (input $1 / output $5). Para observabilidad en la respuesta.
const PRICE_INPUT = 1.00, PRICE_OUTPUT = 5.00, PRICE_CACHE_WRITE = 1.25, PRICE_CACHE_READ = 0.10;

// Tope defensivo de tamaño: base64 ~7MB ≈ imagen ~5MB. Evita payloads absurdos / abuso de costo.
const MAX_B64_LEN = 7_500_000;
const ALLOWED_MEDIA = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function calcCost(u: any): number {
  const cw = u?.cache_creation_input_tokens ?? 0, cr = u?.cache_read_input_tokens ?? 0;
  return ((u?.input_tokens ?? 0) * PRICE_INPUT / 1e6) + ((u?.output_tokens ?? 0) * PRICE_OUTPUT / 1e6) +
         (cw * PRICE_CACHE_WRITE / 1e6) + (cr * PRICE_CACHE_READ / 1e6);
}

// Structured output: el JSON exacto que el form sabe prellenar. Campos anulables cuando la
// foto no da la info. cobro_estado / metodo_pago_sugerido usan los MISMOS valores que el form.
const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    es_pedido: {
      type: "boolean",
      description: "true si la imagen parece un pedido de delivery (captura de WhatsApp, nota, ticket). false si no se reconoce nada útil (foto random, selfie, etc.).",
    },
    origen_texto: {
      type: ["string", "null"],
      description: "Dónde se RETIRA el pedido (comercio/dirección de origen), si la foto lo menciona. Null si no aparece o si claramente el origen es el propio comercio.",
    },
    destino_texto: {
      type: ["string", "null"],
      description: "Dirección de ENTREGA (a dónde va el pedido). Calle y altura, tal como figura. Null si no aparece.",
    },
    cliente_nombre: {
      type: ["string", "null"],
      description: "Nombre del cliente que recibe. Null si no aparece.",
    },
    cliente_telefono: {
      type: ["string", "null"],
      description: "Teléfono del cliente, solo dígitos (sin espacios ni guiones). Null si no aparece.",
    },
    items_texto: {
      type: ["string", "null"],
      description: "Qué se lleva, en texto libre corto (ej. '2 docenas empanadas surtidas · 1 coca 1.5'). Null si no aparece.",
    },
    monto: {
      type: ["number", "null"],
      description: "Total a cobrar/pagar en pesos, como número entero sin símbolos ni puntos de miles (ej. 12500). Null si no aparece.",
    },
    cobro_estado: {
      type: ["string", "null"],
      enum: ["pagado", "a_cobrar", "cuenta_corriente", null],
      description: "Estado del cobro: 'pagado' (ya abonó, ej. transferencia hecha / pagó por app), 'a_cobrar' (el cadete cobra al entregar, típico efectivo), 'cuenta_corriente' (fía / cta cte). Null si no se puede inferir.",
    },
    metodo_pago_sugerido: {
      type: ["string", "null"],
      enum: ["efectivo", "transferencia", "mp_app", "qr", "cuenta_corriente", null],
      description: "Método de pago sugerido si la foto lo menciona. Null si no aparece.",
    },
    notas: {
      type: ["string", "null"],
      description: "Aclaraciones de entrega útiles para el cadete (timbre, portón, 'llamar antes', horario). Null si no hay.",
    },
    confianza_por_campo: {
      type: "object",
      description: "Confianza de 0 a 1 por campo: 1 = lo leíste claro, 0 = no aparece o lo adivinaste.",
      properties: {
        origen_texto: { type: "number" },
        destino_texto: { type: "number" },
        cliente_nombre: { type: "number" },
        cliente_telefono: { type: "number" },
        items_texto: { type: "number" },
        monto: { type: "number" },
        cobro_estado: { type: "number" },
      },
      required: ["origen_texto", "destino_texto", "cliente_nombre", "cliente_telefono", "items_texto", "monto", "cobro_estado"],
      additionalProperties: false,
    },
  },
  required: [
    "es_pedido", "origen_texto", "destino_texto", "cliente_nombre", "cliente_telefono",
    "items_texto", "monto", "cobro_estado", "metodo_pago_sugerido", "notas", "confianza_por_campo",
  ],
  additionalProperties: false,
};

function buildSystemPrompt(comercio: any): string {
  const nombre = (comercio && comercio.nombre) ? String(comercio.nombre) : "";
  const origen = (comercio && comercio.origen) ? String(comercio.origen) : "";
  const ctx: string[] = [];
  if (nombre) ctx.push(`- El comercio que carga el pedido es "${nombre}".`);
  if (origen) ctx.push(`- Su dirección de RETIRO habitual es "${origen}". Si el pedido se retira de ahí, dejá origen_texto en null (no lo repitas). Solo completá origen_texto si el retiro es en OTRO lado.`);
  const ctxBlock = ctx.length ? `\nCONTEXTO DEL COMERCIO:\n${ctx.join("\n")}\n` : "";

  return `Sos el asistente de carga de pedidos de Cadete OK (delivery en Argentina). Te paso UNA imagen: puede ser una captura de una conversación de WhatsApp, una nota escrita a mano, un ticket o comanda. Tu tarea es DESGLOSAR los datos del envío para prellenar un formulario. Un humano va a revisar y corregir todo antes de confirmar — vos solo dejás el borrador lo más fiel posible.
${ctxBlock}
QUÉ EXTRAER:
- origen_texto: de dónde se retira (si aplica; ver contexto del comercio arriba).
- destino_texto: la dirección de ENTREGA (calle y altura). Es lo más importante.
- cliente_nombre y cliente_telefono (solo dígitos).
- items_texto: qué se lleva, en texto corto y natural.
- monto: total en pesos, número entero sin símbolos ni puntos de miles.
- cobro_estado: 'pagado' / 'a_cobrar' / 'cuenta_corriente' (ver descripción del schema).
- metodo_pago_sugerido: si lo menciona.
- notas: aclaraciones de entrega (timbre, portón, horario, "llamar antes").

REGLAS:
- Idioma argentino rioplatense, sin jerga técnica.
- Si un dato NO aparece en la imagen, poné null. NO inventes direcciones, teléfonos ni montos.
- confianza_por_campo: 1 si lo leíste claro, valores bajos si dudás o lo dedujiste. El humano usa esto para saber qué revisar.
- Si la imagen no es un pedido de delivery (una selfie, un paisaje, algo ilegible), poné es_pedido=false y todos los campos en null.
- Distinguí retiro (origen) de entrega (destino): en un mandado de dos puntas, "retirar en X, llevar a Y" → origen=X, destino=Y.

FORMATO: devolvé EXCLUSIVAMENTE el objeto JSON del schema declarado. Sin Markdown, sin texto fuera del JSON.`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  // ── parseo del body ──
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  // Acepta el base64 crudo o un data URL (data:image/...;base64,XXXX) por comodidad del front.
  let imageB64 = String(body.image_base64 ?? "").trim();
  let mediaType = String(body.media_type ?? "").trim().toLowerCase();
  const dataUrl = /^data:([^;]+);base64,(.*)$/i.exec(imageB64);
  if (dataUrl) {
    if (!mediaType) mediaType = dataUrl[1].toLowerCase();
    imageB64 = dataUrl[2];
  }
  imageB64 = imageB64.replace(/\s+/g, ""); // sin newlines (requisito de la API)

  if (!imageB64) return json({ ok: false, error: "image_required" }, 400);
  if (imageB64.length > MAX_B64_LEN) {
    return json({ ok: false, error: "image_too_large", detail: "Sacá la foto más liviana o recortala." }, 413);
  }
  if (!mediaType) mediaType = "image/jpeg";
  if (!ALLOWED_MEDIA.has(mediaType)) {
    return json({ ok: false, error: "unsupported_media_type", detail: "Formatos: jpeg, png, gif, webp." }, 415);
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    // Gated: el secret todavía no está seteado. Respuesta blanda para que el form no rompa.
    return json({ ok: false, error: "vision_not_configured" }, 503);
  }

  const comercio = (body.comercio_context && typeof body.comercio_context === "object")
    ? body.comercio_context as Record<string, unknown>
    : null;

  const anthropic = new Anthropic({ apiKey });

  let response;
  try {
    response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      output_config: { format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
      system: buildSystemPrompt(comercio),
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: imageB64 } },
          { type: "text", text: "Desglosá el pedido de esta imagen y devolvé el JSON del schema." },
        ],
      }],
    } as any);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json({ ok: false, error: "vision_api_failed", detail: msg.slice(0, 300) }, 502);
  }

  // Refusal / salida vacía: nunca leer content[0] a ciegas.
  if ((response as any).stop_reason === "refusal") {
    return json({ ok: false, error: "vision_refused" }, 422);
  }

  const rawText = (response.content ?? [])
    .filter((b: any) => b.type === "text")
    .map((b: any) => b.text)
    .join("")
    .trim();

  const cost = calcCost(response.usage);

  let data: any;
  try {
    data = JSON.parse(rawText);
  } catch {
    return json({ ok: false, error: "json_parse_failed", raw_text_preview: rawText.slice(0, 300) }, 502);
  }

  if (data && data.es_pedido === false) {
    return json({ ok: false, error: "not_an_order", cost_usd: cost });
  }

  // Normalización defensiva: teléfono solo dígitos, monto entero.
  if (data && typeof data.cliente_telefono === "string") {
    const digits = data.cliente_telefono.replace(/[^0-9]/g, "");
    data.cliente_telefono = digits || null;
  }
  if (data && data.monto != null) {
    const n = Number(data.monto);
    data.monto = Number.isFinite(n) ? Math.round(n) : null;
  }

  return json({ ok: true, data, cost_usd: cost, model: MODEL });
});
