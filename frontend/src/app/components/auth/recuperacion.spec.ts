import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { RecuperarComponent } from './recuperar';
import { RestablecerComponent } from './restablecer';
import { NotificationService } from '../../services/notification';
import { environment } from '../../../environments/environment';

const api = environment.apiUrl;

describe('Recuperar contraseña', () => {
  let backend: HttpTestingController;

  function crear(token: string | null) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(token ? { token } : {}) } } },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  }

  afterEach(() => backend.verify());

  it('/recuperar envía el correo y muestra el mensaje del backend', () => {
    crear(null);
    const c = TestBed.createComponent(RecuperarComponent).componentInstance;
    c.email = '  ana@example.com ';
    c.onSubmit();
    const req = backend.expectOne(`${api}/auth/forgot-password`);
    expect(req.request.body).toEqual({ email: 'ana@example.com' });
    req.flush({ detail: 'Si el correo está registrado…' }, { status: 202, statusText: 'Accepted' });
    expect(c.enviado()).toBe('Si el correo está registrado…');
  });

  describe('/restablecer', () => {
    it('sin token muestra directamente "enlace no válido"', () => {
      crear(null);
      const f = TestBed.createComponent(RestablecerComponent);
      f.detectChanges();
      expect(f.componentInstance.enlaceInvalido()).toBe(true);
    });

    it('quita el token de la barra de direcciones', () => {
      crear('abc');
      const replace = vi.spyOn(TestBed.inject(Location), 'replaceState');
      TestBed.createComponent(RestablecerComponent).detectChanges();
      expect(replace).toHaveBeenCalledWith('/restablecer');
    });

    it('valida longitud y coincidencia antes de llamar al backend', () => {
      crear('abc');
      const f = TestBed.createComponent(RestablecerComponent);
      f.detectChanges();
      const c = f.componentInstance;
      c.password = 'corta';
      c.onSubmit();
      expect(c.errorMessage()).toContain('al menos 8');
      c.password = 'larga-123';
      c.confirmacion = 'otra-123';
      c.onSubmit();
      expect(c.errorMessage()).toContain('no coinciden');
      backend.expectNone(`${api}/auth/reset-password`);
    });

    it('guarda la contraseña y vuelve al login', () => {
      crear('abc');
      const f = TestBed.createComponent(RestablecerComponent);
      f.detectChanges();
      const c = f.componentInstance;
      c.password = c.confirmacion = 'nueva-clave-123';
      c.onSubmit();
      const req = backend.expectOne(`${api}/auth/reset-password`);
      expect(req.request.body).toEqual({ token: 'abc', new_password: 'nueva-clave-123' });
      req.flush({ detail: 'ok' });
      expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/login']);
      expect(TestBed.inject(NotificationService).current()?.type).toBe('success');
    });

    it('si el enlace caducó (400) ofrece pedir otro', () => {
      crear('abc');
      const f = TestBed.createComponent(RestablecerComponent);
      f.detectChanges();
      const c = f.componentInstance;
      c.password = c.confirmacion = 'nueva-clave-123';
      c.onSubmit();
      backend.expectOne(`${api}/auth/reset-password`)
        .flush({ detail: 'El enlace no es válido' }, { status: 400, statusText: 'Bad Request' });
      expect(c.enlaceInvalido()).toBe(true);
    });
  });
});
