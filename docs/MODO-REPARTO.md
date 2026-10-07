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

**Telemetría sin red (7-oct, recuperación):** los eventos `reparto_*` de `gps_debug` emitidos sin Internet se perdían
(el insert fallaba y nadie reintentaba) → el despacho nunca veía un "GPS apagado" ocurrido sin señal. Ahora quedan en una
cola local (`cadete_reparto_logq_v1`, tope 50) con su hora real (`info.at`) y suben **en orden** antes del siguiente evento
`reparto_*`. Solo se encola el fallo de red (status 0); un rechazo de la base no traba la cola. El despacho ordena por
`info.at`. Arnés B13. Límite honesto: mientras el teléfono está sin red, el despacho no puede saberlo en vivo (ve "0 puntos").

Salida: ruta cerrada (sweep R-1 cada 2 min) · flag off · tope **90 min sin confirmación, contado SOLO con red** · logout/otra sesión.
Sin señal nunca entra → modo de hoy. Sin Internet: el modo se mantiene, el motor sigue capturando a 5 s y encola en SQLite.

## Piloto / rollback
- Prender a un cadete: `business_config.route_shadow` (jsonb existente, anon-legible desde 00095) → `{"enabled":true,"modo_reparto":{"staff_ids":["<staff.id>"]}}`. `vespa-route-shadow` solo lee `.enabled`.
- Rollback: sacar el id de la lista → en ≤60 s (WebView viva) o en la próxima apertura vuelve a la config de hoy. Sin flag el código no llama nunca a `setConfig`.
- R-1 no se toca: la app solo LEE `delivery_routes` (arnés B11).

## Diagnóstico etapa 1 = fase MATCHED (una sola herramienta)
`tools/reparto-analisis.mjs` es a la vez la fase MATCHED del modo reparto y el diagnóstico de reconstrucción del recorrido.
Regla: **primero snap-to-road existente** (edge, Google Roads). El matcher OSM local (`lib/gps-match-osm.js`) corre
**solo con evidencia** en esa ruta: sin snap guardado, o snap con > 10 % de la línea fuera de calle (`UMBRAL_OFF_PCT`, calibrado 7-oct con A1–A3: ver "Calibración del umbral"). `FORZAR_OSM=1`
para comparar a propósito. Cada ruta sale con su `veredicto`. La red OSM se usa siempre, pero solo como regla de medir.

## Pruebas
`node test-harness-modo-reparto.mjs [fixtures osm out]` (U1-U12 controlador, B1-B12 app con Transistorsoft simulado, D1 despacho, A1-A3 rutas reales si hay fixture local — no versionado: coords de clientes). Arneses existentes: `test-harness-alerta-urgente.mjs`, `test-harness-navegar-ios.mjs`.
Corren también en la nube: Playwright = `PW_PATH`, o la ruta de la PC de casa en Windows, o `playwright` global (con `NODE_PATH=$(npm root -g)`).
Resultado 7-oct en la nube: modo-reparto 27/27 (A* sin fixture), alerta-urgente 33/33, navegar-ios 36/36.

## Calibración del umbral OSM (7-oct-2026, PC de casa, A1–A3 = 3 rutas reales de J7 del 6/7-oct)

| Ruta | min / pedidos | Google snap fuera de calle (línea) | Vértices de Google a > 18 m de OSM (piso) | OSM matched |
|---|---|---|---|---|
| A1 | 13 / 2 | 15,7 % | 0,0 % | 0 % |
| A2 | 22 / 3 | 26,6 % | 0,0 % | 0 % |
| A3 | 67 / 7 | 23,4 % | 7,4 % (5,9 % a > 25 m: calles que faltan en OSM) | 0 % (1 corte, 2 sin emparejar) |

- **Piso** (una línea que sí va por la calle): 0–7,4 %. Lo marca la red OSM incompleta, no el GPS.
- **Fallas** (snap de Google con `interpolate=false`, une con rectas que cruzan manzanas): 15,7–26,6 %.
- **Umbral = 10 %**: deja margen sobre el piso y queda por debajo de la falla más chica. Con 5 % una ruta bien pegada que pase por zonas sin mapear dispararía OSM sin motivo.
- Límite: n = 3 y las tres son fallas de Google. Recalibrar cuando haya snaps buenos (p. ej. `interpolate=true`) o rutas en otra zona.
- Reproducir: `FORZAR_OSM=1 node tools/reparto-analisis.mjs <fixtures> <osm.json> <out>` (fixtures fuera del repo: coords de clientes).
