# Components — Cadete OK (onboard.html)

No hay librería de componentes: son **clases CSS + markup repetido** en un único archivo (`onboard.html`). Abajo, cada primitiva con su CSS y el markup canónico tal cual se usa.

## Button primary — `.btn-primary`
```css
.btn-primary { background:var(--rojo); color:#fff; font-weight:700; border:none; border-radius:12px; padding:14px; width:100%; font-size:15px; transition:.15s; }
.btn-primary:active { transform:scale(.98); } .btn-primary:disabled { opacity:.45; }
```
```html
<button class="btn-primary" onclick="eqGo(1)">Continuar</button>
<!-- variante WhatsApp -->
<a class="btn-primary" style="display:block; text-decoration:none; box-sizing:border-box; background:#25D366">💬 Avisarle al encargado</a>
```

## Button ghost — `.btn-ghost`
```css
.btn-ghost { background:rgba(255,255,255,.06); color:#e5e5e5; border:1px solid rgba(255,255,255,.12); border-radius:12px; padding:12px; width:100%; font-weight:600; }
```
```html
<!-- Par de navegación estándar al pie de cada paso -->
<div style="display:flex; gap:10px; margin-top:14px">
  <button class="btn-ghost" style="flex:0 0 90px" onclick="eqGo(1)">Atrás</button>
  <button class="btn-primary" onclick="eqGo(3)">Listo, probar el GPS</button>
</div>
<!-- link-button débil -->
<button class="btn-ghost" style="margin-top:10px; border:none; background:transparent; color:#737373; font-size:12px">Repetir la prueba de GPS</button>
```

## Card — `.card`
```css
.card { background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.08); border-radius:18px; }
```
```html
<div class="card" style="padding:14px 16px; margin-bottom:12px">
  <div style="font-size:12px; font-weight:700; color:#a3a3a3; margin-bottom:4px">TU EQUIPO</div>
  ...
</div>
<!-- card de alerta (borde rojo) -->
<div class="card" style="padding:14px 16px;margin-bottom:10px;border-color:rgba(220,38,38,.5);background:rgba(220,38,38,.08)">
  <div style="font-weight:800;font-size:14px">⚡ El camino de verdad es LA APP</div>
  <div style="font-size:12.5px;color:#e5e5e5;margin-top:6px;line-height:1.5">…</div>
</div>
<!-- card de aviso ámbar -->
<div class="card" style="padding:14px 16px;border-color:rgba(245,158,11,.35)">
  <div style="font-weight:700;font-size:13px;color:#fbbf24;margin-bottom:6px">⚠️ Ojo con esto en tu equipo</div>
  <div style="font-size:12.5px;color:#e5e5e5;line-height:1.5;margin-bottom:6px">• …</div>
</div>
```

## Input + label — `.inp` / `.lbl`
```css
.inp { width:100%; background:rgba(255,255,255,.06); border:1px solid rgba(255,255,255,.14); border-radius:12px; padding:13px 14px; color:#fff; font-size:15px; box-sizing:border-box; }
.inp:focus { outline:none; border-color:var(--rojo); }
.lbl { font-size:12px; color:#a3a3a3; margin:0 0 5px 2px; font-weight:600; }
```
```html
<div><div class="lbl">Tu teléfono *</div><input id="cs-phone" class="inp" inputmode="tel" placeholder="Ej: 2302515656"><div style="font-size:11px;color:#737373;margin-top:4px">Sin 0 y sin 15 · igual te lo corregimos solos</div></div>
<select id="eq-staff" class="inp" style="appearance:auto"><option value="">Cargando lista…</option></select>
```

## Step dots (progreso) — `.step-dot`
```css
.step-dot { width:26px; height:4px; border-radius:2px; background:rgba(255,255,255,.15); transition:.3s; }
.step-dot.on { background:var(--rojo); }
```
```html
<div id="eq-steps" style="display:flex; gap:6px; padding:6px 18px 14px; justify-content:center">
  <div class="step-dot on" data-e="0"></div><div class="step-dot" data-e="1"></div><div class="step-dot" data-e="2"></div><div class="step-dot" data-e="3"></div><div class="step-dot" data-e="4"></div>
</div>
```

## Chip de estado — `.eq-chip.{ok|warn|bad|info}`
```css
.eq-chip { display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:600; padding:5px 11px; border-radius:9999px; }
.eq-chip.ok   { background:rgba(34,197,94,.14);  color:#4ade80; border:1px solid rgba(34,197,94,.3); }
.eq-chip.warn { background:rgba(245,158,11,.14); color:#fbbf24; border:1px solid rgba(245,158,11,.3); }
.eq-chip.bad  { background:rgba(239,68,68,.14);  color:#f87171; border:1px solid rgba(239,68,68,.3); }
.eq-chip.info { background:rgba(148,163,184,.12); color:#cbd5e1; border:1px solid rgba(148,163,184,.25); }
```
```html
<span class="eq-chip ok">✅ Ya estás dentro de la app</span>
<span class="eq-chip info">💻 Esto no parece un teléfono</span>
```

## Fila clave/valor — `.eq-row`
```html
<div class="eq-row"><span class="k">Sistema</span><span class="v">Android 13</span></div>
<div class="eq-row"><span class="k">Navegador</span><span class="v">Chrome/WebView 148</span></div>
```

## Mini-diagrama de ajuste (fila estilo "Ajustes" con toggle) — `.diagrama` + `.tgl`
```css
.diagrama { background:rgba(255,255,255,.05); border:1px solid rgba(255,255,255,.1); border-radius:12px; padding:11px 13px; display:flex; align-items:center; justify-content:space-between; gap:10px; margin:8px 0; }
.diagrama .dt { font-size:13px; font-weight:600; } .diagrama .ds { font-size:11px; color:#a3a3a3; margin-top:1px; }
.tgl { flex:0 0 auto; width:40px; height:22px; border-radius:11px; background:#3f3f46; position:relative; }
.tgl::after { content:''; position:absolute; top:2px; left:2px; width:18px; height:18px; border-radius:50%; background:#a1a1aa; }
.tgl.on { background:#22c55e; } .tgl.on::after { left:20px; background:#fff; }
```
```html
<div class="diagrama"><div><div class="dt">Ubicación precisa</div><div class="ds">Sin esto, la señal es aproximada</div></div><span class="tgl on"></span></div>
```

## Ruta de menú (camino exacto en el teléfono) — `.ruta`
```css
.ruta { font-size:12.5px; color:#cbd5e1; background:rgba(255,255,255,.05); border-radius:10px; padding:9px 12px; line-height:1.7; } .ruta b { color:#fff; }
```
```html
<div class="ruta">Ajustes → Ubicación → Permisos de aplicación → <b>Cadete OK</b> → elegí <b>"Permitir siempre"</b> y prendé <b>"Usar ubicación exacta"</b>.</div>
```

## Paso numerado — `.paso-num`
```css
.paso-num { flex:0 0 26px; width:26px; height:26px; border-radius:50%; background:rgba(220,38,38,.18); color:#f87171; font-size:13px; font-weight:800; display:flex; align-items:center; justify-content:center; }
```
```html
<div style="display:flex; gap:10px; align-items:flex-start; margin-bottom:8px"><div class="paso-num">1</div><div style="font-size:13px; line-height:1.5; padding-top:3px">Abrí <b>737-cadete.vercel.app</b> en <b>Safari</b>.</div></div>
```

## Paso de checklist (guía viva por marca, render JS de `renderPerms()`)
```html
<div class="card" style="padding:14px 16px;margin-bottom:8px;">
  <div style="display:flex;gap:10px;align-items:flex-start">
    <div style="flex-shrink:0;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;background:rgba(245,158,11,.25);color:#fbbf24">1</div>
    <div style="flex:1;min-width:0">
      <div style="font-weight:700;font-size:13.5px">Ubicación: "Permitir siempre" + exacta</div>
      <div class="ruta" style="margin-top:6px">Ajustes → Ubicación → …</div>
      <button style="margin-top:8px;padding:8px 14px;border-radius:10px;font-size:12.5px;font-weight:700;background:rgba(220,38,38,.85);color:#fff;border:none">Pedir permiso / probar</button>
    </div>
  </div>
</div>
<!-- paso hecho: opacity .55, badge verde ✓ (bg rgba(52,211,153,.25); color #34d399), texto "✓ Verificado: el permiso está dado" -->
<!-- progreso: <div style="font-size:12.5px;color:#fbbf24;font-weight:700">2 de 6 pasos listos</div> (verde #34d399 al completar) -->
```

## Pills de marca (selector)
```html
<button style="padding:6px 10px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--rojo);background:rgba(220,38,38,.25);color:#fff">Samsung</button>
<button style="padding:6px 10px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#fff">Motorola</button>
```

## Mascota (avatar circular) y festejo con glow
```html
<img src="/assets/brand/mascot-casco-v2.webp" alt="" style="width:110px;height:110px;object-fit:cover;border-radius:50%;margin:2px auto 8px;display:block">
<div style="position:relative; display:inline-block">
  <div style="position:absolute; inset:-30px; background:radial-gradient(circle, rgba(220,38,38,.30) 0%, transparent 62%); filter:blur(10px); pointer-events:none"></div>
  <div style="position:relative; width:96px; height:96px; background:#fff; border-radius:50%; display:flex; align-items:center; justify-content:center; overflow:hidden; box-shadow:0 12px 36px rgba(220,38,38,.35)">
    <img src="/assets/brand/mascot-casco-v2.webp" alt="" style="width:106%; height:106%; object-fit:cover">
  </div>
</div>
```

## Estado "buscando señal" (pulse)
```html
<div id="eq-test-live" style="text-align:center; padding:16px 0 4px">
  <div class="eq-pulse" style="font-size:34px">📡</div>
  <div style="font-size:13px; color:#a3a3a3; margin-top:6px">Buscando señal…</div>
</div>
```
