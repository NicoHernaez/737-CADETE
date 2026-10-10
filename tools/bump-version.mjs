// Propaga version.json (fuente única) a los literales que el navegador necesita sin build step:
//   index.html   <meta name="build-id" content="…-vNNN">  ← web
//   despacho.html <meta name="build-id" content="…-vNNN"> ← despacho
//   sw.js        const CACHE = '737-cadete-vNNN'          ← sw_cache
// Uso: node tools/bump-version.mjs            (propaga lo que dice version.json)
//      node tools/bump-version.mjs v207       (sube web/despacho/sw_cache a v207 en version.json y propaga)
// Después: node test-harness-manifiesto.mjs (falla si algo quedó distinto).
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (f) => path.join(ROOT, f);
const man = JSON.parse(fs.readFileSync(P('version.json'), 'utf8'));
const to = process.argv[2];
if (to) {
  if (!/^v\d+$/.test(to)) { console.error('versión inválida (esperado vNNN):', to); process.exit(2); }
  man.web = to; man.despacho = to; man.sw_cache = '737-cadete-' + to;
  fs.writeFileSync(P('version.json'), JSON.stringify(man, null, 2) + '\n');
}
function setMeta(file, v) {
  const src = fs.readFileSync(P(file), 'utf8');
  const re = /(<meta name="build-id" content="[^"]*?-)v\d+(">)/;
  if (!re.test(src)) throw new Error(file + ': no encontré <meta name="build-id" …-vNNN>');
  fs.writeFileSync(P(file), src.replace(re, '$1' + v + '$2'));
}
setMeta('index.html', man.web);
setMeta('despacho.html', man.despacho);
const sw = fs.readFileSync(P('sw.js'), 'utf8');
const swRe = /^const CACHE = '[^']*';/m;
if (!swRe.test(sw)) throw new Error('sw.js: no encontré const CACHE');
fs.writeFileSync(P('sw.js'), sw.replace(swRe, "const CACHE = '" + man.sw_cache + "';"));
console.log('propagado:', { web: man.web, despacho: man.despacho, sw_cache: man.sw_cache });
console.log('ojo: el prefijo descriptivo del build-id (fecha-obra) se edita a mano si cambia la obra.');
