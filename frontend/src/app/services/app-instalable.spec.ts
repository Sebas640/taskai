import { TestBed } from '@angular/core/testing';
import { NavigationStart, Router, provideRouter } from '@angular/router';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { InstalarComponent } from '../components/shared/instalar/instalar';
import { AppInstalableService, URL_APK, esIOS } from './app-instalable';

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

  it('en Android ofrece el APK, aunque el navegador también permita instalar la web', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 15) Chrome Mobile');
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    TestBed.inject(AppInstalableService).iniciar();
    window.dispatchEvent(eventoInstalacion('accepted'));

    const vista = TestBed.createComponent(InstalarComponent);
    vista.detectChanges();
    const el: HTMLElement = vista.nativeElement;
    expect(el.querySelector('a')?.getAttribute('href')).toBe(URL_APK);
    expect(el.querySelector('button')).toBeNull();
    vi.restoreAllMocks();
  });

  it('dentro de la app de Android (pantalla completa) no ofrece descargarla otra vez', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 15) Chrome Mobile');
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const app = TestBed.inject(AppInstalableService);
    app.iniciar();
    expect(app.ofrecerApk()).toBe(false);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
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
