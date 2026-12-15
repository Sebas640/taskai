import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { RegisterComponent } from './register';
import { validarContrasena } from '../../models/auth';
import { environment } from '../../../environments/environment';

const url = `${environment.apiUrl}/auth/register`;

describe('Reglas de contraseña', () => {
  it('de 8 caracteres a 72 bytes, contando bytes UTF-8', () => {
    expect(validarContrasena('1234567')).toContain('al menos 8');
    expect(validarContrasena('12345678')).toBeNull();
    expect(validarContrasena('a'.repeat(72))).toBeNull();
    expect(validarContrasena('a'.repeat(73))).toContain('demasiado larga');
    expect(validarContrasena('ñ'.repeat(37))).toContain('demasiado larga');  // 74 bytes
  });
});

describe('RegisterComponent', () => {
  let backend: HttpTestingController;
  let c: RegisterComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    backend = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    c = TestBed.createComponent(RegisterComponent).componentInstance;
    c.full_name = 'Ana';
    c.email = 'ana@example.com';
  });

  afterEach(() => backend.verify());

  it('no envía una contraseña corta', () => {
    c.password = 'corta';
    c.onRegister();
    backend.expectNone(url);
    expect(c.errorMessage).toContain('al menos 8');
  });

  it('con datos válidos crea la cuenta y lleva al login', () => {
    c.password = 'clave-segura-1';
    c.onRegister();
    backend.expectOne(url).flush({ id: 1 });
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/login']);
  });

  it('distingue correo ya registrado (400) del error que explica el backend (422)', () => {
    c.password = 'clave-segura-1';
    c.onRegister();
    backend.expectOne(url).flush({ detail: 'El correo electrónico ya está registrado.' }, { status: 400, statusText: 'Bad Request' });
    expect(c.errorMessage).toContain('ya está registrado');

    c.onRegister();
    backend.expectOne(url).flush({ detail: [{ msg: 'value is not a valid email address' }] }, { status: 422, statusText: 'Unprocessable' });
    expect(c.errorMessage).toBe('value is not a valid email address');
  });
});
