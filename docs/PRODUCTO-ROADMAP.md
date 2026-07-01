# Cadete OK — Roadmap de producto (single-tenant hoy → SaaS vendible)

> Norte de los próximos meses. Ordena la visión completa que definió Nico en fases con
> dependencias. **Separado** de las mejoras del tenant actual (auto-entregado/Vespa/segment/
> backfill — esas van aparte, NO están en el camino de escala).
> Última actualización: 2026-07-01. Estado de partida verificado (DB `yfdustfjfmifvgybwinr` + repo).

## Estado base (dato)
- **1 merchant** en `business_config`. `business_id` en `orders/staff/customers/delivery_zones`; **falta** en `delivery_settlements/delivery_locations/vespa_corrections/print_jobs/dining_tables`.
- **0 políticas RLS** aíslan por `business_id` (de 87). Hoy seguro solo porque hay 1 tenant.
- Plugin Transistorsoft v9.1.1 integrado (servicio nativo, foreground service, autoSync). APK carga la web en vivo de Vercel.
- Canal WhatsApp: schema `whatsapp_messages` (vacío, con `intent/entities/ai_response`) + `lucy_conversations` (vacío). Twilio = número **sandbox**. NO hay pipeline entrante vivo. Meta Cloud API existe en OTROS proyectos del ecosistema (esplus/brigada-sorteos), no cableado acá.
- `cadete_business_terms` (cadete↔business) YA existe. `insert_merchant`, `register_interested_courier` existen.

## Fases

### FASE 0 — Cimiento multi-tenant (D) · bloquea todo lo vendible
- Existe: puente `fn_singleton_business_id`, `business_id` en 4 tablas, `cadete_business_terms`, `insert_merchant`.
- Falta: `business_id` en las 5 tablas que faltan · **RLS de aislamiento (0 hoy)** · estampado REAL del merchant en Caja/Online/Mozo (reemplazar singleton) · apps merchant-aware.
- 🔴 Decisión: modelo de resolución de tenant (login→claim `business_id`; ¿subdominio o dominio único?).

### FASE 1 — Confiabilidad por dispositivo (A+B) · paralelo a F0
- Existe: plugin Transistorsoft, web-en-vivo + version-checker, wizard v95.
- Falta: licencia Transistorsoft + build release + **re-test OEM-kill** (A03/TCL) · Play Store + piso Android/WebView.
- 🔴 Decisión: ¿un APK multi-tenant o white-label por comercio? (licencia $399/bundle + distribución).

### FASE 2 — Asociación + alta bidireccional · depende de F0
- Existe: `cadete_business_terms`, `register_interested_courier` (lead), `insert_merchant`.
- Nuevo: tabla `business_wa_identities` (BSUID-ready, ver `FASE2-MODELO-ASOCIACION.md`) · alta bidireccional (negocio suma cadete por tel / cadete suma negocio por tel = misma relación dos puntas) · verificación.
- 🔴 Decisión: cómo se verifica el alta (código WA / confirmación de la otra punta).

### FASE 3 — Intake por FORMULARIO (sin LLM) · depende de F0 + F2 + canal
- Existe: schema `whatsapp_messages`, `geocode` v10, distinción retiro/entrega en ruteo, patrón `onboard.html`.
- Nuevo: número central único (Meta Cloud API, Nico 1 vez, invisible al usuario) · webhook · auto-reply con link al formulario · **formulario dos puntas** (origen fijo+"nueva dirección" / destino / comentarios en ambas / retiro-entrega) · **confirmación humana** (patrón notify_only).
- 🔴 Decisión: proveedor de canal (Meta Cloud API vs Twilio) + costo de conversaciones.
- **PoC temprano (barato, sin canal ni D):** formulario dos puntas standalone + geocode contra 7Tres7 → valida el caso difícil (farmacia). → `poc-intake.html`. **Enganchó** (Nico lo probó). Métodos: efectivo / transferencia / MP-app / QR / **cuenta corriente**. Badge de estado con **3 valores** (`pagado` / `a_cobrar` / `cuenta_corriente`, o null) separado del método (info crítica para el cadete: ¿maneja plata o solo entrega? → conecta con el plus por manejo de plata, F6). **El método auto-sugiere el estado pero NUNCA lo fuerza** (MP→pagado, CC→ninguno, resto→a_cobrar; el humano corrige, ej. efectivo pagado en el local → método=efectivo + estado=pagado).

### FASE 3+ — QR de cobro vía OAuth Mercado Pago (feature, NO monetización)
- **Qué es:** el negocio conecta su **propia** cuenta de MP (botón "conectar con Mercado Pago", **OAuth una vez**) → la app genera QR de cobro **a nombre del negocio**. La plata va derecho **cliente→negocio**. La plataforma **NO** toma tajada, **NO** es intermediario, **NO** hay split. Cumple "cero API para el usuario" (da OK una vez, sin pegar tokens).
- Es una **herramienta** para el negocio, no un modelo de ingresos.
- **⛔ FUERA DE SCOPE (idea futura separada, NO hoy):** marketplace / split / comisión por transacción. Nico lo mencionó explícitamente como "algo a futuro que no está en mi cabeza ahora". No confundir con el QR-OAuth de arriba.

### FASE 4 — Intake por TEXTO LIBRE (LLM) · depende de F3 + catálogo/clientes de F0
- Existe: patrón Claude-estructurado (vespa), `parseGpAddress`, geocode, PoC parser (ver `POC-PARSER-INTAKE.md`).
- Gated por: per-tenant (catálogo/clientes) + madurez alias/dirección (Vespa). Va DESPUÉS del form (el form es el paso confiable; el LLM llena el borrador editable).

### FASE 5 — Combo gastronómico + impresión sin fricción · depende de F0; impresión transversal
- Existe: `print_jobs/printers`, print-server (PC-based = fricción), repos Caja/Online.
- Nuevo: impresión térmica directa (BT/USB) o posnet MP → sacar el print-server de las PCs. Venta como paquete Cadete+Online+Caja.
- 🔴 Decisión: camino de impresión (térmica BT vs API posnet MP vs ambas).
- PoC temprano: térmica barata + app → validar sacar el print-server.

### FASE 6 — Extras del cadete · depende de F2 + parte cadete
- Existe: `cadete_plus` + modos manual/auto/cobro_directo (backend dormido, mig 69/70).
- Retomar al atacar la experiencia del cadete.

## Orden recomendado (desbloqueo / costo de validar / riesgo)
1. F0 núcleo (D) — desbloquea todo.
2. F1 (A/B) en paralelo — no depende de D; baja riesgo GPS + habilita Play Store.
3. **PoC formulario dos puntas** (F3, sin canal ni D) — validación barata, YA.
4. F2 (asociación).
5. F3 (intake form completo) — el diferenciador vendible.
6. F5 (impresión/combo) — adelantar si la impresión es bloqueante comercial.
7. F4 (LLM) y F6 (extras cadete) — evolución.

## 5 decisiones de arquitectura ANTES de construir
1. Resolución de tenant (F0).
2. APK multi-tenant vs white-label (F1).
3. Proveedor de canal WA + número central + costo (F3).
4. Camino de impresión (F5).
5. Verificación del alta bidireccional (F2).
