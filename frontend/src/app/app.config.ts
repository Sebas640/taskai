import { ApplicationConfig, provideZonelessChangeDetection, isDevMode } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { authInterceptor } from './interceptors/auth.interceptor';
import { esAppNativa } from './services/app-nativa';
import { slowServerInterceptor } from './interceptors/slow-server.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor, slowServerInterceptor])),
    // App instalable (PWA). Solo en producción: con `npm start` no hay service worker que cachee
    // versiones viejas mientras se desarrolla. En la app de Android tampoco: ya lleva la web dentro, y
    // una copia en caché taparía la versión nueva al actualizarla.
    // Se registra cuando la app está estable (o a los 30 s).
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode() && !esAppNativa(),
      registrationStrategy: 'registerWhenStable:30000'
    })
  ]
};
