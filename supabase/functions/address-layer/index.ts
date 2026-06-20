// address-layer — MODO CANARIO. Recibe {order_id}, canoniza la dirección con la capa determinística,
// geocodea el canónico (reusa la edge function `geocode`) y escribe los campos _capa de orders. NUNCA
// toca delivery_lat/lng (la coord real / corrección manual gana, P100). El flujo viejo sigue intacto.
// Deploy verify_jwt=false (lo dispara un trigger interno). El parser es la MISMA lógica que
// lib/gp-address-parser.js (portada a TS). Si cambia la gramática, actualizar AMBOS.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const sb = createClient(SB_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const json = (o: unknown, s: number) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });

// ───────── PARSER (espejo de lib/gp-address-parser.js) ─────────
const EJE_NS = 1, EJE_EO = 2, CENTRO_ALTO_MIN = 100, AFUERAS_MIN = 200;
const CARD_WORD: Record<string, string> = { O: 'oeste', N: 'norte', S: 'sur', E: 'este' };
const ejeDe = (c: number) => (c % 2 === 0 ? EJE_NS : EJE_EO);
function alturaToEntre(calle: number, altura: number): (number | string)[] | null {
  const eje = ejeDe(calle), pos = Math.floor(altura / 100);
  if (pos < 0) return null;
  if (eje === EJE_NS) { const lo = 1 + 2 * pos; return [lo, lo + 2]; }
  if (pos < 7) { const lo = 2 + 2 * pos; return [lo, lo + 2]; }
  if (pos === 7) return [16, 'SM'];
  if (pos === 8) return ['SM', 18];
  const lo = 2 + 2 * (pos - 1); return [lo, lo + 2];
}
function crossesToBlock(calle: number, cross: number): number | null {
  const eje = ejeDe(calle); let pos = (cross - eje) / 2;
  if (!Number.isInteger(pos) || pos < 0) return null;
  if (eje === EJE_EO && cross >= 18) pos += 1;
  return pos * 100;
}
function parseGpAddress(input: string) {
  const out: any = { input, parse_ok: false, sistema: null, canonico: null, calle: null, altura: null, cardinal: null, cardinal_explicito: false, bis: false, cuadra_entre: null, motivo_fallo: null };
  if (!input || typeof input !== 'string') { out.motivo_fallo = 'no_parseable'; return out; }
  let s = ' ' + input.toLowerCase().replace(/[.,;]/g, ' ').replace(/\s+/g, ' ') + ' ';
  let alturaMarked: number | null = null;
  const mNum = s.match(/\b(?:nro|numero|num|n[°º]?)\s*(\d+)/);
  if (mNum) { alturaMarked = parseInt(mNum[1]); s = s.replace(mNum[0], ' '); }
  s = s.replace(/n[°º]/g, ' ');
  out.bis = /\bbis\b/.test(s); s = s.replace(/\bbis\b/g, ' ');
  let entre: number[] | null = null;
  const mE = s.match(/\bentre\s+(\d+)\s+y\s+(\d+)\b/);
  if (mE) { entre = [parseInt(mE[1]), parseInt(mE[2])].sort((a, b) => a - b); s = s.replace(mE[0], ' '); }
  s = s.replace(/\b(entre|esquina|esq|casi|y|e)\b/g, ' ');
  let cardinal: string | null = null;
  if (/\boeste\b/.test(s)) cardinal = 'O'; else if (/\bnorte\b/.test(s)) cardinal = 'N';
  else if (/\bsur\b/.test(s)) cardinal = 'S'; else if (/\beste\b/.test(s)) cardinal = 'E';
  s = s.replace(/\b(oeste|norte|sur|este)\b/g, ' ').replace(/\b(calle|c)\b/g, ' ');
  const nums = (s.match(/\d+/g) || []).map(Number);
  if (nums.length === 0 && alturaMarked == null) { out.motivo_fallo = 'no_parseable'; return out; }
  const calle = nums[0]; if (calle == null) { out.motivo_fallo = 'no_parseable'; return out; }
  out.calle = calle;
  let altura = alturaMarked != null ? alturaMarked : (nums.length >= 2 ? nums[1] : null);
  if (calle >= AFUERAS_MIN) { // afueras: calle + altura directo
    out.sistema = 'afueras';
    if (altura == null) { out.motivo_fallo = 'falta_altura'; return out; }
    out.altura = altura; out.canonico = `calle ${calle} ${altura}${out.bis ? ' (bis)' : ''}`; out.parse_ok = true; return out;
  }
  if (calle >= CENTRO_ALTO_MIN) { // centro alto 100-199: ramas Norte(impar)/Oeste(par), calle+casa directo
    out.sistema = 'centro';
    if (altura == null) { out.motivo_fallo = 'falta_altura'; return out; }
    out.altura = altura;
    out.cardinal = (calle % 2 === 0) ? 'O' : 'N';
    if (cardinal) { out.cardinal = cardinal; out.cardinal_explicito = true; }
    const ct = out.cardinal_explicito ? ` ${CARD_WORD[out.cardinal]}` : '';
    out.canonico = `calle ${calle} ${altura}${ct}${out.bis ? ' (bis)' : ''}`; out.parse_ok = true; return out;
  }
  out.sistema = 'centro';
  if (altura == null) {
    if (entre) { const b = crossesToBlock(calle, entre[0]); if (b == null) { out.motivo_fallo = 'cuadra_inexistente'; return out; } altura = b; }
    else { out.motivo_fallo = 'falta_altura'; return out; }
  }
  out.altura = altura;
  const cuadra = alturaToEntre(calle, altura);
  if (cuadra == null) { out.motivo_fallo = 'cuadra_inexistente'; return out; }
  out.cuadra_entre = cuadra;
  const axisCards = (calle % 2 === 0) ? ['N', 'S'] : ['O', 'E'];
  if (cardinal) {
    if (!axisCards.includes(cardinal)) { out.motivo_fallo = 'cardinal_imposible'; return out; }
    out.cardinal = cardinal; out.cardinal_explicito = true;
  } else { out.cardinal = (calle % 2 === 0) ? 'S' : 'E'; }
  const cardTxt = out.cardinal_explicito ? ` ${CARD_WORD[out.cardinal]}` : '';
  out.canonico = `calle ${calle} ${altura}${cardTxt}${out.bis ? ' (bis)' : ''}`;
  out.parse_ok = true; return out;
}

// ───────── HANDLER ─────────
Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  let body: any; try { body = await req.json(); } catch { return json({ error: 'invalid json' }, 400); }
  const orderId = body?.order_id;
  if (!orderId) return json({ error: 'order_id requerido' }, 400);

  const { data: order } = await sb.from('orders').select('id, delivery_address, capa_computed_at').eq('id', orderId).single();
  if (!order) return json({ error: 'order no encontrada' }, 404);
  if (order.capa_computed_at) return json({ skipped: 'ya computada' }, 200); // idempotente

  const p = parseGpAddress(order.delivery_address || '');
  const upd: any = {
    canonico_capa: p.canonico, sistema_capa: p.sistema, parse_ok_capa: p.parse_ok,
    motivo_fallo_capa: p.parse_ok ? null : p.motivo_fallo, capa_computed_at: new Date().toISOString(),
    lat_capa: null, lng_capa: null,
  };
  // Si parsea → geocodear el CANÓNICO (reusa la edge function geocode, con cache). Si no → solo motivo.
  if (p.parse_ok && p.canonico) {
    try {
      const r = await fetch(`${SB_URL}/functions/v1/geocode`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: 'Bearer ' + ANON },
        body: JSON.stringify({ address: p.canonico, city: 'General Pico, La Pampa, Argentina' }),
      });
      const g = await r.json();
      if (g?.found && g.lat != null) { upd.lat_capa = g.lat; upd.lng_capa = g.lng; }
    } catch (_) { /* canario: si el geocode falla, deja lat/lng_capa en null, no rompe */ }
  }
  // SOLO campos _capa. NUNCA delivery_lat/lng (P100: la coord real / corrección manual gana).
  const { error } = await sb.from('orders').update(upd).eq('id', orderId);
  if (error) return json({ error: error.message }, 400);
  return json({ ok: true, canonico: p.canonico, parse_ok: p.parse_ok, lat_capa: upd.lat_capa }, 200);
});
