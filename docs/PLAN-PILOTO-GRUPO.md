# Plan — Piloto "Grupo de Cadetes" (la cadetería ES el tenant)

> Plan multi-sesión. Vive en el repo (no en la conversación) — lección de la spec fantasma.
> Creado 2026-07-15. Es el **adelantamiento de la Etapa E** del `PLAN-F0-MULTITENANT.md`: no esperamos
> clientes-negocio; el piloto del grupo ES el segundo tenant real que valida la tesis del producto.
> **Estado: PAPEL PARA AUDITORÍA DE NICO — nada construido todavía.**

## Insight central (decisión de Nico, 15-jul)
- **EL GRUPO ES EL TENANT.** Una cadetería de ~8 cadetes en General Pico se da de alta como **un** merchant
  en `business_config` (`operator_type` nuevo = cadetería/grupo).
- **Las ~5 pizzerías que atiende NO se registran.** Son **etiquetas de origen** en cada pedido
  (`orders.origen`), no tenants. Si el piloto funciona, **se vuelven leads mirándolo operar** (el mejor pitch
  es verlo andar).
- Esto convierte al par **grupo + 7Tres7 en los dos tenants reales** que justifican todo F0. El aislamiento
  (Etapa A ✅ + C3 enforcing) es exactamente para esta convivencia.

---

## 🚦 GATE DEL PILOTO (duro — decisión de Nico 15-jul, tras el incidente de leaks)
**La remediación en batch de los 19 leaks de lectura restantes** (`docs/AUDITORIA-LECTURAS-PANEL-F0.md`) **es
PRE-REQUISITO de que Grupo Pico tenga DATOS REALES** (cadetes, pedidos, cierres). Secuencia OBLIGATORIA:

1. **B-thin mergeado** — con el gate de auditoría del orquestador (cruzar cada camino de datos del B-thin
   contra la tabla de la auditoría; lo sospechoso que consuma se arregla primero).
2. **Batch de remediación de los 19 leaks** restantes (panel + app cadete) — `.eq('business_id', …)`.
3. **Recién AHÍ** Nico carga la config real del grupo post-charla (cadetes reales, primeros pedidos, cierres).

**⛔ Que NADIE llene Grupo Pico con datos reales antes de tapar los 19.** Hoy GP está VACÍO (solo 4 zonas +
1 integración form) → los 19 no leakean material. En cuanto GP tenga orders/cadetes/settlements, cada leak
sin tapar mezcla data cross-tenant en el panel de 7Tres7 (Fleet/Intel/Histórico = plata) y viceversa.

---

## 1. Inventario — qué ya sirve TAL CUAL para el grupo

| Capacidad | Estado | Detalle |
|---|---|---|
| **Alta multi-tenant** | ✅ backend vivo | RPC `insert_merchant` (migs 66/67): crea `business_config` + encargado en `staff` + zonas, scopeado al `business_id` nuevo, sin tocar 7Tres7. ⚠️ falta valor de enum `operator_type` para "cadetería" (hoy: `restaurant_with_fleet`, `independent_courier`). |
| **Cadetes** | ✅ | `staff` role `cadete`, `business_id` del grupo. Login por teléfono, GPS al login. |
| **GPS + alta de teléfono** | ✅ | Motor Transistorsoft + wizard `onboard.html?equipo=1` (permisos por marca, prueba de GPS, `device_checks`). |
| **Zonas propias** | ✅ | Editor v2 (anillos + surcharge + quién paga) **scopeado por tenant** (mig 94, A1). El grupo define sus zonas/tarifas. |
| **Cierres por cadete** | ✅ | `delivery_settlements` por cadete + shift (mediodía/noche), balance. |
| **Historial** | ✅ | Tab Histórico (por cierre / por pedido) con filtros + CSV. |
| **Aislamiento de efectos** | ✅ | Etapa A de F0: triggers scopeados por tenant → un pedido del grupo **NO imprime** en 7Tres7 ni matchea sus zonas. |

## 2. Qué falta MÍNIMO para operar un turno real

> Criterio: lo mínimo para que el grupo **opere un turno**. Pulir viene DESPUÉS de ver ese turno.

**(a) Intake rápido de pedidos (con campo "origen/pizzería").** _(Estado verificado 15-jul contra código+DB.)_
- Semilla: el **PoC de intake canónico** ("puentes universales", commit `2c45b73`) — **todo SOURCE-only,
  nada deployado**. Piezas: `intake-form.html` (+ `intake-qr.html`, `poc-intake.html`); edge
  `supabase/functions/merchant-intake/` (**NO deployado**); edge `intake-vision/` (foto→visión, NO deployado);
  mig `92_merchant_integrations_intake_canonico.sql` (**NO aplicada** — la tabla `merchant_integrations` no
  existe y `orders` no tiene `external_source`/`external_order_id`). Docs: `INTAKE-CANONICO.md`,
  `ADAPTADOR-FORMULARIO.md`, `PUENTES-UNIVERSALES.md`.
- **Cómo funciona:** form → POST canónico → `merchant-intake` autentica `api_key`→`business_id` (vía
  `merchant_integrations`) → **INSERT directo a `orders`** (`status='confirmed'`, `driver_id=NULL`, no toca
  `assigned_to` — REGLA 1), idempotente por `(business_id, external_source, external_order_id)`. **Ya scopea
  por tenant** (lo resuelve la api_key) y **ya reusa geocode/zona** (driver_id NULL → entra al despacho;
  `geocode_queue` + zona ya scopeados por tenant, mig 94). **El blocker histórico (triggers de `orders` sin
  scopear → imprimiría en 7Tres7) YA está resuelto** por la Etapa A de F0 (14-jul).
- **Falta mínimo:**
  1. **Campo `origen`/pizzería — NO existe.** `orders.source` es el CANAL (caja/web/mozo), no la pizzería; el
     "retiro/pickup" del form es la dirección de pickup, no una etiqueta. Agregar columna (ej. `orders.origin_label`)
     + capturarla en el form + **leerla en el edge** (hoy el `pickup` se descarta) + mostrarla en la card del cadete.
  2. **🐞 Dos bugs de contrato form↔edge que HOY bloquean que entre un pedido:** (i) el form manda
     `delivery.address` anidado pero el edge lee la dirección de la raíz (`customer.*`/`delivery_address`) →
     400 `delivery_address_required`; (ii) el edge **ignora `body.pickup` entero** → dirección/nota de retiro
     se pierden (crítico para multi-pizzería). **Arreglar ambos antes de cualquier turno.**
  3. **Deploy:** aplicar mig 92 + deployar `merchant-intake` (+ `intake-vision` si quieren foto).
  4. **Tenant del grupo:** `business_config` de la cadetería + 1 fila `merchant_integrations` `source='form'`
     con api_key → link `intake-form.html?comercio=<key>`.

**(b) Roster de turno (quiénes trabajan hoy).**
- Hoy existe `staff.driver_status` (online/offline, lo setea el cadete al loguearse) — señal parcial.
- v0 mínimo: vista para el despachante del grupo de "quién está hoy" (los cadetes del tenant + su estado
  GPS/online). Probablemente reusa el sidebar de Cadetes del panel, **scopeado al tenant**. Sin construir
  gestión de turnos configurable.

**(c) Vista pozo v0 (¿alcanza con sumar los cierres existentes?).**
- **Sí para v0:** una vista **read-only** que **suma los `delivery_settlements` individuales** del tenant por
  fecha/shift → total del turno (entregas, cobrado por medio de pago, por-cadete). **Sin construir el reparto
  configurable del pozo todavía** (eso es post-piloto, y su spec la fija la charla con el grupo — PASO 0).

**⚠️ Decisión de auditoría (superficie del despachante):** el panel encargado hoy está gateado al teléfono
de Nico (`2302515656`) y muestra 7Tres7. El grupo necesita **ver/operar lo suyo** (intake + asignar + fleet +
pozo) **scopeado a su `business_id`**. Dos caminos:
- **B-thin (recomendado para el piloto):** una superficie de despacho **liviana y scopeada** para el grupo
  (intake + lista de pedidos del día + asignar cadete + pozo v0), sin multi-tenant-izar todo el panel.
- **A-full:** hacer el panel encargado multi-tenant de una (el `business_id` del encargado scopea todo). Más
  grande — es trabajo de F0 etapa completa, no de piloto.

---

## 3. Orden del piloto — pasos chicos con gates (estilo Etapa 1)

**PASO 0 (en paralelo, lo hace Nico) — charla con el grupo real.** Sus reglas = la spec (cómo arman el
pozo, cómo reciben pedidos, cómo definen el turno). **Gate para el reparto configurable** (que NO se
construye en el piloto). No bloquea los pasos técnicos de abajo salvo el diseño del split.

| Paso | Qué | Gate (verde para avanzar) |
|---|---|---|
| **1. Alta del tenant grupo** | enum `operator_type` nuevo (`courier_group`) + `insert_merchant` con datos del grupo + sus zonas. | Tenant existe; cadetes del grupo pueden loguear; zonas propias cargadas; **smoke de aislamiento** (pedido del grupo NO imprime/zonifica en 7Tres7). |
| **2. Cadetes del grupo en `staff`** | cargar los cadetes (arrancar con un subconjunto), wizard de teléfono, GPS verificado. | Cadetes loguean + GPS verde en `device_checks`. |
| **3. Intake v0 (form + origen)** | arreglar los **2 bugs de contrato** (dirección anidada + `pickup` ignorado) + campo `origen/pizzería` + aplicar mig 92 + deploy `merchant-intake` + fila `merchant_integrations` del grupo. | Un pedido cargado por el form → **entra** (sin 400), aparece **asignable**, geocodeado, con zona, con su `origen` y su pickup. |
| **4. Superficie de despacho scopeada (B-thin)** | vista liviana del grupo: pedidos del día + asignar cadete + fleet scopeado. | El despachante ve **solo** lo del grupo y puede asignar. |
| **5. Roster v0** | "quiénes están hoy" (cadetes del tenant + estado). | El despachante ve el equipo del turno. |
| **6. Pozo v0** | vista read-only que suma los cierres del tenant por turno. | Tras un turno, el grupo ve total + por-cadete. |
| **7. TURNO REAL** | el grupo opera un turno de verdad. Observamos. | Un turno end-to-end operado. **Recién acá se pule** (split, intake v1, etc.). |

**C3 / enforcing y el piloto (item 4 de Nico).** El piloto **puede arrancar** sobre la base actual (Etapa A
scopeada + shadow) porque los **efectos peligrosos ya están aislados** (impresión, zonas). Lo que C3 agrega es
la **visibilidad de datos** garantizada a nivel DB (que el despachante del grupo no lea `orders`/`customers`
de 7Tres7 y viceversa). Secuencia recomendada: la superficie de despacho (Paso 4) **scopea por app** desde el
día 1; **C3 enforcing se flipa como blindaje** en ventana de local cerrado, **después** de auditar que los
write-paths server-side (autodeliver, crons, cascadas de stats) sobreviven al enforcing. **B4 ya está VERDE**
(0 cross-tenant desde 3-jul; residual 100% server-side demostrable). → ver `PLAN-F0-MULTITENANT.md` Etapa C.

---

## 4. Escalera de intake WhatsApp (registrada)
- **v0 — form manual (ESTE piloto):** el despachante tipea el pedido en el form, con etiqueta `origen`.
- **v1 — pegar texto/captura + agente Claude desglosa** (Fase 4, texto-primero): pega el mensaje de WhatsApp
  de la pizzería, un agente extrae nombre/dirección/items/origen.
- **v2 — número propio + reenvío + bot** (WhatsApp Business API, **gated a volumen**): el grupo tiene su
  número; las pizzerías **reenvían** los pedidos; un bot los desglosa.
- **🔒 RESTRICCIÓN DE DISEÑO (registrada):** las 5 pizzerías **NUNCA** se conectan directo — **imposible por
  diseño de Meta** (un negocio no puede leer programáticamente el WhatsApp de otro). El puente es siempre
  reenvío manual o carga por el despachante.

## 5. Qué NO se toca / NO se construye en el piloto
- **NO** el reparto configurable del pozo (espera PASO 0 + ver un turno real).
- **NO** multi-tenant-izar todo el panel encargado (piloto usa B-thin scopeado).
- **NO** intake v1/v2 (escalera registrada, se sube después del turno real).
- **NO** tocar auto-entregado / detector de pin / crons de 7Tres7.
- **NO** flip de C3 enforcing sin auditar los write-paths + local cerrado.

## 6. Decisiones (auditadas con Nico 15-jul)
1. **Superficie de despacho:** ✅ **B-thin scopeada** (liviana, nueva, scopeada al `business_id` del grupo;
   no toca el panel de 7Tres7; el día de mañana se absorbe en el panel multi-tenant).
2. **`origen`:** ✅ **dropdown configurable + válvula "➕ Otro…"**. La lista vive en `business_config.origins`
   (jsonb, sembrada vacía); "Otro" agrega el nombre nuevo permanente y lo deja seleccionado. **Racional:
   los orígenes son LEADS FUTUROS** → identidad estable desde el día 1 para que "te hicimos N envíos este
   mes" sea dato limpio al convertir la pizzería en cliente.
   → **📊 REPORTE FUTURO registrado: "envíos por origen" = el pitch de conversión** (una query sobre
   `orders.origin_label` agrupado por tenant/mes; el material de venta a cada pizzería).
3. **Arranque:** ✅ **dos agentes en paralelo, cero archivos compartidos** — Agente A (intake: los 3 fixes +
   origen) · Agente B (alta del tenant **Grupo Pico** como SANDBOX). Regla: cada uno frena en su gate; si
   necesita territorio del otro, frena y reporta. **Verificación cruzada la hace el orquestador.**
4. **`operator_type` del grupo:** ⏳ el sandbox usa `independent_courier` (existente); un valor dedicado
   `courier_group`/`cadeteria` es decisión pendiente de Nico (enum = cambio irreversible, no se adelanta).
5. **Alcance del turno piloto:** ⏳ ¿8 cadetes o subconjunto? — Nico define post-charla (PASO 0).
6. **Orden C3:** ✅ enforcing **después** del primer turno (B-thin scopea por app mientras tanto).

## 7. Fundación aplicada (15-jul, orquestador — antes de lanzar los agentes)
Para habilitar el paralelismo sin dependencia cruzada, se aplicó el schema base (aditivo, verificado):
mig **92** (`merchant_integrations` + `orders.external_source/external_order_id` + idempotencia + trigger
`notify_merchant_status` de vuelta) + `orders.origin_label` + `orders.pickup_address`/`pickup_notes` +
`business_config.origins jsonb '[]'`. El gate de mig 92 ("triggers de `orders` scopeados por tenant") estaba
CUMPLIDO (Etapa A completa 14-jul). Los agentes NO tocan schema.

## 8. Deudas CON GATE (ítems con dueño — no notas al pie)
- **`handoff_monitor()` — RPC anon abierto sobre `order_handoffs`.** Creado el 16-jul para que la rutina
  CLOUD del estreno del pase de mano (routine `trig_01BkekkTk5tQ4dkkDfsZmjxr`) lea la tabla protegida por
  RLS vía REST sin MCP. Es `security definer`, anon-callable, devuelve las filas de las últimas 48h.
  - **Gate de cierre:** al terminar el piloto del pase de mano (estreno + verificación de conservación), hay
    que **restringir o borrar** el RPC (revocar `anon`, o `DROP FUNCTION handoff_monitor`). Mientras siga
    vivo, cualquiera con la anon key puede listar los pases (driver_ids/order_ids internos, sin PII fuerte).
  - **Dueño:** orquestador (Claude), en la sesión que cierre el estreno del pase. Disparador = pase verificado
    y conservación cerrada, o Nico da por terminado el piloto del pase. Cross-ref: [[cadete_piloto_grupo]].
    Borrar también la routine cloud (link en la memoria) una vez que no se necesite el monitoreo.
- **`autodeliver_health()` — RPC anon sobre `order_status_history`.** Creado el 16-jul para la rutina CLOUD de
  verificación de la mig 106 (routine `trig_017fgWTPGnzVEXiUHYLUyryE`, corre :27 cada hora 19-03 ART). Devuelve
  conteos del turno (filas de status_history, actividad de pedidos) + los delivered con `notes.auto=true`. Es
  `security definer`, anon-callable, solo agregados (no expone PII).
  - **Gate de cierre:** una vez que la mig 106 quede verificada sana unas noches (hot path respira + primer
    auto discriminado, sin alarmas), **restringir o borrar** el RPC (revocar `anon` o `DROP FUNCTION`), junto
    con la routine `trig_017fgWTPGnzVEXiUHYLUyryE`. **Dueño:** orquestador (Claude), en la sesión que dé por
    cerrada la verificación post-graduación del auto-entregado.
  - **Rollback listo:** `database/106_ROLLBACK.sql` (un paste, aditivo-limpio) si el hot path tose — restaura
    `fn_track_order_status_history` a su forma pre-106. La línea del motor (`set_config`) queda inerte sin el
    trigger, no hace falta revertirla.
