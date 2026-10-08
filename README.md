# Cadete OK (737-CADETE)

App de reparto del ecosistema 7Tres7 / Brigada AI: app del cadete (PWA + APK Android con Capacitor), despacho,
alta/onboarding y formularios de carga de pedidos. HTML/JS sin build + Supabase `yfdustfjfmifvgybwinr`.

- **Producción:** https://737-cadete.vercel.app (Vercel, auto-deploy de `main`; el APK carga esta web en vivo).
- **Versión servida:** v208 — app/despacho/sw `v208` (envío gratis por monto), manifiesto único `/version.json` desde v206 (mínimos web v203 / APK 1.3), esquema hasta mig 150 (Vespa). Curl externo 8-oct 15:50.
  _Versión verificada con curl externo el 2026-10-08 08:36 ART._
  Verificar: `curl -s https://737-cadete.vercel.app/ | grep build-id`.

## Arneses
| Qué | Comando |
|---|---|
| Parser de direcciones GP (Node puro) | `node lib/gp-address-parser.test.js` |
| Alerta urgente (Playwright) | `node test-harness-alerta-urgente.mjs <carpeta-capturas>` |
| Modo reparto (Playwright) | `node test-harness-modo-reparto.mjs` (A* solo con fixture local de rutas reales) |
| Navegar iOS (Playwright) | `node test-harness-navegar-ios.mjs` |

Los arneses de navegador stubean REST/Realtime de Supabase (cero escrituras reales). Playwright: en Windows lo toman de
`C:/Users/Nico/6to-sentido/node_modules/playwright`; en otro lado, `PW_PATH=<ruta a playwright>`.

## CI (GitHub Actions)
`.github/workflows/ci.yml` corre en cada push/PR, sin secretos de GitHub:
- **Secretos:** `node .github/scripts/check-secrets.mjs` (archivos versionados; la anon key de Supabase y las public keys son públicas por diseño, allowlist documentada en el script).
- **Mojibake:** `node .github/scripts/check-mojibake.mjs` (excepciones puntuales en `.github/ci-allowlist.txt`).

## Dónde está la historia
- `CONTEXT-PACK.md` — fuente de verdad del estado (leerlo antes de tocar el repo).
- Coordinación casa ↔ negocio: `COORDINACION.md` en el repo de Brigada AI.
- `docs/ESTADO-REAL.md` — estado vivo y PENDIENTES; resto de `docs/` = specs, informes y decisiones.
- `docs/HISTORIA-README.md` — el README anterior, completo.
