import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { LoginComponent } from './login';
import { environment } from '../../../environments/environment';

describe('LoginComponent', () => {
  function intentar() {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    const login = TestBed.createComponent(LoginComponent).componentInstance;
    login.onLogin();
    return { login, peticion: TestBed.inject(HttpTestingController).expectOne(`${environment.apiUrl}/auth/login`) };
  }

  it('un 401 se explica como credenciales incorrectas', () => {
    const { login, peticion } = intentar();
    peticion.flush({ detail: 'x' }, { status: 401, statusText: 'Unauthorized' });
    expect(login.errorMessage).toContain('Credenciales incorrectas');
  });

  it('sin conexión no culpa a la contraseña', () => {
    const { login, peticion } = intentar();
    peticion.error(new ProgressEvent('error'));
    expect(login.errorMessage).toContain('No se pudo conectar');
  });
});
