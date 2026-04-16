# 7Tres7 Cadete

App para cadetes/repartidores de 7Tres7. Cierra el ciclo del pedido: Online/Caja crean → Caja confirma → **Cadete entrega**.

**Repo:** `NicoHernaez/737-CADETE`
**Stack:** HTML single-file + Tailwind CDN + Supabase (mismo patrón que Online/Caja/Admin/Mozo)
**Deploy target:** Vercel (pendiente)
**Supabase:** `yfdustfjfmifvgybwinr` (compartido con todo el ecosistema)

## Estado

**Fase 0 (en curso):** login teléfono+PIN, toggle online/offline, lista pedidos asignados, "Ir" deep link Maps, botón "Entregado" manual.

**Siguientes fases** (ver `APP_CADETE_SPEC_COMPLETO.md` en Downloads):
- Fase 1: geolocation + geofence
- Fase 2: tracking cliente via link
- Fase 3: cobro QR + métricas
- Fase 4: app nativa (si PWA no alcanza)

## Ecosistema

```
Cliente ──▶ 7Tres7-Online ──┐
                            ├──▶ orders ──▶ 7Tres7-Caja (confirma)
Mostrador/Tel ──────────────┘                    │
                                                  ▼
7Tres7-Admin ──config──▶ (Online + Caja + Cadete)
                                                  │
7Tres7-Mozo (salón)                               ▼
                                        7Tres7-Cadete ──▶ delivered
```

## DB

Extiende `staff` (cadetes ya existen, rol `cadete`) y `orders` (tracking timestamps). Nueva tabla `delivery_locations` (ring buffer GPS, estructura lista aunque Fase 0 no la use).

Migration: `database/19_CADETE_APP.sql`. Ver archivo para notas de verificación pre-ejecución.

## Archivos

- `index.html` — single-file app (login → home)
- `database/19_CADETE_APP.sql` — migration
- `manifest.json` + `sw.js` — PWA basics
- `vercel.json` — deploy config
