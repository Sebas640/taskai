import { Injectable, inject, signal } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { App } from '@capacitor/app';
import { filter } from 'rxjs';
import { esAppNativa } from './app-nativa';

/** Evento de Chrome/Edge/Android que permite mostrar el diálogo de instalación cuando queramos. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** APK de Android (adjunto del último release de GitHub): esta dirección siempre da el más reciente. */
export const URL_APK = 'https://github.com/Sebas640/taskai/releases/latest/download/TaskAI.apk';

const URL_ULTIMA_VERSION = 'https://api.github.com/repos/Sebas640/taskai/releases/latest';

/**
 * TaskAI como app instalable:
 * - Android: el botón descarga el APK (Capacitor, con la web dentro). Ya dentro de la app, reaparece
 *   como "Actualizar app" cuando hay un APK más nuevo, porque los cambios de la web no le llegan solos.
 * - Ordenador (PWA), botón "Instalar app": el navegador avisa (beforeinstallprompt) cuando se puede instalar; se guarda
 *   el evento y el botón aparece. En iPhone no existe ese evento: allí se explica el paso a mano.
 * - Actualizaciones: el service worker guarda la versión en el dispositivo. Cuando hay una nueva ya
 *   descargada, se activa en la siguiente navegación (recarga completa), sin interrumpir lo que el
 *   usuario esté escribiendo.
 */
@Injectable({ providedIn: 'root' })
export class AppInstalableService {
  private router = inject(Router);
  // Opcional: sin provideServiceWorker (tests) no hay actualizaciones que vigilar.
  private swUpdate = inject(SwUpdate, { optional: true });
  private eventoInstalacion: BeforeInstallPromptEvent | null = null;
  private versionNuevaLista = false;

  /** Android y fuera de la app: ofrecer el APK. Tiene prioridad sobre la instalación como PWA. */
  readonly ofrecerApk = signal(false);
  /** Dentro de la app de Android: hay un APK más nuevo que el instalado. */
  readonly hayActualizacion = signal(false);
  /** Se puede mostrar el botón "Instalar app". */
  readonly instalable = signal(false);
  /** iPhone/iPad en Safari y sin instalar: mostrar la ayuda "Compartir → Añadir a pantalla de inicio". */
  readonly mostrarAyudaIOS = signal(false);

  /** Se llama una vez al arrancar la app (AppComponent). */
  iniciar(): void {
    if (typeof window === 'undefined') return;
    if (esAppNativa()) {
      void this.buscarActualizacion();
      return;
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();  // sin esto, Chrome muestra su propio aviso en un momento cualquiera
      this.eventoInstalacion = e as BeforeInstallPromptEvent;
      this.instalable.set(true);
    });
    window.addEventListener('appinstalled', () => {
      this.eventoInstalacion = null;
      this.instalable.set(false);
    });
    this.mostrarAyudaIOS.set(esIOS(navigator.userAgent) && !yaInstalada());
    this.ofrecerApk.set(esAndroid(navigator.userAgent) && !yaInstalada());

    const sw = this.swUpdate;
    if (sw?.isEnabled) {
      sw.versionUpdates
        .pipe(filter((ev) => ev.type === 'VERSION_READY'))
        .subscribe(() => (this.versionNuevaLista = true));
      // Al navegar dentro de la app con una versión nueva lista: carga completa de la URL de destino.
      this.router.events
        .pipe(filter((ev): ev is NavigationStart => ev instanceof NavigationStart))
        .subscribe((ev) => {
          if (this.versionNuevaLista) window.location.assign(ev.url);
        });
      // Caché del service worker dañada (p. ej. tras borrar datos a medias): solo arregla recargar.
      sw.unrecoverable.subscribe(() => window.location.reload());
    }
  }

  private async buscarActualizacion(): Promise<void> {
    try {
      const [{ version }, respuesta] = await Promise.all([App.getInfo(), fetch(URL_ULTIMA_VERSION)]);
      const { tag_name } = await respuesta.json();
      this.hayActualizacion.set(esMasNueva(tag_name, version));
    } catch {
      // Sin conexión o límite de GitHub: se volverá a mirar la próxima vez que se abra.
    }
  }

  async instalar(): Promise<void> {
    const evento = this.eventoInstalacion;
    if (!evento) return;
    await evento.prompt();
    await evento.userChoice;
    // El evento solo sirve una vez. Si el usuario dijo que no, el navegador puede volver a ofrecerlo
    // más adelante (otro beforeinstallprompt) y el botón reaparecerá.
    this.eventoInstalacion = null;
    this.instalable.set(false);
  }
}

/** Compara la etiqueta del release ("app-v2.1.0") con la versión instalada ("2.0.0"). */
export function esMasNueva(etiqueta: unknown, instalada: string): boolean {
  const numeros = (v: string) => (v.match(/\d+/g) ?? []).map(Number);
  const [nueva, actual] = [numeros(String(etiqueta ?? '')), numeros(instalada)];
  for (let i = 0; i < Math.max(nueva.length, actual.length); i++) {
    const diferencia = (nueva[i] ?? 0) - (actual[i] ?? 0);
    if (diferencia !== 0) return diferencia > 0;
  }
  return false;
}

export function esAndroid(userAgent: string): boolean {
  return /android/i.test(userAgent);
}

export function esIOS(userAgent: string): boolean {
  // iPadOS se presenta como Mac: se distingue por la pantalla táctil.
  return /iphone|ipad|ipod/i.test(userAgent)
    || (/macintosh/i.test(userAgent) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
}

function yaInstalada(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
