import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sietetres7.cadete',
  appName: '7Tres7 Cadete',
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
      iconColor: '#3b82f6'
    }
  },
  android: {
    backgroundColor: '#0a0a0f',
    allowMixedContent: true,
    // Keep screen awake while app is open (helps GPS)
    keepScreenOn: true
  }
};

export default config;
