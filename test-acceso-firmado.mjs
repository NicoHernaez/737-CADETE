// v198 — Cadete sin accesos viejos: (1) restaurar sesión sin token → reclama la sesión firmada ANTES de leer staff
// y el SELECT de staff viaja con x-sesion-token; (2) el login no lee business_config sin sesión (usa la RPC
// cadete_soporte_publico). Supabase simulado: nada llega a la base.  Uso: node test-acceso-firmado.mjs
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/Nico/6to-sentido/node_modules/playwright');
const ROOT = path.dirname(fileURLToPath(import.meta.url)); const PORT = 8781;
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  try { const b = fs.readFileSync(fs.statSync(p).isDirectory() ? path.join(p, 'index.html') : p); res.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : 'text/html' }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(PORT);
const STAFF = { id: '33333333-3333-4333-8333-333333333333', name: 'Manuel', phone: '2302111111', is_active: true, role: 'cadete', trip_fee: 4000, business_id: 'd162fbc2-7dfc-4afb-88d0-75c491876ca5', ui_tabs: false, session_epoch: 7 };
const log = [];
const b = await chromium.launch(); const errs = [];
async function caso(nombre, seed, url) {
  const ctx = await b.newContext({ serviceWorkers: 'block' }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(nombre + ': ' + e.message));
  await p.route('**/*supabase.co/**', async (route) => {
    const r = route.request(); const u = new URL(r.url()); const h = r.headers();
    const rpc = (u.pathname.match(/\/rpc\/([a-z_0-9]+)/) || [])[1];
    const tabla = (u.pathname.match(/\/rest\/v1\/([a-z_]+)/) || [])[1];
    log.push({ caso: nombre, t: rpc ? 'rpc:' + rpc : r.method() + ' ' + tabla, token: !!h['x-sesion-token'], bid: !!h['x-business-id'] });
    if (rpc === 'cadete_claim_session_v2') return route.fulfill({ json: { ok: true, sesion_token: 'tok-nuevo', sesion_expira: new Date(Date.now() + 30 * 864e5).toISOString(), epoch: 7 } });
    if (rpc === 'cadete_soporte_publico') return route.fulfill({ json: { ok: true, whatsapp: '5492302000000' } });
    if (tabla === 'staff' && r.method() === 'GET') return route.fulfill({ json: u.searchParams.get('select') ? (r.headers()['accept'] || '').includes('vnd.pgrst.object') ? STAFF : [STAFF] : [] });
    return route.fulfill({ json: [] });
  });
  if (seed) await p.addInitScript((s) => { localStorage.setItem('737cadete_session_v1', JSON.stringify(s)); }, seed);
  await p.goto(`http://localhost:${PORT}/${url}`, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(4000);
  const linkSoporte = await p.evaluate(() => { const a = document.getElementById('link-soporte'); return a && !a.classList.contains('hidden') ? a.href.slice(0, 30) : null; });
  await ctx.close(); return linkSoporte;
}
const soporte = await caso('login', null, 'index.html');
await caso('restaurar_sin_token', { id: STAFF.id, name: 'Manuel', phone: STAFF.phone, role: 'cadete', business_id: STAFF.business_id, epoch: 7 }, 'index.html');
server.close(); await b.close();
const L = log.filter(x => x.caso === 'restaurar_sin_token');
const iClaim = L.findIndex(x => x.t === 'rpc:cadete_claim_session_v2'), iStaff = L.findIndex(x => x.t === 'GET staff');
// El link de soporte se arma al cargar index.html (con o sin sesión): ninguna lectura de business_config sin token ni header, y usa la RPC.
const r1 = !log.some(x => x.t === 'GET business_config' && !x.token && !x.bid) && log.some(x => x.t === 'rpc:cadete_soporte_publico');
const r2 = iClaim >= 0 && iStaff > iClaim && L[iStaff].token === true;
console.log((r1 ? 'OK   ' : 'FALLA') + ' T1 login sin business_config (usa cadete_soporte_publico) · link soporte: ' + soporte);
console.log((r2 ? 'OK   ' : 'FALLA') + ` T2 restaurar sin token: claim(#${iClaim}) antes de GET staff(#${iStaff}), staff con x-sesion-token=${iStaff >= 0 && L[iStaff].token}`);
console.log(JSON.stringify(log.map(x=>x.t)));console.log('errores de página:', errs.length ? errs.join(' | ').slice(0, 300) : 0);
process.exit(r1 && r2 ? 0 : 1);
