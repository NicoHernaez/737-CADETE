// ============================================================
// Edge Function: vespa-pin-learn (8-ago-2026, v2 tras dry-run)
// ============================================================
// Cierra el loop de los pines corridos SIN ojo humano: si un pedido delivery
// terminó entregado a mano (el motor de auto-entrega NO disparó) y el trail GPS
// muestra que el cadete PARÓ en un lugar claro pero FUERA del radio de 50m del
// pin, Vespa aprende el pin real (el stop cluster) para la PRÓXIMA vez.
//
// Nace del caso 7/8-ago: #5304 (Calle 403 Bis, pin a 75m) y #5337 (Calle 409,
// pin a ~200m) — el cadete llegó bien, el pin geocodeado estaba corrido (barrio
// de las 400 = geocoding flojo). La corrección la hizo Claude a mano; esto la
// hace Vespa sola cada mañana.
//
// Mecánica (reusa la maquinaria existente, no inventa una paralela):
//   1. Candidatos: pedidos delivery ENTREGADOS del período SIN evento
//      auto_delivered (el motor no pudo) y con driver + pin.
//   2. Stop cluster: puntos del trail del cadete en la ventana de ESA entrega
//      (desde la entrega anterior del mismo cadete hasta delivered_at + 90s),
//      EXCLUYENDO los puntos a <250m del local (v2: el hangout del local era
//      siempre el cluster más grande y tapaba la parada real). Entre los
//      clusters válidos (>=3 pts a <60m entre sí, dwell >=45s) gana el MÁS
//      CERCANO AL PIN (la parada de entrega; un semáforo lejano no).
//   3. Guards (si CUALQUIERA falla → no se toca nada, queda logueado):
//      - trail sano: >=6 puntos en ventana, accuracy <=60m
//      - distancia pin→cluster entre 45m y 400m (menos = el pin estaba bien;
//        más = demasiado riesgoso para mover solo → pregunta a Nico)
//      - cluster a >=250m del local
//      - cluster a >=80m del pin de cualquier OTRO pedido del cadete del
//        período (parada ambigua en batch → pregunta, no auto)
//      - la dirección NO tiene ya un pin manual HUMANO (v2: se chequea el
//        CACHE vía la edge geocode, no solo el source del pedido) → NUNCA
//        pisar una corrección humana; los pines que puso Vespa (registrados
//        en vespa_corrections) sí puede re-aprenderlos.
//   4. Aplica vía la edge `geocode` modo set_manual → clave canónica + source
//      manual_pin (protegido de re-geocodes automáticos, mismo camino que el
//      drag del pin en el panel).
//   5. Audita SIEMPRE: vespa_corrections (corrected_by NULL = 🤖 Automático,
//      visible en el tab Vespa del panel) + delivery_events 'pin_aprendido'.
//      Dudas → vespa_questions (tab Preguntas), jamás silencio.
//
// Cron: diario 09:20 UTC (06:20 ART, recién cerrado el día operativo 6 AM).
// Body opcional: { dry_run?: boolean, since_hours?: number }
// ============================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const LOCAL = { lat: -35.6606454, lng: -63.7539181 }; // Calle 18 N°737

const MIN_CORRECTION_M = 45; // menos que esto: el pin estaba bien, no es su culpa
const MAX_AUTO_M = 400;      // más que esto: no se auto-mueve, se pregunta
const CLUSTER_RADIUS_M = 60;
const MIN_DWELL_S = 45;
const MIN_CLUSTER_PTS = 3;
const MIN_TRAIL_PTS = 6;
const MAX_ACC_M = 60;
const AMBIGUOUS_OTHER_PIN_M = 80;
const LOCAL_EXCLUDE_M = 250; // v2: puntos del hangout del local, fuera del clustering

function hav(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000, toRad = (d: number) => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

type Pt = { lat: number; lng: number; t: number; acc: number };
type Cluster = { lat: number; lng: number; pts: number; dwellS: number };

// Todos los clusters válidos (>=MIN_CLUSTER_PTS a <CLUSTER_RADIUS_M de una
// semilla, permanencia >=MIN_DWELL_S); devuelve el MÁS CERCANO a (pinLat,pinLng).
function stopClusterNearestToPin(pts: Pt[], pinLat: number, pinLng: number): Cluster | null {
  let best: { c: Cluster; distPin: number } | null = null;
  for (const seed of pts) {
    const members = pts.filter((p) => hav(seed.lat, seed.lng, p.lat, p.lng) <= CLUSTER_RADIUS_M);
    if (members.length < MIN_CLUSTER_PTS) continue;
    const ts = members.map((m) => m.t);
    const dwellS = (Math.max(...ts) - Math.min(...ts)) / 1000;
    if (dwellS < MIN_DWELL_S) continue;
    const lat = members.reduce((s, p) => s + p.lat, 0) / members.length;
    const lng = members.reduce((s, p) => s + p.lng, 0) / members.length;
    const distPin = hav(lat, lng, pinLat, pinLng);
    if (!best || distPin < best.distPin) {
      best = { c: { lat, lng, pts: members.length, dwellS: Math.round(dwellS) }, distPin };
    }
  }
  return best ? best.c : null;
}

Deno.serve(async (req: Request) => {
  let body: { dry_run?: boolean; since_hours?: number } = {};
  try { body = await req.json(); } catch (_) { /* body opcional (cron manda {}) */ }
  const dryRun = body.dry_run === true;
  const sinceHours = Math.min(Math.max(body.since_hours ?? 26, 1), 24 * 14);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const geocodeUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/geocode`;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const geocodeCall = (payload: unknown) =>
    fetch(geocodeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
      body: JSON.stringify(payload),
    });

  const sinceIso = new Date(Date.now() - sinceHours * 3600 * 1000).toISOString();
  const out = { candidates: 0, learned: 0, questions: 0, skipped: [] as unknown[], errors: [] as string[] };

  // 1) Entregados del período con pin + cadete
  const { data: orders, error: oErr } = await supabase
    .from("orders")
    .select("id, order_number, business_id, driver_id, delivery_address, delivery_lat, delivery_lng, delivery_geocode_source, delivering_at, delivered_at, created_at")
    .eq("delivery_type", "delivery").eq("status", "delivered")
    .gte("delivered_at", sinceIso)
    .not("driver_id", "is", null).not("delivery_lat", "is", null).not("delivered_at", "is", null);
  if (oErr) {
    return new Response(JSON.stringify({ ok: false, error: "orders_query: " + oErr.message }), { status: 500 });
  }

  // 2) Descartar los que el motor SÍ auto-entregó (esos pines están bien) y los
  //    que ya tienen pin_aprendido (idempotencia del cron).
  const ids = (orders ?? []).map((o) => o.id);
  const autoIds = new Set<string>();
  if (ids.length) {
    const { data: evs } = await supabase
      .from("delivery_events").select("order_id, event_type")
      .in("order_id", ids).in("event_type", ["auto_delivered", "pin_aprendido"]);
    (evs ?? []).forEach((e) => autoIds.add(e.order_id));
  }
  const cands = (orders ?? []).filter((o) => !autoIds.has(o.id));
  out.candidates = cands.length;

  for (const o of cands) {
    try {
      const addr = (o.delivery_address ?? "").trim();
      if (addr.length < 3) { out.skipped.push({ n: o.order_number, why: "sin_direccion" }); continue; }

      // Ventana de ESTA entrega: desde la entrega anterior del mismo cadete
      // (o delivering_at) hasta delivered_at + 90s.
      const deliveredMs = new Date(o.delivered_at).getTime();
      const prev = (orders ?? [])
        .filter((x) => x.driver_id === o.driver_id && x.id !== o.id &&
          new Date(x.delivered_at).getTime() < deliveredMs)
        .sort((a, b) => new Date(b.delivered_at).getTime() - new Date(a.delivered_at).getTime())[0];
      const fromMs = Math.max(
        new Date(o.delivering_at ?? o.created_at).getTime(),
        prev ? new Date(prev.delivered_at).getTime() : 0,
      );
      const toMs = deliveredMs + 90 * 1000;

      // 8-ago v3: hora REAL del fix (recorded_at, fallback created_at). El autoSync sube
      // el viaje en ráfaga DESPUÉS de delivered_at → la query por created_at estira la
      // cola +20 min y el filtro fino va por el tiempo efectivo del fix.
      const { data: locs } = await supabase
        .from("delivery_locations")
        .select("latitude, longitude, accuracy, created_at, recorded_at")
        .eq("driver_id", o.driver_id)
        .gte("created_at", new Date(fromMs).toISOString())
        .lte("created_at", new Date(toMs + 20 * 60 * 1000).toISOString())
        .order("created_at");
      const pts: Pt[] = (locs ?? [])
        .filter((l) => l.latitude != null && (l.accuracy == null || Number(l.accuracy) <= MAX_ACC_M))
        .map((l) => ({ lat: Number(l.latitude), lng: Number(l.longitude), t: new Date(l.recorded_at ?? l.created_at).getTime(), acc: Number(l.accuracy ?? 0) }))
        .filter((p) => p.t >= fromMs && p.t <= toMs)
        .sort((a, b) => a.t - b.t);
      if (pts.length < MIN_TRAIL_PTS) { out.skipped.push({ n: o.order_number, why: "trail_pobre", pts: pts.length }); continue; }

      // v2: el hangout del local queda AFUERA del clustering (era siempre el
      // cluster más grande y tapaba la parada real de la entrega).
      const ptsAway = pts.filter((p) => hav(p.lat, p.lng, LOCAL.lat, LOCAL.lng) >= LOCAL_EXCLUDE_M);
      const cluster = stopClusterNearestToPin(ptsAway, Number(o.delivery_lat), Number(o.delivery_lng));
      if (!cluster) { out.skipped.push({ n: o.order_number, why: "sin_stop_cluster", pts_lejos_local: ptsAway.length }); continue; }

      const distPin = hav(cluster.lat, cluster.lng, Number(o.delivery_lat), Number(o.delivery_lng));
      if (hav(cluster.lat, cluster.lng, LOCAL.lat, LOCAL.lng) < LOCAL_EXCLUDE_M) {
        out.skipped.push({ n: o.order_number, why: "cluster_en_local" }); continue;
      }
      if (distPin < MIN_CORRECTION_M) { out.skipped.push({ n: o.order_number, why: "pin_ya_bien", dist_m: Math.round(distPin) }); continue; }

      // Ambigüedad: ¿el cluster está pegado al pin de OTRO pedido del cadete?
      const other = (orders ?? []).find((x) =>
        x.id !== o.id && x.driver_id === o.driver_id && x.delivery_lat != null &&
        hav(cluster.lat, cluster.lng, Number(x.delivery_lat), Number(x.delivery_lng)) < AMBIGUOUS_OTHER_PIN_M
      );

      // ¿La dirección ya tiene pin manual HUMANO? v2: se chequea el CACHE real
      // (edge geocode, misma clave canónica), no solo el source del pedido —
      // el pedido pudo geocodearse ANTES de que existiera el pin manual.
      let humanPin = false;
      try {
        const cur = await geocodeCall({ address: addr });
        const cj = await cur.json().catch(() => null);
        if (cj?.source === "manual_pin") {
          const { data: vc } = await supabase
            .from("vespa_corrections").select("id")
            .eq("skill_type", "pin_learn").eq("field_name", "delivery_pin")
            .contains("context", { address: addr }).limit(1);
          humanPin = !(vc && vc.length);
        }
      } catch (_) {
        humanPin = true; // no pude verificar el cache → conservador: pregunta
      }

      const detail = {
        address: addr, dist_pin_m: Math.round(distPin), cluster_pts: cluster.pts,
        cluster_dwell_s: cluster.dwellS, trail_pts: pts.length,
        cluster: { lat: +cluster.lat.toFixed(7), lng: +cluster.lng.toFixed(7) },
        pin_viejo: { lat: Number(o.delivery_lat), lng: Number(o.delivery_lng) },
      };

      if (other || humanPin || distPin > MAX_AUTO_M) {
        // Duda razonable → pregunta a Nico en el tab Vespa (nunca silencio)
        const why = other ? `la parada quedó pegada al pin de #${other.order_number}` :
          humanPin ? "esa dirección tiene un pin puesto A MANO y no lo piso solo" :
          `la distancia (${Math.round(distPin)}m) es mucha para moverlo solo`;
        if (!dryRun) {
          const { error: qErr } = await supabase.from("vespa_questions").insert({
            merchant_id: o.business_id, skill_type: "pin_learn",
            // Expediente (mig 136): pin propuesto/viejo/dist ESTRUCTURADOS en
            // context (antes iban horneados solo en el texto) + order_id.
            order_id: o.id,
            context: { ...detail, order_number: o.order_number, delivery_address: addr, why },
            question_text: `📍 #${o.order_number} "${addr}": el cadete paró a ${Math.round(distPin)}m del pin y el auto-entregado no disparó. No lo corregí solo porque ${why}. ¿Muevo el pin a donde paró? (${detail.cluster.lat}, ${detail.cluster.lng})`,
            status: "pending",
          });
          // fix/vespa-lessons (8-oct): el CHECK de vespa_questions.skill_type
          // (zones|routes) rechazaba 'pin_learn' y el summary igual contaba la
          // pregunta → 0 preguntas reales desde el 13-ago. Ahora RUIDOSO.
          if (qErr) {
            out.errors.push(`#${o.order_number} pregunta NO guardada: ${qErr.message}`);
            continue;
          }
        }
        out.questions++;
        out.skipped.push({ n: o.order_number, why: "pregunta", dist_m: Math.round(distPin) });
        continue;
      }

      // ── Alta confianza → APRENDER el pin
      if (!dryRun) {
        const res = await geocodeCall({ address: addr, set_manual: { lat: detail.cluster.lat, lng: detail.cluster.lng } });
        const gj = await res.json().catch(() => null);
        if (!res.ok || gj?.ok !== true) {
          out.errors.push(`#${o.order_number} set_manual falló: ${res.status} ${JSON.stringify(gj)}`);
          continue; // RUIDOSO: queda en errors del summary + logs del cron
        }
        const { error: cErr } = await supabase.from("vespa_corrections").insert({
          merchant_id: o.business_id, skill_type: "pin_learn",
          entity_type: "order", entity_id: o.id, field_name: "delivery_pin",
          old_value: detail.pin_viejo,
          new_value: { ...detail.cluster, address_key: gj.address_key },
          corrected_by: null, // 🤖 Automático en el panel
          context: detail,
        });
        // fix/vespa-lessons (8-oct): 'pin_learn' no estaba en el CHECK de
        // vespa_corrections → la auditoría fallaba callada (0 filas pin_learn vs
        // 15 eventos pin_aprendido) y el guard humanPin nunca reconocía los pines
        // de Vespa. El pin ya se movió: se registra el error, sigue el evento.
        if (cErr) out.errors.push(`#${o.order_number} auditoría vespa_corrections falló: ${cErr.message}`);
        await supabase.from("delivery_events").insert({
          order_id: o.id, driver_id: o.driver_id, business_id: o.business_id,
          event_type: "pin_aprendido", decided_by: "vespa",
          dist_to_dest_m: Math.round(distPin), health_detail: detail,
        });
      }
      out.learned++;
      out.skipped.push({ n: o.order_number, why: dryRun ? "APRENDERÍA" : "APRENDIDO", dist_m: Math.round(distPin), cluster: detail.cluster });
    } catch (e) {
      out.errors.push(`#${o.order_number}: ${(e as Error).message}`);
    }
  }

  console.log("[vespa-pin-learn]", JSON.stringify({ dryRun, ...out }));
  return new Response(JSON.stringify({ ok: true, dry_run: dryRun, ...out }), {
    headers: { "Content-Type": "application/json" },
  });
});
