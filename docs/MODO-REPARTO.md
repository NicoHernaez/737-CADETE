# MODO REPARTO — GPS de alta frecuencia atado a la Route Session (v202, rama `feat/modo-reparto`)

Estado: **construido en rama, SIN publicar**. Nada en producción: ni deploy de Vercel, ni deploy del edge, ni datos.
Informe completo con evidencia: scratchpad `hallazgos/V-modo-reparto.md` (7-oct-2026).

## Qué cambia

| Pieza | Archivo | En caliente / APK |
|---|---|---|
| Controlador del modo (NORMAL ↔ REPARTO, tope, red ≠ GPS, salud) | `modo-reparto.js` | caliente (Vercel) |
| Integración con Transistorsoft (ready/setConfig, eventos `http`, `connectivitychange`, `providerchange`, `location`) | `index.html` (`_repartoInit`, `_repartoFetchState`, `_repartoHealth`, `_repartoReset`) | caliente |
| Geofence no re-postea el fix nativo (solo pilotos) | `geofence.js` (`skipPersist`) | caliente |
| Respuesta de `ingest-location` con `{reparto:{route_open, route_id}}` | `supabase/functions/ingest-location/index.ts` | deploy de edge (sin APK) |
| Chip de salud en Equipo (despacho) | `despacho.html` (`loadRepartoHealth`, `repartoChipHtml`) | caliente |
| CLEAN (filtro + suavizado) | `lib/gps-track.js` | caliente (JS, no escribe) |
| MATCHED local OSM (HMM/Viterbi) — comparación | `lib/gps-match-osm.js`, `tools/reparto-analisis.mjs` | local |
| Headless Java (entrar/salir sin WebView) | `docs/modo-reparto/BackgroundGeolocationHeadlessTask.java.txt` | **APK nuevo, opcional, NO compilado** |
| Medición antes/después | `docs/modo-reparto/medicion.sql` | SELECT |

## Perfiles

| clave | NORMAL (= hoy) | REPARTO | por qué |
|---|---|---|---|
| desiredAccuracy | -1 (HIGH) | -1 | ya es el máximo en Android (NAVIGATION es iOS) |
| locationUpdateInterval / fastest | 30000 / 10000 | 5000 / 5000 | hoy en movimiento sale 1 punto cada 30-40 s ≈ 200 m (2 cuadras): la calle no se puede reconstruir. 5 s ≈ 40 m a 30 km/h |
| distanceFilter | 0 | 0 | por tiempo: parado en la puerta también postea (dwell de auto-entrega) |
| disableStopDetection | true | true | ídem |
| heartbeatInterval | 60 | 60 | respaldo; irrelevante con stop detection apagado |
| preventSuspend | — | — | solo iOS; no aplica |
| batchSync / maxBatchSize | false | true / 50 | en vivo sale de a 1; al volver la red la cola se vacía de a 50 |
| maxRecordsToPersist / maxDaysToPersist | 200 / (1) | 5000 / 3 | 5000 × 5 s ≈ 7 h sin red sin perder puntos. Pilotos conservan 5000 también en NORMAL (no se poda la cola al salir) |

## Señal (sin push, sin toque del cadete)
1. **Respuesta de `ingest-location`** (cada POST nativo): `reparto.route_open` desde `delivery_routes` (índice único parcial por driver). El JS la lee en el evento nativo `http`. **Solo funciona con la WebView viva** (ver informe: con la Activity muerta no hay JS → headless Java = APK).
2. **Red de seguridad** (WebView viva): SELECT de `delivery_routes` + flag al arrancar, al volver al frente y cada 60 s.
3. **Reapertura**: `ready(reset:true)` arranca directo en el modo vigente si no venció el tope.

Salida: ruta cerrada (sweep R-1 cada 2 min) · flag off · tope **90 min sin confirmación, contado SOLO con red** · logout/otra sesión.
Sin señal nunca entra → modo de hoy. Sin Internet: el modo se mantiene, el motor sigue capturando a 5 s y encola en SQLite.

## Piloto / rollback
- Prender a un cadete: `business_config.route_shadow` (jsonb existente, anon-legible desde 00095) → `{"enabled":true,"modo_reparto":{"staff_ids":["<staff.id>"]}}`. `vespa-route-shadow` solo lee `.enabled`.
- Rollback: sacar el id de la lista → en ≤60 s (WebView viva) o en la próxima apertura vuelve a la config de hoy. Sin flag el código no llama nunca a `setConfig`.
- R-1 no se toca: la app solo LEE `delivery_routes` (arnés B11).

## Pruebas
`node test-harness-modo-reparto.mjs [fixtures osm out]` (U1-U12 controlador, B1-B12 app con Transistorsoft simulado, D1 despacho, A1-A3 rutas reales si hay fixture local — no versionado: coords de clientes). Arneses existentes: `test-harness-alerta-urgente.mjs`, `test-harness-navegar-ios.mjs`.
