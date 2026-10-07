// ingest-location — recibe los fixes GPS del motor nativo (Transistorsoft autoSync) y los
// inserta en delivery_locations. Existe para DESACOPLAR del plugin: el plugin v9.1.1 envuelve
// el body en {"location":{...}} (ignora rootProperty:'.' flat → default "location") y rompía el
// POST directo a PostgREST con PGRST204 ("no existe columna location") → 0 puntos guardados.
// Esta función desenvuelve el body sin importar la forma → inmune a futuras versiones del AAR,
// a batch, o a un cambio de motor. Deploy con verify_jwt=false.
//
// Seguridad: verify_jwt=false deja el endpoint público. La protección es que el driver_id debe
// ser un cadete ACTIVO en staff (capa 2, abajo). NO chequeamos anon key acá: el gateway de
// Functions gestiona ese header (con verify_jwt=false no lo reenvía usable → daba 401 con el key
// correcto) y además es público (hardcodeado en index.html). Deuda: token por cadete (multi-tenant).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

// ── Etapa 1 multi-tenant (F0): headers de observabilidad para el RLS shadow ──
// x-app identifica esta edge en v_rls_shadow_daily; x-business-id es el claim de tenant
// del CADETE, resuelto del MISMO select de staff que ya validaba (cero queries extra).
// El trigger 84 estampa business_id server-side igual; acá va explícito en la fila Y en el
// header → claim == fila = escritura sana, el contador sin_claim de delivery_locations se
// apaga (y la cascada trg_sync_staff_last_location hereda la misma request → también).
// En fail-open (staff check caído) se inserta con x-app pero SIN claim — el contador lo
// mide, que es exactamente para lo que está. TODO etapa 2: token por cadete + JWT.
const sbInsert = (bid: string | null) => createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { global: { headers: { 'x-app': 'edge:ingest-location', ...(bid ? { 'x-business-id': bid } : {}) } } },
);

const json = (obj: unknown, status: number) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

// ⚠️ AUTH = SOLO capa 2 (staff check, más abajo). La capa 1 (anon-gate) se removió A PROPÓSITO:
// con verify_jwt=false el gateway de Supabase Functions se queda el apikey/Authorization y NO los
// reenvía usables adentro → el gate rechazaba TODO el tráfico legítimo (401 incluso con el anon key
// correcto, verificado por curl). Y el anon key es PÚBLICO igual (está hardcodeado en index.html),
// así que nunca dio seguridad real; un header custom tendría el mismo problema (secreto público).
// NO RE-AGREGAR un anon/header-gate sin un token-per-cadete de verdad (ver deuda en
// docs/DEEP-RESEARCH-GPS-2026-06-20.md). Re-agregarlo vuelve a romper el guardado en silencio.

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  let body: any;
  try { body = await req.json(); }
  catch { return json({ error: 'invalid json' }, 400); }

  // Desenvuelve: {"location":{...}} (default del plugin) | bare {...} | batch (array).
  const raw = body?.location ?? body;
  const list = Array.isArray(raw) ? raw : [raw];

  // 8-ago-2026: hora REAL del fix (it.timestamp del plugin; el autoSync buferea offline y
  // sube el viaje en ráfaga → created_at era la hora de SUBIDA y el motor de auto-entrega
  // veía el viaje entero en 10s = dudoso S2/S5). recorded_at inválido/futuro → se omite
  // (el eval cae a created_at, nunca peor).
  const parseFixTime = (t: unknown): string | null => {
    if (t == null) return null;
    const d = typeof t === 'number' ? new Date(t) : new Date(String(t));
    if (isNaN(d.getTime())) return null;
    if (d.getTime() > Date.now() + 2 * 60 * 1000) return null; // reloj del celu roto
    if (d.getTime() < Date.now() - 14 * 24 * 3600 * 1000) return null; // basura vieja
    return d.toISOString();
  };

  const rows: Record<string, unknown>[] = [];
  for (const it of list) {
    if (!it || typeof it !== 'object') continue;
    const c = it.coords ?? it;                         // body rico (it.coords) o plano
    const driver_id = body?.driver_id ?? it.driver_id; // params se mergea al root del body
    if (!driver_id || c.latitude == null || c.longitude == null) continue;
    const fixAt = parseFixTime(it.timestamp ?? c.timestamp ?? it.recorded_at);
    rows.push({
      driver_id,
      latitude: Number(c.latitude),
      longitude: Number(c.longitude),
      // accuracy/speed/heading: opcionales, solo si vienen definidos (resuelve backlog #3 +
      // desbloquea el guard accuracy>100 de la geocerca server-side, migración 61).
      ...(c.accuracy != null ? { accuracy: Number(c.accuracy) } : {}),
      ...(c.speed != null && Number(c.speed) >= 0 ? { speed: Number(c.speed) } : {}),
      ...(c.heading != null && Number(c.heading) >= 0 ? { heading: Number(c.heading) } : {}),
      ...(it.battery?.level != null ? { battery_level: Math.round(Number(it.battery.level) * 100) } : {}),
      ...(fixAt ? { recorded_at: fixAt } : {}),
    });
  }

  if (!rows.length) return json({ error: 'no valid location', got: body }, 400);

  // ENDURECIMIENTO de auth: el anon key es PÚBLICO (hardcodeado en index.html, sale de
  // descompilar el APK) → no protege la tabla. Validamos que cada driver_id sea un CADETE
  // ACTIVO en staff antes de insertar. No frena a quien roba el anon key, pero evita inyección
  // de driver_id basura o de cadetes dados de baja, y valida datos. Deuda conocida (ver doc):
  // endurecer de verdad (token por cadete) antes de multi-tenant.
  const ids = [...new Set(rows.map((r) => r.driver_id))]; // UNA query por POST, no por fila
  let accepted = rows;
  const bizByDriver = new Map<string, string | null>();
  const { data: validStaff, error: sErr } = await sb.from('staff')
    .select('id, business_id').in('id', ids).eq('is_active', true).ilike('role', 'cadete');
  if (sErr) {
    // FAIL-OPEN ante error TÉCNICO (red/timeout) consultando staff: NO descartar puntos
    // legítimos en silencio — ese es el modo de falla (400 mudo) que nos costó toda esta
    // cadena. El dato de ubicación vale más que el check → insertamos igual + warning.
    console.warn('[ingest-location] staff check failed → FAIL-OPEN, inserto sin verificar:', sErr.message);
  } else {
    // FAIL-CLOSED solo para driver_id CONFIRMADO inexistente/inactivo (no es cadete activo).
    const okIds = new Set((validStaff ?? []).map((s) => s.id));
    for (const s of (validStaff ?? [])) bizByDriver.set(s.id as string, (s as any).business_id ?? null);
    accepted = rows.filter((r) => okIds.has(r.driver_id));
    if (!accepted.length) return json({ error: 'driver_id no es un cadete activo', got: body }, 403);
    // Estampado explícito del tenant en la fila (además del trigger 84 server-side).
    for (const r of accepted) r.business_id = bizByDriver.get(r.driver_id as string) ?? null;
  }

  // Insert agrupado por tenant → cada grupo va con SU claim en el header (hoy: 1 solo grupo).
  // En fail-open bizByDriver está vacío → un solo grupo null → x-app sin claim (medido por el shadow).
  const groups = new Map<string | null, Record<string, unknown>[]>();
  for (const r of accepted) {
    const bid = (r.business_id as string | undefined) ?? null;
    if (!groups.has(bid)) groups.set(bid, []);
    groups.get(bid)!.push(r);
  }
  let inserted = 0;
  for (const [bid, groupRows] of groups) {
    const { error } = await sbInsert(bid).from('delivery_locations').insert(groupRows);
    if (error) return json({ error: error.message, rows: groupRows }, 400);
    inserted += groupRows.length;
  }
  // v202 MODO REPARTO: la respuesta le dice al teléfono si tiene una Route Session ABIERTA (delivery_routes R-1,
  // índice único parcial por driver_id → 1 lectura indexada). El APK (evento nativo `http` de Transistorsoft, con la
  // WebView viva) entra/sale del modo con esto, sin push ni toque del cadete. Se consulta el estado ACTUAL de la ruta,
  // no el route_id de las filas: una cola offline que sube puntos viejos (anteriores a la ruta) no debe sacarlo del modo.
  // Fail-soft: si la consulta falla, se omite el campo y el teléfono conserva el modo vigente (nunca peor que hoy).
  // Clientes viejos ignoran el body → compatible hacia atrás.
  let reparto: { route_open: boolean; route_id: string | null } | undefined;
  if (ids.length === 1 && !sErr) {   // solo con cadete activo VERIFICADO (en fail-open no se informa el estado de la ruta)
    const { data: rt, error: rErr } = await sb.from('delivery_routes')
      .select('id').eq('driver_id', ids[0] as string).eq('status', 'open').limit(1);
    if (!rErr) reparto = { route_open: !!(rt && rt.length), route_id: rt && rt.length ? (rt[0] as any).id : null };
    else console.warn('[ingest-location] route check failed (se omite reparto):', rErr.message);
  }
  return json({ inserted, ...(reparto ? { reparto } : {}), ...(sErr ? { staff_check: 'skipped (technical error)' } : {}) }, 201);
});
