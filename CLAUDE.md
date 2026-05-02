# 737-CADETE — Instrucciones para Claude

## Contexto
App de delivery para cadetes/repartidores de 7Tres7 (restaurante en General Pico, La Pampa).
Cierra el ciclo: Online/Caja crean pedido -> Caja confirma -> **Cadete entrega**.

- **Repo:** `NicoHernaez/737-CADETE`
- **Deploy:** Vercel (737-cadete.vercel.app)
- **Stack:** HTML single-file + Tailwind CDN + Leaflet maps + Supabase JS v2
- **Supabase:** `yfdustfjfmifvgybwinr` (compartido con todo el ecosistema 7Tres7)
- **Patrón:** mismo que los otros repos (Caja, Online, Mozo) — HTML monolítico, sin build step

## Arquitectura

```
index.html          — App cadete (login, pedidos, entrega, settlement)
encargado.js        — Panel desktop para Nico (Fleet map, Heatmap, Editor zonas)
geofence.js         — GPS enter+exit auto-confirm delivery (50m radius, 30s min)
geocoding.js        — Nominatim geocoder con cache localStorage (1.1s rate limit)
barrios.js          — Polígonos de barrios hardcodeados (legacy, reemplazado por DB)
heatmap.js          — Mapa de calor (legacy, integrado en encargado.js)
sw.js               — Service Worker PWA (network-first, cache fallback)
database/           — Migrations SQL
```

## Roles

- **Cadete** (rol `cadete`/`Cadete` en `staff`): Ve sus pedidos asignados, navega, confirma entrega. GPS se activa al loguearse.
- **Encargado** (tel `2302515656`, Nico): Panel desktop con mapa Fleet (cadetes en tiempo real, destinos, entregas), Heatmap, Editor de zonas.

## Flujo del cadete

1. Login con teléfono (8+ dígitos) — sin PIN por ahora
2. GPS background arranca automático (watchPosition + keepalive cada 20s)
3. Ve pedidos asignados por Caja (filtro: `driver_id` o `assigned_to`, hoy, no cancelados)
4. "Navegar" abre Google Maps, "Entregado" auto-detecta zona por distancia haversine al local
5. Geofence arranca para el primer pedido activo (auto-confirm al salir después de 30s adentro)
6. Settlement muestra desglose por forma de pago y cálculo de rendición

## Zonas de delivery

4 zonas circulares desde el local (Calle 18 n 737):
- Zona 1: 1500m, sin recargo
- Zona 2: 2200m, +$500
- Zona 3: 2800m, +$1000
- Zona 4: 3500m, +$1500

Auto-detección: geocodear dirección -> haversine al local -> zona más chica que contenga el punto.
Base pay cadete: $3000/entrega + bonus de zona.

## DB tables relevantes

- `staff` — cadetes con `phone`, `pin_hash`, `driver_status`, `last_location_lat/lng/at`
- `orders` — `driver_id`, `assigned_to`, `delivered_at`, `delivery_zone_id`, `delivery_lat/lng`
- `delivery_zones` — círculos con `polygon: {type:"circle", center, radius}`, `surcharge`
- `delivery_locations` — ring buffer GPS (para tracking histórico, fase futura)
- `delivery_settlements` — cierres de turno con balance
- `geocode_cache` — cache de Nominatim geocoding (339+ direcciones)

## Limitaciones actuales (GPS)

El tracking GPS depende de que Chrome esté abierto con la app visible. Cuando el cadete bloquea pantalla o minimiza Chrome, el navegador throttlea/mata `watchPosition`. El keepalive (getCurrentPosition cada 20s) mitiga parcialmente pero no resuelve.

## PRIORIDAD: App nativa + mapa offline

### Por qué es necesario
- Los cadetes no siempre tienen crédito/datos en el teléfono
- El navegador no puede mantener GPS en background de forma confiable
- La app necesita funcionar sin conexión a internet para navegación

### Lo que hay que implementar

**1. Convertir a app nativa (Capacitor/Ionic o React Native)**
- Wrap del HTML actual con Capacitor (menor refactor) O reescribir en React Native
- Plugin de geolocation nativo: GPS corre en background service, no se throttlea
- Push notifications nativas para pedidos nuevos (reemplazar vibración web)
- Capacitor es el camino más rápido: misma base HTML, solo agregar native shell

**2. Mapa offline**
- Descargar tiles de OpenStreetMap/Google Maps de la zona de General Pico para uso offline
- Usar MBTiles o similar para almacenamiento local
- Leaflet soporta tile layers offline con plugins (leaflet-offline, localforage)
- Área a cachear: ~10km alrededor del local (-35.66, -63.75), zoom levels 12-18
- Alternativa más simple: cachear solo las rutas frecuentes en el Service Worker

**3. Modo offline completo**
- Cachear pedidos asignados en localStorage/SQLite cuando hay conexión
- Queue de updates (entrega confirmada, ubicación) que se sincroniza al recuperar red
- Indicador visual de "sin conexión" + "pendiente de sincronizar"
- La navegación GPS funciona sin internet si los tiles están cacheados

**4. Distribución**
- Android: APK via Capacitor -> distribuir por WhatsApp o link directo (no necesita Play Store)
- iOS: TestFlight o ad-hoc (si hay iPhones)
- Auto-update: Capacitor Live Update o simplemente re-buildear y redistribuir

### Stack sugerido para nativa
```
Capacitor 5+ (wrap del HTML existente)
@capacitor/geolocation (background GPS)
@capacitor/local-notifications (pedido nuevo)
@capacitor/network (detectar offline)
leaflet-offline + localforage (tiles offline)
```

## Convenciones

- No exponer `total_orders` como número visible al operador (Nico). Solo tono cálido por segmento.
- El usuario (Nico) quiere que Claude EJECUTE, no guíe paso a paso.
- Service Worker cache version debe bumpearse en cada deploy (sw.js `CACHE` + index.html `build-id`).
- Siempre editar tanto el repo como verificar que el push llegue a Vercel.

## Fixes registrados

### 2026-05-02 — encargado.js trip_fee dinámico desde DB (commit `0e40446`)

**Síntoma**: el operador (rol encargado, tel `2302515656`) actualizó la
tarifa por viaje de Cami de $3000 a $3500 desde el admin staff. La
vista mobile del cadete (index.html) ya mostraba $3500 (lee
`staff.trip_fee` de la DB). Pero al abrir desde su celular el panel
Fleet → cadete detail, el encargado seguía viendo "Base 2 entregas x
$3.000" → balance $11.000 vs $10.000 que veía Cami en su mobile.

**Causa raíz**: `encargado.js` tenía `const BASE_PAY = 3000` hardcoded
en la sección "Cadete Detail Panel" (línea 1220) y `runningPay += 3000
+ surcharge` (línea 400 del mapa). Inconsistente con la mobile que sí
leía DB.

**Fix**:
- `_openCadeteDetail` agrega `trip_fee` al SELECT de `staff` y usa
  `cadeteTripFee = parseFloat(cadete.trip_fee ?? BASE_PAY_FALLBACK)`.
- `BASE_PAY` constante renombrada a `BASE_PAY_FALLBACK = 3500` (default
  si DB tiene NULL).
- `runningPay` del mapa actualizado a $3500 default (refactor mayor para
  per-cadete fee en el mapa queda fuera de scope; el caso crítico es
  el panel detalle de rendición individual).
- `sw.js` CACHE `v19 → v20`.
- `index.html` `build-id` meta `2026-04-19-v14` → `2026-05-02-v20`.

**Lección**: el constante `BASE_PAY_PER_DELIVERY = 3500` ya estaba
correcto en `index.html` línea 775 desde un fix previo, pero
`encargado.js` quedó atrás. Cualquier ajuste de tarifa requiere
revisar AMBOS archivos. Idealmente ambos leen DB y la constante es
solo fallback — esa es la dirección del fix actual.

**Reset.html** ya existía del commit `0150622` para forzar unregister
del SW en cadetes con caché vieja. Útil ante "no veo el cambio".
