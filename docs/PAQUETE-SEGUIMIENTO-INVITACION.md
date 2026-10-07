# Paquete SEGUIMIENTO + INVITACIÓN

Acordado con Nico el 7-oct-2026. Rama `feat/seguimiento-invitacion` (Cadete) · `feat/seguimiento-invitacion` (Brigada, migración 00137) · `feat/seguimiento-invitacion` (Caja, WhatsApp). **Nada publicado ni aplicado.**

## Lo acordado (texto de Nico)

1. **Página pública de seguimiento por pedido:** token largo, solo lectura, sin login, expira unas horas después de la entrega. Muestra el estado del pedido y el nombre de pila del cadete (configurable); la ubicación, solo mientras la ruta está activa y el pedido no fue entregado. Nunca el teléfono del cadete ni datos de otros pedidos. RLS, límite de pedidos, sin hardcodes de 7Tres7.
2. **Bloque "Invitá a Cadete OK"** (en la página, NUNCA en el texto del WhatsApp):
   - "¿Tenés un comercio con delivery, o conocés a alguien que tenga? Probá Cadete OK gratis" → onboarding de negocio.
   - "¿Conocés a alguien que trabaje de cadete?" → onboarding "Soy cadete".
   - Cada enlace con código de referencia (comercio de origen + pedido).
   - La promesa de "gratis" es un texto configurable. Default definido por Nico: **"Probalo 60 días gratis, sin tarjeta."** (la prueba de 60 días que ya existe en el onboarding).
3. **Bloque del comercio** (vender, agregar algo olvidado): solo la configuración por tenant, APAGADO para 7Tres7. Queda para la etapa de escalar.
4. **WhatsApp al cliente:** solo utilitario y corto (en camino + enlace), sin contenido promocional.
5. **Medición:** clics y altas por bloque (comercio vs. cadete) y por origen, en tabla con RLS.

## Cómo quedó

| # | Pieza | Dónde |
|---|---|---|
| 1 | Token firmado `s1.<pedido>.<HMAC('seguimiento:'…)>` (69 caracteres), sin tabla. El dominio de firma es propio: **no sirve como token del pedido** (ese permite agregar productos). Lo crea solo el comercio dueño (`seguridad.fn_comercio_actual()`: Caja o despacho). La lectura anónima tiene límite de 120 pedidos cada 10 min por IP. Vence N horas después de entregado o cancelado (`horas_post_entrega`, default 3); tope duro de 48 h | Brigada `00137` · `seguimiento_crear` / `seguimiento_publico` |
| 1 | Página `/s/<token>` (rewrite → `seguimiento.html`): etapas, nombre de pila (si `mostrar_nombre_cadete`) y mapa **solo** con una ruta R-1 abierta que contiene ese pedido, el pedido en camino y un fix de menos de 10 min. `noindex` + `no-referrer`: el token no viaja a los tiles. Se refresca cada 20 s mientras no cierra | Cadete `seguimiento.html`, `vercel.json` |
| 2 | Invitar (ajuste Nico 7-oct): cada tarjeta con botones visibles. **Comercio:** "Probarlo yo" → `/onboard?ref=<slug>&seg=<token>&quiero=negocio` y "Pasárselo a alguien" → WhatsApp con ese enlace + `via=compartido`. **Cadete:** "Pasale el link por WhatsApp" → enlace a "Soy cadete" con ref + seg + `via=compartido`. `ref` alimenta el `referred_by` que ya existía; `quiero` entra directo al camino; `seg` mide el alta, atribuida al botón (`via=compartido` → compartir; si no → probar) | Cadete `seguimiento.html` (v2), `onboard.html` (v28) |
| 2 | Promesa: `seguimiento_config.promesa_gratis` (default "Probalo 60 días gratis, sin tarjeta.", tope de 120 caracteres; vacío = no se muestra) | 00137 |
| 3 | `bloque_comercio_activo` (default **false**) + `bloque_comercio` jsonb. La página no muestra nada hoy | 00137 |
| 4 | WhatsApp "en camino" de Caja: corto y utilitario + el enlace. Si no se pudo crear el enlace, sale sin él | Caja rama `feat/seguimiento-invitacion` |
| 5 | `seguimiento_eventos` (vista/clic/alta × pagina/comercio/cadete × **botón probar/compartir** × origen; cada botón se mide por separado), con RLS y sin policies. El comercio y el pedido los deriva el servidor del token. Una vista por pedido cada 10 min. Lectura: `seguimiento_metricas()`, solo el comercio de la sesión y solo lo suyo | 00137 |

## Configuración por comercio (`seguimiento_config`, sin fila = defaults)
`mostrar_nombre_cadete` (true) · `horas_post_entrega` (3, entre 1 y 24) · `invitar_activo` (true) · `promesa_gratis` · `bloque_comercio_activo` (false) · `bloque_comercio` ({}).

## Para publicar (orden)
1. Aplicar 00137 (con dale; probada en Postgres local con los helpers reales de `seguridad`).
2. Cadete: publicar `seguimiento.html` + `vercel.json` + `onboard.html` v27 (reservar versión en COORDINACION).
3. Caja: publicar el WhatsApp nuevo (reservar versión; v47.25 es de V1).
4. Medir: `select public.seguimiento_metricas()` desde una sesión del comercio.

## Pendiente (fuera de este paquete)
- Botón "copiar enlace de seguimiento" en el despacho para los comercios que no usan Caja.
- Vista de la medición en el despacho (hoy por RPC).
