// ============================================================
// Edge Function: places-lookup (v1 — 13-ago-2026, obra "direcciones
// completas" paso 3, dale de Nico)
// ============================================================
// Busca un LUGAR por nombre ("hotel euskadi", "arcor") en Google Places
// API (New) Text Search, con sesgo a General Pico. Lo usa el resolutor
// de direcciones de Caja cuando lo tipeado no parece dirección y no hay
// alias del tenant que matchee.
//
// REGLAS:
// - Google PROPONE, el humano CONFIRMA en el mapa — este edge nunca
//   escribe nada en la DB (stateless: query → candidatos).
// - FieldMask CLAVADO a campos del tier Pro (US$32/1000, 5.000 gratis/mes).
//   Agregar rating/horarios/teléfono sube el SKU a Enterprise — NO hacerlo.
// - Fallas RUIDOSAS: error de Google → {error} explícito, sin fallback mudo.
//   El resolutor muestra el error y ofrece el pin manual.
// - GOOGLE_MAPS_KEY vive en secrets — nunca en el cliente.
// 30-sep-2026: + x-sesion-token en el allow-list (sesión firmada del hardening).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  // REGLA 4: espejo del allow-list de geocode — si un cliente suma un header
  // custom, se amplía acá EN EL MISMO COMMIT.
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-encargado-id, x-app, x-business-id, x-sesion-token",
};

// Sesgo por defecto: General Pico (centro ciudad), 15 km.
// Un tenant de otra ciudad puede mandar su propio bias en el body.
const DEFAULT_BIAS = { lat: -35.6566, lng: -63.7568, radiusM: 15000 };
const DEFAULT_REGION_HINT = "General Pico, La Pampa";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let body: { query?: string; bias?: { lat: number; lng: number; radiusM?: number }; region_hint?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const query = (body.query ?? "").trim();
  if (query.length < 3) return json({ error: "query required (min 3 chars)" }, 400);

  const googleKey = Deno.env.get("GOOGLE_MAPS_KEY");
  if (!googleKey) {
    console.error("[places-lookup] GOOGLE_MAPS_KEY no configurada");
    return json({ error: "places_key_missing" }, 500);
  }

  const bias = body.bias?.lat != null && body.bias?.lng != null
    ? { lat: body.bias.lat, lng: body.bias.lng, radiusM: body.bias.radiusM ?? DEFAULT_BIAS.radiusM }
    : DEFAULT_BIAS;
  const regionHint = (body.region_hint ?? DEFAULT_REGION_HINT).trim();

  try {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": googleKey,
        // Tier Pro EXCLUSIVAMENTE — no agregar campos Enterprise.
        "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location",
      },
      body: JSON.stringify({
        textQuery: `${query}, ${regionHint}`,
        languageCode: "es",
        regionCode: "AR",
        pageSize: 3,
        locationBias: {
          circle: {
            center: { latitude: bias.lat, longitude: bias.lng },
            radius: bias.radiusM,
          },
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error("[places-lookup] Google error", res.status, errText.slice(0, 300));
      return json({ error: `places_http_${res.status}` }, 502);
    }

    const data = await res.json();
    const results = (data.places ?? []).map((p: {
      id?: string;
      displayName?: { text?: string };
      formattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
    }) => ({
      place_id: p.id ?? null,
      name: p.displayName?.text ?? null,
      address: p.formattedAddress ?? null,
      lat: p.location?.latitude ?? null,
      lng: p.location?.longitude ?? null,
    })).filter((r: { lat: number | null; lng: number | null }) => r.lat != null && r.lng != null);

    return json({ query, results });
  } catch (e) {
    console.error("[places-lookup] fetch error:", (e as Error).message);
    return json({ error: "places_fetch_failed: " + (e as Error).message }, 502);
  }
});
