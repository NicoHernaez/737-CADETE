// ============================================================
// Edge Function: process-geocode-queue
// ============================================================
// Sprint 1.4 de Vespa. Drena la tabla geocode_queue: para cada
// pedido sin zona, invoca la edge `geocode` existente, calcula
// la zona con match_zone_by_coords, y escribe orders.delivery_*.
//
// Triggers: cron c/30s (Sprint 1.5) o invocacion manual via
// ?dry_run=true para validar sin escribir.
//
// Contrato:
// - GET/POST /process-geocode-queue              -> ciclo real
// - GET/POST /process-geocode-queue?dry_run=true -> simulacion
//
// Output JSON:
// {
//   processed, done, needs_review, failed, retried,
//   cache_hits, google_hits, nominatim_hits,
//   duration_ms, dry_run,
//   would_have?: [...] // solo en dry_run
// }
//
// Decisiones de diseno (acordadas con el usuario):
// 1. Llamada a `geocode` via supabase.functions.invoke (HTTP).
//    Mantiene independencia, hereda cambios automaticos.
// 2. Lock + claim via RPC SQL `lock_and_claim_geocode_batch`
//    (supabase-js no soporta FOR UPDATE SKIP LOCKED directo).
// 3. dry_run: SELECT sin lock, llama geocode + match_zone, NO
//    escribe orders, NO marca processing, NO incrementa attempts.
//    Devuelve teorico en `would_have`.
// 4. Backoff de reintentos: next_attempt_at = now() + 2min en
//    not_found; now() + 30s en error de infra.
// 5. Error de infra (HTTP 5xx, timeout, RPC error) NO consume
//    attempt: revertimos attempts - 1 ya que el RPC lo incremento.
// 6. outside_max_radius=true: escribimos delivery_zone_id con la
//    zona de fallback (asi orders no queda con NULL) Y queue
//    pasa a needs_review (senal para Vespa).
// 7. Paralelismo: Promise.all sobre las 10 filas. Suficientemente
//    bajo para no levantar abuse en Google, suficientemente
//    rapido para no quedarse cerca del timeout.
// 8. (14-dic-2026, Brigada mig 00168) ANTES de geocodear: si el MISMO
//    cliente ya tuvo un pin PUESTO A MANO en la misma calle y numero
//    (RPC ubicacion_manual_conocida, ignora «entre/esquina/depto»), se usa
//    ese pin sin preguntarle a Google (source 'cliente'). Solo pines a mano:
//    los de Google viejos estaban mal en 14/14 discrepancias. Si el RPC
//    falla, se sigue como siempre (geocode).
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, SupabaseClient } from "jsr:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const BATCH_SIZE = 10;
const BACKOFF_NOT_FOUND_MS = 2 * 60 * 1000;
const BACKOFF_INFRA_MS = 30 * 1000;

interface QueueRow {
  id: string;
  order_id: string;
  address: string;
  attempts: number;
}

interface ProcessOutcome {
  queue_id: string;
  order_id: string;
  address: string;
  status_final: "done" | "needs_review" | "failed" | "pending" | "infra_retry";
  source: "cache" | "google" | "nominatim" | "cliente" | null;
  duration_ms: number;
  business_id?: string | null;
  error?: string;
  would_have?: {
    lat: number;
    lng: number;
    zone_id: string | null;
    outside_max_radius: boolean;
    formatted_address: string | null;
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function futureIso(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

// Loggea un objeto JSON. Supabase Edge captura console.log.
// Se puede buscar por queue_id u order_id post-mortem.
function logRow(o: ProcessOutcome): void {
  console.log(JSON.stringify({
    fn: "process-geocode-queue",
    queue_id: o.queue_id,
    order_id: o.order_id,
    address: o.address,
    status_final: o.status_final,
    source: o.source,
    duration_ms: o.duration_ms,
    business_id: o.business_id ?? null,
    error: o.error ?? null,
  }));
}

async function markInfraRetry(
  supabase: SupabaseClient,
  row: QueueRow,
  errorMsg: string,
): Promise<void> {
  // Error de infra: revertimos el attempt incrementado por el RPC y
  // posponemos 30s. La fila queda elegible rapido para el proximo ciclo.
  await supabase.from("geocode_queue").update({
    status: "pending",
    attempts: Math.max(0, row.attempts - 1),
    next_attempt_at: futureIso(BACKOFF_INFRA_MS),
    last_error: `infra: ${errorMsg}`,
  }).eq("id", row.id);
}

async function processOne(
  supabase: SupabaseClient,
  row: QueueRow,
  dryRun: boolean,
): Promise<ProcessOutcome> {
  const start = Date.now();
  const base = {
    queue_id: row.id,
    order_id: row.order_id,
    address: row.address,
  };

  // 1) Llamar edge `geocode`
  let geo: {
    found: boolean;
    lat: number | null;
    lng: number | null;
    source: "cache" | "google" | "nominatim" | "cliente" | null;
    formatted_address: string | null;
    suspect?: boolean;
    suspect_reason?: string | null;
  } | null = null;

  // 0) ¿El mismo cliente ya tiene un pin a mano en esta calle y número?
  try {
    const { data: conocida, error: cErr } = await supabase.rpc("ubicacion_manual_conocida", { p_order_id: row.order_id });
    if (cErr) {
      console.warn(JSON.stringify({ fn: "process-geocode-queue", warn: "ubicacion_conocida_failed", order_id: row.order_id, error: cErr.message }));
    } else if (conocida?.[0]?.lat != null && conocida?.[0]?.lng != null) {
      geo = { found: true, lat: conocida[0].lat, lng: conocida[0].lng, source: "cliente", formatted_address: null };
    }
  } catch (e) {
    console.warn(JSON.stringify({ fn: "process-geocode-queue", warn: "ubicacion_conocida_threw", order_id: row.order_id, error: (e as Error).message }));
  }

  if (!geo) try {
    const { data, error } = await supabase.functions.invoke("geocode", {
      body: { address: row.address },
    });
    if (error) throw new Error(error.message ?? "geocode invoke error");
    geo = data;
  } catch (err) {
    const msg = (err as Error).message;
    const out: ProcessOutcome = {
      ...base,
      status_final: "infra_retry",
      source: null,
      duration_ms: Date.now() - start,
      error: msg,
    };
    if (!dryRun) await markInfraRetry(supabase, row, msg);
    logRow(out);
    return out;
  }

  // 2) Not found en geocode: retry o failed (consume attempt)
  if (!geo || !geo.found || geo.lat === null || geo.lng === null) {
    const willRetry = row.attempts < 3;
    const finalStatus: ProcessOutcome["status_final"] = willRetry
      ? "pending"
      : "failed";
    const out: ProcessOutcome = {
      ...base,
      status_final: finalStatus,
      source: null,
      duration_ms: Date.now() - start,
    };
    if (!dryRun) {
      const update: Record<string, unknown> = {
        last_error: "geocoder returned not_found",
      };
      if (willRetry) {
        update.status = "pending";
        update.next_attempt_at = futureIso(BACKOFF_NOT_FOUND_MS);
      } else {
        update.status = "failed";
        update.processed_at = nowIso();
      }
      await supabase.from("geocode_queue").update(update).eq("id", row.id);
    }
    logRow(out);
    return out;
  }

  // 2b) FIX 1 (7-ago): resultado SOSPECHOSO (bis perdido / cardinal fantasma,
  //     ver guard 4b de la edge geocode). NO escribimos orders: un pin corrido
  //     activo es peor que sin pin — engaña al cadete y a la auto-entrega
  //     (#5240 quedó a 2,1 km del destino real). La fila pasa a needs_review
  //     con las coords propuestas para que el humano confirme o pinche el pin
  //     manual. Telemetría medible: last_error = 'suspect: <razón>'.
  if (geo.suspect === true) {
    const reason = `suspect: ${geo.suspect_reason ?? "unknown"}`;
    const out: ProcessOutcome = {
      ...base,
      status_final: "needs_review",
      source: geo.source,
      duration_ms: Date.now() - start,
      error: reason,
    };
    if (!dryRun) {
      await supabase.from("geocode_queue").update({
        status: "needs_review",
        result_lat: geo.lat,
        result_lng: geo.lng,
        result_source: geo.source,
        processed_at: nowIso(),
        last_error: reason,
      }).eq("id", row.id);
    }
    logRow(out);
    return out;
  }

  // 3) business_id del pedido en cola (para scopear la zona por tenant).
  //    fail-soft para el sistema (seguimos con null = match global de siempre),
  //    fail-loud para nosotros (console.warn si el SELECT falla o viene null).
  let businessId: string | null = null;
  {
    const { data: ordRows, error: ordErr } = await supabase
      .from("orders").select("business_id").eq("id", row.order_id).limit(1);
    if (ordErr) {
      console.warn(JSON.stringify({
        fn: "process-geocode-queue",
        warn: "business_id_fetch_failed",
        order_id: row.order_id,
        error: ordErr.message,
      }));
    } else {
      businessId = ordRows?.[0]?.business_id ?? null;
      if (businessId === null) {
        console.warn(JSON.stringify({
          fn: "process-geocode-queue",
          warn: "business_id_null",
          order_id: row.order_id,
        }));
      }
    }
  }

  // 3b) Found: calcular zona via match_zone_by_coords (scopeada por tenant)
  const { data: zoneData, error: zoneError } = await supabase.rpc(
    "match_zone_by_coords",
    { p_lat: geo.lat, p_lng: geo.lng, p_business_id: businessId },
  );

  if (zoneError) {
    const msg = `match_zone failed: ${zoneError.message}`;
    const out: ProcessOutcome = {
      ...base,
      status_final: "infra_retry",
      source: geo.source,
      duration_ms: Date.now() - start,
      error: msg,
    };
    if (!dryRun) await markInfraRetry(supabase, row, msg);
    logRow(out);
    return out;
  }

  const zoneRow = (zoneData?.[0] ?? {}) as {
    zone_id?: string;
    outside_max_radius?: boolean;
  };
  const zoneId = zoneRow.zone_id ?? null;
  const outsideMaxRadius = zoneRow.outside_max_radius === true;
  const finalStatus: ProcessOutcome["status_final"] = outsideMaxRadius
    ? "needs_review"
    : "done";

  const out: ProcessOutcome = {
    ...base,
    status_final: finalStatus,
    source: geo.source,
    duration_ms: Date.now() - start,
    business_id: businessId,
    would_have: dryRun
      ? {
        lat: geo.lat,
        lng: geo.lng,
        zone_id: zoneId,
        outside_max_radius: outsideMaxRadius,
        formatted_address: geo.formatted_address,
      }
      : undefined,
  };

  if (!dryRun) {
    // 4) Escribir orders (lat/lng/zone_id). Si falla, infra_retry.
    const { error: ordersErr } = await supabase.from("orders").update({
      delivery_lat: geo.lat,
      delivery_lng: geo.lng,
      delivery_zone_id: zoneId,
    }).eq("id", row.order_id);

    if (ordersErr) {
      const msg = `orders update failed: ${ordersErr.message}`;
      const errOut: ProcessOutcome = {
        ...out,
        status_final: "infra_retry",
        error: msg,
      };
      await markInfraRetry(supabase, row, msg);
      logRow(errOut);
      return errOut;
    }

    // 5) Marcar queue como done o needs_review
    await supabase.from("geocode_queue").update({
      status: finalStatus,
      result_lat: geo.lat,
      result_lng: geo.lng,
      result_zone_id: zoneId,
      result_source: geo.source,
      result_outside_max_radius: outsideMaxRadius,
      processed_at: nowIso(),
      last_error: null,
    }).eq("id", row.id);
  }

  logRow(out);
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST" && req.method !== "GET") {
    return new Response(JSON.stringify({ error: "method not allowed" }), {
      status: 405,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const url = new URL(req.url);
  const dryRun = url.searchParams.get("dry_run") === "true";
  const startTotal = Date.now();

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  // Levantar batch de filas elegibles
  let rows: QueueRow[] = [];
  try {
    if (dryRun) {
      // Sin lock: SELECT directo, no marca processing, no incrementa attempts
      const { data, error } = await supabase
        .from("geocode_queue")
        .select("id, order_id, address, attempts")
        .eq("status", "pending")
        .lt("attempts", 3)
        .lte("next_attempt_at", nowIso())
        .order("next_attempt_at", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(BATCH_SIZE);
      if (error) throw new Error(error.message);
      rows = (data ?? []) as QueueRow[];
    } else {
      // Real: RPC con FOR UPDATE SKIP LOCKED + UPDATE atomico
      const { data, error } = await supabase.rpc(
        "lock_and_claim_geocode_batch",
        { p_limit: BATCH_SIZE },
      );
      if (error) throw new Error(error.message);
      rows = (data ?? []) as QueueRow[];
    }
  } catch (err) {
    const msg = (err as Error).message;
    console.log(JSON.stringify({
      fn: "process-geocode-queue",
      event: "fetch_batch_failed",
      error: msg,
      dry_run: dryRun,
    }));
    return new Response(
      JSON.stringify({
        error: msg,
        processed: 0,
        dry_run: dryRun,
      }),
      {
        status: 500,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      },
    );
  }

  // Procesar en paralelo (10 max -> seguro para Google)
  const outcomes = await Promise.all(
    rows.map((row) => processOne(supabase, row, dryRun)),
  );

  // Telemetria
  const out = {
    processed: outcomes.length,
    done: outcomes.filter((o) => o.status_final === "done").length,
    needs_review:
      outcomes.filter((o) => o.status_final === "needs_review").length,
    failed: outcomes.filter((o) => o.status_final === "failed").length,
    retried: outcomes.filter((o) =>
      o.status_final === "pending" || o.status_final === "infra_retry"
    ).length,
    cache_hits: outcomes.filter((o) => o.source === "cache").length,
    google_hits: outcomes.filter((o) => o.source === "google").length,
    nominatim_hits: outcomes.filter((o) => o.source === "nominatim").length,
    cliente_hits: outcomes.filter((o) => o.source === "cliente").length,
    duration_ms: Date.now() - startTotal,
    dry_run: dryRun,
    would_have: dryRun
      ? outcomes.map((o) => ({
        queue_id: o.queue_id,
        order_id: o.order_id,
        address: o.address,
        status_would_be: o.status_final,
        source: o.source,
        ...(o.would_have ?? {}),
      }))
      : undefined,
  };

  return new Response(JSON.stringify(out), {
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
});
