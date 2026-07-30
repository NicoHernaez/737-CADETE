// push-notify v1 — Aviso Web Push al cadete cuando le asignan un pedido (mig 129, 30-jul-2026)
//
// Invocada por el trigger trg_orders_notify_driver_push (pg_net, fire-and-forget)
// con body { order_id, driver_id }. verify_jwt=false como el resto de los edges
// del proyecto — la defensa NO es un secreto compartido: el edge relee el pedido
// con service role y solo manda si orders.driver_id coincide con el driver_id
// pedido. Un caller externo puede, como mucho, provocar un aviso LEGÍTIMO duplicado.
//
// VAPID: claves en Supabase Vault (secret 'cadete_push_vapid'), leídas vía RPC
// push_get_vapid() que solo service_role puede ejecutar. Fallo de vault = 500
// ruidoso (regla robusto-no-parche: nada falla en silencio).
//
// Suscripciones muertas (410 Gone / 404): se marcan is_active=false (soft, nunca
// DELETE). Otros errores: error_count++ + last_error para diagnóstico.

import { createClient } from "npm:@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush@0.5.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// Día operativo 6 AM ART (regla 7Tres7): 06:00 ART = 09:00 UTC
function startOfOperationalDayART(): string {
  const nowMs = Date.now();
  const art = new Date(nowMs - 3 * 3600 * 1000);
  const d = new Date(Date.UTC(art.getUTCFullYear(), art.getUTCMonth(), art.getUTCDate(), 6, 0, 0));
  if (art.getUTCHours() < 6) d.setUTCDate(d.getUTCDate() - 1);
  return new Date(d.getTime() + 3 * 3600 * 1000).toISOString();
}

// ApplicationServer cacheado a nivel módulo (las claves no cambian entre invocaciones)
let _appServer: webpush.ApplicationServer | null = null;
async function getAppServer(): Promise<webpush.ApplicationServer> {
  if (_appServer) return _appServer;
  const { data, error } = await admin.rpc("push_get_vapid");
  if (error || !data) {
    throw new Error("vapid_unavailable: " + (error?.message || "secret vacio en vault"));
  }
  const vapidKeys = await webpush.importVapidKeys(JSON.parse(data), { extractable: false });
  _appServer = await webpush.ApplicationServer.new({
    contactInformation: "mailto:nicohernaez22@gmail.com",
    vapidKeys,
  });
  return _appServer;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { order_id, driver_id } = await req.json().catch(() => ({}));
    if (!order_id || !driver_id) return json({ error: "order_id y driver_id requeridos" }, 400);

    // Anti-spoof: el pedido tiene que estar REALMENTE asignado a ese cadete AHORA.
    const { data: order, error: oErr } = await admin
      .from("orders")
      .select("id, order_number, delivery_address, scheduled_for, driver_id, status, delivered_at")
      .eq("id", order_id)
      .maybeSingle();
    if (oErr) return json({ error: "order_lookup: " + oErr.message }, 500);
    if (!order || order.driver_id !== driver_id) return json({ skipped: "not_assigned" });
    if (["delivered", "cancelled"].includes(order.status) || order.delivered_at) {
      return json({ skipped: "inactive_order" });
    }

    const { data: subs, error: sErr } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth, error_count")
      .eq("staff_id", driver_id)
      .eq("is_active", true);
    if (sErr) return json({ error: "subs_lookup: " + sErr.message }, 500);
    if (!subs || subs.length === 0) return json({ sent: 0, reason: "no_subscriptions" });

    // Badge: pedidos activos del cadete en el día operativo (espejo de loadOrders)
    const { count } = await admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("driver_id", driver_id)
      .eq("delivery_type", "delivery")
      .not("status", "in", '("delivered","cancelled")')
      .is("delivered_at", null)
      .gte("created_at", startOfOperationalDayART());

    const payload = JSON.stringify({
      type: "order_assigned",
      order_id: order.id,
      title: order.order_number ? `🛵 Pedido nuevo #${order.order_number}` : "🛵 Pedido nuevo",
      body: [
        order.delivery_address || "Tocá para ver el detalle",
        order.scheduled_for ? `🕐 ${order.scheduled_for}` : null,
      ].filter(Boolean).join(" · "),
      count: typeof count === "number" ? count : undefined,
      tag: "pedido-" + order.id,
    });

    const appServer = await getAppServer();
    let sent = 0, gone = 0, failed = 0;

    await Promise.all(subs.map(async (s) => {
      try {
        const subscriber = appServer.subscribe({
          endpoint: s.endpoint,
          keys: { p256dh: s.p256dh, auth: s.auth },
        });
        // ttl 1h: un aviso de pedido de hace horas es ruido, no información
        await subscriber.pushTextMessage(payload, { ttl: 3600, urgency: webpush.Urgency.High });
        sent++;
        await admin.from("push_subscriptions")
          .update({ last_seen_at: new Date().toISOString(), error_count: 0, last_error: null })
          .eq("id", s.id);
      } catch (err) {
        const status = err instanceof webpush.PushMessageError ? err.response?.status : null;
        const isGone = status === 410 || status === 404;
        if (isGone) {
          gone++;
          await admin.from("push_subscriptions")
            .update({ is_active: false, last_error: `gone ${status}` })
            .eq("id", s.id);
        } else {
          failed++;
          console.error("[push-notify] fallo sub", s.id, String(err));
          await admin.from("push_subscriptions")
            .update({ error_count: (s.error_count || 0) + 1, last_error: String(err).slice(0, 500) })
            .eq("id", s.id);
        }
      }
    }));

    console.log(`[push-notify] order=${order.order_number} driver=${driver_id} sent=${sent} gone=${gone} failed=${failed}`);
    return json({ sent, gone, failed, subs: subs.length });
  } catch (err) {
    console.error("[push-notify] error", String(err));
    return json({ error: String(err) }, 500);
  }
});
