# Marketplace de cadetes — Visión norte (NO construir · registro)

> Estado: **visión registrada** (Nico, 2026-06-23). NO se construye ahora. Es la culminación del modelo
> cadete-céntrico que se está diseñando con el plus. Se anota con los cimientos mapeados para no perderla.

## Qué es
Directorio **público** donde un negocio o persona busca un cadete disponible y lo contrata directo. El
cadete independiente publica su **perfil, precios y disponibilidad**; el cliente elige. **El marketplace
= la cuenta del cadete mostrada al mundo.**

## Componentes (con su cimiento YA existente — esto es lo valioso)

| Componente | Qué | Cimiento que YA existe |
|---|---|---|
| **1. Precios públicos del cadete** | Qué cobra, constatable por zona y horario. El cadete publica precios que salen de su estructura de tarifas. | **El motor de tarifas que se está diseñando AHORA** (plus + `base_trip_fee` por relación en `cadete_business_terms`). Surcharge por zona ya existe (`delivery_zones`). |
| **2. Semáforo de estado público** | 🟢 libre / 🟡 viajando / 🔴 offline, visible al público. | **`staff.driver_status`** (online/busy/offline) ya existe — hoy visible solo para el encargado en Fleet. Falta: **exponerlo hacia afuera** + mapeo de colores. |
| **3. Proximidad opcional** | El cadete puede OPTAR si la gente ve que está cerca de la zona del viaje (para ciudades grandes). | **GPS en background** (recién hecho confiable, jun-2026). **CLAVE: privacidad configurable** — opt-in del cadete, granular (zona aproximada, NO punto exacto). En ciudad grande no se expone ubicación exacta a desconocidos. |

## Por qué encaja ahora (orden, no construcción)
El **modelo cadete-céntrico** (cadete = centro, negocios = sus clientes), que se está diseñando con el
plus (`cobro_directo` + `cadete_business_terms`), es el **paso previo**: primero el cadete tiene
**cuenta + precios + estado**; después esa cuenta se hace **pública** en el directorio. Las piezas de
hoy (GPS confiable, `driver_status`, motor de tarifas, relación cadete↔negocio) son sus **ladrillos**.

## Dependencias antes de construirlo (para cuando llegue)
- **Multi-tenant operativo real** (Sprint 6 fase 2 — hoy solo registro self-service).
- **Tabla de relación cadete↔negocio** (`cadete_business_terms`, ya creada para el plus en Fase 1b).
- **Privacidad / ubicación configurable** (opt-in granular del cadete).
- **Sistema de descubrimiento / búsqueda** (directorio, filtros por zona/precio/estado).
- **Reputación / reseñas del cadete** (un marketplace necesita confianza — probablemente nuevo).

**No es corto plazo — es la visión norte del producto.** Los frentes reales de ahora son el **plus**
(modelo cadete-céntrico) y la **propina** (ver `PROPINA-SPEC.md`).
