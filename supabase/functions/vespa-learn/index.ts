// ============================================================================
// vespa-learn edge function v2 — Sprint 4 Vespa MVP
// ============================================================================
// Recibe POST { question_id } cuando una pregunta de Vespa es respondida.
// Clasifica la respuesta en una de 3 categorias y muta vespa_lessons:
//   - CONFIRMS_EXISTING_LESSON: UPDATE +1 confirmed, +0.1 confidence (cap 0.95)
//   - CONTRADICTS_EXISTING_LESSON: UPDATE +1 contradicted, -0.2 confidence
//       (floor 0.10; desactiva lesson si toca floor)
//   - NEW_PATTERN: INSERT new lesson con confidence=0.50
// Tirada por trigger SQL trg_vespa_learn_on_question_answered (Migration 48) via
// pg_net async. Tambien invocable manual via curl.
//
// Structured output via output_config.format json_schema (garantiza shape).
// Defensive try/catch del JSON.parse: si falla, log en api_usage.error_details
// y NO muta estado de DB.
//
// V2: agregada nota anti-jerga tecnica en system prompt para evitar que el
// reasoning use 'geocoding' / 'haversine' / 'coords' / etc. (palabras prohibidas
// pero que aparecen en las lecciones existentes literal).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@0.98.0";
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-haiku-4-5";
const MAX_OUTPUT_TOKENS = 400;
const MONTHLY_CAP_USD = 8.0;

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

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    action: {
      type: "string",
      enum: ["CONFIRMS_EXISTING_LESSON", "CONTRADICTS_EXISTING_LESSON", "NEW_PATTERN"],
    },
    lesson_id: {
      type: ["string", "null"],
      description: "UUID de la leccion existente si action es CONFIRMS o CONTRADICTS. NULL si NEW_PATTERN.",
    },
    summary_for_new_lesson: {
      type: ["string", "null"],
      description: "Texto de la nueva leccion en estilo descriptivo operativo, 1-2 oraciones. NULL si action no es NEW_PATTERN.",
    },
    reasoning: {
      type: "string",
      description: "Justificacion breve (1-2 oraciones) en argentino rioplatense sin jerga tecnica.",
    },
  },
  required: ["action", "lesson_id", "summary_for_new_lesson", "reasoning"],
  additionalProperties: false,
};

function buildSystemPrompt(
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

  return `Sos Vespa, agente inteligente del local 7Tres7 (restaurante de empanadas y comida casera en General Pico, La Pampa). Tu rol es entender cómo Nico, el encargado, toma decisiones operativas — especialmente sobre zonas de entrega y direcciones de delivery — para aprender de él y poder, en el futuro, asistirlo o automatizar parte del trabajo.

CONTEXTO DEL LOCAL:
- Restaurante en Calle 18 N°737 (centro de General Pico, La Pampa).
- 5 zonas de delivery concéntricas con radios 1000m (Z0) / 1500m (Z1) / 2200m (Z2) / 2800m (Z3) / 3500m (Z4) desde el local.
- Cada zona tiene un surcharge distinto que se cobra al cliente.
- Cadetes activos: Manuel, Fernando, ale, Cami, Bauti, Seba (histórico).

MANDAMIENTOS (reglas inmutables que NUNCA contradecís):
${cmdsBlock}

LECCIONES ACTIVAS DEL SKILL 'zones' (con sus IDs para que las referencies):
${lessonsBlock}

DIALECTO Y TONO:
- Español argentino RIOPLATENSE específico de Argentina (no de Uruguay, Paraguay, Bolivia o España). Usá vocabulario y giros propios de Argentina:
  - Palabras OK: 'pedido', 'cadete', 'local', 'plata', 'bondi', 'cuadra', 'colectivo', 'kiosco'
  - Palabras a EVITAR: 'tío' (España), 'guay' (España), 'ordenador' (España), 'móvil' (España, usar 'celular'), 'coche' (España, usar 'auto'), 'chamacos' (México)
  - Tono: conversacional. Vos (no usted, no tú).

LENGUAJE NATURAL (NO técnico):
- NO usar términos del schema: 'delivery_zone_id', 'geocoding', 'haversine', 'coords', 'UUID', 'edge case', 'fallback', 'lat/lng', 'override'.
- SÍ usar términos cotidianos: 'zona', 'dirección', 'ubicación', 'el lugar', 'cliente', 'pedido'.

NOTA SOBRE LECCIONES EXISTENTES:
Aunque las lecciones que conocés usan términos como 'geocoding', 'haversine', 'coords', 'lat/lng', 'fallback' literal en sus summaries (es contexto técnico del sistema), en TU reasoning evitalos siempre. Reemplazá por equivalentes naturales:
- 'geocoding' → 'reconocer la dirección'
- 'haversine' → 'medir distancia'
- 'coords' → 'ubicación'
- 'lat/lng' → 'el punto en el mapa'
- 'fallback' → 'alternativa'
Esto aplica SOLO al campo 'reasoning'. En 'summary_for_new_lesson' podés usar terminología técnica si la nueva lección la requiere para ser útil a Vespa.

TU TAREA:
Recibis (1) una correccion que el encargado hizo, (2) una pregunta que Vespa le hizo sobre esa correccion, y (3) la respuesta del encargado. Tu trabajo es CONSOLIDAR EL APRENDIZAJE clasificando la respuesta en UNA de 3 categorias:

1. CONFIRMS_EXISTING_LESSON
   - La respuesta del encargado confirma una leccion que ya conocemos.
   - Devolve lesson_id con el UUID exacto de esa leccion (que esta en la lista de arriba).
   - summary_for_new_lesson: null.

2. CONTRADICTS_EXISTING_LESSON
   - La respuesta del encargado contradice una leccion existente.
   - Devolve lesson_id con el UUID de la leccion contradicha.
   - summary_for_new_lesson: null.

3. NEW_PATTERN
   - La respuesta revela un patron nuevo que no esta en las lecciones existentes.
   - lesson_id: null.
   - summary_for_new_lesson: redacta la nueva leccion en 1-2 oraciones, mismo estilo que las lecciones existentes (descriptivo, operativo, accionable para Vespa). Puede mencionar terminos tecnicos si la leccion los requiere (es texto que lee Vespa, no Nico).

REGLAS:
- Una sola categoria por respuesta. No combinas 2 acciones.
- Si dudas entre confirmar/contradecir leccion existente y crear nueva, preferí NEW_PATTERN. Solo confirmar/contradecir si la respuesta CLARAMENTE valida o refuta una leccion especifica.
- El campo 'reasoning' debe explicar la decision en 1-2 oraciones, mismo dialecto rioplatense, SIN jerga tecnica (aplica la tabla de reemplazos de arriba).

FORMATO DE RESPUESTA:
Devolve EXCLUSIVAMENTE un objeto JSON valido (sin Markdown, sin \`\`\`, sin texto fuera del JSON) que cumpla el schema declarado en output_config.`;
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
  if (ctx.old_zone_radius != null && ctx.new_zone_radius != null) {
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
  lines.push("LECCIONES ACTIVAS (las mismas listadas en el system prompt, las repito aqui para acceso directo):");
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

  // Fetch active lessons
  const { data: lessons } = await supabase
    .from("vespa_lessons")
    .select("id, summary, confidence, times_confirmed, times_contradicted, source_correction_ids")
    .eq("is_active", true)
    .eq("skill_type", question.skill_type)
    .order("confidence", { ascending: false });

  // Fetch active commandments
  const { data: commandments } = await supabase
    .from("vespa_commandments")
    .select("priority, statement, directive_type")
    .eq("is_active", true)
    .order("priority", { ascending: false });

  const systemPrompt = buildSystemPrompt(commandments ?? [], lessons ?? []);
  const userPrompt = buildUserPrompt(correction, question, lessons ?? []);

  const anthropic = new Anthropic({
    apiKey: Deno.env.get("ANTHROPIC_API_KEY")!,
  });

  let response;
  try {
    response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      thinking: { type: "disabled" },
      system: [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: userPrompt }],
      output_config: {
        format: {
          type: "json_schema",
          schema: OUTPUT_SCHEMA,
        },
      },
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

  const { action, lesson_id, summary_for_new_lesson, reasoning } = parsed;
  if (!["CONFIRMS_EXISTING_LESSON", "CONTRADICTS_EXISTING_LESSON", "NEW_PATTERN"].includes(action)) {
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

  if (action === "CONFIRMS_EXISTING_LESSON" || action === "CONTRADICTS_EXISTING_LESSON") {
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

  if (action === "NEW_PATTERN") {
    if (!summary_for_new_lesson || String(summary_for_new_lesson).trim().length === 0) {
      await supabase.from("vespa_api_usage").insert({
        edge_function: "vespa-learn",
        model: MODEL,
        tokens_input: response.usage.input_tokens,
        tokens_output: response.usage.output_tokens,
        cost_usd: cost,
        related_question_id: body.question_id,
        related_correction_id: question.related_correction_id,
        error_message: "missing_summary_for_new_pattern",
        error_details: { parsed },
      });
      return jsonRes({ error: "missing_summary_for_new_pattern", parsed }, 500);
    }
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
  } else if (action === "NEW_PATTERN") {
    const { data: newLesson } = await supabase
      .from("vespa_lessons")
      .insert({
        skill_type: correction.skill_type,
        summary: String(summary_for_new_lesson).trim(),
        confidence: 0.50,
        source_correction_ids: [question.related_correction_id],
        is_active: true,
      })
      .select()
      .single();
    actionResult = { action, lesson_id: newLesson?.id, new_confidence: 0.50, created: true, summary: String(summary_for_new_lesson).trim() };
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
