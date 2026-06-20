// gp-address-parser.js — FASE 1 · función PURA, NO conectada a nada (ni geocode ni Vespa ni DB).
// Gramática de General Pico. Spec: docs/CAPA-NORMALIZACION-DIRECCIONES-GP.md
//
// Modelo de transversales (CERRADO con Nico): la Av. San Martín NO es un offset especial — es UNA
// transversal par más, ubicada entre la 16 y la 18 (única "intrusa" de la ciudad). El conteo de
// +100/cuadra corre normal sobre la secuencia; cruzar de 16 a 18 son DOS cuadras (16→SM→18 = +200).
// Por eso las alturas 8xx SÍ existen (cuadra entre San Martín y la 18).
// ⚠️ Borde aún no validado a ojo del lado bajo (transversales 4-16): se constata en shadow (Fase 2).

const EJE_NS = 1;   // calle 1 = eje Norte/Sur  → eje de altura para calles PARES (cross impares)
const EJE_EO = 2;   // calle 2 = eje Este/Oeste → eje de altura para calles IMPARES (cross pares)
const SM_POS = 8;   // San Martín ocupa la posición 8 en la secuencia del eje E/O (entre 16 y 18)
const CARD_WORD = { O: 'oeste', N: 'norte', S: 'sur', E: 'este' };

function ejeDe(calle) { return (calle % 2 === 0) ? EJE_NS : EJE_EO; }

// posición ordinal de una transversal numérica en la secuencia de su eje (cuenta San Martín).
function crossPosition(calle, cross) {
  const eje = ejeDe(calle);
  const pos = (cross - eje) / 2;            // espaciado de 2 en 2 desde el eje
  if (!Number.isInteger(pos) || pos < 0) return null; // paridad equivocada / bajo el eje
  if (eje === EJE_EO && cross >= 18) return pos + 1;   // San Martín empuja +1 a las pares ≥18
  return pos;
}
// cross_baja → bloque de centenas (= posición × 100).
function crossesToBlock(calle, crossBaja) {
  const pos = crossPosition(calle, crossBaja);
  return pos == null ? null : pos * 100;
}
// altura → [cross_baja, cross_alta]. Inverso de crossesToBlock. En el eje E/O, la pos 8 es la
// cuadra San Martín→18 (alturas 8xx): se reporta ['SM', 18].
function alturaToEntre(calle, altura) {
  const eje = ejeDe(calle);
  const pos = Math.floor(altura / 100);
  if (pos < 0) return null;
  if (eje === EJE_NS) { const lo = 1 + 2 * pos; return [lo, lo + 2]; } // N/S: sin San Martín
  // E/O (con San Martín en pos 8, entre 16 y 18):
  if (pos < 7) { const lo = 2 + 2 * pos; return [lo, lo + 2]; }
  if (pos === 7) return [16, 'SM'];   // 700: cuadra 16 → San Martín
  if (pos === 8) return ['SM', 18];   // 800: cuadra San Martín → 18 (¡existe!)
  const lo = 2 + 2 * (pos - 1); return [lo, lo + 2]; // 900+: 18→20, etc. (−1 por San Martín)
}
// ¿la posición está más allá de San Martín? (solo aplica al eje E/O, donde vive San Martín)
function beyondSanMartin(calle, altura) {
  if (ejeDe(calle) !== EJE_EO) return false;
  return Math.floor(altura / 100) >= SM_POS; // pos ≥ 8 (8xx en adelante) = pasando San Martín
}

function num(s) { const m = (s || '').match(/\d+/g); return m ? m.map(Number) : []; }

/**
 * parseGpAddress(input) → objeto estructurado. Función PURA.
 * { input, parse_ok, canonico, calle, altura, cardinal('O'|'N'|'S'|'E'), bis, cuadra_entre[lo,hi],
 *   lado('sur'|'este'), motivo_fallo('falta_altura'|'cuadra_inexistente'|'cardinal_imposible'|'no_parseable'|null) }
 * Los motivo_fallo son los casos que van a VESPA (el parser no los resuelve).
 */
function parseGpAddress(input) {
  const out = { input, parse_ok: false, canonico: null, calle: null, altura: null,
                cardinal: null, bis: false, cuadra_entre: null, lado: null, motivo_fallo: null };
  if (!input || typeof input !== 'string') { out.motivo_fallo = 'no_parseable'; return out; }

  let s = ' ' + input.toLowerCase().replace(/[.,;]/g, ' ').replace(/\s+/g, ' ') + ' ';

  // NÚMERO: "n°", "nº", "nro", "numero", "num", o "n" pegado/antes de un número = marcador de
  // número, NO el cardinal Norte. Se descarta (lo que sigue es la altura).
  s = s.replace(/\b(nro|numero|num)\b\.?/g, ' ').replace(/n[°º]/g, ' ').replace(/\bn\s*(?=\d)/g, ' ');

  // bis (modificador de CALLE, nunca de altura)
  out.bis = /\bbis\b/.test(s);
  s = s.replace(/\bbis\b/g, ' ');

  // "entre X y Y" (cross-streets) — extraer ANTES de cardinales/números sueltos
  let entre = null;
  const mE = s.match(/\bentre\s+(\d+)\s+y\s+(\d+)\b/) || s.match(/\b(\d+)\s+y\s+(\d+)\b/);
  if (mE) { entre = [parseInt(mE[1]), parseInt(mE[2])].sort((a, b) => a - b); s = s.replace(mE[0], ' '); }
  s = s.replace(/\b(entre|esquina|esq|casi|y)\b/g, ' ');

  // cardinal explícito: SOLO palabras completas (oeste/norte/sur/este). "n" suelto NO es Norte.
  let cardinal = null;
  if (/\boeste\b/.test(s)) cardinal = 'O';
  else if (/\bnorte\b/.test(s)) cardinal = 'N';
  else if (/\bsur\b/.test(s)) cardinal = 'S';
  else if (/\beste\b/.test(s)) cardinal = 'E';
  s = s.replace(/\b(oeste|norte|sur|este)\b/g, ' ').replace(/\b(calle|c)\b/g, ' ');

  const nums = num(s);
  if (nums.length === 0 && !entre) { out.motivo_fallo = 'no_parseable'; return out; }

  const calle = nums[0] != null ? nums[0] : null;
  let altura = nums.length >= 2 ? nums[1] : null;
  if (calle == null) { out.motivo_fallo = 'no_parseable'; return out; }
  out.calle = calle;
  out.lado = (calle % 2 === 0) ? 'este' : 'sur'; // paridad = lado de cuadra (par→Este, impar→Sur)

  if (altura == null) {
    if (entre) {
      const block = crossesToBlock(calle, entre[0]);
      if (block == null) { out.motivo_fallo = 'cuadra_inexistente'; out.cuadra_entre = entre; return out; }
      altura = block;
    } else { out.motivo_fallo = 'falta_altura'; return out; }
  }
  out.altura = altura;

  const cuadra = alturaToEntre(calle, altura);
  if (cuadra == null) { out.motivo_fallo = 'cuadra_inexistente'; return out; }
  out.cuadra_entre = cuadra;

  // Cardinal DERIVADO. Eje por paridad (par→N/S, impar→O/E). Explícito debe ser del eje correcto.
  const axisCards = (calle % 2 === 0) ? ['N', 'S'] : ['O', 'E'];
  if (cardinal) {
    if (!axisCards.includes(cardinal)) { out.motivo_fallo = 'cardinal_imposible'; return out; }
    out.cardinal = cardinal;
  } else {
    // a secas: lado bajo por paridad (par→Sur, impar→Este). El lado ALTO (pasando San Martín, solo
    // eje E/O) exige cardinal explícito (Oeste) → a secas allá = inconsistente → Vespa.
    if (beyondSanMartin(calle, altura)) { out.motivo_fallo = 'cardinal_imposible'; return out; }
    out.cardinal = (calle % 2 === 0) ? 'S' : 'E';
  }

  out.canonico = `calle ${calle} ${altura} ${CARD_WORD[out.cardinal]}${out.bis ? ' (bis)' : ''}`;
  out.parse_ok = true;
  return out;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseGpAddress, crossesToBlock, alturaToEntre, crossPosition, ejeDe,
    _const: { EJE_NS, EJE_EO, SM_POS } };
}
