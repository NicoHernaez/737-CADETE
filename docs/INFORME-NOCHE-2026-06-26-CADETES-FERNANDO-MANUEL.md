# INFORME — Noche de cadetes: Fernando + Manuel (3ra noche de informes)

**Fecha:** noche 2026-06-26 → madrugada 2026-06-27 (hora local Argentina = UTC−3).
**Modo de trabajo:** lectura sobre Supabase vía REST (solo lectura, anon key). NO se tocó código ni configuración esta noche. Datos tomados de `orders`, `delivery_locations`, `delivery_events`, `gps_debug`, `staff`, `business_config`, `delivery_zones`.

> Regla de este informe (igual que las 2 noches previas): separar **hecho verificado en la base** de **inferencia** y de **desconocido**. Donde no hay prueba dura, se dice "a confirmar".

---

## 0. IDENTIDADES Y REFERENCIAS

- Proyecto Supabase: `yfdustfjfmifvgybwinr` · `https://yfdustfjfmifvgybwinr.supabase.co`
- Negocio (7Tres7): `business_id = d162fbc2-7dfc-4afb-88d0-75c491876ca5`
- Local 7Tres7 (Calle 18 737): lat −35.6605061, lng −63.7541964

**Cadetes y equipos de la noche (identidad confirmada por `gps_debug.info.ua`):**

| Cadete | Cuenta (`driver_id`) | Teléfono | Build |
|---|---|---|---|
| **Fernando** | `eaed1385-aafe-460e-af37-9a9b98ef5049` (tel 2302203210) | **Samsung SM-A035M** (Galaxy A03, Android 13) | v94 |
| **Manuel — teléfono propio** | `fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4` (tel 2302639833) | **TCL T506A** (Android 12) | v94 |
| **Manuel — J7 (suplente)** | `86c56c1a-c6e6-4dd2-95a5-5af77ef3a807` (tel 2302649797) | **Samsung SM-G610M** (J7 Prime, Android 8.1) | v94 |

**Config auto-entregado vigente** (`business_config.autodeliver`, sin cambios respecto a las noches previas):
```json
{"enabled": true, "notify_only": true, "enter_m": 50, "exit_m": 150,
 "dwell_s": 45, "acc_max_m": 100, "min_pts": 3, "max_gap_s": 180, "undo_window_s": 300}
```
`notify_only: true` ⇒ el motor evalúa y registra el veredicto (`would_deliver`), pero **NO marca** el pedido entregado.

---

## 1. SETUP DE LA NOCHE — quién usó qué

- **Fernando** trabajó con un solo equipo (su Galaxy A03), cuenta propia.
- **Manuel llevó dos teléfonos en paralelo:** el suyo (TCL T506A) **+** el J7 (cuenta "suplente"). **El J7 fue el que tomó los 11 pedidos** de la noche; el TCL corrió al lado solo como track gemelo de comparación.
- **Por qué el J7:** en el TCL de Manuel **uno de los 3 pasos del wizard de permisos no quedó confirmado** (el paso 3 / suspensión profunda, que en el TCL es cosmético y nunca abre — documentado en `reference_gps_wizard_pm_cosmetico`). Para no arriesgar un track con baches, se le dio el J7 como equipo de respaldo que asegure el recorrido. **Resultado: la decisión funcionó** (ver §3): el J7 posteó continuo toda la noche.

---

## 2. VOLUMEN Y TIEMPOS POR CADETE (hecho)

Todos los pedidos quedaron en `delivered`. Tiempo = `delivering_at` → `delivered_at`. Horas en local (UTC−3).

### Fernando — 8 entregas (21:01 → 22:39 local), todas en ~1 h 40 min

| # | Dirección | Pago | Total | Zona | Tiempo |
|---|---|---|---|---|---|
| 3303 | calle 26 254 norte | efvo | $44.500 | Z1 | 9m |
| 3314 | Calle 306 890 (esq 311) | MP | $55.500 | Z3 | 20m |
| 3333 | calle 105 1346 | efvo | $35.500 | Z1 | 9m |
| 3335 | 28 696 norte esq 113 | efvo | $29.000 | Z2 | 13m |
| 3319 | 302 2050 (e/333 y 335) | efvo | $27.500 | Z3 | 20m |
| 3346 | calle 22 879 (Terrazas 4C) | efvo | $26.500 | Z0 | 7m |
| 3344 | 103 N 976 | efvo | $42.500 | Z1 | 16m |
| 3342 | calle 33 2336 esq 46 bis | efvo | $29.900 | Z2 | 24m |

Trabajó en **tandas** (2 + 3 + 3). Tiempo promedio ~14 min/pedido. Ráfaga corta y prolija.

### Manuel (J7) — 11 entregas (20:24 → 23:01 local), ~2 h 40 min

| # | Dirección | Pago | Total | Zona | Tiempo |
|---|---|---|---|---|---|
| 3306 | calle 117 bis 295 | MP | $16.700 | Z2 | 30m |
| 3316 | Av. San Martín 185 | MP | $30.500 | Z0 | 22m |
| 3311 | 14 (norte) 850 | MP | $38.500 | Z2 | 21m |
| 3302 | calle 1 nº 472 | transf | $28.700 | Z1 | 21m |
| 3315 | calle 25 oeste 155 | efvo | $29.900 | Z1 | 42m |
| 3328 | calle 17 133 | efvo | $32.700 | Z0 | 21m |
| 3331 | calle 102 430 | efvo | $29.900 | Z1 | 19m |
| 3341 | calle 19 1360 | efvo | $15.000 | Z0 | 17m |
| 3340 | 22 e/105 y 107 nº 342 | MP | $16.400 | Z0 | 16m |
| 3336 | Calle 403 2006 | efvo | $27.500 | Z2 | 33m |
| 3347 | Calle 104 Norte 258 | MP | $25.500 | Z2 | 27m |

Tandas de 3–4. Mayor volumen y ventana más larga que Fernando, con tiempos por pedido más altos (promedio ~24 min) — coherente con más viajes a zonas lejanas (Z2) y rutas más largas.

> **Además:** Manuel hizo **1 entrega al mediodía** en su cuenta propia (TCL): **#3295**, efvo $27.500, Z0, entregada 13:06 local. → **Total del día de Manuel: 12 entregas.**

---

## 3. GPS / CONTINUIDAD POR EQUIPO (núcleo del informe)

Métricas calculadas sobre `delivery_locations` de la ventana de noche (≥ 23:00Z / 20:00 local).

| Equipo | Fixes | Ventana (local) | Gap mediano | Gap máx | Huecos >3 min | Precisión (min / mediana / max) |
|---|---|---|---|---|---|---|
| **Fernando — A03** | 182 | 20:58 → 23:59 | 31 s | **28 min** | **14** | 0.8 / 14.6 / 73 m |
| **Manuel — J7 (suplente)** | 332 | 20:01 → 23:33 | 32 s | 27 min¹ | **1**¹ | 11.5 / 20.1 / 100 m |
| **Manuel — TCL (paralelo)** | 266 | 20:47 → 23:55 | 31 s | 10.6 min² | **1**² | 5.1 / 12.7 / 2000 m³ |

¹ El único hueco del J7 (27 min) es **al final**, después de la última entrega (post 23:01 local), con el equipo ya en reposo. **Durante todo el reparto activo posteó continuo.**
² El único hueco del TCL (10.6 min) es **al inicio** (20:47–20:58), mientras adquiría señal (primer fix `accuracy 2000` = triangulación, adentro del local). Después, continuo.
³ El `max 2000 m` del TCL es ese primer fix coarse de adquisición; el resto fue 5–30 m.

### Lectura

- **Manuel (J7) — el respaldo cumplió:** track **continuo y limpio en las 11 entregas**. Solo se calló al terminar el turno. La decisión de darle el J7 para "no fallar y que marque recorrido" **se cumplió en el dato**.
- **Manuel (TCL) — esta noche también anduvo bien:** pese al paso 3 sin confirmar, en movimiento posteó continuo (266 fixes, 1 solo hueco de adquisición). **Hecho:** el paso 3 sin confirmar **no rompió el track esta noche** mientras estuvo activo — confirma que ese paso es cosmético y que lo que sostiene el GPS es estar en movimiento + permisos de ubicación/batería (pasos 1 y 2). Llevar el J7 igual fue la decisión correcta: redujo el riesgo a cero sin depender de eso.
- **Fernando (A03) — entrecortado:** **14 huecos >3 min**, varios **durante el reparto activo** (20:49, 20:58, 21:08, 21:15 local), gap máximo de 28 min. La precisión es excelente cuando reporta (0.8–14 m), así que **no es GPS malo: es throttling de fondo** del equipo (Galaxy A03 es gama de entrada, con gestión de batería/segundo plano agresiva). El motor capta buen fix, pero el POST en background se corta cuando la pantalla se apaga / la app pasa a segundo plano. **Es el mismo patrón que tenía el TCL de Manuel antes de configurarlo** → Fernando necesita el mismo repaso de permisos (ubicación "Precisa/Siempre" + batería "Sin restricciones").

---

## 4. AUTO-ENTREGADO (veredictos de la noche)

Recordatorio: `notify_only: true` ⇒ el motor solo registra; no entrega solo. `dist_to_dest_m` a nivel del evento = distancia de **salida** (exit); la distancia de **llegada** real está en `health_detail.arr_dist_m` (verificado: ej. #3316 `arr_dist_m 23.0 m`, dentro de los 50 m).

### Cuadro comparativo — pedido por pedido (¿se hubiera auto-entregado?)

**Manuel (J7 / suplente) — 11 pedidos**

| Pedido | Veredicto | dwell / GPS | ¿Auto-entregado? |
|---|---|---|---|
| #3316 | `would_deliver` | llegó ~23 m · dwell 314 s · sano | ✅ SÍ |
| #3302 | `would_deliver` | dwell 180 s · sano | ✅ SÍ |
| #3315 | `would_deliver` | dwell 157 s · sano | ✅ SÍ |
| #3328 | `would_deliver` | dwell 242 s · sano | ✅ SÍ |
| #3331 | `would_deliver` | dwell 209 s · sano | ✅ SÍ |
| #3341 | `would_deliver` | dwell 349 s · sano | ✅ SÍ |
| #3347 | `would_deliver` | dwell 67 s · sano | ✅ SÍ |
| #3306 | `aviso_sin_confirmar` | sin llegada detectada | ❌ no |
| #3311 | `aviso_sin_confirmar` | sin llegada detectada | ❌ no |
| #3336 | `aviso_sin_confirmar` | sin llegada detectada | ❌ no |
| #3340 | sin evento | cerrado a mano antes del ciclo | ❌ no |

**Fernando (Galaxy A03) — 8 pedidos**

| Pedido | Veredicto | ¿Auto-entregado? |
|---|---|---|
| #3303 | sin evento | ❌ no |
| #3314 | sin evento | ❌ no |
| #3333 | sin evento | ❌ no |
| #3335 | sin evento | ❌ no |
| #3319 | sin evento | ❌ no |
| #3346 | sin evento | ❌ no |
| #3344 | sin evento | ❌ no |
| #3342 | `aviso_sin_confirmar` | ❌ no |

**Consolidado — cuántos hubieran sido positivos:**

| Cadete | Pedidos | Hubieran sido positivos | % |
|---|---|---|---|
| **Manuel (J7)** | 11 | **7** | 64 % |
| **Fernando (A03)** | 8 | **0** | 0 % |
| **TOTAL noche** | 19 | **7** | **37 %** |

**Los 7 positivos coincidieron exactamente con la entrega que el operador marcó a mano → 7/7 aciertos, cero falsos positivos.** El 37% está limitado por (a) el teléfono de Fernando sin configurar — 0 llegadas detectables — y (b) el ciclo enter→dwell→exit que exige salida (#3340). Resueltos esos dos, sobre estos mismos 19 pedidos el número sube fuerte (ver §6).

### Manuel (J7) — 11 pedidos
- **`would_deliver` sanos (gps_healthy=true): 7** → #3316, #3302, #3315, #3328, #3331, #3341, #3347. Todos con llegada detectada dentro de los 50 m, dwell ≥ umbral, GPS sano.
- **`aviso_sin_confirmar` (sin llegada detectada): 3** → #3306, #3311, #3336.
- **Sin evento: 1** → #3340 (entregado a mano antes de cerrar el ciclo enter→dwell→exit).
- **Causa de los 3 avisos:** el J7 venía posteando continuo, así que **no es falla de GPS**. Patrón esperado = **geocode corrido / muestreo** (mismas 2 causas de las noches del 24 y 25). *No verificado individualmente con haversine esta noche — marcado como inferencia consistente con noches previas, a confirmar si interesa cerrarlo pedido por pedido.*

### Fernando — 8 pedidos
- **`would_deliver`: 0.**
- **`aviso_sin_confirmar`: 1** → #3342.
- **Sin evento: 7.**
- **Causa (hecho + inferencia):** el motor **casi no pudo evaluar a Fernando** porque su GPS entrecortado (§3) no dejó una secuencia de fixes suficiente para detectar la llegada (enter→dwell→exit con `min_pts` y `max_gap`). **No es que Fernando trabajara mal** — entregó los 8 — es que **su teléfono no le dio al motor los datos** para confirmar. Es la consecuencia directa del throttling de fondo del A03.

> **Comparación que deja la noche:** el cadete con GPS **continuo** (Manuel/J7) generó **7 auto-verificaciones**; el cadete con GPS **entrecortado** (Fernando/A03) generó **0**, con el mismo tipo de trabajo. **La continuidad del GPS (config del teléfono) es el factor que habilita el auto-entregado**, independiente del desempeño real del cadete.

---

## 5. RENDICIÓN (resumen)

> Solo desglose por forma de pago y zona — sin exponer conteos como métrica de "ranking".

**Fernando — 8 entregas**
- Base 8 × $3.500 = $28.000 · agregados de zona neto **+$2.500** (Z3+Z3+Z2+Z2 = +$3.000; Z0 = −$500) → **pago cadete $30.500**.
- Cobró: efectivo $235.400 (7) · MP $55.500 (1) · **facturado $290.900**.

**Manuel (J7) — 11 entregas**
- Base 11 × $3.500 = $38.500 · agregados de zona **neto $0** (4×Z2 +$2.000 / 4×Z0 −$2.000 / 3×Z1 $0) → **pago cadete $38.500**.
- Cobró: efectivo $135.000 (5) · MP $97.100 (4) · transferencia $28.700 (1) · **facturado $260.800**.
- *(Nota: el neto de zona = $0 es exactamente el caso que el fix v58 dejó visible en el panel — el desglose por pedido se muestra aunque el neto compense.)*
- **+ mediodía (TCL):** #3295 efvo $27.500, Z0 → base $3.000 − $500 = $2.500. **Total día Manuel: 12 entregas, pago $41.000.**

---

## 6. HALLAZGOS Y PENDIENTES

1. **[Acción concreta] Configurar el teléfono de Fernando (Galaxy A03)** igual que se hizo con el TCL de Manuel: Ubicación "Precisa" + "Permitir siempre", Batería "Sin restricciones / no optimizar", datos en segundo plano. Es la causa raíz de sus 14 huecos y de que el auto-entregado no pudiera verificarlo. **Sin esto, Fernando va a seguir saliendo "entrecortado" en el mapa** aunque trabaje bien.
2. **[Confirmado] El doble teléfono de Manuel funcionó como red de seguridad:** el J7 dio el track limpio; el TCL demostró que en movimiento aguanta. Para próximas noches, con el TCL ya configurado, probablemente alcance un solo equipo — pero el J7 como respaldo es barato y elimina el riesgo.
3. **[Pendiente, igual que noches previas] Los 3 avisos del J7** (#3306, #3311, #3336): cerrar con haversine si se quiere saber cuáles son geocode corrido vs muestreo. La causa de fondo (capa de direcciones GP / geofence por segmento) ya está en el backlog del 24 y 25.
4. **[Operación] Motor nativo / heartbeat:** la solución de fondo para que NINGÚN teléfono (ni A03, ni TCL idle) dependa de la config OEM sigue siendo el endurecimiento del motor (foreground service persistente + heartbeat). Hoy se mitiga con config manual por equipo.
5. **[Activación] Sacar `notify_only`** recién cuando (a) los teléfonos de los cadetes posteen continuo y (b) la detección de llegada esté firme. Hoy Fernando es el ejemplo de por qué todavía no.

---

## 7. VEREDICTO DE LA NOCHE

- **Manuel:** noche redonda. El J7 (respaldo) posteó **continuo en las 11 entregas**; el TCL en paralelo también aguantó. La decisión de darle el segundo teléfono "para no fallar" **se ve en el dato**: track limpio de punta a punta. 7/11 auto-verificados, cero falsos positivos. 12 entregas en el día.
- **Fernando:** **trabajó bien** (8 entregas en 1 h 40 min, tandas prolijas, cobros ordenados), pero **su teléfono lo dejó mal parado en el sistema**: GPS entrecortado (14 huecos), 0 auto-verificaciones. **No es Fernando, es el A03 sin configurar.** Acción clara: repasarle los permisos como se hizo con el TCL.
- **Aprendizaje de la 3ra noche:** quedó demostrado, con dos cadetes el mismo día, que **la continuidad del GPS depende del teléfono y su config, no del cadete** — y que es el cuello de botella para activar el auto-entregado. Manuel (configurado/respaldado) = continuo y auto-verificable; Fernando (sin configurar) = entrecortado e invisible para el motor, haciendo el mismo trabajo.

---

*Generado a partir de la lectura en vivo de la base la noche 2026-06-26 (REST sobre `orders`, `delivery_locations`, `delivery_events`, `gps_debug`, `business_config`, `delivery_zones`, `staff`).*
