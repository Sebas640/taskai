import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from './auth';
import { DemoService } from './demo';
import { NotificationService } from './notification';
import { environment } from '../../environments/environment';

const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const jwt = (extra: object) =>
  `${b64({ alg: 'HS256' })}.${b64({ sub: 'x', exp: Math.floor(Date.now() / 1000) + 3600, ...extra })}.firma`;

describe('Cuenta de demostración', () => {
  let backend: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => backend.verify());

  it('isDemo lee la marca "demo" del token', () => {
    const auth = TestBed.inject(AuthService);
    expect(auth.isDemo()).toBe(false);
    localStorage.setItem('access_token', jwt({}));
    expect(auth.isDemo()).toBe(false);
    localStorage.setItem('access_token', jwt({ demo: true }));
    expect(auth.isDemo()).toBe(true);
  });

  it('entrar guarda el token, avisa y lleva al panel', () => {
    const demo = TestBed.inject(DemoService);
    demo.entrar();
    expect(demo.entrando()).toBe(true);
    demo.entrar();  // un segundo clic mientras carga no lanza otra petición
    const token = jwt({ demo: true });
    backend.expectOne(`${environment.apiUrl}/auth/demo`).flush({ access_token: token, token_type: 'bearer' });

    expect(localStorage.getItem('access_token')).toBe(token);
    expect(demo.entrando()).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/tasks']);
    expect(TestBed.inject(NotificationService).current()?.text).toContain('demostración');
  });

  it('si falla, avisa y permite reintentar', () => {
    const demo = TestBed.inject(DemoService);
    demo.entrar();
    backend.expectOne(`${environment.apiUrl}/auth/demo`).flush({}, { status: 500, statusText: 'Error' });
    expect(demo.entrando()).toBe(false);
    expect(TestBed.inject(NotificationService).current()?.type).toBe('error');
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
