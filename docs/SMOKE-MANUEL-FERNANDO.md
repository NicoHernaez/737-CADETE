# Smoke del motor GPS Transistorsoft — guía para Manuel / Fernando

> Objetivo: validar en un teléfono moderno (representativo de los cadetes) que el motor nativo
> Transistorsoft mantiene el GPS vivo **con la pantalla bloqueada**. Hacer fuera de horario operativo.
> El J7 Prime quedó descartado (Android 8.1 al límite + USB roto + crasheaba al abrir).

## 0. Artefactos
- **APK nuevo:** `7tres7-cadete-v79-debug.apk` (Transistorsoft, 17.9 MB)
- **APK rollback:** `7tres7-cadete-PRE-TRANSISTOR-debug.apk` (plugin viejo, 6.2 MB) — por si el nuevo falla
- driver_ids: Manuel `fb3c7d73-ccd3-4b9b-8d07-f2c8ae2334b4` · Fernando `eaed1385-aafe-460e-af37-9a9b98ef5049`

## 1. Instalación
1. Desinstalar **completamente** la app vieja del teléfono.
2. (Recomendado) Reiniciar el teléfono.
3. Instalar `7tres7-cadete-v79-debug.apk`. Play Protect lo bloquea por no venir de Play Store →
   **"Instalar de todas formas"**.
4. **NO abrir todavía** — primero los permisos.

## 2. Permisos (la parte que más rompe — hacerla bien)
Ajustes → Apps → **7Tres7 Cadete / Cadete OK** → Permisos:
- **Ubicación → "Permitir todo el tiempo"** (NO "solo mientras se usa"). En Android 10+ puede que
  primero pida "mientras se usa" y después haya que entrar a Ubicación y subirlo a "Todo el tiempo".
- Activar **"Usar ubicación precisa"**.
- **Notificaciones → permitir.**
- **Batería → "Sin restricciones"** (clave: si está "Optimizada", Android mata el servicio en background).

**Por marca:**
- **Xiaomi / MIUI / HyperOS (caso de Manuel, Android 12):** Ajustes → Apps → Cadete OK →
  **Inicio automático = ON** · Ahorro de batería = **Sin restricciones** · en Recientes, **fijar la app**
  (icono candado) para que no la cierre. Permisos → Ubicación = "Todo el tiempo".
- **Samsung / One UI:** Ajustes → **Mantenimiento del dispositivo → Batería → Límites de uso en
  segundo plano** → asegurar que Cadete OK **NO** esté en "Apps en suspensión" ni "suspensión profunda";
  agregarla a **"Apps que no se pondrán en suspensión"**.

## 3. Abrir y verificar que el motor arrancó
1. Abrir la app → login con el teléfono del cadete (sin PIN).
2. **Tiene que aparecer la notificación fija "Cadete OK activo"** en la barra de estado.
   - **Si aparece** → el foreground service nativo está corriendo. ✅
   - **Si NO aparece** → el servicio no arrancó (revisar permiso de ubicación "Todo el tiempo" + batería).

## 4. Prueba de campo (5-10 min)
1. Con la app abierta y la notif "Cadete OK activo" visible, **bloquear la pantalla** y guardar el teléfono.
2. Caminar / andar en moto unas cuadras 5-10 min (mejor si es un recorrido real).
3. Volver. **Avisar a Claude "terminé smoke"** → valida el trail leyendo `delivery_locations`
   (ver `docs/SMOKE-VALIDATION-QUERY.sql`).

**Criterio de OK:** puntos densos y continuos (hueco entre puntos **≤ 2 min**), accuracy **2-15 m**,
y que **hayan seguido entrando con la pantalla bloqueada** (antes se cortaban 30-40 min). También se puede
ver la moto moviéndose en vivo en el **panel encargado → tab Fleet**.

## 5. Si el APK nuevo FALLA (crashea o no trackea) → ROLLBACK

**Rollback rápido (web, afecta a todos, NO requiere tocar teléfonos):**
```
cd C:\Users\Nico\737-CADETE
git revert 9ca23ec    # revierte el commit de Sprint 5.8 (v79)
git push origin main  # Vercel redeploya la web pre-v79
```
Con esto la web vuelve al estado anterior y los APK viejos (community) vuelven a funcionar como antes.

**Rollback del teléfono (opcional):** desinstalar v79 → instalar `7tres7-cadete-PRE-TRANSISTOR-debug.apk`.
El cadete queda en el estado pre-Transistorsoft.

## 6. Si crashea y querés el log (teléfono con USB que conecte)
```
# en la PC, con el teléfono conectado y USB debugging ON + "Transferencia de archivos":
C:\Android\Sdk\platform-tools\adb.exe devices         # confirmar que ve el device
C:\Android\Sdk\platform-tools\adb.exe logcat -c        # limpiar buffer
# abrir la app en el teléfono (que crashee), después:
C:\Android\Sdk\platform-tools\adb.exe logcat -d > C:\Users\Nico\Downloads\crash-cadete.txt
```
Pasarle `crash-cadete.txt` a Claude (buscar líneas con `AndroidRuntime`, `FATAL`, `transistor`,
`UnsatisfiedLinkError`, `NoClassDefFoundError`).
