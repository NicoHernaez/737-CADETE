# Detector "Pin sospechoso" — spec APROBADA (auditoría de Nico 2026-07-02)

> **Estado: ✅ CONSTRUIDO Y VIVO (2026-07-04, dale de Nico).** Migración **91** (no 88 como
> preveía la spec: la 88 la ocupó el backfill de customers) + build **v109**. Vista
> `v_pines_sospechosos` + sección "📍 Pines sospechosos" en tab Inteligencia + flujo
> "Corregir en mapa" (dos marcadores en Fleet, rojo draggable = flujo v99, verde = parada
> real con "usar esta posición"). **Ajuste con datos reales:** se sumó un 6º filtro
> `local_excl_m` (default 150 m) — en el dry-run de 14 días, 31 de 43 candidatos tenían la
> "parada real" a <50 m del LOCAL = marca tardía (el cadete marca Entregado al volver), no
> pin corrido. Con los 6 filtros: 10 direcciones listadas en 14 días. Detalle abajo intacto
> como spec de referencia.
> Primer consumidor del evaluador GPS más allá del auto-entregado (ver patrón en
> `PRODUCTO-ROADMAP.md`).

## Qué es
Cuando la entrega real ocurre lejos del pin geocodeado, avisarle al encargado para
corregir el pin — **modo lista, sin notificaciones**. Cierra el ciclo:
telemetría detecta → humano corrige (flujo pin v99) → Vespa aprende → cache mejora.

## (a) Detección — vista read-only `v_pines_sospechosos` (mig 88)

**Señal:** pedido delivery entregado cuya **parada real** del cadete quedó a más de
`umbral_m` del pin geocodeado. Parada real = **cluster de detención**: ≥3 fixes
consecutivos, ≥60s quieto, accuracy ≤50m c/u, el más cercano en tiempo a la marca
manual (±10 min). Distancia = centroide del cluster → pin.

**⚙️ Umbral PARAMETRIZABLE (refinamiento de Nico):** los parámetros viven en
`business_config.pin_detector` (jsonb, mismo patrón que `autodeliver`):
```json
{ "umbral_m": 300, "ventana_dias": 14, "cluster_min_pts": 3,
  "cluster_min_s": 60, "acc_max_m": 50 }
```
La columna la crea la mig 88 UNA vez; después se calibra con `UPDATE`, **sin
migración**. Default 300m. Primera semana: Nico observa la lista y calibra.

**5 filtros anti-falso-positivo** (cada uno mata un caso real ya visto):
1. **Cluster requerido** — un fix suelto post-gap de GPS (caso #3387) no forma cluster → no aparece.
2. **`would_deliver ok` → excluido** — llegó al pin, nada que corregir.
3. **GPS mudo en ±10 min → excluido** — sin evidencia no hay acusación.
4. **Tandas** — si el cluster corresponde a otro pedido del driver entregado ±3 min (cluster a <100m del pin de ese otro) → excluido.
5. **Dedup por `address_key` + reincidencia** — una fila por dirección con `veces`, peor distancia, último pedido; 2+ ocurrencias = señal fuerte; ventana `ventana_dias`.

**Implementación:** vista read-only primero (lateral sobre `delivery_locations`,
14 días es barato) = riesgo cero. Si pesa, mover el cómputo al sweep — decisión
diferida con datos.

## (b) Panel encargado — tab Inteligencia
Sección **"📍 Pines sospechosos"**: lista `dirección · veces · peor distancia ·
último pedido` + botón **"corregir en mapa"** → mapa Fleet centrado con **dos
marcadores**: pin actual (**rojo**) y parada real del cadete (**verde**), con el
marker draggable del flujo v99 existente (`_savePinCorrection` → RPC
`correct_delivery_pin` + edge `set_manual` + toast honesto). No se inventa flujo
nuevo de corrección.

## (c) Post-corrección — auto-limpieza
- Corregir deja `geocode_cache.source='manual_pin'` → la vista **excluye**
  direcciones con manual_pin más nuevo que su último pedido listado → la fila
  desaparece sola.
- Vespa captura la corrección (skill `geocode`, con `merchant_id` estampado por mig 84).
- **Reincidencia post-manual_pin** → reaparece con badge **"ya corregida antes"**:
  eso no es pin malo, es cliente que recibe en otro lado — información distinta,
  no re-corregir a ciegas.

## Costo al construir
Mig 88 (columna `pin_detector` + vista) + una sección en `encargado.js`.
Read-only, no toca `notify_only` ni el evaluador. Construible en paralelo a la
semana limpia de telemetría (gate 10-jul).
