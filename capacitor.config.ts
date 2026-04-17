import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sietetres7.cadete',
  appName: '7Tres7 Cadete',
  webDir: 'www',
  server: {
    // In production: serve from local files (offline capable)
    // For dev: can point to Vercel URL
    androidScheme: 'https'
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
