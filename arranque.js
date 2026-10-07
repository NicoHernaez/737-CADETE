// ============================================================
// arranque.js — capítulo "ARRANQUE" del onboarding del cadete (2-sep-2026, laudo Nico)
// ============================================================
// Tres pantallas interactivas que VENDEN antes de pedir permisos:
//   A · Así te llegan los pedidos  (copiás el chat en WhatsApp → pegás en Cadete OK → se arma solo · guardás y sumás)
//   B · Así te ordena los viajes   (la app propone el orden de 4 pedidos; arrastrás un renglón si querés otro)
//   C · Así cerrás el día          (cierre de turno mediodía/noche con las formas de pago en sus colores)
// Nace del prototipo interactivo probado el 2-sep (.superdesign/tmp/demo-interactiva-arranque-src.html).
// Lo consume onboard.html (modo equipo, paso "e1b", entre "la app" y "permisos").
//
// Contrato: window.CADETE_ARRANQUE.mount(rootEl, { baseFee, onDone, onSkip, onProgress })
//   - baseFee: tarifa base del TENANT (business_config.delivery_base_fee). Sin hardcode: si falta,
//     se usa 4000 con console.warn ruidoso (regla "precio base = una fuente").
//   - onDone(): terminó las 3 pantallas · onSkip(): tocó "Seguir después" · onProgress(evento, datos)
// ES5 a propósito (mismo criterio que el wizard de alta: WebViews viejos). Sin dependencias.
// Colores de las formas de pago = PAY_CATEGORIES de index.html (💵 #22c55e · 🔵 #38bdf8 · 🟣 #a78bfa · 📒 #f59e0b).
// ============================================================
(function (global) {
  'use strict';

  var CSS = ''
    + '.ar-scope{display:flex;flex-direction:column;gap:14px}'
    + '.ar-scope .ar-chips{display:flex;flex-wrap:wrap;gap:8px}'
    + '.ar-scope .ar-chip{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;padding:6px 10px;border-radius:9999px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#a3a3a3}'
    + '.ar-scope .ar-chip.on{border-color:rgba(220,38,38,.5);background:rgba(220,38,38,.1);color:#fff}'
    + '.ar-scope .ar-chip.ok{border-color:rgba(34,197,94,.3);background:rgba(34,197,94,.14);color:#4ade80}'
    + '.ar-scope .ar-sub{font-size:12px;color:#737373;margin-top:-6px}'
    + '.ar-scope .ar-guia{display:flex;align-items:flex-start;gap:14px}'
    + '.ar-scope .ar-av{width:64px;height:64px;border-radius:50%;background:#fff;overflow:hidden;flex:0 0 64px;display:flex;align-items:center;justify-content:center;transition:box-shadow .4s}'
    + '.ar-scope .ar-av img{width:106%;height:106%;object-fit:cover;display:block}'
    + '.ar-scope .ar-av.feliz{box-shadow:0 0 0 6px rgba(220,38,38,.18),0 10px 30px rgba(220,38,38,.35)}'
    + '.ar-scope .ar-globo{position:relative;margin-top:4px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:18px;padding:12px 14px;font-size:14px;line-height:1.35;flex:1;min-height:48px}'
    + '.ar-scope .ar-globo::before{content:"";position:absolute;left:-6px;top:20px;width:12px;height:12px;background:#0a0a0f;border-left:1px solid rgba(255,255,255,.08);border-bottom:1px solid rgba(255,255,255,.08);transform:rotate(45deg)}'
    + '.ar-scope h2{font-size:22px;font-weight:800;line-height:1.15;margin:0}'
    + '.ar-scope .ar-lbl{font-size:11px;font-weight:700;color:#a3a3a3;text-transform:uppercase;letter-spacing:.05em}'
    + '.ar-scope .ar-btn{display:block;width:100%;border:none;border-radius:12px;padding:14px;font-size:15px;font-weight:700;color:#fff;background:#dc2626;text-align:center;text-decoration:none;transition:transform .15s,opacity .2s;font-family:inherit;cursor:pointer;box-sizing:border-box}'
    + '.ar-scope .ar-btn:active{transform:scale(.98)}.ar-scope .ar-btn:disabled{opacity:.45;cursor:default}'
    + '.ar-scope .ar-btn small{display:block;font-size:12px;font-weight:400;opacity:.85;margin-top:2px}'
    + '.ar-scope .ar-ghost{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:#e5e5e5;font-weight:600}'
    + '.ar-scope .ar-oculto{display:none!important}'
    + '.ar-scope .ar-link{display:block;text-align:center;font-size:12px;color:#737373;text-decoration:none;padding:6px}'
    /* A · chat */
    + '.ar-scope .ar-bocas{display:grid;grid-template-columns:1fr 1fr;gap:8px}'
    + '.ar-scope .ar-boca{border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);border-radius:12px;padding:10px 8px;text-align:center;font-size:12.5px;color:#e5e5e5;cursor:pointer;font-family:inherit}'
    + '.ar-scope .ar-boca.on{border-color:rgba(220,38,38,.6);background:rgba(220,38,38,.12);color:#fff}'
    + '.ar-scope .ar-boca span{display:block;font-size:20px;margin-bottom:2px}'
    + '.ar-scope .ar-app{border-radius:16px;overflow:hidden;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.04)}'
    + '.ar-scope .ar-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;font-size:12px}'
    + '.ar-scope .ar-bar b{font-size:12.5px}'
    + '.ar-scope .ar-bar-wa{background:#1f2c34;color:#e9edef;border-bottom:1px solid rgba(37,211,102,.35)}'
    + '.ar-scope .ar-bar-wa span::before{content:"";display:inline-block;width:10px;height:10px;border-radius:50%;background:#25D366;margin-right:6px;vertical-align:-1px}'
    + '.ar-scope .ar-bar-ck{background:rgba(220,38,38,.16);color:#fff;border-bottom:1px solid rgba(220,38,38,.45)}'
    + '.ar-scope .ar-wa{background:#0b141a;padding:10px 12px 12px;display:flex;flex-direction:column;gap:8px;position:relative}'
    + '.ar-scope .ar-fila-wa{display:flex;align-items:flex-end;justify-content:space-between;gap:8px}'
    + '.ar-scope .ar-msg{flex:1;min-width:0;background:#202c33;color:#e9edef;border-radius:10px 10px 10px 2px;padding:8px 10px;font-size:13px;line-height:1.35;border:1px solid transparent;cursor:pointer;position:relative;transition:border-color .2s,background .2s;font-family:inherit;text-align:left}'
    + '.ar-scope .ar-msg:active,.ar-scope .ar-msg.sel{border-color:rgba(37,211,102,.7);background:#243640}'
    + '.ar-scope .ar-msg .ar-hora{display:block;font-size:10px;color:#8696a0;text-align:right;margin-top:2px}'
    + '.ar-scope .ar-msg .ar-tip{position:absolute;right:8px;top:-9px;font-size:10px;font-weight:700;background:#25D366;color:#062b17;padding:1px 7px;border-radius:999px;opacity:0;transform:translateY(4px);transition:.25s}'
    + '.ar-scope .ar-msg.sel .ar-tip{opacity:1;transform:none}'
    + '.ar-scope .ar-walogo{flex:0 0 28px;width:28px;height:28px;border-radius:50%;background:#25D366;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(37,211,102,.35)}'
    + '.ar-scope .ar-walogo svg{display:block}'
    + '.ar-scope .ar-menu{position:absolute;left:50%;transform:translateX(-50%);bottom:10px;background:#233138;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:6px;display:flex;gap:4px;box-shadow:0 12px 30px rgba(0,0,0,.6);z-index:5}'
    + '.ar-scope .ar-menu button{background:transparent;border:none;color:#e9edef;font-size:12.5px;font-family:inherit;padding:8px 10px;border-radius:8px;cursor:pointer}'
    + '.ar-scope .ar-menu button.copiar{background:rgba(37,211,102,.18);color:#7ef0a8;font-weight:700;box-shadow:0 0 0 2px rgba(37,211,102,.45)}'
    + '.ar-scope .ar-ck{padding:10px 12px 12px;display:flex;flex-direction:column;gap:10px}'
    + '.ar-scope .ar-pegar{border:1px dashed rgba(255,255,255,.25);border-radius:12px;padding:12px;min-height:58px;font-size:12.5px;color:#a3a3a3;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;cursor:pointer;transition:border-color .2s;box-sizing:border-box}'
    + '.ar-scope .ar-pegar-btn{display:inline-block;font-size:14px;font-weight:700;color:#fff;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:8px 18px;opacity:.5}'
    + '.ar-scope .ar-pegar.listo{border-color:rgba(37,211,102,.7)}.ar-scope .ar-pegar.listo .ar-pegar-btn{opacity:1;background:#dc2626;border-color:transparent}'
    + '.ar-scope .ar-pegar.texto{color:#e5e5e5;align-items:flex-start;text-align:left;line-height:1.4;cursor:default}'
    + '.ar-scope .ar-res{display:flex;flex-wrap:wrap;gap:6px;min-height:30px}'
    + '.ar-scope .ar-r{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;padding:6px 10px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);opacity:0;transform:translateY(6px);transition:.3s}'
    + '.ar-scope .ar-r.in{opacity:1;transform:none}.ar-scope .ar-r.falta{border-color:rgba(245,158,11,.5);color:#fbbf24}'
    + '.ar-scope .ar-flecha{text-align:center;color:#737373;font-size:12px;line-height:1}'
    + '.ar-scope .ar-pedido{border:1px solid rgba(34,197,94,.35);background:rgba(34,197,94,.08);border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:6px;transform:scale(.97);opacity:0;transition:.35s}'
    + '.ar-scope .ar-pedido.in{transform:none;opacity:1}.ar-scope .ar-pedido:empty{display:none}'
    + '.ar-scope .ar-fp{display:flex;justify-content:space-between;gap:10px;font-size:13.5px}.ar-scope .ar-fp span:last-child{font-weight:700;text-align:right}'
    + '.ar-scope .ar-cargado{display:flex;justify-content:space-between;gap:8px;font-size:13px;padding:6px 8px;border-radius:10px;background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.25)}'
    + '.ar-scope .ar-cargado span:last-child{color:#a3a3a3;white-space:nowrap}'
    + '.ar-scope textarea.ar-ta{width:100%;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:11px 12px;color:#fff;font-size:16px;font-family:inherit;resize:none;min-height:64px;box-sizing:border-box}'
    + '.ar-scope textarea.ar-ta::placeholder{color:#737373}'
    // editor inline (input/select con la misma clase): sin esto caían al fondo BLANCO del navegador con letra blanca heredada → ilegible
    + '.ar-scope input.ar-ta,.ar-scope select.ar-ta{width:100%;background:#1c1c24;border:1px solid rgba(255,255,255,.14);border-radius:12px;color:#fff;font-size:16px;font-family:inherit;box-sizing:border-box}'
    + '.ar-scope input.ar-ta::placeholder{color:#737373}'
    + '.ar-scope select.ar-ta option{background:#1c1c24;color:#fff}'
    + '.ar-scope .ar-foto{position:relative;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:7px;overflow:hidden;cursor:pointer}'
    + '.ar-scope .ar-foto i{display:block;height:6px;border-radius:3px;background:rgba(255,255,255,.14)}'
    + '.ar-scope .ar-foto .ar-scan{position:absolute;left:0;right:0;top:0;height:3px;background:#4ade80;box-shadow:0 0 12px #4ade80;opacity:0}'
    + '.ar-scope .ar-foto.escaneando .ar-scan{opacity:1;animation:ar-scan 1.3s linear 1}'
    + '@keyframes ar-scan{from{top:0}to{top:100%}}'
    + '.ar-scope .ar-enlace{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#fbbf24;background:rgba(255,255,255,.06);border:1px dashed rgba(245,158,11,.5);border-radius:8px;padding:8px 10px;word-break:break-all}'
    + '.ar-scope .ar-mini{font-size:12px;color:#a3a3a3;line-height:1.4}'
    /* B · ruta */
    + '.ar-scope .ar-mapa{position:relative;height:230px;border-radius:14px;overflow:hidden;background-color:#111118;border:1px solid rgba(255,255,255,.08);background-image:linear-gradient(rgba(255,255,255,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.06) 1px,transparent 1px);background-size:34px 34px}'
    + '.ar-scope .ar-mapa svg{position:absolute;left:0;top:0;width:100%;height:100%}'
    + '.ar-scope .ar-mapa .ar-calle{fill:rgba(255,255,255,.10)}'
    + '.ar-scope .ar-ruta{fill:none;stroke:rgba(255,255,255,.85);stroke-width:2.5;stroke-dasharray:6 6;stroke-linecap:round;stroke-linejoin:round}'
    + '.ar-scope .ar-pin{position:absolute;width:26px;height:26px;border-radius:50%;background:#fff;color:#111;font-weight:800;font-size:13px;display:flex;align-items:center;justify-content:center;border:2px solid #dc2626;box-shadow:0 4px 12px rgba(0,0,0,.5);transform:translate(-50%,-50%);transition:background .3s,transform .3s}'
    + '.ar-scope .ar-pin.hot{background:#fbbf24;transform:translate(-50%,-50%) scale(1.15)}'
    + '.ar-scope .ar-local{position:absolute;transform:translate(-50%,-50%)}'
    + '.ar-scope .ar-local .ar-punto{width:18px;height:18px;border-radius:50%;background:#dc2626;border:3px solid #fff;box-shadow:0 0 0 4px rgba(220,38,38,.25)}'
    + '.ar-scope .ar-local .ar-anillo{position:absolute;top:-12px;left:-12px;right:-12px;bottom:-12px;border-radius:50%;border:2px solid rgba(220,38,38,.6);animation:ar-anillo 1.6s ease-out infinite}'
    + '@keyframes ar-anillo{0%{transform:scale(.6);opacity:1}100%{transform:scale(1.5);opacity:0}}'
    + '.ar-scope .ar-local .ar-tag{position:absolute;left:24px;top:-4px;font-size:11px;font-weight:700;color:#fff;background:rgba(0,0,0,.55);padding:2px 7px;border-radius:999px;white-space:nowrap}'
    + '.ar-scope .ar-lista{display:flex;flex-direction:column;gap:6px;position:relative}'
    + '.ar-scope .ar-fila{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);font-size:13.5px;touch-action:none;user-select:none;-webkit-user-select:none;position:relative;box-sizing:border-box}'
    + '.ar-scope .ar-fila .ar-izq{display:flex;align-items:center;gap:10px;min-width:0}'
    + '.ar-scope .ar-fila .ar-dir{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ar-scope .ar-fila .ar-der{display:flex;align-items:center;gap:10px;flex:0 0 auto}'
    + '.ar-scope .ar-fila .ar-min{color:#4ade80;font-weight:600;font-variant-numeric:tabular-nums;min-width:44px;text-align:right}'
    + '.ar-scope .ar-fila .ar-agarre{color:#737373;font-size:18px;letter-spacing:-3px;line-height:1;padding:4px 6px;cursor:grab}'
    + '.ar-scope .ar-fila.arrastrando{position:fixed;z-index:50;background:#1b1b22;border-color:rgba(220,38,38,.7);box-shadow:0 14px 34px rgba(0,0,0,.65);transform:rotate(-1.5deg) scale(1.02);pointer-events:none}'
    + '.ar-scope .ar-fila.arrastrando .ar-agarre{color:#fff}'
    + '.ar-scope .ar-hueco{border:1px dashed rgba(220,38,38,.7);border-radius:12px;min-height:42px;display:flex;align-items:center;justify-content:center;font-size:12px;color:#a3a3a3;box-sizing:border-box}'
    + '.ar-scope .ar-num{flex:0 0 24px;width:24px;height:24px;border-radius:50%;background:rgba(220,38,38,.18);color:#f87171;font-size:12.5px;font-weight:800;display:flex;align-items:center;justify-content:center}'
    + '.ar-scope .ar-total{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12.5px;color:#a3a3a3;flex-wrap:wrap}'
    + '.ar-scope .ar-total b{color:#f5f5f5;font-variant-numeric:tabular-nums}.ar-scope .ar-total a{color:#a3a3a3}'
    + '.ar-scope .ar-cambio{font-weight:700}'
    /* C · cierre */
    + '.ar-scope .ar-turnos{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}'
    + '.ar-scope .ar-turno{font-size:12px;font-weight:600;padding:5px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#a3a3a3;cursor:pointer;font-family:inherit}'
    + '.ar-scope .ar-turno.on{border-color:rgba(220,38,38,.5);background:rgba(220,38,38,.12);color:#fff}'
    + '.ar-scope .ar-row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:14px}'
    + '.ar-scope .ar-row:last-child{border-bottom:none}.ar-scope .ar-row .k{color:#a3a3a3;font-size:13px}.ar-scope .ar-row .v{font-weight:600;text-align:right;font-variant-numeric:tabular-nums}'
    + '.ar-scope .ar-balance{margin-top:12px;border-radius:12px;padding:14px;display:flex;align-items:center;justify-content:space-between;gap:12px;background:rgba(34,197,94,.10);border:1px solid rgba(34,197,94,.3)}'
    + '.ar-scope .ar-balance .ar-monto{font-size:26px;font-weight:800;color:#4ade80;line-height:1}'
    + '.ar-scope .ar-ejemplo{position:absolute;top:10px;right:12px;font-size:10px;font-weight:700;letter-spacing:.06em;color:#fbbf24;border:1px solid rgba(245,158,11,.5);border-radius:999px;padding:2px 8px}'
    + '@media (prefers-reduced-motion:reduce){.ar-scope .ar-local .ar-anillo,.ar-scope .ar-foto.escaneando .ar-scan{animation:none}.ar-scope .ar-r,.ar-scope .ar-pedido,.ar-scope .ar-pin{transition:none}}';

  var MASCOT = '/assets/brand/mascot-casco-v2.webp';
  var WA_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="#fff" d="M12 2.2A9.8 9.8 0 0 0 3.6 17l-1.4 5 5.1-1.3A9.8 9.8 0 1 0 12 2.2zm0 17.9a8.1 8.1 0 0 1-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.1 8.1 0 1 1 12 20.1zm4.5-6c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 12 12 0 0 0 4.6 4c1.7.7 2.1.6 2.7.5a2.4 2.4 0 0 0 1.6-1.1 2 2 0 0 0 .1-1.1c0-.1-.2-.2-.4-.2z"/></svg>';
  var PAY = { // espejo de PAY_CATEGORIES (index.html) — mismos colores e íconos
    efectivo: { label: 'Efectivo', icon: '💵', color: '#22c55e' },
    mercadopago: { label: 'MercadoPago', icon: '🔵', color: '#38bdf8' },
    transferencia: { label: 'Transferencia', icon: '🟣', color: '#a78bfa' },
    cta_cte: { label: 'Cta. Corriente', icon: '📒', color: '#f59e0b' }
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return '$' + Math.round(n).toLocaleString('es-AR'); }
  // CSS compartido (.ar-scope): lo usan el arranque y el capítulo de permisos (permisos.js) → se inyecta una vez.
  function injectCSS() { if (!document.getElementById('ar-css')) { var st = document.createElement('style'); st.id = 'ar-css'; st.textContent = CSS; document.head.appendChild(st); } }
  function reduceMotion() { try { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } }

  // ── Intérprete simple del texto de un pedido (dirección · monto · pago) ─────
  // Solo para la DEMO: en la app real esto lo hace el intake (edge merchant-intake).
  function parsear(t) {
    var s = ' ' + String(t || '').replace(/\s+/g, ' ').trim() + ' ';
    // Dirección PRIMERO y se saca del texto antes de buscar el monto: "Belgrano 1200, efectivo" no es $1.200.
    var dir = null, d = s.match(/\b(calle\s+\d+\s+(?:n(?:ro|°|º)?\.?\s*)?\d+)/i) || s.match(/\b((?:av\.?|avenida\s+)?[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?\s+\d{2,5})\b/);
    if (d) dir = d[1].replace(/\s+/g, ' ');
    var sinDir = d ? s.replace(d[0], ' ') : s;
    var monto = null, m = s.match(/\$\s?([\d.]+)/) || sinDir.match(/\b(\d{1,3}(?:\.\d{3})+|\d{4,6})\b\s*(?:pesos|mangos)?/i);
    if (m) monto = parseInt(m[1].replace(/\./g, ''), 10);
    var pago = null;
    if (/efectivo|cash|billete/i.test(s)) pago = 'efectivo';
    else if (/transfer|cbu|alias/i.test(s)) pago = 'transferencia';
    else if (/mercado ?pago|\bmp\b|qr/i.test(s)) pago = 'mercadopago';
    else if (/cta\.? ?cte|cuenta corriente|fiado/i.test(s)) pago = 'cta_cte';
    return { dir: dir, monto: monto, pago: pago };
  }

  function mount(root, opts) {
    opts = opts || {};
    var baseFee = parseInt(opts.baseFee, 10);
    if (!baseFee || baseFee <= 0) {
      console.warn('[arranque] baseFee ausente (business_config.delivery_base_fee) → demo con $4.000 de fallback');
      baseFee = 4000;
    }
    var reduce = reduceMotion();
    var progreso = function (ev, data) { try { if (opts.onProgress) opts.onProgress(ev, data || {}); } catch (_) {} };
    var hecho = { pedido: false, ruta: false };
    var mem = {};
    try { mem = JSON.parse(localStorage.getItem('onboard_arranque_v1') || '{}'); } catch (_) {}
    function guardarMem() { try { localStorage.setItem('onboard_arranque_v1', JSON.stringify({ pedido: hecho.pedido, ruta: hecho.ruta, done: !!mem.done, at: new Date().toISOString() })); } catch (_) {} }

    injectCSS();
    // Zonas del TENANT (delivery_zones: nombre · radio · recargo). Sin hardcode: si faltan, ejemplo genérico con warn.
    var zonas = (opts.zones || []).filter(function (z) { return z && z.radius > 0; }).sort(function (a, b) { return a.radius - b.radius; }).slice(0, 5);
    if (!zonas.length) {
      console.warn('[arranque] zonas del negocio ausentes (delivery_zones) → plano de ejemplo genérico');
      zonas = [{ name: 'Zona 1', radius: 1500, surcharge: 0 }, { name: 'Zona 2', radius: 2200, surcharge: 500 }, { name: 'Zona 3', radius: 2800, surcharge: 1000 }];
    }
    var zExtra = zonas.filter(function (z) { return z.surcharge > 0; });
    var EJ = {}; // se completa más abajo, a partir del mapa único

    // Secuencia de pantallas (por defecto las 4). El camino "cadete solo" monta [a,b] y después [c] (cs2 "Así cobrás"
    // hace de plano configurable entre medio). Los ids del DOM son por instancia (prefijo) para poder montar dos veces.
    var SEQ = (opts.pantallas && opts.pantallas.length) ? opts.pantallas : ['a', 'b', 'd', 'c'];
    function siguiente(p) { var i = SEQ.indexOf(p); return i >= 0 && i + 1 < SEQ.length ? SEQ[i + 1] : null; }
    var CHIP = { a: '📥 Te llegan', b: '🗺️ Te ordena', d: '📏 Cobrás', c: '💰 Cerrás el día' };
    var PFX = opts.prefijo || 'ar';
    if (!root.id) root.id = PFX + '-root';   // el contenedor conserva su id si ya tiene uno (onboard lo busca por id al remontar)
    root.className = (root.className ? root.className + ' ' : '') + 'ar-scope';
    root.innerHTML = ''
      + '<div class="ar-chips">' + SEQ.map(function (k, i) { return '<span class="ar-chip' + (i === 0 ? ' on' : '') + '" data-c="' + k + '">' + CHIP[k] + '</span>'; }).join('') + '</div>'
      + '<div class="ar-sub" id="ar-sub">Arranque · probalo con el dedo</div>'
      + '<div class="ar-guia"><div class="ar-av" id="ar-av"><img src="' + MASCOT + '" alt=""></div><div class="ar-globo" id="ar-globo"></div></div>'
      + '<div id="ar-a"></div><div id="ar-b" class="ar-oculto"></div><div id="ar-d" class="ar-oculto"></div><div id="ar-c" class="ar-oculto"></div>';

    // Los ids internos siguen siendo "ar-…" (el prefijo solo distingue el root); se buscan DENTRO del root, así dos
    // instancias no se pisan mientras no estén visibles a la vez.
    var $ = function (id) { return root.querySelector('#' + id); };
    function globo(t, feliz) { $('ar-globo').textContent = t; $('ar-av').className = 'ar-av' + (feliz ? ' feliz' : ''); }
    function chip(c, estado) { var el = root.querySelector('.ar-chip[data-c="' + c + '"]'); if (el) el.className = 'ar-chip' + (estado ? ' ' + estado : ''); }
    function terminar() { mem.done = true; guardarMem(); progreso('done', { pedido: hecho.pedido, ruta: hecho.ruta }); if (opts.onDone) opts.onDone(); }
    function avanzar(p) { var n = siguiente(p); if (n) ir(n); else terminar(); }

    /* ═════════════ A · Así te llegan los pedidos ═════════════ */
    // 2-sep (laudo Nico): el pedido que sale COMPLETO se guarda solo (sin botón "Guardar"); en la lista hay
    // Editar / Quitar por si algo salió mal. Si falta un dato, se abre el editor con lo que falta en ámbar.
    // Y se encuadra como PRÁCTICA: nada de lo que hace acá se manda a ningún lado.
    function renderA() {
      $('ar-a').innerHTML = ''
        + '<div style="display:flex;flex-direction:column;gap:12px">'
        + '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="flex:1;min-width:0">Así te llegan los pedidos</h2><span class="ar-ejemplo" style="position:static">PRÁCTICA · nada se manda</span></div>'
        + '<div style="font-size:15px;color:#f5f5f5">Tenés <b>3 maneras</b> de subir los pedidos.</div>'
        + '<div class="ar-bocas"><button type="button" class="ar-boca on" data-boca="chat"><span>📋</span>Pegás el chat</button><button type="button" class="ar-boca" data-boca="foto"><span>📷</span>Foto al papel</button></div>'
        + '<div id="ar-boca-chat" style="display:flex;flex-direction:column;gap:10px">'
        +   '<div class="ar-app"><div class="ar-bar ar-bar-wa"><span>WhatsApp</span><b>Pizzería del Centro</b></div>'
        +   '<div class="ar-lbl" style="padding:10px 12px 0">1 · Mantené apretado el mensaje y elegí Copiar</div>'
        +   '<div class="ar-wa">'
        +     '<div class="ar-fila-wa"><button type="button" class="ar-msg" data-txt="Hola! 2 docenas de empanadas para Calle 25 nro 648, son $12.000, paga en efectivo"><span class="ar-tip" aria-hidden="true">Copiado ✓</span>Hola! 2 docenas de empanadas para Calle 25 nro 648, son $12.000, paga en efectivo<span class="ar-hora">21:14</span></button><span class="ar-walogo" aria-hidden="true">' + WA_SVG + '</span></div>'
        +     '<div class="ar-fila-wa"><button type="button" class="ar-msg" data-txt="Otro: pizza grande y gaseosa, San Martín 456, $9.500 por transferencia"><span class="ar-tip" aria-hidden="true">Copiado ✓</span>Otro: pizza grande y gaseosa, San Martín 456, $9.500 por transferencia<span class="ar-hora">21:16</span></button><span class="ar-walogo" aria-hidden="true">' + WA_SVG + '</span></div>'
        +     '<div class="ar-menu ar-oculto" id="ar-menu" role="menu"><button type="button" role="menuitem" data-op="responder">↩︎ Responder</button><button type="button" role="menuitem" data-op="copiar" class="copiar">📋 Copiar</button><button type="button" role="menuitem" data-op="reenviar">↪︎ Reenviar</button></div>'
        +   '</div></div>'
        +   '<div class="ar-flecha" style="font-size:13px">↓ volvés a Cadete OK ↓</div>'
        +   '<div class="ar-app"><div class="ar-bar ar-bar-ck"><span>🛵 Cadete OK</span><b>Pedido nuevo</b></div><div class="ar-ck">'
        +     '<div class="ar-lbl">2 · Tocá Pegar</div>'
        +     '<div class="ar-pegar" id="ar-pegar"></div>'
        +     '<div class="ar-flecha">↓</div><div class="ar-res" id="ar-res"></div><div class="ar-pedido" id="ar-pedido"></div><div id="ar-editor"></div>'
        +     '<div class="card ar-oculto" id="ar-cargados" style="display:flex;flex-direction:column;gap:6px;padding:12px 14px"><div class="ar-lbl">Pedidos cargados hoy · <span id="ar-cargados-n">0</span></div><div id="ar-cargados-lista" style="display:flex;flex-direction:column;gap:6px"></div><div class="ar-mini" id="ar-cargados-hint"></div></div>'
        +     '<div class="ar-lbl" style="margin-top:2px">O escribí como te lo mandan a vos</div>'
        +     '<textarea class="ar-ta" id="ar-propio" rows="2" placeholder="Ej: 3 lomitos a Belgrano 1200, $15.000, efectivo"></textarea>'
        +     '<button type="button" class="ar-btn ar-ghost" id="ar-propio-btn">Armar el pedido</button>'
        +   '</div></div>'
        + '</div>'
        + '<div id="ar-boca-foto" class="ar-oculto" style="display:flex;flex-direction:column;gap:10px">'
        +   '<div class="card" style="padding:14px 16px;display:flex;flex-direction:column;gap:10px"><div class="ar-lbl">Le sacás una foto al papel</div>'
        +   '<div class="ar-foto" id="ar-foto" role="button" tabindex="0" aria-label="Sacar la foto de ejemplo"><div class="ar-scan"></div><div style="font-size:12px;color:#a3a3a3">🧾 Ticket · Pizzería del Centro</div><i style="width:70%"></i><i style="width:90%"></i><i style="width:55%"></i><i style="width:40%"></i><div style="font-size:12px;color:#fbbf24;margin-top:2px" id="ar-foto-hint">📷 Tocá para sacar la foto</div></div>'
        +   '<div class="ar-flecha">↓</div><div class="ar-res" id="ar-res-foto"></div><div class="ar-pedido" id="ar-pedido-foto"></div>'
        +   '<div class="ar-mini">Sirve hasta con letra fea. Si algo no se lee, te lo marca en amarillo y lo corregís vos.</div></div>'
        + '</div>'
        + '<div class="card" style="padding:14px 16px;display:flex;flex-direction:column;gap:8px;border-color:rgba(245,158,11,.35)"><div style="font-weight:700;font-size:14px">🔗 Tu enlace, una sola vez</div><div class="ar-enlace">' + esc(opts.enlace || 'app.cadeteok.com/envio-para-vos') + '</div><div class="ar-mini" style="color:#e5e5e5">Se lo mandás al negocio <b>una vez</b> y cada pedido te entra solo, ya armado. Es lo único que tenés que hacer.</div></div>'
        + '<button type="button" class="ar-btn" id="ar-btn-a" disabled>Dale, sigamos<small>Armá un pedido primero, es un toque</small></button>'
        + '<a href="#" class="ar-link" id="ar-skip-a">Seguir después</a>'
        + '</div>';

      var copiado = null, elegido = null, cargados = [];
      var msgs = root.querySelectorAll('.ar-msg');
      function resetPegar(hint) {
        var p = $('ar-pegar'); p.className = 'ar-pegar' + (copiado ? ' listo' : '');
        p.innerHTML = '<span class="ar-pegar-btn">📋 Pegar</span><span id="ar-pegar-hint">' + esc(hint || (copiado ? 'Copiado de WhatsApp. Tocá Pegar.' : 'Primero copiá un mensaje en WhatsApp')) + '</span>';
      }
      resetPegar();
      function habilitarSeguir() { var b = $('ar-btn-a'); b.disabled = false; b.innerHTML = 'Dale, sigamos<small>Ahora mirá cómo te ordena los viajes</small>'; }
      function limpiarZona() { $('ar-res').innerHTML = ''; $('ar-pedido').className = 'ar-pedido'; $('ar-pedido').innerHTML = ''; $('ar-editor').innerHTML = ''; }

      // Lista de pedidos cargados con Editar / Quitar (deshacer > confirmar)
      function pintarLista() {
        $('ar-cargados-lista').innerHTML = cargados.map(function (c, i) {
          // Mismo formato con el que se ARMA el pedido (laudo Nico: "dejalo como lo carga, es más claro") + Editar / Eliminar al lado.
          return '<div class="ar-pedido in" style="transform:none;opacity:1">'
            + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><div class="ar-lbl" style="color:#4ade80">Pedido ' + (i + 1) + '</div>'
            + '<span style="display:flex;gap:6px;flex:0 0 auto">'
            + '<button type="button" class="ar-edit" data-i="' + i + '" style="background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);color:#fff;border-radius:8px;padding:5px 9px;font-size:12px;font-family:inherit;cursor:pointer">✏️ Editar</button>'
            + '<button type="button" class="ar-quitar" data-i="' + i + '" style="background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.35);color:#f87171;border-radius:8px;padding:5px 9px;font-size:12px;font-family:inherit;cursor:pointer">🗑 Eliminar</button></span></div>'
            + '<div class="ar-fp"><span>📍 Entregar en</span><span>' + esc(c.dir) + '</span></div>'
            + '<div class="ar-fp"><span>💰 Cobrar</span><span>' + fmt(c.monto) + ' · ' + esc(PAY[c.pago].label) + '</span></div>'
            + '<div class="ar-fp"><span>🛵 Viaje</span><span>' + fmt(baseFee) + ' base</span></div></div>';
        }).join('');
        $('ar-cargados-n').textContent = cargados.length; $('ar-cargados').classList.toggle('ar-oculto', cargados.length === 0);
        $('ar-cargados-hint').textContent = cargados.length >= 2 ? 'Cuando tengas todos, la app te los ordena en un toque. Seguí cuando quieras.' : 'Si algo salió mal: Editar lo corrige, Eliminar lo saca. Sumá otro: copiá el segundo mensaje y pegalo.';
        Array.prototype.forEach.call(root.querySelectorAll('.ar-quitar'), function (b) { b.addEventListener('click', function () { var i = +b.getAttribute('data-i'); cargados.splice(i, 1); pintarLista(); progreso('pedido_quitado'); globo('Eliminado. Si fue sin querer, pegalo de nuevo.', false); }); });
        Array.prototype.forEach.call(root.querySelectorAll('.ar-edit'), function (b) { b.addEventListener('click', function () { var i = +b.getAttribute('data-i'); editor(cargados[i], function (r) { cargados[i] = r; pintarLista(); globo('Corregido.', true); }, 'Corregí lo que haga falta'); }); });
      }
      function agregar(r, fuente) {
        cargados.push(r); pintarLista(); limpiarZona();
        copiado = null; Array.prototype.forEach.call(msgs, function (x) { x.classList.remove('sel'); });
        resetPegar('Guardado ✓ Copiá el siguiente mensaje en WhatsApp y pegalo acá');
        hecho.pedido = true; guardarMem(); progreso('pedido_guardado', { n: cargados.length, fuente: fuente });
        globo(cargados.length >= 2 ? 'Dos pedidos cargados. Así de simple se arma la noche.' : 'Eso. Diez segundos y ya quedó guardado, sin tipear nada. Sumá otro.', true);
        habilitarSeguir();
        var s = root.querySelector('.ar-msg:not(.sel)'); if (s && s.scrollIntoView) s.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      }
      // Editor inline (3 campos): completa lo que falta o corrige un pedido cargado
      function editor(r, onOk, titulo) {
        var opciones = ['efectivo', 'mercadopago', 'transferencia', 'cta_cte'].map(function (k) { return '<option value="' + k + '"' + (r.pago === k ? ' selected' : '') + '>' + PAY[k].icon + ' ' + PAY[k].label + '</option>'; }).join('');
        var falta = function (v) { return v ? '' : 'border-color:rgba(245,158,11,.7);'; };
        $('ar-editor').innerHTML = '<div class="card" style="padding:12px 14px;display:flex;flex-direction:column;gap:8px;border-color:rgba(245,158,11,.35)">'
          + '<div class="ar-lbl">' + esc(titulo || 'Completá lo que falta') + '</div>'
          + '<input class="ar-ta" id="ar-ed-dir" style="min-height:0;padding:9px 12px;' + falta(r.dir) + '" placeholder="Dirección · ej. Calle 25 nro 648" value="' + esc(r.dir || '') + '">'
          + '<input class="ar-ta" id="ar-ed-monto" inputmode="numeric" style="min-height:0;padding:9px 12px;' + falta(r.monto != null) + '" placeholder="Monto · ej. 12000" value="' + (r.monto != null ? r.monto : '') + '">'
          + '<select class="ar-ta" id="ar-ed-pago" style="min-height:0;padding:9px 12px;' + falta(r.pago) + '"><option value=""' + (r.pago ? '' : ' selected') + '>¿Cómo paga?</option>' + opciones + '</select>'
          + '<div style="display:flex;gap:8px"><button type="button" class="ar-btn" id="ar-ed-ok" style="padding:10px">Listo ✓</button><button type="button" class="ar-btn ar-ghost" id="ar-ed-no" style="padding:10px;flex:0 0 90px">Cancelar</button></div></div>';
        $('ar-ed-no').addEventListener('click', function () { $('ar-editor').innerHTML = ''; });
        $('ar-ed-ok').addEventListener('click', function () {
          var dir = $('ar-ed-dir').value.trim(), monto = parseInt(String($('ar-ed-monto').value).replace(/\D/g, ''), 10), pago = $('ar-ed-pago').value;
          if (!dir || !(monto > 0) || !pago) { globo('Falta algo: dirección, monto y cómo paga. Lo marcado en ámbar.', false); editor({ dir: dir, monto: monto > 0 ? monto : null, pago: pago || null }, onOk, titulo); return; }
          $('ar-editor').innerHTML = ''; onOk({ dir: dir, monto: monto, pago: pago });
        });
        var f = $('ar-editor').querySelector('input, select'); if (f) f.focus();
      }
      function mostrarResultado(resId, pedId, r, fuente, guardable) {
        var res = $(resId), ped = $(pedId); res.innerHTML = ''; ped.className = 'ar-pedido'; ped.innerHTML = ''; if (guardable) $('ar-editor').innerHTML = '';
        var items = [
          { ok: !!r.dir, txt: r.dir ? '📍 ' + r.dir : '📍 Dirección: ¿cuál es?' },
          { ok: r.monto != null, txt: r.monto != null ? fmt(r.monto) : '$ Monto: ¿cuánto?' },
          { ok: !!r.pago, txt: r.pago ? PAY[r.pago].icon + ' ' + PAY[r.pago].label : '💳 Pago: ¿cómo paga?' }
        ];
        items.forEach(function (it, i) {
          var el = document.createElement('span'); el.className = 'ar-r' + (it.ok ? '' : ' falta'); el.textContent = it.txt; res.appendChild(el);
          setTimeout(function () { el.className += ' in'; }, reduce ? 0 : 180 * (i + 1));
        });
        var faltan = items.filter(function (x) { return !x.ok; }).length;
        setTimeout(function () {
          if (faltan === 0) {
            ped.innerHTML = '<div class="ar-lbl" style="color:#4ade80">Pedido armado · ' + esc(fuente) + '</div>'
              + '<div class="ar-fp"><span>📍 Entregar en</span><span>' + esc(r.dir) + '</span></div>'
              + '<div class="ar-fp"><span>💰 Cobrar</span><span>' + fmt(r.monto) + ' · ' + esc(PAY[r.pago].label) + '</span></div>'
              + '<div class="ar-fp"><span>🛵 Viaje</span><span>' + fmt(baseFee) + ' base</span></div>';
            ped.className = 'ar-pedido in';
            progreso('pedido_armado', { fuente: fuente });
            if (guardable) setTimeout(function () { agregar(r, fuente); }, reduce ? 0 : 900);
            else { hecho.pedido = true; guardarMem(); globo('Eso. Diez segundos y ya está cargado. Sin tipear nada.', true); habilitarSeguir(); }
          } else {
            ped.innerHTML = '<div style="font-size:13px;color:#fbbf24">' + (faltan === 1 ? 'Falta un dato' : 'Faltan ' + faltan + ' datos') + ': lo completás acá abajo y listo. Nunca se traba.</div>';
            ped.className = 'ar-pedido in';
            globo('Casi. Lo que no se entiende te lo pide, no lo inventa.', false);
            if (guardable) editor(r, function (ok) { agregar(ok, fuente + ' (completado)'); });
          }
        }, reduce ? 0 : 750);
      }
      // 1 · WhatsApp: tocar = mantener apretado → menú → Copiar
      Array.prototype.forEach.call(msgs, function (b) {
        b.addEventListener('click', function () {
          Array.prototype.forEach.call(msgs, function (x) { x.classList.remove('sel'); });
          elegido = b; $('ar-menu').classList.remove('ar-oculto');
          globo('Como en WhatsApp: se abre el menú del mensaje. Tocá Copiar.', false);
        });
      });
      $('ar-menu').addEventListener('click', function (e) {
        var op = e.target.closest ? e.target.closest('button') : null; if (!op) return;
        $('ar-menu').classList.add('ar-oculto');
        if (op.getAttribute('data-op') !== 'copiar') { globo('Ese no: queremos Copiar, así lo traés a Cadete OK.', false); return; }
        elegido.classList.add('sel'); copiado = elegido.getAttribute('data-txt');
        resetPegar('Copiado ✓ Ahora volvé a Cadete OK y tocá Pegar');
        globo('Copiado. Ahora bajá a Cadete OK y tocá Pegar.', false);
      });
      // 2 · Cadete OK: pegar (el texto "se escribe solo") → se arma → se guarda solo
      $('ar-pegar').addEventListener('click', function () {
        if (!copiado) { globo('Primero copiá un mensaje en WhatsApp: mantené apretado y elegí Copiar.', false); return; }
        var p = $('ar-pegar'); p.className = 'ar-pegar texto'; p.textContent = '';
        var t = copiado, i = 0;
        (function tick() { p.textContent = t.slice(0, i); i += reduce ? t.length : 3; if (i <= t.length + 2) setTimeout(tick, 14); else { p.textContent = t; mostrarResultado('ar-res', 'ar-pedido', parsear(t), 'del chat', true); } })();
      });
      // Texto propio
      $('ar-propio-btn').addEventListener('click', function () {
        var t = $('ar-propio').value.trim();
        if (t.length < 6) { globo('Escribí algo como te lo manda un negocio: dirección, monto y cómo paga.', false); $('ar-propio').focus(); return; }
        mostrarResultado('ar-res', 'ar-pedido', parsear(t), 'de tu texto', true);
      });
      // Bocas
      Array.prototype.forEach.call(root.querySelectorAll('.ar-boca'), function (b) {
        b.addEventListener('click', function () {
          Array.prototype.forEach.call(root.querySelectorAll('.ar-boca'), function (x) { x.classList.remove('on'); }); b.classList.add('on');
          var foto = b.getAttribute('data-boca') === 'foto';
          $('ar-boca-chat').classList.toggle('ar-oculto', foto); $('ar-boca-foto').classList.toggle('ar-oculto', !foto);
          globo(foto ? 'Si te dan un papel, le sacás una foto y listo. Tocá el ticket.' : 'En WhatsApp copiás el mensaje; en Cadete OK tocás Pegar.', false);
        });
      });
      function sacarFoto() {
        var f = $('ar-foto'); if (f.classList.contains('escaneando')) return;
        f.classList.add('escaneando'); $('ar-foto-hint').textContent = '🔍 Leyendo el papel…';
        setTimeout(function () {
          f.classList.remove('escaneando'); $('ar-foto-hint').textContent = '✓ Leído';
          mostrarResultado('ar-res-foto', 'ar-pedido-foto', { dir: 'Calle 25 nro 648', monto: 12000, pago: 'efectivo' }, 'de la foto', false);
        }, reduce ? 50 : 1350);
      }
      $('ar-foto').addEventListener('click', sacarFoto);
      $('ar-foto').addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sacarFoto(); } });
      $('ar-btn-a').addEventListener('click', function () { avanzar('a'); });
      $('ar-skip-a').addEventListener('click', function (e) { e.preventDefault(); progreso('skip', { en: 'a' }); if (opts.onSkip) opts.onSkip(); });
    }

    /* ═════════════ B · Así te ordena los viajes ═════════════ */
    // UN solo mapa para todo el arranque (ruta y plano): mismo local, mismos 4 pedidos, misma escala.
    // Escala: 1 px = 10 m → los anillos reales del negocio se dibujan a escala y cada pedido cae en SU zona
    // (a y b en la primera, c en la tercera, d en la segunda con los anillos de 7Tres7 1,6/2,2/2,8/3,5 km).
    var M_PER_PX = 10;
    var LOCAL = { x: 51, y: 189 };
    var PARADAS = [
      { id: 'a', dir: 'Calle 25 nro 648', x: 109, y: 143, pago: 'efectivo', monto: 12000 },
      { id: 'b', dir: 'San Martín 456', x: 190, y: 120, pago: 'transferencia', monto: 9500 },
      { id: 'c', dir: 'Calle 9 nro 1520', x: 262, y: 67, pago: 'mercadopago', monto: 15000 },
      { id: 'd', dir: 'Belgrano 1200', x: 235, y: 180, pago: 'cta_cte', monto: 11000 }
    ];
    var SUGERIDO = ['a', 'b', 'c', 'd'], orden = SUGERIDO.slice(), totalSugerido = null, drag = null;
    function byId(id) { for (var i = 0; i < PARADAS.length; i++) if (PARADAS[i].id === id) return PARADAS[i]; }
    function dist(p, q) { var dx = p.x - q.x, dy = p.y - q.y; return Math.sqrt(dx * dx + dy * dy); }
    function metros(id) { return dist(LOCAL, byId(id)) * M_PER_PX; }
    function zonaIdx(id) { var m = metros(id); for (var i = 0; i < zonas.length; i++) if (m <= zonas[i].radius) return i; return zonas.length - 1; }
    function calc(ord) {
      var prev = LOCAL, legs = [], km = 0;
      ord.forEach(function (id) { var p = byId(id); var k = dist(prev, p) * M_PER_PX / 1000; km += k; legs.push(Math.max(2, Math.round(k / 0.34))); prev = p; });
      return { legs: legs, km: km, min: legs.reduce(function (a, b) { return a + b; }, 0) };
    }
    // Ejemplo coherente entre pantallas: zona y extra de cada pedido salen del MISMO mapa (no de una tabla aparte).
    EJ.zonaDe = { a: zonaIdx('a'), b: zonaIdx('b'), c: zonaIdx('c'), d: zonaIdx('d') };
    EJ.extras = ['a', 'b', 'c', 'd'].map(function (k) { return zonas[EJ.zonaDe[k]].surcharge || 0; });
    EJ.extrasTotal = EJ.extras.reduce(function (s, v) { return s + v; }, 0);
    EJ.conExtra = EJ.extras.filter(function (v) { return v > 0; }).length;
    function renderB() {
      $('ar-b').innerHTML = ''
        + '<div style="display:flex;flex-direction:column;gap:12px">'
        + '<h2>Así te ordena los viajes</h2>'
        + '<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:10px">'
        +   '<div class="ar-mapa" id="ar-mapa"><svg viewBox="0 0 340 230" preserveAspectRatio="none" aria-hidden="true"><rect class="ar-calle" x="0" y="92" width="340" height="6"></rect><rect class="ar-calle" x="150" y="0" width="6" height="230"></rect><rect class="ar-calle" x="0" y="170" width="340" height="4" opacity=".7"></rect><rect class="ar-calle" x="262" y="0" width="4" height="230" opacity=".7"></rect><path class="ar-ruta" id="ar-ruta" d=""></path></svg>'
        +   '<div class="ar-local" style="left:15%;top:82%"><div class="ar-anillo"></div><div class="ar-punto"></div><div class="ar-tag">🏪 Local · salís de acá</div></div><div id="ar-pines"></div></div>'
        +   '<div class="ar-lista" id="ar-lista"></div>'
        +   '<div class="ar-mini">Mantené apretado <b style="color:#fff">⋮⋮</b> y arrastrá el renglón. El mapa y los minutos se rearman solos.</div>'
        +   '<div class="ar-total"><div>Total: <b id="ar-tot-min">—</b> · <span id="ar-tot-km">—</span> <span class="ar-cambio" id="ar-cambio"></span></div><a href="#" id="ar-sugerido">↺ orden sugerido</a></div>'
        + '</div>'
        + '<div class="card" style="padding:14px 16px;display:flex;flex-direction:column;gap:8px"><div class="ar-lbl">Qué ganás vos</div><div style="font-size:14px">✓ Menos vueltas, más viajes por hora.</div><div style="font-size:14px">✓ Sabés cuánto tardás antes de salir.</div></div>'
        + (siguiente('b') === 'd' ? '<button type="button" class="ar-btn" id="ar-btn-b">Y cada viaje se paga por distancia<small>mirá el plano</small></button>'
          : siguiente('b') === 'c' ? '<button type="button" class="ar-btn" id="ar-btn-b">Y al final del día…<small>te hace las cuentas solas</small></button>'
          : '<button type="button" class="ar-btn" id="ar-btn-b">Dale, sigamos<small>Ahora, cuánto cobrás por cada viaje</small></button>')
        + '<a href="#" class="ar-link" id="ar-skip-b">Seguir después</a>'
        + '</div>';
      $('ar-btn-b').addEventListener('click', function () { avanzar('b'); });
      $('ar-skip-b').addEventListener('click', function (e) { e.preventDefault(); progreso('skip', { en: 'b' }); if (opts.onSkip) opts.onSkip(); });
      $('ar-sugerido').addEventListener('click', function (e) { e.preventDefault(); orden = SUGERIDO.slice(); render(); globo('Volvimos al orden que te propuso la app.', false); });
      var lista = $('ar-lista');
      lista.addEventListener('pointerdown', function (e) {
        var f = e.target.closest ? e.target.closest('.ar-fila') : null; if (!f || drag) return;
        e.preventDefault();
        var r = f.getBoundingClientRect();
        var hueco = document.createElement('div'); hueco.className = 'ar-hueco'; hueco.style.height = r.height + 'px'; hueco.textContent = 'Soltá acá';
        f.parentNode.insertBefore(hueco, f);
        f.classList.add('arrastrando'); f.style.left = r.left + 'px'; f.style.top = r.top + 'px'; f.style.width = r.width + 'px';
        drag = { f: f, hueco: hueco, dy: e.clientY - r.top, id: f.getAttribute('data-id') };
        var pin = $('ar-pin-' + drag.id); if (pin) pin.classList.add('hot');
        try { f.setPointerCapture(e.pointerId); } catch (_) {}
        globo('Llevalo arriba o abajo y soltalo donde quieras.', false);
      });
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', soltar); window.addEventListener('pointercancel', soltar);
      orden = SUGERIDO.slice(); totalSugerido = null; render();
    }
    function filaEn(y) { var filas = root.querySelectorAll('.ar-fila:not(.arrastrando)'); for (var i = 0; i < filas.length; i++) { var r = filas[i].getBoundingClientRect(); if (y < r.top + r.height / 2) return filas[i]; } return null; }
    function onMove(e) {
      if (!drag) return; e.preventDefault();
      drag.f.style.top = (e.clientY - drag.dy) + 'px';
      var objetivo = filaEn(e.clientY), lista = $('ar-lista');
      if (objetivo) { if (objetivo !== drag.hueco.nextSibling) lista.insertBefore(drag.hueco, objetivo); }
      else if (lista.lastChild !== drag.hueco) lista.appendChild(drag.hueco);
      var idx = Array.prototype.indexOf.call(lista.children, drag.hueco); drag.hueco.textContent = 'Soltá acá para que sea la ' + (idx + 1) + 'ª parada';
    }
    function soltar() {
      if (!drag) return;
      var lista = $('ar-lista'); lista.insertBefore(drag.f, drag.hueco); lista.removeChild(drag.hueco);
      drag.f.classList.remove('arrastrando'); drag.f.style.left = drag.f.style.top = drag.f.style.width = '';
      var nuevo = Array.prototype.map.call(lista.querySelectorAll('.ar-fila'), function (x) { return x.getAttribute('data-id'); });
      var cambio = nuevo.join('') !== orden.join('');
      orden = nuevo; drag = null; render();
      if (cambio) { hecho.ruta = true; guardarMem(); progreso('ruta_reordenada', { orden: orden.join('') }); globo('Eso. Así de fácil en la calle: el mapa y los minutos ya se rearmaron.', true); }
      else globo('Quedó igual. Probá subir o bajar otro renglón.', false);
    }
    function render() {
      var d = 'M' + LOCAL.x + ',' + LOCAL.y; orden.forEach(function (id) { var p = byId(id); d += ' L' + p.x + ',' + p.y; });
      $('ar-ruta').setAttribute('d', d);
      var pins = $('ar-pines'); pins.innerHTML = '';
      orden.forEach(function (id, i) { var p = byId(id); var el = document.createElement('div'); el.className = 'ar-pin'; el.id = 'ar-pin-' + id; el.textContent = i + 1; el.style.left = (p.x / 340 * 100) + '%'; el.style.top = (p.y / 230 * 100) + '%'; pins.appendChild(el); });
      var r = calc(orden), lista = $('ar-lista'); lista.innerHTML = '';
      orden.forEach(function (id, i) {
        var p = byId(id); var f = document.createElement('div'); f.className = 'ar-fila'; f.setAttribute('data-id', id); f.tabIndex = 0;
        f.innerHTML = '<div class="ar-izq"><div class="ar-num">' + (i + 1) + '</div><span class="ar-dir">' + esc(p.dir) + '</span></div><div class="ar-der"><span class="ar-min">' + r.legs[i] + ' min</span><span class="ar-agarre" aria-hidden="true">⋮⋮</span></div>';
        lista.appendChild(f);
      });
      $('ar-tot-min').textContent = r.min + ' min'; $('ar-tot-km').textContent = r.km.toFixed(1).replace('.', ',') + ' km';
      if (totalSugerido == null) totalSugerido = r.min;
      var diff = r.min - totalSugerido, c = $('ar-cambio');
      c.textContent = diff === 0 ? '' : (diff > 0 ? '· +' + diff + ' min' : '· ' + diff + ' min'); c.style.color = diff > 0 ? '#fbbf24' : '#4ade80';
    }
    // Demo automática: la fila 4 sube sola al 3er lugar; después le pasa el control al cadete.
    function demoAuto() {
      if (reduce) { globo('Yo te propongo este orden. Si querés otro, arrastrá un renglón.', false); return; }
      globo('Yo te propongo este orden. Mirá: si querés otro, movés el renglón…', false);
      setTimeout(function () {
        var f = root.querySelector('.ar-fila[data-id="d"]'), dest = root.querySelector('.ar-fila[data-id="c"]'); if (!f || !dest || drag) return;
        var r = f.getBoundingClientRect(), destino = dest.getBoundingClientRect();
        var hueco = document.createElement('div'); hueco.className = 'ar-hueco'; hueco.style.height = r.height + 'px'; hueco.textContent = 'Soltá acá';
        f.parentNode.insertBefore(hueco, f);
        f.classList.add('arrastrando'); f.style.left = r.left + 'px'; f.style.top = r.top + 'px'; f.style.width = r.width + 'px';
        var pin = $('ar-pin-d'); if (pin) pin.classList.add('hot');
        var t0 = null, y0 = r.top, y1 = destino.top, movido = false;
        function paso(ts) {
          if (!t0) t0 = ts; var k = Math.min(1, (ts - t0) / 1100); var e = k < .5 ? 2 * k * k : -1 + (4 - 2 * k) * k;
          f.style.top = (y0 + (y1 - y0) * e) + 'px';
          if (k > .5 && !movido) { movido = true; var c = root.querySelector('.ar-fila[data-id="c"]'); if (c) $('ar-lista').insertBefore(hueco, c); hueco.textContent = 'Soltá acá para que sea la 3ª parada'; }
          if (k < 1) requestAnimationFrame(paso);
          else setTimeout(function () {
            if (hueco.parentNode) { $('ar-lista').insertBefore(f, hueco); $('ar-lista').removeChild(hueco); }
            f.classList.remove('arrastrando'); f.style.left = f.style.top = f.style.width = '';
            orden = ['a', 'b', 'd', 'c']; render();
            globo('…y el mapa y los minutos se rearman solos. Ahora probá vos: agarrá un renglón.', false);
          }, 250);
        }
        requestAnimationFrame(paso);
      }, 900);
    }

    /* ═════════════ D · Así cobrás por distancia (plano de zonas y precios del negocio) ═════════════ */
    // Orden de lectura (pedido de Nico: que la página guíe, sin densidad): 1 el mismo mapa de recién con los anillos
    // encima · 2 cómo se lee, en tres líneas · 3 tabla de zonas · 4 los 4 pedidos con su zona · 5 de dónde salen los
    // precios y dónde se ajustan.
    var COL = ['#22c55e', '#f59e0b', '#06b6d4', '#ef4444', '#a78bfa']; // misma paleta de anillos que el alta/despacho
    var nombreZona = function (z) { return z.name.replace(/\s*\(.*\)$/, ''); };
    function renderD() {
      var anillos = '';
      for (var i = zonas.length - 1; i >= 0; i--) {
        var r = zonas[i].radius / M_PER_PX;
        anillos += '<circle cx="' + LOCAL.x + '" cy="' + LOCAL.y + '" r="' + r.toFixed(1) + '" fill="' + COL[i % COL.length] + '" fill-opacity=".06" stroke="' + COL[i % COL.length] + '" stroke-opacity=".8" stroke-width="1.5"></circle>';
      }
      var pins = orden.map(function (id, i) { var p = byId(id); return '<div class="ar-pin" style="left:' + (p.x / 340 * 100).toFixed(1) + '%;top:' + (p.y / 230 * 100).toFixed(1) + '%;border-color:' + COL[EJ.zonaDe[id] % COL.length] + '">' + (i + 1) + '</div>'; }).join('');
      var tabla = zonas.map(function (z, i) {
        var c = COL[i % COL.length];
        return '<div class="ar-row" style="padding:7px 0"><span class="k" style="display:flex;align-items:center;gap:8px;color:#f5f5f5"><span style="width:10px;height:10px;border-radius:50%;background:' + c + ';flex:0 0 10px"></span>' + esc(nombreZona(z)) + '<span style="color:#a3a3a3;font-size:12px">· hasta ' + (z.radius / 1000).toFixed(1).replace('.', ',') + ' km</span></span><span class="v" style="color:' + (z.surcharge > 0 ? '#4ade80' : '#a3a3a3') + '">' + (z.surcharge > 0 ? '+' + fmt(z.surcharge) : 'sin extra') + '</span></div>';
      }).join('');
      var filas = orden.map(function (id, i) {
        var z = zonas[EJ.zonaDe[id]], c = COL[EJ.zonaDe[id] % COL.length];
        return '<div class="ar-row" style="padding:7px 0"><span class="k" style="display:flex;align-items:center;gap:8px;min-width:0"><span class="ar-num">' + (i + 1) + '</span><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#f5f5f5">' + esc(byId(id).dir) + '</span></span>'
          + '<span class="v" style="white-space:nowrap"><span style="color:' + c + ';font-size:12px;font-weight:700">' + esc(nombreZona(z)) + '</span> · ' + fmt(baseFee + (z.surcharge || 0)) + '</span></div>';
      }).join('');
      var totalViajes = orden.reduce(function (s, id) { return s + baseFee + (zonas[EJ.zonaDe[id]].surcharge || 0); }, 0);
      var origen = opts.multiNegocio
        ? 'Vienen <b style="color:#fff">predefinidos</b> para arrancar. Los montos y los anillos los cambiás cuando quieras desde <b style="color:#fff">tu perfil → Precios y zonas</b>.'
        : 'Los define <b style="color:#fff">tu negocio</b> y los ves en la app antes de cada viaje. Si cambian, la app se entera sola: nunca cobrás con precios viejos.';
      $('ar-d').innerHTML = ''
        + '<div style="display:flex;flex-direction:column;gap:12px">'
        + '<h2>Así cobrás por distancia</h2>'
        // 1 · el mismo mapa, ahora con los anillos
        + '<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:10px">'
        +   '<div class="ar-lbl">El mismo mapa de recién, con los anillos del negocio</div>'
        +   '<div class="ar-mapa"><svg viewBox="0 0 340 230" preserveAspectRatio="none" aria-hidden="true"><rect class="ar-calle" x="0" y="92" width="340" height="6"></rect><rect class="ar-calle" x="150" y="0" width="6" height="230"></rect><rect class="ar-calle" x="0" y="170" width="340" height="4" opacity=".7"></rect><rect class="ar-calle" x="262" y="0" width="4" height="230" opacity=".7"></rect>' + anillos + '</svg>'
        +   '<div class="ar-local" style="left:15%;top:82%"><div class="ar-anillo"></div><div class="ar-punto"></div><div class="ar-tag">🏪 Local · salís de acá</div></div><div>' + pins + '</div></div>'
        // 2 · cómo se lee
        +   '<div style="display:flex;flex-direction:column;gap:5px;font-size:13.5px;line-height:1.35">'
        +     '<div><b style="color:#fff">' + fmt(baseFee) + '</b> por viaje, siempre. Es la base.</div>'
        +     '<div>Cada anillo que cruzás suma un <b style="color:#4ade80">extra</b>. Más lejos, más extra.</div>'
        +     '<div>El extra lo pone <b style="color:#fff">la app</b> con tu recorrido, no la memoria de nadie.</div>'
        +   '</div>'
        + '</div>'
        // 3 · tabla de zonas
        + '<div class="card" style="padding:10px 16px 6px"><div class="ar-lbl" style="margin-bottom:2px">Las zonas de tu negocio</div>' + tabla + '</div>'
        // 4 · los 4 pedidos
        + '<div class="card" style="padding:10px 16px 8px"><div class="ar-lbl" style="margin-bottom:2px">Los 4 pedidos de recién, ya con su precio</div>' + filas
        +   '<div class="ar-row" style="padding:8px 0 4px;border:none"><span class="k" style="color:#f5f5f5;font-weight:700">Los 4 viajes</span><span class="v" style="color:#4ade80;font-size:15px">' + fmt(totalViajes) + '</span></div></div>'
        // 5 · de dónde salen y dónde se ajustan
        + '<div class="ar-mini" style="padding:0 4px">' + origen + '</div>'
        + '<button type="button" class="ar-btn" id="ar-btn-d">Y al final del día…<small>te hace las cuentas solas</small></button>'
        + '<a href="#" class="ar-link" id="ar-skip-d">Seguir después</a>'
        + '</div>';
      $('ar-btn-d').addEventListener('click', function () { avanzar('d'); });
      $('ar-skip-d').addEventListener('click', function (e) { e.preventDefault(); progreso('skip', { en: 'd' }); if (opts.onSkip) opts.onSkip(); });
    }

    // ═════════════ C · Así cerrás el día — FORMATO APROBADO por Nico (2-sep, captura del alta "cadete solo") ═════════════
    // Orden de lectura: (1) por negocio: viajes × base · extras · cobraste en efectivo → le rendís / te debe · lo tuyo
    // (2) cómo pagaron (cantidad y monto por medio, colores PAY_CATEGORIES) → Total cobrado (N viajes)
    // (3) Total a rendir / Te deben (SUMA por negocio) · Lo tuyo ✓.
    // Matemática = la del cierre real (19-ago): solo el EFECTIVO pasa por el cadete; MP/transferencia/cta cte le entran
    // al negocio directo → rendís = efectivo cobrado − lo tuyo (si es negativo, el negocio te debe).
    function cuentaHTML(c) {
      var tuyo = c.viajes * baseFee + c.extras, saldo = c.efectivo - tuyo;
      return '<div style="font-weight:700;font-size:13.5px;margin-top:2px">🏪 ' + esc(c.nombre) + '</div>'
        + '<div class="ar-row" style="padding:5px 0"><span class="k">Viajes (' + c.viajes + ' × ' + fmt(baseFee) + ')</span><span class="v">' + fmt(c.viajes * baseFee) + '</span></div>'
        + '<div class="ar-row" style="padding:5px 0"><span class="k">➕ Extras por distancia' + (c.conExtra ? ' (' + c.conExtra + ')' : '') + '</span><span class="v">+' + fmt(c.extras) + '</span></div>'
        + '<div class="ar-row" style="padding:5px 0"><span class="k">Cobraste en efectivo (sus pedidos)</span><span class="v">' + fmt(c.efectivo) + '</span></div>'
        + (saldo >= 0
          ? '<div class="ar-row" style="padding:5px 0"><span class="k" style="color:#fbbf24">→ Le rendís</span><span class="v" style="color:#fbbf24">' + fmt(saldo) + '</span></div>'
          : '<div class="ar-row" style="padding:5px 0"><span class="k" style="color:#4ade80">→ Te debe</span><span class="v" style="color:#4ade80">' + fmt(-saldo) + '</span></div>')
        + '<div class="ar-row" style="padding:5px 0;border:none"><span class="k" style="color:#4ade80">→ Lo tuyo</span><span class="v" style="color:#4ade80">' + fmt(tuyo) + '</span></div>';
    }
    function cierreHTML(cuentas, pagos) {
      var sep = '<div style="border-top:1px solid rgba(255,255,255,.08);margin:6px 0"></div>';
      var tuyo = 0, rendir = 0, deben = 0, viajes = 0;
      cuentas.forEach(function (c) { var t = c.viajes * baseFee + c.extras; tuyo += t; viajes += c.viajes; var s = c.efectivo - t; if (s >= 0) rendir += s; else deben += -s; });
      var cobrado = pagos.reduce(function (a, p) { return a + p[2]; }, 0);
      var filasPago = pagos.map(function (p) { var c = PAY[p[0]]; return '<div class="ar-row" style="padding:5px 0"><span class="k" style="color:' + c.color + '">' + c.icon + ' ' + c.label + ' <span style="font-size:11px;color:#a3a3a3">(' + p[1] + ')</span></span><span class="v" style="color:' + c.color + '">' + fmt(p[2]) + '</span></div>'; }).join('');
      return cuentas.map(cuentaHTML).join(sep)
        + sep + filasPago
        + '<div class="ar-row" style="padding:5px 0;border:none"><span class="k" style="color:#f5f5f5;font-weight:700">Total cobrado <span style="font-weight:400;color:#a3a3a3">(' + viajes + ' viajes)</span></span><span class="v">' + fmt(cobrado) + '</span></div>'
        + '<div class="ar-mini" style="margin:2px 0 4px">MP, transferencia y cta. cte. le entran al negocio directo: no pasan por vos.</div>'
        + sep
        + (rendir > 0 ? '<div class="ar-row" style="padding:6px 0;border:none"><span class="k" style="color:#fbbf24;font-weight:700">Total a rendir <span style="font-weight:400">(suma por negocio)</span></span><span class="v" style="color:#fbbf24;font-size:15px">' + fmt(rendir) + '</span></div>' : '')
        + (deben > 0 ? '<div class="ar-row" style="padding:6px 0;border:none"><span class="k" style="color:#4ade80;font-weight:700">Te deben <span style="font-weight:400">(suma por negocio)</span></span><span class="v" style="color:#4ade80;font-size:15px">' + fmt(deben) + '</span></div>' : '')
        + '<div class="ar-row" style="padding:6px 0;border:none"><span class="k" style="color:#4ade80;font-weight:800">Lo tuyo</span><span class="v" style="color:#4ade80;font-size:17px">' + fmt(tuyo) + ' ✓</span></div>';
    }
    function renderC() {
      // Cuenta principal = los MISMOS 4 pedidos del mapa (dirección · zona · forma de pago · monto).
      var pagosPorCat = {};
      orden.forEach(function (id) { var p = byId(id); pagosPorCat[p.pago] = pagosPorCat[p.pago] || [p.pago, 0, 0]; pagosPorCat[p.pago][1]++; pagosPorCat[p.pago][2] += p.monto; });
      var pagos4 = ['efectivo', 'mercadopago', 'transferencia', 'cta_cte'].filter(function (k) { return pagosPorCat[k]; }).map(function (k) { return pagosPorCat[k]; });
      var efectivo4 = pagosPorCat.efectivo ? pagosPorCat.efectivo[2] : 0;
      var principal = opts.multiNegocio
        ? [{ nombre: 'Pizzería del Centro', viajes: 3, extras: EJ.extras[2] + EJ.extras[3], conExtra: EJ.conExtra, efectivo: efectivo4 }, { nombre: 'Rotisería Don Luis', viajes: 1, extras: 0, conExtra: 0, efectivo: 0 }]
        : [{ nombre: 'Tu negocio · los 4 pedidos de recién', viajes: 4, extras: EJ.extrasTotal, conExtra: EJ.conExtra, efectivo: efectivo4 }];
      // Noche grande de ejemplo (pedido de Nico: montos grandes, así se entiende mejor): dos negocios, los dos sentidos.
      var z1 = zExtra[0] ? zExtra[0].surcharge : 500, z2 = zExtra[1] ? zExtra[1].surcharge : 1000;
      var grande = [{ nombre: 'Pizzería del Centro', viajes: 8, extras: 2 * z1 + z2, conExtra: 3, efectivo: 52000 }, { nombre: 'Rotisería Don Luis', viajes: 5, extras: z1, conExtra: 1, efectivo: 9000 }];
      var pagosGrande = [['efectivo', 7, 61000], ['mercadopago', 4, 38000], ['transferencia', 2, 17000]];
      $('ar-c').innerHTML = ''
        + '<div style="display:flex;flex-direction:column;gap:12px">'
        + '<h2>Así cerrás el día</h2>'
        + '<div class="ar-mini" style="font-size:13.5px;color:#d4d4d4">Al final del turno la app te hace las cuentas: por negocio, por forma de pago, y lo tuyo al final.</div>'
        + '<div class="card" style="padding:14px 16px;position:relative"><span class="ar-ejemplo">EJEMPLO</span>'
        +   '<div style="font-weight:800;font-size:15px;margin-bottom:8px">Cierre de turno</div>'
        +   '<div class="ar-turnos" role="tablist"><button type="button" class="ar-turno" data-t="mediodia">☀️ Mediodía</button><button type="button" class="ar-turno on" data-t="noche">🌙 Noche</button><button type="button" class="ar-turno" data-t="todo">Todo el día</button></div>'
        +   cierreHTML(principal, pagos4)
        + '</div>'
        + (opts.multiNegocio ? '' :
          '<details class="card" style="padding:12px 16px"><summary style="cursor:pointer;font-size:13.5px;font-weight:700;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:8px"><span>🏪 ¿Repartís para varios negocios?</span><span style="font-size:12px;color:#a3a3a3;font-weight:600;white-space:nowrap">ver una noche grande ▾</span></summary>'
          + '<div style="margin-top:10px"><div class="ar-lbl" style="margin-bottom:4px">Una noche de ejemplo · 13 viajes · 2 negocios</div>' + cierreHTML(grande, pagosGrande)
          + '<div class="ar-mini" style="margin-top:6px">Cada negocio es una cuenta aparte: cobrás sus pedidos, te quedás con lo tuyo y le rendís el resto (o te lo deben). El cierre suma las cuentas, nunca las mezcla.</div></div></details>')
        + '<div class="card" style="padding:14px 16px;display:flex;flex-direction:column;gap:8px"><div class="ar-lbl">Qué ganás vos</div><div style="font-size:14px">✓ Cobrás lo justo sin discutir.</div><div style="font-size:14px">✓ Tus cierres quedan guardados 30 días.</div></div>'
        + '<button type="button" class="ar-btn" id="ar-btn-c">' + (opts.ctaFinal ? esc(opts.ctaFinal) + (opts.ctaFinalSub ? '<small>' + esc(opts.ctaFinalSub) + '</small>' : '') : 'Dale, dejemos el teléfono listo<small>Para que todo esto pase solo: 3 pasos cortos</small>') + '</button>'
        + '<div id="ar-c-hint" style="font-size:12px;color:#f87171"></div>'
        + '</div>';
      Array.prototype.forEach.call(root.querySelectorAll('.ar-turno'), function (b) {
        b.addEventListener('click', function () {
          Array.prototype.forEach.call(root.querySelectorAll('.ar-turno'), function (x) { x.classList.remove('on'); }); b.classList.add('on');
          var t = b.getAttribute('data-t');
          globo(t === 'todo' ? 'Todo el día junta los dos turnos. Cada cierre queda guardado 30 días.' : t === 'mediodia' ? 'El mediodía se cierra solo a las 16:30 si no lo cerrás vos.' : 'La noche se cierra sola a las 2 de la mañana. Vos podés cerrarla antes.', false);
        });
      });
      $('ar-btn-c').addEventListener('click', function () { terminar(); });
    }

    /* ═════════════ navegación interna ═════════════ */
    function ir(p) {
      ['a', 'b', 'd', 'c'].forEach(function (k) { var el = $('ar-' + k); if (el) el.classList.toggle('ar-oculto', k !== p); });
      try { window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); } catch (_) { window.scrollTo(0, 0); }
      var okA = hecho.pedido ? 'ok' : '', okB = hecho.ruta ? 'ok' : '';
      if (p === 'a') { chip('a', 'on'); chip('b', ''); chip('d', ''); chip('c', ''); $('ar-sub').textContent = 'Arranque · probalo con el dedo'; globo('Cargar un pedido te lleva 10 segundos. Probá: en WhatsApp, tocá el mensaje y elegí Copiar.', false); progreso('ver', { pantalla: 'a' }); }
      if (p === 'b') { chip('a', okA); chip('b', 'on'); chip('d', ''); chip('c', ''); $('ar-sub').textContent = 'Arranque · 4 pedidos de ejemplo'; renderB(); demoAuto(); progreso('ver', { pantalla: 'b' }); }
      if (p === 'd') { chip('a', okA); chip('b', okB); chip('d', 'on'); chip('c', ''); $('ar-sub').textContent = 'Arranque · zonas y precios de tu negocio'; renderD(); globo('Cada anillo es una zona. Más lejos, más extra. Los 4 pedidos de recién ya tienen el suyo.', false); progreso('ver', { pantalla: 'd' }); }
      if (p === 'c') { chip('a', okA); chip('b', okB); chip('d', 'ok'); chip('c', 'on'); $('ar-sub').textContent = 'Arranque · cierre de ejemplo'; renderC(); globo('Se acabó el "¿cuánto te debo?" a las 2 de la mañana. Tocá un turno.', false); progreso('ver', { pantalla: 'c' }); }
    }
    if (SEQ.indexOf('a') >= 0) renderA();
    ir(SEQ[0]);
    return { ir: ir, root: root };
  }

  global.CADETE_ARRANQUE = { mount: mount, parsear: parsear, injectCSS: injectCSS };
})(window);
