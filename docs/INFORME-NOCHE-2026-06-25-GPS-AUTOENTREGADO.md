# INFORME / CONTEXT-PACK — Noche de pruebas GPS + Auto-entregado (2da noche)

**Fecha:** noche 2026-06-25 → madrugada 2026-06-26 (hora local Argentina = UTC-3).
**Modo de trabajo:** monitoreo en vivo vía REST sobre Supabase (solo lectura, anon key), con un agente en segundo plano tomando snapshots cada 3 minutos entre 00:15Z y 02:06Z (21:15–23:06 local). Esta noche **sí se tocó configuración del teléfono de Manuel** (ver sección 1), pero NO se modificó ni deployó código.

> Regla de este informe: separar **hecho verificado en la base** de **inferencia** y de **desconocido**. Donde no hay prueba dura, se dice "a confirmar", no se rellena con suposición.

---

## 0. IDENTIDADES Y REFERENCIAS TÉCNICAS

- Proyecto Supabase: `yfdustfjfmifvgybwinr` · https://yfdustfjfmifvgybwinr.supabase.co
- Negocio (7Tres7): `business_id = d162fbc2-7dfc-4afb-88d0-75c491876ca5`
- Local 7Tres7 (Calle 18 737): lat -35.6605061, lng -63.7541964

**Cadetes de la noche:**
- **Manuel** → `driver_id fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4` · equipo **TCL T506A (Android 12)** · app build **v94** · motor GPS transistorsoft (nativo). Llevó **dos teléfonos en paralelo** (el suyo + el suplente) para comparar tracks gemelos.
- **Suplente** → `driver_id 86c56c1a-c6e6-4dd2-95a5-5af77ef3a807` · staff.name = "suplente cadete". Esta noche **con saldo/datos desde el inicio** (anoche la prueba A/B se abortó por falta de datos). **Tomó todos los pedidos de la noche.**

**Config auto-entregado vigente** (`business_config.autodeliver`):
```json
{"enabled": true, "notify_only": true, "enter_m": 50, "exit_m": 150,
 "dwell_s": 45, "acc_max_m": 100, "min_pts": 3, "max_gap_s": 180, "undo_window_s": 300}
```
`notify_only: true` ⇒ el motor evalúa y registra el veredicto `would_deliver`, pero **NO marca el pedido entregado**.

---

## 1. INCIDENTE MANUEL — "EN ROJO" TRAS REINSTALAR

### 1.1 Síntoma
Manuel apareció en rojo en el panel (su posición no llegaba a `delivery_locations`). El operador había **reinstalado** la app (bajó la v80 → se auto-actualizó a v94).

### 1.2 Línea de tiempo de permisos (gps_debug → permissions_status, UTC)
```
22-06 23:08  →  25-06 23:00:26 :  pm:true  bat:true  loc:true  pm_blocked:false   ← FUNCIONANDO (días)
25-06 23:12:08 (20:12 local)   :  pm:FALSE bat:FALSE loc:FALSE                    ← ⚡ REINSTALACIÓN (todo a default)
25-06 23:12:39                 :  loc:true                                        ← regranula ubicación
25-06 23:12:54                 :  bat:true   pm:false  pm_blocked:TRUE            ← regranula batería; paso 3 trabado
```
**Hecho:** en el instante exacto de la reinstalación, los tres permisos cayeron a `false` de golpe. No se "perdió sola" ninguna config: **la reinstalación reseteó todo a fábrica** (es estado de Android por-instalación, no sobrevive a un uninstall/downgrade).

### 1.3 Hallazgo central: el paso 3 del wizard es cosmético y nunca funcionó en este equipo
Auditado sobre el código **v94 real** (deployado en Vercel; el repo de la compu BARRA está atrasado ~v89):

- `pm` y `pm_blocked` **NO son estado del teléfono** — son flags de localStorage:
  `pm = localStorage('cadete_gps_pm_seen_v2')==='1'` · `pmBlocked = localStorage('cadete_gps_pm_blocked_v1')==='1'`.
- Se setean **solo** según si el botón "Abrir ajuste" del paso 3 logró abrir la pantalla del fabricante: si abre → `pm_seen`; si tira excepción → `pm_blocked`.
- **El botón SIEMPRE falla en este equipo.** Error literal del plugin transistorsoft, registrado en `gps_debug`:
  `"Failed to find POWER_MANAGER screen for device TCL T506A@12"`.
  El plugin guarda su base de pantallas de ahorro por modelo (Samsung/Xiaomi/Huawei…) y **TCL T506A no está mapeado**. De **21 toques** registrados en la historia del teléfono (1 el 21-jun + 20 hoy), **fallaron los 21**.

### 1.4 Por qué "antes funcionaba la instalación de los 3 pasos" y ahora no
Evidencia dura del **21 de junio** (build v90):
```
21-06 23:07:32   pm:false                       ← antes de tocar el botón
21-06 23:07:35   wizard_pm_intent_failed (v90)  ← tocó el botón → FALLÓ
21-06 23:08:02   pm:TRUE (v90)                  ← 27s después quedó en VERDE igual
```
- **Hecho:** el botón falló también el 21-jun (mismo error de modelo), y aun así `pm` pasó a `true` 27s después, sin que ninguna pantalla abriera (no puede abrir en este modelo).
- **Inferencia (marcada como tal):** el código viejo (pre-v91) seteaba el flag de forma **incondicional** (se ve en el repo viejo + lo documenta el comentario del código v94: *"el flag se seteaba igual… HONESTO (v91): solo marcamos visto si la pantalla ABRIÓ de verdad"*).
- **Conclusión:** "antes andaba" = el paso 3 era un **verde fingido**; nunca configuró nada real en este teléfono. Lo que sí se configura de verdad son el **paso 1 (ubicación)** y el **paso 2 (batería)** — y esos están puestos ahora también. La versión nueva dejó de fingir el verde, por eso el paso 3 queda en rojo en este equipo.

### 1.5 Config aplicada esta noche en el teléfono de Manuel
Ubicación "Precisa" + "Permitir siempre" ✓ · Batería "No optimizada" / "uso en segundo plano no se puede restringir" ✓ · Datos en segundo plano ✓ · Reinicio del teléfono. El paso 3 (suspensión profunda) **no se pudo completar** porque el botón no abre en el TCL y la pantalla de batería estándar no expone ese toggle.

---

## 2. TRACK GPS DE MANUEL (prueba A/B gemela) — solo hechos

Conteo de filas en `delivery_locations` para Manuel (UTC):

| Tramo (UTC / local) | Fixes | Estado |
|---|---|---|
| 00:00:02 → 00:33:05  (21:00–21:33) | **0** | Silencio |
| 00:33:05 → 01:38:00  (21:33–22:38) | **116** | Posteo continuo, en movimiento, precisión 7–98 m |
| 01:38 → 02:06  (22:38–23:06) | **0** | Silencio (último fix 01:37:19Z) |

**Suplente, en paralelo:** posteó de forma **continua toda la ventana** (00:14Z → 02:03Z), sin huecos sostenidos, precisión 11–42 m.

**Lo que dice el dato con certeza:** mientras Manuel estuvo **activo/en movimiento** (00:33–01:37), su TCL posteó perfecto, igual que el suplente. En los **dos extremos** (idle en el local, antes de salir y al volver) el TCL quedó mudo, mientras el suplente siguió posteando.

**Lo que el dato NO determina (no se afirma):** la causa de los dos silencios de Manuel — puede ser app cerrada, pantalla apagada + deep-sleep del TCL, o el modo "stationary" del motor (que suprime fixes parado). Con estos datos no se distingue cuál.

---

## 3. PEDIDOS DE LA NOCHE (suplente) + veredictos auto-entregado

Todos asignados a `driver_id 86c56c1a` (suplente). Tiempos en UTC.

### #3281 — "13 2482" (-35.6472122, -63.7404693)
delivering 00:09:26 · **arrived 00:17:05** (arr_dist **18.8 m**, arr_acc 35 m) · exit 00:18:12 (exit_dist 369.2 m) · dwell **67 s** · pts 3 · max_gap 85 s · gps_healthy **true**.
→ **DECISIÓN: would_deliver OK** (00:18:12). Entregado manual 00:26:59. **Acierto.**

### #3274 — "Calle 101 Número 160, Depto 4"
delivering 00:26:42 · **arrived 00:32:18** (arr_dist **4.0 m**, arr_acc 40 m) · exit 00:41:16 (exit_dist 485.9 m) · dwell **539 s** (~9 min parado encima) · pts 14 · max_gap 55 s · gps_healthy **true**.
→ **DECISIÓN: would_deliver OK** (00:41:16). Entregado manual 00:46:45. **Acierto holgado.**

### #3284 — "Calle 11 bis n 437 oeste entre 108 y 110" (-35.6691734, -63.7687369)
delivering 00:47:01 · **arrived: NULL** · **sin evento**. Entregado manual 01:01:01.
**Verificación haversine sobre el track real (25 puntos):** dist_min al punto = **77.9 m** (acc 27 m) · fixes ≤50 m: **0** · ≤80 m: 2 · ≤150 m: 6.
→ **CAUSA: MUESTREO.** El cadete pasó pegado (78 m = misma cuadra, dirección bien geocodeada), pero ningún fix cayó dentro del radio de 50 m: en moto, con fixes cada ~30-50 s, entró y salió de los 50 m entre dos puntos. **No es falla de GPS ni de dirección.**

### #3287 — "14 E 13 Y 15" (-35.6576422, -63.7636894)
delivering 01:14:24 · **arrived: NULL** · **sin evento**. Entregado manual 01:26:17.
**Verificación haversine sobre el track real (26 puntos):** dist_min al punto = **704.1 m** (acc 16 m, GPS finísimo) · fixes ≤150 m: **0**.
→ **CAUSA: GEOCODE CORRIDO.** El GPS estuvo perfecto, pero el cadete nunca estuvo a menos de 700 m del punto guardado — entregó a ~700 m de ahí. La dirección "14 entre 13 y 15" (calle numerada GP) se resolvió a un punto corrido. **No es falla de GPS.**

---

## 4. RESULTADO CONSOLIDADO AUTO-ENTREGADO (4 pedidos)

- **would_deliver válidos:** 2 → #3281, #3274. Ambos coinciden con la entrega real del operador. **Cero falsos positivos.**
- **Sin llegada detectada (arrived NULL, sin evento):** 2 → **#3284 = muestreo** (pasó a 77.9 m, ningún fix dentro de 50 m) · **#3287 = geocode corrido** (GPS perfecto, pero el punto guardado está a 704 m del lugar real). Ambos verificados con haversine (sección 3).
- `notify_only: true` ⇒ el motor no marcó ningún pedido solo (esperado, modo prueba).

**Validación clave:** los 2 `would_deliver` fueron correctos y holgados (llegó a 18.8 m y a 4.0 m, dwell 67 s y 539 s, GPS sano). El motor decidió bien cada vez que tuvo los datos de llegada. En los otros 2 el GPS también anduvo perfecto — el cuello de botella fue la **detección de llegada**: en #3284 el muestreo (radio de 50 m + puntos espaciados), en #3287 el geocode de la dirección. **Ninguno es falla de GPS ni del motor.**

---

## 5. CONTINUIDAD DEL GPS — comparación

- **Suplente:** sin cortes sostenidos en toda la noche. Posteo continuo, precisión 11–42 m. Es la vara de referencia (anda como debe).
- **Manuel (TCL):** posteo perfecto en movimiento (116 fixes en ~64 min, precisión 7–98 m), pero **mudo en los dos extremos idle**. El motor nativo posteó con status 201 durante la ventana activa.

---

## 6. PENDIENTES Y PLAN B (sugerencias — NO aplicadas)

> El usuario aclaró: el endurecimiento es **Plan B por si falla la primera config**, y **no está confirmado que reemplace la configuración que hoy funciona**. Hay que probarlo antes de tocar nada que ande.

1. **[Sugerencia / dev session] Endurecer el motor nativo en el APK** para que el background NO dependa de ajustes OEM por equipo:
   - Foreground service persistente con notificación fija.
   - `stopOnTerminate: false` + `startOnBoot: true`.
   - Heartbeat cada X s (postea aunque esté quieto → no depende del modo "stationary").
   Objetivo: cubrir los silencios idle del TCL (sección 2) sin nursing manual.
2. **[Sugerencia / fix chico] Fallback de intent en el paso 3** para equipos no mapeados (TCL/Hisense/ZTE): cuando el plugin tira `Failed to find POWER_MANAGER screen`, abrir la **ficha de ajustes de la app** con un intent genérico (funciona en todos), en vez de quedar en error. Así el wizard se puede completar y el semáforo deja de marcar "no configurado" en falso.
3. **[VERIFICADO] #3284 = muestreo, #3287 = geocode corrido** (haversine, sección 3). Fixes de raíz: para el muestreo → evaluar el **segmento entre fixes consecutivos** contra el destino (¿la recta A→B pasa a <50 m?) o subir la frecuencia cuando está a <300 m; para el geocode → seguir cerrando la **capa de normalización de direcciones GP (Vespa)**.
4. **[Operación] Compu del negocio en ~v89:** atrasada respecto a producción (v94). `git pull` pendiente, en su momento.
5. **[Activación] Sacar `notify_only`** recién cuando los fixes y la detección de llegada estén firmes — ahí el motor entrega solo.

---

## 7. VEREDICTO DE LA NOCHE

- **Incidente Manuel:** la causa del rojo fue la **reinstalación**, que borró el estado de Android (loc/bat/pm). Se reconfiguró loc+bat. El paso 3 (suspensión profunda) **no se pudo cerrar** porque el botón no abre en el TCL — pero ese paso es **cosmético** y **nunca configuró nada real en este equipo** (verde fingido en versiones viejas). No fue algo que tocó Manuel ni un cambio de código.
- **Track gemelo:** el TCL postea bien **en movimiento**, y queda **mudo idle**; el suplente postea continuo siempre. La diferencia está en los períodos estáticos → es lo que apunta a la solución de fondo (heartbeat / foreground service persistente).
- **Auto-entregado:** 2/2 veredictos correctos, **cero falsos positivos**. Los 2 sin veredicto NO fueron falla de GPS ni de motor: #3284 fue **muestreo** (pasó a 78 m, ningún fix dentro de 50 m) y #3287 fue **geocode corrido** (punto del destino a 704 m del lugar real). Ambos verificados con haversine.
- **A/B logrado:** esta noche sí corrió la comparación que anoche se abortó — suplente con datos = track de referencia limpio.

---

*Generado a partir del monitoreo en vivo de la noche 2026-06-25 (snapshots REST cada 3 min de delivery_locations, delivery_events, orders; auditoría de gps_debug y del código v94 deployado).*
