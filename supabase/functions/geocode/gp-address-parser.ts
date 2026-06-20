// gp-address-parser.ts — capa determinística de normalización de direcciones de General Pico.
// ESPEJO de lib/gp-address-parser.js (Node). Si cambia la gramática, actualizar AMBOS + re-correr
// `node lib/gp-address-parser.test.js`. Función PURA, sin side-effects. Spec: docs/CAPA-NORMALIZACION-DIRECCIONES-GP.md
//
// 3 rangos: CENTRO BAJO (1-99, ejes 4-cuadrantes, San Martín = transversal pos 8) · CENTRO ALTO
// (100-199, ramas Norte impar / Oeste par, calle+casa directo) · AFUERAS (≥200, calle+altura directo).

const EJE_NS = 1, EJE_EO = 2, CENTRO_ALTO_MIN = 100, AFUERAS_MIN = 200;
const CARD_WORD: Record<string, string> = { O: "oeste", N: "norte", S: "sur", E: "este" };
const ejeDe = (c: number) => (c % 2 === 0 ? EJE_NS : EJE_EO);

function alturaToEntre(calle: number, altura: number): (number | string)[] | null {
  const eje = ejeDe(calle), pos = Math.floor(altura / 100);
  if (pos < 0) return null;
  if (eje === EJE_NS) { const lo = 1 + 2 * pos; return [lo, lo + 2]; }
  if (pos < 7) { const lo = 2 + 2 * pos; return [lo, lo + 2]; }
  if (pos === 7) return [16, "SM"];
  if (pos === 8) return ["SM", 18];
  const lo = 2 + 2 * (pos - 1); return [lo, lo + 2];
}
function crossesToBlock(calle: number, cross: number): number | null {
  const eje = ejeDe(calle); let pos = (cross - eje) / 2;
  if (!Number.isInteger(pos) || pos < 0) return null;
  if (eje === EJE_EO && cross >= 18) pos += 1;
  return pos * 100;
}

export interface GpParse {
  input: string; parse_ok: boolean; sistema: string | null; canonico: string | null;
  calle: number | null; altura: number | null; cardinal: string | null;
  cardinal_explicito: boolean; bis: boolean; cuadra_entre: (number | string)[] | null;
  motivo_fallo: string | null;
}

export function parseGpAddress(input: string): GpParse {
  const out: GpParse = { input, parse_ok: false, sistema: null, canonico: null, calle: null, altura: null, cardinal: null, cardinal_explicito: false, bis: false, cuadra_entre: null, motivo_fallo: null };
  if (!input || typeof input !== "string") { out.motivo_fallo = "no_parseable"; return out; }
  let s = " " + input.toLowerCase().replace(/[.,;]/g, " ").replace(/\s+/g, " ") + " ";

  // GUARD: si NO es "calle N altura" (lote/manzana/barrio/avenida/ruta) → no forzar a calle → geocode viejo.
  if (/\b(lote|lt|manzana|mz|mzna|barrio|country|ruta|rn|rp|autopista|avenida|avda|av)\b/.test(s)) {
    out.motivo_fallo = "no_parseable"; return out;
  }

  let alturaMarked: number | null = null;
  const mNum = s.match(/\b(?:nro|numero|num|n[°º]?)\s*(\d+)/);
  if (mNum) { alturaMarked = parseInt(mNum[1]); s = s.replace(mNum[0], " "); }
  s = s.replace(/n[°º]/g, " ");

  out.bis = /\bbis\b/.test(s); s = s.replace(/\bbis\b/g, " ");

  let entre: number[] | null = null;
  const mE = s.match(/\bentre\s+(\d+)\s+y\s+(\d+)\b/);
  if (mE) { entre = [parseInt(mE[1]), parseInt(mE[2])].sort((a, b) => a - b); s = s.replace(mE[0], " "); }
  s = s.replace(/\b(entre|esquina|esq|casi|y|e)\b/g, " ");

  let cardinal: string | null = null;
  if (/\boeste\b/.test(s)) cardinal = "O"; else if (/\bnorte\b/.test(s)) cardinal = "N";
  else if (/\bsur\b/.test(s)) cardinal = "S"; else if (/\beste\b/.test(s)) cardinal = "E";
  s = s.replace(/\b(oeste|norte|sur|este)\b/g, " ").replace(/\b(calle|c)\b/g, " ");

  const nums = (s.match(/\d+/g) || []).map(Number);
  if (nums.length === 0 && alturaMarked == null) { out.motivo_fallo = "no_parseable"; return out; }
  const calle = nums[0]; if (calle == null) { out.motivo_fallo = "no_parseable"; return out; }
  out.calle = calle;
  let altura = alturaMarked != null ? alturaMarked : (nums.length >= 2 ? nums[1] : null);

  // AFUERAS (≥200): calle + altura directo
  if (calle >= AFUERAS_MIN) {
    out.sistema = "afueras";
    if (altura == null) { out.motivo_fallo = "falta_altura"; return out; }
    out.altura = altura; out.canonico = `calle ${calle} ${altura}${out.bis ? " (bis)" : ""}`; out.parse_ok = true; return out;
  }
  // CENTRO ALTO (100-199): ramas Norte(impar)/Oeste(par), calle + casa directo
  if (calle >= CENTRO_ALTO_MIN) {
    out.sistema = "centro";
    if (altura == null) { out.motivo_fallo = "falta_altura"; return out; }
    out.altura = altura;
    out.cardinal = (calle % 2 === 0) ? "O" : "N";
    if (cardinal) { out.cardinal = cardinal; out.cardinal_explicito = true; }
    const ct = out.cardinal_explicito ? ` ${CARD_WORD[out.cardinal]}` : "";
    out.canonico = `calle ${calle} ${altura}${ct}${out.bis ? " (bis)" : ""}`; out.parse_ok = true; return out;
  }
  // CENTRO BAJO (1-99): 4 cuadrantes con aritmética de ejes
  out.sistema = "centro";
  if (altura == null) {
    if (entre) { const b = crossesToBlock(calle, entre[0]); if (b == null) { out.motivo_fallo = "cuadra_inexistente"; return out; } altura = b; }
    else { out.motivo_fallo = "falta_altura"; return out; }
  }
  out.altura = altura;
  const cuadra = alturaToEntre(calle, altura);
  if (cuadra == null) { out.motivo_fallo = "cuadra_inexistente"; return out; }
  out.cuadra_entre = cuadra;
  const axisCards = (calle % 2 === 0) ? ["N", "S"] : ["O", "E"];
  if (cardinal) {
    if (!axisCards.includes(cardinal)) { out.motivo_fallo = "cardinal_imposible"; return out; }
    out.cardinal = cardinal; out.cardinal_explicito = true;
  } else { out.cardinal = (calle % 2 === 0) ? "S" : "E"; }
  const cardTxt = out.cardinal_explicito ? ` ${CARD_WORD[out.cardinal]}` : "";
  out.canonico = `calle ${calle} ${altura}${cardTxt}${out.bis ? " (bis)" : ""}`;
  out.parse_ok = true; return out;
}
