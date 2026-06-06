# Diagnóstico GPS, moto en vivo y auto-entregado — 737-CADETE

> **Fecha:** 2026-06-05/06 (sesión nocturna en vivo, con Manuel y Fernando repartiendo)
> **Estado:** Causa raíz identificada · 3 deploys de mitigación hechos (v59, v60, v61) · fix de raíz PENDIENTE
> **Para qué sirve este doc:** que Nico pueda retomar desde cualquier compu sin perder el contexto.

---

## 1. Resumen en una frase

Los tres síntomas que se vieron — **el auto-entregado no se dispara**, **la moto no se ve en vivo en el mapa**, y **aparece una "línea fija" rara en vez de la ruta** — **son el mismo problema, no tres bugs distintos**: los teléfonos de los cadetes **dejan de mandar GPS durante el viaje**. Solo mandan un punto bueno cuando están parados en el local, y después silencio hasta que vuelven.

Sin ese flujo continuo de posiciones, **ningún** código puede dibujar una moto moviéndose ni confirmar una entrega por cercanía.

---

## 2. Síntomas reportados por Nico

1. El **auto-entregado** (que el pedido se marque solo al llegar) **no funciona** — ni a Manuel ni a Fernando les tomó las entregas.
2. La **moto no se ve en tiempo real** en el panel del encargado; no se puede seguir por dónde va.
3. En el panel aparece una **línea sólida (fija)** en lugar de la **punteada** de la ruta, y la moto no se mueve.
4. El cadete marca Entregado → **desaparece de su app**, pero en **Caja sigue figurando pendiente**.

---

## 3. Diagnóstico con evidencia (datos duros de Supabase, no teoría)

### 3.1 El GPS se corta apenas el cadete sale del local

Track real de la tabla `delivery_locations` durante el servicio:

**Manuel** (`fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4`):
- `01:16:06` → accuracy **14.84m** (GPS real, parado en el local, recién abrió la app correcta)
- Después: **NADA** durante un viaje de 2,3 km. Cero puntos.

**Fernando** (`eaed1385-aafe-460e-af37-9a9b98ef5049`):
- `00:58` local → **13m** ✅
- `01:01`–`01:09` → **clavado** en `-35.6721, -63.7394` con accuracy subiendo **988m → 1683m** (eso es ubicación de RED/celdas, no satélite: coords idénticas + accuracy enorme)
- `01:20` de vuelta en el local → **12–14m** ✅
- Sus puntos "buenos" están separados **10–12 minutos**. Con el servicio de fondo vivo (distanceFilter 10m) deberían entrar **cada pocos segundos** mientras anda.

**Conclusión:** el servicio de GPS en segundo plano **no está corriendo durante el reparto**, para ninguno de los dos.

### 3.2 Por qué eso rompe cada cosa

- **Auto-entregado (geofence):** necesita ver que la moto entra a ≤50m del destino. Si no hay posiciones (o son de 1000–2000m), nunca "sabe" que llegó → nunca confirma.
- **Moto en vivo / línea punteada:** el panel necesita posiciones frescas para mover el marcador y dibujar la ruta. Sin puntos nuevos, la moto queda quieta.
- **"Línea fija" sólida:** es el *breadcrumb* (recorrido) del panel uniendo los **2 únicos puntos viejos** que tiene con una recta. No es una ruta real (`encargado.js:523`, `dashArray: null`). La punteada de ruta a destino es `encargado.js:400` (`dashArray: '8,6'`) y necesita la posición fresca de la moto.

### 3.3 El caso de Manuel: era la APP VIEJA (no la config)

Al principio Manuel daba **2000m clavado** con coords idénticas durante días. Hipótesis inicial: permiso de "ubicación aproximada". **Falso.** A las 01:16 Nico detectó que **Manuel abría una app vieja**; apenas abrió la correcta, el GPS saltó a **14.84m** (su primer fix preciso real). 
→ **Lección:** cuando un cadete reporta GPS malo, **verificar PRIMERO qué app/versión está abriendo** antes de mandar a tocar permisos.

### 3.4 El caso de Caja "no recibe el acuse": 2 causas, NINGUNA es bug de Caja

La base está sana: todos los `delivered` se guardan bien. Caja escucha por Realtime (`canal orders-caja`) + polling cada 30s. Lo que pasaba:

1. **El auto-entregado no disparaba** (por lo del GPS) → el pedido quedaba `delivering` en Caja hasta que alguien lo cerraba a mano.
2. **Cola offline que nunca se vaciaba (BUG REAL, ya arreglado):** si al marcar Entregado fallaba la red, el pedido se marcaba entregado **solo en el teléfono** (desaparecía de la app del cadete) y se encolaba en `localStorage`. Esa cola **solo se vaciaba en el evento `online` del navegador**, que en Android casi nunca salta → la entrega **nunca llegaba a la base ni a Caja**. **Reproducido en vivo con el pedido de Francisca (#2375).**

---

## 4. Causa raíz (el "keystone")

> **El servicio nativo de GPS en segundo plano no se mantiene vivo durante el viaje.**

- El `AndroidManifest.xml` del proyecto tiene **todos** los permisos correctos: `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `WAKE_LOCK`, `POST_NOTIFICATIONS`.
- El plugin `@capacitor-community/background-geolocation` (equimaps) **está compilado** dentro del APK (`capacitor.plugins.json` lo lista).
- Entonces **no es código web**. El servicio no corre por una de estas razones (a confirmar):
  1. **Permiso por-dispositivo:** la ubicación NO está en **"Permitir todo el tiempo"** (si está en "Solo mientras se usa", Android congela el GPS al bloquear la pantalla).
  2. **Batería:** la app no está en **"Sin restricciones"** → Android mata el servicio en segundo plano.
  3. **El foreground service no arranca** (se detecta porque NO aparece la notificación fija "7Tres7 Cadete — GPS activo" mientras el cadete anda).

⚠️ Nota técnica: `node_modules/@capacitor-community/background-geolocation` está **vacío** ahora mismo → antes de cualquier recompilación hay que correr `npm install`.

---

## 5. Lo que YA se arregló esta sesión (desplegado en producción)

Todo pusheado a `main` → Vercel deploya solo. Los cadetes lo reciben **al recargar la app**.

| Build | Commit | Qué hace |
|---|---|---|
| **v59** | `893e372` | **Detección de GPS impreciso.** Banner en la app del cadete cuando el GPS llega con accuracy >150m ("Activá ubicación precisa" + botón a ajustes). En el panel encargado, el sidebar ahora distingue **"GPS frío"** (no reporta) de **"📡 GPS impreciso (~Xm)"** con WhatsApp prellenado. |
| **v60** | `360322c` | **Fix de la cola offline.** `_flushSyncQueue()` ahora corre también cada 25s, al volver la app al frente y en cada `loadOrders` (antes solo en el evento `online`, poco confiable). Una entrega marcada sin red ahora **sí o sí** termina llegando a la base y a Caja. |
| **v61** | `75a48a7` | **Red de seguridad: auto-marcar al volver al local.** Cuando el cadete vuelve al local (<90m, con fix preciso) con entregas sin marcar, le aparece un banner de **un toque: "Sí, marcar N entregadas"**. Detecta que "salió a repartir" por GPS lejos **o** por pedido en reparto >3min — **no depende del GPS del viaje** (que se muere). Marca cada pedido con su zona detectada por coordenadas. |

**Importante:** v61 es el **catch-all robusto** que funciona AUNQUE el GPS falle en la calle. Resuelve lo práctico (dejar de perseguir entregas a mano), pero **no** devuelve la moto-en-vivo ni el auto-entregado por cercanía — para eso hace falta el fix de raíz (sección 6).

---

## 6. Lo que FALTA implementar (fix de raíz — próxima sesión, con calma)

### 6.1 Hacer que el GPS de fondo corra continuo (prioridad #1)

Es lo único que devuelve **moto en vivo** + **auto-entregado real por geofence**.

1. **Verificar en el celular del cadete:** mientras anda repartiendo, ¿aparece la **notificación fija "7Tres7 Cadete — GPS activo"**?
   - Si **NO** aparece → el foreground service no arranca. Ese es el bug a cazar.
   - Si **SÍ** aparece pero igual no manda → es permiso/batería.
2. **Permisos del dispositivo:** Ajustes → Apps → 7Tres7 Cadete → Permisos → Ubicación → **"Permitir todo el tiempo"** + activar **"Usar ubicación precisa"**. Batería → **"Sin restricciones"**.
3. **Si con eso no alcanza, recompilar el APK:**
   - `npm install` (el plugin no está en `node_modules`).
   - `npm run build:web && npx cap copy android && cd android && ./gradlew assembleDebug`
   - Verificar que el `<service>` de equimaps quede en el manifest mergeado del APK.
   - Build setup en BARRA: JDK 21 + Android SDK 34 (ver `CLAUDE.md`).

### 6.2 Rediseñar el geofence (para cuando el GPS de fondo ande)

El geofence actual es frágil incluso con buen GPS:
- **Solo vigila UN pedido** (el más nuevo, `undelivered[0]`). Con 2–3 pedidos por vuelta, los demás no tienen geofence.
- **Confirma al SALIR** del radio (no al llegar) → necesita GPS preciso en la llegada Y en la partida.
- Re-geocodea la dirección en vez de usar el `delivery_lat/lng` que ya tiene el pedido.

**Plan:** que vigile **todos** los pedidos activos a la vez, confirme **al llegar** (no al salir), use las coords guardadas, y tolere mejor el margen del GPS (metros configurables). Combinado con el catch-all de v61, da cobertura máxima.

### 6.3 Mejora de schema (registrada, baja prioridad)

`delivery_settlements.zone_bonuses` guarda solo el neto. Agregar `zone_bonuses_breakdown jsonb` para preservar el desglose por pedido en el cierre.

---

## 7. Cómo verificar que algo funciona (queries útiles)

Project Supabase: `yfdustfjfmifvgybwinr` · URL `https://yfdustfjfmifvgybwinr.supabase.co` · anon key hardcodeada en `index.html`.

**Ver el GPS en vivo de un cadete (lo más útil para diagnosticar):**
```
GET /rest/v1/delivery_locations?select=latitude,longitude,accuracy,created_at&driver_id=eq.<ID>&order=created_at.desc&limit=10
```
- `accuracy` 10–35m = GPS satelital real ✅
- `accuracy` 1000–2000m + coords idénticas = ubicación de red ❌ (no sirve para geofence)
- Sin puntos nuevos durante el viaje = servicio de fondo caído ❌

**Estado de pedidos delivery de hoy:**
```
GET /rest/v1/orders?select=order_number,status,delivered_at,driver_id,assigned_to&delivery_type=eq.delivery&order=created_at.desc
```

**IDs de cadetes activos:**
| Cadete | driver_id |
|---|---|
| Manuel | `fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4` |
| Fernando | `eaed1385-aafe-460e-af37-9a9b98ef5049` |
| Cami | `6ef0bbb3-38fe-4b81-9fc9-1f001b2ce18b` |

**Local 7Tres7:** `-35.6606454, -63.7539181` (centro de las zonas).

---

## 8. Archivos tocados (referencia rápida)

- `index.html` — `_checkGpsPrecision` + banner GPS impreciso (v59); `_flushSyncQueue` reforzado (v60); `_checkReturnToBase` + `_showReturnToBaseBanner` (v61). Tracking nativo en `_startNativeTracking` (~línea 2872).
- `geofence.js` — servicio de geofence (enter 50m / exit 150m / 30s). A rediseñar (sección 6.2).
- `encargado.js` — sidebar con warnings "GPS frío" / "GPS impreciso" (v59); mapa Fleet con marcador de moto (~línea 342) y breadcrumb (~línea 523).
- `sw.js` — cache `737-cadete-v61`.

---

*Documento generado en sesión de debug en vivo. Cualquier cambio de raíz al GPS de fondo requiere recompilar el APK y reinstalarlo en los teléfonos de los cadetes.*
