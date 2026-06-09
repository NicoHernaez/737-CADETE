# Sprint 5 — Checklist de validación física (GPS background nativo)

> Para Nico + un cadete (Manuel primero; Fernando el sábado). ~15-30 min.
> **Leé también `DIAGNOSTICO-GPS-Y-AUTOENTREGA.md`** (sesión en vivo 5-6 jun) — este checklist
> incorpora sus hallazgos. Los dos docs son consistentes; este es el procedimiento paso a paso.

## Causa raíz (reconciliada con el diagnóstico en vivo del 5-6 jun)
Los tres síntomas (auto-entregado no dispara, moto no se ve en vivo, "línea fija" en vez de ruta) son
**el mismo problema**: el GPS de fondo del celular **deja de mandar posiciones durante el viaje**.
Solo manda un punto bueno parado en el local. Sin flujo continuo, **ningún** código puede dibujar la
moto ni confirmar entregas por cercanía. Las posibles causas (a descartar en orden): **(0) el cadete
abre una app VIEJA y no el APK** (le pasó a Manuel — apenas abrió el correcto el GPS saltó a 14m);
(1) permiso de ubicación NO en "Permitir todo el tiempo"; (2) batería NO en "Sin restricciones"
(Android mata el servicio); (3) el foreground-service no arranca (no aparece la notificación fija).

> **Importante sobre Capa 4 / Capa 5:** la flecha direccional (moto en vivo) y la ruta proyectada
> punteada que se agregaron hoy **dependen de este mismo GPS continuo**. Si el GPS de fondo no fluye,
> la moto va a aparecer quieta y la ruta no se va a dibujar — **no es un bug del código nuevo**, es el
> mismo root fix. Recién cuando los pings entren cada pocos segundos, Capa 4/5 "se encienden" solas.

---

## Pasos

0. **Verificar QUÉ app abre el cadete (lección Manuel 5-jun).** En el celular, confirmar que abre el
   APK **"Cadete OK" / "7Tres7 Cadete"** (ícono de la app instalada), **NO** un acceso directo viejo
   del navegador ni una PWA vieja. Si hay dudas, desinstalar accesos viejos.

1. **Pedirle el celular a Manuel.**

2. **Configuración → Apps → "Cadete OK" (o "7Tres7 Cadete") → Permisos → Ubicación.**
   - Debe estar en **"Permitir todo el tiempo"**. Si está en "Solo mientras se usa" / "Preguntar" →
     corregir a "Permitir todo el tiempo".
   - Verificar que **"Usar ubicación precisa"** esté **activada**.

3. **Batería:** Configuración → Apps → Cadete OK → **Batería → "Sin restricciones"** (clave en
   Android 12+: con restricción, el SO mata el servicio de fondo al rato).

4. **Anotar:** versión de Android del celular.

5. **Foreground service (el diagnóstico más importante):** con la app abierta, Manuel **bloquea la
   pantalla** y sale a caminar. **¿Aparece una notificación fija "7Tres7 Cadete — GPS activo"** (o
   similar) en la barra de notificaciones?
   - **SÍ aparece** → el servicio arranca; si igual no manda, es permiso/batería (pasos 2-3).
   - **NO aparece** → el foreground-service NO arranca → ese es el bug a cazar (ir a 1B).

6. Manuel **camina 5 minutos** (cuadra abajo, cuadra arriba) con la pantalla bloqueada.

7. **Nico monitorea en su compu** (o se lo pasa a Claude). Dos miradas complementarias:
   - **Frescura** (sirve sin pedido activo): `staff.last_location_at` debe avanzar cada ~12s:
     ```sql
     SELECT name, EXTRACT(EPOCH FROM (now() - last_location_at))::int AS secs_ago,
            last_location_lat, last_location_lng
     FROM staff WHERE name IN ('Manuel','Fernando');
     ```
   - **Precisión** (si hay un pedido en curso con geofence): `delivery_locations.accuracy`:
     ```sql
     SELECT created_at, accuracy, latitude, longitude
     FROM delivery_locations
     WHERE driver_id = 'fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4'  -- Manuel
     ORDER BY created_at DESC LIMIT 15;
     ```
     - `accuracy` 10-35m = GPS satelital real ✅
     - `accuracy` 1000-2000m con coords idénticas = ubicación de RED ❌ (no sirve para geofence)

8. **Esperado (APK OK):** `secs_ago` se mantiene **< 15** y las coords cambian con la pantalla
   bloqueada; si hay pedido, `accuracy` < 35m.

9. **Bonus visual (Capa 4 + Capa 5 — solo si el GPS fluye):** Nico abre **Fleet**, selecciona a
   Manuel: ve la **flecha** rotando hacia donde camina (quieto = círculo) y, si Manuel tiene un
   pedido en `delivering`, la **ruta proyectada punteada** del color de Manuel siguiendo las calles.

10. **Veredicto:**
    - **Verde** (pings cada ~12s con pantalla bloqueada) → **Sprint 5 GPS VALIDADO** → Capa 4/5 vivas.
    - **Sigue fallando** → **PASO 1B**.

---

## PASO 1B — si permisos + batería + app correcta están OK y aun así falla

El foreground service nativo no arranca o no se mantiene. En orden:

1. **ADB logcat** (si hay compu con cable USB):
   - Celular: Acerca del teléfono → tocar 7× "Número de compilación" → Opciones de desarrollador →
     "Depuración USB".
   - Compu: `adb logcat | findstr /I "geolocation background cadete capacitor"` mientras camina.

2. **Recompilar el APK** (ver receta en `CONTEXT-PACK.md` §5 y `DIAGNOSTICO-GPS-Y-AUTOENTREGA.md` §6.1):
   - ⚠️ `npm install` primero (el plugin `@capacitor-community/background-geolocation` está vacío en
     `node_modules`).
   - `npm run build:web && npx cap copy android && cd android && ./gradlew assembleDebug`
     (JDK 21 + Android SDK en BARRA).
   - Verificar que el `<service>` de equimaps quede en el manifest mergeado del APK.
   - Reinstalar el APK nuevo en los celulares + re-conceder permisos.

3. **Reportar a Claude:** versión Android + si apareció la notificación fija + líneas de logcat.

---

## Pendiente de raíz (próxima sesión, ver DIAGNOSTICO §6.2)
Rediseñar el geofence: vigilar **todos** los pedidos activos (hoy solo el más nuevo), confirmar **al
llegar** (no al salir), usar `delivery_lat/lng` guardado (no re-geocodear), margen configurable.
Combinado con el catch-all v61 ("auto-marcar al volver al local") da cobertura máxima.

## Notas
- El **encargado** ve la flota en la **web** (Fleet); el APK va solo en los celulares de cadetes.
- El APK carga la web en vivo → Capa 4/5 ya están sin re-buildear APK. El re-build solo hace falta si
  se toca algo **nativo** (plugin/permisos/foreground service).
- Repetir el checklist con **Fernando** el sábado.
