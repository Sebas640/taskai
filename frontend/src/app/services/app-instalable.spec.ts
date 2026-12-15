import { TestBed } from '@angular/core/testing';
import { NavigationStart, Router, provideRouter } from '@angular/router';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { AppInstalableService, esIOS } from './app-instalable';

/** Evento beforeinstallprompt simulado: registra si se pidió el diálogo. */
function eventoInstalacion(respuesta: 'accepted' | 'dismissed') {
  const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<unknown> };
  e.prompt = vi.fn().mockResolvedValue(undefined);
  e.userChoice = Promise.resolve({ outcome: respuesta });
  return e;
}

describe('App instalable', () => {
  it('muestra "Instalar app" cuando el navegador lo permite y abre su diálogo', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const app = TestBed.inject(AppInstalableService);
    app.iniciar();
    expect(app.instalable()).toBe(false);

    const e = eventoInstalacion('accepted');
    window.dispatchEvent(e);
    expect(app.instalable()).toBe(true);
    expect(e.defaultPrevented).toBe(true);  // el aviso propio del navegador no sale solo

    await app.instalar();
    expect(e.prompt).toHaveBeenCalledOnce();
    expect(app.instalable()).toBe(false);  // el evento solo sirve una vez
  });

  it('una vez instalada, el botón desaparece', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const app = TestBed.inject(AppInstalableService);
    app.iniciar();
    window.dispatchEvent(eventoInstalacion('accepted'));
    window.dispatchEvent(new Event('appinstalled'));
    expect(app.instalable()).toBe(false);
  });

  it('detecta iPhone y iPad (donde se explica el paso a mano)', () => {
    expect(esIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit Safari')).toBe(true);
    expect(esIOS('Mozilla/5.0 (Linux; Android 15) Chrome Mobile')).toBe(false);
    expect(esIOS('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome')).toBe(false);
  });

  it('con una versión nueva lista, la activa en la siguiente navegación (recarga completa)', () => {
    const versiones = new Subject<VersionEvent>();
    const sw = { isEnabled: true, versionUpdates: versiones, unrecoverable: new Subject() } as unknown as SwUpdate;
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: SwUpdate, useValue: sw }] });
    const app = TestBed.inject(AppInstalableService);
    const ir = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign: ir, reload: vi.fn() });
    app.iniciar();

    const eventos = TestBed.inject(Router).events as Subject<unknown>;
    eventos.next(new NavigationStart(1, '/tasks'));
    expect(ir).not.toHaveBeenCalled();  // sin versión nueva, navegación normal

    versiones.next({ type: 'VERSION_READY' } as VersionEvent);
    eventos.next(new NavigationStart(2, '/login'));
    expect(ir).toHaveBeenCalledWith('/login');
    vi.unstubAllGlobals();
  });
});
