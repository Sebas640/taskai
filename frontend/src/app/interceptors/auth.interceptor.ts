import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { EMPTY, catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth';
import { environment } from '../../environments/environment';

// Solo las peticiones a nuestro backend llevan el token: nunca se envía a otros dominios.
const API_ORIGIN = new URL(environment.apiUrl).origin;

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const token = auth.getToken();
  const esNuestraApi = req.url.startsWith(API_ORIGIN);

  const authReq = token && esNuestraApi
    ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : req;

  return next(authReq).pipe(
    catchError((err: unknown) => {
      // 401 con sesión iniciada = token caducado o inválido. En el login, en cambio, un 401 significa
      // contraseña incorrecta y lo gestiona el formulario.
      const sesionRechazada = err instanceof HttpErrorResponse && err.status === 401 && !!token
        && esNuestraApi && !req.url.endsWith('/auth/login');
      if (sesionRechazada) {
        auth.expireSession();
        // La petición se da por terminada sin error: así el componente no pinta su propio mensaje
        // ("no se pudo guardar…") encima del aviso de sesión caducada. La navegación al login lo destruye.
        return EMPTY;
      }
      return throwError(() => err);
    })
  );
};
