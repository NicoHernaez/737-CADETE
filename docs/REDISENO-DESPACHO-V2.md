# REDISEÑO DESPACHO v2 — spec

> **Estado: CONCEPTO — próxima sesión con foco. NO se codea nada de esto hoy.**
> Origen: primera prueba real de Nico del despacho (16-jul-2026, entró como encargado de
> 7Tres7 — por eso vio "Intake no configurado" y pozo de 1 cadete: es el tenant restaurante,
> no el grupo; en el grupo el intake aparece con el form).
> El despacho actual es el **B-thin**: superficie funcional a propósito, no producto terminado.

## Orden de ejecución de los cajones: B (charla) puede correr en paralelo · A primero en código · C al final.

**📌 PRÓXIMO PASO:** sesión de diseño del cajón A (mockup/propuesta ANTES de codear) + Nico agenda
la charla con los 8 (destraba el cajón B). C no arranca hasta que A esté cerrado.

## CAJÓN A — UX / estructura (se codea DESPUÉS de aprobar diseño)
- **Envíos colapsados:** la dirección como encabezado; el detalle (cliente, tel, items, monto)
  se expande al tocar. Hoy cada envío ocupa demasiado y el scroll se hace largo.
- **Jerarquía:** funciones importantes ARRIBA, lista de envíos ABAJO — vale para la vista del
  encargado Y la del cadete.
- **Pantalla de Perfil/Admin** (hueco actual del despacho — hoy no hay dónde ver/editar nada
  del tenant desde acá).
- **Botón "volver atrás" siempre visible.**
- **Reducir scroll** (consecuencia de colapsar envíos + priorizar funciones, no ítem aparte).

## CAJÓN B — Producto, BLOQUEADO por charla con los 8 (NO codear a ojo)
- **Separar EQUIPO de ROSTER DE TURNO:** EQUIPO = lista fija de miembros del grupo;
  ROSTER = quién trabaja ESTA noche (subconjunto que marca presente). Hoy están mezclados
  en una sola lista. **Cómo se arma el turno = preguntarle al grupo** (¿se anotan solos?,
  ¿lo arma el organizador?, ¿hay horarios fijos?). Vinculado a la spec
  **"Modo Grupo / Pozo"** ya registrada (`PRODUCTO-ROADMAP.md §CONCEPTO — Modo Grupo / Pozo`,
  E4 del `PLAN-F0-MULTITENANT.md`): las reglas del grupo SON la spec.

## CAJÓN C — Estética (ÚLTIMA capa, después de A)
- **Login "Cadete OK · Despacho"** es básico/feo — rediseñar recién cuando la estructura (A)
  esté cerrada.
- **Pulido visual general** del despacho (hoy es B-thin funcional, no producto).

## Lo que YA está bien (no tocar)
- **La carga de pedidos arriba** (intake): bien ubicada. El form con dropdown de orígenes
  (+ "Otro" que aprende en `business_config.origins`) ya funciona; la evolución futura es
  la escalera de intake ya registrada (pegar texto de WhatsApp / subir captura al agente —
  Fase 4 gated). En 7Tres7 dice "Intake no configurado" porque ese tenant carga por Caja —
  correcto, no es bug.
