# PoC — Parser de intake desde texto libre (Fase 4, validación temprana)

> Corrido 2026-07-01 contra 7Tres7 real (catálogo + `customers` + geocode v10 real). NO productivo.
> Objetivo: ver qué tan bien sale la extracción HOY y qué queda gated por D.

## Método
- Extracción LLM (patrón Claude-estructurado, mismo que vespa-resolve/ask/learn).
- Items matcheados contra el catálogo real de `products`.
- Cliente probado contra `customers` real (2905 filas).
- Direcciones geocodeadas de verdad con la edge `geocode` v10.

## Resultados (3 mensajes)

**Msg 2 (caso limpio) — `"para Ramírez, 25 n 648, 3 de carne y una coca, efectivo"`**
- ✅ items → catálogo con precio (3× Carne Trad $1900 + 1× Coca $3500 = $9200).
- ✅ dirección exacta → `25 648` geo -35.6663928,-63.7518114 (**puerta**).
- ✅ pago efectivo. ⚠️ cliente "Ramírez" (apellido) → 0 o varios, elegir.

**Msg 1 (resto con alias) — `"2 docenas surtidas a lo de la Gordi, 14 e/13 y 15, transfe"`**
- ❌ **cliente "la Gordi" → 0 matches** (`customers` `%gord%` vacío). El alias NO se resuelve por nombre.
- ⚠️ items "surtidas" → catálogo tiene sabores sueltos, no SKU "surtida" → cantidad OK (24), sabor no resoluble.
- ⚠️ "14 e/13 y 15" → geocode a **cuadra** (`C. 14 600`, -35.6619,-63.7582), no puerta.

**Msg 3 (mandado dos puntas) — `"retiro farmacia 105 bis y 26, llevar a 25 648, timbre 2, paga el que recibe"`**
- ✅ geocode de ambas puntas (origen -35.6592,-63.7721 / destino -35.6664,-63.7518).
- ⚠️ qué dirección es retiro vs entrega vive SOLO en el texto → frágil → el **formulario dos puntas lo clava**.

## Veredicto
- **Sale bien hoy**: items→catálogo (sabor explícito), pago, direcciones con número exacto → puerta.
- **Falla / gated**: (1) cliente por alias/apodo (0 matches → el **formulario "negocio elige de su lista" es más confiable** que el texto adivinado); (2) "entre calles"/esquina → cuadra no puerta (Vespa/pin manual a madurar); (3) items ambiguos → preguntar; (4) origen/destino en free-text → ambiguo → form. Todo lo per-tenant (catálogo/clientes) gated por D.
- **Conclusión**: **formulario primero (confiable), LLM-texto después** (llena un borrador editable sobre la base del form).

## Hallazgo de diseño
El alias de cliente no se resuelve con fuzzy-name (dato real: 0 matches). Refuerza el intake por
**formulario de dos puntas** donde el negocio elige el cliente de su lista, en vez de que el
sistema lo adivine del texto.
