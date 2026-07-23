# GPS Replay — "Ver el turno" (estilo Flightradar) — SPEC EN PAPEL (DRAFT)

> **Estado: 🍰 DRAFT / postre. NADA construido. NO commitear código por esta spec.**
> Prioridad **detrás de F0 (multi-tenant) y del piloto** — es marca/deleite, no camino
> crítico. Este documento es la spec en papel para cuando toque; escrito por el agente de
> documentación con lo que YA existe en el repo (Fleet/Leaflet + breadcrumb snap-to-road +
> Histórico), sin inventar infra.
>
> Idea de Nico, dictada "estilo Flightradar": apretar un botón en el Histórico y **ver
> reproducirse la noche** de un turno real sobre el mapa — trazas dibujándose, pins de
> entrega apareciendo con su hora, velocidad ajustable. Read-only puro. Bonus: que corra
> limpio a pantalla completa para grabarlo con el celu → **el primer video de Cadete OK**
> ("la noche de un viernes en 22 segundos").

---

## 1. Objetivo + alcance v0

**Objetivo.** Reproducir en **time-lapse** el recorrido real de los cadetes de **un turno
elegido**, sobre el mapa Leaflet del panel encargado. Es una lectura visual del pasado
(no tiempo real, no edición): las trazas se dibujan progresivamente sobre una línea de
tiempo, los pins de entrega aparecen en el instante en que ocurrieron, y hay controles de
play/pausa/velocidad/scrubber. Sirve para dos cosas:

1. **Entender el turno de un vistazo** — dónde se concentró, tiempos muertos, zonas.
2. **Marca / building in public** — grabar la pantalla y publicar el primer video de
   Cadete OK.

**Alcance v0 (lo que SÍ entra):**
- **Read-only total** sobre `delivery_locations` (ring buffer GPS) + `orders` (entregas).
  **Cero escrituras**, cero triggers, cero edges nuevos, ningún cron. No toca el flujo del
  cadete ni el auto-entregado.
- **Un turno por vez**, seleccionado con **fecha + shift (mediodía / noche / todo)** —
  reusando los mismos filtros que ya tiene el tab Histórico.
- **Uno o varios cadetes** dentro de ese turno (todos por defecto; opción de filtrar a un
  cadete, reusando el dropdown de cadetes del Histórico).
- Reproducción con **velocidad ajustable 30x–120x**, play/pausa, scrubber, y una etiqueta
  de "hora del turno" que avanza (ej. `21:14`).
- **Modo "exportable" / pantalla completa**: el replay corre limpio, sin el chrome del
  panel, para grabarlo.

**Alcance v0 (lo que NO entra) — ver §9.**

---

## 2. Dónde vive

Nuevo botón **"▶ Ver el turno"** en el tab **📊 Histórico** del panel encargado
(`encargado.js`), junto a los filtros / al lado de "Exportar CSV". Solo lo ve el
encargado (mismo gate `phone === '2302515656'` que el resto de los tabs admin).

Al apretarlo, el replay se dibuja **sobre el mapa Leaflet** — se reusa el mapa que hoy
usa Fleet (`_map`). El tab Histórico hoy es tabla + filtros y no monta mapa; el replay
abre un **overlay/panel de reproducción** que instancia (o reusa) un contenedor Leaflet
centrado en General Pico. Decisión de implementación diferida (montar un `_map` propio del
replay vs. reusar el de Fleet); a nivel spec basta con "un mapa Leaflet a pantalla del
panel".

---

## 3. Fuentes de datos exactas (read-only)

Todo sale de dos tablas que YA existen. **Nombres de columna reales verificados en el
repo** (ojo: el ring buffer usa `latitude`/`longitude`/`created_at`, NO `lat`/`lng`/
`recorded_at`).

### 3.1 `delivery_locations` — el track GPS (la traza)
Ring buffer donde `watchPosition` del cadete inserta ~cada 15s (ver CONTEXT-PACK §2.4).
Columnas que consume el replay:

| Columna | Uso en el replay |
|---|---|
| `driver_id` (uuid → `staff.id`) | Agrupa la traza por cadete; color por cadete. |
| `latitude`, `longitude` (numeric) | Vértices de la polilínea. |
| `created_at` (timestamptz) | **Eje temporal** de la reproducción. |
| `accuracy` (numeric) | Filtrar fixes basura (ej. `accuracy > 200m` = triangulación WiFi/celda, ver caso Manuel 4-jun) antes de dibujar. Opcional en v0, recomendado. |

Query base (patrón idéntico al breadcrumb `_updateBreadcrumb`, pero por **ventana del
turno** en vez de "últimos 30 min"):

```
_db.from('delivery_locations')
  .select('driver_id, latitude, longitude, created_at, accuracy')
  .gte('created_at', turnoStartUtc)
  .lte('created_at', turnoEndUtc)
  .order('created_at', { ascending: true })
  // + .eq('driver_id', X) si se filtró a un cadete
```

> ⚠️ **Cap 1000 de PostgREST (regla transversal de memoria).** Un turno con varios cadetes
> a 1 fix/15s puede pasar **holgadamente las 1000 filas** (5 cadetes × 4h × 4/min ≈ 4.800).
> La query DEBE paginar con el helper **`_fetchAllPaged`** que ya existe en `encargado.js`
> (`.range()` + `.order('id')`), NUNCA `.limit(5000)` (que es falsa protección, no sube el
> cap). Ver §7.

### 3.2 `orders` — las entregas (los pins que aparecen)
Los pedidos entregados en ese turno, para que sus pins "caigan" en el mapa en el momento
de `delivered_at`. Se reusa **la misma query "Por pedido" del Histórico** (`_loadHistoricoData`,
vista `pedidos`):

| Columna | Uso |
|---|---|
| `delivered_at` (timestamptz) | Instante en que aparece el pin en la reproducción. |
| `delivery_lat`, `delivery_lng` | Posición del pin de entrega. |
| `driver_id` / `assigned_to` | Color/atribución del pin al cadete. |
| `order_number`, `delivery_address`, `total`, `payment_method`, `delivery_zone_id` | Popup del pin (opcional, útil en modo no-export). |

Filtros: `delivery_type='delivery'`, `status='delivered'`, `driver_id not null`,
ventana temporal del turno (mismo `_histDateFilter`). Un pedido sin coords
(`delivery_lat/lng` null) no dibuja pin — se cuenta pero no se pinta (o se lista aparte).

### 3.3 Cómo se selecciona "el turno"
**No se inventa selector nuevo — se reusan los filtros del Histórico:**
- **Fecha:** el mismo `hist-day` (día puntual `YYYY-MM-DD`).
- **Turno:** el mismo `hist-shift` (`mediodia` / `noche` / `all`).
- **Cadete:** el mismo `hist-cadete` (todos, o uno).

La conversión fecha+shift → ventana `[turnoStartUtc, turnoEndUtc]` reusa la lógica de
`_histDateFilter` (rango de 24h en ART, UTC-3, para no perder entregas de la madrugada) y
**acota por franja horaria del shift**. Mediodía vs. noche: los settlements y crons ya
manejan estas franjas (`auto-close-shifts`, día operativo 6 AM); el replay toma esos
mismos bordes de turno. `all` = las dos franjas del día.

> Nota: `delivery_locations` no tiene columna `shift` — el recorte por turno es
> **temporal** (por `created_at` dentro de la franja horaria). Los `orders` tampoco;
> se recortan por `delivered_at`. La franja horaria del shift es la fuente de verdad del
> corte, igual que en el cron de auto-close.

---

## 4. Diseño de la reproducción

### 4.1 Modelo de datos en memoria (armado 1 vez al abrir)
Al apretar "▶ Ver el turno", con los datos ya traídos y paginados:

1. **Track por cadete:** para cada `driver_id`, su lista de fixes ordenada por
   `created_at` ASC → `[{ t, lat, lng, acc }]`. Se filtra `accuracy` alta y outliers de
   salto imposible (ver §7).
2. **Entregas:** lista de `{ t: delivered_at, lat, lng, driver_id, meta }`.
3. **Línea de tiempo global:** `t0 = min(created_at, delivered_at)` del turno,
   `t1 = max(...)`. La reproducción mapea el rango real `[t0, t1]` (ej. 4 horas reales) a
   una duración de video corta según la **velocidad** (a 120x, 4h → 2 min; a 30x → 8 min).

### 4.2 Reloj virtual + interpolación
- Un **reloj virtual** `tNow` avanza de `t0` a `t1`. En cada frame (rAF, ~60fps):
  `tNow += dtReal * speed` (speed ∈ [30, 120]).
- **Dibujado incremental de la traza:** por cada cadete, se pinta la polilínea desde `t0`
  hasta `tNow`. El último tramo se **interpola** entre los dos fixes que rodean a `tNow`
  (`lerp` lineal por tiempo) para que el "avión" (marker del cadete) se deslice suave y no
  salte de fix en fix. Se reusa el look de **cola de cometa** del breadcrumb actual
  (opacidad/grosor crecientes hacia el punto más nuevo, `_updateBreadcrumb` §880-950) —
  color por cadete.
- **Marker "cabeza"** por cadete (la moto) en la posición interpolada de `tNow`, con la
  misma animación CSS suave que Fleet (`transition: transform … linear`).

### 4.3 Aparición de pins de entrega por timestamp
- Cada entrega aparece cuando `tNow >= delivered_at`: se hace **caer/pulsar** el pin
  (animación CSS breve) en `delivery_lat/lng`, del color del cadete. Queda fijo el resto
  del replay.
- Contador en vivo: "Entregas: N" que sube a medida que caen los pins.
- En modo no-export, el pin tiene popup (número, dirección, total, pago). En modo export
  el popup queda apagado (limpieza visual).

### 4.4 Controles
- **Play / Pausa.**
- **Scrubber** (barra de progreso): arrastrable → setea `tNow` a cualquier instante; la
  traza y los pins se **recomputan** al valor scrubbeado (redibujar hasta `tNow`, mostrar
  solo las entregas con `delivered_at <= tNow`).
- **Velocidad 30x / 60x / 120x** (slider o 3 botones). Cambiar velocidad no reinicia:
  solo cambia el factor del reloj virtual.
- **Etiqueta de hora del turno** grande (ej. `Vie 11-jul · 21:14`) — clave para que el
  video "cuente" la noche.
- Reinicio (⟲ vuelve a `t0`).

### 4.5 Snap-to-road: opcional y apagado por defecto
El breadcrumb vivo suaviza la traza con el edge `snap-to-road` (Google Roads API). Para el
replay v0 **por defecto NO se llama snap-to-road**:
- Un turno tiene miles de puntos → snap-to-road topa en **100 puntos por request** y
  cuesta cuota Google; llamarlo en masa es caro y lento.
- El replay es narrativo, no forense: la traza cruda + interpolación temporal ya se ve
  bien.
- Queda como **toggle opcional** ("ajustar a la calle") que, si se activa, snapea por
  **chunks de ≤100 puntos** y cachea (mismo patrón `_snapCache` del breadcrumb). Diferido:
  encenderlo solo si la traza cruda se ve fea en el video.

---

## 5. Qué se reusa vs. qué es nuevo

### Se reusa (ya existe en el repo)
- **Leaflet + el mapa del panel** (`_map`, tiles, centro General Pico).
- **Look de traza "cola de cometa"** de `_updateBreadcrumb` (opacidad/grosor por tramo,
  `L.layerGroup`, colores por cadete).
- **`snap-to-road`** (edge ya deployado) — opcional, por chunks, apagado por defecto.
- **Filtros del Histórico** (`hist-day`, `hist-shift`, `hist-cadete`) + `_histDateFilter`
  (ventana ART) + dropdown de cadetes (`staff` role cadete/Cadete, is_active).
- **Query "Por pedido"** de `_loadHistoricoData` para las entregas.
- **`_fetchAllPaged`** para no morir en el cap de 1000 filas.
- **Marker animado** de Fleet (transición CSS suave).
- **Colores por cadete** ya asignados en Fleet.

### Nuevo (a construir cuando toque)
- **Reloj virtual + loop rAF** con interpolación temporal entre fixes.
- **Dibujado incremental** hasta `tNow` (vs. el breadcrumb que pinta un set fijo).
- **UI de controles**: play/pausa/scrubber/velocidad/etiqueta-hora.
- **Query por ventana de turno** en `delivery_locations` (el breadcrumb es "últimos 30
  min de un cadete"; acá es "todo el turno, uno o varios cadetes", paginada).
- **Animación de aparición** de pins por timestamp.
- **Modo pantalla completa / export** (§6).
- **Downsampling / limpieza** de la traza (§7).

---

## 6. Modo "exportable" / pantalla completa

Bonus de marca. Un botón **"🎬 Modo limpio"** que:
- Lleva el mapa + reproducción a **pantalla completa** (Fullscreen API o un overlay
  `position:fixed` que tapa todo), **sin** el chrome del panel: sin tabs, sin sidebar, sin
  filtros, sin tabla. Solo mapa + traza + pins + la **etiqueta de hora** + un wordmark
  discreto "Cadete OK" en una esquina (marca).
- Popups de pin apagados, controles minimizados/ocultables (para que no ensucien la
  grabación; se pueden ocultar tras el play).
- Corre el replay de punta a punta a la velocidad elegida.
- **La grabación en sí NO se construye en v0.** Nico apunta el celu o usa un
  screen-recorder de escritorio. Con eso alcanza para el primer video ("la noche de un
  viernes en 22 segundos"). La exportación automática a `.mp4`/`.gif` queda **fuera de
  alcance** (§9).

Guía de encuadre (para el harness §8): a **120x**, un turno de ~3-4h entra en ~1.5-2 min;
subir a 60x si se quiere "respirar" las entregas. La etiqueta de hora es lo que le da
narrativa al clip.

---

## 7. Performance

Un turno puede traer **miles de fixes** (5 cadetes × 4h ≈ varios miles). Sin cuidado, el
navegador sufre. Medidas de la spec:

1. **Paginación obligatoria** (`_fetchAllPaged`) para superar el cap de 1000 filas de
   PostgREST — si no, se dibuja un turno truncado y el video "miente" (regla de memoria
   `feedback_supabase_1000_row_cap`).
2. **Downsampling de la traza para dibujar:** no hace falta pintar 4.800 vértices. Reducir
   con Douglas-Peucker (o "1 punto cada N segundos") a unos cientos de vértices por cadete
   preservando la forma. La interpolación temporal usa los fixes crudos (para el reloj),
   pero la **polilínea dibujada** puede ir downsampleada.
3. **Filtro de basura GPS:** descartar fixes con `accuracy` alta (ej. `> 150–200m` =
   triangulación WiFi, caso Manuel adentro del edificio) y saltos imposibles (velocidad
   implícita > X km/h entre dos fixes = outlier). Sin esto la traza tiene "teletransportes".
4. **requestAnimationFrame**, no `setInterval`: un solo loop que avanza el reloj y redibuja
   solo lo que cambió (el último tramo + cabezas + pins nuevos). No recomputar toda la
   polilínea cada frame salvo en scrub.
5. **Redibujar incremental:** en play normal solo se extiende la traza; el recompute total
   (desde `t0`) se hace solo al **scrubbear**.
6. **Un turno, no la historia:** la ventana temporal acotada es la que mantiene el volumen
   manejable. Multi-turno queda fuera (§9) justamente por esto.
7. **snap-to-road apagado por defecto** (§4.5) — evita miles de llamadas y la cuota Google.

---

## 8. Plan de verificación (harness — molde de trabajo del equipo)

Molde dictado por Nico: **turno real de Manuel → captura/gif → dale de Nico → deploy.**

1. **Elegir un turno real bueno:** una **noche de viernes de Manuel** (Manuel = ~74% de las
   entregas de junio, GPS vivo, varias entregas, movimiento rico). Fecha + shift `noche`.
2. **Correr el replay** sobre ese turno en local, contra la DB real (read-only, cero
   riesgo): verificar que
   - la traza se dibuja progresivamente y sigue calles plausibles,
   - los pins caen en el instante correcto (cotejar `delivered_at` con el reloj),
   - el conteo de entregas coincide con el Histórico "Por pedido" del mismo turno,
   - a 120x el turno entra en ~1-2 min sin lag.
3. **Capturar un gif / screenshots** del replay (modo limpio) → adjuntar en la carpeta
   `screenshots/` (patrón del repo, ej. `gps-replay-manuel-viernes.gif`).
4. **Dale de Nico** sobre el gif (estética, velocidad, qué mostrar/ocultar).
5. **Deploy** (bump `sw.js` CACHE + `index.html` build-id, como toda entrega del repo).

Chequeos de sanidad read-only (no debe escribir NADA): antes/después del replay,
`delivery_locations` y `orders` intactas (snapshot count), `staff.last_location_*` sin
tocar (a diferencia del wizard, que a propósito NO reusa `delivery_locations` para no mover
el marker vivo — mismo cuidado acá: **el replay solo lee**).

---

## 9. Fuera de alcance v0 (explícito)

- **Exportación automática a video** (`.mp4`/`.gif` generados por la app). En v0 se graba
  la pantalla con el celu o un screen-recorder. La captura programática (canvas → WebM,
  MediaRecorder, ffmpeg) es v1+.
- **Multi-turno / rango de días** en una sola reproducción. v0 = **un turno**. (Ver el mes
  entero de un tirón dispara el volumen y rompe la narrativa — se decide con datos si algún
  día vale.)
- **Edición** del track (borrar/mover fixes, recortar). Es un visor read-only, no un
  editor. Corregir pines es otro flujo (detector de pin sospechoso, ya vivo).
- **Tiempo real / "en vivo".** Eso ya es el tab Fleet. El replay es del pasado.
- **snap-to-road masivo por defecto** (queda como toggle opcional, §4.5).
- **Heatmap temporal / analítica** encima del replay. El análisis vive en el tab
  Inteligencia; el replay es visual/narrativo.
- **Cualquier escritura, trigger, edge o cron nuevos.** Cero backend nuevo: solo SELECTs.

---

## 10. Notas de riesgo / dependencias

- **Calidad del GPS del turno elegido manda.** Si el cadete corría una APK vieja
  (`watchPosition` throttleado en background, caso documentado), el track puede tener
  huecos → el replay va a mostrar "saltos". Elegir turnos con GPS sano para el primer
  video (Manuel post-reinstalación / cualquier cadete pasado por el wizard).
- **Depende de que `delivery_locations` tenga densidad.** A 1 fix/15s la traza es fluida;
  con huecos largos, la interpolación lineal "corta camino" en línea recta (aceptable para
  v0, se puede anotar visualmente el hueco a futuro).
- **No bloquea nada.** Al ser read-only y detrás de F0/piloto, se puede construir cuando
  haya aire, sin coordinar con ninguna migración en vuelo.

---

*Fin del DRAFT. Postre. No commitear código por esta spec hasta el "dale" de Nico.*
