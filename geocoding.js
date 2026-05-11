// ============================================================
// geocoding.js — direccion -> {lat, lng} via edge function `geocode`
// ============================================================
// Pipeline: localStorage (L1) -> edge function geocode (L2) -> Nominatim directo (L3)
// La edge function consulta geocode_cache + Google Geocoding + Nominatim server-side.
// Cache localStorage 15 dias para no martillar la edge function en navegacion frecuente.
// Si la edge function falla (offline), cae a Nominatim directo como red de seguridad.
// ============================================================

(function (global) {
  'use strict';

  const CITY_CONTEXT = 'General Pico, La Pampa, Argentina';
  const CACHE_KEY = 'cadete_geocode_cache_v3';  // v3: tras fix direccional (norte/oeste) en edge function
  const CACHE_TTL_MS = 15 * 24 * 60 * 60 * 1000;
  const MIN_INTERVAL_MS = 200;
  const EDGE_TIMEOUT_MS = 8000;

  // Calificadores direccionales de General Pico (y Argentina en general).
  // En GP "Calle 9 N° 237 norte" y "Calle 9 N° 237 oeste" son ubicaciones distintas
  // (indican a qué lado de la avenida de referencia está el número).
  // Google los entiende SI van antes del número ("Calle 9 Oeste 237"), pero los
  // ignora cuando van después ("Calle 9 237 oeste") → pin equivocado silencioso.
  // La edge function ahora reordena pre-Google. Acá conservamos los helpers para
  // detectar y avisar al cadete en la tarjeta de delivery.
  const DIRECTIONAL_RE = /\b(norte|sur|este|oeste)\b/i;

  function hasDirectionalSuffix(addr) {
    return DIRECTIONAL_RE.test(String(addr || ''));
  }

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

  function getSupabaseClient() {
    // `const db` top-level no asigna a window. Probar nombre directo + window.
    try { if (typeof db !== 'undefined' && db && db.functions) return db; } catch (_) {}
    if (global.db && global.db.functions) return global.db;
    if (global.supabaseClient && global.supabaseClient.functions) return global.supabaseClient;
    return null;
  }

  async function callEdgeFunction(address) {
    const client = getSupabaseClient();
    if (!client) throw new Error('supabase client no disponible');
    const ac = new AbortController();
    const timeout = setTimeout(() => ac.abort(), EDGE_TIMEOUT_MS);
    try {
      const { data, error } = await client.functions.invoke('geocode', {
        body: { address, city: CITY_CONTEXT },
      });
      if (error) throw error;
      return data;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function fallbackNominatim(address) {
    let cleaned = address.replace(/,\s*General Pico.*/i, '').replace(/,\s*La Pampa.*/i, '');
    cleaned = cleaned.replace(/\s*entre\s+\d+\s*(bis)?\s*y\s*\d+\s*(bis)?/gi, '');
    cleaned = cleaned.replace(/\s*[eE]\s+\d+\s*(bis)?\s*[yY]\s*\d+\s*(bis)?/gi, '');
    cleaned = cleaned.replace(/\s*(depto|dpto|dto|piso|casa|pb|pa|complejo)\s*.*/gi, '');
    cleaned = cleaned.replace(/\s*[Nn](?:[°ºu](?:mero)?|ro)?\s*/g, ' ');
    cleaned = cleaned.replace(/\s*esq(?:uina)?\s*/gi, ' y ');
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
    if (/^\d/.test(cleaned) && !/^calle/i.test(cleaned)) cleaned = 'Calle ' + cleaned;
    cleaned = cleaned.replace(/^calle\b/i, 'Calle');
    const url = `https://nominatim.openstreetmap.org/search?street=${encodeURIComponent(cleaned)}&city=General+Pico&state=La+Pampa&country=Argentina&format=json&limit=1`;
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data) || !data.length) return null;
    const lat = parseFloat(data[0].lat);
    const lng = parseFloat(data[0].lon);
    if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
    return { lat, lng };
  }

  async function geocodeAddress(address) {
    if (!address || typeof address !== 'string') return null;
    const key = cacheKey(address);
    if (!key) return null;

    // L1: localStorage
    const cache = readCache();
    const hit = cache[key];
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return hit.coords;
    }

    // Rate limit suave entre llamadas (la edge function ya cachea, pero evita saturar)
    const wait = MIN_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastRequestAt = Date.now();

    // L2: edge function (cache server + Google + Nominatim)
    // Devuelve directional_recognized=false cuando la dirección tiene "norte"/"oeste"
    // pero Google no lo reconoció en el formatted_address → pin sospechoso.
    let coords = null;
    try {
      const data = await callEdgeFunction(address);
      if (data && data.found && typeof data.lat === 'number' && typeof data.lng === 'number') {
        coords = { lat: data.lat, lng: data.lng };
        if (data.directional_recognized === false) coords.suspect = true;
      }
    } catch (e) {
      console.warn('[geocoding] edge function fail, fallback nominatim directo:', e?.message || e);
      // L3: Nominatim directo como red de seguridad si la edge no responde
      try {
        const c = await fallbackNominatim(address);
        if (c) {
          coords = c;
          // Nominatim no entiende direccionales argentinos → marcar siempre como sospechoso
          if (hasDirectionalSuffix(address)) coords.suspect = true;
        }
      } catch (e2) {
        console.warn('[geocoding] nominatim directo tambien fallo:', e2?.message || e2);
      }
    }

    // Cachear hit y miss (miss expira antes para reintentar)
    if (coords) {
      cache[key] = { coords, at: Date.now() };
    } else {
      cache[key] = { coords: null, at: Date.now() - (CACHE_TTL_MS - 24 * 60 * 60 * 1000) };
    }
    writeCache(cache);

    return coords;
  }

  global.geocodeAddress = geocodeAddress;
  global.hasDirectionalSuffix = hasDirectionalSuffix;
})(window);
