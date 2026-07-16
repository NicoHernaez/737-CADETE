// ============================================================================
// vespa-learn edge function v3 — consolidación de aprendizaje
// ============================================================================
// Recibe POST { question_id } cuando una pregunta de Vespa es respondida.
// Clasifica la respuesta en una de 4 categorías y muta vespa_lessons:
//   - CONFIRMS_EXISTING_LESSON: +1 confirmed, +0.10 confidence (cap 0.95)
//   - CONTRADICTS_EXISTING_LESSON: +1 contradicted, -0.20 confidence
//       (floor 0.10; desactiva lesson si toca floor)
//   - REFINES_EXISTING_LESSON (nuevo v3): la respuesta mejora/generaliza una
//       lección existente → se REESCRIBE su summary en lugar de crear una casi
//       duplicada. +1 confirmed, +0.05 confidence (cap 0.95).
//   - NEW_PATTERN: INSERT nueva lesson con confidence=0.50
//
// v3 sobre v2:
//   - Model claude-opus-4-8 · adaptive thinking · effort medium.
//   - Acción REFINES para frenar la acumulación de lecciones casi iguales
//     (ej. 3 variantes de "Calle X NNNN compacto").
//   - Contexto del negocio desde business_config (multi-ciudad).
//
// Tirada por trigger SQL trg_vespa_learn_on_question_answered via pg_net async.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@0.98.0";
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-4-8";
const MAX_OUTPUT_TOKENS = 3000; // adaptive thinking cuenta contra max_tokens
const EFFORT = "medium";
const MONTHLY_CAP_USD = 8.0;

// Pricing Opus 4.8 per 1M tokens (cache write 1.25x input, read 0.1x input)
const PRICE_INPUT = 5.00;
const PRICE_OUTPUT = 25.00;
const PRICE_CACHE_WRITE = 6.25;
const PRICE_CACHE_READ = 0.50;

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
    return `SISTEMA DE CALLES de ${city}: calles NUMERADAS en cuadrícula (ej. "Calle 18 N°737"). Los puntos cardinales indican cuadrante, "bis" indica calles intermedias.`;
  }
  return `SISTEMA DE CALLES de ${city}: calles CON NOMBRE (ej. "Av. San Martín 1200").`;
}

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    action: {
      type: "string",
      enum: ["CONFIRMS_EXISTING_LESSON", "CONTRADICTS_EXISTING_LESSON", "REFINES_EXISTING_LESSON", "NEW_PATTERN"],
    },
    lesson_id: {
      type: ["string", "null"],
      description: "UUID de la lección existente si action es CONFIRMS, CONTRADICTS o REFINES. NULL si NEW_PATTERN.",
    },
    summary_text: {
      type: ["string", "null"],
      description: "Texto de la lección (1-2 oraciones, descriptivo, operativo). Requerido si action es REFINES (summary reescrito de la lección existente, integrando lo nuevo) o NEW_PATTERN (lección nueva). NULL en otros casos.",
    },
    reasoning: {
      type: "string",
      description: "Justificación breve (1-2 oraciones) en argentino rioplatense sin jerga técnica.",
    },
  },
  required: ["action", "lesson_id", "summary_text", "reasoning"],
  additionalProperties: false,
};

function buildSystemPrompt(
  biz: any,
  commandments: Array<{ priority: number; statement: string; directive_type: string }>,
  lessons: Array<{ id: string; summary: string; confidence: number | string; times_confirmed: number; times_contradicted: number }>,
): string {
  const cmdsBlock = commandments
    .map((c) => `[priority ${c.priority}] ${c.statement}`)
    .join("\n");
  const lessonsBlock = lessons.length
    ? lessons
        .map((l) => `[ID ${l.id} | conf ${Math.round(Number(l.confidence) * 100)}%] ${l.summary}`)
        .join("\n")
    : "(no hay lecciones activas todavia)";
  const name = biz?.business_name ?? "el local";
  const city = biz?.city ?? "la ciudad";

  return `Sos Vespa, la agente inteligente de ${name} (${city}${biz?.province ? ", " + biz.province : ""}). Tu rol es entender cómo el encargado toma decisiones operativas — zonas de entrega, direcciones y prioridades de recorrido — para aprender de él y asistirlo cada vez mejor.

CONTEXTO DEL NEGOCIO:
- Local en ${biz?.address ?? "(dirección no configurada)"}, ${city}.
${addressSystemBlock(biz)}

MANDAMIENTOS (reglas inmutables que NUNCA contradecís):
${cmdsBlock}

LECCIONES ACTIVAS DEL SKILL (con sus IDs para que las referencies):
${lessonsBlock}

DIALECTO Y TONO:
- Español argentino RIOPLATENSE (vos, no usted ni tú). Tono conversacional.
- Palabras a EVITAR: 'tío', 'guay', 'ordenador', 'móvil' (usar 'celular'), 'coche' (usar 'auto').

LENGUAJE NATURAL (NO técnico) en 'reasoning':
- NO usar: 'delivery_zone_id', 'geocoding', 'haversine', 'coords', 'UUID', 'edge case', 'fallback', 'lat/lng', 'override'. Reemplazá:
  - 'geocoding' → 'reconocer la dirección'
  - 'haversine' → 'medir distancia'
  - 'coords' → 'ubicación'
  - 'lat/lng' → 'el punto en el mapa'
  - 'fallback' → 'alternativa'
En 'summary_text' podés usar terminología técnica si la lección la requiere (la lee Vespa, no el encargado).

TU TAREA:
Recibís (1) una corrección que el encargado hizo, (2) la pregunta que Vespa le hizo, y (3) la respuesta del encargado. CONSOLIDÁ EL APRENDIZAJE clasificando la respuesta en UNA de 4 categorías:

1. CONFIRMS_EXISTING_LESSON
   - La respuesta confirma una lección tal como está escrita. lesson_id con el UUID exacto. summary_text: null.

2. CONTRADICTS_EXISTING_LESSON
   - La respuesta contradice una lección existente. lesson_id con el UUID. summary_text: null.

3. REFINES_EXISTING_LESSON
   - La respuesta agrega matiz, generaliza o corrige PARCIALMENTE una lección existente (el patrón es el mismo, pero ahora lo entendés mejor). lesson_id con el UUID y summary_text con el summary REESCRITO completo (integra lo viejo + lo nuevo, 1-2 oraciones). USÁ ESTA ACCIÓN en vez de NEW_PATTERN cuando el patrón nuevo se superpone con una lección existente — el objetivo es tener pocas lecciones buenas, no muchas parecidas.

4. NEW_PATTERN
   - Patrón genuinamente nuevo que no se superpone con ninguna lección. lesson_id: null. summary_text con la lección nueva (descriptiva, operativa, generalizable — formato de dirección o tipo de situación, no un cliente puntual).

REGLAS:
- Una sola categoría por respuesta.
- Si el patrón se superpone con una lección existente, preferí REFINES antes que NEW_PATTERN.
- Solo CONFIRMS/CONTRADICTS si la respuesta valida o refuta la lección TAL CUAL está escrita.
- Redactá las lecciones de forma que sirvan en cualquier ciudad cuando el patrón no dependa de esta (ej. "negocios conocidos sin altura" aplica en todos lados; "el cuadrante Norte" es local).

FORMATO: devolvé EXCLUSIVAMENTE el objeto JSON del schema declarado. Sin Markdown, sin texto fuera del JSON.`;
}

function buildUserPrompt(
  correction: any,
  question: any,
  lessons: Array<{ id: string; summary: string; confidence: number | string }>,
): string {
  const ctx = correction.context || {};
  const lines: string[] = ["CORRECCION ORIGINAL:"];

  if (ctx.order_number) {
    lines.push(`- Pedido #${ctx.order_number}${ctx.customer_id ? `, customer_id ${String(ctx.customer_id).slice(0, 8)}` : ""}`);
  } else {
    lines.push(`- Entity ID ${String(correction.entity_id).slice(0, 8)} (tipo ${correction.entity_type})`);
  }
  if (ctx.delivery_address) lines.push(`- Direccion: "${ctx.delivery_address}"`);
  if (ctx.address_notes && String(ctx.address_notes).trim().length > 0) {
    lines.push(`- Notas del cliente sobre la direccion: ${ctx.address_notes}`);
  }
  const hour = ctx.hora_pedido_art ?? ctx.hour_art;
  if (hour != null) lines.push(`- Hora del pedido: ${hour}h (ART)`);
  if (ctx.dia_semana) {
    lines.push(`- Dia: ${ctx.dia_semana}`);
  } else if (ctx.day_of_week_art != null) {
    const days = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
    lines.push(`- Dia: ${days[Number(ctx.day_of_week_art)] ?? `dia ${ctx.day_of_week_art}`}`);
  }
  if (ctx.total != null) lines.push(`- Total del pedido: $${ctx.total}`);
  lines.push(`- Campo cambiado: ${correction.field_name}`);
  if (correction.skill_type === "routes") {
    if (ctx.driver_name) lines.push(`- Cadete: ${ctx.driver_name}`);
    if (ctx.old_position != null && ctx.new_position != null) {
      lines.push(`- Posicion en el recorrido: ${ctx.old_position} → ${ctx.new_position}`);
    }
  } else if (ctx.old_zone_radius != null && ctx.new_zone_radius != null) {
    lines.push(`- Cambio: Zona radius ${ctx.old_zone_radius}m → ${ctx.new_zone_radius}m`);
  } else {
    lines.push(`- Valor anterior: ${JSON.stringify(correction.old_value)}`);
    lines.push(`- Valor nuevo: ${JSON.stringify(correction.new_value)}`);
  }

  lines.push("");
  lines.push("PREGUNTA QUE VESPA HIZO:");
  lines.push(question.question_text);
  lines.push("");
  lines.push("RESPUESTA DEL ENCARGADO:");
  lines.push(question.answer_text);
  lines.push("");
  lines.push("LECCIONES ACTIVAS (las mismas del system prompt, repetidas para acceso directo):");
  if (lessons.length === 0) {
    lines.push("- (ninguna leccion activa todavia: usa NEW_PATTERN)");
  } else {
    lessons.forEach((l) => {
      lines.push(`- ID ${l.id} | conf ${Math.round(Number(l.confidence) * 100)}% | ${l.summary}`);
    });
  }
  lines.push("");
  lines.push("Clasifica la respuesta del encargado y devolve el JSON correspondiente.");

  return lines.join("\n");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return jsonRes({ error: "Method not allowed" }, 405);
  }

  let body: { question_id?: string };
  try {
    body = await req.json();
  } catch {
    return jsonRes({ error: "Body invalido" }, 400);
  }
  if (!body.question_id) {
    return jsonRes({ error: "question_id requerido" }, 400);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Cap mensual
  const monthStart = new Date(Date.UTC(
    new Date().getUTCFullYear(),
    new Date().getUTCMonth(),
    1,
  )).toISOString();
  const { data: usageRows } = await supabase
    .from("vespa_api_usage")
    .select("cost_usd")
    .gte("called_at", monthStart);
  const monthlyTotal = (usageRows ?? []).reduce((s, r) => s + Number(r.cost_usd ?? 0), 0);
  if (monthlyTotal >= MONTHLY_CAP_USD) {
    await supabase.from("vespa_api_usage").insert({
      edge_function: "vespa-learn",
      model: MODEL,
      cost_usd: 0,
      related_question_id: body.question_id,
      error_message: `monthly_cap_reached: $${monthlyTotal.toFixed(4)}`,
    });
    return jsonRes({ error: "monthly_cap_reached", current_cost_usd: monthlyTotal, cap_usd: MONTHLY_CAP_USD }, 429);
  }

  // Fetch question
  const { data: question, error: qErr } = await supabase
    .from("vespa_questions")
    .select("id, skill_type, related_correction_id, question_text, answer_text, status, learn_processed_at")
    .eq("id", body.question_id)
    .maybeSingle();
  if (qErr || !question) {
    return jsonRes({ error: "question_id not found", details: qErr?.message }, 404);
  }
  if (question.status !== "answered") {
    return jsonRes({ error: "question_not_answered", current_status: question.status }, 400);
  }
  if (!question.answer_text || question.answer_text.trim().length === 0) {
    return jsonRes({ error: "no_answer_text" }, 400);
  }
  if (!question.related_correction_id) {
    return jsonRes({ error: "no_correction" }, 400);
  }
  if (question.learn_processed_at) {
    return jsonRes({ error: "already_processed", processed_at: question.learn_processed_at }, 409);
  }

  // Fetch correction
  const { data: correction, error: cErr } = await supabase
    .from("vespa_corrections")
    .select("id, skill_type, entity_type, entity_id, field_name, old_value, new_value, corrected_by, context, staff:corrected_by(name)")
    .eq("id", question.related_correction_id)
    .maybeSingle();
  if (cErr || !correction) {
    return jsonRes({ error: "correction_not_found", details: cErr?.message }, 500);
  }

  const biz = await loadBusiness(supabase);

  // Fetch active lessons (del skill de la pregunta)
  let lessonsQuery = supabase
    .from("vespa_lessons")
    .select("id, summary, confidence, times_confirmed, times_contradicted, source_correction_ids")
    .eq("is_active", true)
    .eq("skill_type", question.skill_type)
    .order("confidence", { ascending: false });
  if (biz?.id) lessonsQuery = lessonsQuery.or(`merchant_id.is.null,merchant_id.eq.${biz.id}`);
  const { data: lessons } = await lessonsQuery;

  // Fetch active commandments
  const { data: commandments } = await supabase
    .from("vespa_commandments")
    .select("priority, statement, directive_type")
    .eq("is_active", true)
    .order("priority", { ascending: false });

  const systemPrompt = buildSystemPrompt(biz, commandments ?? [], lessons ?? []);
  const userPrompt = buildUserPrompt(correction, question, lessons ?? []);

  const anthropic = new Anthropic({
    apiKey: Deno.env.get("ANTHROPIC_API_KEY")!,
  });

  let response;
  try {
    response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      thinking: { type: "adaptive" },
      output_config: {
        effort: EFFORT,
        format: { type: "json_schema", schema: OUTPUT_SCHEMA },
      },
      system: [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: userPrompt }],
    } as any);
  } catch (e) {
    const errMsg = e instanceof Error ? e.message : String(e);
    await supabase.from("vespa_api_usage").insert({
      edge_function: "vespa-learn",
      model: MODEL,
      cost_usd: 0,
      related_question_id: body.question_id,
      related_correction_id: question.related_correction_id,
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
      edge_function: "vespa-learn",
      model: MODEL,
      tokens_input: response.usage.input_tokens,
      tokens_output: response.usage.output_tokens,
      tokens_cache_creation: response.usage.cache_creation_input_tokens ?? 0,
      tokens_cache_read: response.usage.cache_read_input_tokens ?? 0,
      cost_usd: cost,
      related_question_id: body.question_id,
      related_correction_id: question.related_correction_id,
      error_message: "json_parse_failed",
      error_details: { raw_text: rawText.slice(0, 1500), parse_error: String(e) },
    });
    return jsonRes({ error: "json_parse_failed", raw_text_preview: rawText.slice(0, 300) }, 500);
  }

  const { action, lesson_id, summary_text, reasoning } = parsed;
  const VALID_ACTIONS = ["CONFIRMS_EXISTING_LESSON", "CONTRADICTS_EXISTING_LESSON", "REFINES_EXISTING_LESSON", "NEW_PATTERN"];
  if (!VALID_ACTIONS.includes(action)) {
    await supabase.from("vespa_api_usage").insert({
      edge_function: "vespa-learn",
      model: MODEL,
      tokens_input: response.usage.input_tokens,
      tokens_output: response.usage.output_tokens,
      cost_usd: cost,
      related_question_id: body.question_id,
      related_correction_id: question.related_correction_id,
      error_message: "invalid_action",
      error_details: { parsed },
    });
    return jsonRes({ error: "invalid_action", parsed }, 500);
  }

  const needsLessonId = action !== "NEW_PATTERN";
  const needsSummary = action === "NEW_PATTERN" || action === "REFINES_EXISTING_LESSON";

  if (needsLessonId) {
    if (!lesson_id) {
      await supabase.from("vespa_api_usage").insert({
        edge_function: "vespa-learn",
        model: MODEL,
        tokens_input: response.usage.input_tokens,
        tokens_output: response.usage.output_tokens,
        cost_usd: cost,
        related_question_id: body.question_id,
        related_correction_id: question.related_correction_id,
        error_message: "missing_lesson_id_for_existing_action",
        error_details: { parsed },
      });
      return jsonRes({ error: "missing_lesson_id", parsed }, 500);
    }
    const found = (lessons ?? []).find((l: any) => l.id === lesson_id);
    if (!found) {
      await supabase.from("vespa_api_usage").insert({
        edge_function: "vespa-learn",
        model: MODEL,
        tokens_input: response.usage.input_tokens,
        tokens_output: response.usage.output_tokens,
        cost_usd: cost,
        related_question_id: body.question_id,
        related_correction_id: question.related_correction_id,
        error_message: "lesson_id_not_in_active_set",
        error_details: { parsed, available_ids: (lessons ?? []).map((l: any) => l.id) },
      });
      return jsonRes({ error: "lesson_id_not_in_active_set", lesson_id, parsed }, 500);
    }
  }

  if (needsSummary && (!summary_text || String(summary_text).trim().length === 0)) {
    await supabase.from("vespa_api_usage").insert({
      edge_function: "vespa-learn",
      model: MODEL,
      tokens_input: response.usage.input_tokens,
      tokens_output: response.usage.output_tokens,
      cost_usd: cost,
      related_question_id: body.question_id,
      related_correction_id: question.related_correction_id,
      error_message: "missing_summary_text",
      error_details: { parsed },
    });
    return jsonRes({ error: "missing_summary_text", parsed }, 500);
  }

  let actionResult: any = { action };
  if (action === "CONFIRMS_EXISTING_LESSON") {
    const current = (lessons ?? []).find((l: any) => l.id === lesson_id)!;
    const newConfidence = Math.min(Number(current.confidence) + 0.10, 0.95);
    const newSources = Array.from(new Set([...(current.source_correction_ids ?? []), question.related_correction_id]));
    await supabase
      .from("vespa_lessons")
      .update({
        times_confirmed: current.times_confirmed + 1,
        confidence: newConfidence,
        source_correction_ids: newSources,
        updated_at: new Date().toISOString(),
      })
      .eq("id", lesson_id);
    actionResult = { action, lesson_id, new_confidence: newConfidence, previous_confidence: Number(current.confidence) };
  } else if (action === "CONTRADICTS_EXISTING_LESSON") {
    const current = (lessons ?? []).find((l: any) => l.id === lesson_id)!;
    const newConfidence = Math.max(Number(current.confidence) - 0.20, 0.10);
    const shouldDeactivate = newConfidence <= 0.10;
    const newSources = Array.from(new Set([...(current.source_correction_ids ?? []), question.related_correction_id]));
    await supabase
      .from("vespa_lessons")
      .update({
        times_contradicted: current.times_contradicted + 1,
        confidence: newConfidence,
        is_active: !shouldDeactivate,
        source_correction_ids: newSources,
        updated_at: new Date().toISOString(),
      })
      .eq("id", lesson_id);
    actionResult = { action, lesson_id, new_confidence: newConfidence, previous_confidence: Number(current.confidence), deactivated: shouldDeactivate };
  } else if (action === "REFINES_EXISTING_LESSON") {
    const current = (lessons ?? []).find((l: any) => l.id === lesson_id)!;
    const newConfidence = Math.min(Number(current.confidence) + 0.05, 0.95);
    const newSources = Array.from(new Set([...(current.source_correction_ids ?? []), question.related_correction_id]));
    await supabase
      .from("vespa_lessons")
      .update({
        summary: String(summary_text).trim(),
        times_confirmed: current.times_confirmed + 1,
        confidence: newConfidence,
        source_correction_ids: newSources,
        updated_at: new Date().toISOString(),
      })
      .eq("id", lesson_id);
    actionResult = { action, lesson_id, new_confidence: newConfidence, previous_confidence: Number(current.confidence), refined: true, summary: String(summary_text).trim() };
  } else if (action === "NEW_PATTERN") {
    const { data: newLesson } = await supabase
      .from("vespa_lessons")
      .insert({
        skill_type: question.skill_type,
        summary: String(summary_text).trim(),
        confidence: 0.50,
        source_correction_ids: [question.related_correction_id],
        is_active: true,
      })
      .select()
      .single();
    actionResult = { action, lesson_id: newLesson?.id, new_confidence: 0.50, created: true, summary: String(summary_text).trim() };
  }

  // Mark question as learn-processed
  await supabase
    .from("vespa_questions")
    .update({ learn_processed_at: new Date().toISOString() })
    .eq("id", body.question_id);

  // Log usage
  await supabase.from("vespa_api_usage").insert({
    edge_function: "vespa-learn",
    model: MODEL,
    tokens_input: response.usage.input_tokens,
    tokens_output: response.usage.output_tokens,
    tokens_cache_creation: response.usage.cache_creation_input_tokens ?? 0,
    tokens_cache_read: response.usage.cache_read_input_tokens ?? 0,
    cost_usd: cost,
    related_question_id: body.question_id,
    related_correction_id: question.related_correction_id,
  });

  return jsonRes({
    ...actionResult,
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
