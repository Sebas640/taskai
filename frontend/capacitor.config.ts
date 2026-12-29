/// <reference types="@capacitor/local-notifications" />
import type { CapacitorConfig } from '@capacitor/cli';

// App de Android: lleva dentro la web compilada (webDir) y la abre en su propio WebView, sin Chrome.
// appId y la llave de firma son permanentes: identifican la app en los móviles donde ya está instalada.
const config: CapacitorConfig = {
  appId: 'io.github.sebas640.taskai',
  appName: 'TaskAI',
  webDir: 'dist/frontend/browser',
  backgroundColor: '#0b0f19',
  // Solo en las pruebas automáticas: permite manejar la app desde fuera (scripts/probar-android.mjs).
  android: { webContentsDebuggingEnabled: process.env['PRUEBAS_ANDROID'] === '1' },
  plugins: {
    SystemBars: { style: 'DARK' },  // iconos claros de la barra de estado sobre el fondo oscuro
    LocalNotifications: { smallIcon: 'ic_stat_taskai', iconColor: '#3b82f6' },
  },
};

export default config;
