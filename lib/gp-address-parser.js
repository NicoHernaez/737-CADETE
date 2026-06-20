// gp-address-parser.js — FASE 1 · función PURA, NO conectada a nada (ni geocode ni Vespa ni DB).
// Gramática de General Pico. Spec: docs/CAPA-NORMALIZACION-DIRECCIONES-GP.md
//
// TRES RANGOS (frontera sacada de la data real, no asumida):
//  • CENTRO BAJO (calle 1-99, casco 1-58): 4 cuadrantes (calle 1 = eje N/S, calle 2 = eje E/O).
//    Altura = +100/cuadra desde el eje. San Martín = UNA transversal par más (pos 8, entre 16 y 18)
//    → las 8xx existen (cuadra SM→18). Cardinal DERIVADO: par→{Norte explícito / Sur a-secas},
//    impar→{Oeste explícito / Este a-secas}. A-secas → el canónico OMITE el cardinal (Google
//    desambigua por la altura). Cardinal explícito sí va al canónico (P90: Norte/Sur que Google confunde).
//  • CENTRO ALTO (calle 100-199, ramas Norte impares 101,103… / Oeste pares 102,104…): SON CENTRO.
//    primer número = calle, segundo = altura/CASA directo (NO cuadra). Sin aritmética de ejes. La rama
//    (Norte impar / Oeste par) está implícita en el número. Canónico = "calle N casa" (+ cardinal si vino).
//  • AFUERAS (calle ≥ 200): otro sistema. Calle + altura directo, SIN cardinal, SIN ejes, SIN "entre".
//    Google resuelve por calle+altura. (zona = paso aparte; casi siempre fuera de radio → P90.)
// Frontera (data 2026-06-20): centro bajo→hasta 58, centro alto 100-188, afueras 217+, hueco limpio
// 189-216 → AFUERAS_MIN=200 es corte limpio. CENTRO_ALTO_MIN=100.

const EJE_NS = 1;
const EJE_EO = 2;
const SM_POS = 8;            // San Martín en la secuencia del eje E/O (entre 16 y 18)
const CENTRO_ALTO_MIN = 100; // calle 100-199 → centro alto (ramas Norte/Oeste, calle+casa directo)
const AFUERAS_MIN = 200;     // calle >= 200 → afueras. Hueco limpio 189-216 confirmado en data.
const CARD_WORD = { O: 'oeste', N: 'norte', S: 'sur', E: 'este' };

function ejeDe(calle) { return (calle % 2 === 0) ? EJE_NS : EJE_EO; }
function esAfueras(calle) { return calle >= AFUERAS_MIN; }

function crossPosition(calle, cross) {
  const eje = ejeDe(calle);
  const pos = (cross - eje) / 2;
  if (!Number.isInteger(pos) || pos < 0) return null;
  if (eje === EJE_EO && cross >= 18) return pos + 1; // San Martín
  return pos;
}
function crossesToBlock(calle, crossBaja) {
  const pos = crossPosition(calle, crossBaja);
  return pos == null ? null : pos * 100;
}
function alturaToEntre(calle, altura) {
  const eje = ejeDe(calle);
  const pos = Math.floor(altura / 100);
  if (pos < 0) return null;
  if (eje === EJE_NS) { const lo = 1 + 2 * pos; return [lo, lo + 2]; }
  if (pos < 7) { const lo = 2 + 2 * pos; return [lo, lo + 2]; }
  if (pos === 7) return [16, 'SM'];
  if (pos === 8) return ['SM', 18];
  const lo = 2 + 2 * (pos - 1); return [lo, lo + 2];
}

/**
 * parseGpAddress(input) → objeto estructurado. Función PURA.
 * { input, parse_ok, sistema('centro'|'afueras'), canonico, calle, altura,
 *   cardinal('O'|'N'|'S'|'E'|null), cardinal_explicito(bool), bis, cuadra_entre, lado,
 *   motivo_fallo('falta_altura'|'cuadra_inexistente'|'cardinal_imposible'|'no_parseable'|null) }
 */
function parseGpAddress(input) {
  const out = { input, parse_ok: false, sistema: null, canonico: null, calle: null, altura: null,
                cardinal: null, cardinal_explicito: false, bis: false, cuadra_entre: null, lado: null, motivo_fallo: null };
  if (!input || typeof input !== 'string') { out.motivo_fallo = 'no_parseable'; return out; }

  let s = ' ' + input.toLowerCase().replace(/[.,;]/g, ' ').replace(/\s+/g, ' ') + ' ';

  // GUARD: si NO es una dirección "calle N altura" (lote/manzana/barrio/avenida/ruta/km) → no la
  // forzamos a calle (daría coord equivocada). parse_ok=false → la maneja el geocode viejo. "Never worse".
  if (/\b(lote|lt|manzana|mz|mzna|barrio|country|ruta|rn|rp|autopista|avenida|avda|av)\b/.test(s)) {
    out.motivo_fallo = 'no_parseable'; return out;
  }

  // ALTURA marcada por número explícito: "n 737", "nro 499", "n°1945", "numero 25" → ese es la altura.
  // (también desambigua "X y Y n885": 885 = altura, no calle). "norte" NO matchea (n + letra, no dígito).
  let alturaMarked = null;
  const mNum = s.match(/\b(?:nro|numero|num|n[°º]?)\s*(\d+)/);
  if (mNum) { alturaMarked = parseInt(mNum[1]); s = s.replace(mNum[0], ' '); }
  s = s.replace(/n[°º]/g, ' ');

  out.bis = /\bbis\b/.test(s);
  s = s.replace(/\bbis\b/g, ' ');

  // "entre X y Y" → cross-streets (solo con la palabra "entre"; "X y Y" suelto = esquina, no entre).
  let entre = null;
  const mE = s.match(/\bentre\s+(\d+)\s+y\s+(\d+)\b/);
  if (mE) { entre = [parseInt(mE[1]), parseInt(mE[2])].sort((a, b) => a - b); s = s.replace(mE[0], ' '); }
  s = s.replace(/\b(entre|esquina|esq|casi|y|e)\b/g, ' ');

  // cardinal explícito: SOLO palabras completas.
  let cardinal = null;
  if (/\boeste\b/.test(s)) cardinal = 'O';
  else if (/\bnorte\b/.test(s)) cardinal = 'N';
  else if (/\bsur\b/.test(s)) cardinal = 'S';
  else if (/\beste\b/.test(s)) cardinal = 'E';
  s = s.replace(/\b(oeste|norte|sur|este)\b/g, ' ').replace(/\b(calle|c)\b/g, ' ');

  const nums = (s.match(/\d+/g) || []).map(Number);
  if (nums.length === 0 && alturaMarked == null) { out.motivo_fallo = 'no_parseable'; return out; }

  const calle = nums[0] != null ? nums[0] : null;
  if (calle == null) { out.motivo_fallo = 'no_parseable'; return out; }
  out.calle = calle;
  // altura: la marcada por número, si no la posicional (segundo número).
  let altura = alturaMarked != null ? alturaMarked : (nums.length >= 2 ? nums[1] : null);

  // ── AFUERAS (calle ≥ 200): calle + altura directo, sin cardinal, sin ejes, sin entre ──
  if (esAfueras(calle)) {
    out.sistema = 'afueras';
    if (altura == null) { out.motivo_fallo = 'falta_altura'; return out; }
    out.altura = altura;
    out.canonico = `calle ${calle} ${altura}${out.bis ? ' (bis)' : ''}`; // sin cardinal
    out.parse_ok = true;
    return out;
  }

  // ── CENTRO ALTO (calle 100-199): ramas Norte (impar) / Oeste (par). Calle + CASA directo, sin
  //    aritmética de ejes. La rama está implícita en el número. Cardinal explícito (si vino) gana. ──
  if (calle >= CENTRO_ALTO_MIN) {
    out.sistema = 'centro';
    if (altura == null) { out.motivo_fallo = 'falta_altura'; return out; }
    out.altura = altura;
    out.cardinal = (calle % 2 === 0) ? 'O' : 'N'; // rama implícita (impar=Norte, par=Oeste), uso interno
    if (cardinal) { out.cardinal = cardinal; out.cardinal_explicito = true; }
    const cardTxt = out.cardinal_explicito ? ` ${CARD_WORD[out.cardinal]}` : '';
    out.canonico = `calle ${calle} ${altura}${cardTxt}${out.bis ? ' (bis)' : ''}`;
    out.parse_ok = true;
    return out;
  }

  // ── CENTRO BAJO (calle 1-99): 4 cuadrantes con aritmética de ejes ──
  out.sistema = 'centro';
  out.lado = (calle % 2 === 0) ? 'este' : 'sur';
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

  // Cardinal DERIVADO. Explícito debe ser del eje correcto. A-secas → Sur(par)/Este(impar) SIEMPRE.
  const axisCards = (calle % 2 === 0) ? ['N', 'S'] : ['O', 'E'];
  if (cardinal) {
    if (!axisCards.includes(cardinal)) { out.motivo_fallo = 'cardinal_imposible'; return out; }
    out.cardinal = cardinal;
    out.cardinal_explicito = true;
  } else {
    out.cardinal = (calle % 2 === 0) ? 'S' : 'E'; // interno (lado de cuadra), NO se estampa
  }

  // Canónico: el cardinal va SOLO si fue explícito (a-secas → se omite, Google desambigua por altura).
  const cardTxt = out.cardinal_explicito ? ` ${CARD_WORD[out.cardinal]}` : '';
  out.canonico = `calle ${calle} ${altura}${cardTxt}${out.bis ? ' (bis)' : ''}`;
  out.parse_ok = true;
  return out;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseGpAddress, crossesToBlock, alturaToEntre, crossPosition, ejeDe, esAfueras,
    _const: { EJE_NS, EJE_EO, SM_POS, CENTRO_ALTO_MIN, AFUERAS_MIN } };
}
