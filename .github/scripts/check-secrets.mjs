#!/usr/bin/env node
// Chequeo de secretos sobre los archivos VERSIONADOS (git ls-files) del commit actual. Sin dependencias.
// Falla (exit 1) si encuentra un secreto. NUNCA imprime el valor: solo tipo + archivo:línea.
//
// ALLOWLIST EXPLÍCITA (públicos por diseño, no fallan):
//  - JWT de Supabase con "role":"anon" (anon key): va en el front a propósito; la seguridad la pone RLS.
//    Se decodifica el payload de cada JWT: si el role es "anon" se acepta; service_role (o cualquier otro) FALLA.
//  - sb_publishable_… (publishable key nueva de Supabase): pública por diseño. sb_secret_… FALLA.
//  - Public key de Mercado Pago (APP_USR-<uuid>): pública por diseño. Solo falla el ACCESS TOKEN
//    (APP_USR-<13+ dígitos>-<6 dígitos>-<32 hex>-<dígitos>, idem TEST-).
//  - Excepciones puntuales por archivo: .github/ci-allowlist.txt, líneas "secrets <ruta> # motivo".
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const RULES = [
  ['Supabase sb_secret key', /\bsb_secret_[A-Za-z0-9_-]{20,}/g],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ['OpenAI-style sk- key', /\bsk-(?:proj-|live-)?[A-Za-z0-9]{32,}/g],
  ['Stripe secret key', /\b[rs]k_live_[A-Za-z0-9]{20,}/g],
  ['Mercado Pago access token', /\b(?:APP_USR|TEST)-\d{13,}-\d{6}-[0-9a-f]{32}-\d{6,}/g],
  ['Google API key (AIza)', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['Twilio API key SID (SK…)', /\bSK[0-9a-f]{32}\b/g],
  ['Twilio auth token asignado', /TWILIO_AUTH_TOKEN["']?\s*[:=]\s*["']?[0-9a-f]{32}\b/g],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/g],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/g],
  // PEM: exige el encabezado al final de la línea (archivo .pem) o seguido de "\n" literal + base64 (clave
  // embebida en JSON); así no salta el código que solo QUITA el encabezado con un replace().
  ['Clave privada PEM', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----(?:\\n[A-Za-z0-9+/]{20,}|["'`]?,?\s*$)/g],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['Resend API key', /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/g],
  ['Cloudinary URL con secreto', /cloudinary:\/\/\d+:[A-Za-z0-9_-]{10,}@/g],
  ['Connection string con password', /postgres(?:ql)?:\/\/[^:\s"'`/]+:(?!\[|\$\{|<|password|PASSWORD|\*)[^@\s"'`]{6,}@/g],
  ['Telegram bot token', /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g],
];
const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
const BIN_EXT = /\.(png|jpe?g|gif|webp|ico|bmp|svgz|pdf|zip|gz|tgz|apk|aab|jar|keystore|jks|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|ogg|riv|glb|bin|exe|dll|so|class)$/i;

const allow = new Set();
try {
  for (const l of fs.readFileSync('.github/ci-allowlist.txt', 'utf8').split(/\r?\n/)) {
    const m = l.match(/^secrets\s+(\S+)/);
    if (m) allow.add(m[1]);
  }
} catch { /* sin allowlist */ }

const files = execFileSync('git', ['ls-files', '-z'], { maxBuffer: 1 << 28 }).toString().split('\0').filter(Boolean);
const hits = [];
let anonOk = 0, scanned = 0;
for (const f of files) {
  if (BIN_EXT.test(f) || allow.has(f)) continue;
  let buf;
  try { buf = fs.readFileSync(f); } catch { continue; }
  if (buf.subarray(0, 8000).includes(0)) continue; // binario
  scanned++;
  const lines = buf.toString('utf8').split('\n');
  lines.forEach((line, i) => {
    for (const [tipo, re] of RULES) {
      re.lastIndex = 0;
      if (re.test(line)) hits.push(`${f}:${i + 1}  ${tipo}`);
    }
    JWT.lastIndex = 0;
    for (const m of line.matchAll(JWT)) {
      let role = '?';
      try { role = JSON.parse(Buffer.from(m[0].split('.')[1], 'base64url').toString('utf8')).role || 'sin-role'; } catch { role = 'ilegible'; }
      if (role === 'anon') anonOk++;
      else hits.push(`${f}:${i + 1}  JWT con role=${role}`);
    }
  });
}
console.log(`Secretos: ${scanned} archivos de texto versionados revisados · ${anonOk} anon keys de Supabase aceptadas (allowlist documentada).`);
if (hits.length) {
  console.log(`\n${hits.length} hallazgo(s) (valor NO impreso):`);
  for (const h of hits) console.log('  ' + h);
  process.exit(1);
}
console.log('OK: sin secretos.');
