// ============================================================================
// vespa-ask edge function v3 — Vespa v3 "triage + pregunta"
// ============================================================================
// ANTES (v1/v2): generaba una pregunta por CADA corrección → 350 preguntas en
// 3 semanas, la mayoría obvias. AHORA una sola llamada a Claude decide el
// destino de cada corrección (triage):
//
//   SILENT_CONFIRM → el caso calza con una lección existente: la refuerza
//                    (+0.05 conf, times_confirmed++) SIN molestar al encargado.
//   SILENT_LEARN   → patrón nuevo pero evidente del contexto: crea una lección
//                    nueva (conf 0.40) SIN preguntar.
//   ASK            → SOLO si (a) contradice una lección fuerte, (b) el pedido
//                    quedó sin zona y nada lo explica, (c) es una excepción que
//                    solo el encargado puede explicar, (d) skill 'routes': el
//                    cambio de prioridad de recorrido revela un criterio nuevo.
//   SKIP           → sin valor de aprendizaje (ajuste trivial, ida y vuelta).
//
// Guardas sin costo de API:
//   - Las correcciones automáticas con zona OK ya se filtran en SQL
//     (fn_vespa_ask_async) y nunca llegan acá.
//   - Dedupe por pedido: otra corrección del mismo pedido hace <15 min no
//     re-triagea (gate SQL).
//   - Si hay >= MAX_PENDING_QUESTIONS sin responder, ASK se degrada a acción
//     silenciosa (no spamear al encargado).
//
// Multi-ciudad: el contexto del negocio (nombre, ciudad, sistema de calles
// numeradas vs. con nombre) sale de business_config — nada hardcodeado.
//
// Model: claude-haiku-4-5 — DECISIÓN DE ARQUITECTURA: el triage corre ~25
// veces/día (clasificación con rúbrica explícita = tarea Haiku); en Opus 4.8
// costaría ~$25/mes y reventaría el cap de $8. El cerebro caro (vespa-resolve
// "ingeniera de tránsito" + vespa-learn mutación de lecciones) SÍ corre en
// claude-opus-4-8 porque es bajo volumen y alto valor.
// Structured output vía output_config.format · Cap mensual: $8 USD compartido.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@0.98.0";
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-haiku-4-5";
const MAX_OUTPUT_TOKENS = 1000;
const MONTHLY_CAP_USD = 8.0;
const MAX_PENDING_QUESTIONS = 5;

// Pricing Haiku 4.5 per 1M tokens (cache write 1.25x input, read 0.1x input)
const PRICE_INPUT = 1.00;
const PRICE_OUTPUT = 5.00;
const PRICE_CACHE_WRITE = 1.25;
const PRICE_CACHE_READ = 0.10;

function calcCost(usage: {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}): number {
  const cw = usage.cache_creation_input_tokens ?? 0;
  const cr = usage.cache_read_input_tokens ?? 0;
  return (
    (usage.input_tokens * PRICE_INPUT / 1_000_000) +
    (usage.output_tokens * PRICE_OUTPUT / 1_000_000) +
    (cw * PRICE_CACHE_WRITE / 1_000_000) +
    (cr * PRICE_CACHE_READ / 1_000_000)
  );
}

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function loadBusiness(supabase: any) {
  const { data } = await supabase
    .from("business_config")
    .select("id, business_name, address, city, province, country, timezone, address_system")
    .eq("slug", "7tres7")   // SCOPE 16-jul: el 2do tenant rompía el .limit(1) (contexto de negocio equivocado)
    .limit(1);
  return (data && data[0]) ?? null;
}

function addressSystemBlock(biz: any): string {
  const city = biz?.city ?? "la ciudad";
  if ((biz?.address_system ?? "named_streets") === "numbered_grid") {
    return `SISTEMA DE CALLES de ${city}: calles NUMERADAS en cuadrícula (ej. "Calle 18 N°737").
- Los puntos cardinales (Norte/Sur/Este/Oeste) indican el cuadrante de la ciudad; ignorarlos puede mandar una dirección al lado opuesto.
- "bis" indica una calle intermedia entre dos numeradas; suele confundir la ubicación automática.
- Errores típicos: altura pegada al número de calle ("44 N1615"), "entre X y Y" sin altura, palabras sueltas que confunden ("Num", "AVENIDA" como placeholder).`;
  }
  return `SISTEMA DE CALLES de ${city}: calles CON NOMBRE (ej. "Av. San Martín 1200").
- Errores típicos: ortografía del nombre, abreviaturas (Av./Avda., Gral.), nombres oficiales vs. los que usa la gente, homónimos en otras localidades.
- Las referencias locales (negocios, plazas, barrios) suelen valer más que el nombre exacto.`;
}

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    decision: {
      type: "string",
      enum: ["ASK", "SILENT_CONFIRM", "SILENT_LEARN", "SKIP"],
    },
    lesson_id: {
      type: ["string", "null"],
      description: "UUID exacto de la lección que el caso confirma, si decision=SILENT_CONFIRM. NULL en cualquier otro caso.",
    },
    new_lesson_summary: {
      type: ["string", "null"],
      description: "Texto de la nueva lección (1-2 oraciones, descriptivo, operativo, generalizable), si decision=SILENT_LEARN. NULL en cualquier otro caso.",
    },
    question_text: {
      type: ["string", "null"],
      description: "La pregunta para el encargado (máx 30 palabras, argentino rioplatense, concreta, sin saludo), si decision=ASK. NULL en cualquier otro caso.",
    },
    reasoning: {
      type: "string",
      description: "Por qué tomaste esta decisión. 1-2 oraciones, argentino, sin jerga técnica.",
    },
  },
  required: ["decision", "lesson_id", "new_lesson_summary", "question_text", "reasoning"],
  additionalProperties: false,
};

function buildSystemPrompt(
  biz: any,
  commandments: Array<{ priority: number; statement: string }>,
  lessons: Array<{ id: string; summary: string; confidence: number | string }>,
  askAllowed: boolean,
): string {
  const cmdsBlock = commandments.map((c) => `[priority ${c.priority}] ${c.statement}`).join("\n");
  const lessonsBlock = lessons.length
    ? lessons.map((l) => `[ID ${l.id} | conf ${Math.round(Number(l.confidence) * 100)}%] ${l.summary}`).join("\n")
    : "(no hay lecciones activas todavía)";
  const name = biz?.business_name ?? "el local";
  const city = biz?.city ?? "la ciudad";

  return `Sos Vespa, la agente inteligente de ${name} (${city}${biz?.province ? ", " + biz.province : ""}). Razonás como una ingeniera de tránsito y logística urbana: pensás en distancias, recorridos, horarios pico y conocimiento local. Aprendés de cómo el encargado opera el delivery — zonas, direcciones y prioridades de recorrido — para asistirlo cada vez mejor y molestarlo cada vez menos.

CONTEXTO DEL NEGOCIO:
- Local en ${biz?.address ?? "(dirección no configurada)"}, ${city}.
${addressSystemBlock(biz)}

MANDAMIENTOS (reglas que NUNCA contradecís):
${cmdsBlock}

LECCIONES ACTIVAS (con sus IDs para que las referencies):
${lessonsBlock}

TU TAREA — TRIAGE DE UNA CORRECCIÓN:
Llega un cambio operativo (corrección de zona/ubicación, o cambio de orden de recorrido). Decidí UNA de 4 acciones:

1. SILENT_CONFIRM — el caso calza claramente con una lección existente. No hay nada nuevo que preguntar: devolvé el lesson_id y listo. Esta es la acción más frecuente.
2. SILENT_LEARN — el caso revela un patrón nuevo pero el POR QUÉ es evidente del contexto (no hace falta preguntar). Redactá la lección en new_lesson_summary: descriptiva, operativa, generalizable (formato de dirección, tipo de situación), no atada a un solo cliente.
3. ASK — preguntale al encargado SOLO si se cumple alguna de estas condiciones:
   a. La corrección CONTRADICE una lección con confianza alta (≥70%) — entender el porqué vale la interrupción.
   b. El pedido quedó SIN zona y ni las lecciones ni el contexto explican cómo resolverlo.
   c. Es una excepción genuina: algo que SOLO el encargado puede saber (conocimiento local nuevo, cliente especial, decisión de negocio).
   d. Cambio de prioridad de recorrido (skill routes) que revela un criterio nuevo de prioridad (cliente que espera hace mucho, comida que se enfría, pasada lógica del recorrido) que NO se deduce del contexto.
4. SKIP — sin valor de aprendizaje: ajuste trivial, valor que vuelve al anterior, contexto insuficiente, duplicado de algo ya capturado.

REGLA DE ORO: el encargado está laburando, muchas veces en hora pico. Cada pregunta tiene costo real. Si dudás entre preguntar y no preguntar, NO preguntes: elegí SILENT_CONFIRM, SILENT_LEARN o SKIP. Preferí aprender solo antes que interrumpir.${askAllowed ? "" : "\n\nATENCIÓN: ahora mismo hay demasiadas preguntas sin responder. ASK NO está disponible — elegí una acción silenciosa."}

SI decision=ASK, la pregunta debe ser:
- Español argentino RIOPLATENSE (vos, no tú/usted). Tono de WhatsApp entre socios, no formal ni robótico.
- Máximo 30 palabras. Concreta: mencioná el caso (dirección, zona, pedido). Sin saludo, sin preámbulo.
- Útil para aprender (no "¿por qué?" pelado).

LENGUAJE NATURAL en question_text y reasoning:
- PROHIBIDO: 'delivery_zone_id', 'geocoding', 'haversine', 'coords', 'UUID', 'lat/lng', 'fallback', 'override', 'edge case'.
- Usá: 'zona', 'dirección', 'ubicación', 'el punto en el mapa', 'el lugar', 'cliente', 'pedido', 'recorrido'.
En new_lesson_summary podés usar terminología técnica si la lección la necesita (la lee Vespa, no el encargado).

FORMATO: devolvé EXCLUSIVAMENTE el objeto JSON del schema declarado. Sin Markdown, sin texto fuera del JSON.`;
}

function buildUserPrompt(correction: any, orderNow: any, pendingCount: number, biz: any): string {
  const ctx = correction.context || {};
  const lines: string[] = [];

  // Hora actual (va en el user prompt, no en el system, para no romper el cache)
  try {
    const tz = biz?.timezone || "America/Argentina/Buenos_Aires";
    const s = new Intl.DateTimeFormat("es-AR", { timeZone: tz, weekday: "long", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    lines.push(`AHORA: ${s}.`);
  } catch { /* sin hora */ }

  lines.push(`PREGUNTAS SIN RESPONDER ACUMULADAS: ${pendingCount}.`);
  lines.push("");
  lines.push(`CORRECCIÓN DETECTADA (skill: ${correction.skill_type}):`);

  if (ctx.order_number) {
    lines.push(`- Pedido #${ctx.order_number}`);
  } else {
    lines.push(`- Entity ID ${String(correction.entity_id).slice(0, 8)} (tipo ${correction.entity_type})`);
  }
  if (ctx.delivery_address) lines.push(`- Dirección: "${ctx.delivery_address}"`);
  if (ctx.address_notes && String(ctx.address_notes).trim().length > 0) {
    lines.push(`- Notas del cliente sobre la dirección: ${ctx.address_notes}`);
  }
  const hour = ctx.hora_pedido_art ?? ctx.hour_art;
  if (hour != null) lines.push(`- Hora del pedido: ${hour}h`);
  if (ctx.day_of_week_art != null) {
    const days = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
    lines.push(`- Día: ${days[Number(ctx.day_of_week_art)] ?? `día ${ctx.day_of_week_art}`}`);
  }
  if (ctx.total != null) lines.push(`- Total del pedido: $${ctx.total}`);
  lines.push(`- Campo cambiado: ${correction.field_name}`);

  if (correction.skill_type === "routes") {
    if (ctx.driver_name) lines.push(`- Cadete: ${ctx.driver_name}`);
    if (ctx.old_position != null && ctx.new_position != null) {
      lines.push(`- Posición en el recorrido: ${ctx.old_position} → ${ctx.new_position}`);
    }
    if (ctx.driver_active_orders != null) {
      lines.push(`- Pedidos activos de ese cadete en este momento: ${ctx.driver_active_orders}`);
    }
  } else if (ctx.old_zone_radius != null && ctx.new_zone_radius != null) {
    lines.push(`- Cambio: zona de ${ctx.old_zone_radius}m → ${ctx.new_zone_radius}m de radio`);
  } else {
    lines.push(`- Valor anterior: ${JSON.stringify(correction.old_value)}`);
    lines.push(`- Valor nuevo: ${JSON.stringify(correction.new_value)}`);
  }

  const byName = correction.staff?.name ?? (correction.corrected_by ? "encargado (sin nombre)" : "sistema (automático)");
  lines.push(`- Cambio realizado por: ${byName}`);

  if (orderNow) {
    lines.push(`- Estado actual del pedido: ${orderNow.delivery_zone_id ? "tiene zona asignada" : "SIN ZONA asignada"}${orderNow.status ? `, status ${orderNow.status}` : ""}`);
  }

  lines.push("");
  lines.push("Hacé el triage: ¿SILENT_CONFIRM, SILENT_LEARN, ASK o SKIP? Devolvé el JSON.");

  return lines.join("\n");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return jsonRes({ error: "Method not allowed" }, 405);

  let body: { correction_id?: string };
  try {
    body = await req.json();
  } catch {
    return jsonRes({ error: "Body inválido" }, 400);
  }
  if (!body.correction_id) return jsonRes({ error: "correction_id requerido" }, 400);

  const isDryRun = req.headers.get("x-debug-dry-run") === "true";
  const forceReprocess = req.headers.get("x-debug-force") === "true";

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Cap mensual
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const { data: usageRows } = await supabase.from("vespa_api_usage").select("cost_usd").gte("called_at", monthStart);
  const monthlyTotal = (usageRows ?? []).reduce((s, r) => s + Number(r.cost_usd ?? 0), 0);
  if (monthlyTotal >= MONTHLY_CAP_USD) {
    await supabase.from("vespa_api_usage").insert({
      edge_function: "vespa-ask",
      model: MODEL,
      cost_usd: 0,
      related_correction_id: body.correction_id,
      error_message: `monthly_cap_reached: $${monthlyTotal.toFixed(4)}`,
    });
    return jsonRes({ error: "monthly_cap_reached", current_cost_usd: monthlyTotal, cap_usd: MONTHLY_CAP_USD }, 429);
  }

  // Corrección
  const { data: correction, error: cErr } = await supabase
    .from("vespa_corrections")
    .select("id, skill_type, entity_type, entity_id, field_name, old_value, new_value, corrected_by, context, processed, staff:corrected_by(name)")
    .eq("id", body.correction_id)
    .maybeSingle();
  if (cErr || !correction) {
    return jsonRes({ error: "correction_id not found", details: cErr?.message }, 404);
  }
  if (correction.processed && !forceReprocess) {
    return jsonRes({ skipped: "already_processed" });
  }

  if (isDryRun) {
    return jsonRes({
      dry_run: true,
      correction_summary: { id: correction.id, skill_type: correction.skill_type, field_name: correction.field_name, processed: correction.processed },
      monthly_total_usd: monthlyTotal,
      message: "dry-run: skipping Claude call",
    });
  }

  // Contexto: negocio, mandamientos, lecciones del skill, estado del pedido, backlog de preguntas
  const biz = await loadBusiness(supabase);

  const { data: commandments } = await supabase
    .from("vespa_commandments")
    .select("priority, statement, directive_type")
    .eq("is_active", true)
    .order("priority", { ascending: false });

  let lessonsQuery = supabase
    .from("vespa_lessons")
    .select("id, summary, confidence, times_confirmed, times_contradicted, source_correction_ids")
    .eq("is_active", true)
    .eq("skill_type", correction.skill_type)
    .order("confidence", { ascending: false });
  if (biz?.id) lessonsQuery = lessonsQuery.or(`merchant_id.is.null,merchant_id.eq.${biz.id}`);
  const { data: lessons } = await lessonsQuery;
  const lessonsArr = lessons ?? [];

  let orderNow: any = null;
  if (correction.entity_type === "order") {
    const { data: o } = await supabase
      .from("orders")
      .select("id, delivery_zone_id, status")
      .eq("id", correction.entity_id)
      .maybeSingle();
    orderNow = o ?? null;
  }

  const { count: pendingCount } = await supabase
    .from("vespa_questions")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  const askAllowed = (pendingCount ?? 0) < MAX_PENDING_QUESTIONS;

  const systemPrompt = buildSystemPrompt(biz, commandments ?? [], lessonsArr, askAllowed);
  const userPrompt = buildUserPrompt(correction, orderNow, pendingCount ?? 0, biz);

  const anthropic = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY")! });

  let response;
  try {
    response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      thinking: { type: "disabled" },
      output_config: {
        format: { type: "json_schema", schema: OUTPUT_SCHEMA },
      },
      system: [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: userPrompt }],
    } as any);
  } catch (e) {
    const errMsg = e instanceof Error ? e.message : String(e);
    await supabase.from("vespa_api_usage").insert({
      edge_function: "vespa-ask",
      model: MODEL,
      cost_usd: 0,
      related_correction_id: body.correction_id,
      error_message: errMsg.slice(0, 500),
    });
    return jsonRes({ error: "claude_api_failed", details: errMsg }, 500);
  }

  const rawText = response.content
    .filter((b: any) => b.type === "text")
    .map((b: any) => b.text)
    .join("")
    .trim();
  const cost = calcCost(response.usage);

  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch (e) {
    await supabase.from("vespa_api_usage").insert({
      edge_function: "vespa-ask",
      model: MODEL,
      tokens_input: response.usage.input_tokens,
      tokens_output: response.usage.output_tokens,
      cost_usd: cost,
      related_correction_id: body.correction_id,
      error_message: "json_parse_failed",
      error_details: { raw_text: rawText.slice(0, 1500), parse_error: String(e) },
    });
    return jsonRes({ error: "json_parse_failed", raw_text_preview: rawText.slice(0, 300) }, 500);
  }

  let { decision, lesson_id, new_lesson_summary, question_text, reasoning } = parsed;

  // Validaciones + degradaciones defensivas (nunca 500 por una decisión inválida: degradar a SKIP)
  if (!["ASK", "SILENT_CONFIRM", "SILENT_LEARN", "SKIP"].includes(decision)) decision = "SKIP";
  if (decision === "SILENT_CONFIRM" && !lessonsArr.find((l: any) => l.id === lesson_id)) {
    decision = new_lesson_summary ? "SILENT_LEARN" : "SKIP";
  }
  if (decision === "SILENT_LEARN" && (!new_lesson_summary || !String(new_lesson_summary).trim())) decision = "SKIP";
  if (decision === "ASK" && (!question_text || !String(question_text).trim())) decision = "SKIP";
  let triageAction = decision;
  if (decision === "ASK" && !askAllowed) {
    // backlog lleno: no spamear — degradar
    decision = new_lesson_summary ? "SILENT_LEARN" : "SKIP";
    triageAction = "ASK_SUPPRESSED";
  }

  let applied: any = { decision: triageAction };
  let questionId: string | null = null;

  if (decision === "SILENT_CONFIRM") {
    const current: any = lessonsArr.find((l: any) => l.id === lesson_id)!;
    const newConfidence = Math.min(Number(current.confidence) + 0.05, 0.95);
    const newSources = Array.from(new Set([...(current.source_correction_ids ?? []), correction.id]));
    await supabase
      .from("vespa_lessons")
      .update({
        times_confirmed: current.times_confirmed + 1,
        confidence: newConfidence,
        source_correction_ids: newSources,
        updated_at: new Date().toISOString(),
      })
      .eq("id", lesson_id);
    applied = { ...applied, lesson_id, new_confidence: newConfidence, previous_confidence: Number(current.confidence) };
  } else if (decision === "SILENT_LEARN") {
    const { data: newLesson, error: lErr } = await supabase
      .from("vespa_lessons")
      .insert({
        merchant_id: correction.merchant_id ?? null,
        skill_type: correction.skill_type,
        summary: String(new_lesson_summary).trim(),
        confidence: 0.40,
        source_correction_ids: [correction.id],
        is_active: true,
      })
      .select("id")
      .single();
    // fix/vespa-lessons (8-oct): antes el error se tragaba — el CHECK de
    // vespa_lessons.skill_type (zones|routes, mig 59) rechazaba toda lección
    // 'geocode' y la corrección quedaba igual marcada SILENT_LEARN. Ahora es
    // RUIDOSO: log en vespa_api_usage + 500 y la corrección NO se marca procesada.
    if (lErr || !newLesson) {
      await supabase.from("vespa_api_usage").insert({
        edge_function: "vespa-ask",
        model: MODEL,
        cost_usd: cost,
        related_correction_id: correction.id,
        error_message: `insert_lesson_failed: ${lErr?.message ?? "sin fila"}`.slice(0, 500),
      });
      return jsonRes({ error: "insert_lesson_failed", details: lErr?.message }, 500);
    }
    applied = { ...applied, lesson_id: newLesson?.id, new_confidence: 0.40, created: true };
  } else if (decision === "ASK") {
    const { data: question, error: qErr } = await supabase
      .from("vespa_questions")
      .insert({
        skill_type: correction.skill_type,
        related_correction_id: correction.id,
        // Expediente (mig 136): la pregunta viaja con su pedido y su contexto —
        // nunca más pregunta pelada. merchant_id cierra la deuda multi-tenant.
        merchant_id: correction.merchant_id ?? null,
        order_id: correction.entity_type === "order" ? correction.entity_id : null,
        context: {
          ...(correction.context ?? {}),
          old_value: correction.old_value ?? null,
          new_value: correction.new_value ?? null,
        },
        question_text: String(question_text).trim(),
        status: "pending",
      })
      .select("id")
      .single();
    if (qErr) return jsonRes({ error: "insert_question_failed", details: qErr.message }, 500);
    questionId = question.id;
    applied = { ...applied, question_id: questionId, question_text: String(question_text).trim() };
  }

  // Marcar la corrección como procesada + auditoría del triage
  await supabase
    .from("vespa_corrections")
    .update({
      processed: true,
      triage_action: triageAction,
      triage_reasoning: String(reasoning ?? "").slice(0, 500),
    })
    .eq("id", correction.id);

  // Log usage
  await supabase.from("vespa_api_usage").insert({
    edge_function: "vespa-ask",
    model: MODEL,
    tokens_input: response.usage.input_tokens,
    tokens_output: response.usage.output_tokens,
    tokens_cache_creation: response.usage.cache_creation_input_tokens ?? 0,
    tokens_cache_read: response.usage.cache_read_input_tokens ?? 0,
    cost_usd: cost,
    related_correction_id: correction.id,
    related_question_id: questionId,
  });

  return jsonRes({
    ...applied,
    reasoning,
    tokens: {
      input: response.usage.input_tokens,
      output: response.usage.output_tokens,
      cache_creation: response.usage.cache_creation_input_tokens ?? 0,
      cache_read: response.usage.cache_read_input_tokens ?? 0,
    },
    cost_usd: cost,
  });
});
