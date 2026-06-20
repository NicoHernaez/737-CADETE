# Capa de normalización de direcciones — General Pico (FASE 0 · DISEÑO)

> **✅ ESTADO (2026-06-20): PARSER CERRADO Y VALIDADO.** La fuente de verdad del modelo final es el
> código: `lib/gp-address-parser.js` (+ tests `lib/gp-address-parser.test.js`, 24/24). Este doc es el
> DISEÑO histórico; algunas decisiones evolucionaron — el modelo final (3 rangos: centro bajo 1-99 con
> ejes / centro alto 100-199 ramas N-O calle+casa / afueras 200+; San Martín = transversal pos 8;
> AFUERAS_MIN=200 y CENTRO_ALTO_MIN=100 sacados de la data; `n/nro/n°`=número; a-secas omite cardinal)
> está resumido en `CONTEXT-PACK.md §5` (sesión 20 jun). Validación: shadow read-only sobre 1000
> direcciones reales = 85% parse_ok, §6 confirmado (82 grupos >500m, hasta 6km). **Parser NO enchufado
> al flujo real todavía** — espera dale + decisión de integración (directo vs canary).
>
> _(Header viejo, ya resuelto: la "aritmética pendiente / conflicto 877" se cerró reemplazando el offset
> de San Martín por el modelo de transversal-en-lista y sacando la frontera de la data.)_
>
> Esta capa es la pieza más delicada del producto: si ubica mal, manda la moto a la cuadra equivocada
> (precedente: bug Mica/ale, $74.500). Va POR FASES con gate de validación de Nico entre cada una.
> Nada se enchufa al camino crítico sin shadow-mode validado.
>
> **Decisiones cerradas (20-jun):** #1 coord = **híbrido, FASE 1 arranca SOLO con (A)** (normalizar →
> geocodear canónico); (B) grilla determinística = endurecimiento futuro, NO ahora. #2 aritmética =
> **BLOQUEANTE**, espera direcciones reales de Nico. #3 anclas de grilla = diferida con (B). #4 alias
> = acumulativa, no bloqueante (la lista actual arranca la tabla, se suma sobre la marcha).

## 0. Decisión arquitectónica (no negociable)

La **aritmética del callejero de General Pico es LEY de la ciudad, no criterio interpretable** → va a
**código determinístico**, NO a mandamientos de Vespa ni a un LLM. Un LLM haciendo aritmética de
altura falla no-determinísticamente → mandaría motos mal. **Vespa solo interviene cuando el código NO
puede resolver** (falta un dato real, ambigüedad genuina, número que no existe).

Esta capa resuelve de raíz **dos cosas a la vez**:
- El **bug §6** (mismo input escrito distinto → coords a ~3 km: `bis`/`n`/`numero`/"entre"/"esquina").
- El **punto 1 del planteo de Vespa** (formateo automático al formato canónico de Nico).

## 1. La gramática de General Pico

**Formato canónico de Nico:** `calle [N] [altura] [orientación] (bis)`
Ej: input `25 bis entre 122 y 120, oeste 877` → canónico `calle 25 877 oeste (bis)`.

### 1.1 Ejes y orientación
- Calles **IMPARES** al oeste de la calle 2 → orientación **OESTE**.
- Calles **PARES** al norte de la calle 1 → orientación **NORTE**.
- La **calle 1** es eje de **doble numeración**: un lado sube impar normal (3,5,7…); el lado **NORTE**
  salta a serie 100+ (101,103,105…). El **cardinal indica la rama.** (Es lo que el mandamiento **P90**
  protege: Google confunde Norte/Sur; la capa lo resuelve porque conoce la rama.)

### 1.2 Aritmética de altura (el KEYSTONE — validar ANTES que nada)
- **Base:** calle impar entre transversal **2 y 102** → altura **5–99**.
- Entre **102 y 104** → **105–199**. Entre **104 y 106** → **205–299**. **+100 de altura por cada salto
  de transversal después de la 102.**
- **Fórmula derivada (A VALIDAR POR NICO):** el bloque de centenas `m` (m≥1, alturas `m·100+5` …
  `m·100+99`) corresponde a estar **entre transversal `(100+2m)` y `(102+2m)`**. Base (m=0, 5–99) =
  entre 2 y 102.
  · Ej: altura **877** (m=8) → entre transversal **116 y 118**.
  · ⚠️ **Discrepancia a resolver con Nico:** el ejemplo de Nico dice `877 entre 122 y 120`. Si la
    fórmula da 116–118, entonces o (a) las transversales que dijo el cliente eran aproximadas/erróneas
    y **la altura es la autoridad** (el parser CORRIGE el "entre" del cliente) — hipótesis preferida —
    o (b) la fórmula tiene otra constante. **Nico confirma cuál antes de FASE 1.**

- **La fórmula es REVERSIBLE — feature pedida por Nico:**
  · Dado `entre X y Y` **sin altura** → calcular altura del bloque (determinístico, **NO preguntar**).
  · Dado **la altura** → calcular y mostrar **"entre qué transversales está" en un RENGLÓN SECUNDARIO**
    (le da al cadete la cuadra exacta sin que nadie la cargue + **valida que el número exista**: si da
    una cuadra inexistente → número mal tipeado → **ESE es un caso legítimo de preguntar**).

### 1.3 Paridad = lado de cuadra (afina la coord DENTRO de la cuadra)
- Calles **impares**: el número está del lado **SUR** (hacia donde crecen las calles).
- Calles **pares**: el número par está del lado **ESTE** (hacia donde crecen las calles).

### 1.4 BIS
Modificador de **CALLE** únicamente, **nunca de altura**. `25 bis` = calle secundaria paralela corta.

### 1.5 Fuera de rango
La capa **SIEMPRE normaliza y calcula** (es barato y correcto). El chequeo de **"fuera de 3500 m /
Zona 4" es un paso POSTERIOR y SEPARADO**, NO del parser (respeta **P90**: fuera de radio, Nico
decide). Confirmado por Nico.

## 2. Los 3 componentes (en orden de prioridad)

### 2.1 ALIAS / lugares conocidos (lookup directo → cortocircuita TODO: cero geocode, cero LLM)
- **Excepciones nombradas:** Av. San Martín, Av. Circunvalación, calles de Trisquelia Golf.
- **Alias de comercios / puntos fijos:**
  - `Arcor` = `Del Centro SRL` = punto fijo **Z2** (Nico: son el mismo lugar).
  - `Trisquelia Golf` = `Cardenal` = `Hornero`/`Ornero` = punto **Trisquelia**.
- **Tabla EXTENSIBLE (schema preparado, NO implementar ahora):** a futuro, clientes del CRM con origen
  recurrente se emparentan a una coord conocida (cliente que siempre pide del mismo lado → no se
  geocodea, se resuelve por alias). Solo dejar el schema listo para sumarlo.

### 2.2 PARSER de gramática numérica
Parsea el input crudo, normaliza a canónico (`calle N altura orientación (bis)`), calcula altura/cuadra
(§1.2) y lado (§1.3), y devuelve la coord (ver §3 — decisión abierta de cómo).

### 2.3 VESPA (fallback)
SOLO cuando 2.1 y 2.2 fallan: falta un dato real, ambigüedad genuina, número que no existe en la cuadra
calculada. **Vespa NUNCA recalcula una altura que la capa ya calculó** — la aritmética es ley, no
sugerencia.

### 2.4 Respeto a corrección manual (P100, va clavado)
Si Nico corrigió una dirección a mano, **la capa NO la vuelve a tocar.** Su corrección es la verdad y
gana sobre el parser.

## 3. ⚠️ DECISIÓN ABIERTA — cómo el parser obtiene la COORD (a decidir en FASE 0)

La gramática da calle/altura/orientación/cuadra/lado de forma determinística. Falta definir cómo se
traduce a lat/lng. Dos caminos (recomiendo híbrido):

- **(A) Normalizar → geocodear el canónico.** El parser produce el string canónico limpio y se lo pasa
  a Google. *Mismo input variado → mismo canónico → misma coord* → **mata §6 por consistencia**, bajo
  riesgo, rápido. Contra: el punto final sigue dependiendo de Google (puede errar la cuadra).
- **(B) Modelo de grilla determinístico.** Calcular lat/lng desde la grilla (anclas conocidas +
  espaciado + orientación + la aritmética). Coord 100% determinística, no depende de Google. Contra:
  necesita calibrar la grilla con anclas reales (ej. el local calle 18 737 + 2-3 intersecciones
  conocidas) y validar el espaciado.
- **✅ DECIDIDO (20-jun) — híbrido, FASE 1 SOLO con (A).** El parser normaliza → geocodea el canónico
  limpio. Mata §6 porque §6 nunca fue Google: era mandarle el mismo lugar escrito de 10 formas; con
  canónico consistente Google devuelve coord estable. **(B) grilla determinística NO se construye ahora**
  — calibrar la grilla de toda la ciudad es un proyecto de semanas; queda anotado como endurecimiento
  futuro "si Google falla sobre el canónico". El ROI está en confiabilidad operativa, no en el algoritmo
  elegante (no sobre-ingeniería). El parser SIEMPRE emite canónico + cuadra + lado igual.

## 4. Casos de test (FASE 1 los congela — Nico valida la aritmética a ojo)

> Los "esperado" de abajo son **mi derivación de las reglas §1**, NO verdad confirmada. El **gate de
> FASE 1 es que Nico valide cada uno**. Si un número sale mal acá, se arregla acá, nunca en producción.

| # | Input crudo | Canónico esperado | Cuadra (entre) | Notas a validar |
|---|---|---|---|---|
| 1 | `25 bis entre 122 y 120, oeste 877` | `calle 25 877 oeste (bis)` | 116–118 (por altura) | ¿altura manda sobre el "entre" del cliente? (§1.2 discrepancia) |
| 2 | `calle 11 341` | `calle 11 341 oeste` | bloque base→3xx | impar→oeste; altura 341 (m=3) → entre 106 y 108 |
| 3 | `18 n 737` | `calle 18 737 norte` | por altura | par→norte; "n"=norte |
| 4 | `12 entre 5 y 7` (sin altura) | `calle 12 <calc> norte` | 5–7 → altura base | reverso: entre→altura |
| 5 | `1 norte 105` vs `1 sur 3` | rama por cardinal | doble numeración calle 1 | el cardinal elige la rama |
| 6 | `arcor` | alias → Del Centro SRL (Z2) | — | cortocircuito, cero geocode |
| 7 | `cardenal 245 trisquelia` | alias → punto Trisquelia | — | alias de zona |
| 8 | número que cae en cuadra inexistente | (sin coord) → **preguntar** | — | único caso legítimo de ASK |

Bordes obligatorios en la batería: base 5–99 · salto a 105–199 · 205–299 · calle 1 doble rama ·
paridad/lado · bis · "entre" sin altura · altura→entre reverso · alias · fuera de 3500 m (normaliza
igual, el chequeo de zona es aparte).

## 5. Fases (gate de Nico entre cada una)

- **FASE 0 — DISEÑO (este doc).** Mostrar → dale antes de escribir código.
- **FASE 1 — PARSER AISLADO + TESTS.** Función pura `input string → {canónico, calle, altura,
  orientación, bis, cuadra_entre, lado, coord}`. Batería de tests con los bordes de §4. NO conectado a
  nada. Mostrar tests pasando + 10-15 ejemplos resueltos → **gate crítico: Nico valida la aritmética**.
- **FASE 2 — SHADOW MODE.** La capa corre EN PARALELO al geocoding actual (no lo reemplaza). Log de
  "qué habría hecho la capa vs qué hizo el geocoding real" en tabla de comparación. Cero riesgo. Nico
  compara contra direcciones que conoce. Reportar discrepancias.
- **FASE 3 — ENCHUFE (solo tras shadow validado).** La capa va ANTES del geocode en el flujo real,
  **compartida** entre geocoding y Vespa (una sola capa, no duplicar). Mandamiento nuevo en Vespa: "Las
  direcciones de GP se resuelven primero por la capa determinística (alias→parser); Vespa solo
  interviene si la capa no puede; Vespa NUNCA recalcula una altura ya calculada." commit→push→dale.

## 6. Estado de las 4 decisiones

1. **Coord (§3):** ✅ **CERRADA** — híbrido, FASE 1 solo (A); (B) diferida.
2. **Aritmética altura↔entre (§1.2):** 🚧 **BLOQUEANTE — abierta.** Conflicto detectado (877 → fórmula
   116–118 vs Nico 120–122). Tres causas posibles: (a) error de constante/offset en la fórmula, (b) el
   "entre 120–122" era de memoria/aproximado y el 877 es el dato bueno, (c) "entre" y altura miden cosas
   distintas que asumimos iguales. **No se construye el parser sin saber cuál:** si la fórmula está mal,
   el parser ubica mal SISTEMÁTICAMENTE (peor que un error suelto). **Espera 1-3 direcciones reales
   completas de Nico** (calle + número de puerta exacto + entre qué transversales está DE VERDAD) para
   calibrar. NO usar el ejemplo original `877 entre 120-122` (tiene número y "entre" en conflicto → no
   sirve de calibración).
3. **Anclas de grilla:** ⏸️ **DIFERIDA con (B)** — no aplica hasta que se construya la grilla determinística.
4. **Alias/excepciones:** ✅ **NO bloqueante, acumulativa.** Arranca con Arcor=Del Centro, Trisquelia=
   Cardenal=Hornero, San Martín, Circunvalación. Extensible por diseño → Nico suma referencias que los
   clientes nombran ("la cancha", "el hospital", etc.) sobre la marcha. No hace falta lista completa para
   arrancar.

**Gate a FASE 1 (parser):** (1) Nico pasa las direcciones reales de calibración → (2) confirmamos/
corregimos la fórmula a ojo → (3) dale explícito. Hasta entonces, NO se escribe parser.
