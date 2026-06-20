# Deep Research — GPS background confiable (Cadete OK)

> **Estado al 20-jun-2026: HIPÓTESIS con validación empírica PENDIENTE (PASO 0). NO leer como
> conclusión cerrada.** El informe rankea opciones con fuentes, pero "Transistorsoft + config +
> whitelisting alcanza" todavía NO está probado en device real con v85 limpio. Hasta medir los
> huecos sobre `delivery_locations` en la calle (pantalla apagada, 3 condiciones del gate
> aplicadas), esto es dirección, no veredicto.

Generado con el harness de Deep Research (102 agentes, 20 fuentes, 91 claims → 25 verificados
adversarialmente, 20 confirmados / 5 refutados). Prompt fuente: `docs/Deep-Research-GPS-Cadetes-Prompt.txt`.

---

## 🎯 LECCIÓN OPERATIVA DE LA SESIÓN (leer primero)

El **"motor mudo en background" NO era principalmente Doze/MIUI — era un POST 400eando en SILENCIO**
(clave `rootProperty` mal nombrada: flat → revertía a `"location"` → body envuelto → PGRST204 → 0
puntos). Casi se buildea para la calle en la 1ª corrida → **habría dado cero puntos → conclusión
errónea "Transistorsoft no sirve, cambiar de motor"** (caro e incorrecto). Lo frenaron: la **Regla
cero** (no cambiar de motor sin validar la config en un device limpio) + el **re-test en emulador a
10 min**. **Lección: validar el PATH DE GUARDADO antes de culpar al OEM/batería.** El síntoma
"background mudo" tenía dos causas posibles (guardado roto vs OEM-kill) y atacamos la cara primero —
el guardado, barato de verificar en emulador. El whitelisting/MIUI/Doze era, para el problema de
guardado, un fantasma.

> Corolario de método (se repitió 2 veces hoy): **sacar lo que no sirve no alcanza — hay que dejar
> escrito POR QUÉ no sirve** para que no vuelva. Pasó con el `foregroundService` no-op y con el
> anon-gate de la edge function (ambos con comentario-ancla "NO re-agregar").

---

## ⚠️ HALLAZGO EMPÍRICO 20-jun (build fresco v86, emulador Android 14): el POST nativo NO guardaba

Test empírico en emulador A14 (cadete_test, SDK 34) con build fresco desde main (AAR
`tslocationmanager:4.1.+ → 4.1.9`, pinneado para reproducibilidad):
- **[B] FG service ✅:** `Background started FGS: Allowed [...TrackingService...] targetSdkVersion:36`,
  sin `SecurityException`. El tipo `location` está en el manifest mergeado (AAR). Gate [B] cerrado.
- **🔴 El POST nativo devolvía 400 `PGRST204` → 0 puntos guardados.** Causa raíz:
  el cfg pasaba **`rootProperty:'.'` como clave FLAT (top-level)**, pero el `Config` del plugin es
  anidado (`http: HttpConfig` con `rootProperty` adentro) y el flattener legacy del runtime
  reconoce la clave flat **`httpRootProperty`**, NO `rootProperty`. Resultado: clave ignorada →
  default `"location"` → body envuelto `{"location":{...}}` → PostgREST "no existe columna location".
  Verificado en el bridge: el JS manda `"rootProperty":"."` y el State nativo lo muestra como
  `"rootProperty":"location"`. **NO es regresión de 4.1.9 ni `'.'` inválido — es clave mal nombrada
  (config nuestra). NO requiere bump de AAR.**
- **Reescribe el diagnóstico:** el background "mudo" era **guardado roto** (POST 400), no OEM-kill.
  Los puntos densos (p50 16s) eran del `watchPosition` web en foreground (otro path que sí guarda).
  La teoría MIUI/Doze/whitelisting era, para el problema de guardado, un fantasma.
- **Fix aplicado (Opción 1, server-side):** edge function `ingest-location` que desenvuelve
  `body.location ?? body` e inserta en `delivery_locations` con service-role (valida anon key →
  401 si no). El cfg deja de usar `locationTemplate`/`rootProperty` y manda el body rico por
  default + `params:{driver_id}` → la función persiste también accuracy/speed/heading (resuelve
  backlog #3 sin el riesgo de JSON inválido del template). Desacoplado del plugin para siempre.
- **Pendiente:** 201 en emulador valida GUARDADO, no background. La corrida de calle sigue
  obligatoria para validar que el motor postea en background en device real (MIUI/Samsung).

> **DEUDA CONOCIDA — auth de `ingest-location`:** hoy = **check de `driver_id` contra `staff`
> (cadete activo)** como única capa. El gate de anon key dentro de la función se intentó pero se
> quitó: el gateway de Supabase Functions (verify_jwt=false) no reenvía `apikey`/`Authorization`
> de forma usable → daba 401 incluso con el anon key correcto (verificado por curl). Y el anon key
> es PÚBLICO igual (hardcodeado en index.html), así que no era seguridad real. Suficiente para MVP
> 7Tres7 (5 cadetes, daño acotado, Nico ve el mapa; el check de staff evita inyección de driver_id
> basura o de bajas). **ENDURECER antes de
> multi-tenant:** un endpoint de ubicación con service-role abierto al mundo es problema real al
> vender a otros negocios → token por cadete / JWT firmado / rate-limit. Lente de producto, no de hoy.
>
> **DEUDA RELACIONADA — batch parcial silencioso:** el filtro `is_active+role` descarta filas de
> cadetes desactivados a mitad de un batch EN SILENCIO (el 403 solo salta si quedan CERO aceptados;
> un batch mixto inserta parcial sin avisar). Correcto para hoy (5 cadetes, batchSync:false). En
> multi-tenant agregar `rejected: N` a la respuesta 201 para no debuggear a ciegas "faltan puntos".

---

## Resumen ejecutivo

Para GPS continuo en background confiable en Android barato argentino (MIUI/Samsung), la
arquitectura ganadora NO es un truco de config sino un **patrón**: **foreground service
persistente con notificación visible y `foregroundServiceType=location`** + permiso **"Permitir
siempre"** (`ACCESS_BACKGROUND_LOCATION`) + **whitelisting de batería/autostart por fabricante**.

- Android (API 26+) throttlea el background a "unas pocas veces por hora" sin FG service →
  **explica los huecos de 12-27 min** medidos.
- El síntoma "el motor arranca pero queda mudo en background, y al volver a foreground llegan
  los puntos de golpe" es un **bug DOCUMENTADO del bridge de Capacitor** (no del plugin): los
  callbacks **JS `onlocation` se encolan** y no disparan hasta foreground. Maintainer
  christocracy: *"This is NOT a problem with the plug-in. It's due to Capacitor."*
- **Implicación para nuestro stack:** ese bug mata el callback JS (fallback web + geofence
  foreground), **NO el POST nativo**. La vía confiable es postear desde el **lado nativo
  (autoSync HTTP)** — que **ya hacemos** (`autoSync:true` + `locationTemplate` → PostgREST).
- **Transistorsoft ES la opción correcta** (3-0): debug v9.1.1 es normal, la licencia paga
  **solo** aplica a builds RELEASE. **No se cambia de motor.**
- **Ningún software garantiza supervivencia en MIUI sin whitelisting del usuario.** Se
  minimiza la fricción (wizard `capacitor-dont-kill-my-app`, 13 fabricantes), no se elimina.

**Recomendación priorizada:** 1) Transistorsoft + autoSync nativo + `foregroundService:true` +
whitelisting (wizard `dont-kill-my-app`); 2) si no alcanza, HyperTrack en modo turno (comercial,
SaaS por device + reescribir pipeline); 3) plan B máximo: tracker GPS de hardware con SIM en la
moto (descartado para el producto vendible; válido solo para motos propias de 7Tres7).

## Bajado a tierra contra nuestro `cfg` v86 (20-jun)

| Recomendación | ¿Lo tenemos? |
|---|---|
| POST nativo / `autoSync` (no JS) | ✅ `autoSync:true, autoSyncThreshold:0, batchSync:false` |
| `reset:true` en `.ready()` | ✅ |
| Notificación persistente (= notif. del FG service) | ✅ `notification:{...}` |
| FG service tipo `location` | ✅ **AUTOMÁTICO** en Transistorsoft v9.1.1 (no existe key `foregroundService`; se intentó agregar en v85 y se removió en v86 por no-op) + tipo declarado en manifest |
| `ACCESS_BACKGROUND_LOCATION` + `FOREGROUND_SERVICE_LOCATION` (manifest) | ✅ L43/L45; `foregroundServiceType=location` lo mergea el plugin |
| Continuidad parado/pantalla apagada | ✅ `disableStopDetection:true + distanceFilter:0 + locationUpdateInterval + heartbeatInterval` (lever opcional extra disponible: `preventSuspend:true`) |
| `useLegacyBridge:true` (capacitor.config) | ⚠️ no está — solo arregla el callback JS, **NO el POST nativo** → prioridad baja |

> **Corrección 20-jun (post [B-confirm]):** el Deep Research recomendó "setear `foregroundService:true`
> explícito" como consejo genérico de Android. Verificado contra los types del plugin instalado
> (`@transistorsoft/capacitor-background-geolocation@9.1.1`): **`foregroundService` NO es una key
> válida** — el FG service es automático y su tipo `location` vive en el manifest. El flag se removió
> (no-op). Lección: el consejo genérico de plataforma se valida contra la API del plugin específico
> antes de aplicarlo.

## Hallazgos verificados (con fuentes)

1. **Causa raíz huecos = throttling background API 26+; remedio = FG service `location`.** (3-0)
   developer.android.com/about/versions/oreo/background-location-limits · En Android 11+ además
   exige `ACCESS_BACKGROUND_LOCATION` (FG service necesario pero ya no suficiente).
2. **Patrón de producción = FG service, no background throttleado.** Uber Driver: sticky FG
   service con `KeepAliveCount` que revive la app cuando el OS la mata. (3-0) uber.com/blog/activity-service-dependency
3. **El tracking debe vivir en un service, no atado a la Activity/pantalla.** Nuestro fallback
   `watchPosition` web viola esto → muere en el bolsillo. (3-0)
4. **El "mudo en background" es bug del bridge de Capacitor (#276 / ionic-team#6234), no del
   plugin.** Solución para nuestro stack: postear nativo (autoSync), ya configurado. (3-0)
5. **Transistorsoft correcto; debug funcional sin licencia; licencia solo release.** (3-0)
   docs.transistorsoft.com/capacitor/setup
6. **`foregroundService:true` hay que setearlo explícito** (no está en la página de setup; vive
   en Config interface + wiki Android Headless Mode). (3-0)
7. **MIUI/Xiaomi entre los peores; en default el background "simplemente no funciona"; MIUI
   resetea la config de batería tras updates.** (3-0) dontkillmyapp.com/xiaomi
8. **Whitelisting MIUI 14:** Background autostart ON + batería "Sin restricciones" (ambos).
   Samsung: "Never sleeping apps" + desactivar "put unused apps to sleep". (3-0 / 2-1)
9. **`capacitor-dont-kill-my-app`** (squareetlabs): abre pantallas autostart/batería de 13
   fabricantes + detecta permisos. NO concede solo — abre settings; el user togglea. (3-0/2-1)
10. **Alternativa free Cap-go/background-geolocation: INFERIOR** para nuestro caso (POST nativo
    solo en transiciones de geofence; updates regulares dependen de callbacks JS = el bug). (3-0)
11. **`useLegacyBridge:true`** mitiga el encolado JS tras 5 min — **necesario-no-suficiente**
    (no salva de los kills OEM). (3-0)
12. **Apps reales atan el tracking al turno/viaje (push start/stop).** HyperTrack = fallback
    comercial battle-tested (trip-scoped; costo SaaS + reescritura del pipeline). (3-0)

## Claims REFUTADOS (no propagar)

- ❌ "El WebView throttlea los POST HTTP tras 5 min" (0-3) → nuestro POST nativo NO está sujeto a eso.
- ❌ "`useLegacyBridge:true` resuelve el problema, confirmado" (0-3) → necesario-no-suficiente.
- ❌ "Ionic Appflow cierra soporte en 2026" (0-3) → falso; no usar como argumento.

## Caveats / preguntas abiertas

- **OTA/auto-update (bache #2): NO se pudo verificar nada sólido.** Queda research dedicado
  (precios/límites de Appflow, Capgo, etc.). Mientras tanto, **version-checker** = fix pragmático.
  Clave: **OTA de web-assets NO cubre cambios nativos** (plugins/manifest → APK nuevo + reinstalación).
- **Precios sin cifra confirmada:** licencia release Transistorsoft + SaaS HyperTrack.
- **Validación empírica pendiente = PASO 0** (medir hueco máximo real con v85 limpio + 3 condiciones).
- **Ninguna solución garantiza 100% en MIUI sin cooperación del usuario.**

## Fuentes principales

- developer.android.com/about/versions/oreo/background-location-limits (primary)
- docs.transistorsoft.com/capacitor/setup + Config interface + wiki Android Headless Mode (primary)
- github.com/transistorsoft/capacitor-background-geolocation/issues/276 + ionic-team/capacitor#6234 (primary)
- uber.com/blog/activity-service-dependency-android-app-architecture (primary)
- hypertrack.com/blog/2020/03/16/evolution-of-location-access-on-android (primary)
- dontkillmyapp.com/xiaomi (secondary, de-facto) + mi.com FAQs (primary)
- github.com/squareetlabs/capacitor-dont-kill-my-app (primary)
- github.com/Cap-go/capacitor-background-geolocation (primary)
- github.com/hypertrack/ridesharing-android (primary)
