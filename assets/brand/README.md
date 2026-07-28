# Brand assets — Cadete OK

Identidad visual de la marca **Cadete OK**. Este repo es el deploy
puntual para 7Tres7 (single-tenant), pero los assets están organizados
para soportar múltiples merchants en el futuro.

## Inventario

### Originales (de Downloads/, sin procesar)

| Archivo | Descripción | Fondo |
|---|---|---|
| `cadete-ok-logo-wordmark.png` | Logo principal: pin rojo + check + wordmark "Cadete OK" | ⚠️ Blanco sólido |
| `cadete-ok-logo-icon.png` | Solo el pin con check, sin texto | ⚠️ Blanco sólido |
| `cadete-ok-mascot-moto.png` | Personaje principal: moto roja + caja naranja | ⚠️ Blanco sólido |
| `cadete-ok-mascot-helmet.png` | Casco con thumbs up | ⚠️ Blanco sólido |
| `cadete-ok-mascot-moto-7tres7.png` | Variante con caja "7TRES7" | ✅ Transparente |

### Optimizados (generados con PowerShell System.Drawing)

| Archivo | Resolución | Uso |
|---|---|---|
| `logo-icon-{16,32,48,64,128,192,384,512,1024}.png` | múltiples | Favicons + iconos PWA + iconos de notificación |
| `logo-wordmark-{80,160,240}.png` | altura @1x/@2x/@3x | Headers + login splash |
| `mascot-moto-{256,512}.png` | @1x/@2x | Mascot genérico (sin merchant_id), reservado para multi-tenant |
| `mascot-helmet-{256,512}.png` | @1x/@2x | Pantallas de éxito (cierre de turno, entregado) |
| `mascot-moto-7tres7-{256,512}.png` | @1x/@2x | Mascot 7Tres7 (caja con marca), uso actual |
| `casco-icon-{32,192,384,512,1024}.png` | múltiples | **Ícono de la app instalada** (favicon + apple-touch + manifest PWA) — el casco como identidad de la app, estilo Duolingo. Generados desde `cadete-ok-mascot-helmet.png` (28-jul) |
| `casco-icon-maskable-512.png` | 512 | Variante maskable (casco al 80% centrado, margen de seguridad para el recorte circular de Android) |

## Dónde se usa cada asset (en el código)

### `index.html` (cadete)
- `logo-wordmark-80.png` → header sticky (pill blanco) + login screen
- `casco-icon-{32,192}.png` → `<link rel="icon">` y `apple-touch-icon` (desde v152; antes logo-icon)
- `mascot-moto-7tres7-256.png` → login screen splash + empty state ("Sin pedidos asignados")
- `mascot-helmet-256.png` → modal de cierre de turno exitoso (en card blanco rounded por tener fondo blanco original)

### `manifest.json` (PWA)
- `casco-icon-{192,384,512,1024}.png` → iconos any · `casco-icon-maskable-512.png` → maskable (desde v152; antes logo-icon)
- `theme_color: #dc2626` (rojo Cadete OK), `background_color: #0a0a0f` (dark de la app)
- `name: "Cadete OK"`, `short_name: "Cadete OK"`

### `sw.js`
- Pre-cacheados en CORE: `logo-wordmark-80`, `logo-icon-192`, `mascot-moto-7tres7-256`, `mascot-helmet-256`

### `index.html` (panel encargado)
- `logo-wordmark-80.png` → primer item de la barra `.enc-tabs` (pill blanco)

## Reglas para usar los assets

### Sobre fondo dark (theme actual de la app)

| Asset | Solución |
|---|---|
| `logo-wordmark-*` | Envolver en pill blanco redondeado: `<div style="background:white;border-radius:8px;padding:4px 8px">` |
| `logo-icon-*` | Idem (excepto cuando va en favicon/PWA, que aceptan fondo blanco) |
| `mascot-moto.png` (genérico) | Idem — fondo blanco |
| `mascot-helmet.png` | Envolver en círculo blanco: `border-radius:50%` |
| `mascot-moto-7tres7.png` | ✅ **Sin envoltorio** — ya tiene fondo transparente |

### Sobre fondo claro

Todos los assets pueden usarse directamente sin envoltorio.

## Limitaciones conocidas

1. **No hay versión SVG vectorizada** del wordmark ni del icon. Las
   versiones bitmap @2x y @3x cubren retina/high-DPI. Si se necesita
   SVG verdadero, regenerar desde el archivo fuente del editor original
   (Illustrator / Figma).

2. **Halo blanco potencial** si en el futuro se procesan los originales
   con alpha-keying. Hoy NO se procesaron — se contienen los assets de
   fondo blanco dentro de cards/pills blancos en la UI.

3. **Multi-tenant `merchant_id`**: la app es single-tenant para 7Tres7.
   Cuando se generalice, agregar lógica condicional para elegir
   `mascot-moto-{merchant_id}.png` (genérico vs 7tres7 vs ...) en lugar
   de hardcodear el `7tres7`.

## Próximos pasos sugeridos

- [ ] Regenerar wordmark e icon como SVG real (desde editor) para
  obtener escalado infinito y peso menor.
- [ ] Reexportar mascot-moto y mascot-helmet con fondo transparente
  desde el editor original. Eliminar los pill/card blancos contenedores
  en la UI.
- [ ] Generar variantes monochrome (white-on-transparent) del wordmark
  para casos donde no quede bien el pill blanco (ej: imprimir tickets).
