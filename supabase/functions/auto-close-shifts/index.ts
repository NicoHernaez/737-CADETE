// ============================================================
// auto-close-shifts edge function
// ============================================================
// Cierra automaticamente turnos de cadetes (mediodia 12:00 ART / noche 02:00 ART).
//
// Sprint 2.1B (fix idempotencia):
// El populate del existingKey ahora agrega UNA key por fila (no
// dos). Asi un settlement con shift='mediodia' NO bloquea al cron
// noche del mismo cadete+dia. El bloqueo solo aplica para el
// mismo shift O un settlement manual previo (shift IS NULL).
//
// Trigger: pg_cron lo invoca con { shift: 'mediodia' } o { shift: 'noche' }.
// Dry run: { dryRun: true } en body o ?dry_run=true en query string.
// Auth (6-oct-2026, etapa 1.1): exige header x-cron-secret válido (Vault cron_auto_close,
// chequeado por public.fn_edge_cron_secret_ok). Sin él → 401, también en dry run.
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Última red si el cadete no tiene trip_fee Y el tenant no tiene delivery_base_fee.
// Alineado con BASE_PAY_PER_DELIVERY del front (regla 30-jul: una fuente = business_config).
const BASE_PAY_FALLBACK = 4000;
const CASH_METHODS = new Set(["cash", "efectivo", "contado"]);
const TRANSFER_METHODS = new Set(["transfer", "transferencia"]);
const MP_METHODS = new Set(["mercadopago", "qr"]);

type ShiftName = "mediodia" | "noche";

// Devuelve la fecha local ART (YYYY-MM-DD) y los bounds UTC para el turno.
// Mediodia: ventana [hoy 06:00 ART, ahora]. Llamado a las 12:00 ART.
// Noche:    ventana [ayer 19:00 ART, ahora]. Llamado a las 02:00 ART.
function shiftWindow(shift: ShiftName) {
  const now = new Date();
  const artFmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(
    artFmt.formatToParts(now).map((p) => [p.type, p.value]),
  );
  const todayArt = `${parts.year}-${parts.month}-${parts.day}`;
  const todayDt = new Date(`${todayArt}T00:00:00-03:00`);
  const yesterdayDt = new Date(todayDt.getTime() - 24 * 3600 * 1000);
  const yesterdayArt = yesterdayDt.toISOString().slice(0, 10);

  let startUtc: string, endUtc: string, settlementDate: string;
  if (shift === "mediodia") {
    startUtc = new Date(`${todayArt}T06:00:00-03:00`).toISOString();
    endUtc = now.toISOString();
    settlementDate = todayArt;
  } else {
    startUtc = new Date(`${yesterdayArt}T19:00:00-03:00`).toISOString();
    endUtc = now.toISOString();
    settlementDate = yesterdayArt;
  }
  return { startUtc, endUtc, settlementDate };
}

// v214 (12-dic-2026, caso #11183): partes reales del cobro. Mixto (payment_details.mixed/breakdown) y agregado
// cobrado aparte (payment_details.extra_charges [{amount, method, at}]) van cada uno a su método. El agregado
// cobrado ANTES de salir (at < delivering_at) quedó en la caja: no es del cadete. Misma regla que la app/panel.
function payParts(o: any): { m: string | null; a: number }[] {
  const total = Number(o.total) || 0;
  const pd = (o.payment_details && typeof o.payment_details === "object") ? o.payment_details : {};
  const ex = Array.isArray(pd.extra_charges) ? pd.extra_charges.filter((e: any) => e && Number(e.amount) > 0) : [];
  const exSum = ex.reduce((a: number, e: any) => a + Number(e.amount), 0);
  let parts: { m: string | null; a: number }[];
  if (pd.mixed && Array.isArray(pd.breakdown) && pd.breakdown.length) {
    parts = pd.breakdown.map((b: any) => ({ m: b.method ?? null, a: Number(b.amount) || 0 }));
    let excess = parts.reduce((s, p) => s + p.a, 0) - Math.max(0, total - exSum);
    if (excess > 0) for (const p of parts) { if (methodBucket(p.m) !== "cash") continue; const d = Math.min(p.a, excess); p.a -= d; excess -= d; }
  } else parts = [{ m: o.payment_method ?? null, a: Math.max(0, total - exSum) }];
  const salio = o.delivering_at ? Date.parse(o.delivering_at) : NaN;
  for (const e of ex) {
    const at = e.at ? Date.parse(e.at) : NaN;
    if (at >= salio) parts.push({ m: e.method || "cash", a: Number(e.amount) });
  }
  return parts;
}

function methodBucket(m: string | null) {
  const k = (m || "").toLowerCase();
  if (CASH_METHODS.has(k)) return "cash";
  if (TRANSFER_METHODS.has(k)) return "transfer";
  if (MP_METHODS.has(k)) return "mp";
  return "other";
}

Deno.serve(async (req: Request) => {
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  // Etapa 1.1 (Brigada 00124/00125, 6-oct-2026): solo pg_cron puede cerrar turnos.
  // El cron manda x-cron-secret leído de Vault; el valor se compara ADENTRO de la base
  // (fn_edge_cron_secret_ok, solo service_role) y nunca vive en este código ni en los secrets.
  // Sin secreto válido → 401, INCLUIDO dryRun (el dry run expone la plata de todos los tenants).
  const { data: secretOk, error: secretErr } = await supabase.rpc("fn_edge_cron_secret_ok", {
    p_secret: req.headers.get("x-cron-secret") ?? "",
  });
  if (secretErr) {
    // Falla RUIDOSA: si el chequeo no corre, no se cierra nada (el cron siguiente reintenta).
    console.error("[auto-close] chequeo de secreto falló:", secretErr.message);
    return new Response(JSON.stringify({ error: "secret_check_failed" }), {
      status: 500, headers: { "Content-Type": "application/json" },
    });
  }
  if (secretOk !== true) {
    console.warn("[auto-close] llamada sin x-cron-secret válido → 401");
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401, headers: { "Content-Type": "application/json" },
    });
  }

  let body: { shift?: ShiftName; dryRun?: boolean } = {};
  try { body = await req.json(); } catch (_) {}
  const url = new URL(req.url);
  const dryRunFromQuery = url.searchParams.get("dry_run") === "true";
  const shift = body.shift;
  // dry_run desde body OR query (cualquiera de los dos lo activa)
  const dryRun = body.dryRun === true || dryRunFromQuery;

  if (!shift || !(["mediodia", "noche"].includes(shift))) {
    return new Response(
      JSON.stringify({ error: "body.shift required: 'mediodia' | 'noche'" }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const { startUtc, endUtc, settlementDate } = shiftWindow(shift);
  console.log(`[auto-close] shift=${shift} window=${startUtc}..${endUtc} settlementDate=${settlementDate} dryRun=${dryRun}`);

  // 1) Cadetes activos
  const { data: cadetes, error: cadetesErr } = await supabase
    .from("staff")
    .select("id, name, trip_fee, is_active, business_id")
    .eq("is_active", true)
    .in("role", ["cadete", "Cadete"]);
  if (cadetesErr) {
    return new Response(JSON.stringify({ error: cadetesErr.message }), { status: 500 });
  }

  // 1b) Base fee por tenant (business_config.delivery_base_fee) — fallback cuando el
  //     cadete no tiene trip_fee propio (NULL o 0). Última red: BASE_PAY_FALLBACK.
  const { data: bizFees } = await supabase
    .from("business_config")
    .select("id, delivery_base_fee");
  const tenantFee = new Map<string, number>(
    (bizFees || [])
      .filter((b) => Number(b.delivery_base_fee) > 0)
      .map((b) => [b.id as string, Number(b.delivery_base_fee)]),
  );

  // 2) Pedidos delivered en la ventana, con zonas
  //    IMPORTANTE: el filtro gte/lte sobre delivered_at garantiza que
  //    SOLO entran pedidos cuya hora de entrega cae dentro de la
  //    ventana del shift. No agarra "todo el dia del cadete".
  const { data: orders, error: ordersErr } = await supabase
    .from("orders")
    .select("id, driver_id, business_id, total, payment_method, payment_details, delivering_at, delivery_zone_id, delivered_at")
    .eq("delivery_type", "delivery")
    .eq("status", "delivered")
    .gte("delivered_at", startUtc)
    .lte("delivered_at", endUtc)
    .not("driver_id", "is", null);
  if (ordersErr) {
    return new Response(JSON.stringify({ error: ordersErr.message }), { status: 500 });
  }

  const { data: zones } = await supabase
    .from("delivery_zones")
    .select("id, surcharge")
    .eq("is_active", true);
  const zoneMap = new Map<string, number>(
    (zones || []).map((z) => [z.id as string, Number(z.surcharge) || 0]),
  );

  // 3) Settlements existentes para ese dia (idempotencia)
  // FIX Sprint 2.1B: una key por fila, sin fallback "siempre |manual".
  // Asi un settlement explicito de mediodia NO bloquea el cron noche.
  // Solo bloquean: misma shift previa O un manual (shift IS NULL).
  const { data: existing } = await supabase
    .from("delivery_settlements")
    .select("driver_id, shift")
    .eq("date", settlementDate);
  const existingKey = new Set<string>();
  for (const s of (existing || [])) {
    if (s.shift === "mediodia") {
      existingKey.add(`${s.driver_id}|mediodia`);
    } else if (s.shift === "noche") {
      existingKey.add(`${s.driver_id}|noche`);
    } else {
      // shift IS NULL → settlement manual sin clasificar
      existingKey.add(`${s.driver_id}|manual`);
    }
  }

  // 4) Agrupar pedidos por cadete y armar settlement
  const byDriver = new Map<string, any[]>();
  for (const o of (orders || [])) {
    const id = o.driver_id as string;
    if (!byDriver.has(id)) byDriver.set(id, []);
    byDriver.get(id)!.push(o);
  }

  const created: any[] = [];
  const skipped: any[] = [];

  for (const cadete of (cadetes || [])) {
    // SCOPE F0 (auditoría 15-jul): el settlement de un cadete SOLO suma pedidos de SU MISMO negocio.
    // driver_id ya es tenant-específico, pero el guard por business_id es la red anti-cruce (defensivo).
    const cadeteOrders = (byDriver.get(cadete.id) || []).filter(
      (o) => o.business_id === cadete.business_id,
    );
    if (cadeteOrders.length === 0) continue;

    const dupKey = `${cadete.id}|${shift}`;
    // Skip si: ya hay settlement del mismo shift, O hay manual sin clasificar.
    // NO mirar el shift opuesto: un mediodia explicito no bloquea el noche.
    if (existingKey.has(dupKey)) {
      skipped.push({ driver: cadete.name, reason: `settlement '${shift}' ya existe` });
      continue;
    }
    if (existingKey.has(`${cadete.id}|manual`)) {
      skipped.push({ driver: cadete.name, reason: "settlement manual (shift NULL) previo" });
      continue;
    }

    let cash = 0, transfer = 0, mp = 0, other = 0;
    let zoneBonuses = 0;
    const orderIds: string[] = [];

    for (const o of cadeteOrders) {
      for (const p of payParts(o)) {
        const bucket = methodBucket(p.m);
        if (bucket === "cash") cash += p.a;
        else if (bucket === "transfer") transfer += p.a;
        else if (bucket === "mp") mp += p.a;
        else other += p.a;
      }
      if (o.delivery_zone_id && zoneMap.has(o.delivery_zone_id)) {
        zoneBonuses += zoneMap.get(o.delivery_zone_id)!;
      }
      orderIds.push(o.id as string);
    }

    const tripFee = Number(cadete.trip_fee) ||
      tenantFee.get(cadete.business_id as string) ||
      BASE_PAY_FALLBACK;
    if (!(Number(cadete.trip_fee) > 0)) {
      console.warn(
        `[auto-close] ${cadete.name}: staff.trip_fee vacío/0 → fallback $${tripFee} ` +
        (tenantFee.has(cadete.business_id as string) ? "(delivery_base_fee del tenant)" : "(BASE_PAY_FALLBACK)"),
      );
    }
    const basePay = cadeteOrders.length * tripFee;
    const balance = cash - basePay - zoneBonuses;

    const payload = {
      driver_id: cadete.id,
      business_id: cadete.business_id,   // SCOPE F0: el settlement queda atribuido al negocio del cadete
      settled_by: cadete.id,
      date: settlementDate,
      shift,
      total_deliveries: cadeteOrders.length,
      cash_collected: Math.round(cash),
      transfer_collected: Math.round(transfer),
      mp_collected: Math.round(mp),
      other_collected: Math.round(other),
      base_pay: Math.round(basePay),
      zone_bonuses: Math.round(zoneBonuses),
      balance: Math.round(balance),
      order_ids: orderIds,
      notes: `Cierre auto ${shift} ${settlementDate}`,
    };

    if (dryRun) {
      created.push({ driver: cadete.name, would_insert: payload });
      continue;
    }

    const { error: insErr } = await supabase
      .from("delivery_settlements")
      .insert(payload);
    if (insErr) {
      skipped.push({ driver: cadete.name, reason: `insert error: ${insErr.message}` });
      continue;
    }
    created.push({ driver: cadete.name, deliveries: cadeteOrders.length, base_pay: basePay, zone_bonuses: zoneBonuses, balance });
  }

  return new Response(
    JSON.stringify({
      shift,
      settlementDate,
      window: { startUtc, endUtc },
      dryRun,
      created,
      skipped,
    }, null, 2),
    { headers: { "Content-Type": "application/json" } },
  );
});
