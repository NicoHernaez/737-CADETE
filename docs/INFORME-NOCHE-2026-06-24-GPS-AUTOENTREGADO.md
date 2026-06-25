# Informe / Context-Pack — Noche de pruebas GPS + Auto-entregado (Manuel)

> **Propósito de este documento:** dejar registrado, con el máximo detalle, todo lo observado la noche
> del 2026-06-24 durante la primera prueba real del auto-entregado. Está escrito para que **cualquier
> agente (Claude u otro) que lo lea tenga el contexto completo como si hubiera presenciado la noche**:
> incluye IDs, timestamps (UTC y local), coordenadas, umbrales, métricas por pedido, el razonamiento
> diagnóstico y cómo reproducir las consultas.

**Fecha:** noche 2026-06-24 → madrugada 2026-06-25 (hora local Argentina = UTC−3).
**Modo de trabajo:** monitoreo en vivo vía REST sobre Supabase (solo lectura, anon key), con agentes
de seguimiento por vuelta. La app NO se modificó esta noche (la compu del negocio quedó en v89; ver §7).

---

## 0. Identidades y referencias técnicas (para reproducir / continuar)

**Proyecto Supabase:** `yfdustfjfmifvgybwinr` · base URL `https://yfdustfjfmifvgybwinr.supabase.co`
**Negocio (7Tres7):** `business_id = d162fbc2-7dfc-4afb-88d0-75c491876ca5`
**Local 7Tres7 (Calle 18 737):** lat `-35.6605061`, lng `-63.7541964`

**Cadetes de esta noche:**
- **Manuel** — `driver_id fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4` · equipo **TCL T506A** (Android 12) · app **build v94** · motor GPS **transistorsoft** (nativo).
- **Suplente** — `driver_id 86c56c1a-c6e6-4dd2-95a5-5af77ef3a807` · `staff.name = "suplente cadete"` (ver §6).

**Tablas relevantes:**
- `delivery_locations` — cada fix GPS aterriza acá. Cols: `driver_id, latitude, longitude, accuracy, speed, heading, battery_level, active_order_ids, created_at`.
- `gps_debug` — eventos de diagnóstico que escribe la WebView directo (NO pasa por el trigger). Cols: `driver_id, info (jsonb: .ev, .build, .accuracy, .ua, .status…), created_at`.
- `delivery_events` — veredictos del auto-entregado. Cols: `order_id, driver_id, business_id, event_type, point_lat, point_lng, dist_to_dest_m, accuracy, arrived_at, dwell_s, gps_healthy, health_detail (jsonb), decided_by, thresholds, created_at`.
- `orders` — pedidos. Cols clave: `order_number, status, driver_id, delivery_address, delivery_lat, delivery_lng, delivering_at, arrived_at, delivered_at, business_id`.
- `business_config` — `id, autodeliver (jsonb)`.
- `staff` — `id, name, role, total_deliveries`.

**Flujo del GPS:** motor nativo transistorsoft → **HTTP POST** → edge function **`ingest-location`** → `insert` en `delivery_locations`. (El `gps_debug` lo escribe aparte la WebView, por eso puede estar vivo aunque `delivery_locations` no reciba nada.) El breadcrumb del mapa usa la edge `snap-to-road`.

**Triggers/funciones del auto-entregado (estado aplicado en la DB):**
- `trg_autodeliver_on_location` (AFTER INSERT en `delivery_locations`) → `trg_fn_autodeliver_on_location()`. **Blindado** con doble `exception when others` (interno por-pedido + externo) → **no puede abortar el insert de GPS**. Recreado/guardado en la migración 74.
- `fn_autodeliver_eval_order(order_id, p_apply, p_shadow)` (migración 65, guards de la 74): núcleo del veredicto.
- `fn_autodeliver_sweep()` (pg_cron cada 2 min): red de seguridad; emite `aviso_sin_confirmar` tras 20 min si el pedido sigue en `wait`.
- `fn_autodeliver_config(business_id)` (migración 73): devuelve config; `RAISE WARNING` (no excepción) si `business_id` NULL.
- Migración 72: `fn_orders_stamp_business_id` (BEFORE INSERT en `orders`).
- ⚠️ Migración 61 (`fn_server_geofence_autodeliver`) está **SUPERSEDIDA / nunca aplicada** — su trigger no existe en la DB. NO confundir.

**Config de auto-entregado vigente esta noche** (`business_config.autodeliver`):
```json
{"enabled": true, "notify_only": true, "enter_m": 50, "exit_m": 150,
 "dwell_s": 45, "acc_max_m": 100, "min_pts": 3, "max_gap_s": 180, "undo_window_s": 300}
```
`notify_only: true` ⇒ el motor **evalúa y registra** un evento `would_deliver`, pero **no marca** el pedido entregado. La lógica del veredicto: detectar **llegada** (un fix a ≤`enter_m` con `accuracy ≤ acc_max_m`) → **permanencia** (`dwell_s`) → **salida** (un fix a >`exit_m`) → chequeo de salud GPS **S1–S5** (pts mínimos, hueco máximo, precisión de llegada/salida, continuidad). Si todo OK ⇒ `would_deliver`; si llegó/salió pero GPS no sano ⇒ `dudoso`; si nunca llegó ⇒ queda en `wait` y el sweep emite `aviso_sin_confirmar`.

**Consulta de diagnóstico (anon key = la misma que está embebida en `index.html`, solo lectura por RLS):**
```bash
# últimos fixes de un cadete
curl -s "$SB/rest/v1/delivery_locations?driver_id=eq.<ID>&select=created_at,latitude,longitude,accuracy,speed&order=created_at.desc&limit=10" \
  -H "apikey: $ANON" -H "Authorization: Bearer $ANON"
# eventos de auto-entregado de un pedido
curl -s "$SB/rest/v1/delivery_events?order_id=eq.<ORDER_ID>&select=*&order=created_at.asc" -H "apikey: $ANON" -H "Authorization: Bearer $ANON"
```

---

## 1. Incidente inicial: "Manuel no se conectaba"

**Síntoma exacto (confirmado por datos, no asumido):** Manuel **logueaba bien** y **tenía pedidos asignados** (estaban en `delivering`), pero **no traqueaba** — su marcador no aparecía/no avanzaba en el mapa. O sea: NO era login, NO era "no le aparecen pedidos"; era puramente que su posición no llegaba a `delivery_locations`.

La sospecha del operador: la sesión de Tanda 1 (auto-entregado), pusheada ~17:00 ART desde otra compu, podría haber roto algo en el camino de escritura en vivo.

### Veredicto: NO se rompió nada con Tanda 1. No se revirtió.

Descartado con evidencia:

1. **Trigger BEFORE INSERT en `orders` (mig 72):** los pedidos seguían entrando normales después de las 17:00 ART, en chorro continuo, todos con `business_id` poblado (`d162fbc2…`). → la creación de pedidos no se rompió.
2. **Trigger AFTER INSERT en `delivery_locations` (auto-entregado):** dos pruebas:
   - **Estructural:** el trigger traga toda excepción (doble `exception when others then return new` + `… then null` interno) → es imposible que aborte un insert de GPS, con cualquier accuracy.
   - **Empírica:** un insert SÍ aterrizó **después** del deploy (un fix coarse de Manuel, accuracy 2000m, a las 23:00:50Z / 20:00 local). Si el trigger abortara inserts, esa fila no existiría.
3. **Dato que cierra:** `delivery_locations` estuvo **seca todo el día**, también en la ventana 14:00–20:00Z (11:00–17:00 ART), o sea **ANTES del deploy**. La sequía precede al deploy → no la causó Tanda 1.

### Causa real del "no conecta": el dispositivo de Manuel

Línea de tiempo (UTC):
- Todo el día: `delivery_locations` vacía.
- **23:00:50Z (20:00 local):** único fix del día pre-recuperación — coarse, accuracy **2000m** (ubicación aproximada).
- **23:52:45–47Z (20:52 local):** `gps_debug` registra `native_ready` + `native_first_fix` con accuracy **14.44m**, build **v94**, motor transistorsoft, `isNativeApp:true`. → La app arrancó y captó un fix preciso **pero no lo posteó** a `delivery_locations`.

**Disparador:** el build **v94** subió la wizard-key de permisos `GPS_PM_SEEN_KEY` de `v1` a `v2`, lo que **resetea el asistente de permisos a CUALQUIER cadete que actualice**. Al actualizar, el TCL de Manuel volvió a necesitar permisos de batería/segundo plano; sumado al battery-killing agresivo del TCL T506A, el motor nativo captaba la posición pero el HTTP POST en background no salía.

### Solución aplicada (en el teléfono de Manuel)
1. Ubicación → "Precisa" + "Permitir siempre".
2. Batería → la app en "Sin restricciones" / no optimizar.
3. Rehacer el wizard de permisos **confirmando manualmente en Ajustes del sistema** (en el TCL el "verde" de la app miente: no garantiza que el deep-sleep esté desactivado).

**Resultado (verificado en vivo):** GPS recuperado de inmediato. Desde ~00:56–00:57Z Manuel postea con precisión **1.4–1.9m** y `gps_debug` muestra `native_http status:201, success:true` de forma continua. Mejor comportamiento desde las sesiones de junio con ubicación aproximada.

> **Nota de radar:** el reset de la wizard-key por v94 afecta a TODO cadete que actualice. Si esta semana
> aparecen varios cadetes "mudos", lo primero a chequear es **"¿rehicieron el wizard tras actualizar?"** —
> NO la feature de auto-entregado.

---

## 2. Las 3 vueltas de la noche (detalle por pedido)

Métricas tomadas de `delivery_events.health_detail` y de cálculo haversine sobre el track real de
`delivery_locations` entre `delivering_at` y `delivered_at`. "Entregado (manual)" = el operador tocó
entregar (status → `delivered`), independientemente del veredicto del motor (que en `notify_only` no actúa).

### Vuelta 1 — 4 pedidos (delivering ~22:06–22:08 local)

**#3255** — `30efefe9-7ed2-4c7d-b09c-4e7a0bf11054` — "Calle 15 973, planta alta entre 18 y 20"
- delivering_at 22:06:20 · **arrived 22:09:29** (arr_dist **36.9m**, arr_acc 8.30m) · **exit 22:11:00** (exit_dist 150.2m, exit_acc 24.05m) · dwell ~90s · **pts 13** · max_gap 52s · gps_healthy **true**
- **Decisión: `would_deliver` ✅** (emitido 22:11:00). Entregado manual 22:28:39.
- *Acierto holgado.*

**#3247** — `2510ce26-9fc5-4263-a3a0-d6c8c8793c54` — "calle 41 885"
- delivering_at 22:06:44 · **arrived 22:19:23** (arr_dist **35.9m**, arr_acc 12.90m) · **exit 22:20:57** (exit_dist 309.3m, exit_acc 13.50m) · dwell ~94s · **pts 3** (mínimo justo) · max_gap 101s · gps_healthy **true**
- **Decisión: `would_deliver` ✅** (22:20:57). Entregado manual 22:28:43.
- *Acierto al límite (pts=3 = `min_pts`).*

**#3253** — `8895c143-a069-4f80-8c99-908f2a30486a` — "calle 405 2516, entre calle 450 y 450 bis" — coords guardadas `-35.6407519, -63.7565273`
- delivering_at 22:07:35 · **arrived NULL** (nunca detectó llegada) · **dist mínima real 606m** (más cerca a las 22:35:44) · al marcar entregado (22:36:23) estaba a ~708m del punto guardado.
- **Decisión: `aviso_sin_confirmar`** (22:28:00, reason `no_arrival`). Entregado manual 22:36:23.
- *Miss por **geocode corrido**: el operador corrigió la dirección a mano porque había geocodeado mal, pero el punto guardado quedó ~600m del lugar real de entrega. NO es falla de GPS (venía preciso 5–14m).*

**#3256** — `95f82215-d694-4655-8790-da9df84f56f3` — "3 Numero 1128. Entre 22 Y 24" — coords `-35.6538868, -63.7577739`
- delivering_at 22:07:59 · **arrived NULL** · **dist mínima real 100m** a las 22:40:41 (¡acc **4.4m**!) · entregado manual 22:47:47.
- **Decisión: `aviso_sin_confirmar`** (reason `no_arrival`).
- *Miss por **muestreo**: pasó a 100m con precisión perfecta, pero ningún fix cayó dentro del radio de 50m. Con fixes cada ~50s y Manuel en moto (~250–400m entre puntos), entró y salió del radio **entre dos fixes**. El geocode acá está bien (pasó pegado); el problema es la frecuencia de muestreo vs el radio.*

### Vuelta 2 — 3 pedidos (delivering ~22:46 local; cierre 23:08:43Z del último)

**#3261** — `5602e776-4819-4e34-8925-c8648ca61910`
- **arrived 22:48** · **dist mínima ~17m** (arr_dist_m 19.5) · gps_healthy **true**.
- **Decisión: `would_deliver` ✅** (único de la vuelta). Entregado manual.
- *Acierto correcto.*

**#3259** — `9aae02fc-8274-4491-bd11-69642b450826`
- **dist mínima ~6m** (22:58:09, acc 18m), **parado ~7 minutos encima del destino**, precisión buena.
- **Decisión: NINGÚN evento** (ni `would_deliver` ni `aviso`). Entregado manual.
- *⚠️ **Fallo de lógica del motor.** No es geocode (estaba encima) ni muestreo (sobraban fixes dentro del radio). Causa probable: el `would_deliver` exige el ciclo completo enter→dwell→**EXIT** (>150m); si el operador marca entregado a mano antes de que Manuel se aleje 150m, el eval se frena (`status` ya no es `delivering`, guard de skip) y nunca confirma. Este era el caso MÁS fácil de los tres y se perdió. Ver §4 causa 3.*

**#3258** — `45586db9-5264-469e-be14-71c4b672da91`
- **arrived NULL** · **dist mínima 668m** (22:54:58, acc 29m) · cerrado manual ~23:08:43.
- **Decisión: `aviso_sin_confirmar`** (reason `no_arrival`).
- *Miss por **geocode corrido** (>300m). Manuel nunca pasó cerca del punto guardado.*

### Vuelta 3 — 2 pedidos (delivering ~23:10–23:11 local)

**#3262** — `5746abca-0eaf-48a9-966f-e93e0c3c4c2a` — dest `-35.6616759, -63.7575944`
- **arrived 23:14:16** (arr_dist **14.1m**, arr_acc 16.48m) · **exit 23:15:39** · dwell ~83s · **pts 4** · max_gap 54s · gps_healthy **true** · dist mínima real **14.1m** (coincide con arr_dist_m → consistencia validada).
- **Decisión: `would_deliver` ✅** (23:15:39). Entregado manual 23:18:40.
- *Acierto.*

**#3263** — `3f9b787e-4899-44b8-b3f4-48b10205a798` — dest `-35.6592362, -63.7762060`
- **dist mínima 9.7m** (fix de llegada, acc 37.48m), `arrived_at` marcado a tiempo. Entregado manual **23:22:34**.
- **Decisión: NINGÚN evento** — el operador cerró **antes** de que el motor disparara (el `would_deliver` se emite al salir del geofence, y Manuel se quedó parado encima del destino hasta el cierre manual).
- *No es falla de GPS ni geocode: llegó perfecto. El humano fue más rápido que el ciclo dwell+exit.*

---

## 3. Resultado consolidado (9 pedidos en 3 vueltas)

| Resultado | Cantidad | Pedidos |
|---|---|---|
| **`would_deliver` válidos** (sanos, hubiera auto-entregado bien) | **4** | #3255, #3247, #3261, #3262 |
| Miss por **geocode corrido** (>300m) | 2 | #3253, #3258 |
| Miss por **muestreo** (pasó cerca, ningún fix en radio) | 1 | #3256 |
| **Cerrado a mano antes del veredicto** (no es falla de GPS/geocode) | 2 | #3259, #3263 |

**Validación clave:** los 4 `would_deliver` coincidieron exactamente con los pedidos que el operador
marcó entregados a mano → **cero falsos positivos**. El motor decidió bien cada vez que tuvo los datos.

**La feature funciona.** El cuello de botella no es el auto-entregado en sí, sino tres problemas
separados, cada uno con su fix (§4).

---

## 4. Las 3 causas de miss y su fix de raíz

1. **Geocode corrido** (#3253, #3258). El destino se resuelve a un punto a cientos de metros del real
   → el cadete nunca entra al radio porque el radio está en el lugar equivocado.
   **Fix:** seguir cerrando la capa de normalización de direcciones de General Pico (Vespa). Estos dos
   casos son material de prueba real para esa capa.

2. **Muestreo vs radio del geofence** (#3256). Fixes cada ~50s + moto = ~250–400m entre puntos; el cadete
   entra y sale del radio de 50m **entre dos fixes** y no queda registrado.
   **Fix robusto:** evaluar el **segmento entre puntos consecutivos** contra el destino (¿la línea
   fix A → fix B pasa a <50m?), no solo los vértices. **Alternativa:** subir la frecuencia de muestreo
   del motor nativo cuando el cadete está a <300m de un destino pendiente.

3. **Ciclo enter→dwell→exit incompleto** (#3259; latente en #3263). El `would_deliver` exige que el
   cadete **salga** del radio (>150m). Si el operador marca entregado a mano antes de que se aleje, el
   eval se frena (el pedido deja de estar en `delivering`) y nunca confirma — aunque el cadete haya
   estado clavado en la puerta.
   **Fix:** permitir confirmar por **permanencia sola** (parado N minutos / N puntos dentro del radio =
   llegó), sin exigir la salida. Esto recupera el caso más fácil (cadete parado en el destino).

---

## 5. Continuidad del GPS de Manuel (post-recuperación)

- **Sin cortes sostenidos** (>3 min) en ninguna de las 3 vueltas.
- Intervalo típico entre fixes: **~25–60s** (peor brecha observada 60s, yendo en moto). Muy por debajo
  del `max_gap_s=180` del motor.
- Precisión: **2–10m parado**, 5–28m en marcha, picos transitorios hasta 87m (siempre < `acc_max 100m`).
- El motor nativo transistorsoft posteó con `status:201` de forma continua. El TCL aguantó bien tras
  rehacer permisos.

---

## 6. Teléfono suplente (prueba A/B abortada)

Se intentó comparar dos equipos en el mismo bolsillo (el TCL de Manuel vs un suplente) para medir
calidad de GPS lado a lado. El suplente loguea como `staff` "suplente cadete" (`driver_id 86c56c1a`).

**No dio resultado: al suplente NO se le cargó saldo → no tenía datos móviles.** Sin conexión la app no
puede postear al servidor aunque el GPS del equipo funcione; dejó de aparecer apenas se quedó sin datos
(último post ~22:45 local). **No es problema del equipo ni del GPS, es conectividad.** Queda pendiente
repetir la comparación con el suplente con datos cargados (y, idealmente, logueado con una cuenta de
cadete distinta a Manuel para poder separar los dos tracks).

---

## 7. Pendientes para la sesión de deploy

- [ ] **Trail del mapa (`encargado.js` → `_updateBreadcrumb`):** hoy usa ventana fija de 30 min
      (`since = now - 30min`) y arrastra el recorrido de la vuelta anterior, ensuciando el mapa. **Fix:**
      atar el trail a la vuelta actual (arranque = `delivering_at` más viejo de los pedidos en camino;
      borrar el breadcrumb cuando el cadete no tiene pedidos en `delivering`).
- [ ] **Geofence por segmento** o muestreo más denso cerca del destino (causa #2 de §4).
- [ ] **Confirmar por permanencia sola** en `fn_autodeliver_eval_order` (causa #3 de §4).
- [ ] **Capa de direcciones GP / Vespa:** seguir cerrando geocodes corridos (causa #1 de §4).
- [ ] **Compu del negocio en v89:** está atrasada respecto a producción (origin/main). `git pull`
      pendiente, a hacer en su propio momento (no mezclar con incidentes).
- [ ] **Sacar `notify_only`** cuando los fixes de §4 estén — recién ahí el motor actúa solo.

---

## 8. Veredicto de la noche

- El incidente "Manuel no conecta" **no lo causó Tanda 1**; fue el dispositivo (permisos reseteados por
  v94 + battery del TCL). Resuelto rehaciendo permisos.
- El **auto-entregado funciona**: 4/4 veredictos correctos, cero falsos positivos.
- Lo que falta no es la feature, son **3 problemas de borde bien identificados** (geocode, muestreo,
  ciclo del motor), cada uno con su fix de raíz.
- Esta noche de pruebas cumplió su objetivo: dio el **mapa real de qué falta** antes de activar el
  modo autónomo.

---

*Generado a partir del monitoreo en vivo de la noche 2026-06-24 (datos REST de `delivery_locations`,
`delivery_events`, `orders`, `gps_debug`, `business_config`, `staff`).*
