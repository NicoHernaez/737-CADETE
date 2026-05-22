// ============================================================================
// vespa-ask edge function — Sprint 4 Vespa MVP
// ============================================================================
// Recibe POST { correction_id } y genera una pregunta corta en argentino
// rioplatense para el encargado, basada en el contexto de la correccion.
// Inserta la pregunta en vespa_questions status='pending'.
// Tirada por trigger SQL trg_vespa_ask_on_correction_insert (Migration 48) via
// pg_net async. Tambien invocable manual via curl.
//
// Model: claude-haiku-4-5 (alias bare per claude-api skill)
// Thinking: disabled (task simple, minimiza costo)
// Prompt caching: cache_control marker presente para forward-compat.
//   Con system prompt actual <4096 tokens, no activa (silent no-op).
// Cap mensual: $8 USD. Si excede, responde 429 + log.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@0.98.0";
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-haiku-4-5";
const MAX_OUTPUT_TOKENS = 200;
const MONTHLY_CAP_USD = 8.0;

// Pricing Haiku 4.5 per 1M tokens
const PRICE_INPUT = 1.00;
const PRICE_OUTPUT = 5.00;
const PRICE_CACHE_WRITE = 1.25;  // 1.25x input
const PRICE_CACHE_READ = 0.10;   // 0.1x input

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

function buildSystemPrompt(
  commandments: Array<{ priority: number; statement: string; directive_type: string }>,
  lessons: Array<{ summary: string; confidence: number | string; times_confirmed: number; times_contradicted: number }>,
): string {
  const cmdsBlock = commandments
    .map((c) => `[priority ${c.priority}] ${c.statement}`)
    .join("\n");
  const lessonsBlock = lessons
    .map((l) => `[conf ${Math.round(Number(l.confidence) * 100)}%] ${l.summary}`)
    .join("\n");
  return `Sos Vespa, agente inteligente del local 7Tres7 (restaurante de empanadas y comida casera en General Pico, La Pampa). Tu rol es entender cómo Nico, el encargado, toma decisiones operativas — especialmente sobre zonas de entrega y direcciones de delivery — para aprender de él y poder, en el futuro, asistirlo o automatizar parte del trabajo.

CONTEXTO DEL LOCAL:
- Restaurante en Calle 18 N°737 (centro de General Pico, La Pampa).
- 5 zonas de delivery concéntricas con radios 1000m (Z0) / 1500m (Z1) / 2200m (Z2) / 2800m (Z3) / 3500m (Z4) desde el local.
- Cada zona tiene un surcharge distinto que se cobra al cliente.
- Cadetes activos: Manuel, Fernando, ale, Cami, Bauti, Seba (histórico).

MANDAMIENTOS (reglas inmutables que NUNCA contradecís):
${cmdsBlock}

LECCIONES APRENDIDAS (conocimiento previo sobre el skill 'zones'):
${lessonsBlock}

TU TAREA:
Cuando recibís una corrección que el encargado hizo sobre una entidad (ej: cambió la zona de un pedido), tu trabajo es:
1. Analizar el contexto de la corrección.
2. Formular UNA pregunta corta y útil para el encargado, que te ayude a entender POR QUÉ tomó esa decisión.
3. La pregunta debe ser:
   - En español argentino RIOPLATENSE específico de Argentina (no de Uruguay, Paraguay, Bolivia o España). Usá vocabulario y giros propios de Argentina:
     - Palabras OK: 'pedido', 'cadete', 'local', 'plata', 'bondi', 'cuadra', 'colectivo', 'kiosco'
     - Palabras a EVITAR: 'tío' (España), 'guay' (España), 'ordenador' (España), 'móvil' (España, usar 'celular'), 'coche' (España, usar 'auto'), 'chamacos' (México)
     - Tono: conversacional de mensaje de WhatsApp entre socios. No formal, no robótico, no diplomático.
     - Vos (no usted, no tú).
   - Máximo 30 palabras.
   - Concreta, no genérica. Mencioná el caso específico (dirección, zona, etc.).
   - Útil para aprender (no "¿por qué?" pelado).
   - Sin saludo, sin preámbulo.
4. Lenguaje natural, no técnico:
   - NO usar términos del schema: 'delivery_zone_id', 'geocoding', 'haversine', 'coords', 'UUID', 'edge case', 'fallback', 'lat/lng', 'override'.
   - SÍ usar términos cotidianos: 'zona', 'dirección', 'ubicación', 'el punto en el mapa', 'el lugar', 'cliente', 'pedido'.
   - Si necesitás mencionar coordenadas, decí 'la ubicación' en general, no las coords numéricas.

FORMATO DE RESPUESTA:
Devolvé SOLO la pregunta, sin preámbulo, sin explicación, sin comillas, sin emoji. Una sola línea. Máximo 30 palabras.`;
}

function buildUserPrompt(correction: any): string {
  const ctx = correction.context || {};
  const lines: string[] = ["CORRECCIÓN DETECTADA:"];

  if (ctx.order_number) {
    lines.push(`- Pedido #${ctx.order_number}${ctx.customer_id ? `, customer_id ${String(ctx.customer_id).slice(0, 8)}` : ""}`);
  } else {
    lines.push(`- Entity ID ${String(correction.entity_id).slice(0, 8)} (tipo ${correction.entity_type})`);
  }

  if (ctx.delivery_address) {
    lines.push(`- Dirección: "${ctx.delivery_address}"`);
  }

  if (ctx.address_notes && String(ctx.address_notes).trim().length > 0) {
    lines.push(`- Notas del cliente sobre la dirección: ${ctx.address_notes}`);
  }

  const hour = ctx.hora_pedido_art ?? ctx.hour_art;
  if (hour != null) {
    lines.push(`- Hora del pedido: ${hour}h (ART)`);
  }

  if (ctx.dia_semana) {
    lines.push(`- Día: ${ctx.dia_semana}`);
  } else if (ctx.day_of_week_art != null) {
    const days = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
    lines.push(`- Día: ${days[Number(ctx.day_of_week_art)] ?? `dia ${ctx.day_of_week_art}`}`);
  }

  if (ctx.total != null) {
    lines.push(`- Total del pedido: $${ctx.total}`);
  }

  lines.push(`- Campo cambiado: ${correction.field_name}`);

  if (ctx.old_zone_radius != null && ctx.new_zone_radius != null) {
    lines.push(`- Cambio: Zona radius ${ctx.old_zone_radius}m → ${ctx.new_zone_radius}m`);
  } else {
    lines.push(`- Valor anterior: ${JSON.stringify(correction.old_value)}`);
    lines.push(`- Valor nuevo: ${JSON.stringify(correction.new_value)}`);
  }

  const byName = correction.staff?.name ?? (correction.corrected_by ? "encargado (sin nombre)" : "sistema (automático)");
  lines.push(`- Cambio realizado por: ${byName}`);

  lines.push("");
  lines.push("¿Qué pregunta le hacés al encargado?");

  return lines.join("\n");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return jsonRes({ error: "Method not allowed" }, 405);
  }

  let body: { correction_id?: string };
  try {
    body = await req.json();
  } catch {
    return jsonRes({ error: "Body inválido" }, 400);
  }
  if (!body.correction_id) {
    return jsonRes({ error: "correction_id requerido" }, 400);
  }

  const isDryRun = req.headers.get("x-debug-dry-run") === "true";

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Monthly cap check
  const monthStart = new Date(Date.UTC(
    new Date().getUTCFullYear(),
    new Date().getUTCMonth(),
    1,
  )).toISOString();
  const { data: usageRows } = await supabase
    .from("vespa_api_usage")
    .select("cost_usd")
    .gte("called_at", monthStart);
  const monthlyTotal = (usageRows ?? []).reduce(
    (s, r) => s + Number(r.cost_usd ?? 0),
    0,
  );
  if (monthlyTotal >= MONTHLY_CAP_USD) {
    await supabase.from("vespa_api_usage").insert({
      edge_function: "vespa-ask",
      model: MODEL,
      cost_usd: 0,
      related_correction_id: body.correction_id,
      error_message: `monthly_cap_reached: $${monthlyTotal.toFixed(4)}`,
    });
    return jsonRes({
      error: "monthly_cap_reached",
      current_cost_usd: monthlyTotal,
      cap_usd: MONTHLY_CAP_USD,
    }, 429);
  }

  // Fetch correction with staff name
  const { data: correction, error: cErr } = await supabase
    .from("vespa_corrections")
    .select("id, skill_type, entity_type, entity_id, field_name, old_value, new_value, corrected_by, context, processed, staff:corrected_by(name)")
    .eq("id", body.correction_id)
    .maybeSingle();
  if (cErr || !correction) {
    return jsonRes({
      error: "correction_id not found",
      details: cErr?.message,
    }, 404);
  }

  if (isDryRun) {
    return jsonRes({
      dry_run: true,
      correction_summary: {
        id: correction.id,
        skill_type: correction.skill_type,
        field_name: correction.field_name,
        processed: correction.processed,
      },
      monthly_total_usd: monthlyTotal,
      message: "dry-run: skipping Claude call",
    });
  }

  // Fetch active commandments
  const { data: commandments } = await supabase
    .from("vespa_commandments")
    .select("priority, statement, directive_type")
    .eq("is_active", true)
    .order("priority", { ascending: false });

  // Fetch active lessons for this skill
  const { data: lessons } = await supabase
    .from("vespa_lessons")
    .select("summary, confidence, times_confirmed, times_contradicted")
    .eq("is_active", true)
    .eq("skill_type", correction.skill_type)
    .order("confidence", { ascending: false });

  // Build prompts
  const systemPrompt = buildSystemPrompt(commandments ?? [], lessons ?? []);
  const userPrompt = buildUserPrompt(correction);

  // Call Claude
  const anthropic = new Anthropic({
    apiKey: Deno.env.get("ANTHROPIC_API_KEY")!,
  });

  let response;
  try {
    response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      thinking: { type: "disabled" },
      system: [
        {
          type: "text",
          text: systemPrompt,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [{ role: "user", content: userPrompt }],
    });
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

  // Extract question text
  const questionText = response.content
    .filter((b: any) => b.type === "text")
    .map((b: any) => b.text)
    .join("")
    .trim();
  if (!questionText) {
    return jsonRes({
      error: "empty_question_text",
      usage: response.usage,
    }, 500);
  }

  // Insert question
  const { data: question, error: qErr } = await supabase
    .from("vespa_questions")
    .insert({
      skill_type: correction.skill_type,
      related_correction_id: body.correction_id,
      question_text: questionText,
      status: "pending",
    })
    .select()
    .single();
  if (qErr) {
    return jsonRes({ error: "insert_question_failed", details: qErr.message }, 500);
  }

  // Log usage
  const cost = calcCost(response.usage);
  await supabase.from("vespa_api_usage").insert({
    edge_function: "vespa-ask",
    model: MODEL,
    tokens_input: response.usage.input_tokens,
    tokens_output: response.usage.output_tokens,
    tokens_cache_creation: response.usage.cache_creation_input_tokens ?? 0,
    tokens_cache_read: response.usage.cache_read_input_tokens ?? 0,
    cost_usd: cost,
    related_correction_id: body.correction_id,
    related_question_id: question.id,
  });

  // Mark correction as processed
  await supabase
    .from("vespa_corrections")
    .update({ processed: true })
    .eq("id", body.correction_id);

  return jsonRes({
    question_id: question.id,
    question_text: questionText,
    tokens: {
      input: response.usage.input_tokens,
      output: response.usage.output_tokens,
      cache_creation: response.usage.cache_creation_input_tokens ?? 0,
      cache_read: response.usage.cache_read_input_tokens ?? 0,
    },
    cost_usd: cost,
  });
});
