import type { CapacitorConfig } from '@capacitor/cli';
import { readFileSync } from 'fs';
import { join } from 'path';

// v206: la versión del shell sale del MANIFIESTO (version.json → apk.actual, = versionName de build.gradle; lo verifica
// test-harness-manifiesto.mjs). Viaja en el User-Agent → la web sabe qué APK corre (version-check.js) sin plugin nuevo.
const MANIFIESTO = JSON.parse(readFileSync(join(__dirname, 'version.json'), 'utf8'));

const config: CapacitorConfig = {
  // 2-sep-2026 (laudo Nico): UNA sola marca, "Cadete OK"; 7Tres7 es el negocio adentro. El appId NO cambia
  // (la flota actualiza encima del APK v1.1 sin perder nada).
  appId: 'com.sietetres7.cadete',
  appName: 'Cadete OK',
  webDir: 'www',
  server: {
    // Sprint 5: el APK carga la web EN VIVO de Vercel. Así los cambios del frontend
    // se auto-deployan sin re-distribuir el APK; solo se rebuildea el APK cuando
    // cambia algo NATIVO (plugins/permisos). El bridge de Capacitor (window.Capacitor
    // + plugins) igual se inyecta en la página remota.
    url: 'https://737-cadete.vercel.app',
    androidScheme: 'https',
    cleartext: false,
    // Red de seguridad: si la web en vivo no carga (sin internet en la primera
    // apertura, antes de que el Service Worker cachee la shell), en vez de quedar
    // en pantalla en blanco ("no me deja entrar") el WebView carga esta página
    // local bundleada con un mensaje claro + botón Reintentar.
    errorPath: 'error.html'
  },
  plugins: {
    Geolocation: {
      // Request background location permission on Android
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_delivery',
      iconColor: '#dc2626'
    }
  },
  android: {
    backgroundColor: '#0a0a0f',
    appendUserAgent: 'CadeteOKAPK/' + MANIFIESTO.apk.actual,
    allowMixedContent: true,
    // Keep screen awake while app is open (helps GPS)
    keepScreenOn: true
  }
};

export default config;
