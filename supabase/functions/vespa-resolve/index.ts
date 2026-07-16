// ============================================================================
// vespa-resolve edge function v3 — Vespa "ingeniera de tránsito"
// ============================================================================
// POST { order_id, source? } → sugiere zona / reformateo / acción usando
// lecciones + mandamientos + historial del cliente + FOTO DE LA FLOTA (pedidos
// activos por cadete con su orden de recorrido) + hora/día actual. GUARDA la
// sugerencia en vespa_suggestions (con las lecciones que usó, para el feedback
// loop) y NO aplica nada sola.
//
// v3 sobre v2:
//   - Model claude-opus-4-8 · adaptive thinking · effort high · structured
//     output vía output_config.format (reemplaza tool_choice forzado, que es
//     incompatible con thinking).
//   - priority_note: observación de recorrido/prioridad (ej. "queda de pasada
//     para el recorrido de Manuel") — se guarda y se muestra al encargado.
//   - Multi-ciudad: contexto del negocio sale de business_config
//     (address_system: calles numeradas vs. con nombre). Nada hardcodeado.
//   - Lecciones de skill 'routes' entran al contexto además de 'zones'.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@0.98.0";
import { createClient } from "jsr:@supabase/supabase-js@2";

const MODEL = "claude-opus-4-8";
const MAX_OUTPUT_TOKENS = 4000; // adaptive thinking cuenta contra max_tokens
const EFFORT = "high";
const MONTHLY_CAP_USD = 8.0;

// Pricing Opus 4.8 per 1M tokens (cache write 1.25x input, read 0.1x input)
const PRICE_INPUT = 5.00, PRICE_OUTPUT = 25.00, PRICE_CACHE_WRITE = 6.25, PRICE_CACHE_READ = 0.50;

function calcCost(u: any): number {
  const cw = u.cache_creation_input_tokens ?? 0, cr = u.cache_read_input_tokens ?? 0;
  return (u.input_tokens * PRICE_INPUT / 1e6) + (u.output_tokens * PRICE_OUTPUT / 1e6) +
         (cw * PRICE_CACHE_WRITE / 1e6) + (cr * PRICE_CACHE_READ / 1e6);
}
// CORS (fix 3-jul-2026): este edge no tenía manejo CORS — el preflight del browser fallaba SIEMPRE
// (el "Resolver ahora" del panel nunca pudo invocarlo). REGLA 4 de CLAUDE.md: headers custom del
// cliente (x-encargado-id/x-app/x-business-id) deben estar en el allow-list. El spread en jsonRes
// es parte del fix: sin Allow-Origin en la respuesta real, el preflight pasa pero el browser
// bloquea la lectura. NADA más de este edge se toca (pipeline Claude API).
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-encargado-id, x-app, x-business-id",
};

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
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
- Los puntos cardinales (Norte/Sur/Este/Oeste) indican el cuadrante; ignorarlos puede mandar la dirección al lado opuesto de la ciudad.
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
    suggested_zone_id: { type: ["string", "null"], description: "El id exacto de una zona de la lista, o null si no se puede determinar." },
    zone_name: { type: ["string", "null"], description: "Nombre de la zona sugerida." },
    confidence: { type: "number", description: "Confianza de 0 a 1." },
    reasoning: { type: "string", description: "1-2 frases en argentino, por qué esa zona. Sin jerga técnica." },
    reformatted_address: { type: ["string", "null"], description: "Dirección reformateada para reintentar, o null." },
    recommended_action: { type: "string", enum: ["apply_zone", "retry_geocode", "ask_customer"] },
    applied_lesson_numbers: { type: "array", items: { type: "number" }, description: "Números (#) de las lecciones de la lista en las que te basaste. Vacío si ninguna." },
    priority_note: { type: ["string", "null"], description: "Observación de recorrido/prioridad para el encargado (1 frase, argentino, accionable), o null si no hay nada valioso que decir." },
  },
  required: ["confidence", "reasoning", "recommended_action", "applied_lesson_numbers", "priority_note"],
  additionalProperties: false,
};

function buildSystemPrompt(biz: any, commandments: any[], lessons: any[], zones: any[]): string {
  const cmds = commandments.map((c) => `[priority ${c.priority}] ${c.statement}`).join("\n");
  const less = lessons.map((l, i) => `[#${i + 1}][${l.skill_type}][conf ${Math.round(Number(l.confidence) * 100)}%] ${l.summary}`).join("\n");
  const zns = zones.map((z) => `- ${z.name} (id: ${z.id}) — recargo $${z.surcharge ?? 0}${z.radius_m ? `, hasta ${z.radius_m}m del local` : ""}`).join("\n");
  const name = biz?.business_name ?? "el local";
  const city = biz?.city ?? "la ciudad";

  return `Sos Vespa, la agente de ${name} (${city}${biz?.province ? ", " + biz.province : ""}). Razonás como una ingeniera de tránsito y logística urbana: distancias, tiempos, recorridos, horarios pico y conocimiento local. Aprendiste de cómo el encargado asigna zonas de delivery y ordena los recorridos. Tu tarea es ASISTIRLO: sugerir la zona más probable para una dirección (sobre todo cuando la ubicación automática falla) y avisarle si ves algo útil sobre el recorrido.

CONTEXTO DEL NEGOCIO:
- Local en ${biz?.address ?? "(dirección no configurada)"}, ${city}.
${addressSystemBlock(biz)}
- Zonas de delivery concéntricas desde el local, cada una con su recargo:
${zns}

MANDAMIENTOS (reglas que NUNCA contradecís):
${cmds}

LECCIONES APRENDIDAS (numeradas; [zones] = direcciones/zonas, [routes] = recorridos/prioridades):
${less}

CÓMO DECIDIR LA ZONA (en orden de prioridad):
1. HISTORIAL DEL CLIENTE: si ya pidió antes y tuvo zona asignada para una dirección igual o parecida, esa es la señal más fuerte — sugerí esa zona con alta confianza.
2. LECCIONES: aplicá lo que aprendiste (negocios conocidos los ubica el cadete; "bis" puede caer en zona equivocada; "entre X y Y" sin altura falla; etc.).
3. REFORMATEO (retry_geocode) — CON VARA ALTA: proponé un reformateo SOLO si estás genuinamente convencida de que va a DESBLOQUEAR la ubicación (ej. sacar un placeholder que rompe la búsqueda, despegar la altura del número de calle). Un reformateo cosmético, "por prolijidad", o del que no estás segura de que ayude, NO va: una sugerencia de solo-formato que no desbloquea nada es RUIDO que entierra las valiosas. Si dudás, NO reformatees: usá 'ask_customer'.
4. Si no hay señal suficiente, confianza baja y acción 'ask_customer'.

CONFIANZA HONESTA: la confianza refleja cuán segura estás de verdad. No la infles para que la sugerencia "pese" más; una sugerencia floja con confianza inflada hace perder tiempo. Si es una corazonada, va con confianza baja y honesta.

ANÁLISIS DE RECORRIDO (priority_note):
Mirá la foto de la flota (qué pedidos activos tiene cada cadete y en qué orden), la hora y el día. Si ves algo accionable sobre prioridad o recorrido, decilo en 1 frase: ej. "queda de pasada para el recorrido de X", "este pedido espera hace mucho, conviene adelantarlo", "a esta hora ese cruce se complica". Reglas:
- Básate SOLO en distancia, orden actual, tiempos y lecciones — NO inventes tráfico ni datos que no tenés.
- Si no hay nada valioso que decir, priority_note = null. Una observación obvia o decorativa molesta más de lo que ayuda.

En 'applied_lesson_numbers' poné los números (#) de las lecciones que usaste. Vacío si ninguna.

REGLAS DE LENGUAJE para 'reasoning' y 'priority_note':
- Español argentino rioplatense, tono de WhatsApp entre socios. Vos (no tú/usted). Máximo 2 frases.
- NADA de jerga técnica: prohibido 'geocoding', 'coords', 'lat/lng', 'UUID', 'haversine', 'zone_id', 'radius'. Decí 'zona', 'la ubicación', 'el lugar', 'la dirección'.
- Concreto: por qué esa zona (historial del cliente, negocio conocido, etc.).

FORMATO: devolvé EXCLUSIVAMENTE el objeto JSON del schema declarado. Sin Markdown, sin texto fuera del JSON.`;
}

function buildUserPrompt(order: any, history: any[], fleet: any[], biz: any): string {
  const lines: string[] = [];

  try {
    const tz = biz?.timezone || "America/Argentina/Buenos_Aires";
    const s = new Intl.DateTimeFormat("es-AR", { timeZone: tz, weekday: "long", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    lines.push(`AHORA: ${s}.`);
    lines.push("");
  } catch { /* sin hora */ }

  lines.push("DIRECCIÓN A RESOLVER:");
  lines.push(`- Pedido #${order.order_number ?? "?"}`);
  lines.push(`- Dirección: "${order.delivery_address ?? "(vacía)"}"`);
  if (order.delivery_notes) lines.push(`- Notas del cliente: ${order.delivery_notes}`);
  lines.push("");

  if (history && history.length) {
    lines.push("HISTORIAL DE ESTE CLIENTE (pedidos anteriores con zona asignada):");
    for (const h of history) lines.push(`- "${h.address}" → zona: ${h.zone_name ?? "?"}`);
  } else {
    lines.push("HISTORIAL DEL CLIENTE: sin pedidos previos con zona (cliente nuevo o sin datos).");
  }
  lines.push("");

  if (fleet && fleet.length) {
    lines.push("FOTO DE LA FLOTA (pedidos activos de delivery, agrupados por cadete):");
    for (const f of fleet) lines.push(f);
  } else {
    lines.push("FOTO DE LA FLOTA: sin otros pedidos de delivery activos en este momento.");
  }
  lines.push("");
  lines.push("Sugerí la zona más probable, reformateá la dirección si conviene, la acción recomendada, las lecciones que usaste, y priority_note si hay algo útil de recorrido. Devolvé el JSON.");
  return lines.join("\n");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return jsonRes({ error: "Method not allowed" }, 405);
  let body: { order_id?: string; source?: string };
  try { body = await req.json(); } catch { return jsonRes({ error: "Body inválido" }, 400); }
  if (!body.order_id) return jsonRes({ error: "order_id requerido" }, 400);
  const source = body.source === "auto" ? "auto" : "manual";

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const { data: usageRows } = await supabase.from("vespa_api_usage").select("cost_usd").gte("called_at", monthStart);
  const monthlyTotal = (usageRows ?? []).reduce((s, r) => s + Number(r.cost_usd ?? 0), 0);
  if (monthlyTotal >= MONTHLY_CAP_USD) {
    return jsonRes({ error: "monthly_cap_reached", current_cost_usd: monthlyTotal, cap_usd: MONTHLY_CAP_USD }, 429);
  }

  const { data: order, error: oErr } = await supabase
    .from("orders")
    .select("id, order_number, delivery_address, delivery_notes, customer_id, delivery_zone_id")
    .eq("id", body.order_id)
    .maybeSingle();
  if (oErr || !order) return jsonRes({ error: "order not found", details: oErr?.message }, 404);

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

  const { data: zonesRaw } = await supabase.from("delivery_zones").select("id, name, surcharge, polygon").eq("is_active", true);
  const zones = (zonesRaw ?? []).map((z: any) => ({ id: z.id, name: z.name, surcharge: z.surcharge, radius_m: z?.polygon?.radius ?? null }));
  const validZoneIds = new Set(zones.map((z) => z.id));
  const zoneNameById = new Map(zones.map((z) => [z.id, z.name]));

  const biz = await loadBusiness(supabase);

  const { data: commandments } = await supabase.from("vespa_commandments").select("priority, statement, directive_type").eq("is_active", true).order("priority", { ascending: false });

  let lessonsQuery = supabase
    .from("vespa_lessons")
    .select("id, skill_type, summary, confidence")
    .eq("is_active", true)
    .in("skill_type", ["zones", "routes"])
    .order("confidence", { ascending: false });
  if (biz?.id) lessonsQuery = lessonsQuery.or(`merchant_id.is.null,merchant_id.eq.${biz.id}`);
  const { data: lessons } = await lessonsQuery;
  const lessonsArr = lessons ?? [];

  // Foto de la flota: pedidos activos de delivery con cadete asignado, agrupados por cadete
  const { data: fleetRaw } = await supabase
    .from("orders")
    .select("order_number, delivery_address, delivery_order, status, driver_id, delivery_zone_id")
    .in("status", ["confirmed", "preparing", "ready", "delivering"])
    .eq("delivery_type", "delivery")
    .not("driver_id", "is", null)
    .neq("id", order.id)
    .limit(40);
  const staffNames = new Map<string, string>();
  const driverIds = Array.from(new Set((fleetRaw ?? []).map((o: any) => o.driver_id)));
  if (driverIds.length) {
    const { data: st } = await supabase.from("staff").select("id, name").in("id", driverIds);
    (st ?? []).forEach((s: any) => staffNames.set(s.id, s.name));
  }
  const byDriver = new Map<string, any[]>();
  (fleetRaw ?? []).forEach((o: any) => {
    if (!byDriver.has(o.driver_id)) byDriver.set(o.driver_id, []);
    byDriver.get(o.driver_id)!.push(o);
  });
  const fleetLines: string[] = [];
  for (const [driverId, ords] of byDriver) {
    ords.sort((a, b) => (a.delivery_order ?? 999) - (b.delivery_order ?? 999));
    const items = ords.map((o) =>
      `#${o.order_number}${o.delivery_order != null ? ` (parada ${o.delivery_order})` : ""} ${o.status} — "${o.delivery_address ?? "?"}"${o.delivery_zone_id ? ` [${zoneNameById.get(o.delivery_zone_id) ?? "zona"}]` : ""}`
    ).join(" · ");
    fleetLines.push(`- ${staffNames.get(driverId) ?? "cadete"}: ${items}`);
  }

  const systemPrompt = buildSystemPrompt(biz, commandments ?? [], lessonsArr, zones);
  const userPrompt = buildUserPrompt(order, history, fleetLines, biz);

  const anthropic = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY")! });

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
    await supabase.from("vespa_api_usage").insert({ edge_function: "vespa-resolve", model: MODEL, cost_usd: 0, error_message: errMsg.slice(0, 500) });
    return jsonRes({ error: "claude_api_failed", details: errMsg }, 500);
  }

  const rawText = response.content
    .filter((b: any) => b.type === "text")
    .map((b: any) => b.text)
    .join("")
    .trim();
  const cost = calcCost(response.usage);

  let result: any;
  try {
    result = JSON.parse(rawText);
  } catch (e) {
    await supabase.from("vespa_api_usage").insert({
      edge_function: "vespa-resolve", model: MODEL,
      tokens_input: response.usage.input_tokens, tokens_output: response.usage.output_tokens,
      cost_usd: cost,
      error_message: "json_parse_failed",
      error_details: { raw_text: rawText.slice(0, 1500), parse_error: String(e) },
    });
    return jsonRes({ error: "json_parse_failed", raw_text_preview: rawText.slice(0, 300) }, 500);
  }

  if (result.suggested_zone_id && !validZoneIds.has(result.suggested_zone_id)) {
    result.suggested_zone_id = null; result.zone_name = null;
    if (result.recommended_action === "apply_zone") result.recommended_action = "ask_customer";
  }

  // Mapear números de lecciones → ids
  const appliedIds = Array.isArray(result.applied_lesson_numbers)
    ? result.applied_lesson_numbers.map((n: number) => lessonsArr[n - 1]?.id).filter(Boolean)
    : [];

  // VARA (item 1, mig 102): gating por UMBRAL DINÁMICO POR TIPO (palanca dura) + noop.
  // El umbral sube con los rechazos recientes del tipo (recommended_action); 3 cerrojos en la
  // vista v_vespa_reputacion (muestra ≥5, techo 0.85, ventana móvil). NADA de descarte
  // silencioso: lo suprimido se PERSISTE con surface_threshold + suppressed_reason (auditable).
  const _norm = (s: unknown) => (s ?? "").toString().toLowerCase().replace(/\s+/g, " ").trim();
  const reformatNoop = result.recommended_action === "retry_geocode" &&
    (!result.reformatted_address || _norm(result.reformatted_address) === _norm(order.delivery_address));
  let surfaceThreshold = 0.5; // umbral vigente del tipo (vista = fuente única; default 0.5)
  if (result.recommended_action) {
    const { data: rep } = await supabase.from("v_vespa_reputacion")
      .select("umbral_vigente").eq("tipo", result.recommended_action).maybeSingle();
    if (rep && rep.umbral_vigente != null) surfaceThreshold = Number(rep.umbral_vigente);
  }
  const _conf = Number(result.confidence) || 0;
  let suggestionStatus = "pending";
  let suppressedReason: string | null = null;
  if (reformatNoop) { suggestionStatus = "suppressed"; suppressedReason = "reformat_noop"; }
  else if (_conf < surfaceThreshold) { suggestionStatus = "suppressed"; suppressedReason = "below_type_threshold"; }

  // Guardar sugerencia
  const { data: sugg } = await supabase.from("vespa_suggestions").insert({
    order_id: order.id,
    suggested_zone_id: result.suggested_zone_id ?? null,
    zone_name: result.zone_name ?? null,
    confidence: result.confidence ?? null,
    reasoning: result.reasoning ?? null,
    reformatted_address: result.reformatted_address ?? null,
    recommended_action: result.recommended_action ?? null,
    applied_lesson_ids: appliedIds.length ? appliedIds : null,
    priority_note: result.priority_note ?? null,
    source,
    status: suggestionStatus,
    surface_threshold: surfaceThreshold,
    suppressed_reason: suppressedReason,
  }).select("id").single();

  await supabase.from("vespa_api_usage").insert({
    edge_function: "vespa-resolve", model: MODEL,
    tokens_input: response.usage.input_tokens, tokens_output: response.usage.output_tokens,
    tokens_cache_creation: response.usage.cache_creation_input_tokens ?? 0,
    tokens_cache_read: response.usage.cache_read_input_tokens ?? 0,
    cost_usd: cost,
  });

  return jsonRes({
    suggestion_id: sugg?.id ?? null,
    order_id: order.id,
    order_number: order.order_number,
    address: order.delivery_address,
    suggestion: result,
    applied_lesson_ids: appliedIds,
    history_used: history.length,
    fleet_drivers: byDriver.size,
    source,
    cost_usd: cost,
  });
});
