// push-notify v3 — Aviso al cadete cuando le asignan un pedido (mig 129 Web Push + mig 147 FCM nativo, 2-sep-2026)
// v2.1: { probe: "fcm" } verifica el secret contra Google sin mandar avisos (ver abajo).
// v3 (30-sep-2026, PROTOTIPO rama feat/alerta-urgente, NO deployado): { alert_id, driver_id } → alerta URGENTE del
// encargado (mig 00099 driver_alerts) por FCM canal "urgente" + Web Push, data.type='urgent_alert'.
// v3.1 (30-sep noche, laudo Nico): veredicto por destinatario en driver_alerts.push_status (sent | not_delivered |
// skipped) + push_result.reason (no_device | not_configured | failed) + push_at. Tampoco deployado.
//
// Invocada por el trigger trg_orders_notify_driver_push (pg_net, fire-and-forget) con body
// { order_id, driver_id }. verify_jwt=false como el resto de los edges del proyecto — la defensa
// NO es un secreto compartido: el edge relee el pedido con service role y solo manda si
// orders.driver_id coincide. Un caller externo puede, como mucho, provocar un aviso LEGÍTIMO duplicado.
//
// DOS canales, el mismo mensaje:
//   1) Web Push (VAPID) a push_subscriptions — PWA/iPhone (mig 129, intacto).
//   2) FCM v1 (Firebase) a push_tokens — el APK "Cadete OK" (mig 147). Es el canal de la flota:
//      el WebView del APK no tiene PushManager, o sea sin FCM la app cerrada NO avisa.
// Secretos: VAPID en Vault (push_get_vapid, solo service_role) · FCM_SERVICE_ACCOUNT en los secrets
// del edge (JSON de cuenta de servicio de Firebase, lo carga Nico desde el dashboard).
// Sin FCM_SERVICE_ACCOUNT el edge NO falla: responde fcm:"not_configured" y lo loguea (ruidoso, no mudo).
// Tokens muertos (UNREGISTERED / NOT_FOUND / INVALID_ARGUMENT de token): is_active=false (soft, nunca DELETE).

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

// ── Web Push (VAPID) ─────────────────────────────────────────────────────────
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

// ── FCM v1 (Firebase) ────────────────────────────────────────────────────────
type ServiceAccount = { project_id: string; client_email: string; private_key: string; token_uri?: string };
let _sa: ServiceAccount | null | undefined; // undefined = no leído · null = no configurado
let _fcmToken: { value: string; exp: number } | null = null;

function loadServiceAccount(): ServiceAccount | null {
  if (_sa !== undefined) return _sa;
  const raw = Deno.env.get("FCM_SERVICE_ACCOUNT");
  if (!raw) { _sa = null; console.warn("[push-notify] FCM_SERVICE_ACCOUNT ausente: el APK NO recibe avisos"); return null; }
  try {
    const sa = JSON.parse(raw);
    if (!sa.project_id || !sa.client_email || !sa.private_key) throw new Error("faltan project_id/client_email/private_key");
    _sa = sa;
  } catch (e) {
    _sa = null;
    console.error("[push-notify] FCM_SERVICE_ACCOUNT inválido:", String(e));
  }
  return _sa;
}

function b64url(bytes: Uint8Array | string): string {
  const bin = typeof bytes === "string" ? bytes : String.fromCharCode(...bytes);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function importPrivateKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

// OAuth2 con JWT firmado (RS256) → access token de ~1 h, cacheado en el módulo.
async function getFcmAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (_fcmToken && _fcmToken.exp - 120 > now) return _fcmToken.value;
  const tokenUri = sa.token_uri || "https://oauth2.googleapis.com/token";
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: tokenUri, iat: now, exp: now + 3600,
  }));
  const key = await importPrivateKey(sa.private_key);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(header + "." + claims)));
  const assertion = header + "." + claims + "." + b64url(sig);
  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error("fcm_oauth: " + res.status + " " + JSON.stringify(data).slice(0, 200));
  _fcmToken = { value: data.access_token, exp: now + (Number(data.expires_in) || 3600) };
  return _fcmToken.value;
}

async function sendFcm(sa: ServiceAccount, accessToken: string, token: string, msg: { title: string; body: string; data: Record<string, string>; tag: string; channel?: string; ttl?: string }) {
  const url = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: msg.title, body: msg.body },
        data: msg.data,
        android: {
          priority: "high",
          ttl: msg.ttl || "3600s", // un aviso de pedido de hace horas es ruido, no información
          // v3: canal "urgente" para las alertas del encargado (la app lo crea con importancia máxima; el cadete
          // puede darle su propio sonido en Ajustes). Sin ese canal en el teléfono, Android cae al default.
          // v15 (2-oct): pedidos al canal "pedidos_aviso" (app v196); el "pedidos" viejo nació con sound:'default' roto = MUDO.
          // Si el teléfono todavía no tiene el canal nuevo, Android cae al default del manifest ("pedidos") → igual que hoy.
          notification: { channel_id: msg.channel || "pedidos_aviso", sound: "default", tag: msg.tag, notification_priority: msg.channel === "alerta_urgente" ? "PRIORITY_MAX" : "PRIORITY_HIGH", default_vibrate_timings: true, ...(msg.channel === "alerta_urgente" ? { sticky: true, visibility: "PUBLIC" } : {}) },
        },
      },
    }),
  });
  if (res.ok) return { ok: true as const };
  const err = await res.json().catch(() => ({}));
  const code = err?.error?.status || String(res.status);
  const detail = JSON.stringify(err?.error?.details || err?.error?.message || err).slice(0, 300);
  // UNREGISTERED = el teléfono desinstaló/reinstaló · NOT_FOUND / INVALID_ARGUMENT(token) = token inválido
  const gone = code === "UNREGISTERED" || code === "NOT_FOUND" || res.status === 404 || (code === "INVALID_ARGUMENT" && /token/i.test(detail));
  return { ok: false as const, gone, code, detail };
}

// v3.1: veredicto del push de una alerta, POR destinatario. Función pura (el arnés de la
// app la extrae, le saca el ": any" y la prueba con node — test-harness-alerta-urgente.mjs, casos E*).
// ALERT_VERDICT_START
function alertPushVerdict(out: any) {
  const sentTotal = (out.web.sent || 0) + (out.fcm.sent || 0);
  const hasDevice = (out.web.subs || 0) > 0 || (out.fcm.tokens || 0) > 0;
  if (sentTotal > 0) return { verdict: "sent", reason: null, sentTotal };
  if (!hasDevice) return { verdict: "not_delivered", reason: "no_device", sentTotal };
  if (out.fcm.status === "not_configured" && !(out.web.subs > 0)) return { verdict: "not_delivered", reason: "not_configured", sentTotal };
  return { verdict: "not_delivered", reason: "failed", sentTotal };
}
// ALERT_VERDICT_END

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { order_id, driver_id, probe, alert_id, repeat } = await req.json().catch(() => ({}));

    // ── v3 (30-sep-2026): ALERTA URGENTE del encargado (mig 00099 driver_alerts) ──
    // Invocada por trg_driver_alerts_notify_push con { alert_id, driver_id }. Misma defensa que los pedidos: el edge
    // relee la alerta con service role y solo manda si sigue SIN ver y el destinatario coincide. Va por los dos
    // canales con data.type='urgent_alert' → notificación del sistema; al abrir, la tecla 🚨 titila con el detalle.
    // El resultado se guarda en driver_alerts.push_result (diagnóstico: "¿le llegó?" sin abrir logs).
    if (alert_id) {
      const { data: al, error: aErr } = await admin.from("driver_alerts")
        .select("id, driver_id, order_number, message, created_by_name, seen_at").eq("id", alert_id).maybeSingle();
      if (aErr) return json({ error: "alert_lookup: " + aErr.message }, 500);
      if (!al || (driver_id && al.driver_id !== driver_id)) return json({ skipped: "alert_not_found_or_mismatch" });
      if (al.seen_at) {
        // Ya la vio (app abierta, Realtime ganó al push): no molestamos, pero dejamos constancia en la fila.
        // v14: un REPETIDO (alarma cada 40 s, mig 00104) no pisa el veredicto del primer envío.
        if (repeat) return json({ skipped: "already_seen", repeat: true });
        await admin.from("driver_alerts").update({ push_status: "skipped", push_at: new Date().toISOString(), push_result: { status: "skipped", reason: "already_seen", at: new Date().toISOString() } }).eq("id", al.id);
        return json({ skipped: "already_seen" });
      }
      const aTitle = "🚨 ALERTA URGENTE del local" + (al.order_number ? ` · #${al.order_number}` : "");
      const aBody = `${al.message}${al.created_by_name ? " — " + al.created_by_name : ""} · Abrí la app y tocá VISTO`;
      const aTag = "alerta-" + al.id;
      const aData = { type: "urgent_alert", alert_id: String(al.id), order_number: String(al.order_number || ""), tag: aTag };
      const out = { web: { sent: 0, subs: 0, failed: 0, error: null as string | null }, fcm: { sent: 0, tokens: 0, failed: 0, gone: 0, status: "ok" as string } };
      const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth, error_count").eq("staff_id", al.driver_id).eq("is_active", true);
      if (subs && subs.length) {
        out.web.subs = subs.length;
        try {
          const appServer = await getAppServer();
          await Promise.all(subs.map(async (s) => {
            try {
              await appServer.subscribe({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } })
                .pushTextMessage(JSON.stringify({ type: "urgent_alert", alert_id: al.id, title: aTitle, body: aBody, tag: aTag }), { ttl: 900, urgency: webpush.Urgency.High });
              out.web.sent++;
            } catch (err) {
              const status = err instanceof webpush.PushMessageError ? err.response?.status : null;
              if (status === 410 || status === 404) await admin.from("push_subscriptions").update({ is_active: false, last_error: `gone ${status}` }).eq("id", s.id);
              else { out.web.failed++; console.error("[push-notify] alerta web sub", s.id, String(err)); }
            }
          }));
        } catch (e) { out.web.error = String(e); }
      }
      const { data: toks } = await admin.from("push_tokens").select("id, token, error_count").eq("staff_id", al.driver_id).eq("is_active", true);
      if (toks && toks.length) {
        out.fcm.tokens = toks.length;
        const sa = loadServiceAccount();
        if (!sa) out.fcm.status = "not_configured";
        else {
          try {
            const access = await getFcmAccessToken(sa);
            await Promise.all(toks.map(async (t) => {
              const r = await sendFcm(sa, access, t.token, { title: aTitle, body: aBody, tag: aTag, data: aData, channel: "alerta_urgente", ttl: "900s" });   // v14: canal nuevo CON sonido (el 'urgente' de la app ≤v194 quedó mudo)
              if (r.ok) { out.fcm.sent++; await admin.from("push_tokens").update({ last_seen_at: new Date().toISOString(), error_count: 0, last_error: null }).eq("id", t.id); }
              else if (r.gone) { out.fcm.gone++; await admin.from("push_tokens").update({ is_active: false, last_error: `gone ${r.code}` }).eq("id", t.id); }
              else { out.fcm.failed++; console.error("[push-notify] alerta fcm", t.id, r.code, r.detail); await admin.from("push_tokens").update({ error_count: (t.error_count || 0) + 1, last_error: (r.code + " " + r.detail).slice(0, 500) }).eq("id", t.id); }
            }));
          } catch (e) { out.fcm.status = String(e); }
        }
      } else out.fcm.status = "no_tokens";
      // v3.1 (laudo 30-sep noche): VEREDICTO por destinatario en la fila → el despacho muestra "📵 no recibido por
      // push: <motivo>" además del "sin ver". sent = al menos un canal lo aceptó (FCM 200 / Web Push 201). Motivos:
      // no_device (sin token FCM ni suscripción web activa) · not_configured (hay token pero falta FCM_SERVICE_ACCOUNT)
      // · failed (todos los envíos fallaron o los tokens estaban muertos). "Enviado" ≠ "visto": eso lo marca el acuse.
      const { verdict, reason, sentTotal } = alertPushVerdict(out);
      const nowIso = new Date().toISOString();
      if (repeat) {
        // v14: repetido de la alarma → no toca push_status/push_at (Despacho sigue mostrando el primer envío); solo log.
        console.log(`[push-notify] alerta=${al.id} REPETIDO ${verdict} web=${out.web.sent}/${out.web.subs} fcm=${out.fcm.sent}/${out.fcm.tokens}`);
        return json({ alert_id: al.id, repeat: true, ...out, sent: sentTotal, push_status: verdict, reason });
      }
      // Si el cadete la vio mientras mandábamos, no pisamos su estado de push con un "skipped": igual guardamos el veredicto.
      const { error: upErr } = await admin.from("driver_alerts")
        .update({ push_status: verdict, push_at: nowIso, push_result: { ...out, status: verdict, reason, at: nowIso } }).eq("id", al.id);
      if (upErr) console.error("[push-notify] alerta: no se pudo guardar el veredicto", al.id, upErr.message);
      console.log(`[push-notify] alerta=${al.id} driver=${al.driver_id} ${verdict}${reason ? " (" + reason + ")" : ""} web=${out.web.sent}/${out.web.subs} fcm=${out.fcm.sent}/${out.fcm.tokens} (${out.fcm.status})`);
      return json({ alert_id: al.id, ...out, sent: sentTotal, push_status: verdict, reason });
    }

    // v2.1 — { probe: "fcm" }: ejercita la dependencia REAL sin mandar nada (regla: un health que no ejerce
    // la dependencia es un tablero verde mintiendo). Lee el secret → OAuth con la clave privada → messages:send
    // con validate_only y un token inválido: FCM responde INVALID_ARGUMENT/NOT_FOUND (= API habilitada y
    // credencial aceptada) o 403 PERMISSION_DENIED (= API de FCM v1 no habilitada / cuenta sin permiso).
    // Nunca devuelve el secret: solo project_id y estados.
    if (probe === "fcm") {
      const sa = loadServiceAccount();
      if (!sa) return json({ configured: false, status: "not_configured" });
      let oauth = "ok", api = "ok";
      try {
        const access = await getFcmAccessToken(sa);
        const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
          method: "POST",
          headers: { Authorization: "Bearer " + access, "Content-Type": "application/json" },
          body: JSON.stringify({ validate_only: true, message: { token: "probe-token-invalido", notification: { title: "probe", body: "probe" } } }),
        });
        const err = await r.json().catch(() => ({}));
        const code = err?.error?.status || String(r.status);
        api = (code === "INVALID_ARGUMENT" || code === "NOT_FOUND" || r.ok) ? "ok" : code + " " + String(err?.error?.message || "").slice(0, 160);
      } catch (e) { oauth = String(e).slice(0, 200); api = "skipped"; }
      const ok = oauth === "ok" && api === "ok";
      console.log(`[push-notify] probe fcm project=${sa.project_id} oauth=${oauth} api=${api}`);
      return json({ configured: true, ok, project_id: sa.project_id, oauth, api });
    }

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

    // Badge: pedidos activos del cadete en el día operativo (espejo de loadOrders)
    const { count } = await admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("driver_id", driver_id)
      .eq("delivery_type", "delivery")
      .not("status", "in", '("delivered","cancelled")')
      .is("delivered_at", null)
      .gte("created_at", startOfOperationalDayART());

    const title = order.order_number ? `🛵 Pedido nuevo #${order.order_number}` : "🛵 Pedido nuevo";
    const body = [
      order.delivery_address || "Tocá para ver el detalle",
      order.scheduled_for ? `🕐 ${order.scheduled_for}` : null,
    ].filter(Boolean).join(" · ");
    const tag = "pedido-" + order.id;
    const countStr = typeof count === "number" ? String(count) : "";

    // ── 1) Web Push (PWA / iPhone) ──
    const web = { sent: 0, gone: 0, failed: 0, subs: 0, error: null as string | null };
    const { data: subs, error: sErr } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth, error_count")
      .eq("staff_id", driver_id)
      .eq("is_active", true);
    if (sErr) web.error = "subs_lookup: " + sErr.message;
    else if (subs && subs.length) {
      web.subs = subs.length;
      const payload = JSON.stringify({ type: "order_assigned", order_id: order.id, title, body, count: typeof count === "number" ? count : undefined, tag });
      try {
        const appServer = await getAppServer();
        await Promise.all(subs.map(async (s) => {
          try {
            const subscriber = appServer.subscribe({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } });
            await subscriber.pushTextMessage(payload, { ttl: 3600, urgency: webpush.Urgency.High });
            web.sent++;
            await admin.from("push_subscriptions").update({ last_seen_at: new Date().toISOString(), error_count: 0, last_error: null }).eq("id", s.id);
          } catch (err) {
            const status = err instanceof webpush.PushMessageError ? err.response?.status : null;
            if (status === 410 || status === 404) {
              web.gone++;
              await admin.from("push_subscriptions").update({ is_active: false, last_error: `gone ${status}` }).eq("id", s.id);
            } else {
              web.failed++;
              console.error("[push-notify] fallo sub", s.id, String(err));
              await admin.from("push_subscriptions").update({ error_count: (s.error_count || 0) + 1, last_error: String(err).slice(0, 500) }).eq("id", s.id);
            }
          }
        }));
      } catch (e) { web.error = String(e); console.error("[push-notify] web push", String(e)); }
    }

    // ── 2) FCM nativo (APK Cadete OK) ──
    const fcm = { sent: 0, gone: 0, failed: 0, tokens: 0, status: "ok" as string };
    const { data: toks, error: tErr } = await admin
      .from("push_tokens")
      .select("id, token, error_count")
      .eq("staff_id", driver_id)
      .eq("is_active", true);
    if (tErr) fcm.status = "tokens_lookup: " + tErr.message;
    else if (toks && toks.length) {
      fcm.tokens = toks.length;
      const sa = loadServiceAccount();
      if (!sa) fcm.status = "not_configured";
      else {
        try {
          const access = await getFcmAccessToken(sa);
          await Promise.all(toks.map(async (t) => {
            const r = await sendFcm(sa, access, t.token, { title, body, tag, data: { type: "order_assigned", order_id: String(order.id), order_number: String(order.order_number || ""), count: countStr, tag } });
            if (r.ok) {
              fcm.sent++;
              await admin.from("push_tokens").update({ last_seen_at: new Date().toISOString(), error_count: 0, last_error: null }).eq("id", t.id);
            } else if (r.gone) {
              fcm.gone++;
              await admin.from("push_tokens").update({ is_active: false, last_error: `gone ${r.code}` }).eq("id", t.id);
            } else {
              fcm.failed++;
              console.error("[push-notify] fallo fcm", t.id, r.code, r.detail);
              await admin.from("push_tokens").update({ error_count: (t.error_count || 0) + 1, last_error: (r.code + " " + r.detail).slice(0, 500) }).eq("id", t.id);
            }
          }));
        } catch (e) { fcm.status = String(e); console.error("[push-notify] fcm", String(e)); }
      }
    } else fcm.status = "no_tokens";

    console.log(`[push-notify] order=${order.order_number} driver=${driver_id} web=${web.sent}/${web.subs} fcm=${fcm.sent}/${fcm.tokens} (${fcm.status})`);
    return json({ web, fcm, sent: web.sent + fcm.sent });
  } catch (err) {
    console.error("[push-notify] error", String(err));
    return json({ error: String(err) }, 500);
  }
});
