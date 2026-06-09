# Cadete OK — Visión marketplace (Sprint 10+, documento estratégico)

> **No se implementa ahora.** Documento base para una conversación estratégica dedicada con Nico.
> El schema de Sprint 6.1 (enum `operator_type`, `business_config` como tabla de merchants,
> `business_id`) ya soporta ambos modelos SIN refactor. Hoy solo se implementa el modelo
> `restaurant_with_fleet`. El `independent_courier` se posterga (ver "Decisión estratégica").

---

## 1. Los dos modelos de operador

`business_config.operator_type` (enum):

### `restaurant_with_fleet` — ACTIVO (Sprint 6+)
- Dueño de un local con cadetes propios (caso 7Tres7).
- Paga SaaS mensual (`monthly_fee_ars`, $30.000-50.000 según plan) + opcional comisión por entrega
  (`commission_pct_per_order`, 8-12%).
- Onboarding: configura su local (fila en `business_config`) + sus zonas + suma su flota (`staff`).
- **Ingresos desde el día uno.**

### `independent_courier` — POSTERGADO (Sprint 10+)
- El cadete **es** un merchant (`operator_type='independent_courier'`), con cuenta propia + email + PIN.
- Tiene "clientes" que son pequeños locales sin sistema que le piden por WhatsApp.
- Inversión de roles: el cadete deja de ser empleado y pasa a ser el **operador central**; los
  locales chicos son sus clientes.
- Modelo económico tentativo: **3% al cadete + 8-10% al local**, vs Rappi/PedidosYa 25-35%.

```
   MODELO RESTAURANT_WITH_FLEET           MODELO INDEPENDENT_COURIER (futuro)
   (hoy)                                  (Sprint 10+)

      [ LOCAL ]  ← paga SaaS                 [ CADETE ]  ← operador central
         │                                    │     │     │
     despacha a                          sirve a   a    a
         │                                  │       │      │
      [ cadetes propios ]              [local] [local] [local]  ← clientes del cadete
                                        (piden por WhatsApp)
```

---

## 2. Decisión estratégica (junio 2026) — enfoque y postergación

**Enfoque:** `restaurant_with_fleet` (SaaS B2B). **Posterga:** `independent_courier` hasta tener
**20+ merchants rentables pagando**. **Razón:** no hay capital para sostener 18-24 meses
construyendo un marketplace sin ingresos.

### Análisis crítico de mercado (datos duros)
- PedidosYa cobra **25-35%** al comercio (oficial 25%, real ~35% con logística incluida).
- Rappi cobra **30-35%** al comercio.
- Pago al cadete por pedido en 2026: **$50-120** por entrega, **$200-400** con propinas.
- Pedido promedio nacional: **$3.032,9 ARS** (marzo 2026).
- Volumen para que un cadete sobreviva: **~461 pedidos/mes** (familia tipo, línea de pobreza).
- Cadetes sin ART, obra social, vacaciones, monotributo propio.
- Sentencias judiciales (AR y UY) reconocen relación de dependencia encubierta en estos modelos.

**Conclusión:** hay demanda real para un modelo alternativo que respete al cadete, PERO requiere
**capital ($1.5M+ ARS/mes mínimo)** y **volumen (3.000+ pedidos/mes)** para sostenerse. Cadete OK
arranca con SaaS `restaurant_with_fleet` (ingresos día uno) y posterga el marketplace
cadete-independiente a una fase con base instalada de 20+ merchants rentables.

---

## 3. Preguntas abiertas para la conversación estratégica (Sprint 10)
- **Onboarding del local chico:** ¿qué datos mínimos le pedimos? ¿quién carga el menú?
- **Integración WhatsApp:** ¿cómo recibe el cadete los pedidos del local? (template Meta, número
  propio, bot intermedio).
- **Pagos:** ¿cómo cobra el cadete al local? ¿cómo cobra la plataforma? (Stripe/MP, split payment).
- **Captación:** ¿cómo se vende a cadetes vs a locales? ¿quién es el primer lado del marketplace?
- **Pricing definitivo:** ver investigación de pricing en ciudades grandes (abajo).
- **Mínimo de supervivencia** mensual de la plataforma.
- **Roadmap** de implementación + hitos de capital.

---

## 4. Investigación pendiente — Pricing del cadete en ciudades grandes (Sprint 7+)

El modelo actual está optimizado para **General Pico** (ciudad chica, anillos 1000-3500m, base
$3.500). Para CABA/GBA/Rosario/Córdoba necesita rediseño.

**Caso real a relevar:** el tío de Nico hace cadete en **Berazategui (GBA Sur)** para una panadería,
en auto. Nico va a relevar datos reales con él.

**Problemas anticipados:**
- Distancias 5-15 km no entran en anillos concéntricos.
- Combustible/desgaste/peajes en auto ≠ moto.
- Tarifas competencia: CABA $200-400 (cortos), $1.000-3.000 (largos según km), auto vs moto distinto.

**Datos a recolectar por caso:** tarifa entrega cercana (<3km) / media (3-7km) / larga (7-15km);
variación por horario (día/noche); por vehículo (moto/auto/bici); gestión de combustible/peajes;
tarifa de PedidosYa/Rappi que compite en la zona.

**Output esperado — modelo de pricing flexible:**
- `trip_fee` base configurable por business (ya existe a nivel cadete).
- Tarifa adicional **por km** (no solo por anillo).
- Modifier por **horario** (turno noche +X%).
- Modifier por **vehículo** (auto/moto/bici).
- Combinable con zonas actuales (zonas = áreas geográficas, no solo distancia).

**Estimado:** 6-8h schema flexible + 2-3h investigación con cadetes reales.
**Prioridad:** BLOQUEANTE para onboarding en CABA/GBA. NO bloqueante para interior (donde el modelo
actual funciona). **Acción Nico:** agendar charla con el tío en Berazategui antes de Sprint 7.
