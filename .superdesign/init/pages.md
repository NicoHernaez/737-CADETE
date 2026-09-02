# Pages — Cadete OK

## /onboard?equipo=1 (Alta de teléfono — modo equipo) — TARGET del rediseño de permisos
Entry: `onboard.html` (secciones `#e0`…`#e4`, líneas ~78–178; render JS líneas ~634–1080)
Dependencies:
- `onboard.html:16:77` — `<style>` tokens y clases (`.card .btn-primary .btn-ghost .inp .lbl .step-dot .eq-chip .eq-row .diagrama .tgl .ruta .paso-num .eq-pulse`)
- `onboard.html:78:178` — shell `#eq-wrap` + secciones E0 (tu equipo) · E1 (la app) · E2 (permisos) · E3 (probar GPS) · E4 (listo)
- `onboard.html:759:786` — `renderApp()` (paso 1: nativo / iOS / Android APK)
- `onboard.html:787:914` — `renderPerms()` (paso 2: card "⚡ El camino de verdad es LA APP", equipo detectado + pills de marca, progreso "n de N", checklist por marca con `.ruta` + botón "Pedir permiso / probar" (verificado por Permissions API) o "Ya lo hice ✓", card ámbar de quirks)
- `guias-gps.js` — `GUIDES[samsung|xiaomi|motorola|tcl|generico].steps[{id,t,d,v11,warn,check}]` + `quirks[]` (contenido INSUMO de la experiencia nueva)
- `/assets/brand/wordmark-v2-trans.png`, `/assets/brand/mascot-casco-v2.webp`, `/assets/brand/mascot-moto-v2.webp`

Flujo actual: E0 detecta el equipo (Client Hints) → E1 instalar la app → E2 lista de permisos por marca → E3 elegir quién sos + prueba de GPS (📡 pulse, resultado) → E4 ¡Equipo dado de alta! (resumen + WhatsApp al encargado + Abrir Cadete OK).

## /onboard (modo local — ¿Qué sos?)
Entry: `onboard.html` (`#local-wrap`, líneas ~180–600)
- Paso 1 "Arranquemos. ¿Qué sos?" (opt-cards: negocio / grupo / cadete solo)
- Negocio: "Datos de tu local" → "Tus zonas de reparto" (mapa Leaflet anillos) → "¡Casi listo!" → éxito
- Cadete solo (CS1…CS4): "Tu app de repartos" (nombre+teléfono) → "Buscamos que sea rápido" (3 bocas + enlace) → "Así cobrás" (precio base + anillos) → "Así cerrás el día" (cierre demo) → "¿Para qué negocios repartís seguido?" (frecuentes, opcional) → "¡Ya tenés tu app!" (enlace + WhatsApp + Entrar a mi app)
- Grupo: "Tu negocio" → "Dónde estás" → "Así te queda" → éxito

## / (App cadete)
Entry: `index.html` — Login (teléfono) → Home (header sticky wordmark + avatar + Online/Offline; cards de pedido con 📞 💬 🗺️ ✓ ⚠️) → modal Ordenar viajes → Cierre de turno → Mis cierres 30d. Contiene el wizard nativo de permisos (modal con botones que abren Ajustes vía intents en el APK; fallback web con checklist por marca de `guias-gps.js`).

## /despacho
Entry: `despacho.html` — desktop del negocio, fuera de alcance del rediseño de onboarding.
