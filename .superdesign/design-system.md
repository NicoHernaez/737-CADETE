# Design System — Cadete OK

## Producto
**Cadete OK** es la app de delivery de un ecosistema gastronómico argentino (General Pico, La Pampa) y producto SaaS para negocios que reparten (`app.cadeteok.com`). Usuarios: **cadetes** (repartidores en moto, teléfonos Android baratos: Samsung A/J/M, Motorola G/E, Xiaomi Redmi, TCL), **encargados** de negocio (despacho en desktop) y **negocios** que cargan pedidos.

Superficies: app del cadete (PWA/APK, `index.html`), alta (`onboard.html`), despacho (`despacho.html`). Todo single-file HTML + Tailwind CDN + CSS propio. Sin fuentes externas.

## Trabajo a hacer (JTBD) del cadete en el onboarding
- "Quiero empezar a repartir YA sin que me hagan configurar cosas que no entiendo."
- "Quiero que mis entregas se marquen solas y cobrar lo justo sin discutir."
- "Quiero que el teléfono no me desaparezca del mapa a mitad del reparto (me reclaman entregas que sí hice)."

## Principios de la experiencia (spec `docs/SPEC-ONBOARDING-PERMISOS-EXPERIENCIA.md`, palabras de Nico)
1. **Un capítulo del mismo viaje**, no un modal que interrumpe: instalar → conocer la app → **dejar el teléfono listo** → primera entrega.
2. **Llevadero**: UNA cosa por pantalla, ritmo humano, se puede pausar y retomar, **celebra el avance**.
3. **Historia antes que instrucción**: cada permiso explica el **porqué y la ventaja PARA EL CADETE** (no para el negocio). Fórmula por pantalla: *historia → botón que abre la pantalla justa → verificación al volver → festejo (✓ + micro-copy)*.
4. **Verde honesto**: nunca mentir estado. Lo verificable se verifica (Permissions API / intents del APK); lo no-verificable se confirma con "Ya lo hice" y se declara como confirmado, no verificado.
5. **Cero jerga técnica en títulos**. La ruta exacta de menú ("Ajustes → Batería → …") va en letra chica **desplegable**, como respaldo.
6. **Re-entrada**: si un update del teléfono apaga un ajuste, la app reabre SOLO ese capítulo con el mismo tono ("tu teléfono se actualizó y apagó un ajuste, lo arreglamos en 20 segundos").
7. **Sin scroll horizontal jamás**; chips y listas envuelven en filas.

## Tono de voz
Argentino, **voseo**, de calle, cercano y directo ("Tocá", "Dale", "Listo, seguí"). Frases cortas. Humor leve, cero condescendencia. La mascota (casco rojo con carita) es el guía: puede "hablar" en micro-copy de festejo. Ejemplos de historias aprobadas:
- Ubicación siempre → "Tus entregas se marcan SOLAS al llegar: no tocás nada, rendís más rápido y nadie te llama para preguntar dónde estás."
- Batería sin restricciones → "Tu teléfono no te 'desaparece' del mapa a mitad de reparto: te salvás de reclamos por entregas que sí hiciste."
- Zonas/GPS → "Los adicionales de zona se calculan solos con tu recorrido: cobrás lo justo sin discutir."

## Marca y estilo visual
- **Modo oscuro único**: fondo `#0a0a0f`, superficies `rgba(255,255,255,.04)` con borde `rgba(255,255,255,.08)`, radio 18px. Flat, sin sombras (salvo glow rojo en festejos).
- **Rojo de marca `#dc2626`** solo para la acción primaria, el progreso activo y acentos. No teñir fondos enteros de rojo.
- Texto `#f5f5f5` / secundario `#a3a3a3` / muted `#737373`. Semántica: verde `#4ade80`/`#34d399` (logrado/verificado), ámbar `#fbbf24` (pendiente/atención), rojo claro `#f87171` (error), gris azulado `#cbd5e1` (info/rutas).
- Tipografía **system-ui** (Roboto en Android). Títulos 21–23px 800; cuerpo 13–14px; hints 11–12px. Line-height 1.5.
- Botón primario full-width 14px de padding, radio 12px; ghost translúcido. Par Atrás (90px) + Seguir (resto) al pie.
- Progreso: barra de puntos-barra 26×4px, activo rojo. En el capítulo nuevo puede evolucionar a pasos con nombre y ✓ verdes (sin perder el lenguaje).
- Mascota casco (`mascot-casco-v2.webp`) en círculo 96–110px; variante festejo con glow `rgba(220,38,38,.30)` y sombra `0 12px 36px rgba(220,38,38,.35)`. Mascota en moto (`mascot-moto-v2.webp`) para el éxito final.
- Wordmark blanco `wordmark-v2-trans.png` en el header (24px alto). **Usar siempre el Brand Asset real, nunca texto ni ícono inventado en el lugar del logo.**
- Iconos: emoji nativos (📡 📍 🔋 ✓ ⚠️ 💬) — no librerías de íconos.
- Mini-diagrama de ajuste: fila estilo "Ajustes de Android" con toggle CSS verde (`.diagrama` + `.tgl.on`) para mostrar cómo tiene que quedar el switch.

## Motion
Sutil: `scale(.98)` al tocar, transición .3s del progreso, pulso 1.2s para "buscando señal", un check verde que aparece con leve escala al verificar. Nada de parallax ni animaciones largas (teléfonos lentos).

## Restricciones técnicas
- Viewport móvil 360–412px de ancho real; columna máx. 480px. Todo debe caber sin scroll horizontal; el scroll vertical debe ser corto (una pantalla y media como mucho).
- HTML/CSS que pueda vivir en `onboard.html` e `index.html` sin build: Tailwind CDN + clases propias. Sin fuentes externas, sin librerías de íconos.
