// ============================================================
// Edge Function: geocode
// ============================================================
// Recibe { address, city? } y devuelve { lat, lng, formatted_address, source,
// found, cached, directional_recognized, canonical_used }.
// Pipeline: [capa GP canoniza] -> cache geocode_cache -> Google Geocoding -> fallback Nominatim.
// Key Google vive en secret GOOGLE_MAPS_KEY (no expuesta al cliente).
//
// CAPA GP (2026-06-20): antes de geocodear, parseamos la dirección con la capa determinística
// (gp-address-parser). Si parse_ok → geocodeamos y cacheamos por el CANÓNICO (mata §6: variantes
// del mismo lugar colapsan a una sola entrada/coord). Si el parser falla o no puede → comportamiento
// viejo intacto (geocodear el original). P100: las correcciones manuales no pasan por geocode, así
// que la capa no las toca.
//
// IMPORTANTE General Pico: las direcciones con calificador direccional
// ("norte"/"oeste"/"sur"/"este") DESPUES del numero son entendidas mal por
// Google. Reordenamos pre-Google para que el direccional vaya antes del numero,
// que es como Google espera la calle ("Calle 9 Oeste 237" en vez de
// "Calle 9 237 oeste"). Si Google igual perdio el direccional en su
// formatted_address, devolvemos directional_recognized=false para que el
// cliente avise al cadete que verifique el pin con el cliente.
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { parseGpAddress } from "./gp-address-parser.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  // REGLA: si un cliente suma un header custom, este allow-list se amplía en el MISMO commit.
  // (3-jul-2026: x-encargado-id/x-app/x-business-id faltaban → el preflight del browser rechazaba
  // → el set_manual del pin nunca llegó desde el panel: "Failed to send a request..." 6/6.)
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-encargado-id, x-app, x-business-id",
};

const DEFAULT_CITY = "General Pico, La Pampa, Argentina";

const DIRECTIONAL_WORD_RE = /\b(norte|sur|este|oeste)\b/i;

// Patron Google usa para representar direccional en formatted_address
const DIRECTIONAL_IN_FORMATTED_RE =
  /(?:\bNte\.?\b|\bNorte\b|\bSur\b|\bSud\b|\bOeste\b|\bEste\b|\(O\)|\(N\)|\(S\)|\(E\))/i;

function normalizeKey(address: string, city: string): string {
  return `${address}|${city}`
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

// "Calle 9 N° 237 norte" -> "Calle 9 Norte N° 237"
// "calle 18 737 oeste"   -> "calle 18 Oeste 737"
// "18 bis 374 norte"     -> "18 bis Norte 374"
// Si el direccional ya viene antes del numero, no toca nada.
function reorderDirectional(s: string): string {
  return s.replace(
    /^(.*?)\s+(N(?:[°ººº°]|ro|u(?:mero)?)?\.?\s*)?(\d+(?:\s*bis)?)\s+(norte|sur|este|oeste)\b(.*)$/i,
    (_m, pre, np, num, dir, post) => {
      const cap = dir[0].toUpperCase() + dir.slice(1).toLowerCase();
      const nPart = np ? (np.trim() + " " + num) : num;
      return `${pre.trim()} ${cap} ${nPart}${post}`;
    },
  );
}

function cleanAddress(raw: string): string {
  let s = raw.trim();
  s = s.replace(/,\s*General Pico.*/i, "").replace(/,\s*La Pampa.*/i, "");
  s = s.replace(/\s*entre\s+\d+\s*(bis)?\s*y\s*\d+\s*(bis)?/gi, "");
  s = s.replace(/\s*[eE]\s+\d+\s*(bis)?\s*[yY]\s*\d+\s*(bis)?/gi, "");
  s = s.replace(/\s*(depto|dpto|dto|piso|casa|pb|pa|complejo)\s*.*/gi, "");
  s = s.replace(/\s*[Nn](?:[°ºu](?:mero)?|ro)?\s*/g, " ");
  s = s.replace(/\s*esq(?:uina)?\s*/gi, " y ");
  s = s.replace(/\s+/g, " ").trim();
  if (/^\d/.test(s) && !/^calle/i.test(s)) s = "Calle " + s;
  s = s.replace(/^calle\b/i, "Calle");
  return s;
}

function isGenericCityResult(formatted: string | null): boolean {
  if (!formatted) return false;
  const f = formatted.trim();
  // Cuando Google no encuentra la direccion devuelve solo "Gral. Pico, La Pampa, Argentina"
  return /^(?:gral\.?\s+pico|general\s+pico)\s*,?\s*la\s+pampa\s*,?\s*argentina\.?$/i.test(f);
}

async function geocodeGoogle(
  address: string,
  city: string,
  key: string,
  gs?: { estado: string | null },
): Promise<{ lat: number; lng: number; formatted: string } | null> {
  const fullAddr = `${address}, ${city}`;
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", fullAddr);
  url.searchParams.set("components", "country:AR");
  url.searchParams.set("language", "es");
  url.searchParams.set("region", "ar");
  url.searchParams.set("key", key);

  const res = await fetch(url.toString());
  if (!res.ok) { if (gs) gs.estado = `http_${res.status}`; return null; }
  const data = await res.json();

  // 14-dic-2026 (mig 00169): anotar si Google RESPONDIÓ (OK / ZERO_RESULTS) o FALLÓ (sin permiso,
  // sin cupo, error) → el edge lo registra en geocoder_estado y Caja prende el aviso rojo.
  if (gs) {
    gs.estado = (data.status === "OK" || data.status === "ZERO_RESULTS")
      ? "ok"
      : `${data.status ?? "desconocido"}${data.error_message ? ": " + String(data.error_message).slice(0, 120) : ""}`;
  }

  if (data.status !== "OK" || !data.results?.length) {
    if (data.status === "REQUEST_DENIED" || data.status === "INVALID_REQUEST") {
      console.warn("[geocode] Google denied:", data.status, data.error_message);
    }
    return null;
  }

  const r = data.results[0];
  return {
    lat: r.geometry.location.lat,
    lng: r.geometry.location.lng,
    formatted: r.formatted_address ?? fullAddr,
  };
}

async function geocodeNominatim(
  address: string,
  city: string,
): Promise<{ lat: number; lng: number; formatted: string } | null> {
  const cleaned = cleanAddress(address);
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("street", cleaned);
  url.searchParams.set("city", city.split(",")[0].trim());
  url.searchParams.set("country", "Argentina");
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");

  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent": "BrigadaAI-Geocoder/1.0 (contact: nicohernaez22@gmail.com)",
    },
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || !data.length) return null;
  const r = data[0];
  const lat = parseFloat(r.lat);
  const lng = parseFloat(r.lon);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  return {
    lat,
    lng,
    formatted: r.display_name ?? `${cleaned}, ${city}`,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  let body: { address?: string; city?: string; force_refresh?: boolean; set_manual?: { lat: number; lng: number } };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const address = (body.address ?? "").trim();
  const city = (body.city ?? DEFAULT_CITY).trim();
  const forceRefresh = body.force_refresh === true;

  if (!address || address.length < 3) {
    return new Response(
      JSON.stringify({ error: "address required (min 3 chars)" }),
      {
        status: 400,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      },
    );
  }

  // ── CAPA GP: canonizar antes de geocodear. Fallback BLINDADO: ante CUALQUIER error del parser, o
  //    parse_ok=false, seguimos con el comportamiento viejo (geocodear el original). La capa NUNCA
  //    puede hacer que geocode falle o devuelva peor que hoy (misma lección que el POST 400 mudo).
  let geocodeAddress = address;
  let canonicalApplied = false;
  try {
    const parsed = parseGpAddress(address);
    if (parsed.parse_ok && parsed.canonico) {
      geocodeAddress = parsed.canonico;
      canonicalApplied = true;
    }
  } catch (e) {
    console.error("[geocode] capa parse error (fallback a original):", (e as Error).message);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const googleKey = Deno.env.get("GOOGLE_MAPS_KEY");

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  // Key del cache: por el CANÓNICO cuando la capa parseó (las variantes colapsan a una entrada),
  // por el original cuando no (comportamiento viejo).
  const key = normalizeKey(geocodeAddress, city);
  const hasDirectional = DIRECTIONAL_WORD_RE.test(geocodeAddress);

  // ── MODO set_manual: graba una corrección humana (pin) usando la MISMA clave canónica `key` de
  //    arriba (idéntica a la del lookup → el override SÍ se usa, no como una clave cruda calculada
  //    aparte). source='manual_pin'; NO llama a Google/Nominatim. El guard del paso 5 impide que un
  //    geocode automático la pise después (ni con force_refresh).
  if (body.set_manual && typeof body.set_manual.lat === "number" && typeof body.set_manual.lng === "number") {
    await supabase.from("geocode_cache").upsert({
      address_key: key,
      original_address: address,
      canonical_address: canonicalApplied ? geocodeAddress : null,
      lat: body.set_manual.lat,
      lng: body.set_manual.lng,
      found: true,
      source: "manual_pin",
      formatted_address: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "address_key" });
    return new Response(
      JSON.stringify({
        ok: true,
        mode: "set_manual",
        address_key: key,
        lat: body.set_manual.lat,
        lng: body.set_manual.lng,
        source: "manual_pin",
        canonical_used: canonicalApplied,
      }),
      { headers: { ...CORS_HEADERS, "Content-Type": "application/json" } },
    );
  }

  // 1) Cache hit
  if (!forceRefresh) {
    const { data: cached } = await supabase
      .from("geocode_cache")
      .select("lat, lng, found, source, formatted_address, updated_at")
      .eq("address_key", key)
      .limit(1);

    if (cached && cached[0]) {
      const c = cached[0];
      // FIX 3 (7-ago, mata el sticky miss): un fallo cacheado (found=false) ya NO es
      // eterno — se sirve solo si tiene <24h (protege a Google de basura repetida en
      // la misma noche). Más viejo → cae al re-geocode y el paso 5 lo refresca.
      // Un hit (found=true) sigue siendo permanente, igual que siempre.
      const NEG_TTL_MS = 24 * 60 * 60 * 1000;
      const negExpired = c.found === false &&
        (!c.updated_at || Date.now() - new Date(c.updated_at).getTime() > NEG_TTL_MS);
      if (!negExpired) {
        const directionalRecognized = hasDirectional
          ? DIRECTIONAL_IN_FORMATTED_RE.test(c.formatted_address ?? "")
          : true;
        return new Response(
          JSON.stringify({
            lat: c.lat,
            lng: c.lng,
            found: c.found,
            source: c.source ?? "cache",
            formatted_address: c.formatted_address,
            directional_recognized: directionalRecognized,
            canonical_used: canonicalApplied,
            cached: true,
          }),
          {
            headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
          },
        );
      }
    }
  }

  // 2) Google Geocoding (si hay key)
  // Reordenar direccional pre-Google ("calle 9 237 oeste" -> "calle 9 Oeste 237")
  let result: { lat: number; lng: number; formatted: string } | null = null;
  let source: "google" | "nominatim" | null = null;
  const reordered = hasDirectional ? reorderDirectional(geocodeAddress) : geocodeAddress;
  const reorderApplied = reordered !== geocodeAddress;

  const gs: { estado: string | null } = { estado: null };
  if (googleKey) {
    try {
      result = await geocodeGoogle(reordered, city, googleKey, gs);
      // Si Google devolvio solo el centro de la ciudad, no sirve
      if (result && isGenericCityResult(result.formatted)) {
        console.warn("[geocode] Google returned generic city for:", geocodeAddress);
        result = null;
      }
      if (result) source = "google";
      // Si reordenamos y no hubo match, intentar con la forma sin reordenar
      if (!result && reorderApplied) {
        const r2 = await geocodeGoogle(geocodeAddress, city, googleKey, gs);
        if (r2 && !isGenericCityResult(r2.formatted)) {
          result = r2;
          source = "google";
        }
      }
      // NEVER WORSE: si canonizamos y el canónico no matcheó, probar el ORIGINAL crudo (comportamiento viejo)
      if (!result && canonicalApplied) {
        const r3 = await geocodeGoogle(address, city, googleKey, gs);
        if (r3 && !isGenericCityResult(r3.formatted)) {
          result = r3;
          source = "google";
        }
      }
    } catch (e) {
      console.error("[geocode] Google error:", (e as Error).message);
      gs.estado = `error: ${(e as Error).message}`.slice(0, 150);
    }
    // Registrar el estado de Google (mig 00169). Nunca rompe el geocode: si falla, solo se avisa.
    if (gs.estado) {
      try {
        const ok = gs.estado === "ok";
        const { error: eErr } = await supabase.rpc("geocoder_estado_registrar", { p_ok: ok, p_detalle: ok ? null : gs.estado });
        if (eErr) console.warn("[geocode] geocoder_estado_registrar:", eErr.message);
      } catch (e) {
        console.warn("[geocode] geocoder_estado_registrar threw:", (e as Error).message);
      }
    }
  }

  // 3) Fallback Nominatim (sobre el original crudo, como siempre)
  if (!result) {
    try {
      result = await geocodeNominatim(address, city);
      if (result) source = "nominatim";
    } catch (e) {
      console.error("[geocode] Nominatim error:", (e as Error).message);
    }
  }

  // 4) Verificar si el direccional se conservo en la respuesta
  const directionalRecognized = hasDirectional
    ? (result ? DIRECTIONAL_IN_FORMATTED_RE.test(result.formatted) : false)
    : true;

  if (hasDirectional && result && !directionalRecognized) {
    console.warn(
      "[geocode] Direccional perdido para:",
      geocodeAddress,
      "-> formatted:",
      result.formatted,
    );
  }

  // ── 4b) FIX 1 (7-ago): guard de "bis" perdido / cardinal fantasma.
  // Caso real #5240: "Calle 444 Bis Esquina 415" → Google devolvió "C. 444 415"
  // (la 444 SIN bis, a 2,1 km). Caso #5235: "Calle 103 Bis 476 oeste" → "103
  // Oeste 476" (otra calle). Mismo mecanismo que el detector de direccional:
  // si el resultado no conservó el "bis" pedido, o trae un cardinal que la
  // dirección enviada NO tenía, el match no se acepta con confianza:
  // suspect=true → process-geocode-queue lo manda a needs_review, y acá NO se
  // cachea como bueno (paso 5). Solo aplica a resultados de GOOGLE: el
  // display_name de Nominatim siempre incluye el barrio "Norte" → daría falso
  // positivo en todo resultado nominatim.
  // Datos al 7-ago: Google conserva el bis en 123/193 direcciones bis del
  // cache — el guard solo frena el tercio riesgoso, no todo bis.
  const isGoogleResult = source === "google";
  const expectsBis = /\bbis\b/i.test(geocodeAddress);
  const bisLost = isGoogleResult && expectsBis && !!result &&
    !/\bbis\b/i.test(result.formatted);
  const FORMATTED_CARD_RES: Array<[string, RegExp]> = [
    ["norte", /(?:\bNte\.?\b|\bNorte\b|\(N\))/i],
    ["sur", /(?:\bSur\b|\bSud\b|\(S\))/i],
    ["oeste", /(?:\bOeste\b|\(O\))/i],
    ["este", /(?:\bEste\b|\(E\))/i],
  ];
  const inputCards = new Set(
    geocodeAddress.toLowerCase().match(/\b(norte|sur|este|oeste)\b/g) || [],
  );
  let cardinalAdded: string | null = null;
  if (isGoogleResult && result) {
    for (const [card, re] of FORMATTED_CARD_RES) {
      if (re.test(result.formatted) && !inputCards.has(card)) {
        cardinalAdded = card;
        break;
      }
    }
  }
  // ── 4c) FIX 6 (7-ago): guard de radio para NOMINATIM. Caso real #4928: "ruta 1,
  // 1636 entre 32 y 34" → Google no matcheó → Nominatim devolvió un punto a 25 km
  // de General Pico y quedó cacheado como bueno (pedido entregado con pin a 25 km).
  // Un resultado nominatim fuera del radio razonable de GP no se acepta con
  // confianza: suspect → needs_review, sin cachear. Solo aplica cuando la ciudad
  // es General Pico (default) — no rompe un tenant futuro de otra ciudad.
  const GP_CENTER = { lat: -35.6566, lng: -63.7568 };
  const NOMINATIM_MAX_RADIUS_M = 15000;
  let nominatimFar = false;
  if (result && source === "nominatim" && /general pico/i.test(city)) {
    const R = 6371000;
    const toRad = (d: number) => d * Math.PI / 180;
    const dLat = toRad(result.lat - GP_CENTER.lat);
    const dLng = toRad(result.lng - GP_CENTER.lng);
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(GP_CENTER.lat)) * Math.cos(toRad(result.lat)) *
      Math.sin(dLng / 2) ** 2;
    nominatimFar = 2 * R * Math.asin(Math.sqrt(a)) > NOMINATIM_MAX_RADIUS_M;
  }

  const suspect = bisLost || cardinalAdded !== null || nominatimFar;
  const suspectReason = bisLost
    ? "bis_lost"
    : cardinalAdded
    ? `cardinal_added_${cardinalAdded}`
    : nominatimFar
    ? "nominatim_out_of_radius"
    : null;
  if (suspect && result) {
    console.warn(
      "[geocode] SUSPECT",
      suspectReason,
      "para:",
      geocodeAddress,
      "-> formatted:",
      result.formatted,
    );
  }

  // 5) Persistir en cache (hit o miss). canonical_address = telemetría (qué canónico usó la capa).
  // GUARD: nunca pisar una corrección humana (source='manual_pin'), ni siquiera con force_refresh.
  // El lookup normal (paso 1) ya la devuelve y retorna antes; este guard cubre el camino force_refresh,
  // que se saltea el paso 1 y llegaría acá a sobrescribirla con un geocode automático.
  const { data: existingForKey } = await supabase
    .from("geocode_cache")
    .select("source")
    .eq("address_key", key)
    .limit(1);
  const isManualPin = existingForKey?.[0]?.source === "manual_pin";

  const upsertPayload = result
    ? {
        address_key: key,
        original_address: address,
        canonical_address: canonicalApplied ? geocodeAddress : null,
        lat: result.lat,
        lng: result.lng,
        found: true,
        source,
        formatted_address: result.formatted,
        updated_at: new Date().toISOString(),
      }
    : {
        address_key: key,
        original_address: address,
        canonical_address: canonicalApplied ? geocodeAddress : null,
        lat: null,
        lng: null,
        found: false,
        source: null,
        formatted_address: null,
        updated_at: new Date().toISOString(),
      };

  // FIX 1: un resultado sospechoso NO se cachea — si se cacheara como bueno, el
  // pin corrido quedaría pegado para todos los pedidos futuros de esa dirección.
  if (!isManualPin && !suspect) {
    await supabase
      .from("geocode_cache")
      .upsert(upsertPayload, { onConflict: "address_key" });
  }

  return new Response(
    JSON.stringify({
      lat: result?.lat ?? null,
      lng: result?.lng ?? null,
      found: !!result,
      source,
      formatted_address: result?.formatted ?? null,
      directional_recognized: directionalRecognized,
      canonical_used: canonicalApplied,
      suspect,
      suspect_reason: suspectReason,
      cached: false,
    }),
    {
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    },
  );
});
