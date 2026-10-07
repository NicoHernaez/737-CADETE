# Recuperación post corte de luz — 7-oct-2026 (sesión en la nube)

Sesión en la nube, sin credenciales de base. Solo lecturas externas (curl, clave anon pública, git). **No se aplicó ni se desplegó nada en producción.**

## 0. Estado
| Punto | Resultado | Cómo se verificó |
|---|---|---|
| V1 (00093) | **NO ARRANCÓ.** PARTE A sin aplicar (`staff.pin_configurado` / `pin_hash_configurado` no existen) y PARTE B tampoco (anon todavía lee `staff.pin`). Base consistente: no hace falta ni completar ni volver atrás | PostgREST con `limit=0` (sin leer filas) |
| Prod | Cadete **v200** · Caja **v47.24** · Mozo **2.0.19** · Admin sin `STAFF_COLS` → ninguna versión de V1 publicada | curl a los build-id |
| Repos | Cadete: `feat/modo-reparto` 436d959 (02:08 ART) pusheada; main a2ccba5. Brigada main bba1c0a. Lo que haya quedado **sin commitear en la PC** no se ve desde acá | `git ls-remote` / fetch |
| Impresión | BARRA y MINUTA imprimen hoy (11:46–11:49 ART); última impresión antes del corte: 22:37 ART. 0 pendientes/fallidos, 0 alertas | `print_jobs`, `print_server_alerts` (anon) |
| Cierre 02:00, crons S1/R-1/H1/00135, rutas, hitos | **NO VERIFICABLE desde la nube** (sin credencial; RLS/REVOKE bloquean a anon, como corresponde) | — |
| Rutinas cloud | "Verificación mig 106" y "Monitor Pase de Mano" **ciegas desde S1** (42501 en `autodeliver_health` / `handoff_monitor`) | log 106 + prompts de las rutinas |

## 1–2. Modo reparto + diagnóstico etapa 1 (`feat/modo-reparto` → ac3410a)
- Eventos `reparto_*` sin red: antes se perdían (el insert fallaba y nadie reintentaba). Ahora van a una cola local con su hora real y suben en orden. Arnés B13 (sin el arreglo 26/27, con el arreglo 27/27).
- `tools/reparto-analisis.mjs` = diagnóstico etapa 1 y fase MATCHED en una sola herramienta. Primero snap-to-road; OSM solo con evidencia (sin snap, o más de 5 % fuera de calle). Da un veredicto por ruta.
- Los arneses ahora son portables y corren en la nube: 27/27 · 33/33 · 36/36.

## 3. Seguimiento + invitación (`feat/seguimiento-invitacion`)
- **No está en ningún repo lo "acordado"** del paquete. No se construyó para no inventar producto.
- Recorrido del onboarding (equipo, negocio, cadete solo) con la base interceptada: 0 errores de JS. Arreglado: el editor "Completá lo que falta" se veía blanco sobre blanco y no se leía + "Faltan N datos" (onboard v26).

## 5. Vigilancia
- Preparada, **sin aplicar**: Brigada `prep/monitor-servicio-lectura` → `00136_monitor_servicio` (agregados de solo lectura, secreto en Vault, patrón 00124) + rollback.
