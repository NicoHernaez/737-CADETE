// Tests del parser de direcciones GP — Node puro. Correr: node lib/gp-address-parser.test.js
// Modelo: San Martín = transversal en la lista (entre 16 y 18) · cardinal derivado · n/nro/n°=número.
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

// ── ANCLAS reales ──
check('25 oeste 929', { parse_ok: true, calle: 25, altura: 929, cardinal: 'O', cuadra_entre: [18, 20], canonico: 'calle 25 929 oeste' }, 'ancla 1');
check('18 737',       { parse_ok: true, calle: 18, altura: 737, cardinal: 'S', cuadra_entre: [15, 17], canonico: 'calle 18 737 sur' }, 'ancla 2 (local)');

// ── n / nro / n° = NÚMERO, no Norte (fix del shadow) ──
check('18 n 737',   { parse_ok: true, calle: 18, altura: 737, cardinal: 'S' }, 'n=numero (par a secas → Sur)');
check('43 n 499',   { parse_ok: true, calle: 43, altura: 499, cardinal: 'E', cuadra_entre: [10, 12] }, 'n=numero (impar a secas → Este)');
check('31 n° 145', { parse_ok: true, calle: 31, altura: 145, cardinal: 'E', cuadra_entre: [4, 6] }, 'n°=numero (impar bajo a secas → Este)');
// NOTA: "31 Bis N°1945" (impar a secas, altura alta pasando SM) → cardinal_imposible por la regla
// a-secas>SM. Es un caso REAL del shadow → la regla rechaza direcciones reales (a reportar al director).

// ── San Martín como transversal: 8xx EXISTE (cuadra SM→18) ──
check('25 bis entre 122 y 120, oeste 877', { parse_ok: true, bis: true, cardinal: 'O', calle: 25, altura: 877, cuadra_entre: ['SM', 18], canonico: 'calle 25 877 oeste (bis)' }, '8xx = cuadra San Martin→18 (antes daba hueco)');
check('25 629', { parse_ok: true, calle: 25, cardinal: 'E', cuadra_entre: [14, 16] }, 'antes de SM');

// ── cardinal derivado / imposibles ──
check('18 norte 737', { parse_ok: true, cardinal: 'N' }, 'par+Norte OK');
check('30 1530',      { parse_ok: true, cardinal: 'S' }, 'par a secas alta → Sur (no hay SM en eje N/S)');
check('4 este 88',    { parse_ok: false, motivo_fallo: 'cardinal_imposible' }, 'par+Este eje equivocado → Vespa');
check('12 oeste 540', { parse_ok: false, motivo_fallo: 'cardinal_imposible' }, 'par+Oeste eje equivocado → Vespa');
check('25 929',       { parse_ok: false, motivo_fallo: 'cardinal_imposible' }, 'impar a secas pasando SM sin Oeste → Vespa');

// ── entre→altura ──
check('12 entre 5 y 7', { parse_ok: true, calle: 12, altura: 200, cardinal: 'S', cuadra_entre: [5, 7] }, 'entre→altura');
check('13 entre 4 y 6', { parse_ok: true, calle: 13, altura: 100, cardinal: 'E', cuadra_entre: [4, 6] }, 'PENDIENTE shadow tramo bajo');

// ── fallan a Vespa ──
check('calle 12',       { parse_ok: false, motivo_fallo: 'falta_altura' });
check('25 entre 1 y 3', { parse_ok: false, motivo_fallo: 'cuadra_inexistente' }, 'paridad cruces equivocada');
check('asdfgh',         { parse_ok: false, motivo_fallo: 'no_parseable' });

console.log(`\n${'─'.repeat(60)}\nRESULTADO TESTS: ${pass} OK · ${fail} FALLA${fail !== 1 ? 'S' : ''}\n${'─'.repeat(60)}`);

const ejemplos = ['25 oeste 929', '18 737', '18 n 737', '43 n 499', '11 341', '25 629',
  '25 bis entre 122 y 120, oeste 877', '12 entre 5 y 7', '30 1530', '25 929', '4 este 88',
  '12 oeste 540', 'calle 12', '25 entre 1 y 3', 'asdfgh'];
console.log('\nTABLA DE EJEMPLOS (modelo San Martín) — VALIDAR A OJO:\n');
console.log('input'.padEnd(36) + '| canónico'.padEnd(28) + '| card | entre | estado');
console.log('─'.repeat(104));
for (const e of ejemplos) {
  const r = parseGpAddress(e);
  const entre = r.cuadra_entre ? `${r.cuadra_entre[0]}-${r.cuadra_entre[1]}` : '—';
  const estado = r.parse_ok ? 'ok' : '→Vespa:' + r.motivo_fallo;
  console.log(`"${e}"`.padEnd(36) + '| ' + (r.canonico || '—').padEnd(26) + '| ' + (r.cardinal || '—').padEnd(4) + ' | ' + entre.padEnd(5) + ' | ' + estado);
}
process.exit(fail ? 1 : 0);
