// Tests del parser de direcciones GP — Node puro, sin dependencias. Correr: node lib/gp-address-parser.test.js
// Gate FASE 1.5: el cardinal es DERIVADO (par→N/S, impar→O/E); explícito de eje equivocado o
// "a secas" en el lado alto (más allá de San Martín) → cardinal_imposible → Vespa.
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

// ───────── ANCLAS REALES validadas por Nico ─────────
check('25 oeste 929', { parse_ok: true, calle: 25, altura: 929, cardinal: 'O', cuadra_entre: [18, 20], bis: false, canonico: 'calle 25 929 oeste' }, 'ancla 1 (impar+Oeste, más allá de SM)');
check('18 737',       { parse_ok: true, calle: 18, altura: 737, cardinal: 'S', cuadra_entre: [15, 17], bis: false, canonico: 'calle 18 737 sur' }, 'ancla 2 (par a secas → Sur, antes de SM — el local)');

// ───────── CARDINAL DERIVADO: válidos por eje ─────────
check('18 norte 737', { parse_ok: true, cardinal: 'N', calle: 18, cuadra_entre: [15, 17] }, 'par+Norte (explícito, eje N/S) → OK');
check('11 341',       { parse_ok: true, cardinal: 'E', calle: 11, cuadra_entre: [8, 10] }, 'impar a secas, antes de SM → Este');
check('25 629',       { parse_ok: true, cardinal: 'E', calle: 25, cuadra_entre: [14, 16] }, 'impar a secas, antes de SM → Este');

// ───────── CARDINAL IMPOSIBLE → Vespa (el fix de FASE 1.5) ─────────
check('4 este 88',  { parse_ok: false, motivo_fallo: 'cardinal_imposible' }, 'par + Este (eje equivocado) → Vespa');
check('25 norte 929', { parse_ok: false, motivo_fallo: 'cardinal_imposible' }, 'impar + Norte (eje equivocado) → Vespa');
check('12 oeste 540', { parse_ok: false, motivo_fallo: 'cardinal_imposible' }, 'par + Oeste (eje equivocado) → Vespa');
check('25 929',     { parse_ok: false, motivo_fallo: 'cardinal_imposible' }, 'impar a secas en lado ALTO (>SM) sin Oeste → Vespa (antes daba "Este" sin ton ni son)');
check('30 1530',    { parse_ok: false, motivo_fallo: 'cardinal_imposible' }, 'par a secas en lado ALTO (>SM) sin Norte → Vespa');

// ───────── BIS + hueco de San Martín ─────────
check('25 bis entre 122 y 120, oeste 877', { parse_ok: false, motivo_fallo: 'cuadra_inexistente', bis: true, calle: 25, altura: 877 }, '877 cae en el HUECO de SM (8xx no existe: +100 salta 7xx→9xx) → Vespa [VALIDAR EN SHADOW]');

// ───────── "entre" SIN altura → calcula altura del bloque (antes de SM) ─────────
check('12 entre 5 y 7', { parse_ok: true, calle: 12, altura: 200, cardinal: 'S', cuadra_entre: [5, 7] }, 'entre→altura (par, eje calle 1)');
check('13 entre 4 y 6', { parse_ok: true, calle: 13, altura: 100, cardinal: 'E', cuadra_entre: [4, 6] }, 'PENDIENTE shadow: tramo antes de SM');

// ───────── Casos que DEBEN fallar a Vespa ─────────
check('calle 12',       { parse_ok: false, motivo_fallo: 'falta_altura' }, 'falta altura sin entre → Vespa');
check('25 entre 1 y 3', { parse_ok: false, motivo_fallo: 'cuadra_inexistente' }, 'cruces de paridad equivocada para la calle → Vespa');
check('asdfgh',         { parse_ok: false, motivo_fallo: 'no_parseable' }, 'no parseable → Vespa');

console.log(`\n${'─'.repeat(60)}\nRESULTADO TESTS: ${pass} OK · ${fail} FALLA${fail !== 1 ? 'S' : ''}\n${'─'.repeat(60)}`);

// ───────── TABLA DE EJEMPLOS para validación A OJO de Nico ─────────
const ejemplos = [
  '25 oeste 929', '18 737', '18 norte 737', '11 341', '25 629', '13 entre 4 y 6', '12 entre 5 y 7',
  '25 929', '30 1530', '12 oeste 540', '4 este 88', '25 norte 929',
  '25 bis entre 122 y 120, oeste 877', 'calle 12', '25 entre 1 y 3', 'asdfgh',
];
console.log('\nTABLA DE EJEMPLOS (input → output) — VALIDAR LA ARITMÉTICA A OJO:\n');
console.log('input'.padEnd(36) + '| canónico'.padEnd(28) + '| card | entre | estado');
console.log('─'.repeat(104));
for (const e of ejemplos) {
  const r = parseGpAddress(e);
  const canon = r.canonico || '—';
  const entre = r.cuadra_entre ? `${r.cuadra_entre[0]}-${r.cuadra_entre[1]}` : '—';
  const estado = r.parse_ok ? 'ok' : '→Vespa:' + r.motivo_fallo;
  console.log(`"${e}"`.padEnd(36) + '| ' + canon.padEnd(26) + '| ' + (r.cardinal || '—').padEnd(4) + ' | ' + entre.padEnd(5) + ' | ' + estado);
}
console.log('\n⚠️ Cuadras 4-16 (antes de San Martín) = PENDIENTE validación shadow (Fase 2). Hueco 8xx y borde SM=18: a confirmar contra coords reales.');
process.exit(fail ? 1 : 0);
