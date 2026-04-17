// ============================================================
// geocoding.js — dirección → {lat, lng} via Nominatim (OpenStreetMap)
// ============================================================
// Gratis, sin API key. Políticas de uso: max 1 req/seg + User-Agent.
// Cache localStorage 15 días para no martillar el servicio.
// Si Nominatim no encuentra una dirección de General Pico, el
// geofence simplemente no arranca y el cadete usa el botón manual.
// ============================================================

(function (global) {
  'use strict';

  const CITY_CONTEXT = 'General Pico, La Pampa, Argentina';
  const CACHE_KEY = 'cadete_geocode_cache_v1';
  const CACHE_TTL_MS = 15 * 24 * 60 * 60 * 1000; // 15 días
  const MIN_INTERVAL_MS = 1100; // respetar rate limit de Nominatim

  let lastRequestAt = 0;

  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); }
    catch (_) { return {}; }
  }
  function writeCache(cache) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); }
    catch (_) {}
  }
  function cacheKey(address) {
    return String(address || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  async function geocodeAddress(address) {
    if (!address || typeof address !== 'string') return null;
    const key = cacheKey(address);
    if (!key) return null;

    // 1) Cache hit
    const cache = readCache();
    const hit = cache[key];
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return hit.coords;
    }

    // 2) Rate limit
    const wait = MIN_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastRequestAt = Date.now();

    // 3) Nominatim structured query (funciona mejor para calles numeradas de GP)
    let cleaned = address.replace(/,\s*General Pico.*/i, '').replace(/,\s*La Pampa.*/i, '');
    // Strip "entre X y Z", apartment info, observations
    cleaned = cleaned.replace(/\s*entre\s+\d+\s*(bis)?\s*y\s*\d+\s*(bis)?/gi, '');
    cleaned = cleaned.replace(/\s*[eE]\s+\d+\s*(bis)?\s*[yY]\s*\d+\s*(bis)?/gi, ''); // "E 2 Y 102"
    cleaned = cleaned.replace(/\s*(depto|dpto|dto|piso|casa|pb|pa|complejo)\s*.*/gi, '');
    // Normalize number indicators: "n 59", "N°59", "nro 59", "Numero 59" → just space
    cleaned = cleaned.replace(/\s*[Nn](?:[°ºu](?:mero)?|ro)?\s*/g, ' ');
    // Normalize "esq" / "esquina" → just space (Nominatim finds intersections without it)
    cleaned = cleaned.replace(/\s*esq(?:uina)?\s*/gi, ' y ');
    // Collapse spaces
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
    // GP streets are numbered: ensure "Calle" prefix for Nominatim
    if (/^\d/.test(cleaned) && !/^calle/i.test(cleaned)) cleaned = 'Calle ' + cleaned;
    // "Calle" prefix for "calle" lowercase (Nominatim likes capitalized)
    cleaned = cleaned.replace(/^calle\b/i, 'Calle');
    const url = `https://nominatim.openstreetmap.org/search?street=${encodeURIComponent(cleaned)}&city=General+Pico&state=La+Pampa&country=Argentina&format=json&limit=1`;
    try {
      const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
      if (!res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data) || !data.length) {
        // Cachear el miss también, pero por menos tiempo (1 día)
        cache[key] = { coords: null, at: Date.now() - (CACHE_TTL_MS - 24 * 60 * 60 * 1000) };
        writeCache(cache);
        return null;
      }
      const coords = {
        lat: parseFloat(data[0].lat),
        lng: parseFloat(data[0].lon)
      };
      if (Number.isNaN(coords.lat) || Number.isNaN(coords.lng)) return null;
      cache[key] = { coords, at: Date.now() };
      writeCache(cache);
      return coords;
    } catch (e) {
      console.warn('[geocoding] fetch failed', e && e.message);
      return null;
    }
  }

  global.geocodeAddress = geocodeAddress;
})(window);
