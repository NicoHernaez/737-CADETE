#!/usr/bin/env node
// Chequeo de mojibake (UTF-8 leído como Windows-1252/Latin-1) en archivos de texto VERSIONADOS. Sin dependencias.
// Detecta: A-tilde mayúscula + byte de continuación (á é í ó ú ñ rotos), A-circunfleja + continuación (¿ ¡ ° nbsp
// rotos), a-circunfleja + euro (comillas y rayas rotas), eth + Y-diéresis (emoji roto), el carácter de reemplazo
// U+FFFD y archivos que no son UTF-8 válido. Binarios excluidos (extensión o byte NUL).
// Los patrones se escriben como U+XXXX (ASCII puro) para que este archivo no se detecte a sí mismo.
// Excepciones puntuales: .github/ci-allowlist.txt, líneas "mojibake <ruta> | <fragmento literal> # motivo":
// exime SOLO las líneas de ese archivo que contienen el fragmento (citas intencionales, p. ej. documentar un bug
// de mojibake). Sin "| fragmento" exime el archivo entero (evitarlo).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const U = (s) => new RegExp(s.replace(/U\+([0-9A-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
const PATTERNS = [
  ['A-tilde+cont (á é í ó ú ñ rotos)', U('U+00C3[U+0080-U+00BFU+0152U+0153U+0160U+0161U+0178U+017DU+017EU+0192U+02C6U+02DCU+2013U+2014U+2018-U+201EU+2020-U+2022U+2026U+2030U+2039U+203AU+20ACU+2122]')],
  ['A-circ+cont (¿ ¡ ° nbsp rotos)', U('U+00C2[U+0080-U+00BF]')],
  ['a-circ+euro (comillas/rayas rotas)', U('U+00E2U+20AC')],
  ['eth+Y-diaeresis (emoji roto)', U('U+00F0U+0178')],
  ['U+FFFD (reemplazo)', U('U+FFFD')],
];
const BIN_EXT = /\.(png|jpe?g|gif|webp|ico|bmp|svgz|pdf|zip|gz|tgz|apk|aab|jar|keystore|jks|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|ogg|riv|glb|bin|exe|dll|so|class)$/i;

const allowFile = new Set();
const allowFrag = [];
try {
  for (const l of fs.readFileSync('.github/ci-allowlist.txt', 'utf8').split(/\r?\n/)) {
    const m = l.match(/^mojibake\s+(\S+)(?:\s+\|\s+(.*?))?\s+#/);
    if (!m) continue;
    if (m[2]) allowFrag.push([m[1], m[2]]); else allowFile.add(m[1]);
  }
} catch { /* sin allowlist */ }
let exempted = 0;

const files = execFileSync('git', ['ls-files', '-z'], { maxBuffer: 1 << 28 }).toString().split('\0').filter(Boolean);
const dec = new TextDecoder('utf-8', { fatal: true });
const hits = [];
let scanned = 0;
for (const f of files) {
  if (BIN_EXT.test(f) || allowFile.has(f)) continue;
  let buf;
  try { buf = fs.readFileSync(f); } catch { continue; }
  if (buf.subarray(0, 8000).includes(0)) continue;
  scanned++;
  let text;
  try { text = dec.decode(buf); } catch { hits.push(`${f}  no es UTF-8 válido`); continue; }
  text.split('\n').forEach((line, i) => {
    if (allowFrag.some(([p, frag]) => p === f && line.includes(frag))) {
      if (PATTERNS.some(([, re]) => re.test(line))) exempted++;
      return;
    }
    for (const [tipo, re] of PATTERNS) {
      const m = line.match(re);
      if (m) {
        const at = m.index;
        const ctx = line.slice(Math.max(0, at - 25), at + 25).replace(/\s+/g, ' ').trim();
        hits.push(`${f}:${i + 1}  ${tipo}  …${ctx}…`);
      }
    }
  });
}
console.log(`Mojibake: ${scanned} archivos de texto versionados revisados · ${exempted} línea(s) eximidas por allowlist (citas intencionales).`);
if (hits.length) {
  console.log(`\n${hits.length} hallazgo(s):`);
  for (const h of hits) console.log('  ' + h);
  process.exit(1);
}
console.log('OK: sin mojibake.');
