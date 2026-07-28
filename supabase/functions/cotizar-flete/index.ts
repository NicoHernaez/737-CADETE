// ============================================================
// Edge Function: cotizar-flete
// ============================================================
// El endpoint por el que CUALQUIER integración externa (VERDE, Tiendanube,
// form/QR, bot de WhatsApp, ...) le pregunta a Cadete OK "¿cuánto cuesta el
// envío a esta dirección?". Las zonas/barrios y el cálculo del flete por
// distancia viven en Cadete OK, no en los merchants → este es el punto único
// de cotización. Es la contraparte de la decisión "zonas en Cadete" y lo
// reusan todos los adaptadores de puente.
//
// Contrato completo: docs/COTIZAR-FLETE.md · Arquitectura: docs/PUENTES-UNIVERSALES.md.
// Hermano del intake: supabase/functions/merchant-intake/index.ts (mismo patrón
// de auth por api_key contra merchant_integrations).
//
// Reusa piezas que YA existen (NO las reconstruye):
//   · edge `geocode`               → texto de dirección → { lat, lng, found } (con cache + capa GP).
//   · RPC `match_zone_by_coords`   → (lat, lng) → (zone_id, outside_max_radius). Loop sobre las
//                                     zonas circulares activas por radius ASC (zona más chica que
//                                     contenga el punto). Fallback a la más grande con
//                                     outside_max_radius=true (nunca deja el punto sin zona).
//   · tabla `delivery_zones`       → surcharge + name + business_id de la zona.
//   · tabla `business_config`      → zone_surcharge_paid_by (quién paga el recargo).
//
// Flujo:
//   1. POST con { api_key (o business_id), direccion (texto) | lat+lng, ciudad? }.
//   2. Resuelve business_id: por api_key (SHA-256 contra merchant_integrations) o directo
//      (business_id explícito = camino de confianza server-to-server, ej. tnube-adapter).
//   3. Si vino dirección texto → geocodea con el edge `geocode`. Si vinieron lat+lng, se usan.
//   4. match_zone_by_coords(lat,lng) → zona. Fetch de delivery_zones para el surcharge/name.
//   5. flete = base del negocio + surcharge de la zona (si lo paga el cliente).
//   6. Devuelve { ok, flete, zona_nombre, surcharge, fuera_de_cobertura, lat, lng, ... }.
//
// Guardrails (feedback_server_action_throw_enmascarado_skew): SIEMPRE responde JSON { ok, ... }.
// NUNCA 5xx por "fuera de cobertura" ni por dirección no geocodificable — el checkout del merchant
// decide qué hacer (mismo criterio circuit-breaker que el rates callback de Tiendanube).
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

// Base del flete (el "foso" fijo de Cadete OK: $500 vs 18-33% de los agregadores).
// GATED etapa 2: cuando exista una tarifa base configurable POR NEGOCIO (merchant_pricing /
// business_config.delivery_base_fee), se lee de ahí. Hoy no existe esa columna → base de plataforma,
// override por env. Mismo TODO(pricing) que handleRates() del tnube-adapter.
const DEFAULT_BASE = Number(Deno.env.get("COTIZAR_FLETE_BASE") ?? 500);

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// El edge geocode ya existe (cache geocode_cache + Google + Nominatim + capa GP). Lo reusamos.
const GEOCODE_URL = `${SUPABASE_URL}/functions/v1/geocode`;

const db = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
});

// SHA-256 hex de la api key (mismo algoritmo con el que se guarda api_key_hash — ver merchant-intake).
async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Resuelve el business_id a partir de la api_key (SHA-256 contra merchant_integrations activa).
async function businessFromApiKey(
  apiKey: string,
): Promise<{ businessId: string | null; source: string | null; error?: string }> {
  const apiKeyHash = await sha256Hex(apiKey);
  const { data, error } = await db
    .from("merchant_integrations")
    .select("business_id, source, activo")
    .eq("api_key_hash", apiKeyHash)
    .eq("activo", true)
    .limit(1); // .single() crashea 406 si 0 filas → limit(1)+[0]
  if (error) return { businessId: null, source: null, error: error.message };
  const row = data?.[0];
  if (!row) return { businessId: null, source: null };
  return { businessId: row.business_id as string, source: row.source as string };
}

// Geocodea una dirección de texto reusando el edge `geocode`. Devuelve null si no la encontró.
async function geocodeAddress(
  address: string,
  city: string,
): Promise<{ lat: number; lng: number; source: string | null } | null> {
  try {
    const r = await fetch(GEOCODE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address, city }),
    });
    if (!r.ok) return null;
    const g = await r.json();
    if (g?.found && typeof g.lat === "number" && typeof g.lng === "number") {
      return { lat: g.lat, lng: g.lng, source: g.source ?? null };
    }
    return null;
  } catch (_e) {
    // geocode caído: fail-soft. El caller recibe ok:false / no_se_pudo_geocodificar (200, no 5xx).
    return null;
  }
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

  try {
    // ── 1) resolver business_id ──
    // Camino A: api_key (header Bearer o campo body) → merchant_integrations.
    // Camino B: business_id explícito (server-to-server de confianza, ej. tnube-adapter que ya
    //           resolvió su integración por store_id y llama a cotizar con el business_id en mano).
    const authHeader = req.headers.get("authorization") ?? "";
    const bearer = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    // El anon JWT de Supabase no es una api_key — si el bearer es un JWT (eyJ...), se ignora.
    const bearerKey = bearer && !bearer.startsWith("eyJ") ? bearer : "";
    const apiKey = (bearerKey || (body.api_key as string) || "").trim();
    const explicitBusinessId = String(body.business_id ?? "").trim();
    // Camino C (28-jul, botón "avisar precio"): intake_slug — la misma credencial pública
    // de solo-carga del form (mig 116). Cotizar un flete es información que el form del
    // alias necesita mostrar; el slug resuelve a la integración server-side, como en
    // merchant-intake. Scope idéntico: solo el tenant dueño del alias.
    const intakeSlug = String(body.intake_slug ?? "").trim().toLowerCase();

    let businessId: string | null = null;
    let source: string | null = null;

    if (apiKey) {
      const res = await businessFromApiKey(apiKey);
      if (res.error) {
        return json({ ok: false, error: "auth_lookup_failed", detail: res.error }, 500);
      }
      if (!res.businessId) {
        return json({ ok: false, error: "api_key_invalid" }, 401);
      }
      businessId = res.businessId;
      source = res.source;
    } else if (intakeSlug) {
      const { data: aliasRows, error: aliasErr } = await db
        .from("intake_aliases")
        .select("business_id, is_active")
        .eq("slug", intakeSlug)
        .eq("is_active", true)
        .limit(1);
      if (aliasErr) {
        return json({ ok: false, error: "auth_lookup_failed", detail: aliasErr.message }, 500);
      }
      if (!aliasRows?.[0]) {
        return json({ ok: false, error: "alias_invalid" }, 401);
      }
      businessId = aliasRows[0].business_id as string;
      source = "alias";
    } else if (explicitBusinessId) {
      businessId = explicitBusinessId;
      source = "direct";
    } else {
      return json({ ok: false, error: "api_key_or_business_id_required" }, 401);
    }

    // ── 2) resolver lat/lng: directo del body o geocodeando la dirección texto ──
    let lat: number | null = null;
    let lng: number | null = null;
    let geocodeSource: string | null = null;

    const bodyLat = body.lat != null ? Number(body.lat) : null;
    const bodyLng = body.lng != null ? Number(body.lng) : null;
    const direccion = String(
      body.direccion ?? body.address ?? body.delivery_address ?? "",
    ).trim();
    const ciudad = String(body.ciudad ?? body.city ?? "").trim();

    if (bodyLat != null && bodyLng != null && Number.isFinite(bodyLat) && Number.isFinite(bodyLng)) {
      lat = bodyLat;
      lng = bodyLng;
      geocodeSource = "provided";
    } else if (direccion && direccion.length >= 3) {
      const geo = await geocodeAddress(direccion, ciudad || "General Pico, La Pampa, Argentina");
      if (!geo) {
        // No pudimos ubicar la dirección → no hay cómo cotizar. Error blando (200, no 5xx): el
        // checkout del merchant decide (pedir dirección más precisa, cotizar aparte, etc.).
        return json({
          ok: false,
          error: "no_se_pudo_geocodificar",
          direccion,
          business_id: businessId,
          source,
          flete: null,
          zona_nombre: null,
          surcharge: null,
          fuera_de_cobertura: null,
          lat: null,
          lng: null,
        });
      }
      lat = geo.lat;
      lng = geo.lng;
      geocodeSource = geo.source;
    } else {
      return json({ ok: false, error: "direccion_o_coords_required", business_id: businessId }, 400);
    }

    // ── 3) zona por coords: reusa la RPC match_zone_by_coords (NO se reconstruye) ──
    const { data: zoneRows, error: zoneErr } = await db.rpc("match_zone_by_coords", {
      p_lat: lat,
      p_lng: lng,
      p_business_id: businessId,
    });
    if (zoneErr) {
      return json({ ok: false, error: "zone_lookup_failed", detail: zoneErr.message }, 500);
    }
    const zoneMatch = Array.isArray(zoneRows) ? zoneRows[0] : zoneRows;
    const zoneId: string | null = zoneMatch?.zone_id ?? null;
    const outsideMaxRadius: boolean = zoneMatch?.outside_max_radius === true;

    // ── 4) quién paga el recargo (business absorbe vs customer paga) ──
    // 7Tres7 = 'business' (el local absorbe, el cadete cobra bonus interno). Merchants nuevos
    // default 'customer'. Determina si el surcharge de la zona se suma al flete que ve el comprador.
    const { data: bizRows } = await db
      .from("business_config")
      .select("id, business_name, zone_surcharge_paid_by, delivery_base_fee")
      .eq("id", businessId)
      .limit(1);
    const biz = bizRows?.[0];
    const surchargePaidBy: string = biz?.zone_surcharge_paid_by ?? "customer";
    // v4 (mig 128, laudo 28-jul): la BASE es la tarifa del TENANT (configurada en su
    // alta); NULL = default de plataforma. El TODO(pricing) queda saldado.
    const tenantBase = biz?.delivery_base_fee != null && Number.isFinite(Number(biz.delivery_base_fee))
      ? Number(biz.delivery_base_fee)
      : DEFAULT_BASE;

    // ── 5) datos de la zona matcheada (surcharge + nombre + a qué negocio pertenece) ──
    // Multi-tenant (mig 94, A1): match_zone_by_coords ahora filtra por business_id → devuelve sólo
    // las zonas de ESTE negocio. Si no tiene zonas que cubran el punto: zone_id=NULL + outside=true.
    // El guard zoneBelongsToBusiness queda como defensa (con el match scopeado siempre es consistente).
    let zoneName: string | null = null;
    let surcharge = 0;
    let zoneBelongsToBusiness = false;

    if (zoneId) {
      const { data: zRows } = await db
        .from("delivery_zones")
        .select("id, name, surcharge, business_id")
        .eq("id", zoneId)
        .limit(1);
      const z = zRows?.[0];
      if (z) {
        zoneName = z.name ?? null;
        surcharge = Number(z.surcharge ?? 0);
        zoneBelongsToBusiness = z.business_id === businessId;
      }
    }

    // ── 6) armar la respuesta ──
    // Fuera de cobertura si: (a) el punto cae fuera del radio máximo, o (b) la zona matcheada no es
    // de este negocio (no tiene zonas propias que cubran el punto). En ambos casos flete = null.
    const fueraDeCobertura = outsideMaxRadius || !zoneBelongsToBusiness;

    if (fueraDeCobertura) {
      return json({
        ok: true,
        fuera_de_cobertura: true,
        flete: null,
        zona_nombre: zoneBelongsToBusiness ? zoneName : null,
        surcharge: null,
        base: tenantBase,
        surcharge_paid_by: surchargePaidBy,
        lat,
        lng,
        business_id: businessId,
        source,
        geocode_source: geocodeSource,
        zone_id: zoneBelongsToBusiness ? zoneId : null,
        outside_max_radius: outsideMaxRadius,
        motivo: !zoneBelongsToBusiness && !outsideMaxRadius
          ? "sin_zonas_del_negocio" // el negocio aún no cargó sus zonas (gated etapa 2)
          : "fuera_del_radio_maximo",
      });
    }

    // El comprador paga el surcharge sólo si el negocio NO lo absorbe.
    const surchargeCharged = surchargePaidBy === "business" ? 0 : surcharge;
    const flete = tenantBase + surchargeCharged;

    return json({
      ok: true,
      fuera_de_cobertura: false,
      flete,
      zona_nombre: zoneName,
      surcharge, // recargo crudo de la zona (informativo, aunque el negocio lo absorba)
      base: tenantBase,
      surcharge_paid_by: surchargePaidBy, // 'business' = absorbido (no se suma al flete) | 'customer'
      surcharge_cobrado: surchargeCharged, // lo que efectivamente se suma al flete del comprador
      lat,
      lng,
      business_id: businessId,
      source,
      geocode_source: geocodeSource,
      zone_id: zoneId,
      outside_max_radius: false,
    });
  } catch (e) {
    // Nunca un 500 opaco: el caller siempre recibe { ok:false, error } estructurado.
    return json({ ok: false, error: "exception", detail: (e as Error).message }, 500);
  }
});
