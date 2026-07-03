# Cierre de sesión — 2026-07-03 (Cadete OK)

> Regla: lo que REALMENTE pasó, honesto. Separado: aplicado/verificado · diseñado/no construido ·
> pendiente-en-el-aire. Si un doc pinta todo listo, nos traiciona. **A no confiarse.**
> Día largo: la ventana de la mañana NO corrió (sesión del 2-jul muerta) y se re-ejecutó TODO por
> la tarde partido por riesgo, con dales. Detalle fino en los addendums de `SESION-CIERRE-2026-07-01.md`.

## ⏩ SI EMPEZÁS ACÁ, LEÉ ESTO PRIMERO (3 líneas)
1. **Etapa 1 multi-tenant quedó VIVA end-to-end**: ingest v3 + Caja con claim en prod, migs 87+88,
   y el shadow ya cazó su primer gap real (customers). Editor v2 es EL editor (v1 y Mapa retirados).
2. **Mañana 4-jul 15:30 ART: debut del cierre automático de mediodía** (jobid 10) — mirarlo.
3. **Contadores de Caja de la noche del 3-jul quedaron SIN leer** (timer no llegó a disparar antes
   del cierre) — leerlos es lo PRIMERO de la próxima sesión (query abajo, §3).

---

## 1. APLICADO Y VERIFICADO (producción, Supabase `yfdustfjfmifvgybwinr`)

- **RUNBOOK COMPLETO (re-ejecutado por la tarde con dales, la ventana 09-11 nunca corrió):**
  - **ingest-location v3** (merge `2b56548` + deploy): claim `x-app`/`x-business-id` + `business_id`
    explícito por fila. Smoke 400/403/accept ✅ (puntos de prueba borrados) + **tráfico real**: Manuel
    posteando por v3, filas estampadas, contador `sin_claim` de delivery_locations **planchado**
    (1886 fijo con puntos fluyendo).
  - **Caja mergeada y deployada** (`2472e40` en 7Tres7-Caja): fetch wrapper `x-app` + claim
    post-login (staff.business_id → fallback business_config). Canario estático OK; F5 hecho por
    Nico. Validación con tráfico = §3.
- **CRON MEDIODÍA jobid 10** (`30 18 * * *` UTC = 15:30 ART): dry-run COINCIDE 14/14 (reporte
  `DRYRUN-MEDIODIA-2026-07-03.md`) → aplicado pre-autorizado. **Debut real: 4-jul 15:30.**
- **MIG 87** (~12:45 ART): limpieza vespa — gate verde con drift esperado (delete 97, solo zones,
  4 address_format intactas), verificación completa, shadow 0 hits, backup vivo.
- **MIG 88** (noche): 🏆 **primera detección real del shadow system** — los 8 mismatches de los pines
  del 2/3-jul llevaron a descubrir **2.927 customers con business_id NULL** (gap de scope de la mig
  83 que ninguna auditoría manual vio). Backfill con `session_replication_role='replica'` (sin
  tormenta de eventos) + estampado fail-soft BEFORE INSERT (claim → singleton+WARNING). 0 NULLs,
  smokes ambos caminos, canario limpio hacia adelante (0 violaciones nuevas simulando la cascada).
- **FIX CORS 4 EDGES** (`f85bba6`, mediodía): geocode v11 / routes-eta v7 / snap-to-road v7 /
  vespa-resolve v4 — headers custom en el allow-list (+OPTIONS en vespa-resolve que no tenía CORS).
  → **PIN CERRADO 4/4** (RPC+Vespa/merchant_id de los 6 drags reales + recupero: 6 filas `manual_pin`
  en cache + protección verificada + validación browser-real 5/5). Restaurados de paso: geocoding L2
  del cadete (caía a Nominatim desde v99), Ordenar viajes, breadcrumb del panel (roto desde mayo),
  Resolver ahora de Vespa (nunca había pasado un preflight). REGLAS 4 y 5 nuevas en CLAUDE.md.
- **EDITOR V2 — CICLO COMPLETO EN EL DÍA (v99→v106):** merge a prod (v100) → mojibake del bump
  PowerShell restaurado (v101, REGLA 5) → layout sidebar 380px sin scroll (v102/v103) → overlay del
  plano heredado entre sub-modos: causa raíz + fix triple (v104) → sub-modo **Mapa RETIRADO** con su
  infraestructura + tooltip de modos (v105) → **gate del primer guardado real de Nico VERDE**
  (Zona 1 1500→1600m: update correcto, recargo=precio−base, centros preservados,
  `match_zone_by_coords` coherente en la franja) → **Zonas v1 RETIRADO** (v106, −216 líneas, 0
  huérfanas). **Editor final: ✨ Zonas V2 (default) + 🏘️ Barrios** (plano solo como guía ahí,
  y está corrido vs tiles — jamás usarlo de referencia). Fórmula genera anillos · drag de bordes ·
  inputs inline (el prompt() estaba bloqueado en PWA) · Voyager · anti-cruce · $500/envío · Extras F6.
- **FIX CENTRO ZONA 1**: estaba corrido ~117m al oeste (el RPC zonificaba mal la franja Z1/Z2 desde
  siempre). Normalizado al local con dale, sin retroactivo, franja verificada en ambos ejes.
- **CUENTA SUPLENTE DESACTIVADA** (`86c56c1a`): pre-check limpio (0 activos, 0 sin cierre),
  `is_active=false` + `driver_status=offline`. **Reactivación para pruebas:**
  `UPDATE staff SET is_active=true WHERE id='86c56c1a-c6e6-4dd2-95a5-5af77ef3a807';`
- (Mañana temprano, papel) applicationId decidido `com.cadeteok.app` · pricing $500/envío sin tope ·
  1-pager socia · spec editor v2 · Fase 2 re-centrada en el cadete independiente · registro iOS=PWA.

## 2. DISEÑADO, NO CONSTRUIDO

- **Detector de pin sospechoso** (`docs/DETECTOR-PIN-SOSPECHOSO.md`, umbral `business_config.pin_detector`
  default 300m): spec aprobada y **su gate (quíntuple del 3-jul verde y auditado) YA SE CUMPLIÓ** con
  la re-ejecución de la tarde → **listo para arrancar cuando Nico diga.**
- **Headers Mozo/Admin/Online**: siguiente paso de etapa 1 (~3 líneas por app, inventario en el doc
  del 1-jul §PRÓXIMO PASO). ⚠️ Nico los refirió como "branches listos" — **no se encontraron branches
  `f0/` en esos repos desde esta sesión** (pueden vivir en otra conversación): reconciliar antes de asumir.
- **Landing cadeteok.com** (HTML de Design esperando destilado + `landing_leads`): referida por Nico,
  **sin artefactos en este repo** — reconciliar de dónde vive.
- **Spec GPS-replay / contenido de marca**: ídem — no quedó registrada acá; si existe, traerla al repo.
- **Fase 2 (asociación)**: auditada y re-centrada — el cadete independiente es CLIENTE PRIMARIO del
  flujo bidireccional (`FASE2-MODELO-ASOCIACION.md` §Revisión 3-jul: `wa_identities` generalizada,
  query espejo del bot, alta iniciada por el cadete como flujo primario).
- Sigue en papel de antes: intake app-first (F3), QR-OAuth MP, marketplace visión, propina, Plus fases 2-3.

## 3. EN EL AIRE (a no confiarse)

- 🔴 **CONTADORES DE CAJA DE LA NOCHE 3-jul — SIN LEER** (el cierre de sesión llegó antes que el
  timer de las 22:15). Baseline pre-servicio: `orders` 171 · `print_jobs` 248 · `customers` 75
  (los +3 vs baseline original son los smokes de la mig 88, explicados). **Esperado con Caja+claim
  y mig 88:** orders y customers PLANCHADOS durante el servicio; `print_jobs` puede seguir sumando
  (el print-server actualiza al imprimir y sus headers van con el pendrive) y Online/Mozo tampoco
  tienen headers aún — buscar reducción atribuible a Caja, no cero absoluto. Query:
  `select tbl, op, app, sum(hits) from rls_shadow_daily_counts where dia='2026-07-03' and tbl in ('orders','print_jobs','customers') group by 1,2,3;`
- 🔴 **Primer cierre automático de mediodía: MAÑANA 4-jul 15:30 ART** (jobid 10). Mirar el settlement
  creado — el dry-run validó con muestra chica (1 pedido cash sin zona): el caso zonas/pagos mixtos
  se valida recién con cierres reales.
- 🟠 **Gate graduación notify_only: 10-jul** — semana limpia corriendo (noche 1: 73%, 0 misfires ·
  noche 2: 73%, 0 misfires). Insumo registrado: los bloqueados de afueras llegaron bien (observación
  visual de Nico); candidatos a recalibrar el 10-jul: `max_gap_s` y `no_arrival` en señal débil.
- 🟠 **applicationId `com.cadeteok.app` DECIDIDO** — rename en la próxima redistribución natural del
  APK (aviso a cadetes: reinstalar + re-login + re-permisos). **Licencia Transistorsoft gated
  post-rename, sin fecha.**
- 🟡 **Aviso a Manuel** (cierre automático de mediodía desde el 4-jul): texto listo en la
  conversación del 3-jul — confirmar que Nico lo mandó.
- 🟡 Hallazgo menor sin dueño: mismatch de nombre — el doc del 1-jul quedó como fuente con addendums
  del 3-jul; este doc consolida. Sesiones paralelas del 3-jul (landing/replay/branches) a reconciliar (§2).

## 4. CÓMO ARRANCAMOS LA PRÓXIMA

1. **Leer los contadores de la noche del 3-jul** (query en §3) → veredicto Caja+claim.
2. **Mirar el primer cierre automático real** (4-jul 15:30) → si el settlement está bien con datos
   reales, el cron queda graduado de facto.
3. Con esos dos verdes → **decidir arranque del detector de pin sospechoso** (gate ya cumplido) y
   **merges de headers Mozo/Admin/Online** (reconciliar branches primero).
4. En cola detrás: print-server con headers (pendrive) · gate 10-jul · segment-eval shadow · Fase 0
   etapa 2 (doble-login) cuando los contadores den una semana limpios.
