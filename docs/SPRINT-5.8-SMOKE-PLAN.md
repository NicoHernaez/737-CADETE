# Sprint 5.8 — Plan de validación del motor GPS nativo (Transistorsoft)

> Estado: **esperando smoke de Nico con la cuenta Anabella** (`2302649797`, sin PIN).
> APK: `C:\Users\Nico\Downloads\7tres7-cadete-v79-debug.apk` · Web v79 deployada (Vercel).
> Anabella driver_id = `5a07bc9c-81a2-4ac3-a716-8518ef406caf`.

## 1. Qué estamos validando

Que el servicio nativo de Transistorsoft mantenga el GPS vivo **con la pantalla bloqueada**
(POST nativo a Supabase, inmune a que MIUI congele la WebView). Si el trail llega denso y continuo,
recién ahí: (a) rollout a Manuel/Fernando, (b) prender el auto-entrega server-side.

## 2. Query post-smoke (correr cuando Nico avise "terminé smoke")

```sql
-- Trail de Anabella en la ventana del smoke: densidad, huecos, accuracy.
with pts as (
  select dl.created_at, dl.accuracy, dl.speed,
         extract(epoch from (dl.created_at - lag(dl.created_at)
           over (order by dl.created_at)))/60.0 as gap_min
  from delivery_locations dl
  where dl.driver_id = '5a07bc9c-81a2-4ac3-a716-8518ef406caf'
    and dl.created_at > now() - interval '90 minutes'   -- ajustar a la ventana real
)
select count(*)                                   as puntos,
       round(avg(accuracy))                       as accuracy_prom_m,
       round(min(accuracy))                       as accuracy_mejor_m,
       round(max(gap_min)::numeric, 1)            as hueco_max_min,
       round(avg(gap_min)::numeric, 1)            as hueco_prom_min,
       count(*) filter (where gap_min > 2)        as huecos_mayores_2min
from pts;
```

Chequeo extra — que el live marker se haya movido (trigger Migration 60):
```sql
select name, last_location_lat, last_location_lng, last_location_at
from staff where id = '5a07bc9c-81a2-4ac3-a716-8518ef406caf';
```

Y la telemetría del POST nativo (status 201 = fila insertada):
```sql
select info->>'ev' ev, info->>'status' http_status, count(*) n, max(created_at) ultimo
from gps_debug
where driver_id = '5a07bc9c-81a2-4ac3-a716-8518ef406caf'
  and created_at > now() - interval '2 hours'
group by 1,2 order by ultimo desc;
```

## 3. Métricas esperadas (criterio de "smoke OK")

| Métrica | Objetivo (motor nuevo) | Antes (plugin viejo) |
|---|---|---|
| Puntos en ~15 min andando | **≥ 30** | ráfagas con huecos |
| Hueco máx entre puntos | **≤ 2 min** | 31-40 min promedio |
| Accuracy promedio | **2-15 m** | 21-43 m |
| Con pantalla bloqueada | sigue entrando | se moría |
| `staff.last_location_at` | fresco (segundos) | stale |
| `native_http` status | 201 | — |

**Baseline real (48h, plugin viejo) — capturado 15-jun:**
- Manuel: 49 pts, accuracy 43 m, hueco prom **39.7 min**, 7 huecos >5 min.
- Fernando: 48 pts, accuracy 21 m, hueco prom **31.2 min**, 12 huecos >5 min.

Si Anabella da hueco prom < 2 min y accuracy < 15 m con pantalla bloqueada → **el motor funciona**,
diferencia abismal vs el baseline.

## 4. Plan de rollout (solo si smoke OK)

1. **Distribuir** `7tres7-cadete-v79-debug.apk` por WhatsApp a Manuel, Fernando, Cami, ale, Bauti.
2. **Permisos por teléfono** (cada uno): instalar (Play Protect → "instalar igual") → login con su
   teléfono → ubicación **"Permitir siempre"** + notificaciones + batería **"Sin restricciones"** →
   Xiaomi/MIUI: **Inicio automático ON** + fijar app en Recientes. Verificar la notif fija "Cadete OK activo".
3. **Auto-entrega server-side** (Migration 61, a aplicar tras 1-2 días de trail denso confirmado):
   trigger sobre `delivery_locations` → si el cadete está dentro de **R=60 m** del destino de un pedido
   activo por **D=45 s** → confirma solo. Reemplaza el geofence JS que muere en background. Catch-all
   "volver al local" sigue como red.
4. **Limpieza:** quitar instrumentación `gps_debug` (cumplió su función) una vez todo confirmado.

## 5. Si smoke FALLA (trail con huecos / sin POST)

Diagnóstico por capas con la telemetría:
- Sin `native_ready`/`native_started` en `gps_debug` → el plugin no arrancó (revisar que sea APK nuevo).
- `native_http` con status ≠ 201 → problema de POST (RLS/headers/template). Revisar el status.
- Puntos solo con app abierta → permiso NO está en "Permitir siempre" o batería con restricción.
- Notif "Cadete OK activo" ausente → el foreground service no arrancó (permiso/batería).
