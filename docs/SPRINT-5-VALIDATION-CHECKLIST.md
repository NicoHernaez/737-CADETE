# Sprint 5 — Checklist de validación física (GPS background nativo)

> Para Nico + un cadete (Manuel primero; Fernando el sábado). ~15-30 min.
> Objetivo: confirmar que el APK con Capacitor mantiene el GPS vivo **con la pantalla bloqueada**
> (lo que la PWA web no lograba por el throttling de `watchPosition`).

## Contexto en una línea
El APK ya está instalado en los celulares de Manuel y Fernando (la PWA vieja se sacó). El fin de
semana se vio "SIN SEÑAL GPS" + pings espaciados → **sospecha #1: el permiso de ubicación no quedó
en "Permitir todo el tiempo"** (Android 11+ no da GPS en background con "solo mientras se usa").

---

## Pasos

1. **Pedirle el celular a Manuel** un momento.

2. Ir a: **Configuración → Apps → "Cadete OK"** (puede figurar como **"7Tres7 Cadete"**) **→ Permisos → Ubicación**.

3. **Verificar que esté marcado "Permitir todo el tiempo".**
   - Si está en "Permitir solo mientras se usa" / "Preguntar siempre" → **ESE ES EL BUG.**
     Cambiarlo a "Permitir todo el tiempo" ahí mismo. (Probable causa raíz.)
   - Si ya estaba en "Permitir todo el tiempo" y aun así fallaba → ir al **PASO 1B** (abajo).

4. **Anotar dos datos** (sirven para el 1B si hace falta):
   - Versión de Android (Configuración → Acerca del teléfono).
   - Dentro de Ubicación, si existe **"Usar ubicación precisa"** → ¿está activada? (debe estarlo).

5. Manuel **deja la app abierta** y **bloquea la pantalla** del celular.

6. Manuel **camina 5 minutos**: una cuadra abajo y una cuadra arriba (con la pantalla bloqueada).

7. **Nico, en su compu**, corre esta query cada ~20s (o se la pasa a Claude para monitoreo en vivo):
   ```sql
   SELECT name, last_location_at,
          EXTRACT(EPOCH FROM (now() - last_location_at))::int AS secs_ago,
          last_location_lat, last_location_lng
   FROM staff
   WHERE name IN ('Manuel','Fernando');
   ```
   > Importante: medimos **`staff.last_location_at`**, NO `delivery_locations`. El GPS de fondo
   > escribe a `staff` cada 12s aunque el cadete **no** tenga un pedido activo. `delivery_locations`
   > solo se llena cuando hay un geofence corriendo (pedido en curso), así que para el test de
   > "caminar la cuadra" sin pedido, `staff` es la tabla correcta.

8. **Resultado esperado (APK OK):** `secs_ago` se mantiene **< 15** y las coordenadas cambian,
   incluso con la pantalla bloqueada. Eso es Sprint 5 funcionando.

9. **Bonus visual (Capa 4 + Capa 5):** Nico abre el panel **Fleet** y, al seleccionar a Manuel:
   - ve el marker de Manuel **moverse en vivo** con la **flecha (beak) rotada** hacia donde camina
     (si está quieto, círculo sin flecha);
   - si Manuel tiene un pedido en **`delivering`**, ve la **ruta proyectada punteada** del color de
     Manuel siguiendo las calles hasta el destino.

10. **Veredicto:**
    - **Todo verde** (pings cada ~12s con pantalla bloqueada) → **Sprint 5 VALIDADO.**
    - **Sigue fallando** (pings se cortan al bloquear / `secs_ago` sube > 60) → **PASO 1B.**

---

## PASO 1B — si el permiso ya estaba bien y aun así falla

El problema es más profundo (no es config de permiso). Opciones, en orden:

1. **ADB logcat** (si hay una compu con cable USB a mano):
   - En el celular: Configuración → Acerca del teléfono → tocar 7 veces "Número de compilación"
     → activar "Opciones de desarrollador" → activar "Depuración USB".
   - En la compu, con el cel conectado:
     ```
     adb logcat | findstr /I "geolocation background cadete capacitor"
     ```
   - Mirar errores nativos mientras el cadete usa la app con pantalla bloqueada.

2. **Si no hay ADB a mano:**
   - Desinstalar y reinstalar el APK desde cero (`C:\Users\Nico\Downloads\7tres7-cadete.apk`),
     volver a conceder "Permitir todo el tiempo" + notificaciones.
   - Verificar versión de Android (12+ es más estricto con background location y foreground service).
   - Revisar que el **foreground service** del plugin arranque (debería aparecer una notificación
     persistente tipo "Cadete OK está usando tu ubicación" — si NO aparece, el servicio no arrancó).

3. **Reportar a Claude** la versión de Android + si apareció o no la notificación persistente del
   foreground service + cualquier línea de logcat. Con eso se diagnostica el problema nativo.

---

## Notas

- El **encargado (Nico)** NO instala nada: ve la flota en la **web** (panel Fleet). El APK va solo
  en los celulares de los cadetes.
- Como el APK carga la web en vivo (`server.url = 737-cadete.vercel.app`), las Capas 4 y 5 ya están
  disponibles en el celular sin re-buildear el APK.
- Repetir el mismo checklist con **Fernando** el sábado.
