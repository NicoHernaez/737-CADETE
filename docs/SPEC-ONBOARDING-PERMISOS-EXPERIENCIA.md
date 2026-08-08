# SPEC — Onboarding de permisos como EXPERIENCIA (a laudar, NO construir sin dale)

> Nace del cierre del 8-ago-2026. Palabras de Nico: *"esto no me deja tranquilo, mucho
> sobrescribir y no estamos en la misma sincronización. Necesito que de alguna manera sea
> parte del onboarding y que sea llevadero, que el usuario entienda el porqué y las
> ventajas de esto."*

## 0. El problema (honesto)

La sesión del 8-ago construyó en capas el mismo día: wizard nativo con ajustes finos +
wizard web + onboard v19 → v20 + `guias-gps.js`. **Cada pieza funciona, pero el conjunto
es fragmentario**: son parches apilados sobre el asistente viejo, no una experiencia
diseñada. El cadete hoy recibe listas de pasos técnicos ("suspensión profunda",
"optimización de batería") sin narrativa: no sabe POR QUÉ los hace ni qué gana él.

## 1. La visión de Nico (requisitos, en su voz)

1. **Parte del onboarding** — no un modal que interrumpe ni una página aparte: los
   permisos son UN capítulo del mismo viaje de alta del cadete (instalar → conocer la
   app → dejar el teléfono listo → primera entrega).
2. **Llevadero** — de a UN paso por pantalla, ritmo humano, sin tirarle 6 ajustes de
   golpe. Que se pueda pausar y retomar. Que celebre el avance.
3. **Que entienda el PORQUÉ y las VENTAJAS** — cada permiso con su historia, en beneficio
   DEL CADETE, no del negocio:
   - Ubicación siempre → "tus entregas se marcan SOLAS al llegar: no tocás nada, rendís
     más rápido y nadie te llama para preguntar dónde estás".
   - Batería sin restricciones → "tu teléfono no te 'desaparece' del mapa a mitad de
     reparto: te salvás de reclamos por entregas que sí hiciste".
   - Zonas/GPS → "los adicionales de zona se calculan solos con tu recorrido: cobrás lo
     justo sin discutir".
4. **Sincronización** — el diseño lo lauda Nico ANTES de construir (mockup aprobado =
   contrato, regla del 28-jul). Nada más de capas sueltas.

## 2. Lo que SE CONSERVA del 8-ago (ya laudado, es la base técnica)

- **El APK exige** (laudo 8-ago): los permisos se piden/verifican DESDE ADENTRO de la
  app; las guías externas son respaldo, nunca el camino.
- **Verde honesto**: nunca mentir estado (lección TCL T506A); lo verificable se verifica,
  lo no-verificable se confirma y se declara.
- **Detección real del equipo** (Client Hints) + **guías por marca** (`guias-gps.js`:
  Samsung One UI / Motorola / Xiaomi MIUI-HyperOS / TCL Smart Manager, investigadas con
  4 agentes) — este contenido es el INSUMO de la experiencia nueva, no se tira.
- Telemetría por cadete al panel (`permissions_status` + `fine{done/total}` +
  `web_wizard_status`).

## 3. Boceto a laudar (borrador para la sesión de diseño — NO construido)

- **Un solo viaje**: alta → instalación APK → "conocé la app" (30s) → **capítulo
  "Dejá tu teléfono listo"**: una pantalla por permiso con la fórmula
  **historia (por qué me conviene) → botón que abre la pantalla → verificación al
  volver → festejo (✓ + micro-copy)**. Los ajustes finos de la marca, DESPUÉS de las 3
  grandes, con la misma fórmula (quizás diferidos: "mañana te pedimos 2 retoques más" —
  a laudar).
- **Tono**: cadete argentino, cercano, quizás con Repu/mascota casco como guía. Cero
  jerga técnica en los títulos (la ruta exacta de menú va en letra chica desplegable).
- **Medición**: telemetría de abandono POR PASO (dónde se caen) para iterar el copy.
- **Re-entrada**: si algo se rompe después (update de MIUI resetea toggles), la app lo
  detecta y reabre SOLO el capítulo roto, con el mismo tono ("tu teléfono se actualizó y
  apagó un ajuste — lo arreglamos en 20 segundos").
- **Mockup primero**: la próxima sesión arranca con mockups de las pantallas del
  capítulo para el dale de Nico; recién después, construcción.

## 4. Estado actual (mientras tanto)

Lo del 8-ago queda VIVO en prod (v175 + onboard v20): funciona y es mejor que lo
anterior, pero se considera **transitorio** hasta esta spec. No seguir apilándole
features al wizard actual: lo próximo en este tema es el REDISEÑO con laudo.
