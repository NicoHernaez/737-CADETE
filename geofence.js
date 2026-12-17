// ============================================================
// geofence.js — GeofenceService para app cadete
// ============================================================
// Concepto enter+exit con HISTÉRESIS: cuando el cadete entra al radio
// de 50m de la dirección → banner + vibración. Cuando SALE del radio
// de 150m (más amplio que el de entrada) después de estar adentro
// >= MIN_INSIDE_SEC → auto-confirm ENTREGADO.
//
// Por qué histéresis (50 enter / 150 exit): en zona urbana densa el
// cadete puede cruzar la calle de la moto al portal y volver, y el
// GPS oscila ±10-30m. Sin histéresis, ese ruido genera entrar/salir
// ping-pong y dispara entregado falso. Con 50/150, una vez adentro
// queda adentro hasta que se aleje claramente.
//
// iOS/Safari: watchPosition se pausa en background. Mientras la
// pantalla esté encendida con la app visible (caso típico durante una
// entrega) funciona. Si el GPS no arranca, el botón manual de
// Entregado sigue disponible — el geofence es asistencia, no requisito.
// ============================================================

(function (global) {
  'use strict';

  const GEOFENCE_ENTER_M = 50;        // radio para detectar llegada
  const GEOFENCE_EXIT_M = 150;        // radio para confirmar partida (histéresis)
  const MIN_INSIDE_SEC = 30;          // debe estar >=30s adentro antes de que el EXIT confirme
  const LOCATION_SAVE_INTERVAL_MS = 15000;  // no guardar más seguido que cada 15s

  function haversine(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2
            + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  class GeofenceService {
    constructor(opts = {}) {
      this.db = opts.db || null;
      this.getDriverId = opts.getDriverId || (() => null);
      this.getActiveOrderIds = opts.getActiveOrderIds || (() => []);

      this.watchId = null;
      this.targetLat = null;
      this.targetLng = null;
      this.orderId = null;
      this.insideGeofence = false;
      this.enteredAt = null;
      this.onDelivered = null;
      this.lastSavedAt = 0;
      this.lastPosition = null;
    }

    isSupported() { return 'geolocation' in navigator; }

    start(targetLat, targetLng, orderId, onDeliveredCallback) {
      this.stop();
      if (!this.isSupported()) {
        console.warn('[geofence] Geolocation no soportado');
        return false;
      }
      this.targetLat = targetLat;
      this.targetLng = targetLng;
      this.orderId = orderId;
      this.onDelivered = onDeliveredCallback || null;
      this.insideGeofence = false;
      this.enteredAt = null;

      try {
        this.watchId = navigator.geolocation.watchPosition(
          pos => this._onPosition(pos),
          err => {
            console.warn('[geofence] GPS error', err && err.message);
            document.dispatchEvent(new CustomEvent('geofence:error', { detail: { code: err && err.code } }));
          },
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
        );
        return true;
      } catch (e) {
        console.error('[geofence] watchPosition failed', e);
        return false;
      }
    }

    stop() {
      if (this.watchId !== null) {
        try { navigator.geolocation.clearWatch(this.watchId); } catch (_) {}
      }
      this.watchId = null;
      this.targetLat = null;
      this.targetLng = null;
      this.orderId = null;
      this.insideGeofence = false;
      this.enteredAt = null;
      this.onDelivered = null;
    }

    isActive() { return this.watchId !== null; }

    getLastDistance() {
      if (!this.lastPosition || this.targetLat == null) return null;
      return haversine(this.lastPosition.lat, this.lastPosition.lng, this.targetLat, this.targetLng);
    }

    _onPosition(pos) {
      const { latitude, longitude, accuracy, speed, heading } = pos.coords;
      this.lastPosition = { lat: latitude, lng: longitude, accuracy: accuracy ?? null, at: Date.now() };

      const distance = haversine(latitude, longitude, this.targetLat, this.targetLng);
      this._throttledSaveLocation(latitude, longitude, accuracy, speed, heading, pos.timestamp);

      const wasInside = this.insideGeofence;
      // Histéresis con tolerancia por accuracy del GPS:
      //  - si estoy AFUERA, entro cuando distance <= 50m + accuracyBuffer
      //  - si estoy ADENTRO, salgo solo cuando distance > 150m + accuracyBuffer
      // Esto evita el ping-pong por ruido de GPS o por cruzar la calle.
      const accuracyBuffer = Math.min(accuracy || 0, 30);
      const isInside = wasInside
        ? distance <= (GEOFENCE_EXIT_M + accuracyBuffer)
        : distance <= (GEOFENCE_ENTER_M + accuracyBuffer);

      document.dispatchEvent(new CustomEvent('geofence:tick', {
        detail: { distance: Math.round(distance), inside: isInside, accuracy }
      }));

      if (!wasInside && isInside) {
        this.insideGeofence = true;
        this.enteredAt = Date.now();
        if (navigator.vibrate) { try { navigator.vibrate([180, 80, 180]); } catch (_) {} }
        document.dispatchEvent(new CustomEvent('geofence:enter', {
          detail: { distance: Math.round(distance), orderId: this.orderId }
        }));
      } else if (wasInside && !isInside) {
        const timeInsideSec = (Date.now() - (this.enteredAt || Date.now())) / 1000;
        if (timeInsideSec >= MIN_INSIDE_SEC) {
          this.insideGeofence = false;
          const cb = this.onDelivered;
          const oid = this.orderId;
          document.dispatchEvent(new CustomEvent('geofence:exit-delivered', {
            detail: { orderId: oid, timeInsideSec }
          }));
          this.stop();
          if (cb) { try { cb(oid); } catch (e) { console.error('[geofence] onDelivered cb error', e); } }
        } else {
          // GPS drift / pasó por la puerta sin parar — reset sin confirmar
          this.insideGeofence = false;
          this.enteredAt = null;
          document.dispatchEvent(new CustomEvent('geofence:exit-drift', {
            detail: { timeInsideSec }
          }));
        }
      }
    }

    async _throttledSaveLocation(lat, lng, accuracy, speed, heading, fixTsMs) {
      const now = Date.now();
      // v202 Modo Reparto: en el APK el servicio nativo YA postea cada fix; re-postearlo acá (llega por el listener
      // nativo `location`) duplicaba ~1 de cada 3 puntos con recorded_at nulo. Solo se apaga para pilotos (skipPersist).
      if (typeof this.skipPersist === 'function' && this.skipPersist()) return;
      if (now - this.lastSavedAt < LOCATION_SAVE_INTERVAL_MS) return;
      this.lastSavedAt = now;
      if (!this.db) return;
      const driverId = this.getDriverId();
      if (!driverId) return;
      // 8-ago: recorded_at = hora REAL del fix (pos.timestamp). Si el navegador
      // suspende los callbacks y los suelta en ráfaga, el motor de auto-entrega
      // evalúa igual con los tiempos reales (created_at = hora de subida).
      const recordedAt = (typeof fixTsMs === 'number' && fixTsMs > 0 && fixTsMs <= now + 120000)
        ? new Date(fixTsMs).toISOString() : null;
      try {
        const activeOrderIds = this.getActiveOrderIds();
        await this.db.from('delivery_locations').insert({
          driver_id: driverId,
          latitude: lat,
          longitude: lng,
          accuracy: accuracy ?? null,
          speed: speed ?? null,
          heading: heading ?? null,
          battery_level: null,
          recorded_at: recordedAt,
          active_order_ids: activeOrderIds.length ? activeOrderIds : null
        });
        // Best-effort: update staff.last_location_*
        await this.db.from('staff')
          .update({
            last_location_lat: lat,
            last_location_lng: lng,
            last_location_at: new Date().toISOString()
          })
          .eq('id', driverId);
      } catch (e) {
        // No bloqueamos el geofence por error de persistencia
        console.warn('[geofence] save location failed', e && e.message);
      }
    }
  }

  global.GeofenceService = GeofenceService;
  global.__geofenceHaversine = haversine; // expuesto para tests manuales
})(window);
