// shadow-geocode.js — FASE 2 · SHADOW MODE. READ-ONLY. NO toca el flujo productivo, NO escribe
// nada, NO geocodea (cero Google). Corre el parser sobre las direcciones REALES con coord confiable
// de la base (geocode_cache.found=true) y reporta: cobertura, FALSOS RECHAZOS (direcciones reales
// que el parser rechaza → donde el modelo es demasiado agresivo) y SPREAD §6 (variantes que
// normalizan al mismo canónico pero tienen coords dispersas → el bug que la capa arregla).
// Correr: node lib/shadow-geocode.js
const https = require('https');
const { parseGpAddress } = require('./gp-address-parser');

const HOST = 'yfdustfjfmifvgybwinr.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlmZHVzdGZqZm1pZnZneWJ3aW5yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzAyMzU3ODQsImV4cCI6MjA4NTgxMTc4NH0.YcLo7YXePi0_okJxtPuYLaMQI2-P4C8UxNzXnLfQoBY';

function get(path) {
  return new Promise((resolve, reject) => {
    https.get({ host: HOST, path, headers: { apikey: ANON, Authorization: 'Bearer ' + ANON } },
      (res) => { let d = ''; res.on('data', c => d += c); res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); })
      .on('error', reject);
  });
}
function haversine(a, b) {
  const R = 6371000, toR = x => x * Math.PI / 180;
  const dLat = toR(b[0] - a[0]), dLng = toR(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a[0])) * Math.cos(toR(b[0])) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(s)));
}

(async () => {
  const rows = await get('/rest/v1/geocode_cache?select=original_address,lat,lng,source&found=eq.true&limit=3000');
  const valid = rows.filter(r => r.lat != null && r.lng != null && r.original_address);
  console.log(`SHADOW MODE — corpus: ${valid.length} direcciones con coord confiable (geocode_cache.found=true)\n`);

  // (1) COBERTURA
  const cov = { ok: 0, cardinal_imposible: 0, cuadra_inexistente: 0, falta_altura: 0, no_parseable: 0 };
  const falsosRechazos = [];   // rechazadas por el parser PERO con coord real → modelo agresivo
  const byCanon = {};          // canónico → [{addr, lat, lng}]
  for (const r of valid) {
    const p = parseGpAddress(r.original_address);
    if (p.parse_ok) {
      cov.ok++;
      (byCanon[p.canonico] = byCanon[p.canonico] || []).push({ addr: r.original_address, lat: +r.lat, lng: +r.lng });
    } else {
      cov[p.motivo_fallo] = (cov[p.motivo_fallo] || 0) + 1;
      // falso rechazo "interesante": el parser entendió calle+altura pero rechazó por regla agresiva
      if (p.motivo_fallo === 'cardinal_imposible' || p.motivo_fallo === 'cuadra_inexistente') {
        falsosRechazos.push({ addr: r.original_address, motivo: p.motivo_fallo, calle: p.calle, altura: p.altura, cuadra: p.cuadra_entre });
      }
    }
  }
  const pct = n => (100 * n / valid.length).toFixed(1) + '%';
  console.log('── (1) COBERTURA ──');
  console.log(`  parse_ok           : ${cov.ok}  (${pct(cov.ok)})`);
  console.log(`  → cardinal_imposible: ${cov.cardinal_imposible}  (${pct(cov.cardinal_imposible)})`);
  console.log(`  → cuadra_inexistente: ${cov.cuadra_inexistente}  (${pct(cov.cuadra_inexistente)})`);
  console.log(`  → falta_altura      : ${cov.falta_altura}  (${pct(cov.falta_altura)})`);
  console.log(`  → no_parseable      : ${cov.no_parseable}  (${pct(cov.no_parseable)})`);

  // (2) FALSOS RECHAZOS (las peores: el parser rechaza algo que SÍ tiene coord real)
  console.log(`\n── (2) FALSOS RECHAZOS (parser rechaza, pero hay coord real) — ${falsosRechazos.length} casos ──`);
  console.log('   (= donde el modelo puede estar demasiado agresivo: hueco 8xx, a-secas-más-allá-de-SM, paridad)');
  for (const f of falsosRechazos.slice(0, 25)) {
    console.log(`   [${f.motivo}] "${f.addr.slice(0, 50)}" (calle ${f.calle}, altura ${f.altura})`);
  }
  if (falsosRechazos.length > 25) console.log(`   … y ${falsosRechazos.length - 25} más`);

  // (3) SPREAD §6 — variantes que normalizan al MISMO canónico pero coords dispersas
  console.log('\n── (3) SPREAD §6 (mismo canónico, coords reales dispersas = el bug que la capa arregla) ──');
  const spreads = [];
  for (const [canon, pts] of Object.entries(byCanon)) {
    if (pts.length < 2) continue;
    let maxD = 0, pair = null;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const d = haversine([pts[i].lat, pts[i].lng], [pts[j].lat, pts[j].lng]);
      if (d > maxD) { maxD = d; pair = [pts[i].addr, pts[j].addr]; }
    }
    spreads.push({ canon, n: pts.length, maxD, pair });
  }
  spreads.sort((a, b) => b.maxD - a.maxD);
  const c150 = spreads.filter(s => s.maxD > 150);
  const c500 = spreads.filter(s => s.maxD > 500);
  const dirsEnC500 = c500.reduce((a, s) => a + s.n, 0);
  console.log(`   grupos con ≥2 variantes: ${spreads.length} · spread >150m: ${c150.length} · spread >500m: ${c500.length} (${dirsEnC500} direcciones)`);
  console.log('   PEORES (distancia máxima entre variantes del mismo canónico):');
  for (const s of spreads.slice(0, 15)) {
    console.log(`   ${s.maxD}m · "${s.canon}" (${s.n} var) ej: "${s.pair[0].slice(0,26)}" vs "${s.pair[1].slice(0,26)}"`);
  }

  console.log('\n── RESUMEN ──');
  console.log(`  El parser resuelve el ${pct(cov.ok)} del corpus real. Los falsos rechazos (${falsosRechazos.length}) son`);
  console.log('  el primer lugar a mirar: si tienen coord real, el modelo (hueco 8xx / a-secas>SM) puede estar mal.');
  console.log(`  ${conflict.length} grupos con spread >150m = casos del bug §6 que la capa unifica al canonizar.`);
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
