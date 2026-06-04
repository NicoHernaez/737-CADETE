// ============================================================================
// vespa-resolve edge function — Sprint 5 (Vespa "que actúe")
// ============================================================================
// Recibe POST { order_id } y SUGIERE la zona de delivery más probable + un
// reformateo de la dirección + una acción recomendada, usando las lecciones y
// mandamientos que Vespa aprendió (Sprint 4) + el historial del cliente.
// NO aplica nada: devuelve la sugerencia para que el encargado apruebe con 1 toque.
//
// On-demand: lo dispara un botón "🐝 Sugerir zona" en el panel encargado (Cadete OK).
// Model: claude-haiku-4-5. Structured output vía tool-use forzado. Cap mensual $8.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@0.98.0";
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-haiku-4-5";
const MAX_OUTPUT_TOKENS = 500;
const MONTHLY_CAP_USD = 8.0;
const PRICE_INPUT = 1.00, PRICE_OUTPUT = 5.00, PRICE_CACHE_WRITE = 1.25, PRICE_CACHE_READ = 0.10;

function calcCost(u: any): number {
  const cw = u.cache_creation_input_tokens ?? 0, cr = u.cache_read_input_tokens ?? 0;
  return (u.input_tokens * PRICE_INPUT / 1e6) + (u.output_tokens * PRICE_OUTPUT / 1e6) +
         (cw * PRICE_CACHE_WRITE / 1e6) + (cr * PRICE_CACHE_READ / 1e6);
}
function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function buildSystemPrompt(commandments: any[], lessons: any[], zones: any[]): string {
  const cmds = commandments.map((c) => `[priority ${c.priority}] ${c.statement}`).join("\n");
  const less = lessons.map((l) => `[conf ${Math.round(Number(l.confidence) * 100)}%] ${l.summary}`).join("\n");
  const zns = zones.map((z) => `- ${z.name} (id: ${z.id}) — recargo $${z.surcharge ?? 0}${z.radius_m ? `, hasta ${z.radius_m}m del local` : ""}`).join("\n");
  return `Sos Vespa, agente del local 7Tres7 (empanadas y comida casera en General Pico, La Pampa). Aprendiste de cómo Nico, el encargado, asigna zonas de delivery. Ahora tu tarea es ASISTIRLO: sugerir la zona más probable para una dirección, especialmente cuando el geocoding automático falla.

CONTEXTO DEL LOCAL:
- Local en Calle 18 N°737 (centro de General Pico).
- Zonas de delivery concéntricas desde el local, cada una con su recargo:
${zns}

MANDAMIENTOS (reglas que NUNCA contradecís):
${cmds}

LECCIONES APRENDIDAS sobre direcciones y zonas de General Pico:
${less}

CÓMO DECIDIR (en orden de prioridad):
1. HISTORIAL DEL CLIENTE: si el cliente ya pidió antes y tuvo una zona asignada para una dirección igual o parecida, esa es la señal más fuerte — sugerí esa zona con alta confianza.
2. LECCIONES: aplicá lo que aprendiste (ej: negocios conocidos como Arcor/PAMI los ubica el cadete; "bis" puede caer en zona equivocada; "entre X y Y" sin altura falla y conviene pedir la altura; reordenar "Num NNN").
3. Si la dirección parece reformateable para que Google la resuelva (ej: mover el número, sacar un placeholder), proponé el reformateo y acción 'retry_geocode'.
4. Si no hay señal suficiente, confianza baja y acción 'ask_customer'.

REGLAS DE LENGUAJE para el campo 'reasoning':
- Español argentino rioplatense, tono de WhatsApp entre socios. Vos (no tú/usted). Máximo 2 frases.
- NADA de jerga técnica: prohibido 'geocoding', 'coords', 'lat/lng', 'UUID', 'haversine', 'zone_id', 'radius'. Decí 'zona', 'la ubicación', 'el lugar', 'la dirección'.
- Concreto: mencioná por qué esa zona (historial del cliente, que es un negocio conocido, etc.).

Respondé SIEMPRE llamando a la tool 'sugerir_zona'.`;
}

function buildUserPrompt(order: any, history: any[]): string {
  const lines: string[] = ["DIRECCIÓN A RESOLVER:"];
  lines.push(`- Pedido #${order.order_number ?? "?"}`);
  lines.push(`- Dirección: "${order.delivery_address ?? "(vacía)"}"`);
  if (order.delivery_notes) lines.push(`- Notas del cliente: ${order.delivery_notes}`);
  lines.push("");
  if (history && history.length) {
    lines.push("HISTORIAL DE ESTE CLIENTE (pedidos anteriores con zona asignada):");
    for (const h of history) {
      lines.push(`- "${h.address}" → zona: ${h.zone_name ?? "?"}`);
    }
  } else {
    lines.push("HISTORIAL DEL CLIENTE: sin pedidos previos con zona (cliente nuevo o sin datos).");
  }
  lines.push("");
  lines.push("Sugerí la zona más probable, reformateá la dirección si conviene, y la acción recomendada. Llamá a la tool 'sugerir_zona'.");
  return lines.join("\n");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return jsonRes({ error: "Method not allowed" }, 405);
  let body: { order_id?: string };
  try { body = await req.json(); } catch { return jsonRes({ error: "Body inválido" }, 400); }
  if (!body.order_id) return jsonRes({ error: "order_id requerido" }, 400);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Monthly cap
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const { data: usageRows } = await supabase.from("vespa_api_usage").select("cost_usd").gte("called_at", monthStart);
  const monthlyTotal = (usageRows ?? []).reduce((s, r) => s + Number(r.cost_usd ?? 0), 0);
  if (monthlyTotal >= MONTHLY_CAP_USD) {
    return jsonRes({ error: "monthly_cap_reached", current_cost_usd: monthlyTotal, cap_usd: MONTHLY_CAP_USD }, 429);
  }

  // Order
  const { data: order, error: oErr } = await supabase
    .from("orders")
    .select("id, order_number, delivery_address, delivery_notes, customer_id, delivery_zone_id")
    .eq("id", body.order_id)
    .maybeSingle();
  if (oErr || !order) return jsonRes({ error: "order not found", details: oErr?.message }, 404);

  // Customer history (previous orders with a zone)
  let history: any[] = [];
  if (order.customer_id) {
    const { data: prev } = await supabase
      .from("orders")
      .select("delivery_address, delivery_zones(name)")
      .eq("customer_id", order.customer_id)
      .not("delivery_zone_id", "is", null)
      .neq("id", order.id)
      .order("created_at", { ascending: false })
      .limit(5);
    history = (prev ?? []).map((p: any) => ({ address: p.delivery_address, zone_name: p.delivery_zones?.name }));
  }

  // Zones, commandments, lessons
  const { data: zonesRaw } = await supabase.from("delivery_zones").select("id, name, surcharge, polygon").eq("is_active", true);
  const zones = (zonesRaw ?? []).map((z: any) => ({ id: z.id, name: z.name, surcharge: z.surcharge, radius_m: z?.polygon?.radius ?? null }));
  const validZoneIds = new Set(zones.map((z) => z.id));
  const { data: commandments } = await supabase.from("vespa_commandments").select("priority, statement, directive_type").eq("is_active", true).order("priority", { ascending: false });
  const { data: lessons } = await supabase.from("vespa_lessons").select("summary, confidence").eq("is_active", true).eq("skill_type", "zones").order("confidence", { ascending: false });

  const systemPrompt = buildSystemPrompt(commandments ?? [], lessons ?? [], zones);
  const userPrompt = buildUserPrompt(order, history);

  const anthropic = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY")! });
  const tools = [{
    name: "sugerir_zona",
    description: "Devuelve la sugerencia de zona de delivery para la dirección.",
    input_schema: {
      type: "object",
      properties: {
        suggested_zone_id: { type: ["string", "null"], description: "El id exacto de una zona de la lista, o null si no se puede determinar." },
        zone_name: { type: ["string", "null"], description: "Nombre de la zona sugerida." },
        confidence: { type: "number", description: "Confianza de 0 a 1." },
        reasoning: { type: "string", description: "1-2 frases en argentino, por qué esa zona. Sin jerga técnica." },
        reformatted_address: { type: ["string", "null"], description: "Dirección reformateada para reintentar, o null." },
        recommended_action: { type: "string", enum: ["apply_zone", "retry_geocode", "ask_customer"] },
      },
      required: ["confidence", "reasoning", "recommended_action"],
    },
  }];

  let response;
  try {
    response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      thinking: { type: "disabled" },
      system: [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: userPrompt }],
      tools: tools as any,
      tool_choice: { type: "tool", name: "sugerir_zona" } as any,
    });
  } catch (e) {
    const errMsg = e instanceof Error ? e.message : String(e);
    await supabase.from("vespa_api_usage").insert({ edge_function: "vespa-resolve", model: MODEL, cost_usd: 0, error_message: errMsg.slice(0, 500) });
    return jsonRes({ error: "claude_api_failed", details: errMsg }, 500);
  }

  const toolUse: any = response.content.find((b: any) => b.type === "tool_use");
  const result = toolUse?.input ?? null;
  if (!result) return jsonRes({ error: "no_tool_output", usage: response.usage }, 500);

  // Validate suggested_zone_id against real zones
  if (result.suggested_zone_id && !validZoneIds.has(result.suggested_zone_id)) {
    result.suggested_zone_id = null;
    result.zone_name = null;
    if (result.recommended_action === "apply_zone") result.recommended_action = "ask_customer";
  }

  const cost = calcCost(response.usage);
  await supabase.from("vespa_api_usage").insert({
    edge_function: "vespa-resolve",
    model: MODEL,
    tokens_input: response.usage.input_tokens,
    tokens_output: response.usage.output_tokens,
    tokens_cache_creation: response.usage.cache_creation_input_tokens ?? 0,
    tokens_cache_read: response.usage.cache_read_input_tokens ?? 0,
    cost_usd: cost,
  });

  return jsonRes({
    order_id: order.id,
    order_number: order.order_number,
    address: order.delivery_address,
    suggestion: result,
    history_used: history.length,
    cost_usd: cost,
  });
});
