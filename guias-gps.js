// ============================================================
// guias-gps.js — detección REAL del equipo + guías de permisos por marca
// ============================================================
// Nace del caso Fernando (8-ago-2026): Chrome moderno REDUCE el user-agent
// (modelo = "K") → la detección por UA fallaba → el onboarding le mostraba la
// tarjeta GENÉRICA hardcodeada en vez de guiarlo por SU equipo. Este módulo:
//   1. detect(): saca el modelo REAL vía User-Agent Client Hints
//      (navigator.userAgentData.getHighEntropyValues — funciona en Chrome/WebView
//      Android modernos) con fallback al UA viejo. Devuelve marca + modelo +
//      versión de Android.
//   2. GUIDES: pasos EXACTOS por marca (menús reales en español, investigados
//      8-ago con 4 agentes: Samsung One UI / Motorola My UX / Xiaomi MIUI-HyperOS
//      / TCL-ZTE-otros) para que el GPS de la app NUNCA muera en segundo plano.
// Lo consumen onboard.html (enlace de alta) y el wizard de index.html.
// Cada step: { id, t: título, d: camino de menú, v11: nota Android ≤11,
//              warn: aviso, check: 'loc' si es verificable por Permissions API }
// ============================================================
(function (global) {
  'use strict';

  var UA = navigator.userAgent || '';

  function brandOf(model, ua) {
    var s = ((model || '') + ' ' + (ua || UA)).toLowerCase();
    if (/xiaomi|redmi|poco|miui|hyperos|\bmi \d|\b2201\d|\b2207\d/.test(s)) return 'xiaomi';
    if (/samsung|sm-[a-z]\d/.test(s)) return 'samsung';
    if (/motorola|moto ?[ge]|xt\d{4}/.test(s)) return 'motorola';
    if (/tcl|hisense|zte|alcatel|infinix|tecno|t\d{3}[a-z]\b/.test(s)) return 'tcl';
    return 'generico';
  }

  // Detección con Client Hints: el UA moderno miente ("Android 10; K") pero los
  // high-entropy hints devuelven el modelo real (ej. "SM-A035M") y la versión real.
  async function detect() {
    var m = UA.match(/Android [\d.]+;\s*([^;)]+?)(?:\s+Build\/|\))/);
    var model = m ? m[1].trim() : null;
    var av = UA.match(/Android (\d+)/);
    var androidV = av ? parseInt(av[1], 10) : null;
    var source = 'ua';
    try {
      if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
        var h = await navigator.userAgentData.getHighEntropyValues(['model', 'platformVersion']);
        if (h.model && h.model !== 'K' && h.model.trim()) { model = h.model.trim(); source = 'hints'; }
        var pv = parseInt(String(h.platformVersion || '').split('.')[0], 10);
        if (pv && pv > 0) androidV = pv; // el UA reducido siempre dice "10"; el hint es el real
      }
    } catch (_) { /* hints no disponibles → queda el UA */ }
    if (model === 'K') model = null; // UA reducido sin hints = modelo desconocido
    return { model: model, androidV: androidV, brand: brandOf(model), source: source };
  }

  var APP = 'Cadete OK';

  var GUIDES = {
    samsung: {
      label: 'Samsung (Galaxy A/J/M — One UI)',
      steps: [
        { id: 'loc', check: 'loc', t: 'Ubicación: "Permitir siempre" + exacta',
          d: 'Ajustes → Ubicación → Permisos de aplicación → ' + APP + ' → elegí "Permitir siempre" y prendé "Usar ubicación exacta".',
          v11: 'En Android 11 no existe la llave "exacta": solo elegí "Permitir siempre".' },
        { id: 'bat', t: 'Batería: "Sin restricciones"',
          d: 'Ajustes → Aplicaciones → ' + APP + ' → Batería → marcá "Sin restricciones".',
          v11: 'En Android 11: prendé "Permitir actividad en segundo plano", después "Optimizar uso de batería" → arriba elegí "Todo" → buscá ' + APP + ' y APAGÁ su llave.' },
        { id: 'susp', t: 'Sacarla de la suspensión (el paso clave en Samsung)',
          d: 'Ajustes → Batería y cuidado del dispositivo → Batería → "Límites de uso en segundo plano": (1) apagá "Suspender aplicaciones sin uso" · (2) entrá a "Aplicaciones en suspensión" y "en suspensión profunda" y si está ' + APP + ' sacala (⋮ → Eliminar) · (3) entrá a "Aplicaciones que nunca se suspenden" → + → agregá ' + APP + '.',
          v11: 'En Android 11 el menú se llama "Administración de energía de aplicaciones" (mismas listas adentro).' },
        { id: 'auto', t: 'Frenar la optimización automática',
          d: 'Ajustes → Batería y cuidado del dispositivo → ⋮ (arriba a la derecha) → Automatización → apagá "Reinicio automático" (o ponelo a una hora en que no repartas). Y en Ajustes → Batería → Más ajustes de batería → apagá "Batería adaptable".' },
        { id: 'datos', t: 'Datos en segundo plano (para subir el GPS en la calle)',
          d: 'Ajustes → Aplicaciones → ' + APP + ' → Datos móviles → prendé "Permitir uso de datos en segundo plano" y "Permitir uso de datos con Ahorro de datos activado".' },
        { id: 'perm', t: 'Que Android no le saque los permisos solo',
          d: 'Ajustes → Aplicaciones → ' + APP + ' → Permisos → abajo de todo apagá "Pausar actividad de la aplicación si no se usa" (puede decir "Eliminar permisos si no se usa").' }
      ],
      quirks: [
        'NUNCA cierres la app deslizándola en Recientes: eso mata el GPS. En Recientes tocá el ícono de la app → "Mantener abierta".',
        'Samsung vuelve a meter la app en "suspensión profunda" sola después de unos días — por eso el paso de "nunca se suspenden" es obligatorio, no opcional.',
        'Con "Ahorro de energía" prendido el GPS continuo se corta: repartí con el ahorro APAGADO.'
      ]
    },
    xiaomi: {
      label: 'Xiaomi / Redmi / POCO (MIUI · HyperOS)',
      steps: [
        { id: 'loc', check: 'loc', t: 'Ubicación: "Permitir siempre" + precisa',
          d: 'Ajustes → Aplicaciones → Administrar aplicaciones → ' + APP + ' → Permisos de la aplicación → Ubicación → "Permitir siempre" + "Usar ubicación precisa".' },
        { id: 'autostart', t: 'Inicio automático (obligatorio en Xiaomi)',
          d: 'En esa misma ficha de ' + APP + ', arriba en Permisos, prendé la llave "Inicio automático". (También está en la app Seguridad → Permisos → Inicio automático.)' },
        { id: 'bat', t: 'Ahorro de batería: "Sin restricciones"',
          d: 'Misma ficha de ' + APP + ' → "Ahorro de batería" → elegí "Sin restricciones". Y en Ajustes → Batería, apagá el "Ahorrador de batería" mientras trabajás.' },
        { id: 'candado', t: 'EL CANDADO en Recientes (el más importante)',
          d: 'Abrí las apps recientes → mantené apretada la tarjeta de ' + APP + ' → tocá el CANDADO 🔒. Tiene que quedar el candadito en la esquina. Sin esto, la "escobita" de limpiar memoria la mata aunque todo lo demás esté bien.' },
        { id: 'datos', t: 'Datos en segundo plano',
          d: 'Misma ficha de ' + APP + ' → "Restringir uso de datos" → dejá tildados Wi-Fi Y Datos móviles. En HyperOS además: Ajustes → Protección de privacidad → Permisos especiales → "Datos móviles ilimitados" → prendela para ' + APP + '.' },
        { id: 'boost', t: 'Que la limpieza automática no la toque',
          d: 'App "Seguridad" → Aumentar velocidad (Boost) → ⚙ → apagá "Limpiar memoria automáticamente" / verificá que ' + APP + ' figure protegida. NO toques "Optimización MIUI" en opciones de desarrollador (dejala prendida).' }
      ],
      quirks: [
        'En Xiaomi los pasos son un COMBO: si falta UNO solo (sobre todo el candado o el inicio automático), la app muere igual.',
        'Cuando tocás la escobita/rayo de limpiar RAM, MIUI mata todo lo que no tenga candado.',
        'Después de una actualización de MIUI/HyperOS los toggles a veces se resetean solos: re-chequeá inicio automático, batería y candado.'
      ]
    },
    motorola: {
      label: 'Motorola (Moto G/E)',
      steps: [
        { id: 'loc', check: 'loc', t: 'Ubicación: "Permitir siempre" + exacta',
          d: 'Ajustes → Ubicación → "Permisos de ubicación de apps" → ' + APP + ' → "Permitir siempre" (puede decir "Permitir todo el tiempo") + prendé "Utilizar ubicación exacta".',
          v11: 'En Android 11 dice "Acceso de apps a la ubicación" y no existe la llave "exacta".' },
        { id: 'bat', t: 'Batería: "Sin restricciones"',
          d: 'Ajustes → Aplicaciones → Ver todas las apps → ' + APP + ' → "Uso de batería de la aplicación" → "Sin restricciones".',
          v11: 'En Android 11: ficha de la app → Avanzado → Batería → "Optimización de batería" → arriba "Todas las apps" → ' + APP + ' → "No optimizar".' },
        { id: 'adapt', t: 'Apagar la batería adaptativa',
          d: 'Ajustes → Batería → "Batería adaptativa" (o "adaptable") → apagala. Y asegurate de repartir con "Ahorro de batería" APAGADO (al prenderse corta el GPS en segundo plano).' },
        { id: 'datos', t: 'Datos en segundo plano',
          d: 'Ajustes → Aplicaciones → ' + APP + ' → "Datos móviles y Wi-Fi" → "Datos en segundo plano" prendido. Si usás Ahorro de datos: Redes e Internet → Ahorro de datos → "Datos móviles ilimitados" → prendé ' + APP + '.' },
        { id: 'perm', t: 'Que Android no le saque los permisos solo',
          d: 'Ajustes → Aplicaciones → ' + APP + ' → apagá "Pausar la actividad de la app si no se usa" (en Android 11: "Quitar permisos si no se usa la app"). Y no la cierres deslizándola de Recientes.' }
      ],
      quirks: [
        'La batería adaptativa "aprende" a frenar apps poco usadas — apagarla es clave los primeros días.',
        'Con Ahorro de batería prendido (se activa solo al 15%) Android corta la ubicación de TODAS las apps.'
      ]
    },
    tcl: {
      label: 'TCL / ZTE / Alcatel / otros',
      steps: [
        { id: 'loc', check: 'loc', t: 'Ubicación: "Permitir siempre" + precisa',
          d: 'Ajustes → Aplicaciones → Ver todas → ' + APP + ' → Permisos → Ubicación → "Permitir siempre" + "Usar ubicación precisa".',
          v11: 'En Android 11 la llave de precisión puede no aparecer: alcanza con "Permitir siempre".' },
        { id: 'bat', t: 'Batería: "Sin restricciones"',
          d: 'Ajustes → Aplicaciones → ' + APP + ' → Batería → "Sin restricciones".',
          v11: 'En Android 11 (TCL serie 20 / ZTE viejos): Ajustes → Batería → "Optimización de batería" → Todas las aplicaciones → ' + APP + ' → "No optimizar".' },
        { id: 'smartstart', t: 'Smart Manager: inicio automático (TCL)',
          d: 'Ajustes → Smart Manager (o "Administrador inteligente") → Inicio automático → apagá "Administrar automáticamente" y dejá ' + APP + ' PERMITIDA en la lista.' },
        { id: 'smartbat', t: 'Smart Manager: apagar sus ahorros (TCL)',
          d: 'Ajustes → Smart Manager → Batería → apagá "Ahorro normal" y "Súper ahorro"; en "Detalle de batería" apagá "Ahorro de batería" y "Administrador de batería". NUNCA toques "OPTIMIZAR"/limpiar mientras repartís. En ZTE/Hisense: apagá los modos de ahorro y, si existe "Apps protegidas", marcá ' + APP + ' como protegida.' },
        { id: 'datos', t: 'Datos en segundo plano',
          d: 'Ajustes → Aplicaciones → ' + APP + ' → Datos móviles y Wi-Fi → prendé "Datos en segundo plano" y "Uso de datos sin restricciones". Con Ahorro de datos activo, agregá la app a las exceptuadas.' },
        { id: 'perm', t: 'Que no le saque los permisos solo',
          d: 'Ficha de ' + APP + ' → apagá "Pausar la actividad de la app si no se usa" (en Android 11: "Quitar permisos si no se usa la app"). En Recientes, tocá el candadito sobre la app para bloquearla contra la limpieza.' }
      ],
      quirks: [
        'El Smart Manager de TCL es lo que más apps mata: aunque la batería esté "sin restricciones", si no apagás su "Administrar automáticamente" y sus modos de ahorro, la app muere a los minutos de apagar la pantalla.',
        '⚠️ En estas marcas la app NO puede abrir la pantalla justa sola (pasó con un TCL real) — todo se hace a mano; avisale al encargado cuando termines.',
        'Con poca batería estos equipos prenden el ahorro SOLOS y el GPS se corta: desactivá el "ahorro automático a X%" en Ajustes → Batería.'
      ]
    },
    generico: {
      label: 'Otro equipo Android',
      steps: [
        { id: 'loc', check: 'loc', t: 'Ubicación: "Permitir siempre" + precisa',
          d: 'Ajustes → Aplicaciones → ' + APP + ' → Permisos → Ubicación → "Permitir siempre" + "Usar ubicación precisa".' },
        { id: 'bat', t: 'Batería: "Sin restricciones" / "No optimizar"',
          d: 'Ajustes → Aplicaciones → ' + APP + ' → Batería → "Sin restricciones" (o "No optimizar").' },
        { id: 'datos', t: 'Datos en segundo plano',
          d: 'Ficha de ' + APP + ' → Datos móviles → "Datos en segundo plano" prendido.' },
        { id: 'perm', t: 'Que no le saque los permisos solo',
          d: 'Ficha de ' + APP + ' → apagá "Pausar actividad si no se usa". No cierres la app de Recientes.' }
      ],
      quirks: [
        'Si tu equipo tiene un "administrador/limpiador" propio, agregá la app a su lista blanca.',
        'Decile al encargado qué modelo es tu teléfono: sumamos la guía específica.'
      ]
    }
  };

  global.CADETE_GPS = { detect: detect, brandOf: brandOf, GUIDES: GUIDES, APP: APP };
})(window);
