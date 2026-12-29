import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { UserRegister, AuthResponse } from '../models/auth';
import { environment } from '../../environments/environment';
import { NotificationService } from './notification';
import { RecordatoriosService } from './recordatorios';

const TOKEN_KEY = 'access_token';
// Se da la sesión por caducada un poco antes de su hora real, para no lanzar peticiones que fallarían.
const MARGEN_MS = 30_000;
export const AVISO_SESION_CADUCADA = '🔒 Tu sesión ha caducado. Inicia sesión de nuevo para continuar.';

/**
 * Momento (ms desde 1970) en que caduca un JWT, leído de su campo "exp". Solo se decodifica, no se
 * verifica la firma: eso lo hace el backend. null si el token no tiene el formato esperado.
 */
export function tokenExpiresAt(token: string): number | null {
  const exp = leerPayload(token)?.['exp'];
  return typeof exp === 'number' ? exp * 1000 : null;
}

/** Datos del JWT (sin verificar la firma: eso lo hace el backend). null si no se pueden leer. */
function leerPayload(token: string): Record<string, unknown> | null {
  try {
    const payload = token.split('.')[1];
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return null;
  }
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private notify = inject(NotificationService);
  private recordatorios = inject(RecordatoriosService);
  private apiUrl = environment.apiUrl;

  register(userData: UserRegister): Observable<any> {
    return this.http.post(`${this.apiUrl}/auth/register`, userData);
  }

  login(email: string, password: string): Observable<AuthResponse> {
    const body = new URLSearchParams();
    body.set('username', email); // OAuth2 en FastAPI usa 'username'
    body.set('password', password);

    const headers = new HttpHeaders({
      'Content-Type': 'application/x-www-form-urlencoded'
    });

    return this.http.post<AuthResponse>(`${this.apiUrl}/auth/login`, body.toString(), { headers }).pipe(
      tap((response) => {
        if (response.access_token) {
          localStorage.setItem(TOKEN_KEY, response.access_token);
        }
      })
    );
  }

  /** Entra a la cuenta de demostración, sin registrarse (sesión de 2 h, datos que se reinician). */
  loginDemo(): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/auth/demo`, {}).pipe(
      tap((response) => localStorage.setItem(TOKEN_KEY, response.access_token))
    );
  }

  /** ¿La sesión actual es la de la cuenta de demostración? */
  isDemo(): boolean {
    const token = this.getToken();
    return !!token && leerPayload(token)?.['demo'] === true;
  }

  /** Pide el enlace de recuperación. El backend responde igual exista o no el correo. */
  forgotPassword(email: string): Observable<{ detail: string }> {
    return this.http.post<{ detail: string }>(`${this.apiUrl}/auth/forgot-password`, { email });
  }

  /** Cambia la contraseña con el token del enlace recibido por correo. */
  resetPassword(token: string, newPassword: string): Observable<{ detail: string }> {
    return this.http.post<{ detail: string }>(`${this.apiUrl}/auth/reset-password`,
      { token, new_password: newPassword });
  }

  // Elimina el token de sesión y redirige inmediatamente a la Landing Page
  logout(destino = '/'): void {
    localStorage.removeItem(TOKEN_KEY);
    this.recordatorios.cancelar();
    this.router.navigate([destino]);
  }

  getToken(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  /** Hay token y, según su fecha de caducidad, sigue vigente. */
  isAuthenticated(): boolean {
    const token = this.getToken();
    if (!token) return false;
    const expira = tokenExpiresAt(token);
    return expira === null || expira - MARGEN_MS > Date.now(); // sin "exp" legible, decide el backend
  }

  /**
   * Cierra una sesión caducada o rechazada por el backend: borra el token, avisa y lleva al login.
   * Si llegan varias respuestas 401 a la vez, solo la primera avisa (las demás ya no encuentran token).
   * redirect = false cuando quien llama ya se encarga de la navegación (el guard devuelve su UrlTree).
   */
  expireSession(redirect = true): void {
    if (!this.getToken()) return;
    localStorage.removeItem(TOKEN_KEY);
    this.notify.info(AVISO_SESION_CADUCADA);
    if (redirect) this.router.navigate(['/login']);
  }
}
