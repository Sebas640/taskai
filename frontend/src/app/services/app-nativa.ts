import { Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/** ¿Se está ejecutando dentro de la app de Android (Capacitor) y no en un navegador? */
export const esAppNativa = () => Capacitor.isNativePlatform();

/** La portada presenta el producto a quien llega a la web: en la app se va directo a las tareas. */
export const portadaGuard: CanActivateFn = () => esAppNativa() ? inject(Router).createUrlTree(['/tasks']) : true;

/** Pantallas desde las que "atrás" sale de la app: volver de las tareas al login no tendría sentido. */
const PANTALLAS_RAIZ = ['/tasks', '/login'];

@Injectable({ providedIn: 'root' })
export class AppNativaService {
  private router = inject(Router);
  private location = inject(Location);

  /** Se llama una vez al arrancar (AppComponent). */
  iniciar(): void {
    if (!esAppNativa()) return;
    // Sin este aviso, el plugin App se queda con el botón atrás y nunca se podría salir con él.
    App.addListener('backButton', ({ canGoBack }) => this.atras(canGoBack));
  }

  atras(canGoBack: boolean): void {
    const ruta = this.router.url.split(/[?#]/)[0];
    if (!canGoBack || PANTALLAS_RAIZ.includes(ruta)) App.minimizeApp();
    else this.location.back();
  }

  /** Avisa cada vez que la app vuelve a primer plano. Devuelve la función que deja de escuchar. */
  alReanudar(accion: () => void): () => void {
    if (!esAppNativa()) return () => {};
    const escucha = App.addListener('resume', accion);
    return () => void escucha.then(e => e.remove());
  }
}
