# Routes — Cadete OK

Sitio estático en Vercel (`737-cadete.vercel.app`, alias SaaS `app.cadeteok.com`). Sin router: cada HTML es una ruta. Sin framework.

| Ruta | Archivo | Qué renderiza |
|---|---|---|
| `/` | `index.html` (385 KB) | App del cadete (login por teléfono → Home con pedidos → entregar → cierre de turno). Para el encargado con `panel_enabled`, panel Fleet (`encargado.js`). Incluye el **wizard nativo de permisos GPS** (modal, `_maybeOpenGpsWizard`). |
| `/onboard` | `onboard.html` (128 KB) | **Alta.** Dos modos decididos por query: `?equipo=1` o `?staff_id=` → **modo equipo** ("Alta de teléfono en 3 minutos", pasos E0–E4); sin query → **modo local** (¿Qué sos? → negocio / grupo / cadete solo, pasos 1–4 + camino CS1…CS4). |
| `/despacho` | `despacho.html` (270 KB) | Despacho del negocio (Pedidos / Equipo / Mapa / Rendición / Precios). Desktop-first. |
| `/entrar` | `entrar.html` | Puerta única: teléfono → chooser de superficie. |
| `/intake-form` | `intake-form.html` | Formulario de pedido para negocios (3 bocas). |
| `/intake-qr` | `intake-qr.html` | QR de alta. |
| `/wa` | `wa.html` | Relay WhatsApp. |
| `/reset` | `reset.html` | Helper SW. |
| `/error` | `error.html` | Error genérico. |

Scripts compartidos: `guias-gps.js` (detección real de marca + guías por marca; lo consumen `onboard.html` y el wizard de `index.html`), `geofence.js`, `geocoding.js`, `sw.js`.

Assets de marca: `assets/brand/` — `wordmark-v2-trans.png` (wordmark blanco, header), `mascot-casco-v2.webp` (mascota casco, avatar/festejo), `mascot-moto-v2.webp` (mascota en moto, éxito), `logo-icon-*.png`, `casco-icon-*.png`.
