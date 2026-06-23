# Propina — Spec (anotada · construir DESPUÉS del plus)

> Estado: **anotada, NO construir todavía.** Frente activo = el plus (modelo cadete-céntrico). Un frente
> a la vez. Cuando cerremos el plus, se retoma la propina. Decisión de Nico, 2026-06-23.

## La propina es CONCEPTUALMENTE DISTINTA del plus (NO mezclar en la misma tabla/lógica)

| | PLUS | PROPINA |
|---|---|---|
| Quién lo decide | el **CADETE** (trabajo extra: banco, espera) | el **CLIENTE FINAL** (regalo voluntario) |
| Dirección | cadete → negocio | cliente → cadete |
| Aprobación | puede requerir (manual/auto/cobro_directo) | **nadie la aprueba** |
| ¿Suma al balance? | **SÍ** (plata que el negocio le debe al cadete) | **NO** (ver abajo) |
| Tabla | `cadete_plus` | **tabla/registro APARTE** (no `cadete_plus`) |

## Decisiones de Nico

1. **Registro INFORMATIVO para el cadete:** el cadete registra cuánto recibió de propina en el turno →
   es su **estadística personal** (cuánto juntó). NO es un flujo de plata que el sistema mueva.

2. **NO SUMA AL BALANCE (crítico):** la propina en efectivo **YA la tiene el cadete en la mano** (en
   General Pico se da en la puerta, no pasa por la caja del negocio). Sumarla al settlement sería
   **pagársela DOS VECES** (el negocio no le debe la propina, ya la cobró del cliente). **Es registro,
   no deuda.** Va SEPARADA del balance a pagar.

3. **Efectivo (contexto local):** no hace falta casilla digital ni liquidación diferida. El problema de
   PedidosYa/Rappi (liquidan semanal/quincenal → repartidores odian la propina digital) **no aplica acá**
   — el cadete ya la tiene. Solo se registra el monto.

## Spec a construir (después del plus)

- **Registro simple** (tabla aparte, ej. `cadete_propina`, NO en `cadete_plus`):
  `id, cadete_id, order_id (opcional), monto, business_id, created_at`.
- **En el cierre de turno:** mostrar la propina como **dato INFORMATIVO** ("Propinas del turno: $X"),
  **claramente SEPARADA del balance a pagar**. Que se vea, pero que **NO se sume** a lo que el negocio
  liquida.
- **Futuro anotado (no ahora):** si algún día hay **pago online**, ahí sí casilla digital de propina →
  decisión opt-in (estilo PedidosYa, casilla vacía) vs opt-out (estilo Rappi, viene por default, rinde
  más pero molesta). **Hoy es solo registro de efectivo.**

## Lo que NO toca
Settlement en vivo (la propina nunca entra al balance), plus, GPS, auto-entregado, onboarding.
