# HANDOFF — Sesión 2026-06-19 (noche) · GPS de cadetes en background

> Sesión larga de debug en vivo desde la **PC BARRA**, con Manuel (en el resto) y Fernando
> (repartiendo) como conejillos. Builds v82 → v84 pusheados a `main`. Este doc deja TODO lo
> encontrado + lo que comunicó el operador, para retomar desde la **compu principal**.
>
> Repo: `NicoHernaez/737-CADETE` · Deploy: Vercel `737-cadete.vercel.app` · Supabase `yfdustfjfmifvgybwinr`
> Manuel staff id `fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4` · Fernando `eaed1385-aafe-460e-af37-9a9b98ef5049`

---

## 0) EL PROBLEMA META (lo más importante para empezar)

**Los fixes que se deployan NO están llegando a los teléfonos.** Vercel sirve v84 correctamente
(verificado, incluso sin cache-buster). Pero los cadetes siguen corriendo un build viejo:
Manuel sigue dando POST **400** (firma del template viejo) aunque "reabra" la app.

**Causa:** el APK es un wrapper Capacitor que carga la web en vivo (`server.url`). Al reabrir
desde "recientes", el **WebView retoma la página vieja ya cargada y NO vuelve a descargar el
index.html** → el Service Worker nuevo nunca se instala → el auto-reload por `controllerchange`
(index.html:3596) nunca dispara → quedan clavados en el build viejo.

**Workaround confiable HOY:** abrir **`737-cadete.vercel.app/reset.html`** (limpia todas las
caches + fuerza descarga fresca). Reabrir normal NO alcanza.

**FIX ROBUSTO (1ra tarea próxima sesión):** agregar un **chequeo de versión** en index.html:
cada X minutos (o al volver a foreground) hacer fetch del build-id del server con cache-buster;
si difiere del cargado → `location.reload()`. Así los builds futuros se aplican solos sin que
el cadete tenga que entrar a reset.html. OJO chicken-and-egg: para tomar el version-checker,
primero hay que entrar UNA vez por reset.html.

---

## 1) Bugs encontrados y fixes pusheados esta sesión

### v82 — Heartbeat GPS (commit `01236d5`)
**Problema:** cadetes "se ponen amarillos" al frenar. Causa: Transistorsoft entra en modo
*stationary* parado y deja de postear (medido: 28 puntos en 2.5h). Fix: `heartbeatInterval:60`
+ listener heartbeat con `getCurrentPosition`. **Limitación descubierta:** getCurrentPosition
parado/indoors NO engancha fix → no postea igual. Superado por v84.

### v83 — POST 400 por speed/heading (commit `a519c1a`)
**Problema:** el motor nativo arranca y agarra fix, pero TODOS los `native_http` daban **400
PGRST102 "Empty or invalid json"**. Reproducido contra PostgREST: body con `"speed":,` (campo
vacío) → 400. El `locationTemplate` armaba `<%= speed %>,<%= heading %>` y en el Samsung A03 de
Fernando el fix viene SIN esos campos (parado/getCurrentPosition) → JSON inválido → CERO puntos.
Fix: sacar speed/heading del template.

### v84 — "Siempre activo" + sobrevive cierre + POST a prueba de balas (commit `df895bc`)
Tres cambios (todos en `index.html`, bloque `cfg` de `_startNativeTracking`):
1. **`stopOnTerminate:false` + `startOnBoot:true`** — Manuel reportó "está un rato y **se le
   sale** la app". Con la config vieja, al cerrarse/crashear la app el motor moría → hueco de
   tracking. Ahora el servicio nativo sigue posteando aunque Android mate la UI (el POST es
   nativo, no depende de la WebView). Para solo en logout (`BgGeo.stop()`).
2. **"Siempre activo"** (decisión explícita de Nico: *"verde mientras no cierren sesión"*):
   `disableStopDetection:true` + `distanceFilter:0` + `locationUpdateInterval:30000` +
   `fastestLocationUpdateInterval:10000` → postea por tiempo aunque esté quieto (~30s parado,
   hasta 10s en movimiento). **Trade-off aceptado: más batería.**
3. **Template a prueba de balas:** solo `driver_id`+`latitude`+`longitude` (siempre presentes)
   → 201 garantizado (verificado). El 400 había reaparecido con `accuracy` en el Xiaomi de
   Manuel coarse/parado. **Trade-off: accuracy/speed/heading quedan NULL en BD.**

---

## 2) Diagnóstico de fondo (con datos reales)

El timeline real de Manuel mostró el patrón: **ráfagas de puntos cada 15-16s** (= rastreo WEB
`watchPosition`, SOLO con app foreground + pantalla prendida) **separadas por huecos de 12-27
MINUTOS** sin nada. **El motor NATIVO no postea en background de forma confiable.**

- Lo que el operador VEÍA: cadetes amarillos/rojos, "en cualquier lugar del mapa", "quedan
  líneas de viajes hechos pero no marca el movimiento".
- Lo que funcionó "hace 10-15 días" (Manuel moviéndose en vivo): un viaje con la app abierta +
  pantalla prendida TODO el trayecto → watchPosition web cada 15-20s → movimiento fluido. No
  volvió porque en uso normal la pantalla se apaga y ese path muere; el nativo (que debía
  cubrirlo) estaba roto por el 400 + la matanza de batería.

**Prueba final de la noche (negativa):** con la batería de Fernando "Sin restricciones",
12 min en background = 0 puntos. Manuel: motor corriendo (`native_first_fix` 02:48-02:51) pero
TODOS los POST en **400** → confirma que sigue en build viejo (no tomó v84 por el problema meta
del punto 0).

**Conclusión:** la confiabilidad del GPS en background es un problema de **capa nativa +
dispositivo** (MIUI/Samsung matando el servicio, Doze, autostart). Se tocó el techo de lo que
se diagnostica desde el servidor. Próximo paso real necesita visibilidad device-side
(build-id en la app, logcat de Android) y/o repensar el motor (ver punto 5).

---

## 3) Requisitos device-side (sin esto, Android igual mata el servicio)

- **Xiaomi/MIUI (Manuel):** Ajustes → Apps → Cadete OK → **Autostart ON** + Ahorro de batería
  → **Sin restricciones** + fijar en recientes (candado).
- **Samsung (Fernando):** Ajustes → Batería → Cadete OK → **Sin restricciones** + sacar de
  "apps en suspensión". (Nico ya le puso "sin restricciones" a Fernando esta noche; aun así
  no posteó en background → reforzar que el problema meta — build viejo — lo tapaba.)
- Referencia útil para automatizar/detectar: dontkillmyapp.com.

---

## 4) PENDIENTES de código

- [ ] **(PRIORIDAD 1)** Version-checker auto-reload en index.html (ver punto 0). Sin esto, NADA
      que deployemos llega a los teléfonos sin reset.html manual.
- [ ] **Geocerca server-side** `database/61_server_side_geofence_autodeliver.sql` — escrita, NO
      aplicada. Replica enter50/exit150/dwell del geofence.js server-side. **Recalibrar:** con
      v84 el `accuracy` queda NULL → el guard `accuracy>100` del trigger descartaría todo. Ajustar
      antes de aplicar. También depende de tener puntos densos (heartbeat/always-active andando).
- [ ] **Reponer accuracy** (y opcional speed/heading) en el POST de forma segura por device
      (coalesce server-side, o postear el campo solo si está definido). Hoy van NULL.
- [ ] **Limpiar** el sensor temporal `_gpsDebug` + tabla `gps_debug` cuando se cierre el tema GPS.
- [ ] **2 filas de prueba** en `delivery_locations` de Fernando (lat exactas -35.654/-35.6605,
      acc null, ~01:55-02:19) que NO pude borrar (RLS bloquea DELETE anónimo). Borrar con
      service-role. Se caen solas del breadcrumb (ventana 30 min) pero quedan en la tabla.

---

## 5) Decisión estratégica abierta: ¿seguir con Transistorsoft o cambiar de motor?

Nico va a pedir **investigación con Deep Research (Claude chat)** para definir la arquitectura
robusta de GPS background (sobrevivir MIUI/Samsung). **Prompt exacto guardado en**
`C:\Users\HIVE Contenidos\Downloads\Deep-Research-GPS-Cadetes-Prompt.txt` (y copia en
`docs/Deep-Research-GPS-Cadetes-Prompt.txt`). Opciones a evaluar: configurar bien Transistorsoft
(licencia paga?), otro plugin, foreground service nativo propio, o hardware (tracker con SIM en
la moto). Flujo: chat scoutea opciones → Claude Code las evalúa contra el repo e implementa.

---

## 6) Tema aparte: Google Maps / geocoding "cayó esta semana"

Nico reporta: hace ~15 días geocodeaba muy bien; **esta semana toma mal y cambia direcciones
recurrentes**. Probé varias direcciones con `force_refresh:true` y Google las dio BIEN
(Calle 11 341, Calle 13 950, Calle 1 25 → coords correctas; source google). Hipótesis a
investigar próxima sesión:
- **Caché envenenada:** una dirección recurrente quedó mal geocodeada una vez y `geocode_cache`
  la sirve siempre mal (sin volver a Google). Revisar entradas de `geocode_cache` de las
  direcciones que fallan.
- **Cambio multi-ciudad** (Vespa v3, build v74, ~5 días atrás = "esta semana") pudo cambiar a
  qué ciudad resuelve. Revisar la edge function `geocode` y el contexto de ciudad.
- **FALTA INPUT:** se necesitan 1-2 direcciones puntuales que estén saliendo mal para
  reproducir y corregir (el operador las va a pasar).

---

## 7) Estado operativo al cierre

- Google Maps **activo** (no fallback): geocode + routes-eta → `source:"google"`. Billing OK.
- v84 vivo en Vercel. Los cadetes **NO lo tomaron** (problema meta punto 0) → entrar por reset.html.
- Identidad git en BARRA: firma `Nico Hernaez <nicohernaez22@gmail.com>` (corrige memoria vieja
  que decía nico@7tres7.com).
