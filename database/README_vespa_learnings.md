# Aprendizajes para Vespa (Sprint 4) — training data crudo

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

## Como agregar entries futuras

Cuando proceses-geocode-queue marque una fila como `needs_review` o
`failed`, agrega un bloque acá con:
- Fecha (YYYY-MM-DD)
- Patron descripto en una frase
- Ejemplos del cache (queries SQL incluidas)
- Comportamiento esperado de Vespa

Sprint 4 va a leer este archivo para precargar `vespa_lessons` con
patrones reales antes del primer dia productivo.
