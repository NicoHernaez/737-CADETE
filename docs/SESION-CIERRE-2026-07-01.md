# Cierre de sesión — 2026-07-01 (Cadete OK)

> Regla: lo que REALMENTE pasó, honesto. Separado: aplicado/verificado · diseñado/no construido ·
> pendiente-en-el-aire. Si un doc pinta todo listo, nos traiciona. **A no confiarse.**

## ⏩ SI EMPEZÁS ACÁ, LEÉ ESTO PRIMERO (3 líneas)
1. **Estado:** auto-entregado en `notify_only` ON (loguea, NO marca) · roadmap SaaS escrito (6 fases) · PoC intake validado en UX (maqueta, no productivo) · **Fase 0 multi-tenant SIN arrancar**.
2. **Primer paso concreto de la próxima:** NO es código — es que **Nico DECIDA el modelo de resolución de tenant** (ver §4, opciones con trade-offs abajo). Sin eso, F0 no arranca bien.
3. **Ojo:** hay cosas aplicadas que NO se verificaron end-to-end (el pin real post-fix, el día 7 de telemetría). Ver §3 antes de asumir que algo está "listo".

---

## 1. LO APLICADO Y VERIFICADO (está en producción, Supabase `yfdustfjfmifvgybwinr`)

- **Fix del front pin** (`_savePinCorrection` en `encargado.js` — captura el error del edge, toast honesto diferenciado, log a `gps_debug`, no revierte) — **commit `eb0fe34`** (build v97).
  - VERIFICADO: el **mecanismo** del edge (mode `set_manual`) persiste `manual_pin` — probado con dirección descartable (throwaway) + limpieza.
  - 🔴 **NO verificado end-to-end desde la UI:** falta que en el **próximo pin real que mueva Nico**, `geocode_cache` quede en `source='manual_pin'`. **Nunca se confirmó con un drag real post-fix.** Hasta que pase, "está arreglado" es hipótesis fuerte, no hecho.
- **Backfill de #3485/#3483 en cache** — **SÍ se hizo.** Verificado HOY al cierre: `geocode_cache` tiene **2 filas `manual_pin`** (`calle 6 455 (bis)` y `calle 26 335 (bis)`), coords corregidas. Persisten (el guard del edge no las pisa).
- **Migración 79 — Vespa `address_format`** (captura del par texto viejo→nuevo + `context.origin` human/auto) — **commit `86bb3e5`**, aplicada. Smoke 7 casos con rollback OK.
- **Migración 80 — `coords_effect` 3 estados** (repositioned/invalidated/unchanged en address_format) — **commit `e730c69`**, aplicada. Smoke 3 casos con rollback OK.
  - ⚠️ Honesto: la 79/80 está viva pero **0 filas `address_format` reales** al cierre — nadie editó texto de dirección vía el cliente-con-header desde el deploy. La feature captura bien en smoke; **falta la primera captura real en producción** para verla end-to-end.
- **`notify_only` del auto-entregado SIGUE ON** — verificado al cierre: `business_config.autodeliver` = `enabled:true, notify_only:true`. **El auto-entregado NO marca entregas, solo loguea** `would_deliver`/`dudoso`/`aviso`.

## 2. LO DISEÑADO PERO NO CONSTRUIDO (roadmap, CERO código en prod)

- **Mapa de producto 6 fases** — `docs/PRODUCTO-ROADMAP.md` (commits `58038c2` / `21a1b3a`). Es el norte.
- **Diseño `business_wa_identities` (BSUID-ready)** — `docs/FASE2-MODELO-ASOCIACION.md`. **Papel, NO aplicado.** Ninguna tabla nueva existe.
- **Intake app-first completo (Fase 3, diseño-objetivo)** — 6 puntos: formulario 2 entradas (app + WhatsApp bot→link, misma pieza; la WA API la monta la plataforma 1 vez, número central) · cobro 3 estados · asignación = el negocio elige cadete (`cadete_business_terms`) · tandas (reusa ruteo multi-pedido) · borradores pendientes con confirmación · panel de lista del negocio. **Diseño, nada construido.**
- **PoC `poc-intake.html`** (URL: `737-cadete.vercel.app/poc-intake`) — **VALIDADO por Nico en UX**, pero es **STANDALONE: NO toca DB/app/canal, NO crea pedidos.** Es una **maqueta que funciona**, no una feature. Commits `58038c2`→`7b49424`.
- **QR-OAuth Mercado Pago** — feature de Fase 3+ (negocio conecta SU cuenta MP, cobra a su nombre, cliente→negocio directo, sin split). Anotado, NO construido. **Marketplace/split/comisión = FUERA de scope** (idea futura, explícita).

## 3. PENDIENTES DE VERIFICAR / EN EL AIRE (lo más importante — a no confiarse)

- 🔴 **Pin real post-fix:** ¿el cache queda `manual_pin` de verdad desde la UI cuando Nico mueve un pin? **Nunca se confirmó con un pin real.** Es la validación end-to-end que falta del fix `eb0fe34`.
- 🔴 **Día 7 de telemetría del auto-entregado (~1-jul):** **NO se leyó esta sesión.** Falta correr Q2 (outliers/misfires) + Q5 (falsos negativos por buffering) de `docs/AUTODELIVER-TELEMETRIA.sql` contra el criterio de graduación (1 semana + 0 outliers graves). La tabla `autodeliver_telemetry_daily` (cron nightly) tiene un guard de fecha que la vuelve inerte tras **2026-07-01 07:00 UTC** → leerla YA con Q7 antes de que deje de escribir. **Pendiente, ventana cerrándose.**
- ✅ **CERRADO (confirmado por Nico 2026-07-02):** TCL deslogueado, **Manuel logueado fijo en el J7**. La cuenta "suplente" (`86c56c1a`) calló el 30-jun 23:08 UTC porque quedó sin uso. Regla "una cuenta por equipo" cumplida en hardware. Consistente con la DB: últimos puntos mismo-segundo-distancia-imposible en la cuenta de Manuel = 1-jul 14:31 UTC, cero desde entonces; J7 (SM-G610M) posteando sano con motor Transistorsoft (first_fix ~11m, POSTs 201).
- 🟠 **Migración de limpieza APARTE (diseñada, NO aplicada):** backfill de `context.origin` en las ~838 filas históricas de `vespa_corrections` + limpieza del ruido `zones` coords→null (90/844, preexistente). Es UPDATE masivo → con su propio chequeo de colaterales. **Mostrar diff y esperar OK antes de aplicar.**
- 🟠 **Segment-eval (palanca #2 de cobertura auto-entregado):** speceado, **shadow pendiente** (corte de rutas multi-pedido <100m, 0 falsos positivos antes de aplicar). No arrancado.
- 🟠 **Licencia Transistorsoft ($399):** decisión NO tomada. **Nota que baja la urgencia:** Nico observó que en Bs As los cadetes usan el celu en soporte con pantalla abierta (foreground) → el OEM-kill pega menos. Revisar si la licencia es prioridad real o el foreground natural alcanza para el arranque.

## 4. CÓMO ARRANCAMOS LA PRÓXIMA — Fase 0 (multi-tenant), bloquea todo lo vendible

**El primer paso NO es código: es una DECISIÓN de arquitectura de Nico — el modelo de resolución de tenant** ("¿cómo sabe el sistema de qué negocio es esta sesión?"). Opciones con trade-offs:

| Opción | Cómo | Pros | Contras / riesgo real |
|---|---|---|---|
| **A. Claim `business_id` por sesión (single DB, row-level)** | La identidad autenticada trae `business_id`; RLS filtra por ese claim. Reusa `staff.business_id` (ya existe) y el patrón header `x-...-id` ya probado (REGLA 2/3). | Cambio mínimo, un solo dominio, sirve a apps **y** al bot (bot resuelve business_id y usa el mismo key). Escala, marketplace posible. | **Crux de seguridad:** un header/claim client-asserted NO es frontera si el login no está autenticado. Caja usa Supabase Auth; **Cadete/Online son phone-login SIN auth real** → el claim sería asertado por el cliente = aislamiento débil. **Requiere subir la auth.** |
| **B. Subdominio por comercio** | `merchant.cadeteok.app`, tenant desde el hostname. | Separación limpia, branding white-label, config por tenant. | El subdominio es routing/branding, **no** frontera de seguridad por sí solo — igual necesitás RLS debajo. Provisioning DNS/cert (wildcard ayuda). Más infra. |
| **C. Proyecto Supabase por tenant** | Una DB por comercio. | Aislamiento absoluto, sin riesgo RLS. | **No escala:** migraciones ×N, costo ×N, y **mata la visión cadete-céntrica** (un cadete sirviendo a varios negocios necesita a todos en UNA db). No recomendado. |
| **D. JWT autenticado + memberships (el "SaaS estándar")** | Supabase Auth emite JWT con `business_id` (o membership); RLS usa `auth.jwt()`. Para el cadete que sirve a N negocios, el claim resuelve a un **set** vía `cadete_business_terms`. | Aislamiento real, escala, un solo DB, patrón estándar. | **Lift grande:** migrar Cadete/Online de phone-login a auth real. Es la versión "bien hecha" de A. |

**Recomendación para teed-up (no decidida):** apuntar a **single-DB row-level (A→D)**, con el **crux honesto = subir la autenticación** (phone-login → identidad autenticada), porque sin eso el aislamiento RLS es teatro. `cadete_business_terms` YA es la tabla de membership que D necesita.

**Después de esa decisión, los pasos concretos de Fase 0:**
1. `business_id` en las tablas que faltan: `delivery_settlements`, `delivery_locations`, `vespa_corrections`, `print_jobs`, `dining_tables` + **backfill**.
2. Reemplazar el **puente singleton** (`fn_singleton_business_id`) por **estampado real** del merchant en el INSERT de Caja/Online/Mozo.
3. **RLS de aislamiento por `business_id`** (hoy 0 políticas) — atado al claim del modelo elegido.
4. **Apps merchant-aware** (hoy hardcodeadas a 7Tres7: LOCAL_LAT/LNG, un `business_config`, anon key).

**Las 5 decisiones de arquitectura del roadmap que siguen PENDIENTES:**
1. Resolución de tenant (F0) — **la que desbloquea el arranque.**
2. APK multi-tenant vs white-label (F1) — impacta licencia Transistorsoft.
3. Proveedor de canal WhatsApp + número central + costo de conversaciones (F3).
4. Camino de impresión (F5) — térmica directa vs posnet MP.
5. Verificación del alta bidireccional (F2).

---
*Sesión: pin fix + Vespa vía 2 (mig 79/80) + auditoría escalabilidad + roadmap producto + PoC intake. Todo commiteado y pusheado a `NicoHernaez/737-CADETE` main. Nada roto, nada a medias — pero varias cosas sin verificar end-to-end (§3).*
