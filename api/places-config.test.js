// Arnés de la clave de Places del onboarding — Node puro. Correr: node api/places-config.test.js
// Cubre: (1) el endpoint lee SOLO PLACES_BROWSER_KEY (nunca la llave del servidor),
// (2) vacía → key '' + configured:false (el front avisa ruidoso), (3) onboard.html no trae
// claves pegadas ni referencias a GOOGLE_MAPS_KEY, y tiene el aviso visible + el fallback.
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.log('❌ ' + msg); } }

function call(env) {
  const saved = { PLACES_BROWSER_KEY: process.env.PLACES_BROWSER_KEY, GOOGLE_MAPS_KEY: process.env.GOOGLE_MAPS_KEY };
  for (const k of Object.keys(saved)) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  delete require.cache[require.resolve('./places-config')];
  const handler = require('./places-config');
  const out = { headers: {} };
  const res = {
    setHeader(k, v) { out.headers[k.toLowerCase()] = v; },
    status(c) { out.status = c; return this; },
    json(b) { out.body = b; return this; },
  };
  const origErr = console.error; console.error = () => {};
  try { handler({}, res); } finally { console.error = origErr; }
  for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  return out;
}

// (1)+(2) endpoint
let r = call({});
ok(r.status === 200 && r.body.key === '' && r.body.configured === false, 'sin env → {key:"", configured:false}');
r = call({ GOOGLE_MAPS_KEY: 'SERVER-KEY-NO-DEBE-SALIR' });
ok(r.body.key === '' && !JSON.stringify(r.body).includes('SERVER-KEY'), 'con SOLO GOOGLE_MAPS_KEY → NO la expone');
r = call({ PLACES_BROWSER_KEY: '  browser-key-test  ' });
ok(r.body.key === 'browser-key-test' && r.body.configured === true, 'PLACES_BROWSER_KEY → la devuelve (trim)');
ok(r.headers['cache-control'] === 'no-store', 'Cache-Control no-store (rotar la clave no queda cacheado)');
const apiSrc = fs.readFileSync(path.join(__dirname, 'places-config.js'), 'utf8').replace(/\/\/.*$/gm, '');
ok(!/GOOGLE_MAPS_KEY/.test(apiSrc), 'places-config.js no lee GOOGLE_MAPS_KEY en código');

// (3) onboard.html
const html = fs.readFileSync(path.join(__dirname, '..', 'onboard.html'), 'utf8');
ok(!/AIza[0-9A-Za-z_-]{20,}/.test(html), 'onboard.html sin claves de Google pegadas');
ok(!/GOOGLE_MAPS_KEY/.test(html), 'onboard.html no menciona GOOGLE_MAPS_KEY');
ok(html.includes("'/api/places-config'"), 'onboard lee la clave de /api/places-config');
ok(/id="n2-places-warn"/.test(html) && /id="p2-places-warn"/.test(html), 'aviso visible en n2 (vivo) y p2');
ok(/window\.gm_authFailure\s*=/.test(html), 'gm_authFailure cableado (clave rechazada → aviso)');
ok(/placesUnavailable\('PLACES_BROWSER_KEY vacía/.test(html), 'clave vacía → placesUnavailable (ruidoso)');
ok(/wirePlacesInput\(lib, 'n-addr'/.test(html), 'autocompletado cableado al alta de negocio (n-addr)');
ok(/a!==nState\._geoAddr/.test(html), 'pick de Places no se re-geocodifica encima al salir del campo');
ok(/function nGeocode\(/.test(html) && /onclick="nConfirmAddr\(\)"/.test(html), 'fallback manual (geocode + Confirmar) intacto');

console.log(`\n${pass}/${pass + fail} OK`);
process.exit(fail ? 1 : 0);
