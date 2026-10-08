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

- `index.html` — app cadete (login → entregas) + mobile home para cadetes
- `encargado.js` — panel desktop 80/20 para Nico (fleet/heatmap/editor zonas)
- `geofence.js` — servicio GPS enter+exit auto-confirm
- `geocoding.js` — Nominatim structured query para GP
- `heatmap.js` — mapa de calor de pedidos (legacy, reemplazado por encargado.js)
- `barrios.js` — polígonos de barrios (legacy, reemplazado por DB delivery_zones)
- `plano-gp.png` — plano municipal overlay para editor
- `database/19_CADETE_APP.sql` — migration staff/orders/delivery_locations
- `manifest.json` + `sw.js` — PWA basics
- `vercel.json` — deploy config

## Pendientes

### Prioridad alta
- [ ] **Caja: escribir `driver_id` al enviar con cadete** — Hoy `enviarConCadete()` en Caja solo escribe `assigned_to` (nombre texto). La app cadete busca por ambos (`driver_id` UUID O `assigned_to` nombre) así que funciona, pero para robustez Caja debería hacer `UPDATE orders SET driver_id = staff.id, assigned_to = staff.name` al asignar. Requiere que Caja tenga el UUID del cadete (hoy solo tiene el nombre en `staffCache`).
- [ ] **Google Maps JS API** — Demo Key `[clave retirada del repo el 8-oct-2026: rotarla en Google Cloud Console, sigue en la historia de git]` obtenida. Implementar para tracking real-time con Directions API, Street View, etc.
- [ ] **Geocodear las ~21 direcciones faltantes** — Formato raro ("guardia del hospital", "Local", "Calle 10 Bis" sin número). Corregir manualmente en CSV.

### Prioridad media
- [ ] **Asignar pedidos desde panel encargado** — Ver pedidos pendientes de envío en el mapa y asignar cadete directo (más eficiente que desde Caja sin mapa)
- [ ] **Notificación WhatsApp al cliente** — Lucy envía "Tu pedido está en camino" cuando cadete acepta, "Llegando" en geofence enter, "Entregado" al confirmar
- [ ] **Foto de entrega** — `delivery_photo_url` ya existe en orders, falta UI para sacar foto al entregar

### Prioridad baja
- [ ] **App nativa** — Si PWA no alcanza para GPS background en iOS
- [ ] **Tracking público para clientes** — Link "seguí tu pedido" con mapa (decidimos que WhatsApp con estados es mejor)
- [ ] **Gamification cadetes** — Rankings, logros (no necesario con equipo chico)
