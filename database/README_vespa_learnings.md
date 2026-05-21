# Aprendizajes para Vespa (Sprint 4) — training data crudo

---

## TODOs pendientes registrados

### TODO Sprint 2 final — telemetria cache vs google del edge process-geocode-queue

La metrica `cache_hits` del output JSON de la edge muestra 0 cuando
deberia mostrar valor real. Causa raiz: la edge `geocode` devuelve
`source: c.source ?? "cache"` — cuando una fila cacheada tiene
`source='google'` (la mayoria), preserva ese valor y la edge
`process-geocode-queue` lo cuenta como `google_hits` aunque fue cache.

Fix propuesto: que la edge `geocode` agregue un campo separado
`cached: true|false` al output (ya existe la variable internamente)
y que `process-geocode-queue` use ese flag para contabilizar
`cache_hits` independiente del `source` original.

Reproducir, fixear, no urgente. Cosmetico — no afecta funcionamiento
ni billing real, solo legibilidad de telemetria.

### Backlog UX Polish — color fijo por cadete + pin titilante al seleccionar

Reporte original Nico: "cuando voy seleccionando un pedido desde
encargado, los markers se ven raros, desaparecen otros al seleccionar
uno". Auditoria del codigo (sesion 21-may) no encontro bug aparente:
`_getCadeteColor(id)` usa paleta fija por `id % 8`, los pins tienen
glow + pulso si `isLive`. NO se pudo reproducir.

Si vuelve a aparecer el comportamiento raro: anotar cadete, pedido,
accion exacta + screenshot si es posible. Sin caso reproducible, no
hay codigo que tocar. Movido a backlog UX Polish (no Sprint 6 —
backlog plano que se ataca cuando aparece ventana).

---

# Patrones de aprendizaje observados



Este archivo acumula observaciones reales del pipeline de geocoding y
zonas que Vespa va a usar como training data cuando implementemos
Skill 1 (zones/addresses) en Sprint 4. NO son bugs ni fixes — son
patrones de la operacion real que requieren razonamiento de un
agente, no de un geocoder generico.

Formato: cada observacion como un bloque con la fecha, el patron y
el comportamiento esperado de Vespa cuando lo encuentre.

---

## 2026-05-21 · Patron "Calle X entre Y y Z" sin numero de altura

**Hallazgo:** Cuando un pedido tiene direccion tipo "Calle 13 entre 18
y 20, General Pico" SIN numero de altura especifico, Google Geocoding
devuelve `found=false`. Si la misma direccion incluye el numero (ej.
"calle 103 entre 18 y 20 n976"), Google si la resuelve.

**Ejemplos en geocode_cache al 2026-05-21:**

| original_address | found | source |
|---|---|---|
| `calle 103 entre 18 y 20 n976, General Pico, La Pampa, Argentina` | true | google |
| `Calle 13 entre 18 y 20, General Pico` | false | (null) |

**Comportamiento de Vespa esperado:**

Cuando vea `found=false` con patron `entre Y y Z` y sin numero:

1. Preguntar al encargado: "¿Tenes el numero de altura? Lo necesitamos
   para que Google la resuelva."
2. Si no hay numero: usar haversine al centro de las calles
   referenciadas (interpolar) y devolver coords aproximadas con
   `result_confidence < 0.5` para que sea revisada.
3. Aprender el customer_id de quien usa este formato y proactivamente
   sugerir agregarle un numero al guardarse su direccion.

**Razon para no resolverlo con regex:** la convencion local de
General Pico mezcla "entre", "esquina", "altura", numeros con y sin
sufijo bis, direccionales (norte/sur/este/oeste). El espacio de
combinaciones es demasiado grande para regex pero perfecto para LLM
con conocimiento del barrio.

---

## 2026-05-21 · Patron "calle AVENIDA" sin nombre de calle real

**Hallazgo:** direccion `calle AVENIDA 280` (literal — sin completar el
nombre de la avenida) hace que Google devuelva `found=false`. El
usuario tipeo "AVENIDA" pensando completar despues y nunca lo hizo.

**Comportamiento de Vespa esperado:**

Cuando vea direccion que matchee `^(calle|avenida|av|diagonal)\s+(AVENIDA|CALLE|AV|DIAGONAL)\s+\d+`:
1. NO reintentar 3 veces (costo Google sin beneficio).
2. Marcar inmediatamente como `needs_review` con
   `last_error='placeholder_address'`.
3. Preguntar al encargado: "¿Cual es el nombre real de la calle?"

---

## 2026-05-21 · Patron "X Entre Y y Z Num NNN" (variante con numero)

**Hallazgo:** direccion `22 Entre 105 Y 107 Num 342` falla en Google
aunque tiene numero (Num 342). El "Entre Y y Z" antes del Num
confunde al parser. La version `103 entre 18 y 20 n976` SI funciona
porque el numero esta al final, no precedido por "Num".

**Comportamiento de Vespa esperado:**

Cuando vea patron `\d+\s+entre\s+\d+\s+y\s+\d+\s+num\s+\d+`:
1. Reordenar a `calle X N°NNN entre Y y Z` antes de mandar a Google
   (mover el numero al lugar canonico).
2. Si igual falla, marcar como `needs_review` y preguntar al
   encargado por la altura exacta.

---

## 2026-05-21 · Direcciones fuera del area de cobertura

**Hallazgo:** direccion `322 número 3346` geocodea OK en Google
(lat=-35.6394565, lng=-63.7930511) pero cae fuera del radius maximo
de las zonas activas (3500m). El sistema asigna Zona 4 (la mas
grande) como fallback con `result_outside_max_radius=true`.

**Comportamiento de Vespa esperado:**

Cuando vea fila con `result_outside_max_radius=true`:
1. Calcular distancia exacta al local en metros.
2. Si <= 1.5x el radius max (5250m): aceptar Zona 4 + alertar al
   encargado: "Cliente esta a XXm, ¿confirmas envio?"
3. Si > 1.5x el radius max: marcar como `failed` y avisar al
   encargado que el pedido esta fuera del area de cobertura.

---

## Como agregar entries futuras

Cuando proceses-geocode-queue marque una fila como `needs_review` o
`failed`, agrega un bloque acá con:
- Fecha (YYYY-MM-DD)
- Patron descripto en una frase
- Ejemplos del cache (queries SQL incluidas)
- Comportamiento esperado de Vespa

Sprint 4 va a leer este archivo para precargar `vespa_lessons` con
patrones reales antes del primer dia productivo.
