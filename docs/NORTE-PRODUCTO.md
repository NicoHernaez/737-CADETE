# 🧭 NORTE — Visión de producto (documento guía)

> Declarado por Nico el 2026-06-20 y aceptado como norte estratégico. Este documento
> manda sobre las decisiones técnicas: ante cualquier duda de arquitectura o esfuerzo,
> volver acá. No tratar el MVP actual como el producto final.

---

## La visión (en las palabras del socio)

> "Lo que busco es después poder vender esta app a cadetes que manejan distintos negocios
> o clientes, y a negocios que hacen envíos, tengan o no cadetes propios. O sea, la
> solución tiene que ser apta para escalabilidad + automatización, que quien la use no
> encuentre baches."

No estamos arreglando el teléfono de Manuel. Estamos construyendo un **producto vendible**:
una plataforma de automatización de delivery / last-mile, tipo **SaaS / white-label**, para
Argentina y LATAM, de **dos lados**:

- **(a) Cadetes/repartidores independientes** que trabajan para VARIOS negocios/clientes a la vez.
- **(b) Negocios que hacen envíos**, tengan o no cadetes propios.

Requisito central, no negociable: **escalable + altamente automatizado + SIN BACHES**. Quien
lo use no debe encontrar fricción ni necesitar soporte técnico por cada dispositivo.

---

## El encuadre de socio (cada palabra, para no perder el hilo)

Estuvimos peleando la versión más difícil de un problema con la herramienta más débil: GPS
continuo en segundo plano, desde un celular de gama baja, en el bolsillo de alguien, a través
de un WebView que carga una página remota, sobreviviendo a la matanza de batería de
MIUI/Samsung. Eso es de lo más difícil del mobile, y lo hacíamos en el setup más limitado
posible. No es que pidas mucho — es que el camino tenía un techo bajo por diseño.

Con la lente de producto, esto se reordena.

### Las 5 verdades estratégicas

1. **El hardware (tracker con SIM) queda descartado para el producto.** Es excelente para las
   motos *propias* de 7Tres7, pero no le podés mandar un aparato a cada cliente que descargue
   tu app. Un SaaS se tracke con **software que el rider instala**. (El hardware sigue siendo
   válido solo para uso interno de 7Tres7, no para la versión vendible.)

2. **El WebView-wrapper que carga Vercel NO escala.** El bache que descubrimos —que los builds
   no llegan a los teléfonos porque el WebView retoma la página vieja al reabrir— es inadmisible
   en un producto: no podés hacer `reset.html` en mil riders. Y los callbacks que se congelan en
   background son potholes por diseño. Fue un atajo de MVP perfectamente válido para validar la
   idea; un producto necesita una **app nativa de rider de verdad** (publicada, con auto-update
   real / OTA que SÍ llega).

3. **El GPS confiable tiene que ser una capa RESUELTA y propia, no una pelea por dispositivo.**
   La ironía: **Transistorsoft (versión PAGA, ~US$300 una vez) es el estándar de la industria**
   para sobrevivir MIUI/Samsung — lo usan apps de delivery reales. Nuestro problema no es la
   herramienta, es correrla a través de un WebView remoto. En una app nativa propia, anda como
   debe. El GPS deja de ser el problema cuando dejás de pelearlo desde el WebView.

4. **El moat NO es el puntito GPS — es la automatización + el encaje local.** Tracking confiable
   es *table-stakes*: todos lo tienen que tener, es commodity. Donde ganás es en auto-despacho,
   auto-confirmación de entrega, rendición automática, avisos por WhatsApp, MercadoPago,
   multi-tenant, el modelo rider-multi-comercio, y el precio pensado para LATAM. Eso es lo que
   hay que pulir sin baches. El GPS es la entrada; tu diferencial es que "se maneje solo".

5. **Build vs buy es la pregunta estratégica real.** Ya existen Onfleet, Shipday, Tookan/
   Jungleworks, Track-POD, Bringg, Detrack, Circuit. ¿Competís con ellos (difícil) o construís
   la **capa de automatización/UX local encima de tracking probado** y diferenciás por mercado?
   Hay que mirarlo con datos antes de reinventar GPS.

### El reframe de lo que de verdad se necesita

"Ver el puntito moverse" se siente importante, pero operativamente lo que mueve la aguja es:
- **Presencia** (el rider está trabajando) → no necesita GPS, alcanza el login.
- **Ubicación aproximada / ETA del pedido en camino** → necesita *algo* de ubicación, no un dot fluido.
- **Evento de entrega** (llegó/entregó → cierra la rendición solo) → necesita un EVENTO, no tracking continuo.

El dot en vivo es más sensación de control que necesidad operativa. Bueno tenerlo, pero no es
donde está el oro.

---

## Recomendación (norte de acción)

1. **Dejar de pulir el WebView como si fuera el producto final.** La versión vendible necesita
   una **app nativa de rider** con el **GPS como capa resuelta** (Transistorsoft pago o
   equivalente) + **auto-update real**. Resolver la confiabilidad UNA vez, para todos los devices.
2. **Conservar y profundizar la capa de automatización + multi-tenant** como el diferencial.
3. **Decidir build/buy/white-label con datos** (Deep Research), no por inercia.
4. 7Tres7 sigue operando con el MVP actual (foreground + `reset.html` cuando haga falta) sin
   gastar más pólvora en el WebView.

## El orden propuesto

1. **Correr el prompt de PRODUCTO en Deep Research** → vuelve con build/buy/white-label comparado
   (Onfleet/Shipday/Tookan/etc.), arquitectura escalable, GPS a escala + OTA, marketplace de dos
   lados, monetización y contexto LATAM, con números y fuentes.
2. **Traer ese informe a Claude Code** → lo bajamos a tierra contra el repo: qué se reusa, qué se
   reescribe nativo, qué se integra por API.
3. Iterar desde ahí, ya con la decisión estratégica tomada con datos.

## Artefactos (en repo `docs/` y en `Downloads/` para WhatsApp)

- `Deep-Research-PRODUCTO-Escalable-Prompt.txt` — investigación con lente de producto/negocio.
- `Deep-Research-GPS-Cadetes-Prompt.txt` — investigación técnica del GPS background.
- `HANDOFF-2026-06-19-GPS-CADETES.md` — estado técnico detallado de la sesión de debug.

---

*Cuando dudes si algo "alcanza", preguntate: ¿esto escala a miles de usuarios sin que yo lo
toque uno por uno, y automatiza en vez de pedir trabajo manual? Si no, no es el norte.*
