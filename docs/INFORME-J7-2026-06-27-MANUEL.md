# INFORME DETALLADO — Teléfono J7 (equipo de Manuel) · noche 2026-06-27

**Equipo:** Samsung **SM-G610M (Galaxy J7 Prime)**, Android 8.1, app build **v94**, motor GPS transistorsoft (nativo). Cuenta `staff` = "suplente cadete" (`driver_id 86c56c1a-c6e6-4dd2-95a5-5af77ef3a807`, tel 2302649797).
**Contexto:** es el teléfono que lleva Manuel junto al suyo (TCL T506A). Esta noche **el TCL quedó mudo toda la jornada** (último fix 14:23 local) — **el J7 fue el único que trackeó**, así que este informe mide al equipo que efectivamente sostiene el recorrido.
**Modo:** lectura REST sobre Supabase (solo lectura) + monitoreo en vivo cada 5 min entre 20:00 y 23:30 local. `business_config.autodeliver` en `notify_only:true` (el motor registra veredicto, no marca).

---

## 1. CONTINUIDAD GPS — el punto fuerte del J7

Sobre `delivery_locations`, ventana de la jornada (22:13Z → 04:06Z / 19:13 → 01:06 local):

| Métrica | Valor |
|---|---|
| Fixes posteados | **627** |
| Gap mediano entre fixes | **31 s** |
| Gap máximo | 926 s (15,4 min) |
| Huecos > 3 min | **1 solo** |

**El único hueco** fue 23:40:57 → 23:56:22Z (20:40 → 20:56 local), y cayó **entre rondas** (después de entregar #3373 a las 20:18 y antes de salir con #3386 a las 20:54) — equipo en reposo, no en reparto. **Durante el reparto activo, posteo continuo de punta a punta.**

> Comparación: es el mismo nivel de continuidad que tuvo el J7 la noche del 26 (1 solo hueco, también idle). Dos noches seguidas de track limpio. El J7 viejo (Android 8.1) **aguanta el background mejor que el TCL** de Manuel (que hoy ni arrancó).

## 2. PRECISIÓN

| | min | mediana | p90 | max |
|---|---|---|---|---|
| accuracy (m) | 11,5 | **15,0** | 33 | 100 |

Distribución: **≤15 m: 311 fixes (50 %)** · 16–30 m: 243 (39 %) · 31–50 m: 40 (6 %) · 51–100 m: 33 (5 %) · >100 m: 0.

El 89 % de los fixes salieron con ≤30 m de error. Para un equipo de gama 2016 es muy buena precisión, holgada bajo el umbral `acc_max=100 m` del motor.

---

## 3. PEDIDO POR PEDIDO (10 entregas, 19:51 → 22:33 local)

| # | Dirección | Zona | Pago | delivering→entregado | Llegada (arr_dist) | dwell | Veredicto motor |
|---|---|---|---|---|---|---|---|
| 3371 | calle 22 221 e/7 y 5 | Z0 | MP | 20m | 29,2 m | 135 s | ✅ would_deliver |
| 3373 | Clínica Arg., S.Martín 740 | Z0 | MP | 7m | 32,5 m (5 fixes <50 m) | — | ⚠️ **sin evento — cerrado a mano antes de salir** |
| 3386 | calle 16 526 norte | Z1 | efvo | 30m | 43,4 m | 393 s | ✅ would_deliver |
| 3387 | calle 5 465 | Z0 | MP | 29m | **8,8 m** | 183 s | ✅ would_deliver |
| 3394 | 407 bis 1631 | Z3 | efvo | 29m | nunca <50 m (mín 68 m) | — | ❌ aviso (no_arrival) |
| 3395 | calle 20 514 norte | Z1 | transf | 29m | 31,3 m | 121 s | ✅ would_deliver |
| 3402 | 35 e/12 y 14, 532 D6 | Z1 | efvo | 15m | 18,5 m | 275 s | ✅ would_deliver |
| 3372 | calle 44 330 e/7 y 9 | Z2 | MP | 15m | 29,1 m | 185 s | ✅ would_deliver |
| 3410 | calle 19 1360 | Z0 | efvo | 14m | 14,2 m | 116 s | ✅ would_deliver |
| 3416 | 34 bis 445 norte | Z2 | efvo | 12m | nunca <50 m (mín 61 m) | — | ❌ sin evento (no_arrival) |

Tandas de 2–3, tiempos sanos (promedio ~20 min/pedido). Las llegadas detectadas fueron todas finas: 8,8 a 43 m.

---

## 4. AUTO-ENTREGADO — resultado del J7

| Resultado | Cantidad | Pedidos |
|---|---|---|
| **would_deliver** (sano, hubiera auto-entregado) | **7** | 3371, 3386, 3387, 3395, 3402, 3372, 3410 |
| Recuperable por **mig 76 (permanencia)** | 1 | **3373** |
| Miss por **muestreo/geocode** (pasó a 60–68 m) | 2 | 3394, 3416 |

- **Los 7 would_deliver coinciden con la entrega manual del operador → 7/7 aciertos, cero falsos positivos.** arr_dist de 8,8 a 43 m, GPS sano en todos.
- **#3373 = el caso que ataca la migración 76** (ya en GitHub, sin aplicar): el cadete llegó a 32,5 m con **5 fixes dentro de 50 m**, pero el operador marcó entregado a los 3,5 min, **antes de que Manuel se alejara 150 m**. El ciclo enter→dwell→**exit** se frenó y nunca confirmó. Con el camino "confirmar por permanencia" (parado ≥120 s dentro del radio), **este pedido habría dado would_deliver**. → con la 76 aplicada, el J7 pasa de **7/10 a 8/10 (80 %)** sobre esta misma noche.
- **#3394 y #3416 = misses reales de detección**, NO de GPS (el J7 venía preciso 15–18 m): pasó a **68 m** y **61 m** del punto, sin ningún fix dentro de 50 m. Material directo para evaluar el fix de geofence por segmento (¿la recta entre dos fixes cruza los 50 m?) y/o la capa de direcciones GP. **Pendiente de validar antes de tocar producción.**

---

## 5. RENDICIÓN (J7 / Manuel) — 10 entregas

- Base 10 × $3.500 = $35.000 · agregados de zona **neto $0** (4×Z0 −$2.000 / 3×Z1 $0 / 1×Z3 +$1.000 / 2×Z2 +$1.000) → **pago cadete $35.000**.
- Cobró: efectivo $174.000 (5) · MP $142.300 (4) · transferencia $37.500 (1) · **facturado $353.800**.

---

## 6. VEREDICTO — el J7 como equipo de Manuel

- **Cumple sobrado.** Segunda noche seguida con track **continuo en reparto** y un solo hueco idle. Precisión mediana 15 m. Es un equipo confiable para sostener el recorrido — más confiable hoy que el TCL propio de Manuel, que volvió a quedar mudo.
- **Auto-entregado:** 7/10 limpios sin un solo falso positivo. Con la migración 76 (permanencia) sube a 8/10 sobre esta misma noche. Los 2 restantes (60–68 m) son detección/geocode, no GPS.
- **Recomendación operativa:** que Manuel **siga con el J7 como equipo principal de tracking**. El TCL puede quedar como respaldo, pero hoy no aportó. Vale revisarle al TCL los permisos de batería/segundo plano (mismo repaso que necesita el A03 de Fernando) si se lo quiere recuperar; mientras tanto, el J7 solo alcanza.

---

*Generado a partir del monitoreo en vivo de la noche 2026-06-27 (snapshots REST cada 5 min) + lectura completa de `delivery_locations` (627 fixes), `delivery_events`, `orders`, `gps_debug`. notify_only activo: ningún pedido fue marcado por el motor.*
