# DECISIÓN — Modelo de identidad del cadete (descongela el fix `hats`)

> **Preparado 13-ago-2026.** Cero código, cero DB, cero git. Este doc existe para que Nico
> decida el modelo de identidad con 3 preguntas. El fix `hats` (chooser/sesión viva) está
> CONGELADO desde el 30-jul justamente porque "no se cimenta con el molde viejo"
> (ESTADO-REAL.md). Fuentes: `entrar.html` v8, `index.html` v167 (boot + §8-ter),
> `despacho.html`, CONTEXT-PACK, ESTADO-REAL.md.

---

## 1. El problema en una página

**Una persona = un teléfono = N filas en `staff`.** `staff.phone` NO es UNIQUE y no existe
ninguna entidad "persona" arriba de las filas: cada fila es un sombrero (rol + negocio). El
chooser de `/entrar` (v8) ya muestra el NEGOCIO como principal y funciona perfecto con N
sombreros… **pero solo en login fresco**. Con sesión persistida, nadie pasa por el chooser.

### Qué hace hoy el boot con sesión persistida (la prioridad oculta)

1. **`/entrar` → `bootWithSession()`** (entrar.html:148-165): si existe
   `737cadete_session_v1` → redirect a la app, **sin mirar teléfono ni sombreros**. Si no,
   si existe `despacho_session_v0` → redirect al despacho. Recién sin ninguna, muestra la
   puerta. **Prioridad oculta: la app cadete SIEMPRE gana sobre el despacho.** Esto es lo
   que vio Nico el 28-jul: con una sesión de app persistida en el dispositivo, el chooser
   es inalcanzable (ESTADO-REAL, cabo suelto ⚠️).
2. **App (`index.html`)**: guard inline en `<head>` (sin sesión → `/entrar`) + restore por
   `saved.id` (la FILA exacta que quedó guardada, líneas 5814-5856). Si esa sesión la
   eligió el login viejo, la eligió `_pickLoginRow` que **prefiere 7Tres7**
   (index.html:1747-1752, dormido pero sus sesiones siguen vivas).
3. **Despacho (`despacho.html`)**: guard inline igual + restore de `despacho_session_v0`
   (línea 1593-1599). Sus sesiones viejas las eligió el default **prefiere-courier_group**.
4. **Panel (encargado 7Tres7)**: nunca persiste (re-PIN por apertura, handoff one-shot).

**Consecuencia emergente:** logout de la app → `/entrar` → si hay sesión de despacho viva,
te mete al despacho solo, sin preguntar. El "cambio de sombrero" hoy es una cadena de
logouts con orden no obvio. Y el residuo anotado el 21-jul sigue: las sesiones persistidas
por los defaults viejos DIVERGEN de la spec ("multi-fila → manda chooser, sin defaults").

### La pieza nueva que complica: sesión única del cadete (§8-ter, mig 131)

`staff.session_epoch` es **por FILA**, solo rol cadete, last-login-wins: `/entrar` bumpea
el epoch vía `cadete_claim_session` al rutear al sector `app` (entrar.html:317-320), y la
app compara al boot + foreground + cada 60s → distinto = `/entrar?otra_sesion=1`
(index.html:2370-2399). Encargado/organizador = multi-sesión permitida (laudo híbrido).
Cualquier modelo nuevo tiene que decir **a qué se ancla el epoch** (¿fila? ¿persona?).

### Los 3 casos reales

| Caso | Filas | Qué le pasa hoy |
|---|---|---|
| **Nico** (2-3 sombreros) | encargado 7Tres7 (panel) + organizador dogfooding (despacho) | El panel no persiste, así que para entrar al panel necesita el chooser… que una sesión de app/despacho persistida le tapa. Vio el síntoma en carne propia. |
| **Creador de grupo (Alejandro)** | fila cadete + fila admin del grupo, MISMO teléfono — multi-fila REAL desde ya (mig 115) | Las dos superficies pueden convivir (claves distintas), pero `/entrar` siempre lo tira a la app, y sus sesiones viejas las eligieron defaults, no él. |
| **Dueño multi-negocio (futuro SaaS)** | N filas encargado, N negocios, mismo teléfono | El chooser v8 ya lo lista bien por NEGOCIO. Pero todas sus filas rutean al MISMO sector (despacho) → misma clave de sesión → el despacho recuerda UN solo negocio. |

**Restricción de fondo:** RLS es mono-tenant por claim escalar (`fn_business_claim` — UN
`business_id` por request). Cualquier "ver dos negocios a la vez en una pantalla" no es un
fix de sesión: es rediseñar el claim. Eso acota qué puede prometer cada opción.

---

## 2. Opciones de modelo

### Opción A — "El teléfono es LA identidad": una sesión global, un sombrero activo por vez

Una sola clave de sesión por dispositivo. Elegiste sombrero al entrar; cambiar de sombrero
= volver a `/entrar` (chooser). Muere la convivencia de superficies.

| Dimensión | Qué implica |
|---|---|
| Chooser al entrar | Siempre que haya 2+ sombreros y no haya sesión. Con sesión, directo al sombrero activo + botón "cambiar de sombrero" (logout → chooser). |
| Pase de mano cadete-a-cadete | Sin cambio (es por fila `staff.id` dentro del tenant, mig 105). El pase de DISPOSITIVO entre cadetes tampoco cambia: B entra → claim de SU fila. |
| Cadete en 2 negocios a la vez | Imposible simultáneo. Alterna vía `/entrar` cada vez. |
| Creador de grupo | **Fricción real**: si despacha Y reparte en el mismo servicio, re-entra por `/entrar` cada vez que cambia de tarea. |
| Dueño multi-negocio | Alterna negocios vía chooser. Multi-dispositivo sigue OK (encargado sin epoch). |
| `session_epoch` | Queda por fila, intacto. Cadete→admin→cadete en el mismo celu re-bumpea su propio epoch (benigno: expulsa solo sus otras sesiones cadete, que es lo deseado). |

**Costos/riesgos:** unificar 3 claves de sesión = tocar los guards inline de `<head>` de
index/despacho + entrar + los dos restores; migración de clave con adopción de sesión vieja
o se desloguea la flota entera (lección del flip 22-jul: sembrar antes del SELECT). Modelo
mental simple ("estás en UN lado por vez") pero **rompe el caso Alejandro**, que es el
multi-fila real que ya existe.

### Opción B — Sesión por superficie: app/despacho/panel conviven, cada una recuerda su último sombrero

Formaliza lo que ya hay (3 claves) y arregla lo roto: `bootWithSession()` de `/entrar` deja
de redirigir callado por prioridad oculta.

| Dimensión | Qué implica |
|---|---|
| Chooser al entrar | `/entrar` con 1 sesión viva → directo. Con 2+ sesiones vivas (o llegando explícitamente, ej. `?elegir=1` desde un botón "cambiar de sombrero") → chooser SIEMPRE. Muere la prioridad app>despacho. |
| Pase de mano cadete-a-cadete | Sin cambio (por fila, mono-tenant). |
| Cadete en 2 negocios a la vez | **No resuelto** — ambos sombreros son sector `app`, misma clave: la app recuerda UNO. Cambiar = `/entrar`. (El epoch es por fila, así que entrar al negocio B no expulsa la fila del negocio A en otro dispositivo — coherente.) |
| Creador de grupo | **Resuelto**: app = fila cadete, despacho = fila admin, mismo celu, conviven. Es el caso Alejandro tal cual. |
| Dueño multi-negocio | A medias: N filas → mismo sector despacho, misma clave → recuerda el ÚLTIMO negocio; cambiar = `/entrar` (chooser por negocio, que v8 ya pinta bien). Operar 2 despachos EN PARALELO exige 2 browsers/perfiles (workaround, no producto). |
| `session_epoch` | **Intacto tal cual está** (por fila, solo cadete). Cero migración. |

**Costos/riesgos:** el más barato — el fix `hats` se reduce a: (1) reescribir
`bootWithSession()` de entrar.html, (2) botón "cambiar de sombrero" en app y despacho,
(3) invalidar/adoptar las sesiones heredadas de los defaults viejos. Riesgo honesto: la
colisión "dos sombreros del mismo sector" queda sin modelo — se patea hasta que exista el
caso (y B no cimenta nada en contra de evolucionar a C después).

### Opción C — Identidad persona: tabla nueva (`people`, phone único) con sombreros colgando

`staff.person_id` FK; la sesión es de la PERSONA y el sombrero activo es un atributo (por
superficie). Habilita switcher in-app tipo cuentas de Google, sin re-login.

| Dimensión | Qué implica |
|---|---|
| Chooser al entrar | Se vuelve switcher permanente: cambiar de sombrero/negocio desde adentro, re-claim de tenant al cambiar. |
| Pase de mano cadete-a-cadete | Podría apuntar a la persona y resolver fila por tenant (mejora, no necesidad). |
| Cadete en 2 negocios / creador de grupo / dueño multi-negocio | Todos modelados de una, primera clase. |
| `session_epoch` | **Hay que re-decidirlo**: si pasa a ser por persona, el creador de grupo no podría tener app+despacho vivos (el claim de uno expulsaría al otro) → tendría que quedar por sombrero… o sea, igual que hoy por fila. La tabla nueva no simplifica el epoch; lo re-abre. |

**Costos/riesgos:** migración transversal en la **DB compartida con todo el ecosistema**
(Caja, Online, Mozo, Admin y Brigada leen `staff`): backfill de personas dedupe por
teléfono, RPC de login, claim, y el barrido REGLA 6/7 completo (toda query existente es
sospechosa cuando aparece una entidad nueva). Además cimenta una entidad dueño/organización
que hoy NO existe arriba de `business_config`, con cero clientes que la pidan. Es la
respuesta correcta al problema que TODAVÍA no llegó — y la más cara de deshacer si el
SaaS pivotea.

---

## 3. Las preguntas para Nico (máximo 3 — en lenguaje de negocio)

**P1. ¿Un cadete puede estar repartiendo para DOS negocios EN EL MISMO turno, con los
pedidos de ambos mezclados en su pantalla?**
- **Sí, mezclados** → ninguna opción alcanza sola: la pantalla mezclada rompe el claim
  mono-tenant → empuja a **C** + rediseño de RLS (decisión grande, presupuestarla aparte).
- **No — a lo sumo alterna** (termina con uno, cambia al otro) → **B** alcanza (cambio vía
  `/entrar`); A también, pero paga el costo de A en el resto.

**P2. ¿El creador de grupo (el caso Alejandro) despacha Y reparte durante el MISMO
servicio, desde el mismo celular?**
- **Sí** → **B** (las dos superficies conviven, cada una con su sombrero). **A queda
  descartada**: le mete un re-login por cada cambio de tarea en plena noche.
- **No** (cuando organiza no reparte) → **A** se vuelve viable y es el modelo mental más
  simple de explicar ("estás en un lado por vez").

**P3. ¿Ves vendiendo Cadete OK a un dueño con varios negocios que opere los despachos EN
PARALELO (dos pantallas al mismo tiempo), o el multi-negocio es "entro a uno por vez"?**
- **En paralelo, y pronto** → **C** (identidad persona + switcher) merece la inversión ya;
  B solo lo cubre con el workaround de 2 perfiles de browser.
- **Uno por vez / no está en el horizonte de ventas** → **B** alcanza y **C se pospone**
  hasta que exista ese cliente (B no bloquea evolucionar a C).

---

### Nota del preparador (no es el laudo)

Contra el código real, **B es la única opción que arregla lo que Nico vio (la prioridad
oculta de `bootWithSession`) sin tocar `session_epoch`, sin migración de DB y sin romper el
caso Alejandro** — y no cimenta nada que después impida C. A simplifica el modelo mental a
costa del único multi-fila real que ya existe. C es correcta pero prematura mientras el
dueño multi-negocio sea hipotético. Si las respuestas son No / Sí / Uno-por-vez, el fix
`hats` se descongela como obra chica sobre B.

---

## LAUDO (Nico, 13-ago-2026) — OPCIÓN B ELEGIDA · hats DESCONGELADO

Respuestas: **(1) NO** — cadete multi-negocio mezclado no existe hoy (mundo Alejandro = Sprint 10+,
spec aparte). **(2) SÍ pero NO siempre** — hay cadeterías donde el organizador solo despacha y otras
donde despacha Y reparte en el mismo servicio/celular; el sistema debe permitir AMBAS sin forzar.
**(3) De a una** — el dueño multi-negocio cambia de sucursal, no opera N en paralelo (tablero
solo-lectura = `SPEC-MULTI-SUCURSAL-BASE-TABLERO.md`).

**Por qué B cubre la respuesta 2:** sesión por superficie = la app persiste el sombrero cadete y el
despacho el de organizador, conviven en el mismo teléfono; despachar y repartir en el mismo servicio
es tener las dos superficies vivas. Quien solo despacha, no abre la app. Nada se fuerza.

**Construido (entrar v9, 13-ago):** murió la prioridad oculta app>despacho de `bootWithSession` —
una sesión viva → directo; DOS sesiones vivas → mini-chooser "¿A cuál entrás?" con los dos sombreros
guardados (sin re-login); `?next=` explícito sigue directo a su superficie. Cero cambios en DB,
`session_epoch` intacto, index/despacho sin tocar (ya eran B de facto).
