// ============================================================
// barrios.js — Barrios de General Pico para overlay en mapa
// ============================================================
// Polígonos aproximados. Se pueden refinar desde Admin en el futuro.
// Cada barrio tiene: name, zone (delivery_zone), polygon (LatLng[]).
//
// Las zonas de delivery coinciden con las de delivery_zones en Supabase:
//   Centro → surcharge $0
//   Zona 1 → surcharge $500
//   Zona 2 → surcharge $1000
//   Zona 3 → surcharge $1500
// ============================================================

(function (global) {
  'use strict';

  // General Pico: centro aprox -35.6566, -63.7568
  // Cuadrícula de la ciudad: calles numeradas N-S (1-50), avenidas E-W
  // El centro es ~calle 5-15, entre av San Martín y av Spinetto

  const BARRIOS = [
    // ── CENTRO ──────────────────────────────────
    {
      name: 'Centro',
      zone: 'Centro',
      color: '#22c55e',
      polygon: [
        [-35.6490, -63.7650],
        [-35.6490, -63.7490],
        [-35.6640, -63.7490],
        [-35.6640, -63.7650]
      ]
    },
    // ── ZONA 1 (inmediato al centro) ────────────
    {
      name: 'Norte',
      zone: 'Zona 1',
      color: '#3b82f6',
      polygon: [
        [-35.6400, -63.7700],
        [-35.6400, -63.7440],
        [-35.6490, -63.7440],
        [-35.6490, -63.7700]
      ]
    },
    {
      name: 'Sur',
      zone: 'Zona 1',
      color: '#3b82f6',
      polygon: [
        [-35.6640, -63.7700],
        [-35.6640, -63.7440],
        [-35.6730, -63.7440],
        [-35.6730, -63.7700]
      ]
    },
    {
      name: 'Este',
      zone: 'Zona 1',
      color: '#3b82f6',
      polygon: [
        [-35.6490, -63.7490],
        [-35.6490, -63.7370],
        [-35.6640, -63.7370],
        [-35.6640, -63.7490]
      ]
    },
    {
      name: 'Oeste',
      zone: 'Zona 1',
      color: '#3b82f6',
      polygon: [
        [-35.6490, -63.7770],
        [-35.6490, -63.7650],
        [-35.6640, -63.7650],
        [-35.6640, -63.7770]
      ]
    },
    // ── ZONA 2 (periferia cercana) ──────────────
    {
      name: 'Noroeste',
      zone: 'Zona 2',
      color: '#f59e0b',
      polygon: [
        [-35.6320, -63.7820],
        [-35.6320, -63.7700],
        [-35.6490, -63.7700],
        [-35.6490, -63.7820]
      ]
    },
    {
      name: 'Noreste',
      zone: 'Zona 2',
      color: '#f59e0b',
      polygon: [
        [-35.6320, -63.7440],
        [-35.6320, -63.7300],
        [-35.6490, -63.7300],
        [-35.6490, -63.7440]
      ]
    },
    {
      name: 'Suroeste',
      zone: 'Zona 2',
      color: '#f59e0b',
      polygon: [
        [-35.6730, -63.7820],
        [-35.6730, -63.7700],
        [-35.6640, -63.7700],
        [-35.6640, -63.7820]
      ]
    },
    {
      name: 'Sureste',
      zone: 'Zona 2',
      color: '#f59e0b',
      polygon: [
        [-35.6640, -63.7370],
        [-35.6640, -63.7300],
        [-35.6730, -63.7300],
        [-35.6730, -63.7370]
      ]
    },
    // ── ZONA 3 (más lejos) ──────────────────────
    {
      name: 'Ruta 1 Norte',
      zone: 'Zona 3',
      color: '#ef4444',
      polygon: [
        [-35.6220, -63.7900],
        [-35.6220, -63.7200],
        [-35.6320, -63.7200],
        [-35.6320, -63.7900]
      ]
    },
    {
      name: 'Ruta 35 Sur',
      zone: 'Zona 3',
      color: '#ef4444',
      polygon: [
        [-35.6730, -63.7900],
        [-35.6730, -63.7200],
        [-35.6850, -63.7200],
        [-35.6850, -63.7900]
      ]
    }
  ];

  // Agrega polígonos a un mapa Leaflet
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
        dashArray: '4 4'
      }).addTo(map);

      poly.bindTooltip(b.name, {
        permanent: showLabels,
        direction: 'center',
        className: 'barrio-label'
      });
      poly.bindPopup(`<div style="color:#111;font-size:12px"><b>${b.name}</b><br>${b.zone}</div>`);
      layers.push(poly);
    });

    return layers;
  }

  // Dado un punto lat/lng, retorna el barrio
  function getBarrioForPoint(lat, lng) {
    if (!lat || !lng) return null;
    for (const b of BARRIOS) {
      if (_pointInPolygon([lat, lng], b.polygon)) return b;
    }
    return null;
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

  global.BarriosModule = { BARRIOS, addBarriosToMap, getBarrioForPoint };
})(window);
