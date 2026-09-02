# Layouts — Cadete OK (onboard.html)

Un solo shell: columna centrada de 480px sobre fondo `--bg`, header fino con wordmark + link, barra de progreso de puntos, y área scrolleable con padding 18px. Footer de una línea muy tenue.

## Shell "modo equipo" (alta de teléfono) — `#eq-wrap`
Archivo: `onboard.html` (líneas ~78–178)
```html
<div id="eq-wrap" class="wrap">
  <!-- Header -->
  <div style="padding:18px 18px 8px; display:flex; align-items:center; justify-content:space-between">
    <img src="/assets/brand/wordmark-v2-trans.png" alt="Cadete OK" style="height:24px;width:auto;display:block">
    <a href="/" class="applink" style="font-size:12px; color:#737373; text-decoration:none">Abrir la app →</a>
  </div>
  <!-- Progreso -->
  <div id="eq-steps" style="display:flex; gap:6px; padding:6px 18px 14px; justify-content:center">
    <div class="step-dot on" data-e="0"></div><div class="step-dot" data-e="1"></div>
    <div class="step-dot" data-e="2"></div><div class="step-dot" data-e="3"></div><div class="step-dot" data-e="4"></div>
  </div>
  <!-- Contenido (un <section> por paso, display:none salvo el activo) -->
  <div style="flex:1; padding:0 18px 28px; overflow-y:auto">
    <section id="e0">…</section>
    <section id="e1" style="display:none">…</section>
    …
  </div>
  <!-- Footer -->
  <div style="text-align:center; color:#3f3f46; font-size:11px; padding:0 0 14px">Cadete OK · alta de dispositivos</div>
</div>
```

## Shell "modo local" (alta de negocio / cadete solo) — `#local-wrap`
Mismo patrón; header con link "← Volver al login", dots `data-s="1..4"`.
```html
<div id="local-wrap" class="wrap">
  <div style="padding:18px 18px 8px; display:flex; align-items:center; justify-content:space-between">
    <img src="/assets/brand/wordmark-v2-trans.png" alt="Cadete OK" style="height:24px;width:auto;display:block">
    <a href="/" class="applink" style="font-size:12px; color:#737373; text-decoration:none">← Volver al login</a>
  </div>
  <div id="steps" style="display:flex; gap:6px; padding:6px 18px 14px; justify-content:center">
    <div class="step-dot on" data-s="1"></div><div class="step-dot" data-s="2"></div><div class="step-dot" data-s="3"></div><div class="step-dot" data-s="4"></div>
  </div>
  <div style="flex:1; padding:0 18px 28px; overflow-y:auto"> … secciones … </div>
</div>
```

## Modo se decide antes de pintar
```html
<script>
(function () {
  var q = window.location.search || '';
  var equipo = q.indexOf('equipo=1') !== -1 || q.indexOf('staff_id=') !== -1;
  document.documentElement.className += equipo ? ' modo-equipo' : ' modo-local';
})();
</script>
```
```css
#eq-wrap { display:none; }
.modo-equipo #eq-wrap { display:flex; }
.modo-equipo #local-wrap { display:none; }
```

## Patrón de paso (anatomía repetida en todas las secciones)
1. (opcional) mascota circular 110px centrada
2. `<h2>` 19–23px 800 (con número "2 · Permisos del GPS" en modo equipo)
3. `<p>` subtítulo 13–14px `#a3a3a3`
4. 1–3 `.card` con el contenido
5. hint rojo `#f87171` 12px (errores)
6. par Atrás (90px ghost) + acción primaria (flex 1) con `gap:10px; margin-top:14px`
