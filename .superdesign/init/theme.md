# Theme — Cadete OK (onboard.html + app cadete)

Stack: single-file HTML, **Tailwind CDN** (utility classes ad-hoc) + inline `<style>` tokens. No build step, no tailwind.config. Mobile-first, max-width 480px column, dark UI.

## Part 1 — Token summary

### Colors
| Token | Value | Uso |
|---|---|---|
| `--rojo` (brand primary) | `#dc2626` | botón primario, step-dot activo, focus de inputs, theme-color |
| `--bg` | `#0a0a0f` | fondo de página (casi negro, tinte azul) |
| text primary | `#f5f5f5` / `#fff` | títulos y valores |
| text secondary | `#a3a3a3` | subtítulos, labels, ayuda |
| text muted | `#737373` · `#3f3f46` (footer) | pie, hints débiles |
| card bg | `rgba(255,255,255,.04)` | `.card` |
| card border | `rgba(255,255,255,.08)` | `.card` |
| input bg / border | `rgba(255,255,255,.06)` / `rgba(255,255,255,.14)` | `.inp` |
| ghost btn bg / border | `rgba(255,255,255,.06)` / `rgba(255,255,255,.12)` | `.btn-ghost` |
| success | `#4ade80` (texto) · `#22c55e` (toggle on) · `#34d399` (verificado) · bg `rgba(34,197,94,.14)` | chips ok, "✓ Verificado" |
| warn | `#fbbf24` · bg `rgba(245,158,11,.14)` · border `rgba(245,158,11,.3-.5)` | chips warn, "EJEMPLO", enlaces ámbar |
| danger | `#f87171` · bg `rgba(239,68,68,.14)` | hints de error, chips bad |
| info | `#cbd5e1` · bg `rgba(148,163,184,.12)` | chips info, `.ruta` texto |
| whatsapp | `#25D366` | botón "Avisarle al encargado" |
| paso-num | bg `rgba(220,38,38,.18)` · color `#f87171` | numerador circular de pasos |
| glow éxito | `radial-gradient(circle, rgba(220,38,38,.30) 0%, transparent 62%)` + `box-shadow:0 12px 36px rgba(220,38,38,.35)` | mascota festejando |

### Typography
- Family: `system-ui,-apple-system,"Segoe UI",Roboto,sans-serif` (sin fuentes externas).
- Títulos de pantalla: 21–23px, weight 800, center o left según paso.
- Subtítulo: 13–14px, `#a3a3a3`, line-height 1.5.
- Cuerpo en cards: 12.5–14px. Labels `.lbl`: 12px 600 `#a3a3a3`. Hints: 11–12px.
- Botón primario: 15px 700. Chips: 12px 600.

### Spacing / radius / shadow
- Padding lateral de la columna: 18px. Gaps entre bloques: 8–12px. Cards `padding:14px 16px` o `16px`.
- Radius: cards 18px · botones/inputs 12px · `.ruta`/diagrama 10–12px · chips 9999px · mascota 50% o 1.25rem.
- Sombras: casi nulas (flat dark). Solo glow rojo en momentos de festejo.
- Botones: full-width, `padding:14px` (primario) / `12px` (ghost). Par Atrás (flex 0 0 90px) + Seguir (flex 1) con `gap:10px`.

### Motion
- `.btn-primary:active { transform:scale(.98) }` · `.opt-card:active` ídem.
- `.step-dot { transition:.3s }` (barra de progreso de 26×4px por paso).
- `@keyframes eq-pulse` (opacity 1→.35, 1.2s) para el 📡 buscando señal.
- Toggle CSS `.tgl` (40×22, knob 18px) verde `#22c55e` cuando `.on` — mini-diagrama "así se ve el ajuste".

### Breakpoints
- Una sola columna `max-width:480px; margin:0 auto; min-height:100dvh`. En desktop queda centrada sobre `--bg`.

## Part 2 — Raw source (onboard.html `<style>`)

```css
:root { --rojo:#dc2626; --bg:#0a0a0f; }
* { -webkit-tap-highlight-color: transparent; }
body { background:var(--bg); color:#f5f5f5; font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; margin:0; }
.wrap { max-width:480px; margin:0 auto; min-height:100dvh; display:flex; flex-direction:column; }
.card { background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.08); border-radius:18px; }
.btn-primary { background:var(--rojo); color:#fff; font-weight:700; border:none; border-radius:12px; padding:14px; width:100%; font-size:15px; transition:.15s; }
.btn-primary:active { transform:scale(.98); } .btn-primary:disabled { opacity:.45; }
.btn-ghost { background:rgba(255,255,255,.06); color:#e5e5e5; border:1px solid rgba(255,255,255,.12); border-radius:12px; padding:12px; width:100%; font-weight:600; }
.inp { width:100%; background:rgba(255,255,255,.06); border:1px solid rgba(255,255,255,.14); border-radius:12px; padding:13px 14px; color:#fff; font-size:15px; box-sizing:border-box; }
.inp:focus { outline:none; border-color:var(--rojo); }
.lbl { font-size:12px; color:#a3a3a3; margin:0 0 5px 2px; font-weight:600; }
.step-dot { width:26px; height:4px; border-radius:2px; background:rgba(255,255,255,.15); transition:.3s; }
.step-dot.on { background:var(--rojo); }
.opt-card { cursor:pointer; transition:.15s; } .opt-card:active { transform:scale(.98); }
.opt-card:hover { border-color:rgba(220,38,38,.5); }
.eq-chip { display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:600; padding:5px 11px; border-radius:9999px; }
.eq-chip.ok   { background:rgba(34,197,94,.14);  color:#4ade80; border:1px solid rgba(34,197,94,.3); }
.eq-chip.warn { background:rgba(245,158,11,.14); color:#fbbf24; border:1px solid rgba(245,158,11,.3); }
.eq-chip.bad  { background:rgba(239,68,68,.14);  color:#f87171; border:1px solid rgba(239,68,68,.3); }
.eq-chip.info { background:rgba(148,163,184,.12); color:#cbd5e1; border:1px solid rgba(148,163,184,.25); }
.eq-row { display:flex; justify-content:space-between; align-items:center; gap:10px; padding:9px 0; border-bottom:1px solid rgba(255,255,255,.06); font-size:14px; }
.eq-row:last-child { border-bottom:none; }
.eq-row .k { color:#a3a3a3; font-size:12.5px; }
.eq-row .v { font-weight:600; text-align:right; }
.diagrama { background:rgba(255,255,255,.05); border:1px solid rgba(255,255,255,.1); border-radius:12px; padding:11px 13px; display:flex; align-items:center; justify-content:space-between; gap:10px; margin:8px 0; }
.diagrama .dt { font-size:13px; font-weight:600; }
.diagrama .ds { font-size:11px; color:#a3a3a3; margin-top:1px; }
.tgl { flex:0 0 auto; width:40px; height:22px; border-radius:11px; background:#3f3f46; position:relative; }
.tgl::after { content:''; position:absolute; top:2px; left:2px; width:18px; height:18px; border-radius:50%; background:#a1a1aa; }
.tgl.on { background:#22c55e; } .tgl.on::after { left:20px; background:#fff; }
.ruta { font-size:12.5px; color:#cbd5e1; background:rgba(255,255,255,.05); border-radius:10px; padding:9px 12px; line-height:1.7; }
.ruta b { color:#fff; }
.paso-num { flex:0 0 26px; width:26px; height:26px; border-radius:50%; background:rgba(220,38,38,.18); color:#f87171; font-size:13px; font-weight:800; display:flex; align-items:center; justify-content:center; }
@keyframes eq-pulse { 0%,100% { opacity:1; } 50% { opacity:.35; } }
.eq-pulse { animation: eq-pulse 1.2s ease-in-out infinite; }
```
