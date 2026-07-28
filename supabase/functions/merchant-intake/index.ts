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
// v5 (23-jul): HORA PACTADA — acepta delivery.scheduled_for / body.scheduled_for (HH:MM)
//              y lo persiste en orders.scheduled_for (la misma columna que usa 737 Online).
// v6 (23-jul): list_origins devuelve vision_enabled (gate de sombra de la boca 1, mig 120).
// v7 (23-jul): ACEPTACIÓN CON TIEMPO (mig 121) — réplica del flujo de Online:
//   · credencial KEY = pedido PROPIO → nace 'confirmed' (nadie se acepta a sí mismo);
//     credencial ALIAS = externo → nace 'pending' si intake_acceptance_mode='required'.
//   · sender {phone} del que carga (obligatorio en required-vía-alias) → memoria de
//     frecuente en intake_senders (espejo de la libreta) + listo para aviso WA futuro.
//   · acción order_status (página de estados vivos del intake, polling 8s, RLS-safe).
//   · acción sender_lookup (autocompleta al remitente frecuente, rate-limited).
// v8 (23-jul): AVISO WHATSAPP (mig 122) — orders.sender_phone_digits: el teléfono del
//   remitente viaja en el pedido para que despacho/app armen el wa.me al aceptar/rechazar.
// v9 (28-jul): save_origin — precarga de negocios frecuentes (tres puertas, misma libreta).
// v10 (28-jul, laudo prop. 3): pedido propio por alias — remitente == staff cadete activo
//   del tenant → nace 'confirmed' + driver_id auto-asignado (nadie se acepta a sí mismo).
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

// v8: teléfono argentino a dígitos sin 549/54/0/15 (espejo EXACTO de argPhoneD del intake-form).
function argPhoneDigits(raw: string): string {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.slice(0, 3) === "549") d = d.slice(3);
  else if (d.slice(0, 2) === "54" && d.length > 10) d = d.slice(2);
  d = d.replace(/^0+/, "");
  if (d.length > 10) {
    const m = d.match(/^(\d{2,4})15(\d{6,8})$/);
    if (m && (m[1] + m[2]).length >= 10) d = m[1] + m[2];
  }
  return d;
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

// Rate-limit in-memory por IP para lookup_customer (20/min por instance; se resetea en cold start).
const LOOKUP_WINDOW_MS = 60_000;
const LOOKUP_MAX = 20;
const lookupBuckets = new Map<string, number[]>();
function checkLookupRate(ip: string): boolean {
  const now = Date.now();
  const fresh = (lookupBuckets.get(ip) ?? []).filter((t) => now - t < LOOKUP_WINDOW_MS);
  if (fresh.length >= LOOKUP_MAX) { lookupBuckets.set(ip, fresh); return false; }
  fresh.push(now);
  lookupBuckets.set(ip, fresh);
  if (lookupBuckets.size > 1000) {
    for (const [k, v] of lookupBuckets) {
      if (v.every((t) => now - t >= LOOKUP_WINDOW_MS)) lookupBuckets.delete(k);
    }
  }
  return true;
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
    // v7: se trackea POR QUÉ credencial entró — KEY = el dueño del tenant (despacho/app)
    // → pedido PROPIO; ALIAS = boca pública → externo. Distinción server-side honesta.
    let integration: Record<string, unknown> | null = null;
    let authVia: "key" | "slug" | null = null;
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
      if (integ && integ[0]) { integration = integ[0]; authVia = "key"; }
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
        if (integ2 && integ2[0]) { integration = integ2[0]; authVia = "slug"; }
      }
    }
    if (!integration) {
      return json({ ok: false, error: apiKey ? "api_key_invalid" : "alias_invalid" }, 401);
    }
    const businessId = integration.business_id as string;
    const source = integration.source as string; // fuente de verdad = la integración, no el body

    // ── 2) read-path liviano: list_origins ──
    // El form (intake-form.html) llama esto al cargar con la api_key del ?comercio=<key> para poblar
    // el dropdown de pizzería/origen. Devuelve origins (labels) + origins_meta (label →
    // {address, phone, tipo}) — regla "no preguntar lo que el canal ya sabe".
    if (String(body.action ?? "").trim() === "list_origins") {
      const { data: bc, error: bcErr } = await supabase
        .from("business_config")
        .select("origins, origins_meta, intake_vision_enabled, intake_acceptance_mode")
        .eq("id", businessId)
        .limit(1);
      if (bcErr) {
        return json({ ok: false, error: "origins_lookup_failed", detail: bcErr.message }, 500);
      }
      const origins = bc && bc[0] && Array.isArray(bc[0].origins) ? bc[0].origins : [];
      const originsMeta = bc && bc[0] && bc[0].origins_meta && typeof bc[0].origins_meta === "object"
        ? bc[0].origins_meta
        : {};
      // v6 (boca 1 en sombra): el form muestra el botón del lector SOLO si el tenant
      // está habilitado (mig 120) — nunca un botón muerto para el resto.
      const visionEnabled = !!(bc && bc[0] && (bc[0] as Record<string, unknown>).intake_vision_enabled);
      // v7: el form necesita saber el modo (teléfono del remitente obligatorio en
      // required-vía-alias) y por qué credencial entró.
      const acceptanceMode = (bc && bc[0] && (bc[0] as Record<string, unknown>).intake_acceptance_mode) || "required";
      return json({ ok: true, origins, origins_meta: originsMeta, vision_enabled: visionEnabled, acceptance_mode: acceptanceMode, auth_via: authVia });
    }

    // ── 2-bis) write-path liviano: save_origin (v9, 28-jul — precarga de frecuentes) ──
    // Tres puertas a la MISMA libreta (origins/origins_meta): aprende sola al crear
    // pedido (abajo), se busca al tipear (list_origins) y se PRECARGA acá (paso del
    // alta del cadete + Perfil "Mis negocios frecuentes"). Tenant-scoped por la
    // credencial de siempre (key o alias) — jamás cross-tenant. Mismo merge fail-soft
    // que el aprendizaje del pedido; cap 200 para que el alias público no infle la lista.
    if (String(body.action ?? "").trim() === "save_origin") {
      const name = String(body.name ?? "").trim().slice(0, 80);
      if (!name) return json({ ok: false, error: "name_required" }, 400);
      const addr = String(body.address ?? "").trim().slice(0, 200) || null;
      const phone = String(body.phone ?? "").replace(/\D/g, "").slice(0, 15) || null;
      const tipo = String(body.tipo ?? "").trim().toLowerCase().slice(0, 20) || null;
      const { data: bc, error: bcErr } = await supabase
        .from("business_config")
        .select("origins, origins_meta")
        .eq("id", businessId)
        .limit(1);
      if (bcErr) return json({ ok: false, error: "origins_lookup_failed" }, 500);
      const current = bc?.[0] && Array.isArray(bc[0].origins) ? [...bc[0].origins] : [];
      const meta = bc?.[0]?.origins_meta && typeof bc[0].origins_meta === "object"
        ? { ...(bc[0].origins_meta as Record<string, unknown>) }
        : {};
      const already = current.some((o) => String(o).trim().toLowerCase() === name.toLowerCase());
      if (!already && current.length >= 200) return json({ ok: false, error: "origins_cap" }, 400);
      const prevMeta = (meta[name] ?? {}) as Record<string, unknown>;
      meta[name] = {
        address: addr ?? prevMeta.address ?? null,
        phone: phone ?? prevMeta.phone ?? null,
        tipo: tipo ?? prevMeta.tipo ?? "comercio",
      };
      const { error: upErr } = await supabase
        .from("business_config")
        .update({ origins: already ? current : [...current, name], origins_meta: meta })
        .eq("id", businessId);
      if (upErr) return json({ ok: false, error: "save_failed" }, 500);
      return json({ ok: true, saved: name, total_origins: already ? current.length : current.length + 1 });
    }

    // ── 2-ter) v7 · order_status: la página de estados vivos del intake (polling 8s).
    // Scopeado por la credencial (RLS-safe): solo pedidos del MISMO tenant.
    if (String(body.action ?? "").trim() === "order_status") {
      const orderId = String(body.order_id ?? "").trim();
      if (!orderId) return json({ ok: false, error: "order_id_required" }, 400);
      const { data: ord } = await supabase
        .from("orders")
        .select("id, order_number, status, accepted_at, accepted_eta_minutes, rejected_reason, scheduled_for, delivering_at, delivered_at, delivery_address, created_at")
        .eq("id", orderId)
        .eq("business_id", businessId)
        .limit(1);
      if (!ord || !ord[0]) return json({ ok: false, error: "order_not_found" }, 404);
      const o = ord[0] as Record<string, unknown>;
      // v11 (dale 28-jul, hueco Ana opción b): con el pedido PENDIENTE, la página de
      // estados vivos ofrece "¿Tarda? Avisale por WhatsApp" → necesita el teléfono
      // del tenant (su contacto comercial — el remitente ya tiene su link).
      let bizPhone: string | null = null;
      if (String(o.status) === "pending") {
        const { data: bp } = await supabase.from("business_config")
          .select("phone").eq("id", businessId).limit(1);
        const digits = bp?.[0]?.phone ? String(bp[0].phone).replace(/\D/g, "") : "";
        bizPhone = digits.length >= 8 ? digits : null;
      }
      return json({
        ok: true,
        order_number: o.order_number, status: o.status,
        accepted_at: o.accepted_at, accepted_eta_minutes: o.accepted_eta_minutes,
        rejected_reason: o.rejected_reason, scheduled_for: o.scheduled_for,
        delivering_at: o.delivering_at, delivered_at: o.delivered_at,
        delivery_address: o.delivery_address, created_at: o.created_at,
        business_phone: bizPhone,
      });
    }

    // ── 2-quater) v7 · sender_lookup: memoria de frecuente del REMITENTE (rate-limited).
    if (String(body.action ?? "").trim() === "sender_lookup") {
      const digits = String(body.phone ?? "").replace(/\D/g, "");
      if (digits.length < 8) return json({ ok: false, error: "phone_too_short" }, 400);
      const ip = req.headers.get("cf-connecting-ip") ||
        (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
      if (!checkLookupRate(ip)) return json({ ok: false, error: "too_many_requests" }, 429);
      const { data: snd } = await supabase
        .from("intake_senders")
        .select("name, address, origin_label")
        .eq("business_id", businessId)
        .like("phone_digits", `%${digits.slice(-8)}`)
        .limit(1);
      if (snd && snd[0]) {
        return json({ ok: true, found: true, name: snd[0].name, address: snd[0].address, origin_label: snd[0].origin_label });
      }
      return json({ ok: true, found: false });
    }

    // ── 2-bis) lookup_customer (rediseño intake 22-jul, diseño aprobado por Nico) ──
    // Reconocimiento del destinatario por teléfono, SCOPEADO AL TENANT de la credencial.
    // La garantía de privacidad es el WHERE business_id explícito (customers NO está en RLS
    // enforcing — deuda nombrada aparte). Guardas: ≥8 dígitos (un teléfono completo = a lo
    // sumo UN match, sin búsqueda parcial ni listas) + rate-limit por IP + log observable.
    // Fuente: intake_recipients (libreta por tenant) con fallback SOLO-LECTURA a customers
    // del MISMO tenant (7Tres7 arranca con memoria). Devuelve el mínimo: name/address/notes.
    if (String(body.action ?? "").trim() === "lookup_customer") {
      const digits = String(body.phone ?? "").replace(/\D/g, "");
      if (digits.length < 8) {
        return json({ ok: false, error: "phone_too_short" }, 400);
      }
      const ip =
        req.headers.get("cf-connecting-ip") ||
        (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() ||
        "unknown";
      if (!checkLookupRate(ip)) {
        return json({ ok: false, error: "too_many_requests" }, 429);
      }
      const last8 = digits.slice(-8);
      let found = false, name: string | null = null, address: string | null = null,
        notes: string | null = null, src: string | null = null;
      const { data: rec } = await supabase
        .from("intake_recipients")
        .select("name, address, notes")
        .eq("business_id", businessId)
        .like("phone_digits", `%${last8}`)
        .limit(1);
      if (rec && rec[0]) {
        found = true; src = "libreta";
        name = rec[0].name as string | null;
        address = rec[0].address as string | null;
        notes = rec[0].notes as string | null;
      } else {
        const { data: cust } = await supabase
          .from("customers")
          .select("name, address, address_notes")
          .eq("business_id", businessId)
          .ilike("phone", `%${last8}`)
          .limit(1);
        if (cust && cust[0]) {
          found = true; src = "historial";
          name = cust[0].name as string | null;
          address = cust[0].address as string | null;
          notes = cust[0].address_notes as string | null;
        }
      }
      // Log observable (pedido de Nico): tenant + match + IP + últimos 4 (privacidad). Fail-soft.
      try {
        await supabase.from("intake_lookup_log").insert({
          business_id: businessId, matched: found, ip, phone_last4: digits.slice(-4),
        });
      } catch (_e) { /* el lookup no se cae por el log */ }
      return json({ ok: true, found, name, address, notes, source: src });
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
    // 22-jul: teléfono de contacto del retiro (opcional, solo orígenes nuevos) + tipo (chip).
    // Se aprenden junto al origen (origins_meta) — regla "no preguntar lo que el canal ya sabe".
    const pickupPhone = String(pickup.telefono ?? pickup.phone ?? "").replace(/\D/g, "") || null;
    const pickupTipo = String(pickup.tipo ?? body.origin_tipo ?? "").trim().toLowerCase() || null;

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

    // HORA PACTADA (reloj 23-jul): HH:MM texto → orders.scheduled_for (la MISMA columna
    // que usa 737 Online; todo el ecosistema la entiende). El form ya valida el margen
    // de 45 min; acá solo se sanea el formato (defensa liviana, no re-validamos contra
    // el reloj del server para no rebotar por skew).
    const schedRaw = String(body.scheduled_for ?? delivery.scheduled_for ?? "").trim();
    const schedM = /^(\d{1,2}):(\d{2})$/.exec(schedRaw);
    const scheduledFor = schedM && Number(schedM[1]) <= 23 && Number(schedM[2]) <= 59
      ? `${String(Number(schedM[1])).padStart(2, "0")}:${schedM[2]}`
      : null;

    // coords opcionales; si no vienen, el trigger de INSERT existente encola el geocode async.
    const deliveryLat = body.delivery_lat != null ? Number(body.delivery_lat)
      : delivery.lat != null ? Number(delivery.lat)
      : null;
    const deliveryLng = body.delivery_lng != null ? Number(body.delivery_lng)
      : delivery.lng != null ? Number(delivery.lng)
      : null;

    // ── v7 · ACEPTACIÓN CON TIEMPO (mig 121) ──
    // Regla: KEY = pedido PROPIO (despacho/app del dueño) → 'confirmed' como siempre.
    //        ALIAS = externo → 'pending' si el tenant tiene intake_acceptance_mode='required'.
    const sender = (body.sender ?? {}) as Record<string, unknown>;
    // v8: normalización sin-0-sin-15 TAMBIÉN server-side (espejo de argPhoneD del form).
    // El form ya manda limpio, pero una integración por API puede mandar "0299915..." y
    // ese crudo rompería el wa.me del aviso (el slice(-10) agarraría el 15 adentro).
    const senderPhone = argPhoneDigits(String(sender.phone ?? body.sender_phone ?? ""));
    let initialStatus = "confirmed";
    let selfDriverId: string | null = null;
    if (authVia === "slug") {
      // v10 (laudo 28-jul, prop. 3): pedido PROPIO por alias — si el remitente ES un
      // staff cadete activo del tenant (el dueño cargando en su superficie), nace
      // 'confirmed' y AUTO-ASIGNADO (driver_id, REGLA 1) — nadie se acepta a sí mismo.
      if (senderPhone.length >= 8) {
        const { data: own } = await supabase
          .from("staff")
          .select("id, role, phone")
          .eq("business_id", businessId)
          .eq("is_active", true);
        const suf = senderPhone.slice(-10);
        const match = (own ?? []).find((s) =>
          argPhoneDigits(String((s as Record<string, unknown>).phone ?? "")).slice(-10) === suf,
        );
        if (match && String((match as Record<string, unknown>).role ?? "").toLowerCase() === "cadete") {
          selfDriverId = (match as Record<string, unknown>).id as string;
        }
      }
      if (!selfDriverId) {
        const { data: modeRow } = await supabase.from("business_config")
          .select("intake_acceptance_mode").eq("id", businessId).limit(1);
        const mode = (modeRow && modeRow[0] && (modeRow[0] as Record<string, unknown>).intake_acceptance_mode) || "required";
        if (mode === "required") {
          // El teléfono del remitente es el canal de respuesta → obligatorio acá.
          if (senderPhone.length < 8) {
            return json({ ok: false, error: "sender_phone_required" }, 400);
          }
          initialStatus = "pending";
        }
      }
    }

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
      status: initialStatus, // v7: 'pending' (aceptación) o 'confirmed' (propio/direct)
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
    if (scheduledFor) insertRow.scheduled_for = scheduledFor;
    // v8 (mig 122): el teléfono del remitente viaja EN el pedido — es el destino del
    // aviso wa.me al aceptar/rechazar (despacho/app). Sin teléfono (direct) queda NULL.
    if (senderPhone.length >= 8) insertRow.sender_phone_digits = senderPhone;
    // v10: pedido propio del dueño → auto-asignado (el trigger deriva assigned_to, REGLA 1).
    if (selfDriverId) insertRow.driver_id = selfDriverId;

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

    // Origen nuevo para el tenant → crecé origins + origins_meta (label → {address, phone, tipo}).
    // Va DESPUÉS del insert exitoso (un pedido que no se insertó no ensucia la lista). Fail-soft.
    if (originLabel) {
      try {
        const { data: bc } = await supabase
          .from("business_config")
          .select("origins, origins_meta")
          .eq("id", businessId)
          .limit(1);
        const current: string[] = bc && bc[0] && Array.isArray(bc[0].origins)
          ? (bc[0].origins as string[])
          : [];
        const meta: Record<string, unknown> = bc && bc[0] && bc[0].origins_meta && typeof bc[0].origins_meta === "object"
          ? { ...(bc[0].origins_meta as Record<string, unknown>) }
          : {};
        const already = current.some(
          (o) => String(o).trim().toLowerCase() === originLabel.toLowerCase(),
        );
        const prevMeta = (meta[originLabel] ?? {}) as Record<string, unknown>;
        meta[originLabel] = {
          address: pickupAddress ?? prevMeta.address ?? null,
          phone: pickupPhone ?? prevMeta.phone ?? null,
          tipo: pickupTipo ?? prevMeta.tipo ?? null,
        };
        await supabase
          .from("business_config")
          .update({
            origins: already ? current : [...current, originLabel],
            origins_meta: meta,
          })
          .eq("id", businessId);
      } catch (_e) {
        // ignorar: el pedido ya está; la lista se recupera en el próximo alta con ese origen.
      }
    }

    // 22-jul: LIBRETA por tenant — upsert del destinatario (clave compuesta nativa
    // business_id+phone_digits: dos tenants con el mismo teléfono = dos filas; customers,
    // la identidad global del ecosistema, NO se toca). Fail-soft: el pedido ya está.
    const custDigits = custPhone.replace(/\D/g, "");
    if (custDigits.length >= 8) {
      try {
        await supabase.from("intake_recipients").upsert(
          {
            business_id: businessId,
            phone_digits: custDigits,
            name: custName || null,
            address: custAddress,
            notes: notas,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "business_id,phone_digits" },
        );
      } catch (_e) { /* la libreta no frena el pedido */ }
    }

    // v7: MEMORIA DE FRECUENTE del remitente (espejo de la libreta). El nombre/dirección
    // habituales = el origen que cargó. Fail-soft: el pedido ya está.
    if (senderPhone.length >= 8) {
      try {
        await supabase.from("intake_senders").upsert(
          {
            business_id: businessId,
            phone_digits: senderPhone,
            name: originLabel || null,
            address: pickupAddress,
            origin_label: originLabel || null,
            last_order_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "business_id,phone_digits" },
        );
      } catch (_e) { /* la memoria no frena el pedido */ }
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
