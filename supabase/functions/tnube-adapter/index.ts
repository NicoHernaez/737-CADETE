// ============================================================
// Edge Function: tnube-adapter  (Tiendanube / Nuvemshop <-> Cadete OK)
// ============================================================
// Adaptador de la "puerta e-commerce": una Tienda Nube instala la app de
// shipping carrier "Cadete OK" y sus pedidos salen a la calle con la flota
// local. TRADUCE el mundo Tiendanube al contrato del intake canonico
// (merchant-intake) y reporta el tracking de vuelta como fulfillment events.
//
// verify_jwt: false  (Tiendanube llama server-to-server sin JWT de Supabase;
// la seguridad la da el HMAC del webhook y el client_secret del OAuth).
//
// Tres rutas (una sola function, ruteo por ultimo segmento del path):
//
//   GET  /tnube-adapter/oauth   -> callback de instalacion OAuth. Cambia el
//                                  ?code por access_token, registra el carrier
//                                  + el webhook order/paid, y guarda todo en
//                                  merchant_integrations.external_config.
//   POST /tnube-adapter/rates   -> callback de cotizacion del checkout. Devuelve
//                                  las tarifas de Cadete OK (zonas del negocio) +
//                                  accepts_cod:true. Cacheado 15 min por TN.
//   POST /tnube-adapter/webhook -> receptor de order/paid. Valida HMAC
//                                  (x-linkedstore-hmac-sha256), lee la orden por
//                                  API, la traduce al contrato canonico y hace
//                                  POST a merchant-intake.
//
// El tracking de vuelta (confirmed->delivering->delivered) NO vive aca: lo
// dispara el dispatcher de status del nucleo (trigger orders.status) llamando a
// postFulfillmentEvent() -- exportada abajo para que ese dispatcher la reuse.
//
// Fuentes de la doc oficial Tiendanube (verificadas 06-jul-2026):
//   Shipping Carrier: https://tiendanube.github.io/api-documentation/resources/shipping-carrier
//   Webhooks:         https://tiendanube.github.io/api-documentation/resources/webhook
//   Auth (OAuth):     https://tiendanube.github.io/api-documentation/authentication
//   Order:            https://tiendanube.github.io/api-documentation/resources/order
//   Fulfillment:      https://tiendanube.github.io/api-documentation/resources/fulfillment-order
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// ---------- CORS ----------
// Las rutas rates/webhook son server-to-server (Tiendanube), oauth es un
// redirect de browser. Incluimos CORS por guardrail del ecosistema.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-linkedstore-hmac-sha256",
};

// ---------- Env ----------
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// Credenciales de la app en el Partners Portal de Tiendanube.
const TN_CLIENT_ID = Deno.env.get("TIENDANUBE_CLIENT_ID") ?? "";
const TN_CLIENT_SECRET = Deno.env.get("TIENDANUBE_CLIENT_SECRET") ?? "";
// URL publica de este mismo adaptador (para armar callback_url del carrier).
const ADAPTER_BASE = Deno.env.get("TNUBE_ADAPTER_BASE_URL") ??
  `${SUPABASE_URL}/functions/v1/tnube-adapter`;
// URL del intake canonico (otro agente lo construye en supabase/functions/merchant-intake).
const MERCHANT_INTAKE_URL = Deno.env.get("MERCHANT_INTAKE_URL") ??
  `${SUPABASE_URL}/functions/v1/merchant-intake`;
// URL del edge geocode (ya existe) para resolver lat/lng del destino.
const GEOCODE_URL = `${SUPABASE_URL}/functions/v1/geocode`;

const TN_API_BASE = "https://api.tiendanube.com/v1";
const TN_TOKEN_URL = "https://www.tiendanube.com/apps/authorize/token";
const USER_AGENT = "Cadete OK (soporte@cadeteok.com)"; // requerido por TN

const db = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
});

// ============================================================
// Helpers comunes
// ============================================================

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// Guardrail del ecosistema: nunca throw enmascarado. Siempre {ok,...}.
function ok(extra: Record<string, unknown> = {}) {
  return jsonRes({ ok: true, ...extra }, 200);
}
function fail(error: string, status = 400, extra: Record<string, unknown> = {}) {
  return jsonRes({ ok: false, error, ...extra }, status);
}

// HMAC-SHA256 hex del raw body con el client_secret de la app (doc TN: los
// webhooks firman con hash_hmac('sha256', body, APP_SECRET)).
async function hmacSha256Hex(rawBody: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(rawBody),
  );
  return [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Comparacion en tiempo constante (evita timing attacks en la verificacion HMAC).
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function haversine(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Busca la integracion Tiendanube por store_id. Devuelve la fila de
// merchant_integrations (business_id, credentials, external_config...).
async function getIntegrationByStore(storeId: string | number) {
  const { data, error } = await db
    .from("merchant_integrations")
    .select("*")
    .eq("source", "tiendanube")
    .eq("external_config->>store_id", String(storeId))
    .eq("active", true)
    .limit(1); // .single() crashea 406 si 0 filas -> usar limit(1)+[0]
  if (error) return { row: null, error: error.message };
  return { row: data?.[0] ?? null, error: null };
}

// ============================================================
// RUTA 1 — OAuth callback de instalacion
//   GET /tnube-adapter/oauth?code=...&state=<business_id o token onboarding>
// Doc: https://tiendanube.github.io/api-documentation/authentication
// ============================================================
async function handleOAuth(url: URL): Promise<Response> {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state"); // lo usamos para atar a un business_id
  if (!code) return fail("missing_code", 400);
  if (!TN_CLIENT_ID || !TN_CLIENT_SECRET) {
    return fail("adapter_not_configured: falta TIENDANUBE_CLIENT_ID/SECRET", 500);
  }

  // 1) code -> access_token
  let tokenData: {
    access_token?: string;
    user_id?: string | number;
    scope?: string;
    token_type?: string;
  };
  try {
    const r = await fetch(TN_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
      body: JSON.stringify({
        client_id: TN_CLIENT_ID,
        client_secret: TN_CLIENT_SECRET,
        grant_type: "authorization_code",
        code,
      }),
    });
    tokenData = await r.json();
    if (!r.ok || !tokenData.access_token) {
      return fail("token_exchange_failed", 502, { detail: tokenData });
    }
  } catch (e) {
    return fail("token_exchange_error: " + String(e), 502);
  }

  const storeId = String(tokenData.user_id);
  const accessToken = tokenData.access_token!;

  // 2) Resolver business_id de Cadete OK. Convencion: el onboarding manda ?state
  //    = business_id (o un token de onboarding que mapea a uno). Si no viene,
  //    dejamos la integracion "huerfana" para que el onboarding la asocie luego.
  const businessId = state && /^[0-9a-f-]{10,}$/i.test(state) ? state : null;

  // 3) Registrar el shipping carrier "Cadete OK" en la tienda.
  //    POST /shipping_carriers  (doc: shipping-carrier). types: ship (+pickup si aplica).
  let carrierId: string | null = null;
  try {
    const cr = await tnApi(storeId, accessToken, "POST", "/shipping_carriers", {
      name: "Cadete OK",
      callback_url: `${ADAPTER_BASE}/rates`,
      types: "ship",
      active: true,
    });
    carrierId = cr?.id ? String(cr.id) : null;
  } catch (_e) {
    // No abortamos la instalacion si ya existia el carrier; lo dejamos anotado.
    carrierId = null;
  }

  // 4) Registrar el webhook order/paid.  POST /webhooks (doc: webhook).
  try {
    await tnApi(storeId, accessToken, "POST", "/webhooks", {
      event: "order/paid",
      url: `${ADAPTER_BASE}/webhook`,
    });
    // Opcional: order/cancelled para propagar cancelaciones al nucleo.
    await tnApi(storeId, accessToken, "POST", "/webhooks", {
      event: "order/cancelled",
      url: `${ADAPTER_BASE}/webhook`,
    });
  } catch (_e) {
    // idem: si ya existian, TN devuelve error y seguimos.
  }

  // 5) Persistir en merchant_integrations.external_config (jsonb).
  //    El access_token de Tiendanube NO expira (doc auth) -> se guarda una vez.
  const externalConfig = {
    store_id: storeId,
    access_token: accessToken,
    scope: tokenData.scope ?? null,
    carrier_id: carrierId,
    installed_at: new Date().toISOString(),
  };

  if (businessId) {
    // upsert por (business_id, source). Requiere UNIQUE(business_id, source).
    const { error } = await db
      .from("merchant_integrations")
      .upsert(
        {
          business_id: businessId,
          source: "tiendanube",
          external_config: externalConfig,
          active: true,
        },
        { onConflict: "business_id,source" },
      );
    if (error) return fail("persist_failed: " + error.message, 500);
  } else {
    // Sin business_id: guardamos "pendiente de asociar" indexado por store_id.
    const { error } = await db.from("merchant_integrations").insert({
      business_id: null,
      source: "tiendanube",
      external_config: externalConfig,
      active: false, // inactiva hasta que el onboarding la asocie a un negocio
    });
    if (error) return fail("persist_pending_failed: " + error.message, 500);
  }

  // TN espera que el redirect final muestre algo al merchant. Redirigimos al
  // onboarding de Cadete OK con el store_id para cerrar la asociacion si falta.
  const onboardUrl =
    `https://737-cadete.vercel.app/onboard.html?tn_store=${storeId}` +
    (businessId ? "&linked=1" : "&link=pending");
  return new Response(null, {
    status: 302,
    headers: { ...CORS, Location: onboardUrl },
  });
}

// ============================================================
// RUTA 2 — Rates callback (cotizacion en el checkout)
//   POST /tnube-adapter/rates
// Doc: https://tiendanube.github.io/api-documentation/resources/shipping-carrier
//
// Contrato de respuesta: { rates: [ { name, code, price, currency, type,
//   min_delivery_date, max_delivery_date, accepts_cod, reference } ] }
//
// REGLA circuit-breaker de TN: "fuera de cobertura" se responde 200 con
// rates:[] o 422 (NO 5xx). Un 5xx cuenta como falla y puede abrir el breaker.
// ============================================================
async function handleRates(rawBody: string): Promise<Response> {
  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return fail("invalid_json", 400);
  }

  const storeId = payload?.store_id;
  const currency = payload?.currency ?? "ARS";
  const dest = payload?.destination ?? {};
  if (!storeId) return jsonRes({ rates: [] }, 200); // sin store: sin cobertura

  const { row: integ } = await getIntegrationByStore(storeId);
  if (!integ || !integ.business_id) {
    // Integracion sin negocio asociado -> no cotizamos (200 rates vacio, no 5xx).
    return jsonRes({ rates: [] }, 200);
  }
  const businessId = integ.business_id;

  // --- Origen: local del negocio. Config del negocio o fallback 7Tres7 GP ---
  // delivery_zones guarda el centro (polygon.center) desde donde se miden zonas.
  const { data: zones } = await db
    .from("delivery_zones")
    .select("id, name, polygon, surcharge, active, business_id")
    .eq("active", true)
    .eq("business_id", businessId)
    .order("surcharge", { ascending: true });

  const activeZones = zones ?? [];
  // Centro/origen: tomamos el center de la zona base (la de menor surcharge).
  const originCenter = activeZones[0]?.polygon?.center ?? null; // {lat,lng} o [lng,lat]
  const originLat = originCenter?.lat ?? originCenter?.[1] ?? -35.6566;
  const originLng = originCenter?.lng ?? originCenter?.[0] ?? -63.7568;

  // --- Destino: geocodear la direccion del comprador para medir distancia ---
  const destAddress = [dest.address, dest.number, dest.locality, dest.city]
    .filter(Boolean)
    .join(" ");
  let destLat: number | null = null;
  let destLng: number | null = null;
  if (destAddress) {
    try {
      const gr = await fetch(GEOCODE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: destAddress, city: dest.city ?? "" }),
      });
      const g = await gr.json();
      if (g?.found) {
        destLat = g.lat;
        destLng = g.lng;
      }
    } catch (_e) {
      // geocode caido: caemos al placeholder de tarifa base.
    }
  }

  // --- Calculo de tarifa (PLACEHOLDER documentado) ---------------------------
  // V1: base $500 (foso de Cadete OK) + surcharge de la zona mas chica que
  // contenga el destino (mismo criterio que la app: haversine al origen, zona
  // de menor radio que lo cubra). Si no pudimos geocodear, devolvemos la tarifa
  // base sin surcharge (mejor cotizar de menos que fallar el checkout).
  // TODO(pricing): (a) leer el revenue share negociado con TN y sumarlo/absorberlo
  // (ver ADAPTADOR-TIENDANUBE.md §revenue share); (b) reemplazar el $500 fijo por
  // la tarifa configurable por negocio cuando exista merchant_pricing.
  const BASE_PRICE = 500;

  let surcharge = 0;
  let coveredZoneName = "Cadete OK";
  if (destLat != null && destLng != null) {
    const distM = haversine(originLat, originLng, destLat, destLng);
    // radio de zona en polygon.radius (metros). Elegimos la mas chica que cubra.
    const covering = activeZones
      .map((z: any) => ({
        name: z.name,
        radius: z.polygon?.radius ?? Infinity,
        surcharge: Number(z.surcharge ?? 0),
      }))
      .filter((z: any) => distM <= z.radius)
      .sort((a: any, b: any) => a.radius - b.radius)[0];
    if (!covering) {
      // Fuera de todas las zonas -> fuera de cobertura. 200 rates vacio (no 5xx).
      return jsonRes({ rates: [] }, 200);
    }
    surcharge = covering.surcharge;
    coveredZoneName = covering.name;
  }

  const price = BASE_PRICE + surcharge;

  // Ventana de entrega: "en el dia". min = hoy, max = manana (ISO 8601 con TZ).
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 3600 * 1000);
  const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "-0000");

  const rates = [
    {
      name: `Cadete OK — entrega en el dia (${coveredZoneName})`,
      code: "cadeteok_sameday",
      price,
      price_merchant: price,
      currency,
      type: "ship",
      min_delivery_date: iso(now),
      max_delivery_date: iso(tomorrow),
      phone_required: true, // el cadete necesita telefono del cliente
      id_required: false,
      accepts_cod: true, // efectivo contra entrega: clave en el interior
      reference: `biz:${businessId};zone:${coveredZoneName}`,
    },
  ];

  return jsonRes({ rates }, 200);
}

// ============================================================
// RUTA 3 — Webhook order/paid (y order/cancelled)
//   POST /tnube-adapter/webhook
// Doc: https://tiendanube.github.io/api-documentation/resources/webhook
//
// Flujo: validar HMAC -> leer la orden completa por API -> traducir al contrato
// canonico -> POST a merchant-intake. La idempotencia (retries de TN: hasta 18
// en 48h) la garantiza merchant-intake con UNIQUE(business_id, source, external_id).
// ============================================================
async function handleWebhook(rawBody: string, req: Request): Promise<Response> {
  // 1) Verificar HMAC. Header x-linkedstore-hmac-sha256 = hex del body con APP_SECRET.
  const sigHeader = req.headers.get("x-linkedstore-hmac-sha256") ?? "";
  if (!TN_CLIENT_SECRET) return fail("adapter_not_configured", 500);
  const expected = await hmacSha256Hex(rawBody, TN_CLIENT_SECRET);
  if (!sigHeader || !timingSafeEqual(sigHeader, expected)) {
    // Firma invalida: 401. TN reintenta, pero si es spoof nunca valida.
    return fail("invalid_hmac", 401);
  }

  let evt: { store_id?: number | string; event?: string; id?: number | string };
  try {
    evt = JSON.parse(rawBody);
  } catch {
    return fail("invalid_json", 400);
  }
  const storeId = evt.store_id;
  const orderId = evt.id;
  const event = evt.event ?? "";
  if (!storeId || !orderId) return fail("missing_store_or_order", 400);

  // 2) Resolver la integracion + token de acceso a la API de esa tienda.
  const { row: integ } = await getIntegrationByStore(storeId);
  if (!integ || !integ.business_id) {
    // Integracion sin negocio: ack 200 para que TN no reintente 18 veces,
    // pero no procesamos (nada que hacer sin business_id).
    return ok({ skipped: "integration_not_linked" });
  }
  const businessId = integ.business_id;
  const accessToken = integ.external_config?.access_token;
  const intakeApiKey = integ.credentials?.intake_api_key ??
    integ.external_config?.intake_api_key;
  if (!accessToken) return fail("missing_access_token", 500);

  // 3) order/cancelled -> propagar cancelacion al nucleo (POST intake con status).
  if (event === "order/cancelled" || event === "order/voided") {
    const res = await postToIntake({
      source: "tiendanube",
      external_id: String(orderId),
      business_id: businessId,
      intakeApiKey,
      cancel: true,
    });
    return res;
  }

  // 4) Leer la orden completa. GET /orders/{id} (doc: order).
  let order: any;
  try {
    order = await tnApi(String(storeId), accessToken, "GET", `/orders/${orderId}`);
  } catch (e) {
    // Error transitorio leyendo la orden: 502 para que TN reintente.
    return fail("order_fetch_failed: " + String(e), 502);
  }

  // Solo despachamos envios a domicilio; los pickup no van a la calle.
  if (order?.shipping_pickup_type && order.shipping_pickup_type !== "ship") {
    return ok({ skipped: "pickup_order" });
  }

  // 5) Traducir Tiendanube -> contrato canonico del intake.
  const sa = order?.shipping_address ?? {};
  const addressStr = [sa.address, sa.number, sa.floor, sa.locality, sa.city]
    .filter(Boolean)
    .join(" ");
  const itemsText = Array.isArray(order?.products)
    ? order.products
      .map((p: any) => `${p.quantity ?? 1} ${p.name ?? "item"}`)
      .join(" · ")
    : "";
  const lat = sa.latitude ? Number(sa.latitude) : null;
  const lng = sa.longitude ? Number(sa.longitude) : null;

  // payment.status del intake: pagado / a_cobrar / cuenta_corriente.
  // order/paid ya implica payment_status "paid". Si el rate elegido acepta COD
  // y el pago aun no confirmo, seria "a_cobrar" (efectivo contra entrega).
  const paymentStatus = order?.payment_status === "paid" ? "pagado" : "a_cobrar";

  const canonical = {
    source: "tiendanube",
    external_id: String(order?.id ?? orderId),
    business_id: businessId,
    customer: {
      name: order?.contact_name ?? sa.name ?? "Cliente Tiendanube",
      phone: order?.contact_phone ?? sa.phone ?? null,
    },
    delivery: {
      address: addressStr,
      notes: order?.shipping_option ? `Envio: ${order.shipping_option}` : null,
      lat,
      lng,
      scheduled_for: null,
    },
    items_text: itemsText,
    total: Number(order?.total ?? 0),
    payment: {
      method: paymentStatus === "pagado" ? "mp" : "efectivo",
      status: paymentStatus,
    },
  };

  return postToIntake({
    source: "tiendanube",
    external_id: canonical.external_id,
    business_id: businessId,
    intakeApiKey,
    canonical,
  });
}

// POST al intake canonico con guardrail. Reusa la idempotencia del intake.
async function postToIntake(args: {
  source: string;
  external_id: string;
  business_id: string;
  intakeApiKey?: string | null;
  canonical?: unknown;
  cancel?: boolean;
}): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  // El intake autentica por Bearer token por integracion (merchant_integrations).
  // Si no hay api_key propio, caemos al service-role (server-to-server confiable).
  if (args.intakeApiKey) headers["Authorization"] = `Bearer ${args.intakeApiKey}`;
  else headers["Authorization"] = `Bearer ${SERVICE_ROLE}`;

  const body = args.cancel
    ? {
      source: args.source,
      external_id: args.external_id,
      business_id: args.business_id,
      status: "cancelled",
    }
    : args.canonical;

  try {
    const r = await fetch(MERCHANT_INTAKE_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j?.ok === false) {
      // El intake fallo: 502 para que TN reintente el webhook (hasta 18 veces).
      return fail("intake_rejected", 502, { intake: j });
    }
    // Ack 200 a Tiendanube: recibido y encolado.
    return ok({ order_id: j?.order_id ?? null, external_id: args.external_id });
  } catch (e) {
    return fail("intake_unreachable: " + String(e), 502);
  }
}

// ============================================================
// SALIDA — Fulfillment events (tracking de vuelta a la tienda)
//   POST /orders/{id}/fulfillment-orders/{fo}/tracking-events
// Doc: https://tiendanube.github.io/api-documentation/resources/fulfillment-order
//
// Exportada para que el dispatcher de status del nucleo (trigger orders.status
// -> cola de webhooks) la invoque al mapear el estado canonico de Cadete OK al
// vocabulario de fulfillment de Tiendanube:
//
//   confirmed  -> dispatched
//   delivering -> out_for_delivery
//   delivered  -> delivered   (TN marca la fulfillment order como DELIVERED)
//   cancelled  -> failure
//   failed     -> delivery_attempt_failed
// ============================================================
const CANONICAL_TO_TN_STATUS: Record<string, string> = {
  confirmed: "dispatched",
  delivering: "out_for_delivery",
  delivered: "delivered",
  cancelled: "failure",
  failed: "delivery_attempt_failed",
};

export async function postFulfillmentEvent(args: {
  storeId: string;
  accessToken: string;
  orderId: string;
  fulfillmentOrderId: string;
  canonicalStatus: string;
  description?: string;
  lat?: number;
  lng?: number;
  happenedAt?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const tnStatus = CANONICAL_TO_TN_STATUS[args.canonicalStatus];
  if (!tnStatus) return { ok: false, error: "unmapped_status" };
  const body: Record<string, unknown> = {
    status: tnStatus,
    description: args.description ?? `Cadete OK: ${args.canonicalStatus}`,
    happened_at: args.happenedAt ?? new Date().toISOString(),
  };
  if (args.lat != null && args.lng != null) {
    body.geolocation = { latitude: args.lat, longitude: args.lng };
  }
  try {
    await tnApi(
      args.storeId,
      args.accessToken,
      "POST",
      `/orders/${args.orderId}/fulfillment-orders/${args.fulfillmentOrderId}/tracking-events`,
      body,
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

// Llamada generica a la API de Tiendanube con el header Authentication: bearer
// y el User-Agent requerido. Base: https://api.tiendanube.com/v1/{store_id}
async function tnApi(
  storeId: string,
  accessToken: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<any> {
  const r = await fetch(`${TN_API_BASE}/${storeId}${path}`, {
    method,
    headers: {
      "Authentication": `bearer ${accessToken}`,
      "User-Agent": USER_AGENT,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!r.ok) {
    throw new Error(`TN ${method} ${path} -> ${r.status}: ${text.slice(0, 300)}`);
  }
  return json;
}

// ============================================================
// Router principal
// ============================================================
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS });
  }

  const url = new URL(req.url);
  // Ultimo segmento del path: .../tnube-adapter/<route>
  const seg = url.pathname.split("/").filter(Boolean).pop() ?? "";

  try {
    if (seg === "oauth") {
      if (req.method !== "GET") return fail("method_not_allowed", 405);
      return await handleOAuth(url);
    }

    if (seg === "rates") {
      if (req.method !== "POST") return fail("method_not_allowed", 405);
      const rawBody = await req.text();
      return await handleRates(rawBody);
    }

    if (seg === "webhook") {
      if (req.method !== "POST") return fail("method_not_allowed", 405);
      const rawBody = await req.text(); // raw para HMAC; NO usar req.json()
      return await handleWebhook(rawBody, req);
    }

    // Health check / ruta desconocida
    return jsonRes(
      {
        ok: true,
        service: "tnube-adapter",
        routes: ["/oauth", "/rates", "/webhook"],
      },
      200,
    );
  } catch (e) {
    // Nunca throw enmascarado hacia afuera.
    return fail("unhandled: " + String(e), 500);
  }
});
