import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { authGuard } from '../guards/auth.guard';
import { portadaGuard } from './app-nativa';
import { AuthService } from './auth';

@Component({ template: '' })
class Pantalla {}

describe('Portada en la app de Android', () => {
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideRouter([
        { path: '', component: Pantalla, canActivate: [portadaGuard] },
        { path: 'login', component: Pantalla },
        { path: 'tasks', component: Pantalla, canActivate: [authGuard] },
      ])],
    });
    router = TestBed.inject(Router);
    TestBed.inject(AuthService);  // antes de simular Android, para que los avisos sigan inactivos
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('en la web se muestra la portada', async () => {
    await router.navigateByUrl('/');
    expect(router.url).toBe('/');
  });

  it('en la app abre las tareas y, al cerrar sesión desde ellas, el login', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    localStorage.setItem('access_token', `x.${btoa(JSON.stringify({ exp: Date.now() / 1000 + 3600 }))}.x`);
    await router.navigateByUrl('/');
    expect(router.url).toBe('/tasks');

    TestBed.inject(AuthService).logout();
    await vi.waitFor(() => expect(router.url).toBe('/login'));
  });
});
