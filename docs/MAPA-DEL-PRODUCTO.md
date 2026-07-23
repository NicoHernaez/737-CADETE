# Mapa del producto — Cadete OK (multi-tenant) · estado 23-jul-2026

> Para un dueño de comercio o una cadetería ("merchant") que se da de alta en **Cadete OK**.
> Responde una sola pregunta, capacidad por capacidad: **¿dónde se configura esto y quién lo toca?**
> Pensado para alguien NO técnico: no explica el cómo interno, explica el **dónde** y el **quién**.
> Base del doc comercial. Estado validado contra el producto vivo al 23-jul-2026.

---

## 0. La idea en una frase

**Cadete OK es la capa de logística** (cadetes, zonas de reparto, tarifas, entregas, seguimiento GPS,
despacho de pedidos de terceros). **NO es tu tienda ni tu carta.** Tu menú/productos y tus horarios
viven en tu *storefront* — la app donde tomás pedidos (Verdu-App si sos verdulería, 7Tres7-Admin si
sos gastronómico). Cadete OK toma el pedido ya hecho y lo hace **llegar**.

Regla mental para no perderse:

- **¿Es sobre QUÉ vendo (productos, precios de venta, catálogo, horario de atención)?** → tu storefront.
- **¿Es sobre CÓMO lo entrego (cadetes, zonas, recargo, seguimiento, quién lo lleva)?** → Cadete OK.
- **¿Es sobre mi CONTRATO con la plataforma (plan, comisión, prueba gratis, activo/no)?** → lo fija la
  plataforma al darte de alta. Vos no lo tocás.

---

## 1. Los tres modelos de operador (elegís uno al alta)

| `operator_type` | Quién sos | Qué ves |
|---|---|---|
| **`restaurant_with_fleet`** | Local gastronómico con flota propia (el modelo 7Tres7) | App cadete + panel encargado completo (Fleet/Inteligencia/Histórico/Editor) |
| **`courier_group`** | Cadetería / grupo de cadetes que reparte para VARIOS comercios (el modelo Grupo Pico) | App cadete + **Despacho** (tabs Pedidos/Equipo/Flota/Pozo) + link de intake para que los negocios carguen pedidos |
| **`independent_courier`** | Cadete que labura solo con su propio link | App cadete + su link público "envío para [nombre]" |

---

## 2. La puerta y las superficies (dónde entra cada uno)

**UNA sola puerta: `app.cadeteok.com/entrar`** — teléfono (+ PIN si el rol lo pide) y el sistema te
lleva a tu sector. Si tu teléfono tiene más de un rol (sos cadete en un grupo Y encargado de tu local),
elegís a cuál entrás. No hay logins separados por superficie.

| Superficie | Quién la usa | Qué hace |
|---|---|---|
| **App cadete** (PWA mobile) | El repartidor | Ve sus pedidos, navega, confirma entrega, cierra turno. Con tabs (Envíos/Cierre/Yo) en tenants SaaS |
| **Despacho** | El organizador de una cadetería | Pedidos entrantes (con aceptación), asignación, equipo, flota en mapa, pozo del turno |
| **Panel encargado** (desktop) | El dueño/encargado de un local con flota | Fleet en vivo, Inteligencia (BI), Histórico, Editor de zonas, Perfil |
| **Página de intake** (link público con tu nombre, ej. `/envio-para-tu-negocio`) | El comercio que te manda pedidos (kiosco, verdulería…) | Carga el pedido en 30 segundos, sin cuenta, y VE el estado en vivo |

---

## 3. Lo que setea la PLATAFORMA al darte de alta (🔒 vos NO lo tocás)

Vive en tu fila de `business_config`. Son las condiciones del servicio, no ajustes operativos.

| Capacidad | Qué es | Valor al alta |
|---|---|---|
| **Plan** | Nivel de servicio | `trial` → luego el que corresponda |
| **Prueba gratis (`trial_ends_at`)** | Hasta cuándo dura | **60 días** desde el alta |
| **Cuota mensual / comisión** | Abono + % por pedido | Según plan |
| **Activo (`is_active`)** | Cuenta operativa o suspendida | `true` |
| **Modo de aceptación del intake (`intake_acceptance_mode`)** | Si los pedidos que te cargan por tu link requieren que los ACEPTES (`required`, default) o entran directo (`direct`) | `required` |
| **Idioma / zona horaria / región** | Localización | `es-AR` (único hoy) |

> Si necesitás cambiar plan, comisión o modo de aceptación, se habla con la plataforma; no hay (ni
> debe haber) botón self-service para el contrato.

---

## 4. Lo que configurás VOS en Cadete OK (🟢 self-service, VIVO)

### 4.1 Al darte de alta — Onboarding self-service (vivo desde el 21-jul)

Desde `/onboard` (o el link de invitación de otro usuario): elegís **"Soy cadete"** o **"Tengo un
negocio/cadetería"**, 3 pantallas y quedás operativo — negocio + zonas + tu usuario, sin tocar a
ningún otro comercio. Un cadete puede además **crear su propio grupo** desde la app cuando quiera
dar el salto a organizador.

### 4.2 Tu link de intake (la boca de pedidos)

Al alta te llevás un **enlace corto con tu nombre** (`app.cadeteok.com/envio-para-…`) para pasarle a
los comercios que reparten con vos. Lo que ese link ya hace solo:

- **Carga en 30 segundos**: origen (con memoria de tus orígenes frecuentes), dirección, monto, forma
  de pago. **Libreta de destinatarios**: escribe el teléfono del cliente y se autocompleta nombre y
  dirección de la vez anterior.
- **Remitente reconocido**: el que carga deja su WhatsApp (obligatorio cuando hay aceptación) y la
  segunda vez lo saluda por nombre y le precarga su origen.
- **Hora pactada**: cuadrito reloj "¿Algún horario especial?" — vacío = lo antes posible; con hora,
  el pedido se ordena y avisa solo (mínimo 45 min de anticipación).
- **Aceptación con tiempo** (si tu modo es `required`): el pedido te aparece destacado, lo aceptás
  con [5'][15'][30'][45'][otro] o lo rechazás con motivo — y **el que cargó VE el estado en vivo en
  la misma página** (aceptado → en camino → entregado), sin cuenta ni app.
- **Lector con IA (en sombra)**: sacarle foto al papel del pedido o pegar el texto del WhatsApp y el
  formulario se llena solo (el humano siempre revisa y envía). Hoy en prueba con tenants piloto;
  se destapa por tenant cuando la telemetría lo avale.

### 4.3 En el día a día

| Configurás | Dónde |
|---|---|
| Identidad del negocio (nombre, contacto, dirección) | **Perfil** (panel) |
| Zonas de reparto (anillos + recargo + quién lo paga) | Onboarding + **Editor de zonas** |
| Tarifa por viaje del cadete (`trip_fee`) | **Perfil → Cadetes** |
| Alta/baja de cadetes + PIN | **Perfil → Cadetes** (local) · **Despacho → Equipo** (cadetería) |
| Alta del teléfono de cada cadete | **Wizard QR** — el cadete se lo hace solo (permisos GPS guiados por marca) |
| WhatsApp de soporte a tus cadetes | **Perfil** |

### 4.4 Operación diaria

- **Local con flota** → panel: 🛵 Fleet (mapa vivo, cerrar turno, corregir pin) · 🧠 Inteligencia
  (KPIs, rankings, pines sospechosos) · 📊 Histórico (cierres + export) · ✏️ Editor.
- **Cadetería** → despacho: 📦 Pedidos (aceptación + asignación, ordenados por urgencia y hora
  pactada) · 👥 Equipo · 🗺️ Flota (mapa centrado en TU zona) · 💰 Pozo del turno.
- **Cadete** → app: pedidos con navegación y auto-entregado por GPS, **cierre de turno por
  contraparte** (cuánto le rinde a quién) con **resumen compartible por WhatsApp**.

---

## 5. Lo que configurás en tu STOREFRONT, NO en Cadete OK (🔵)

| Capacidad | Dónde | Por qué NO está en Cadete OK |
|---|---|---|
| Menú / productos / precios de venta | Tu storefront (Verdu-App / 7Tres7-Admin) | Cadete OK no vende ni conoce tu carta; entrega el pedido ya armado |
| Horarios de atención | Tu storefront/Admin | Los horarios son de la tienda. No es una brecha: YA se editan ahí |
| Sin stock temporal, turnos mediodía/noche | Tu storefront/Admin | Ídem |

> **"Recargo de zona" vs "precio":** cuánto cuesta llegar lejos es de Cadete OK; el precio del
> producto es de tu storefront. Dos cosas distintas, dos apps distintas.

---

## 6. Brechas conocidas de self-service (⚠️ hoy requieren SQL / flujo dedicado)

| Capacidad | Por qué todavía no es self-service | Cómo se hace hoy |
|---|---|---|
| **Auto-entregado (umbrales)** | JSON delicado (`business_config.autodeliver`): guardarlo mal marca entregas fantasma o deja de marcar. Ya funciona; falta la pantalla de calibración | SQL, con pedido del merchant |
| **Detector de pin sospechoso (umbrales)** | Ídem: se calibra observando datos reales | SQL |
| **Modo de aceptación del intake** | Es parte del contrato/configuración fina del tenant | Plataforma (al alta o a pedido) |
| **Integraciones / secretos** (MP, Twilio, keys) | Credenciales — nunca por pantalla común | Flujo seguro aparte |

---

## 7. Cuadro resumen — Capacidad → Dónde → Quién → Estado

**Leyenda:** ✅ self-service · ⚠️ SQL / flujo dedicado · 🔒 plataforma

| Capacidad | Dónde | Quién | Estado |
|---|---|---|---|
| Plan / comisión / trial 60 / activo | `business_config` (alta) | Plataforma | 🔒 |
| Tipo de operador | Onboarding (se elige al alta) | Merchant elige, queda fijo | 🔒 |
| Modo de aceptación del intake | `business_config` | Plataforma | 🔒 |
| Alta del negocio / cadetería / cadete | **Onboarding `/onboard`** | Merchant / cadete | ✅ vivo |
| Crear grupo propio (cadete → organizador) | **App → Crear grupo** | Cadete | ✅ vivo |
| Datos del negocio + dirección | Onboarding + **Perfil** | Merchant | ✅ |
| Zonas de reparto (anillos + recargo) | Onboarding + **Editor** | Merchant | ✅ |
| Tarifa por viaje (`trip_fee`) | **Perfil → Cadetes** | Merchant | ✅ |
| Alta/baja cadetes + PIN | **Perfil / Despacho → Equipo** | Merchant | ✅ |
| Teléfono del cadete (permisos GPS) | **Wizard QR** | El cadete solo | ✅ |
| Link de intake con nombre | Se genera al alta | Merchant lo comparte | ✅ |
| Carga de pedidos de terceros (libreta + remitente + hora pactada) | **Página de intake** | El comercio que carga, sin cuenta | ✅ |
| Aceptación con tiempo + estados en vivo | **Despacho / App** ↔ página de intake | Organizador o cadete | ✅ |
| Lector IA de foto/texto | Página de intake | El que carga | 🌗 en sombra (piloto) |
| Operación diaria (Fleet / despacho / cierres) | **Panel / Despacho / App** | Merchant y cadetes | ✅ |
| Rendición por contraparte + share WhatsApp | **App → Cierre** | Cadete | ✅ |
| Análisis / BI / export | **Panel → Inteligencia / Histórico** | Merchant | ✅ |
| Menú / precios / horarios | **Storefront** | Merchant | ✅ (en el storefront) |
| Auto-entregado y detector de pin (umbrales) | `business_config` (SQL) | Plataforma + pedido | ⚠️ |
| Integraciones / secretos | Flujo seguro aparte | Plataforma | ⚠️ |
