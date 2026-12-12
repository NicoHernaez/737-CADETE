import fs from 'node:fs';
const W = new URL('./', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const grab = (src, start, endMark) => { const i = src.indexOf(start); const j = src.indexOf(endMark, i); return src.slice(i, j); };
const idx = fs.readFileSync(W + 'index.html', 'utf8');
const enc = fs.readFileSync(W + 'encargado.js', 'utf8');
const cat = m => (m === 'cash' || m === 'efectivo') ? 'efectivo' : (m === 'mercadopago' || m === 'qr') ? 'mercadopago' : (m === 'transfer') ? 'transferencia' : m === 'cuenta_corriente' ? 'cta_cte' : 'otros';
const payParts = new Function('getPayCategory', grab(idx, 'function payParts(o)', 'function payAmount') + '; return payParts;')(cat);
const _payParts = new Function('_payCategory', grab(enc, 'function _payExtras(o)', 'function _isMixed') + '; return _payParts;')(cat);
const casos = [
 {order_number:10948,total:18000,payment_method:'mercadopago',delivering_at:'2026-12-06T02:29:30.686+00:00',payment_details:{extra_charges:[{at:'2026-12-06T02:39:37.124Z',amount:7000,method:'transfer'}]}},
 {order_number:11066,total:37200,payment_method:'mercadopago',delivering_at:'2026-12-09T01:16:02.039+00:00',payment_details:{extra_charges:[{at:'2026-12-09T01:39:52.993Z',amount:4400,method:'cash'}]}},
 {order_number:11183,total:17600,payment_method:'mercadopago',delivering_at:'2026-12-11T23:59:18.746+00:00',payment_details:{extra_charges:[{at:'2026-12-12T00:13:17.972Z',amount:2400,method:'cash'}]}},
 {order_number:1,total:10000,payment_method:'mercadopago',delivering_at:'2026-12-11T23:00:00Z',payment_details:{extra_charges:[{at:'2026-12-11T22:50:00Z',amount:2000,method:'cash'}]}},
 {order_number:2,total:9000,payment_method:'cash',delivering_at:null,payment_details:{}},
 {order_number:3,total:20000,payment_method:'cash',payment_details:{mixed:true,breakdown:[{method:'cash',amount:12000},{method:'mercadopago',amount:8000}]}},
];
const esperado = {10948:'mercadopago 11000|transferencia 7000', 11066:'mercadopago 32800|efectivo 4400', 11183:'mercadopago 15200|efectivo 2400', 1:'mercadopago 8000', 2:'efectivo 9000', 3:'efectivo 12000|mercadopago 8000'};
let ok = 0, n = 0;
for (const f of [['index.html payParts', payParts], ['encargado.js _payParts', _payParts]]) for (const o of casos) {
  n++; const got = f[1](o).map(p => p.cat + ' ' + p.amount).join('|');
  const pass = got === esperado[o.order_number]; if (pass) ok++;
  console.log((pass ? 'OK  ' : 'FAIL') + ' ' + f[0] + ' #' + o.order_number + ' → ' + got);
}
// edge auto-close-shifts (cierre automático del turno): misma regla, en buckets cash/transfer/mp/other
{
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const ts = req(fs.existsSync(W + 'node_modules/typescript') ? W + 'node_modules/typescript' : 'C:/Users/Nico/737-CADETE/node_modules/typescript');
  const edge = fs.readFileSync(W + 'supabase/functions/auto-close-shifts/index.ts', 'utf8');
  const i = edge.indexOf('const CASH_METHODS'), j = edge.indexOf('type ShiftName');
  const k = edge.indexOf('function payParts('), l = edge.indexOf('Deno.serve(');
  const js = ts.transpileModule(edge.slice(i, j) + edge.slice(k, l), { compilerOptions: { target: 99 } }).outputText;
  const [pp, mb] = new Function(js + '; return [payParts, methodBucket];')();
  const bk = o => { const t = {}; for (const p of pp(o)) { const b = mb(p.m); t[b] = (t[b] || 0) + p.a; } return Object.entries(t).map(([k, v]) => k + ' ' + v).join('|'); };
  const espEdge = { 10948: 'mp 11000|transfer 7000', 11066: 'mp 32800|cash 4400', 11183: 'mp 15200|cash 2400', 1: 'mp 8000', 2: 'cash 9000', 3: 'cash 12000|mp 8000' };
  for (const o of casos) { n++; const got = bk(o); const pass = got === espEdge[o.order_number]; if (pass) ok++; console.log((pass ? 'OK  ' : 'FAIL') + ' edge auto-close-shifts #' + o.order_number + ' → ' + got); }
}
console.log(ok + '/' + n); if (ok !== n) process.exit(1);
