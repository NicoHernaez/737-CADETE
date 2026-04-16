// ============================================================
// barrios.js — Zonas de delivery General Pico (plano oficial)
// ============================================================
// Basado en plano municipal A-D12\G-PICO\A-PICO-P (24-AGO-23).
// La cuadrícula está rotada ~42° clockwise respecto al norte.
// Límite clave: Av. de Circunvalación (Centro ↔ barrios).
// Coordenadas calibradas con Google Maps / OpenStreetMap.
// ============================================================

(function (global) {
  'use strict';

  // Plaza San Martín (centro exacto de la ciudad)
  const GP_CENTER = [-35.6571, -63.7573];

  // ── ZONAS DE DELIVERY ─────────────────────────────────────
  // Matching con tabla `delivery_zones` en Supabase:
  //   Centro    → $0 recargo
  //   Zona 1    → $500
  //   Zona 2    → $1.000
  //   Zona 3    → $1.500

  const BARRIOS = [
    // ═══════════════════════════════════════════════════════
    // CENTRO — dentro de la Circunvalación, casco histórico
    // ═══════════════════════════════════════════════════════
    {
      name: 'Centro',
      zone: 'Centro',
      color: '#22c55e',
      polygon: [
        [-35.6500, -63.7640],  // NO — Circunvalación y calle ~129/357
        [-35.6490, -63.7540],  // NE — Circunvalación y calles ~400
        [-35.6530, -63.7480],  // E — hacia vías FFCC
        [-35.6600, -63.7470],  // SE — cruce FFCC
        [-35.6640, -63.7530],  // S — calles 200s
        [-35.6620, -63.7630],  // SO — hacia Ruta 1
        [-35.6560, -63.7660],  // O — sobre calle ~300
      ]
    },

    // ═══════════════════════════════════════════════════════
    // ZONA 1 — barrios pegados al centro (dentro de ~10 cuadras)
    // ═══════════════════════════════════════════════════════
    {
      name: 'B° Norte / Córdoba',
      zone: 'Zona 1',
      color: '#3b82f6',
      polygon: [
        [-35.6430, -63.7700],  // NO lejano
        [-35.6430, -63.7540],  // NE
        [-35.6490, -63.7540],  // Circunvalación NE
        [-35.6500, -63.7640],  // Circunvalación NO
        [-35.6460, -63.7700],  // O
      ]
    },
    {
      name: 'B° Este / FONAVI',
      zone: 'Zona 1',
      color: '#3b82f6',
      polygon: [
        [-35.6490, -63.7540],  // Circunvalación NE
        [-35.6470, -63.7430],  // NE lejano
        [-35.6560, -63.7380],  // E — pasando vías
        [-35.6600, -63.7470],  // Circunvalación SE
        [-35.6530, -63.7480],  // Circunvalación E
      ]
    },
    {
      name: 'B° Sur / Malvinas',
      zone: 'Zona 1',
      color: '#3b82f6',
      polygon: [
        [-35.6600, -63.7470],  // Circunvalación SE
        [-35.6640, -63.7530],  // Circunvalación S
        [-35.6680, -63.7600],  // S — calles 200s
        [-35.6700, -63.7500],  // SE — hacia aeródromo
        [-35.6660, -63.7410],  // E sur
        [-35.6560, -63.7380],  // vías FFCC
      ]
    },
    {
      name: 'B° Oeste / Almafuerte',
      zone: 'Zona 1',
      color: '#3b82f6',
      polygon: [
        [-35.6500, -63.7640],  // Circunvalación NO
        [-35.6560, -63.7660],  // Circunvalación O
        [-35.6620, -63.7630],  // Circunvalación SO
        [-35.6640, -63.7530],  // Circunvalación S
        [-35.6680, -63.7600],  // S
        [-35.6680, -63.7720],  // SO — pasando Ruta 1
        [-35.6560, -63.7750],  // O
        [-35.6460, -63.7700],  // NO
      ]
    },

    // ═══════════════════════════════════════════════════════
    // ZONA 2 — periferia residencial
    // ═══════════════════════════════════════════════════════
    {
      name: 'B° Jardín / Norte',
      zone: 'Zona 2',
      color: '#f59e0b',
      polygon: [
        [-35.6370, -63.7750],
        [-35.6370, -63.7480],
        [-35.6430, -63.7480],
        [-35.6430, -63.7700],
        [-35.6400, -63.7750],
      ]
    },
    {
      name: 'B° Industrial / NE',
      zone: 'Zona 2',
      color: '#f59e0b',
      polygon: [
        [-35.6370, -63.7480],
        [-35.6370, -63.7330],
        [-35.6470, -63.7330],
        [-35.6470, -63.7430],
        [-35.6430, -63.7480],
      ]
    },
    {
      name: 'B° Roca / Este',
      zone: 'Zona 2',
      color: '#f59e0b',
      polygon: [
        [-35.6470, -63.7430],
        [-35.6470, -63.7280],
        [-35.6600, -63.7280],
        [-35.6660, -63.7410],
        [-35.6560, -63.7380],
      ]
    },
    {
      name: 'B° Santa María / SO',
      zone: 'Zona 2',
      color: '#f59e0b',
      polygon: [
        [-35.6680, -63.7720],
        [-35.6680, -63.7600],
        [-35.6700, -63.7500],
        [-35.6750, -63.7500],
        [-35.6750, -63.7780],
        [-35.6700, -63.7780],
      ]
    },
    {
      name: 'B° Bancario / Oeste',
      zone: 'Zona 2',
      color: '#f59e0b',
      polygon: [
        [-35.6460, -63.7700],
        [-35.6560, -63.7750],
        [-35.6680, -63.7720],
        [-35.6700, -63.7780],
        [-35.6560, -63.7850],
        [-35.6400, -63.7850],
        [-35.6400, -63.7750],
      ]
    },

    // ═══════════════════════════════════════════════════════
    // ZONA 3 — afueras, cerca de rutas
    // ═══════════════════════════════════════════════════════
    {
      name: 'Acceso Norte / Ruta 1',
      zone: 'Zona 3',
      color: '#ef4444',
      polygon: [
        [-35.6280, -63.7850],
        [-35.6280, -63.7330],
        [-35.6370, -63.7330],
        [-35.6370, -63.7750],
        [-35.6400, -63.7850],
      ]
    },
    {
      name: 'Ruta 102 / Camino a Santa Rosa',
      zone: 'Zona 3',
      color: '#ef4444',
      polygon: [
        [-35.6700, -63.7780],
        [-35.6750, -63.7780],
        [-35.6750, -63.7500],
        [-35.6850, -63.7500],
        [-35.6850, -63.7900],
        [-35.6700, -63.7900],
      ]
    },
    {
      name: 'Acceso Este / Ruta Prov. M1',
      zone: 'Zona 3',
      color: '#ef4444',
      polygon: [
        [-35.6470, -63.7280],
        [-35.6470, -63.7150],
        [-35.6700, -63.7150],
        [-35.6700, -63.7280],
        [-35.6600, -63.7280],
      ]
    },
    {
      name: 'Aeródromo / Sur',
      zone: 'Zona 3',
      color: '#ef4444',
      polygon: [
        [-35.6660, -63.7410],
        [-35.6700, -63.7500],
        [-35.6750, -63.7500],
        [-35.6850, -63.7500],
        [-35.6850, -63.7150],
        [-35.6700, -63.7150],
        [-35.6700, -63.7280],
        [-35.6600, -63.7280],
      ]
    },
  ];

  // ── API ────────────────────────────────────────────────────

  function addBarriosToMap(map, opts = {}) {
    if (!map || !window.L) return [];
    const showLabels = opts.showLabels !== false;
    const opacity = opts.opacity || 0.12;
    const layers = [];

    BARRIOS.forEach(b => {
      const poly = L.polygon(b.polygon, {
        color: b.color,
        weight: 1.5,
        fillColor: b.color,
        fillOpacity: opacity,
        dashArray: b.zone === 'Centro' ? null : '4 4'
      }).addTo(map);

      if (showLabels) {
        poly.bindTooltip(b.name, {
          permanent: true,
          direction: 'center',
          className: 'barrio-label'
        });
      }
      poly.bindPopup(`<div style="color:#111;font-size:12px"><b>${b.name}</b><br>${b.zone}<br><small>Click para ver pedidos de esta zona</small></div>`);
      layers.push({ layer: poly, barrio: b });
    });

    // Leyenda
    if (opts.showLegend !== false) {
      const legend = L.control({ position: 'bottomleft' });
      legend.onAdd = function () {
        const div = L.DomUtil.create('div', '');
        div.style.cssText = 'background:rgba(0,0,0,0.75);padding:6px 10px;border-radius:6px;font-size:11px;color:#e2e8f0;line-height:1.6;backdrop-filter:blur(6px)';
        div.innerHTML = [
          { c: '#22c55e', l: 'Centro — $0' },
          { c: '#3b82f6', l: 'Zona 1 — +$500' },
          { c: '#f59e0b', l: 'Zona 2 — +$1.000' },
          { c: '#ef4444', l: 'Zona 3 — +$1.500' },
        ].map(z => `<div><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${z.c};margin-right:5px"></span>${z.l}</div>`).join('');
        return div;
      };
      legend.addTo(map);
    }

    return layers;
  }

  function getBarrioForPoint(lat, lng) {
    if (!lat || !lng) return null;
    for (const b of BARRIOS) {
      if (_pointInPolygon([lat, lng], b.polygon)) return b;
    }
    return null;
  }

  function getZoneForPoint(lat, lng) {
    const b = getBarrioForPoint(lat, lng);
    return b ? b.zone : 'Zona 3'; // fuera de todo → zona más lejana
  }

  function _pointInPolygon(point, polygon) {
    const [y, x] = point;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [yi, xi] = polygon[i];
      const [yj, xj] = polygon[j];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  global.BarriosModule = { BARRIOS, addBarriosToMap, getBarrioForPoint, getZoneForPoint, GP_CENTER };
})(window);
