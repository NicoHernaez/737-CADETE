// ============================================================
// Edge Function: merchant-intake
// ============================================================
// NÚCLEO de los PUENTES UNIVERSALES: el endpoint ÚNICO por el que cualquier comercio externo
// (VERDE, Tiendanube, WooCommerce, form/QR, ...) manda un pedido a Cadete OK.
// Contrato completo: docs/INTAKE-CANONICO.md · Arquitectura: docs/PUENTES-UNIVERSALES.md.
//
// Flujo:
//   1. POST con el pedido normalizado + api_key del adaptador.
//   2. Autentica la api_key contra merchant_integrations (SHA-256, activo) → business_id + source.
//   3. Idempotencia por (business_id, source, external_order_id): si ya existe, devuelve el mismo order.
//   4. INSERT en orders (status inicial 'confirmed', delivery_type='delivery') respetando REGLA 1
//      (NO escribe assigned_to; driver_id queda NULL → lo asigna el flujo de despacho de siempre).
//   5. Devuelve { ok, order_id, status, external_order_id, idempotent }.
//
// Guardrails (feedback_server_action_throw_enmascarado_skew): SIEMPRE responde JSON { ok, ... }.
// Errores blandos (validación/auth) → { ok:false, error } con 4xx, nunca un 500 opaco ni un throw.
//
// ⚠️  GATED A ETAPA 2: no deployar hasta que los triggers de orders estén scopeados por tenant
//     (create_print_jobs_for_order / trigger_update_customer_stats). Ver docs/INTAKE-CANONICO.md.
//
// verify_jwt: false (la auth es la api_key del adaptador, no un JWT de Supabase). CORS abierto.
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });

// SHA-256 hex de la api key (mismo algoritmo con el que se guarda api_key_hash en la tabla).
async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Normaliza items (texto plano o array) a UNA línea de texto para el cadete (doc: "items como texto").
function itemsToText(items: unknown): string {
  if (items == null) return "";
  if (typeof items === "string") return items.trim();
  if (Array.isArray(items)) {
    return items
      .map((it) => {
        if (it == null) return "";
        if (typeof it === "string") return it.trim();
        if (typeof it === "object") {
          const o = it as Record<string, unknown>;
          const qty = o.qty ?? o.cantidad ?? o.quantity ?? null;
          const name = o.name ?? o.nombre ?? o.title ?? o.descripcion ?? "";
          return [qty != null ? `${qty}` : "", String(name).trim()]
            .filter(Boolean)
            .join(" ");
        }
        return String(it);
      })
      .filter(Boolean)
      .join(" · ");
  }
  return String(items);
}

// Prefijo legible por origen para el order_number (distingue pedidos externos en la UI del cadete).
function sourcePrefix(source: string): string {
  const map: Record<string, string> = {
    verde: "VRD",
    tiendanube: "TN",
    woocommerce: "WOO",
    shopify: "SHOP",
    form: "FORM",
    mercadolibre: "ML",
    flex: "FLEX",
    otro: "EXT",
  };
  return map[source] ?? "EXT";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ ok: false, error: "method_not_allowed" }, 405);
  }

  // ── parseo del body ──
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  // api_key: header Bearer o campo del body (los adaptadores server-side prefieren header).
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const apiKey = (bearer || (body.api_key as string) || "").trim();
  if (!apiKey) {
    return json({ ok: false, error: "api_key_required" }, 401);
  }

  const externalOrderId = String(
    body.external_order_id ?? body.external_id ?? "",
  ).trim();
  if (!externalOrderId) {
    return json({ ok: false, error: "external_order_id_required" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  try {
    // ── 1) autenticar la api_key contra merchant_integrations ──
    const apiKeyHash = await sha256Hex(apiKey);
    const { data: integ, error: integErr } = await supabase
      .from("merchant_integrations")
      .select("id, business_id, source, activo")
      .eq("api_key_hash", apiKeyHash)
      .eq("activo", true)
      .limit(1);
    if (integErr) {
      return json({ ok: false, error: "auth_lookup_failed", detail: integErr.message }, 500);
    }
    if (!integ || !integ[0]) {
      return json({ ok: false, error: "api_key_invalid" }, 401);
    }
    const integration = integ[0];
    const businessId = integration.business_id as string;
    const source = integration.source as string; // fuente de verdad = la integración, no el body

    // ── 2) idempotencia (business_id, source, external_order_id) ──
    const { data: existing, error: existErr } = await supabase
      .from("orders")
      .select("id, status")
      .eq("business_id", businessId)
      .eq("external_source", source)
      .eq("external_order_id", externalOrderId)
      .limit(1);
    if (existErr) {
      return json({ ok: false, error: "idempotency_lookup_failed", detail: existErr.message }, 500);
    }
    if (existing && existing[0]) {
      return json({
        ok: true,
        order_id: existing[0].id,
        status: existing[0].status,
        external_order_id: externalOrderId,
        idempotent: true,
      });
    }

    // ── 3) normalizar el payload canónico ──
    const customer = (body.customer ?? {}) as Record<string, unknown>;
    const custName = String(
      customer.nombre ?? customer.name ?? "",
    ).trim();
    const custPhone = String(
      customer.telefono ?? customer.phone ?? "",
    ).trim();
    const custAddress = String(
      customer.direccion ?? customer.address ?? body.delivery_address ?? "",
    ).trim();

    if (!custAddress) {
      return json({ ok: false, error: "delivery_address_required" }, 400);
    }

    // customer_notes en el formato que parsea la app del cadete: "Nombre: X | Tel: Y".
    const customerNotes = [
      custName ? `Nombre: ${custName}` : "",
      custPhone ? `Tel: ${custPhone}` : "",
    ]
      .filter(Boolean)
      .join(" | ");

    const payment = (body.payment ?? {}) as Record<string, unknown>;
    const paymentMethod = String(
      payment.metodo ?? payment.method ?? "",
    ).trim() || null;
    const paymentStatus = String(
      payment.estado ?? payment.status ?? "",
    ).trim() || null;

    const itemsText = itemsToText(body.items ?? body.items_text);
    const total = body.total != null ? Number(body.total) : null;
    const notas = String(body.notas ?? body.notes ?? body.delivery_notes ?? "").trim() || null;

    // coords opcionales; si no vienen, el trigger de INSERT existente encola el geocode async.
    const deliveryLat = body.delivery_lat != null ? Number(body.delivery_lat)
      : ((body.delivery ?? {}) as Record<string, unknown>).lat != null
        ? Number(((body.delivery ?? {}) as Record<string, unknown>).lat)
        : null;
    const deliveryLng = body.delivery_lng != null ? Number(body.delivery_lng)
      : ((body.delivery ?? {}) as Record<string, unknown>).lng != null
        ? Number(((body.delivery ?? {}) as Record<string, unknown>).lng)
        : null;

    // order_number legible con prefijo por origen (no colisiona con la numeración de 7Tres7).
    const orderNumber = `${sourcePrefix(source)}-${externalOrderId}`.slice(0, 40);

    // ── 4) INSERT en orders ──
    // REGLA 1: NO se escribe assigned_to (lo deriva el trigger cuando se asigne driver_id).
    //          driver_id queda NULL → el pedido entra al flujo de despacho de siempre.
    // status inicial 'confirmed': el origen ya confirmó el pedido (VERDE envía en 'confirmado')
    //          → aparece listo para dispatch_orders_batch (status IN confirmed/preparing).
    const insertRow: Record<string, unknown> = {
      business_id: businessId,
      external_order_id: externalOrderId,
      external_source: source,
      order_number: orderNumber,
      status: "confirmed",
      delivery_type: "delivery",
      delivery_address: custAddress,
      delivery_notes: notas,
      customer_notes: customerNotes || null,
      items: itemsText || null,
      total: Number.isFinite(total as number) ? total : null,
      payment_method: paymentMethod,
      payment_status: paymentStatus,
    };
    if (Number.isFinite(deliveryLat as number)) insertRow.delivery_lat = deliveryLat;
    if (Number.isFinite(deliveryLng as number)) insertRow.delivery_lng = deliveryLng;

    const { data: inserted, error: insErr } = await supabase
      .from("orders")
      .insert(insertRow)
      .select("id, status")
      .limit(1);

    if (insErr) {
      // Carrera: dos requests del mismo pedido llegan juntos → el UNIQUE de idempotencia rebota
      // el segundo. Reintentar el lookup y devolver el existente (idempotente, no error).
      if (insErr.code === "23505") {
        const { data: race } = await supabase
          .from("orders")
          .select("id, status")
          .eq("business_id", businessId)
          .eq("external_source", source)
          .eq("external_order_id", externalOrderId)
          .limit(1);
        if (race && race[0]) {
          return json({
            ok: true,
            order_id: race[0].id,
            status: race[0].status,
            external_order_id: externalOrderId,
            idempotent: true,
          });
        }
      }
      return json({ ok: false, error: "insert_failed", detail: insErr.message }, 500);
    }

    const order = inserted![0];
    return json({
      ok: true,
      order_id: order.id,
      status: order.status,
      external_order_id: externalOrderId,
      idempotent: false,
    });
  } catch (e) {
    // Nunca un 500 opaco: el adaptador siempre recibe { ok:false, error } estructurado.
    return json({ ok: false, error: "exception", detail: (e as Error).message }, 500);
  }
});
