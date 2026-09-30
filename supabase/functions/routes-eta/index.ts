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
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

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
function estimateFallback(origin: number[], destinations: number[][]) {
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
    return new Response(JSON.stringify(estimateFallback(origin, destinations)), {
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

    return new Response(JSON.stringify({
      totalDurationSec: parseDur(route.duration),
      totalDistanceMeters: route.distanceMeters || 0,
      legs: (route.legs || []).map((l: any) => ({
        durationSec: parseDur(l.duration),
        distanceMeters: l.distanceMeters || 0,
      })),
      optimizedOrder: route.optimizedIntermediateWaypointIndex || null,
      polyline: route.polyline?.encodedPolyline || null,
      source: "google",
    }), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[routes-eta]", (e as Error).message);
    return new Response(JSON.stringify(estimateFallback(origin, destinations)), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }
});
