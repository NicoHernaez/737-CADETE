// Tests del parser de direcciones GP — Node puro. Correr: node lib/gp-address-parser.test.js
// 3 sistemas: centro cardinal-explícito · centro a-secas (omite cardinal) · afueras (calle+altura).
const { parseGpAddress } = require('./gp-address-parser');

let pass = 0, fail = 0;
function check(input, expect, note) {
  const r = parseGpAddress(input);
  const errs = [];
  for (const k of Object.keys(expect)) {
    const got = JSON.stringify(r[k]); const exp = JSON.stringify(expect[k]);
    if (got !== exp) errs.push(`${k}: esperaba ${exp}, obtuvo ${got}`);
  }
  if (errs.length) { fail++; console.log(`❌ "${input}"${note ? ' ['+note+']' : ''}\n   ${errs.join('\n   ')}`); }
  else { pass++; }
}

// ── ANCLAS (a-secas → canónico SIN cardinal; explícito → CON cardinal) ──
check('25 oeste 929', { parse_ok: true, sistema: 'centro', cardinal: 'O', cardinal_explicito: true, cuadra_entre: [18, 20], canonico: 'calle 25 929 oeste' }, 'ancla 1 (Oeste explícito)');
check('18 737',       { parse_ok: true, sistema: 'centro', cardinal: 'S', cardinal_explicito: false, cuadra_entre: [15, 17], canonico: 'calle 18 737' }, 'ancla 2 a-secas (canónico SIN sur)');

// ── FIX #1+#2: a-secas IMPAR → Este interno, canónico SIN cardinal (no rechaza, no asume lado) ──
check('25 929',  { parse_ok: true, cardinal: 'E', cardinal_explicito: false, canonico: 'calle 25 929', cuadra_entre: [18, 20] }, 'impar a-secas alta → Este interno, canónico sin cardinal (antes: imposible/Oeste)');
check('13 2482', { parse_ok: true, cardinal: 'E', canonico: 'calle 13 2482' }, 'impar a-secas MUY alta → ya NO rechaza (caso real del shadow)');
check('30 1530', { parse_ok: true, cardinal: 'S', canonico: 'calle 30 1530' }, 'par a-secas alta → Sur interno, sin cardinal');

// ── cardinal explícito que respeta/contradice paridad ──
check('18 norte 737', { parse_ok: true, cardinal: 'N', cardinal_explicito: true, canonico: 'calle 18 737 norte' }, 'par+Norte explícito → al canónico (P90)');
check('4 este 88',    { parse_ok: false, motivo_fallo: 'cardinal_imposible' }, 'par+Este eje equivocado → Vespa');
check('12 oeste 540', { parse_ok: false, motivo_fallo: 'cardinal_imposible' }, 'par+Oeste eje equivocado → Vespa');

// ── n/nro/n° = NÚMERO (marca la altura) ──
check('18 n 737',  { parse_ok: true, calle: 18, altura: 737, canonico: 'calle 18 737' }, 'n=número');
check('43 n 499',  { parse_ok: true, calle: 43, altura: 499, canonico: 'calle 43 499' }, 'n=número (impar)');
check('31 n° 1945', { parse_ok: true, calle: 31, altura: 1945, canonico: 'calle 31 1945' }, 'n°=número, no Norte');

// ── San Martín: 8xx existe ──
check('25 bis entre 122 y 120, oeste 877', { parse_ok: true, bis: true, cardinal: 'O', cuadra_entre: ['SM', 18], canonico: 'calle 25 877 oeste (bis)' }, '8xx = cuadra San Martín→18');

// ── CENTRO ALTO (calle 100-199): ramas Norte(impar)/Oeste(par), calle+casa directo, SON CENTRO ──
check('calle 103 535', { parse_ok: true, sistema: 'centro', calle: 103, altura: 535, canonico: 'calle 103 535' }, 'centro alto impar (rama Norte) — antes caía a anómala');
check('102 430',       { parse_ok: true, sistema: 'centro', calle: 102, altura: 430, canonico: 'calle 102 430' }, 'centro alto par (rama Oeste)');
check('calle 103 norte 535', { parse_ok: true, sistema: 'centro', calle: 103, cardinal: 'N', cardinal_explicito: true, canonico: 'calle 103 535 norte' }, 'centro alto + cardinal explícito → al canónico');
check('188 1200',      { parse_ok: true, sistema: 'centro', calle: 188, altura: 1200, canonico: 'calle 188 1200' }, 'tope centro alto (188)');

// ── SISTEMA AFUERAS (calle ≥200): calle+altura directo, sin cardinal ni entre ──
check('calle 300 2469', { parse_ok: true, sistema: 'afueras', calle: 300, altura: 2469, cardinal: null, cuadra_entre: null, canonico: 'calle 300 2469' }, 'afueras');
check('500 1743',       { parse_ok: true, sistema: 'afueras', calle: 500, altura: 1743, canonico: 'calle 500 1743' }, 'afueras');
check('413 bis Nro 2476', { parse_ok: true, sistema: 'afueras', calle: 413, altura: 2476, bis: true, canonico: 'calle 413 2476 (bis)' }, 'afueras + bis + nro');

// ── entre→altura + hardening "X y Y" + número ──
check('12 entre 5 y 7', { parse_ok: true, calle: 12, altura: 200, canonico: 'calle 12 200', cuadra_entre: [5, 7] }, 'entre→altura');
check('19 y 46 n885',   { parse_ok: true, calle: 19, altura: 885 }, 'hardening: "X y Y" + n° → calle 19 altura 885 (antes parseaba calle 885)');

// ── GUARD: no-calle (lote/manzana/barrio/avenida) → no parsea → geocode viejo ("never worse") ──
check('lote 5 manzana 3',      { parse_ok: false, motivo_fallo: 'no_parseable' }, 'lote/manzana → no forzar a calle');
check('Avenida San Martin 100', { parse_ok: false, motivo_fallo: 'no_parseable' }, 'avenida (named) → geocode viejo');
check('barrio nuevo 12',       { parse_ok: false, motivo_fallo: 'no_parseable' }, 'barrio → geocode viejo');

// ── fallan a Vespa ──
check('calle 12',       { parse_ok: false, motivo_fallo: 'falta_altura' });
check('25 entre 1 y 3', { parse_ok: false, motivo_fallo: 'cuadra_inexistente' });
check('asdfgh',         { parse_ok: false, motivo_fallo: 'no_parseable' });

console.log(`\n${'─'.repeat(60)}\nRESULTADO TESTS: ${pass} OK · ${fail} FALLA${fail !== 1 ? 'S' : ''}\n${'─'.repeat(60)}`);

const ejemplos = ['25 oeste 929', '18 737', '25 929', '13 2482',
  'calle 103 535', '102 430', 'calle 103 norte 535', '188 1200',
  'calle 300 2469', '500 1743', '413 bis Nro 2476',
  '4 este 88', '12 oeste 540', '19 y 46 n885', 'calle 12', 'asdfgh'];
console.log('\nTABLA — 3 rangos (centro bajo / centro alto 100-199 / afueras 200+):\n');
console.log('input'.padEnd(36) + '| canónico'.padEnd(26) + '| sist    | card | estado');
console.log('─'.repeat(100));
for (const e of ejemplos) {
  const r = parseGpAddress(e);
  const estado = r.parse_ok ? 'ok' : '→Vespa:' + r.motivo_fallo;
  console.log(`"${e}"`.padEnd(36) + '| ' + (r.canonico || '—').padEnd(24) + '| ' + (r.sistema || '—').padEnd(7) + ' | ' + (r.cardinal_explicito ? r.cardinal : (r.cardinal ? '('+r.cardinal+')' : '—')).padEnd(4) + ' | ' + estado);
}
process.exit(fail ? 1 : 0);
