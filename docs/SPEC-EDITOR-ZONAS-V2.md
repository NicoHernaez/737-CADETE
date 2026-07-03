# SPEC — Editor de Zonas V2 (fórmula → anillos)

> **SPEC, NO CONSTRUIR.** Refinamiento de Nico registrado 2026-07-03.
>
> ⚠️ **Nota de reconciliación:** al 3-jul este archivo NO existía en el repo ni en el disco (la spec
> original vivía en conversación, nunca se materializó). Esta versión la escribe desde el
> refinamiento de Nico + los ítems que él marcó como "mantener" (§5). Si aparece una versión previa
> más completa en otro canal, reconciliar contra esta — el refinamiento de §1-§4 manda.

## 1. Modelo central (CORREGIDO): la FÓRMULA genera los anillos, no anillos manuales

El operador NO dibuja zonas una por una. Define 4 números y el mapa se dibuja solo, **en vivo**:

| Campo (sidebar) | Default sugerido (editable) |
|---|---|
| Precio base | $3.500 |
| Alcance del base | 1.000 m |
| Paso de distancia | 500 m |
| Incremento por paso | $500 |

Con esos valores el mapa genera **4-5 anillos concéntricos automáticamente** (base + pasos). Cambiar
cualquier campo redibuja al instante.

**Línea de costo visible en el sidebar, junto al desglose por zona:** `Cadete OK: $500/envío`.
Transparencia de costos como argumento de venta — el operador ve en la misma pantalla lo que cobra
por zona y lo que le cuesta la plataforma (ver `PRODUCTO-ROADMAP.md` §Modelo comercial).

- **"+ Anillo"**: botón para extender la cobertura más allá de los anillos generados (agrega un paso
  más con la misma fórmula).
- **Modo avanzado (power-user, NO default):** editar un anillo individual (radio o monto) **rompe la
  fórmula y pasa el editor a manual**. Es el caso 7Tres7 actual — Zona 0 con ajuste negativo (-$500)
  porque Nico absorbe extras. Queda soportado, pero el flujo default es la fórmula.
- **"Guardar cambios"**: siempre visible, `disabled`, se habilita al primer cambio (dirty-state
  estándar). Nada se persiste hasta el click.

**Racional:** los defaults sugeridos son **precios de arranque realistas del interior** — un campo
precargado con un número creíble convierte mejor que un campo vacío; el abandono de onboarding se
juega ahí. El que sabe, los pisa; el que no, arranca con algo sano.

## 2. Wizard — paso 1

**Ubicación + NOMBRE del negocio, los dos juntos** en la primera pantalla (no separados).

## 3. Recuadro "Extras" (placeholder desde el día uno)

La UI reserva desde el día uno un recuadro **"Extras"** — deshabilitado/placeholder — para:
- mandados por tipo · espera por tiempo · manejo de efectivo.

Se **activa en FASE 6** del roadmap (`PRODUCTO-ROADMAP.md` §F6 — extras del cadete, `cadete_plus`
ya dormido en migs 69/70). El placeholder comunica el roadmap al operador sin construir nada.

## 4. Persistencia

Mismo destino que hoy: `delivery_zones` (anillos concéntricos con `surcharge`). La fórmula es una
capa de GENERACIÓN sobre el mismo schema — un merchant con fórmula intacta y uno en manual guardan
el mismo tipo de filas. (Si hace falta recordar la fórmula, columna/JSON aparte en `business_config`
— decisión de implementación, no de spec.)

## 5. Se mantiene de la spec original (arrastre, a reconciliar)

- **Drag de bordes bidireccional** (arrastrar el borde de un anillo ajusta radio; ya existe el patrón
  en `onboard.html` P3 con handles arrastrables).
- **Comandamiento de zonas visible** en el editor.
- **Dependencias: Leaflet + Google Places** (mismas del onboarding; Places con fallback como en
  `onboard.html` — browser key pendiente de Nico).

## 6.b Retiro del editor viejo (decisión Nico 3-jul, en dos tiempos)

- ✅ **Sub-modo "Mapa": ELIMINADO 3-jul (v105)** con toda su infraestructura (drag/scale/save de
  bounds del plano). Existía solo para alinear `plano-gp.png`; sin plano en v2/Zonas, quedaba
  huérfano. El plano vive ÚNICAMENTE como guía de dibujo en Barrios (y está corrido respecto de
  los tiles reales — no usarlo jamás como referencia de posición). Default del tab Editor: Zonas V2.
- ⏳ **Sub-modo "Zonas" (v1): se retira DESPUÉS del primer guardado real verificado del v2.**
  CHECKLIST del gate (correr cuando Nico haga un cambio chico real con v2):
  1. Nico guarda un cambio real chico desde el v2 (avisar antes o después).
  2. Verificar `delivery_zones`: update correcto (radio/surcharge esperados), **recargo = precio −
     base**, **centros preservados** (ninguna fila cambió de center), sort_order coherente.
  3. Probar `match_zone_by_coords` con 2-3 coords de la franja afectada → zonifica según lo guardado.
  4. Si todo coincide → retirar v1 (botón + panel + funciones `_initZonasMode`/`_renderZoneRings`/
     `_renderZoneList`/`_editZone*`/`_saveZone`/`_deleteZone`) en el commit siguiente — eliminar,
     no ocultar.

## 6. Relación con lo existente

- `onboard.html` P3: 5 anillos concéntricos con handles + surcharge + quién paga → es el ancestro
  directo; V2 lo reemplaza por fórmula-first.
- Tab Editor del panel encargado (modo Zonas): mismo destino de reemplazo cuando esto se construya.
- `zone_surcharge_paid_by` (Sprint 6.7 del CONTEXT-PACK): quién paga el recargo sigue siendo config
  aparte, no entra en la fórmula.
