// Tests del parser de direcciones GP — Node puro, sin dependencias. Correr: node lib/gp-address-parser.test.js
// Gate FASE 1: Nico valida la aritmética A OJO con la tabla de ejemplos que imprime al final.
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
check('25 oeste 929', { parse_ok: true, calle: 25, altura: 929, cardinal: 'O', cuadra_entre: [18, 20], bis: false, canonico: 'calle 25 929 oeste' }, 'ancla 1');
check('18 737',       { parse_ok: true, calle: 18, altura: 737, cardinal: 'S', cuadra_entre: [15, 17], bis: false, canonico: 'calle 18 737 sur' }, 'ancla 2 (a secas → Sur, el local)');

// ───────── 4 CUADRANTES (Oeste/Norte explícitos; Sur/Este a secas) ─────────
check('25 oeste 929', { cardinal: 'O' }, 'oeste explicito');
check('18 norte 737', { cardinal: 'N', calle: 18, altura: 737, cuadra_entre: [15, 17] }, 'norte explicito (par + cardinal)');
check('18 737',       { cardinal: 'S' }, 'par a secas → Sur');
check('25 929',       { cardinal: 'E', calle: 25, altura: 929, cuadra_entre: [18, 20] }, 'impar a secas → Este');

// ───────── BIS + input sucio (corrige el "entre" basura del cliente desde la altura) ─────────
check('25 bis entre 122 y 120, oeste 877', { parse_ok: true, bis: true, cardinal: 'O', calle: 25, altura: 877, cuadra_entre: [16, 18], canonico: 'calle 25 877 oeste (bis)' }, 'sucio→canonico; cuadra recalculada de la altura (ignora 122/120)');

// ───────── "entre" SIN altura → calcula altura del bloque ─────────
check('12 entre 5 y 7', { parse_ok: true, calle: 12, altura: 200, cardinal: 'S', cuadra_entre: [5, 7] }, 'entre→altura (par, eje calle 1)');

// ───────── SALTO de offset San Martín (antes vs después de 16-18) ─────────
check('25 629', { parse_ok: true, calle: 25, altura: 629, cuadra_entre: [14, 16] }, 'ANTES de SM (sin +100)  [PENDIENTE validación shadow F2]');
check('25 929', { parse_ok: true, calle: 25, altura: 929, cuadra_entre: [18, 20] }, 'DESPUES de SM (+100)');

// ───────── TRAMO antes de SM, cuadrante bajo — PENDIENTE validación shadow (Fase 2) ─────────
check('13 entre 4 y 6', { parse_ok: true, calle: 13, cardinal: 'E', cuadra_entre: [4, 6] }, 'PENDIENTE shadow: tramo antes de SM, no validado a ojo');

// ───────── Casos que DEBEN fallar a Vespa (el parser NO los resuelve) ─────────
check('calle 12',        { parse_ok: false, motivo_fallo: 'falta_altura' }, 'falta altura sin entre → Vespa');
check('25 entre 1 y 3',  { parse_ok: false, motivo_fallo: 'cuadra_inexistente' }, 'cruces de paridad equivocada para la calle → Vespa');
check('asdfgh',          { parse_ok: false, motivo_fallo: 'no_parseable' }, 'no parseable → Vespa');

console.log(`\n${'─'.repeat(60)}\nRESULTADO TESTS: ${pass} OK · ${fail} FALLA${fail !== 1 ? 'S' : ''}\n${'─'.repeat(60)}`);

// ───────── TABLA DE EJEMPLOS para validación A OJO de Nico ─────────
const ejemplos = [
  '25 oeste 929', '18 737', '18 norte 737', '25 929', '11 341', '12 oeste 540',
  '25 bis entre 122 y 120, oeste 877', '12 entre 5 y 7', '25 629', '25 929',
  '13 entre 4 y 6', '7 norte 1205', '4 este 88', '30 1530', 'calle 12', '25 entre 1 y 3', 'asdfgh',
];
console.log('\nTABLA DE EJEMPLOS (input → output) — VALIDAR LA ARITMÉTICA A OJO:\n');
console.log('input'.padEnd(36) + '| canónico'.padEnd(30) + '| cardinal | entre | ok/fallo');
console.log('─'.repeat(100));
for (const e of ejemplos) {
  const r = parseGpAddress(e);
  const canon = r.canonico || '—';
  const entre = r.cuadra_entre ? `${r.cuadra_entre[0]}-${r.cuadra_entre[1]}` : '—';
  const estado = r.parse_ok ? 'ok' : '→Vespa:' + r.motivo_fallo;
  console.log(`"${e}"`.padEnd(36) + '| ' + canon.padEnd(28) + '| ' + (r.cardinal || '—').padEnd(8) + ' | ' + entre.padEnd(5) + ' | ' + estado);
}
console.log('\n⚠️ Filas marcadas con cuadras 4-16 (antes de San Martín) = PENDIENTE validación shadow (Fase 2): no hay punto real validado a ojo de ese lado de la avenida.');
process.exit(fail ? 1 : 0);
