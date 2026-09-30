// ============================================================
// snap-to-road edge function
// ============================================================
// Recibe { points: [[lat,lng], ...] } (máx 100) y devuelve los
// mismos puntos snappeados a la calle más cercana via Google Roads API.
// Si Google falla o falta la key, devuelve los puntos originales
// (degrada graciosamente — el tracking sigue funcionando).
//
// Fuente versionada 3-jul-2026 (antes solo deployada): idéntica al deploy v6
// salvo el allow-list CORS (fix headers custom).
// 30-sep-2026: + x-sesion-token en el allow-list (sesión firmada del hardening).
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  // REGLA: si un cliente suma un header custom, este allow-list se amplía en el MISMO commit.
  // (3-jul-2026: x-encargado-id/x-app/x-business-id faltaban → preflight rechazado desde
  // el panel encargado (dbEncargado) → el breadcrumb degradaba a puntos sin snapear.)
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-encargado-id, x-app, x-business-id, x-sesion-token",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }

  let body: { points?: number[][] } = {};
  try { body = await req.json(); } catch (_) {}
  const points = Array.isArray(body.points) ? body.points : [];
  if (!points.length) {
    return new Response(JSON.stringify({ snapped: [], source: "empty" }), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }
  if (points.length > 100) {
    return new Response(JSON.stringify({ error: "max 100 points per request" }), {
      status: 400, headers: { ...CORS, "Content-Type": "application/json" },
    });
  }

  const key = Deno.env.get("GOOGLE_MAPS_KEY");
  if (!key) {
    return new Response(JSON.stringify({ snapped: points, source: "no-key" }), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }

  // Google Roads API: snapToRoads con interpolate=false
  const path = points.map(p => `${p[0]},${p[1]}`).join("|");
  const url = `https://roads.googleapis.com/v1/snapToRoads?path=${encodeURIComponent(path)}&interpolate=false&key=${key}`;

  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.warn("[snap-to-road] Google HTTP", res.status);
      return new Response(JSON.stringify({ snapped: points, source: "google-http-error" }), {
        headers: { ...CORS, "Content-Type": "application/json" },
      });
    }
    const data = await res.json();
    const snappedPoints = data.snappedPoints || [];

    // Reconstruir array en el mismo orden que los puntos originales.
    // Si un punto no tiene snap, dejarlo original.
    const out = points.map((p, i) => {
      const sp = snappedPoints.find((s: any) => s.originalIndex === i);
      if (sp?.location) return [sp.location.latitude, sp.location.longitude];
      return p;
    });

    return new Response(JSON.stringify({ snapped: out, source: "google" }), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[snap-to-road] error:", (e as Error).message);
    return new Response(JSON.stringify({ snapped: points, source: "error" }), {
      headers: { ...CORS, "Content-Type": "application/json" },
    });
  }
});
