# Hallazgo — Normalización del INPUT de direcciones (NO es envenenamiento de cache)

> **Estado 20-jun-2026: HALLAZGO documentado, NO arreglado.** Hilo propio, distinto del GPS.
> Más valioso de lo que parecía: explica fallas viejas de geocodeo **no detectadas**. No tocar
> hasta confirmar alcance con las 1-2 direcciones puntuales que va a pasar Nico.

## Qué se reportó
"Esta semana el geocoding cambió direcciones / toma mal direcciones recurrentes" — sospecha de
**cache envenenada** (riesgo plata: entregas a dirección equivocada, como el bug Mica/ale $74.500).

## Qué se midió (read-only sobre `geocode_cache`, 20-jun)
- **NO es envenenamiento por re-escritura:** **0 entradas re-geocodeadas** (updated_at > created_at)
  en los últimos 14 días. El cache no muta entradas existentes; solo agrega nuevas.
- Las entradas **creadas esta semana resuelven mayormente BIEN** a General Pico (`source=google`,
  formatted "Gral. Pico, La Pampa").
- Solo 2 entradas fuera de GP, **ambas del 5-may** (viejas) y por texto que confunde a Google:
  `"...Santa Rosa, general pico"` → Santa Rosa; `"...esquina 209..., general pico"` → Esquina (Corrientes).

## El patrón REAL (causa raíz reclasificada)
**La misma dirección escrita distinto produce coords distintas** (hasta ~3 km de diferencia),
porque cada variante de texto genera su propio `address_key` y su propio geocodeo. Ejemplos
capturados (`geocode_cache`, esta semana):

| Texto del operador/cliente | Coords cacheadas | Nota |
|---|---|---|
| `calle 17 (bis) 1816, depto 3°` | −35.6767, −63.7737 | misma casa… |
| `calle 17 1816 (bis), depto 3°` | −35.6542, −63.7449 | …pero 2 puntos distintos |
| `18 n 737` | −35.6494, −63.7678 | "n" = norte mal interpretado |
| `calle 18 737` | −35.6605, −63.7541 | **este es el local real** |
| `10 numero1880 dpto 17` | −35.6483, −63.7783 | vs… |
| `calle 10 1880, dpto 17` | −35.6737, −63.7462 | …misma casa, 2 puntos |

Variables que rompen: **`bis`** (y dónde se ubica), **`n` / `norte`**, **`numero`/`N°`**, comas y
"entre/esquina", duplicación de ciudad en el `address_key`.

## Por qué importa (más que el síntoma reportado)
Es un problema de **normalización del INPUT antes del lookup**, NO de la función `geocode` en sí
(Google/Nominatim devuelven lo que les pedís; si el texto es ambiguo, el punto cae mal). Explica
**fallas históricas no detectadas**: cada vez que el mismo cliente se escribió distinto, fue a un
punto distinto → zona/recargo/entrega potencialmente mal, en silencio.

## Hipótesis abierta (pendiente input de Nico)
¿Vespa v3 multi-ciudad (~5 días atrás) empeoró esto al cambiar el contexto de ciudad del lookup?
**Pendiente:** Nico pasa **1-2 direcciones puntuales** que vio mal → comparar **cacheado vs
`force_refresh:true`** para distinguir (a) cache vieja a borrar puntual vs (b) la función en vivo
cambió su comportamiento esta semana.

## Dirección de fix (NO implementar aún)
Normalizar el texto ANTES de armar el `address_key` / llamar a geocode: canonicalizar `bis`,
expandir `n`→`norte`, sacar `numero`/`N°`, normalizar separadores, y NO duplicar ciudad. Idealmente
una sola capa compartida (es la misma lógica que Vespa ya razona). Decidir alcance con los datos
de las direcciones puntuales.
