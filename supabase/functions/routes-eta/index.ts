// ============================================================
// routes-eta edge function
// ============================================================
// Recibe { origin: [lat,lng], destinations: [[lat,lng],...], optimize?: bool }
// y devuelve duration, distance, legs y opcionalmente el orden óptimo de
// los waypoints (TSP del Routes API: optimizeWaypointOrder).
//
// Casos de uso:
//  1. ETA simple cadete → cliente: 1 destino, optimize=false
//  2. Modal "Ordenar viajes" en cadete: N destinos, optimize=true
//
// Si Google falla o falta key, devuelve duration estimado por distancia
// haversine (40 km/h promedio en GP).
//
// Fuente versionada 3-jul-2026 (antes solo deployada): idéntica al deploy v6
// salvo el allow-list CORS (fix headers custom).
// 30-sep-2026: + x-sesion-token (sesión firmada del hardening; el cliente v192 ya no lo manda a edges,
// pero el allow-list lo admite para que un cliente futuro no muera en el preflight).
// 14-dic-2026 (v18): CACHE COMPARTIDO + FRENO DE CUPO (Brigada mig 00166, tabla routes_eta_cache).
//   · El cupo diario de Google ComputeRoutes se agotaba en pleno servicio (518× 429 el 13-dic).
//     Despacho (cada dispositivo), app cadete, panel y seguimiento piden la MISMA ruta por separado.
//   · Clave = optimize + origen redondeado a ~100 m + destinos redondeados a ~1 m. Se guarda SOLO
//     la respuesta de Google: 3 min (ruta) / 10 min (optimize). Un cache que falla NO rompe nada:
//     se sigue a Google como antes.
//   · Si Google responde 429 por cupo: se anota 'quota' 30 min y mientras tanto se responde el
//     estimado SIN llamar a Google (reason:'quota'). Ruidoso: console.error al activarse el freno.
//   · La respuesta suma `cached: true|false` y, en fallback, `reason`. Los clientes no cambian.
// 14-dic (v19, revisión de seguridad): el freno de 30 min es SOLO para el cupo diario (texto «per day»
//   del error de Google). Cualquier otro 429 (ráfaga por minuto, que un tercero puede provocar) frena
//   60 s.
// 14-dic (v20): LÍMITE POR LLAMADOR (Brigada mig 00167, routes_eta_rate + routes_eta_rate_hit). El edge
//   es público (lo usa seguimiento.html) → cualquiera podía gastar el cupo de Google. Se cuentan SOLO
//   las llamadas que van a Google, por IP y minuto; pasadas LIMITE_POR_MIN se responde el estimado
//   (reason:'limite'). Además un tope GLOBAL de 120/min entre todos (si alguien rota de IP).
//   Uso real del local: pico ~7/min en total.
// 14-dic (v21, revisión de seguridad): si el contador de la base falla, el límite NO se abre: sigue
//   con un contador de respaldo en memoria (mismos topes, por instancia del edge).
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL");
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const sb = SB_URL && SB_KEY ? createClient(SB_URL, SB_KEY, { auth: { persistSession: false } }) : null;
const TTL_RUTA_MS = 3 * 60 * 1000;
const TTL_OPT_MS = 10 * 60 * 1000;
const FRENO_CUPO_MS = 30 * 60 * 1000;   // cupo DIARIO agotado (mensaje «per day»)
const FRENO_MINUTO_MS = 60 * 1000;       // cualquier otro 429 (por minuto / ráfaga): freno corto
const LIMITE_POR_MIN = 40;               // llamadas a Google por IP y minuto
const LIMITE_GLOBAL_MIN = 120;           // tope entre TODOS (por si alguien rota de IP para saltear el de arriba)

async function contar(k: string): Promise<number> {
  const { data, error } = await sb!.rpc("routes_eta_rate_hit", { p_key: k });
  if (error) throw error;
  return Number(data) || 0;
}

// Respaldo en memoria (por instancia) para cuando el contador de la base no responde.
const memoria = new Map<string, number>();
function contarEnMemoria(k: string): number {
  if (memoria.size > 5000) memoria.clear();
  const n = (memoria.get(k) || 0) + 1;
  memoria.set(k, n);
  return n;
}

async function pasaLimite(req: Request): Promise<boolean> {
  // Primero los encabezados que pone la plataforma; x-forwarded-for (inventable) al final.
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") ||
    (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "sin-ip";
  const minuto = new Date().toISOString().slice(0, 16);
  const enMemoria = () => {
    for (const k of memoria.keys()) if (!k.endsWith(minuto)) memoria.delete(k);
    return contarEnMemoria("ip|" + ip + "|" + minuto) <= LIMITE_POR_MIN &&
      contarEnMemoria("total|" + minuto) <= LIMITE_GLOBAL_MIN;
  };
  if (!sb) return enMemoria();
  try {
    const nIp = await contar("ip|" + ip + "|" + minuto);
    if (nIp > LIMITE_POR_MIN) { if (nIp === LIMITE_POR_MIN + 1) console.warn("[routes-eta] límite por llamador alcanzado:", ip); return false; }
    const nTot = await contar("total|" + minuto);
    if (nTot > LIMITE_GLOBAL_MIN) { if (nTot === LIMITE_GLOBAL_MIN + 1) console.error("[routes-eta] TOPE GLOBAL por minuto alcanzado — posible abuso"); return false; }
    return true;
  } catch (_) {
    console.warn("[routes-eta] contador de la base no responde — límite en memoria");
    return enMemoria();
  }
}

function claveCache(origin: number[], destinations: number[][], optimize: boolean): string {
  const o = origin.map((v) => Number(v).toFixed(3)).join(",");
  const d = destinations.map((p) => p.map((v) => Number(v).toFixed(5)).join(",")).join("|");
  return (optimize ? "opt" : "ruta") + ":" + o + ">" + d;
}

async function leerCache(k: string, ttlMs: number): Promise<any | null> {
  if (!sb) return null;
  try {
    const { data } = await sb.from("routes_eta_cache").select("response, created_at").eq("cache_key", k).maybeSingle();
    if (!data) return null;
    if (Date.now() - new Date(data.created_at).getTime() > ttlMs) return null;
    return data.response;
  } catch (_) { return null; }
}

async function guardarCache(k: string, response: unknown): Promise<void> {
  if (!sb) return;
  try {
    await sb.from("routes_eta_cache").upsert({ cache_key: k, response, created_at: new Date().toISOString() });
    if (Math.random() < 0.03) {  // limpieza de lo viejo, de a poco
      await sb.from("routes_eta_cache").delete().lt("created_at", new Date(Date.now() - 2 * 3600 * 1000).toISOString()).not("cache_key", "in", "(quota,quota_min)");
      await sb.from("routes_eta_rate").delete().lt("created_at", new Date(Date.now() - 3600 * 1000).toISOString());
    }
  } catch (_) { /* el cache es un ahorro, nunca una condición */ }
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  // REGLA: si un cliente suma un header custom, este allow-list se amplía en el MISMO commit.
  // (3-jul-2026: x-encargado-id/x-app/x-business-id faltaban → preflight rechazado desde
  // clientes con headers custom — panel encargado desde mayo, app cadete desde v99.)
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-encargado-id, x-app, x-business-id, x-sesion-token",
};

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Fallback: estima duración a 40 km/h promedio (calles urbanas GP)
function estimateFallback(origin: number[], destinations: number[][], reason = "error") {
  const speedMps = 40 * 1000 / 3600; // 40 km/h en m/s
  let totalDist = 0;
  const legs: any[] = [];
  let prev = origin;
  for (const d of destinations) {
    const dist = haversine(prev[0], prev[1], d[0], d[1]) * 1.4; // factor 1.4 por calles vs línea recta
    totalDist += dist;
    legs.push({ durationSec: Math.round(dist / speedMps), distanceMeters: Math.round(dist) });
    prev = d;
  }
  return {
    totalDurationSec: Math.round(totalDist / speedMps),
    totalDistanceMeters: Math.round(totalDist),
    legs,
    optimizedOrder: null,
    polyline: null,
    source: "fallback",
    reason,
    cached: false,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405, headers: { ...CORS, "Content-Type": "application/json" },
    });
  }

  let body: { origin?: number[]; destinations?: number[][]; optimize?: boolean } = {};
  try { body = await req.json(); } catch (_) {}

  const origin = body.origin;
  const destinations = body.destinations || [];
  const optimize = body.optimize === true;

  if (!Array.isArray(origin) || origin.length !== 2) {
    return new Response(JSON.stringify({ error: "origin [lat,lng] required" }), {
      status: 400, headers: { ...CORS, "Content-Type": "application/json" },
    });
  }
  if (!destinations.length) {
    return new Response(JSON.stringify({ error: "destinations array required" }), {
      status: 400, headers: { ...CORS, "Content-Type": "application/json" },
    });
  }

  const key = Deno.env.get("GOOGLE_MAPS_KEY");
  if (!key) {
    return new Response(JSON.stringify(estimateFallback(origin, destinations, "sin_key")), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }

  // 1) ¿Ya la pidió otro hace un rato? → misma respuesta, sin gastar cupo.
  const ck = claveCache(origin, destinations, optimize);
  const enCache = await leerCache(ck, optimize ? TTL_OPT_MS : TTL_RUTA_MS);
  if (enCache) {
    return new Response(JSON.stringify({ ...enCache, cached: true }), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }
  // 2) ¿Google ya dijo «sin cupo»? → estimado sin llamarlo (se reintenta cada 30 min).
  if (await leerCache("quota", FRENO_CUPO_MS) || await leerCache("quota_min", FRENO_MINUTO_MS)) {
    return new Response(JSON.stringify(estimateFallback(origin, destinations, "quota")), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }

  // 3) Límite por llamador: solo cuenta lo que de verdad va a gastar cupo de Google.
  if (!(await pasaLimite(req))) {
    return new Response(JSON.stringify(estimateFallback(origin, destinations, "limite")), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }

  // Routes API v2: computeRoutes
  const last = destinations[destinations.length - 1];
  const intermediates = destinations.slice(0, -1).map(d => ({
    location: { latLng: { latitude: d[0], longitude: d[1] } }
  }));
  const reqBody: any = {
    origin: { location: { latLng: { latitude: origin[0], longitude: origin[1] } } },
    destination: { location: { latLng: { latitude: last[0], longitude: last[1] } } },
    travelMode: "DRIVE",
    routingPreference: "TRAFFIC_AWARE",
    languageCode: "es-AR",
    units: "METRIC",
  };
  if (intermediates.length) {
    reqBody.intermediates = intermediates;
    if (optimize) reqBody.optimizeWaypointOrder = true;
  }

  try {
    const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "X-Goog-Api-Key": key,
        "Content-Type": "application/json",
        "X-Goog-FieldMask": "routes.duration,routes.distanceMeters,routes.legs.duration,routes.legs.distanceMeters,routes.optimizedIntermediateWaypointIndex,routes.polyline.encodedPolyline",
      },
      body: JSON.stringify(reqBody),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.warn("[routes-eta] HTTP", res.status, errText.slice(0, 200));
      if (res.status === 429) {
        const diario = /per\s*day/i.test(errText);
        if (diario) console.error("[routes-eta] CUPO DIARIO DE GOOGLE AGOTADO — rutas en modo estimado, se reintenta en 30 min");
        else console.warn("[routes-eta] 429 de Google (no diario) — freno de 60 s");
        await guardarCache(diario ? "quota" : "quota_min", { at: new Date().toISOString(), status: 429 });
        return new Response(JSON.stringify(estimateFallback(origin, destinations, "quota")), {
          headers: { ...CORS, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify(estimateFallback(origin, destinations)), {
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }

    const data = await res.json();
    const route = data.routes?.[0];
    if (!route) {
      return new Response(JSON.stringify(estimateFallback(origin, destinations)), {
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }

    const parseDur = (s: string | undefined) => {
      if (!s) return 0;
      return parseInt(String(s).replace(/[^\d]/g, ""), 10) || 0;
    };

    const salida = {
      totalDurationSec: parseDur(route.duration),
      totalDistanceMeters: route.distanceMeters || 0,
      legs: (route.legs || []).map((l: any) => ({
        durationSec: parseDur(l.duration),
        distanceMeters: l.distanceMeters || 0,
      })),
      optimizedOrder: route.optimizedIntermediateWaypointIndex || null,
      polyline: route.polyline?.encodedPolyline || null,
      source: "google",
    };
    await guardarCache(ck, salida);
    return new Response(JSON.stringify({ ...salida, cached: false }), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[routes-eta]", (e as Error).message);
    return new Response(JSON.stringify(estimateFallback(origin, destinations)), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }
});
