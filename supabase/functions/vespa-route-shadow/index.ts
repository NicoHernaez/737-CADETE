// ============================================================
// Edge Function: vespa-route-shadow — Vespa pieza 3: RUTAS MODO SOMBRA
// ============================================================
// Corre a posteriori (cron 06:25 ART, día operativo ya cerrado) y por cada
// tenant con business_config.route_shadow.enabled compara, tanda por tanda:
//   · suggested_order — lo que Vespa hubiera sugerido: TSP de routes-eta por
//     distancia + ajuste por hora pactada (scheduled_for) y edad (created_at).
//     "Tipo de carga" NO está estructurado en orders → factores.carga = null
//     en v1 (no se inventa; cuando exista el campo, se suma acá).
//   · actual_order — el orden real (delivered_at ASC dentro de la tanda).
//   · plan_order — el TSP de despacho (orders.delivery_order) cuando la tanda
//     vino de un despacho batch.
//   · verdict — ganador lexicográfico m3 (violaciones pactada) → m2 (espera
//     del último cliente, min) → m1 (tiempo total estimado, s).
// CERO UI: solo escribe en vespa_route_shadow. READ-ONLY sobre orders y
// business_config (jamás toca pedidos). Falla RUIDOSA: una tanda incomputable
// TAMBIÉN inserta fila, con `error` poblado.
//
// Body opcional: { date?: 'YYYY-MM-DD', dry_run?: boolean }
//   sin date → día operativo ANTERIOR (día operativo = 6 AM ART a 6 AM ART).
//
// DECISIONES DECLARADAS:
//   · Tandas de 1 pedido: SE REGISTRAN con match trivial (match_pct 100,
//     verdict.ganador='trivial_single'), SIN llamar a Google (costo 0) — así
//     el histórico mide cobertura completa, no solo tandas comparables.
//   · Presupuesto Google: máx 2 llamadas routes-eta por tanda (1 TSP sugerido
//     + 1 ETAs del orden real). Tanda >8 paradas o con coords incompletas →
//     fila con error, sin llamar a Google.
//   · Semántica TSP = la MISMA que ya usa el producto (modal "Ordenar viajes"
//     / routes-eta optimizeWaypointOrder): el último destino de la lista queda
//     fijo como destino final y se optimizan los intermedios. Las destinations
//     se pasan por created_at ASC (neutral).
//   · Si el ajuste por pactada reordena el TSP, los legs de Google ya no
//     aplican a la nueva secuencia → las ETAs del sugerido se re-estiman por
//     haversine 40 km/h × 1.4 (el MISMO fallback de routes-eta) y el verdict
//     lo declara en eta_source_sugerido. (3ª llamada a Google = fuera de
//     presupuesto.)
//   · Origen: business_config.location si viene como GeoJSON Point; si no,
//     fallback RUIDOSO (console.warn) al local 7Tres7 conocido
//     -35.6606454,-63.7539181 SOLO para el tenant default — otro tenant sin
//     location = fila con error (no se le inventa un origen).
//   · Pedidos delivered sin driver_id no forman tanda (no hay a quién
//     atribuir la ruta) → se cuentan en la respuesta como skipped_no_driver.
//   · scheduled_for es texto libre ("23:50", "23hs", "Lo antes posible") →
//     parser tolerante: solo HH:MM / HHhs se toman como pactada; el resto es
//     "sin pactada" (el crudo queda en factores.pactada para auditoría).
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// CORS espejo del edge `geocode` (REGLA 4: allow-list completo de headers custom).
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-encargado-id, x-app, x-business-id",
};

const DEFAULT_TENANT_ID = "d162fbc2-7dfc-4afb-88d0-75c491876ca5"; // 7Tres7
const ORIGIN_FALLBACK_7TRES7: [number, number] = [-35.6606454, -63.7539181]; // local Calle 18 n 737
const MAX_STOPS = 8; // cap del despacho batch; más que esto no se llama a Google
const ART_OFFSET_MS = 3 * 3600 * 1000; // ART = UTC-3 fijo (sin DST)

type OrderRow = {
  id: string;
  order_number: number;
  driver_id: string | null;
  delivery_order: number | null;
  scheduled_for: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  created_at: string;
  delivering_at: string | null;
  delivered_at: string;
};

// ── helpers ──────────────────────────────────────────────────

function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Legs estimados por haversine (mismo fallback que routes-eta: 40 km/h, factor 1.4)
function estimateLegs(origin: [number, number], stops: OrderRow[]) {
  const speedMps = (40 * 1000) / 3600;
  let prev: [number, number] = origin;
  return stops.map((o) => {
    const dist = haversineM(prev[0], prev[1], o.delivery_lat!, o.delivery_lng!) * 1.4;
    prev = [o.delivery_lat!, o.delivery_lng!];
    return { durationSec: Math.round(dist / speedMps), distanceMeters: Math.round(dist) };
  });
}

// scheduled_for texto libre → Date UTC dentro del día operativo, o null.
// Acepta "23:50", "23.50", "23hs", "23 hs", "23". Rechaza texto libre.
function parsePactada(raw: string | null, shiftDate: string): Date | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(?:hs?\.?)?$/i);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  if (h > 23 || min > 59) return null;
  // Hora ART sobre el día operativo: horas 0-5 pertenecen a la madrugada SIGUIENTE
  const base = new Date(`${shiftDate}T00:00:00-03:00`).getTime();
  const dayShift = h < 6 ? 24 * 3600 * 1000 : 0;
  return new Date(base + dayShift + h * 3600 * 1000 + min * 60 * 1000);
}

function artHour(iso: string): number {
  return new Date(new Date(iso).getTime() - ART_OFFSET_MS).getUTCHours();
}

// ETAs absolutas por parada dado un inicio y legs secuenciales
function absEtas(startMs: number, legs: { durationSec: number }[]): number[] {
  let t = startMs;
  return legs.map((l) => {
    t += l.durationSec * 1000;
    return t;
  });
}

function countViolations(
  stops: OrderRow[],
  etas: number[],
  pactadas: Map<string, Date | null>,
): number {
  let v = 0;
  stops.forEach((o, i) => {
    const p = pactadas.get(o.id);
    if (p && etas[i] > p.getTime()) v++;
  });
  return v;
}

// ── main ─────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  let body: { date?: string; dry_run?: boolean } = {};
  try {
    body = await req.json();
  } catch (_) { /* body vacío = defaults */ }

  const dryRun = body.dry_run === true;

  // Día operativo objetivo: explícito, o el ANTERIOR al que corre ahora.
  let targetDate: string;
  if (body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
    targetDate = body.date;
  } else {
    const opNow = new Date(Date.now() - ART_OFFSET_MS - 6 * 3600 * 1000); // ART − 6h
    const y = new Date(opNow.getTime() - 24 * 3600 * 1000);
    targetDate = y.toISOString().slice(0, 10);
  }
  // Ventana UTC del día operativo: [D 06:00 ART, D+1 06:00 ART) = [D 09:00Z, D+1 09:00Z)
  const winStart = new Date(`${targetDate}T09:00:00Z`);
  const winEnd = new Date(winStart.getTime() + 24 * 3600 * 1000);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const errors: string[] = [];
  let tandas = 0;
  let computed = 0;
  let skippedNoDriver = 0;
  const tenantsRun: string[] = [];
  const dryRows: unknown[] = [];

  // Tenants con modo sombra prendido
  const { data: tenants, error: tenantsErr } = await supabase
    .from("business_config")
    .select("id, slug, location, route_shadow")
    .eq("route_shadow->>enabled", "true");

  if (tenantsErr) {
    return new Response(
      JSON.stringify({ error: `business_config: ${tenantsErr.message}` }),
      { status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } },
    );
  }

  for (const tenant of tenants ?? []) {
    try {
      tenantsRun.push(tenant.slug ?? tenant.id);

      // ── Origen del tenant
      let origin: [number, number] | null = null;
      const loc = tenant.location as { type?: string; coordinates?: number[] } | null;
      if (loc && loc.type === "Point" && Array.isArray(loc.coordinates) && loc.coordinates.length === 2) {
        origin = [loc.coordinates[1], loc.coordinates[0]]; // GeoJSON = [lng,lat]
      } else if (tenant.id === DEFAULT_TENANT_ID) {
        console.warn(
          `[vespa-route-shadow] business_config.location NULL para 7Tres7 → fallback hardcode local ${ORIGIN_FALLBACK_7TRES7} (setear location en config para matar este warn)`,
        );
        origin = ORIGIN_FALLBACK_7TRES7;
      }
      // origin === null (tenant no-default sin location) → cada tanda insertará fila con error

      // ── Pedidos delivered del día operativo (READ-ONLY)
      const { data: orders, error: ordersErr } = await supabase
        .from("orders")
        .select(
          "id, order_number, driver_id, delivery_order, scheduled_for, delivery_lat, delivery_lng, created_at, delivering_at, delivered_at",
        )
        .eq("business_id", tenant.id)
        .eq("delivery_type", "delivery")
        .eq("status", "delivered")
        .gte("delivered_at", winStart.toISOString())
        .lt("delivered_at", winEnd.toISOString())
        .order("delivered_at", { ascending: true })
        .limit(1500);

      if (ordersErr) throw new Error(`orders: ${ordersErr.message}`);
      // PostgREST serializa numeric como string → normalizar coords a Number
      const rows = ((orders ?? []) as OrderRow[]).map((o) => ({
        ...o,
        delivery_lat: o.delivery_lat == null ? null : Number(o.delivery_lat),
        delivery_lng: o.delivery_lng == null ? null : Number(o.delivery_lng),
      }));
      // Cap 1000 filas de Supabase: un día de un tenant jamás debería acercarse,
      // pero si el fetch vino lleno lo declaramos ruidoso en la respuesta.
      if (rows.length >= 1000) {
        errors.push(`${tenant.slug}: fetch de orders devolvió ${rows.length} filas — posible truncamiento por cap`);
      }

      // ── Agrupar por driver + solape de ventanas delivering_at→delivered_at
      const byDriver = new Map<string, OrderRow[]>();
      for (const o of rows) {
        if (!o.driver_id) {
          skippedNoDriver++;
          continue;
        }
        if (!byDriver.has(o.driver_id)) byDriver.set(o.driver_id, []);
        byDriver.get(o.driver_id)!.push(o);
      }

      const batches: { driverId: string; orders: OrderRow[] }[] = [];
      for (const [driverId, list] of byDriver) {
        // Ventana de cada pedido: [delivering_at ?? delivered_at, delivered_at]
        const sorted = [...list].sort((a, b) =>
          new Date(a.delivering_at ?? a.delivered_at).getTime() -
          new Date(b.delivering_at ?? b.delivered_at).getTime()
        );
        let cur: OrderRow[] = [];
        let curMaxEnd = 0;
        for (const o of sorted) {
          const s = new Date(o.delivering_at ?? o.delivered_at).getTime();
          const e = new Date(o.delivered_at).getTime();
          if (cur.length && s <= curMaxEnd) {
            cur.push(o);
            curMaxEnd = Math.max(curMaxEnd, e);
          } else {
            if (cur.length) batches.push({ driverId, orders: cur });
            cur = [o];
            curMaxEnd = e;
          }
        }
        if (cur.length) batches.push({ driverId, orders: cur });
      }

      // ── Procesar cada tanda
      for (const batch of batches) {
        tandas++;
        const stops = batch.orders;
        const firstStartIso = stops
          .map((o) => o.delivering_at ?? o.delivered_at)
          .sort()[0];
        const batchKey = String(Math.floor(new Date(firstStartIso).getTime() / 1000));
        const h = artHour(firstStartIso);
        const shift = h >= 10 && h < 16 ? "mediodia" : "noche";

        const baseRow = {
          business_id: tenant.id,
          shift_date: targetDate,
          shift,
          driver_id: batch.driverId,
          batch_key: batchKey,
        };

        const upsertRow = async (row: Record<string, unknown>) => {
          if (dryRun) {
            dryRows.push(row);
            return;
          }
          const { error: upErr } = await supabase
            .from("vespa_route_shadow")
            .upsert(row, { onConflict: "business_id,shift_date,shift,driver_id,batch_key" });
          if (upErr) {
            errors.push(`upsert tanda ${batchKey} (${tenant.slug}): ${upErr.message}`);
          } else {
            computed++;
          }
        };

        try {
          // Orden real: delivered_at ASC
          const real = [...stops].sort((a, b) =>
            new Date(a.delivered_at).getTime() - new Date(b.delivered_at).getTime()
          );
          const actualOrder = real.map((o, i) => ({ order_id: o.id, pos: i + 1, order_number: o.order_number }));
          const realStartMs = new Date(firstStartIso).getTime();
          const realEndMs = new Date(real[real.length - 1].delivered_at).getTime();
          const realTotalMeasuredS = Math.round((realEndMs - realStartMs) / 1000);

          // plan_order: TSP de despacho, cuando ≥2 pedidos de la tanda lo traen
          const withPlan = stops.filter((o) => o.delivery_order != null);
          const planOrder = withPlan.length >= 2
            ? [...withPlan]
              .sort((a, b) => a.delivery_order! - b.delivery_order!)
              .map((o, i) => ({ order_id: o.id, pos: i + 1, order_number: o.order_number, delivery_order: o.delivery_order }))
            : null;

          // ── Tanda de 1: registro trivial, sin Google (decisión declarada arriba)
          if (stops.length === 1) {
            const o = stops[0];
            await upsertRow({
              ...baseRow,
              suggested_order: [{
                order_id: o.id,
                pos: 1,
                factores: {
                  dist_m: null,
                  edad_min: Math.round((realStartMs - new Date(o.created_at).getTime()) / 60000),
                  pactada: o.scheduled_for,
                  carga: null, // v1: no estructurado en orders
                },
              }],
              actual_order: actualOrder,
              plan_order: planOrder,
              match_pct: 100,
              divergences: [],
              verdict: {
                ganador: "trivial_single",
                m1_total_est_s: null,
                m2_espera_ultimo_min: null,
                m3_violaciones_pactada: 0,
                real_total_s: realTotalMeasuredS,
              },
              error: null,
            });
            continue;
          }

          // ── Guardas de costo ANTES de llamar a Google
          if (stops.length > MAX_STOPS) {
            await upsertRow({
              ...baseRow,
              actual_order: actualOrder,
              plan_order: planOrder,
              error: `tanda de ${stops.length} paradas > cap ${MAX_STOPS} — no se llamó a Google`,
            });
            continue;
          }
          const sinCoords = stops.filter((o) => o.delivery_lat == null || o.delivery_lng == null);
          if (sinCoords.length) {
            await upsertRow({
              ...baseRow,
              actual_order: actualOrder,
              plan_order: planOrder,
              error: `coords incompletas en: ${sinCoords.map((o) => `#${o.order_number}`).join(", ")} — no se llamó a Google`,
            });
            continue;
          }
          if (!origin) {
            await upsertRow({
              ...baseRow,
              actual_order: actualOrder,
              plan_order: planOrder,
              error: `tenant ${tenant.slug} sin business_config.location y sin fallback conocido — origen indeterminado`,
            });
            continue;
          }

          // ── Llamada 1: TSP sugerido (destinations por created_at ASC)
          const byAge = [...stops].sort((a, b) =>
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          );
          const routesUrl = `${supabaseUrl}/functions/v1/routes-eta`;
          const callRoutes = async (dest: OrderRow[], optimize: boolean) => {
            const res = await fetch(routesUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json", "Authorization": `Bearer ${serviceKey}` },
              body: JSON.stringify({
                origin,
                destinations: dest.map((o) => [o.delivery_lat, o.delivery_lng]),
                optimize,
              }),
            });
            if (!res.ok) throw new Error(`routes-eta HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
            return await res.json() as {
              totalDurationSec: number;
              totalDistanceMeters: number;
              legs: { durationSec: number; distanceMeters: number }[];
              optimizedOrder: number[] | null;
              source: string;
            };
          };

          const tsp = await callRoutes(byAge, true);
          // Reconstruir secuencia TSP: optimizedOrder son índices de los
          // intermedios (todos menos el último, que routes-eta fija como final).
          // DEFENSA (bug real cazado 13-ago): con 1 solo intermedio Google
          // devolvió optimizedOrder=[-1] → inter[-1]=undefined reventaba la
          // tanda. Solo se acepta una PERMUTACIÓN válida de [0..n-2]; cualquier
          // otra cosa → orden por edad tal cual (declarado en verdict.tsp_applied).
          let suggested: OrderRow[] = byAge;
          let tspApplied = false;
          if (Array.isArray(tsp.optimizedOrder) && tsp.optimizedOrder.length === byAge.length - 1) {
            const inter = byAge.slice(0, -1);
            const seen = new Set<number>();
            const valid = tsp.optimizedOrder.every((i) =>
              Number.isInteger(i) && i >= 0 && i < inter.length && !seen.has(i) && !!seen.add(i)
            );
            if (valid) {
              suggested = [...tsp.optimizedOrder.map((i) => inter[i]), byAge[byAge.length - 1]];
              tspApplied = true;
            }
          }
          // Legs de Google solo son atribuibles a `suggested` si el TSP se aplicó
          // (legs = ruta optimizada) o si no hubo optimización (legs = orden enviado
          // = byAge = suggested). optimizedOrder inválido → haversine.
          const googleLegsUsable = (tspApplied || tsp.optimizedOrder == null) &&
            tsp.legs && tsp.legs.length === suggested.length;
          let suggestedLegs = googleLegsUsable ? tsp.legs : estimateLegs(origin, suggested);
          let etaSourceSugerido = googleLegsUsable ? tsp.source : "estimada_haversine";

          // ── Ajuste por PACTADA: una parada con hora pactada no puede quedar
          // después de paradas que la hagan llegar tarde. Greedy: mover la
          // parada violada un lugar hacia adelante mientras baje el total de
          // violaciones (máx n² iteraciones). Al reordenar, los legs de Google
          // dejan de aplicar → re-estimación haversine (declarado).
          const pactadas = new Map<string, Date | null>(
            stops.map((o) => [o.id, parsePactada(o.scheduled_for, targetDate)]),
          );
          const hasPactadas = [...pactadas.values()].some((p) => p !== null);
          if (hasPactadas) {
            let guard = stops.length * stops.length;
            while (guard-- > 0) {
              const etas = absEtas(realStartMs, suggestedLegs);
              const curV = countViolations(suggested, etas, pactadas);
              if (curV === 0) break;
              const idx = suggested.findIndex((o, i) => {
                const p = pactadas.get(o.id);
                return p && etas[i] > p.getTime() && i > 0;
              });
              if (idx <= 0) break;
              const trial = [...suggested];
              [trial[idx - 1], trial[idx]] = [trial[idx], trial[idx - 1]];
              const trialLegs = estimateLegs(origin, trial);
              const trialV = countViolations(trial, absEtas(realStartMs, trialLegs), pactadas);
              if (trialV < curV || (trialV === curV && idx > 0)) {
                // aceptar el swap si no empeora (empuja la pactada hacia adelante)
                suggested = trial;
                suggestedLegs = trialLegs;
                etaSourceSugerido = "estimada_haversine";
                if (trialV >= curV) break; // no mejoró más: un solo empujón por pasada
              } else break;
            }
          }

          // ── Llamada 2: ETAs del orden REAL
          const realRoute = await callRoutes(real, false);
          const realLegs = realRoute.legs && realRoute.legs.length === real.length
            ? realRoute.legs
            : estimateLegs(origin, real);
          const etaSourceReal = realRoute.legs && realRoute.legs.length === real.length
            ? realRoute.source
            : "estimada_haversine";

          // COMPARACIÓN JUSTA (13-ago): si la secuencia sugerida quedó IDÉNTICA a la
          // real, sus ETAs son por definición las mismas → usar los legs del real
          // (Google) también para el sugerido. Sin esto, un sugerido haversine vs un
          // real google declara "ganador" sobre la MISMA ruta (visto en la 1ª corrida).
          const sameSequence = suggested.length === real.length &&
            suggested.every((o, i) => o.id === real[i].id);
          if (sameSequence) {
            suggestedLegs = realLegs;
            etaSourceSugerido = etaSourceReal;
          }

          // ── Métricas (mismo origen, mismo arranque: delivering_at del primero)
          const sugEtas = absEtas(realStartMs, suggestedLegs);
          const realEtas = absEtas(realStartMs, realLegs);
          const m1Sug = suggestedLegs.reduce((s, l) => s + l.durationSec, 0);
          const m1Real = realLegs.reduce((s, l) => s + l.durationSec, 0);
          const lastSug = suggested[suggested.length - 1];
          const lastReal = real[real.length - 1];
          const m2Sug = Math.round((sugEtas[sugEtas.length - 1] - new Date(lastSug.created_at).getTime()) / 60000);
          const m2Real = Math.round((realEtas[realEtas.length - 1] - new Date(lastReal.created_at).getTime()) / 60000);
          const m3Sug = countViolations(suggested, sugEtas, pactadas);
          const m3Real = countViolations(real, realEtas, pactadas);

          // Ganador lexicográfico m3 → m2 → m1 (menor gana)
          const cmp = (a: number[], b: number[]) => {
            for (let i = 0; i < a.length; i++) {
              if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
            }
            return 0;
          };
          const c = cmp([m3Sug, m2Sug, m1Sug], [m3Real, m2Real, m1Real]);
          const ganador = c < 0 ? "sugerido" : c > 0 ? "real" : "empate";

          // match / divergencias posicionales
          let same = 0;
          const divergences: { pos: number; sugerido: number; real: number }[] = [];
          suggested.forEach((o, i) => {
            if (o.id === real[i].id) same++;
            else divergences.push({ pos: i + 1, sugerido: o.order_number, real: real[i].order_number });
          });
          const matchPct = Math.round((same / suggested.length) * 10000) / 100;

          const suggestedOrder = suggested.map((o, i) => ({
            order_id: o.id,
            pos: i + 1,
            order_number: o.order_number,
            factores: {
              dist_m: suggestedLegs[i]?.distanceMeters ?? null,
              edad_min: Math.round((realStartMs - new Date(o.created_at).getTime()) / 60000),
              pactada: o.scheduled_for,
              carga: null, // v1: "tipo de carga" no está estructurado en orders — no se inventa
            },
          }));

          await upsertRow({
            ...baseRow,
            suggested_order: suggestedOrder,
            actual_order: actualOrder,
            plan_order: planOrder,
            match_pct: matchPct,
            divergences,
            verdict: {
              ganador,
              m1_total_est_s: m1Sug,
              m2_espera_ultimo_min: m2Sug,
              m3_violaciones_pactada: m3Sug,
              real_total_s: realTotalMeasuredS,
              real_m1_total_est_s: m1Real,
              real_m2_espera_ultimo_min: m2Real,
              real_m3_violaciones_pactada: m3Real,
              eta_source_sugerido: etaSourceSugerido,
              eta_source_real: etaSourceReal,
              tsp_applied: tspApplied,
            },
            error: null,
          });
        } catch (e) {
          // Falla RUIDOSA por tanda: fila con error, nunca tragado
          const msg = (e as Error).message ?? String(e);
          errors.push(`tanda ${batchKey} (${tenant.slug}): ${msg}`);
          await upsertRow({ ...baseRow, error: msg });
        }
      }
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      errors.push(`tenant ${tenant.slug ?? tenant.id}: ${msg}`);
      console.error("[vespa-route-shadow] tenant error:", tenant.slug, msg);
    }
  }

  return new Response(
    JSON.stringify({
      date: targetDate,
      tenants: tenantsRun,
      tandas,
      computed,
      skipped_no_driver: skippedNoDriver,
      errors,
      dry_run: dryRun,
      ...(dryRun ? { rows: dryRows } : {}),
    }),
    { headers: { ...CORS_HEADERS, "Content-Type": "application/json" } },
  );
});
