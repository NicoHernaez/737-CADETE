// gp-address-parser.js — FASE 1 · función PURA, NO conectada a nada (ni geocode ni Vespa ni DB).
// Gramática de General Pico. Spec: docs/CAPA-NORMALIZACION-DIRECCIONES-GP.md
//
// ⚠️ ARITMÉTICA PENDIENTE DE VALIDACIÓN A OJO (gate FASE 1). La fórmula reproduce las 2 anclas
// reales validadas por Nico, pero hay UNA constante a confirmar (ver SM_OFFSET_FROM_CROSS abajo):
// la prosa de calibración decía "ambas anclas suman +100 (más allá de San Martín)", pero los
// NÚMEROS solo cierran si la ancla 2 (cross 15-17) NO suma (está antes de SM). Se priorizan los
// números. Si Nico corrige el borde de SM, se cambia SOLO esa constante.

// --- Constantes de la grilla (tuneables, aisladas) ---
const EJE_NS = 1;   // calle 1 = eje Norte/Sur  → eje de altura para calles PARES
const EJE_EO = 2;   // calle 2 = eje Este/Oeste → eje de altura para calles IMPARES
// San Martín corre entre la transversal 16 y la 18 y suma +100 EXTRA a lo que está MÁS ALLÁ
// (del lado alto). Es el ÚNICO offset de avenida de la ciudad (Nico). Borde A VALIDAR:
const SM_OFFSET_FROM_CROSS = 18;  // cross_baja >= 18 ⇒ +100. (candidato a revisar en shadow / con Nico)
const SM_OFFSET_VALUE = 100;

const CARD_WORD = { O: 'oeste', N: 'norte', S: 'sur', E: 'este' };

// eje de altura según paridad de la calle (impar→E/O, par→N/S) — validado con anclas.
function ejeDe(calle) { return (calle % 2 === 0) ? EJE_NS : EJE_EO; }

// ¿el bloque está "más allá" de San Martín? (recibe la transversal baja del bloque)
function tieneOffsetSM(crossBaja) { return crossBaja >= SM_OFFSET_FROM_CROSS; }

// cross_baja → bloque de centenas. Ej (25, cross 18) → 900 ; (18, cross 15) → 700.
function crossesToBlock(calle, crossBaja) {
  const cuadras = (crossBaja - ejeDe(calle)) / 2;
  if (cuadras < 0 || !Number.isInteger(cuadras)) return null; // cuadra imposible para esa calle
  let block = cuadras * 100;
  if (tieneOffsetSM(crossBaja)) block += SM_OFFSET_VALUE;
  return block;
}

// altura → [cross_baja, cross_alta]. Inverso EXACTO de crossesToBlock. Ej (25,929)→[18,20] ;
// (18,737)→[15,17]. Devuelve null si la altura cae en un bloque imposible (ej. los 8xx: el +100
// de San Martín salta de 7xx en cross 16 a 9xx en cross 18 → las alturas 800-899 NO existen).
function alturaToEntre(calle, altura) {
  const eje = ejeDe(calle);
  const block = Math.floor(altura / 100) * 100;
  // rama baja (antes de SM, sin offset): block = ((cross-eje)/2)*100
  const crossLow = eje + 2 * (block / 100);
  if (crossLow >= eje && crossLow < SM_OFFSET_FROM_CROSS) return [crossLow, crossLow + 2];
  // rama alta (más allá de SM, con +100): block = ((cross-eje)/2)*100 + 100
  const crossHigh = eje + 2 * ((block - SM_OFFSET_VALUE) / 100);
  if (crossHigh >= SM_OFFSET_FROM_CROSS) return [crossHigh, crossHigh + 2];
  return null; // bloque en el hueco de San Martín (8xx) o por debajo del eje → cuadra inexistente
}

function num(s) { const m = (s || '').match(/\d+/g); return m ? m.map(Number) : []; }

/**
 * parseGpAddress(input) → objeto estructurado. Función PURA.
 * { input, parse_ok, canonico, calle, altura, cardinal('O'|'N'|'S'|'E'), bis, cuadra_entre[lo,hi],
 *   lado('sur'|'este'), motivo_fallo('falta_altura'|'cuadra_inexistente'|'no_parseable'|null) }
 * Los motivo_fallo son los casos que van a VESPA (el parser no los resuelve).
 */
function parseGpAddress(input) {
  const out = { input, parse_ok: false, canonico: null, calle: null, altura: null,
                cardinal: null, bis: false, cuadra_entre: null, lado: null, motivo_fallo: null };
  if (!input || typeof input !== 'string') { out.motivo_fallo = 'no_parseable'; return out; }

  let s = ' ' + input.toLowerCase().replace(/[.,;]/g, ' ').replace(/n[°º]/g, ' ').replace(/\s+/g, ' ') + ' ';

  // bis (modificador de CALLE, nunca de altura)
  out.bis = /\bbis\b/.test(s);
  s = s.replace(/\bbis\b/g, ' ');

  // "entre X y Y" (cross-streets) — extraer ANTES de tocar cardinales/números sueltos
  let entre = null;
  const mE = s.match(/\bentre\s+(\d+)\s+y\s+(\d+)\b/) || s.match(/\b(\d+)\s+y\s+(\d+)\b/);
  if (mE) { entre = [parseInt(mE[1]), parseInt(mE[2])].sort((a, b) => a - b); s = s.replace(mE[0], ' '); }
  s = s.replace(/\b(entre|esquina|esq|casi|y)\b/g, ' ');

  // cardinal explícito (Oeste/Norte siempre escritos; Sur/Este pueden venir explícitos también)
  let cardinal = null;
  if (/\boeste\b|\bo\b/.test(s)) cardinal = 'O';
  else if (/\bnorte\b|\bn\b/.test(s)) cardinal = 'N';
  else if (/\bsur\b|\bs\b/.test(s)) cardinal = 'S';
  else if (/\beste\b|\be\b/.test(s)) cardinal = 'E';
  s = s.replace(/\b(oeste|norte|sur|este|o|n|s|e)\b/g, ' ');

  s = s.replace(/\b(calle|c)\b/g, ' '); // palabra "calle" si vino

  const nums = num(s);
  if (nums.length === 0 && !entre) { out.motivo_fallo = 'no_parseable'; return out; }

  // calle = primer número; altura = segundo (si hay). Si solo hay 1 número y hay "entre" → ese es la calle.
  const calle = nums[0] != null ? nums[0] : null;
  let altura = nums.length >= 2 ? nums[1] : null;
  if (calle == null) { out.motivo_fallo = 'no_parseable'; return out; }
  out.calle = calle;

  out.lado = (calle % 2 === 0) ? 'este' : 'sur'; // paridad = lado de cuadra (par→Este, impar→Sur)
  // (el cardinal se DERIVA más abajo, después de calcular la cuadra — FASE 1.5)

  // Si no hay altura pero hay "entre" → calcular altura del bloque (determinístico, no preguntar)
  if (altura == null) {
    if (entre) {
      const block = crossesToBlock(calle, entre[0]);
      if (block == null) { out.motivo_fallo = 'cuadra_inexistente'; out.cuadra_entre = entre; return out; }
      altura = block; // base del bloque (sin unidades; "entre" sin número de puerta)
    } else {
      out.motivo_fallo = 'falta_altura'; return out; // → Vespa
    }
  }
  out.altura = altura;

  // cuadra (reversible): altura → [cross_baja, cross_alta]; valida que la cuadra exista
  const cuadra = alturaToEntre(calle, altura);
  if (cuadra == null) { out.motivo_fallo = 'cuadra_inexistente'; return out; }
  out.cuadra_entre = cuadra;

  // FASE 1.5 — el cardinal es DERIVADO, NO input libre. Eje por paridad (par→N/S, impar→O/E).
  const axisCards = (calle % 2 === 0) ? ['N', 'S'] : ['O', 'E'];
  const beyondSM = tieneOffsetSM(cuadra[0]); // más allá de San Martín → lado ALTO (Oeste/Norte)
  if (cardinal) {
    // explícito: debe ser del eje correcto, si no es imposible (ej. "4 este", "25 norte") → Vespa.
    if (!axisCards.includes(cardinal)) { out.motivo_fallo = 'cardinal_imposible'; return out; }
    out.cardinal = cardinal;
  } else {
    // a secas: lado bajo por paridad (par→Sur, impar→Este). El lado ALTO exige cardinal
    // explícito (Oeste/Norte) → a secas en el lado alto = inconsistente (ej. "25 929") → Vespa.
    if (beyondSM) { out.motivo_fallo = 'cardinal_imposible'; return out; }
    out.cardinal = (calle % 2 === 0) ? 'S' : 'E';
  }

  // canónico: "calle N altura cardinal (bis)"
  out.canonico = `calle ${calle} ${altura} ${CARD_WORD[out.cardinal]}${out.bis ? ' (bis)' : ''}`;
  out.parse_ok = true;
  return out;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseGpAddress, crossesToBlock, alturaToEntre, ejeDe,
    _const: { EJE_NS, EJE_EO, SM_OFFSET_FROM_CROSS, SM_OFFSET_VALUE } };
}
