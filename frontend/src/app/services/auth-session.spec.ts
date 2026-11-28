import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { authGuard } from '../guards/auth.guard';
import { AuthService, AVISO_SESION_CADUCADA, tokenExpiresAt } from './auth';
import { NotificationService } from './notification';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { environment } from '../../environments/environment';

/** JWT de prueba (firma falsa: el frontend nunca la verifica) que caduca dentro de `segundos`. */
function jwt(segundos: number): string {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'HS256' })}.${b64({ sub: 'a@b.co', exp: Math.floor(Date.now() / 1000) + segundos })}.firma`;
}

describe('Sesión caducada', () => {
  let auth: AuthService;
  let http: HttpClient;
  let backend: HttpTestingController;
  let notify: NotificationService;
  let router: Router;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    notify = TestBed.inject(NotificationService);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => backend.verify());

  it('lee la caducidad del token y la detecta', () => {
    expect(tokenExpiresAt('no-es-un-jwt')).toBeNull();
    localStorage.setItem('access_token', jwt(3600));
    expect(auth.isAuthenticated()).toBe(true);
    localStorage.setItem('access_token', jwt(-60));
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('un 401 de la API cierra la sesión, avisa una vez y lleva al login', () => {
    localStorage.setItem('access_token', jwt(3600));
    const resultados: string[] = [];
    for (let i = 0; i < 2; i++) {  // dos peticiones rechazadas a la vez
      http.get(`${environment.apiUrl}/tasks`).subscribe({
        next: () => resultados.push('next'),
        error: () => resultados.push('error'),
        complete: () => resultados.push('complete'),
      });
    }
    backend.match(`${environment.apiUrl}/tasks`).forEach(r => r.flush({}, { status: 401, statusText: 'Unauthorized' }));

    expect(localStorage.getItem('access_token')).toBeNull();
    expect(notify.current()?.text).toBe(AVISO_SESION_CADUCADA);
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
    expect(resultados).toEqual(['complete', 'complete']);  // el componente no muestra su propio error
  });

  it('un 401 en el login es contraseña incorrecta: lo gestiona el formulario', () => {
    let error = 0;
    auth.login('a@b.co', 'mala').subscribe({ error: () => error++ });
    backend.expectOne(`${environment.apiUrl}/auth/login`).flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(error).toBe(1);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('otros errores llegan al componente sin cerrar la sesión', () => {
    localStorage.setItem('access_token', jwt(3600));
    let error = 0;
    http.get(`${environment.apiUrl}/tasks`).subscribe({ error: () => error++ });
    backend.expectOne(`${environment.apiUrl}/tasks`).flush({}, { status: 503, statusText: 'Unavailable' });
    expect(error).toBe(1);
    expect(localStorage.getItem('access_token')).not.toBeNull();
  });

  it('el guard deja pasar con sesión vigente', () => {
    localStorage.setItem('access_token', jwt(3600));
    expect(TestBed.runInInjectionContext(() => authGuard({} as never, {} as never))).toBe(true);
  });

  it('el guard manda al login con aviso si el token caducó', () => {
    localStorage.setItem('access_token', jwt(-60));
    const destino = TestBed.runInInjectionContext(() => authGuard({} as never, {} as never));
    expect(router.serializeUrl(destino as UrlTree)).toBe('/login');
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(notify.current()?.text).toBe(AVISO_SESION_CADUCADA);
  });

  it('el guard manda al login sin aviso si nunca hubo sesión', () => {
    const destino = TestBed.runInInjectionContext(() => authGuard({} as never, {} as never));
    expect(router.serializeUrl(destino as UrlTree)).toBe('/login');
    expect(notify.current()).toBeNull();
  });

  it('el token solo viaja a nuestra API', () => {
    localStorage.setItem('access_token', jwt(3600));
    http.get(`${environment.apiUrl}/tasks`).subscribe();
    http.get('https://otro-dominio.example/datos').subscribe();
    expect(backend.expectOne(`${environment.apiUrl}/tasks`).request.headers.has('Authorization')).toBe(true);
    expect(backend.expectOne('https://otro-dominio.example/datos').request.headers.has('Authorization')).toBe(false);
  });
});
