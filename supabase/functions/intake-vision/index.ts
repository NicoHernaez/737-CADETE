// ============================================================
// Edge Function: intake-vision — BOCA 1 (el agente lector)
// ============================================================
// Carga de pedido por FOTO o TEXTO PEGADO. Gemelo de Vespa: edge + Claude +
// structured output, aplicado a "leer un pedido de envío en vez de una factura".
//
// REGLA DE PRODUCTO (no negociable): el agente LLENA el formulario, JAMÁS crea
// el pedido. El humano revisa, corrige y toca Enviar. Campos con confianza baja
// van marcados en la UI ("revisá este").
//
// PRIVACIDAD: la imagen NO se persiste — se lee, se extrae, se descarta. Solo se
// guarda el TEXTO extraído (telemetría de sombra en intake_vision_reads).
//
// MODO SOMBRA (mig 120): gated por business_config.intake_vision_enabled (hoy:
// tenant "nico" + 7Tres7). Cada lectura devuelve read_id; el form manda
// shadow_feedback con los campos finales al enviar el pedido → tasa de acierto
// por campo. El destape público se decide con esa telemetría a la vista.
//
// MODELO (elección mostrada a Nico, criterio del cap de Vespa): claude-opus-4-8.
// El campo crítico es la DIRECCIÓN en manuscritos/tickets de la calle — una
// dirección mal leída es el incidente del auto-entregado (mig 119). Opus 4.8 =
// visión de alta resolución (2576px) y la mejor lectura de manuscritos.
// ~$0.03-0.04/lectura → cap conservador $10/mes ≈ ~300 lecturas de sombra.
// Si la telemetría muestra que un modelo más barato pasa el gate, se baja CON
// DATOS (decisión de Nico), no a ciegas. (Vespa: haiku para triage de volumen,
// opus para el cerebro — esta boca es calidad-crítica, va con opus.)
//
// Flujo:
//   1. POST { image_base64+media_type | text_input, api_key|intake_slug }.
//   2. Resuelve el tenant por la credencial (mismo esquema que merchant-intake)
//      → gate intake_vision_enabled → contexto desde business_config (ciudad,
//      address_system, orígenes aprendidos) — NADA hardcodeado a Pico.
//   3. Cap mensual contra vespa_api_usage (edge_function='intake-vision').
//   4. Claude (visión o texto) con structured output → campos + confianza +
//      hora_pactada (HH:MM → scheduled_for del reloj).
//   5. Telemetría: vespa_api_usage + intake_vision_reads. Devuelve
//      { ok, read_id, data, cost_usd }.
//   6. POST { action:'shadow_feedback', read_id, final_fields } al enviar el
//      pedido → completa la fila de sombra + fields_corrected.
//
// Lo extraído pasa por las piezas EXISTENTES en el form: geocode on-blur para el
// pin, validación del reloj para hora_pactada, parser de direcciones del edge
// geocode. Este edge no geocodifica.
//
// Guardrails: SIEMPRE responde JSON { ok, ... }; errores blandos con su status.
// verify_jwt: false (la auth es la credencial del intake). CORS abierto.
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@0.98.0";
import { createClient } from "jsr:@supabase/supabase-js@2";

// 2026-09-16: Opus 4.8 → Sonnet 5 CON DATOS (7Tres7-Online/test/wa-bench, 12 casos × 3 modelos: Sonnet 5 = 37/37 items
// y 60/60 campos igual que Opus, a US$0,008/lectura vs 0,021; Haiku 4.5 36/37 e inventó un dígito de teléfono). Decisión de Nico.
const MODEL = "claude-sonnet-5";
const MAX_OUTPUT_TOKENS = 1024;
const MONTHLY_CAP_USD = 10.0; // conservador, configurable (patrón vespa-ask)

// Pricing Sonnet 5 per 1M tokens (input $2 / output $10) — observabilidad.
const PRICE_INPUT = 2.00, PRICE_OUTPUT = 10.00, PRICE_CACHE_WRITE = 2.50, PRICE_CACHE_READ = 0.20; // Sonnet 5 ($2 / $10 por 1M)

const MAX_B64_LEN = 7_500_000;
const MAX_TEXT_LEN = 8_000;
const ALLOWED_MEDIA = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-merchant-key",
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

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Structured output: el JSON exacto que el form sabe prellenar. Anulables cuando
// la fuente no da la info. Valores de cobro/pago = los MISMOS del form.
const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    es_pedido: {
      type: "boolean",
      description: "true si la fuente parece un pedido de delivery (captura de WhatsApp, nota, ticket, mensaje). false si no se reconoce nada útil.",
    },
    origen_texto: {
      type: ["string", "null"],
      description: "Dónde se RETIRA el pedido (comercio/dirección de origen), si se menciona. Null si no aparece o si claramente el origen es el propio comercio.",
    },
    destino_texto: {
      type: ["string", "null"],
      description: "Dirección de ENTREGA (a dónde va el pedido). Calle y altura, tal como figura. Es lo más importante. Null si no aparece.",
    },
    cliente_nombre: { type: ["string", "null"], description: "Nombre del cliente que recibe. Null si no aparece." },
    cliente_telefono: { type: ["string", "null"], description: "Teléfono del cliente, solo dígitos. Null si no aparece." },
    items_texto: {
      type: ["string", "null"],
      description: "Qué se lleva, en texto libre corto (ej. '2 docenas empanadas surtidas · 1 coca 1.5'). Null si no aparece.",
    },
    monto: {
      type: ["number", "null"],
      description: "Total a cobrar/pagar en pesos, número entero sin símbolos ni puntos de miles (ej. 12500). Null si no aparece.",
    },
    cobro_estado: {
      anyOf: [{ type: "string", enum: ["pagado", "a_cobrar", "cuenta_corriente"] }, { type: "null" }],
      description: "'pagado' (ya abonó), 'a_cobrar' (el cadete cobra al entregar), 'cuenta_corriente' (fía). Null si no se infiere.",
    },
    metodo_pago_sugerido: {
      anyOf: [{ type: "string", enum: ["efectivo", "transferencia", "mp_app", "qr", "cuenta_corriente"] }, { type: "null" }],
      description: "Método de pago si se menciona. Null si no aparece.",
    },
    hora_pactada: {
      type: ["string", "null"],
      description: "Si el pedido menciona un horario de entrega ('para las 21:30', 'a las 9 de la noche'), la hora en formato HH:MM 24h. Null si no menciona horario o dice 'lo antes posible'.",
    },
    notas: {
      type: ["string", "null"],
      description: "Aclaraciones de entrega útiles para el cadete (timbre, portón, 'llamar antes'). Null si no hay.",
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
        hora_pactada: { type: "number" },
      },
      required: ["origen_texto", "destino_texto", "cliente_nombre", "cliente_telefono", "items_texto", "monto", "cobro_estado", "hora_pactada"],
      additionalProperties: false,
    },
  },
  required: [
    "es_pedido", "origen_texto", "destino_texto", "cliente_nombre", "cliente_telefono",
    "items_texto", "monto", "cobro_estado", "metodo_pago_sugerido", "hora_pactada", "notas", "confianza_por_campo",
  ],
  additionalProperties: false,
};

// Contexto del TENANT desde business_config — como Vespa, nada hardcodeado a Pico.
function buildSystemPrompt(biz: any): string {
  const ctx: string[] = [];
  if (biz?.business_name) ctx.push(`- El comercio/cadetería que carga el pedido es "${biz.business_name}".`);
  const ciudad = [biz?.city, biz?.province].filter(Boolean).join(", ");
  if (ciudad) ctx.push(`- Opera en ${ciudad}, Argentina. Las direcciones son de esa ciudad.`);
  if (biz?.address_system) ctx.push(`- Sistema de direcciones local: ${biz.address_system} (ej. "25 648" = calle 25 número 648).`);
  if (biz?.address) ctx.push(`- Su dirección de RETIRO habitual es "${biz.address}". Si el pedido se retira de ahí, dejá origen_texto en null. Solo completá origen_texto si el retiro es en OTRO lado.`);
  const origins = Array.isArray(biz?.origins) ? biz.origins.slice(0, 20) : [];
  if (origins.length) ctx.push(`- Orígenes de retiro que ya conoce (si la fuente nombra uno, usá ese nombre exacto): ${origins.join(" · ")}.`);
  const ctxBlock = ctx.length ? `\nCONTEXTO DEL TENANT:\n${ctx.join("\n")}\n` : "";

  return `Sos el asistente de carga de pedidos de Cadete OK (delivery en Argentina). Te paso UNA fuente: una imagen (captura de WhatsApp, nota manuscrita, ticket o comanda) o un texto pegado. Tu tarea es DESGLOSAR los datos del envío para prellenar un formulario. Un humano revisa y corrige TODO antes de confirmar — vos solo dejás el borrador lo más fiel posible.
${ctxBlock}
QUÉ EXTRAER:
- origen_texto: de dónde se retira (ver contexto del tenant).
- destino_texto: la dirección de ENTREGA (calle y altura). Es lo más importante — copiala FIEL, incluidos calificativos como "norte"/"oeste"/"depto 2".
- cliente_nombre y cliente_telefono (solo dígitos).
- items_texto: qué se lleva, corto y natural.
- monto: total en pesos, entero sin símbolos.
- cobro_estado y metodo_pago_sugerido (ver schema).
- hora_pactada: SOLO si menciona un horario de entrega, en HH:MM 24h.
- notas: aclaraciones de entrega (timbre, portón, "llamar antes").

REGLAS:
- Idioma argentino rioplatense.
- Si un dato NO aparece, poné null. NO inventes direcciones, teléfonos ni montos.
- confianza_por_campo: 1 si lo leíste claro; bajo si dudás (manuscrito ilegible, abreviatura ambigua). El humano usa esto para saber qué revisar.
- Si la fuente no es un pedido de delivery, es_pedido=false y todo null.
- Distinguí retiro (origen) de entrega (destino): "retirar en X, llevar a Y" → origen=X, destino=Y.`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  // ── 0) shadow_feedback: el form avisa qué campos FINALES envió el humano ──
  if (String(body.action ?? "") === "shadow_feedback") {
    const readId = String(body.read_id ?? "").trim();
    const finalFields = (body.final_fields && typeof body.final_fields === "object") ? body.final_fields as Record<string, unknown> : null;
    if (!readId || !finalFields) return json({ ok: false, error: "read_id_and_final_fields_required" }, 400);
    const { data: row } = await supabase.from("intake_vision_reads").select("id, extracted").eq("id", readId).limit(1);
    if (!row || !row[0]) return json({ ok: false, error: "read_not_found" }, 404);
    const extracted = (row[0].extracted ?? {}) as Record<string, unknown>;
    const norm = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    const corrected: string[] = [];
    for (const k of ["origen_texto", "destino_texto", "cliente_nombre", "cliente_telefono", "items_texto", "monto", "cobro_estado", "hora_pactada"]) {
      if (k in finalFields && norm(finalFields[k]) !== norm(extracted[k])) corrected.push(k);
    }
    await supabase.from("intake_vision_reads").update({
      final_fields: finalFields, fields_corrected: corrected, submitted_at: new Date().toISOString(),
    }).eq("id", readId);
    return json({ ok: true, fields_corrected: corrected });
  }

  // ── 1) resolver tenant por credencial (mismo esquema que merchant-intake) ──
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  const apiKey = ((req.headers.get("x-merchant-key") ?? "").trim() ||
    (typeof body.api_key === "string" ? body.api_key.trim() : "") || bearer).trim();
  const intakeSlug = typeof body.intake_slug === "string" ? body.intake_slug.trim().toLowerCase() : "";
  if (!apiKey && !intakeSlug) return json({ ok: false, error: "api_key_required" }, 401);

  let businessId: string | null = null;
  if (apiKey) {
    const hash = await sha256Hex(apiKey);
    const { data } = await supabase.from("merchant_integrations").select("business_id").eq("api_key_hash", hash).eq("activo", true).limit(1);
    if (data && data[0]) businessId = data[0].business_id as string;
  }
  if (!businessId && intakeSlug) {
    const { data: ali } = await supabase.from("intake_aliases").select("integration_id").eq("slug", intakeSlug).eq("is_active", true).limit(1);
    if (ali && ali[0]) {
      const { data: integ } = await supabase.from("merchant_integrations").select("business_id").eq("id", ali[0].integration_id as string).eq("activo", true).limit(1);
      if (integ && integ[0]) businessId = integ[0].business_id as string;
    }
  }
  if (!businessId) return json({ ok: false, error: "credential_invalid" }, 401);

  // ── 2) gate de sombra + contexto del tenant ──
  const { data: bizRows } = await supabase.from("business_config")
    .select("business_name, city, province, address, address_system, origins, intake_vision_enabled")
    .eq("id", businessId).limit(1);
  const biz = bizRows && bizRows[0];
  if (!biz) return json({ ok: false, error: "tenant_not_found" }, 404);
  if (!biz.intake_vision_enabled) return json({ ok: false, error: "vision_not_enabled" }, 403);

  // ── 3) entrada: imagen O texto pegado (misma edge, dos bocas) ──
  let imageB64 = String(body.image_base64 ?? "").trim();
  let mediaType = String(body.media_type ?? "").trim().toLowerCase();
  const textInput = String(body.text_input ?? "").trim();
  const dataUrl = /^data:([^;]+);base64,(.*)$/i.exec(imageB64);
  if (dataUrl) { if (!mediaType) mediaType = dataUrl[1].toLowerCase(); imageB64 = dataUrl[2]; }
  imageB64 = imageB64.replace(/\s+/g, "");

  if (!imageB64 && !textInput) return json({ ok: false, error: "image_or_text_required" }, 400);
  if (imageB64 && imageB64.length > MAX_B64_LEN) {
    return json({ ok: false, error: "image_too_large", detail: "Sacá la foto más liviana o recortala." }, 413);
  }
  if (textInput && textInput.length > MAX_TEXT_LEN) {
    return json({ ok: false, error: "text_too_long" }, 413);
  }
  if (imageB64) {
    if (!mediaType) mediaType = "image/jpeg";
    if (!ALLOWED_MEDIA.has(mediaType)) return json({ ok: false, error: "unsupported_media_type", detail: "Formatos: jpeg, png, gif, webp." }, 415);
  }
  const sourceKind = imageB64 ? "foto" : "texto";

  const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!anthropicKey) return json({ ok: false, error: "vision_not_configured" }, 503);

  // ── 4) cap mensual (patrón vespa-ask, scoping por edge_function) ──
  const monthStart = new Date();
  monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const { data: usageRows } = await supabase.from("vespa_api_usage").select("cost_usd")
    .eq("edge_function", "intake-vision").gte("called_at", monthStart.toISOString());
  const monthlyTotal = (usageRows ?? []).reduce((s: number, r: any) => s + Number(r.cost_usd ?? 0), 0);
  if (monthlyTotal >= MONTHLY_CAP_USD) {
    await supabase.from("vespa_api_usage").insert({
      edge_function: "intake-vision", model: MODEL, tokens_input: 0, tokens_output: 0, cost_usd: 0,
      error_message: `monthly_cap_reached: $${monthlyTotal.toFixed(4)}`,
    });
    return json({ ok: false, error: "monthly_cap_reached" }, 429);
  }

  // ── 5) Claude — visión o texto, structured output ──
  const anthropic = new Anthropic({ apiKey: anthropicKey });
  const userContent: any[] = imageB64
    ? [
        { type: "image", source: { type: "base64", media_type: mediaType, data: imageB64 } },
        { type: "text", text: "Desglosá el pedido de esta imagen y devolvé el JSON del schema." },
      ]
    : [
        { type: "text", text: `Desglosá el pedido de este texto pegado y devolvé el JSON del schema:\n\n${textInput}` },
      ];

  let response;
  try {
    response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      output_config: { effort: "low", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
      system: buildSystemPrompt(biz),
      messages: [{ role: "user", content: userContent }],
    } as any);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabase.from("vespa_api_usage").insert({
      edge_function: "intake-vision", model: MODEL, tokens_input: 0, tokens_output: 0, cost_usd: 0,
      error_message: `vision_api_failed: ${msg.slice(0, 250)}`,
    });
    return json({ ok: false, error: "vision_api_failed", detail: msg.slice(0, 300) }, 502);
  }

  const cost = calcCost((response as any).usage);
  const usage = (response as any).usage ?? {};

  // Telemetría SIEMPRE (también refusals/parse fails) — el cap cuenta todo lo gastado.
  const logUsage = (errorMessage: string | null) => supabase.from("vespa_api_usage").insert({
    edge_function: "intake-vision", model: MODEL,
    tokens_input: usage.input_tokens ?? 0, tokens_output: usage.output_tokens ?? 0,
    tokens_cache_creation: usage.cache_creation_input_tokens ?? 0, tokens_cache_read: usage.cache_read_input_tokens ?? 0,
    cost_usd: cost, error_message: errorMessage,
  });

  if ((response as any).stop_reason === "refusal") {
    await logUsage("refusal");
    return json({ ok: false, error: "vision_refused" }, 422);
  }

  const rawText = ((response as any).content ?? [])
    .filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim();

  let data: any;
  try {
    data = JSON.parse(rawText);
  } catch {
    await logUsage("json_parse_failed");
    return json({ ok: false, error: "json_parse_failed", raw_text_preview: rawText.slice(0, 300) }, 502);
  }

  await logUsage(null);

  if (data && data.es_pedido === false) {
    return json({ ok: false, error: "not_an_order", cost_usd: cost });
  }

  // Normalización defensiva.
  if (data && typeof data.cliente_telefono === "string") {
    data.cliente_telefono = data.cliente_telefono.replace(/[^0-9]/g, "") || null;
  }
  if (data && data.monto != null) {
    const n = Number(data.monto);
    data.monto = Number.isFinite(n) ? Math.round(n) : null;
  }
  if (data && typeof data.hora_pactada === "string") {
    const m = /^(\d{1,2}):(\d{2})$/.exec(data.hora_pactada.trim());
    data.hora_pactada = (m && Number(m[1]) <= 23 && Number(m[2]) <= 59)
      ? `${String(Number(m[1])).padStart(2, "0")}:${m[2]}` : null;
  }

  // ── 6) fila de sombra (la imagen NO se guarda — solo el texto extraído) ──
  const { data: readRow } = await supabase.from("intake_vision_reads").insert({
    business_id: businessId, source_kind: sourceKind, model: MODEL,
    extracted: data, confidence: data?.confianza_por_campo ?? null, cost_usd: cost,
  }).select("id").limit(1);
  const readId = readRow && readRow[0] ? readRow[0].id : null;

  return json({ ok: true, read_id: readId, data, cost_usd: cost, model: MODEL });
});
