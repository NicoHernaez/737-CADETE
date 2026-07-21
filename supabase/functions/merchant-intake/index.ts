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
//   3. Acción liviana `list_origins`: devuelve business_config.origins del tenant (para poblar el
//      dropdown de pizzería/origen en el form) — no crea pedido.
//   4. Idempotencia por (business_id, source, external_order_id): si ya existe, devuelve el mismo order.
//   5. INSERT en orders (status inicial 'confirmed', delivery_type='delivery') respetando REGLA 1
//      (NO escribe assigned_to; driver_id queda NULL → lo asigna el flujo de despacho de siempre).
//   6. Devuelve { ok, order_id, status, external_order_id, idempotent }.
//
// Guardrails (feedback_server_action_throw_enmascarado_skew): SIEMPRE responde JSON { ok, ... }.
// Errores blandos (validación/auth) → { ok:false, error } con 4xx, nunca un 500 opaco ni un throw.
//
// verify_jwt: false (la auth es la api_key del adaptador, no un JWT de Supabase). CORS abierto.
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-merchant-key",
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

// orders.payment_method es un ENUM. Los valores del form/doc ('efectivo', 'transferencia', 'mp_app'…)
// NO son labels válidos del enum → hay que mapearlos. Desconocido → null (nunca crashear el insert).
function mapPaymentMethod(v: string): string | null {
  const m = v.trim().toLowerCase();
  if (!m) return null;
  const map: Record<string, string> = {
    efectivo: "cash", cash: "cash",
    transferencia: "transfer", transfer: "transfer",
    mp_app: "mercadopago", mp: "mercadopago", mercadopago: "mercadopago",
    qr: "qr",
    cuenta_corriente: "cuenta_corriente",
    debito: "debito", debit_card: "debit_card",
    credito: "credito", credit_card: "credit_card",
    prepaga: "prepaga", prepaid_card: "prepaid_card",
  };
  return map[m] ?? null;
}

// orders.payment_status es un ENUM (pending/approved/rejected/refunded). El "cobro" del form
// (pagado/a_cobrar/cuenta_corriente) se traduce al enum más cercano. Desconocido → null.
function mapPaymentStatus(v: string): string | null {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  const map: Record<string, string> = {
    pagado: "approved", approved: "approved",
    a_cobrar: "pending", pending: "pending",
    cuenta_corriente: "pending",
    rejected: "rejected", refunded: "refunded",
  };
  return map[s] ?? null;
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

  // api_key de la integración. Prioridad IMPORTANTE (form↔edge):
  //   1. x-merchant-key  — el form/browser manda la merchant key acá (su Authorization/apikey ya
  //      llevan el ANON JWT del gateway de Supabase, que NO es la merchant key).
  //   2. body.api_key    — adaptadores que no pueden setear headers.
  //   3. Authorization: Bearer …  — adaptadores server-side (contrato doc): la merchant key va acá.
  // El bearer va ÚLTIMO a propósito: si fuera primero, el ANON JWT del browser se tomaría como
  // merchant key y todo submit del form daría api_key_invalid.
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const apiKey = (
    (req.headers.get("x-merchant-key") ?? "").trim() ||
    (typeof body.api_key === "string" ? body.api_key.trim() : "") ||
    bearer
  ).trim();
  // MIG 116: alias público de SOLO-CARGA (app.cadeteok.com/<slug>). Segunda credencial:
  // el slug resuelve a la INTEGRACIÓN server-side — la key hasheada nunca viaja ni se expone.
  // Permite exactamente lo mismo que la key vía form (crear pedido / list_origins), nada más.
  const intakeSlug = (typeof body.intake_slug === "string" ? body.intake_slug.trim().toLowerCase() : "");
  if (!apiKey && !intakeSlug) {
    return json({ ok: false, error: "api_key_required" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  try {
    // ── 1) autenticar: api_key (hash) o alias de solo-carga (mig 116) ──
    let integration: Record<string, unknown> | null = null;
    if (apiKey) {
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
      if (integ && integ[0]) integration = integ[0];
    }
    if (!integration && intakeSlug) {
      const { data: ali, error: aliErr } = await supabase
        .from("intake_aliases")
        .select("integration_id")
        .eq("slug", intakeSlug)
        .eq("is_active", true)
        .limit(1);
      if (aliErr) {
        return json({ ok: false, error: "alias_lookup_failed", detail: aliErr.message }, 500);
      }
      if (ali && ali[0]) {
        const { data: integ2, error: integ2Err } = await supabase
          .from("merchant_integrations")
          .select("id, business_id, source, activo")
          .eq("id", ali[0].integration_id as string)
          .eq("activo", true)
          .limit(1);
        if (integ2Err) {
          return json({ ok: false, error: "auth_lookup_failed", detail: integ2Err.message }, 500);
        }
        if (integ2 && integ2[0]) integration = integ2[0];
      }
    }
    if (!integration) {
      return json({ ok: false, error: apiKey ? "api_key_invalid" : "alias_invalid" }, 401);
    }
    const businessId = integration.business_id as string;
    const source = integration.source as string; // fuente de verdad = la integración, no el body

    // ── 2) read-path liviano: list_origins ──
    // El form (intake-form.html) llama esto al cargar con la api_key del ?comercio=<key> para poblar
    // el dropdown de pizzería/origen. Devuelve el array business_config.origins del tenant.
    if (String(body.action ?? "").trim() === "list_origins") {
      const { data: bc, error: bcErr } = await supabase
        .from("business_config")
        .select("origins")
        .eq("id", businessId)
        .limit(1);
      if (bcErr) {
        return json({ ok: false, error: "origins_lookup_failed", detail: bcErr.message }, 500);
      }
      const origins = bc && bc[0] && Array.isArray(bc[0].origins) ? bc[0].origins : [];
      return json({ ok: true, origins });
    }

    // A partir de acá es alta de pedido → external_order_id es obligatorio (idempotencia).
    const externalOrderId = String(
      body.external_order_id ?? body.external_id ?? "",
    ).trim();
    if (!externalOrderId) {
      return json({ ok: false, error: "external_order_id_required" }, 400);
    }

    // ── 3) idempotencia (business_id, source, external_order_id) ──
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

    // ── 4) normalizar el payload canónico ──
    const customer = (body.customer ?? {}) as Record<string, unknown>;
    const delivery = (body.delivery ?? {}) as Record<string, unknown>;
    const pickup = (body.pickup ?? {}) as Record<string, unknown>;

    const custName = String(
      customer.nombre ?? customer.name ?? "",
    ).trim();
    const custPhone = String(
      customer.telefono ?? customer.phone ?? "",
    ).trim();
    // FIX 1: la dirección de entrega puede venir a la raíz (server-side) O anidada en `delivery`
    // (form manual: body.delivery.address). Backward-compatible: se prueban todas las variantes.
    const custAddress = String(
      customer.direccion ??
        customer.address ??
        body.delivery_address ??
        delivery.address ??
        delivery.direccion ??
        "",
    ).trim();

    if (!custAddress) {
      return json({ ok: false, error: "delivery_address_required" }, 400);
    }

    // FIX 2: retiro (pickup) — para una cadetería multi-comercio el retiro varía y es esencial.
    // Se GUARDA en orders.pickup_address / pickup_notes. (Mostrarlo en la card del cadete vive en
    // index.html → paso aparte, NO en este edge.)
    const pickupAddress = String(
      pickup.direccion ?? pickup.address ?? pickup.addr ?? "",
    ).trim() || null;
    const pickupNotes = String(
      pickup.nota ?? pickup.note ?? pickup.notas ?? pickup.notes ?? "",
    ).trim() || null;

    // FIX 3: origen/pizzería elegida → orders.origin_label. Si es un valor nuevo que no está en
    // business_config.origins de ese tenant, se APPENDlea para que la lista crezca sola.
    const originLabel = String(body.origin ?? body.origen ?? "").trim() || null;

    // customer_notes en el formato que parsea la app del cadete: "Nombre: X | Tel: Y".
    const customerNotes = [
      custName ? `Nombre: ${custName}` : "",
      custPhone ? `Tel: ${custPhone}` : "",
    ]
      .filter(Boolean)
      .join(" | ");

    const payment = (body.payment ?? {}) as Record<string, unknown>;
    const paymentMethod = mapPaymentMethod(String(payment.metodo ?? payment.method ?? ""));
    const paymentStatus = mapPaymentStatus(String(payment.estado ?? payment.status ?? ""));

    // items: la columna orders.items es JSONB ARRAY (la card del cadete la parsea como array y hace
    // JSON.parse si viniera string). Guardamos el texto libre como un ítem para no romper el render
    // ni violar el NOT NULL de la columna (una string escalar la haría crashear en JSON.parse).
    const itemsText = itemsToText(body.items ?? body.items_text);
    const itemsJson = itemsText ? [{ name: itemsText, quantity: 1 }] : [];

    // subtotal y total son NOT NULL (sin default) en orders → default 0 si el origen no manda monto.
    // El intake no desglosa líneas: subtotal = total (delivery_fee queda NULL).
    const totalNum = body.total != null && Number.isFinite(Number(body.total))
      ? Number(body.total)
      : 0;
    const notas = String(body.notas ?? body.notes ?? body.delivery_notes ?? delivery.notes ?? delivery.nota ?? "").trim() || null;

    // coords opcionales; si no vienen, el trigger de INSERT existente encola el geocode async.
    const deliveryLat = body.delivery_lat != null ? Number(body.delivery_lat)
      : delivery.lat != null ? Number(delivery.lat)
      : null;
    const deliveryLng = body.delivery_lng != null ? Number(body.delivery_lng)
      : delivery.lng != null ? Number(delivery.lng)
      : null;

    // ── 5) INSERT en orders ──
    // REGLA 1: NO se escribe assigned_to (lo deriva el trigger cuando se asigne driver_id).
    //          driver_id queda NULL → el pedido entra al flujo de despacho de siempre.
    // status inicial 'confirmed': el origen ya confirmó el pedido → aparece listo para
    //          dispatch_orders_batch (status IN confirmed/preparing).
    // order_number NO se setea a mano: la columna es integer con default nextval(secuencia); dejar
    //          que la DB lo asigne (igual que todo pedido de Caja/Online).
    const insertRow: Record<string, unknown> = {
      business_id: businessId,
      external_order_id: externalOrderId,
      external_source: source,
      status: "confirmed",
      delivery_type: "delivery",
      delivery_address: custAddress,
      delivery_notes: notas,
      customer_notes: customerNotes || null,
      items: itemsJson,
      subtotal: totalNum,
      total: totalNum,
      payment_method: paymentMethod,
      payment_status: paymentStatus,
      pickup_address: pickupAddress,
      pickup_notes: pickupNotes,
      origin_label: originLabel,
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

    // Origen nuevo para el tenant → crecé la lista business_config.origins (service role). Va DESPUÉS
    // del insert exitoso (un pedido que no se insertó no debe ensuciar la lista). Fail-soft.
    if (originLabel) {
      try {
        const { data: bc } = await supabase
          .from("business_config")
          .select("origins")
          .eq("id", businessId)
          .limit(1);
        const current: string[] = bc && bc[0] && Array.isArray(bc[0].origins)
          ? (bc[0].origins as string[])
          : [];
        const already = current.some(
          (o) => String(o).trim().toLowerCase() === originLabel.toLowerCase(),
        );
        if (!already) {
          await supabase
            .from("business_config")
            .update({ origins: [...current, originLabel] })
            .eq("id", businessId);
        }
      } catch (_e) {
        // ignorar: el pedido ya está; la lista se recupera en el próximo alta con ese origen.
      }
    }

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
