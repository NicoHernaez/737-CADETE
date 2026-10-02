const { chromium, devices } = require('C:/Users/Nico/6to-sentido/node_modules/playwright');
(async () => {
  const b = await chromium.launch(); const out = {};
  for (const [caso, body] of [['min_igual_195', '{"cadete":195}'], ['min_197', '{"cadete":197}'], ['sin_archivo', null]]) {
    const ctx = await b.newContext({ ...devices['Pixel 5'], serviceWorkers: 'block' }); const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(() => { try { localStorage.setItem('737cadete_session_v1', JSON.stringify({ id: '33333333-3333-4333-8333-333333333333', name: 'Prueba', phone: '2302111111', role: 'cadete', business_id: 'd162fbc2-7dfc-4afb-88d0-75c491876ca5', epoch: 1 })); ['cadete-push-dismissed','pwa-banner-dismissed','cadete-pwa-dismissed','cadete-apk-dismissed'].forEach(k => localStorage.setItem(k, String(Date.now()))); } catch (_) {} });
    await p.route('**/*.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await p.route('**/version-minima.json*', r => body ? r.fulfill({ status: 200, contentType: 'application/json', body }) : r.fulfill({ status: 404, body: '' }));
    await p.goto('http://127.0.0.1:5195/index.html?cb=' + Date.now(), { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(4500);
    const v = await p.evaluate(() => ({ overlay: !!document.getElementById('bloqueo-version'), texto: document.getElementById('bloqueo-version')?.innerText.replace(/\s+/g, ' ').slice(0, 120) || null, build: document.querySelector('meta[name="build-id"]').content }));
    if (caso === 'min_197') await p.screenshot({ path: 'videos/bloqueo-version.png' });
    out[caso] = { ...v, errores: errs.length };
    await ctx.close();
  }
  console.log(JSON.stringify(out, null, 1)); await b.close();
})();
