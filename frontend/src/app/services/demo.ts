import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth';
import { NotificationService } from './notification';

/** Botón "Probar sin registrarse": entra a la demo y lleva al panel. Lo usan la landing y el login. */
@Injectable({ providedIn: 'root' })
export class DemoService {
  private auth = inject(AuthService);
  private router = inject(Router);
  private notify = inject(NotificationService);

  /** Mientras se entra (Render puede tardar ~1 min en despertar): desactiva los botones. */
  readonly entrando = signal(false);

  entrar(): void {
    if (this.entrando()) return;
    this.entrando.set(true);
    this.auth.loginDemo().subscribe({
      next: () => {
        this.entrando.set(false);
        this.notify.success('👀 Estás en la cuenta de demostración. ¡Prueba lo que quieras!');
        this.router.navigate(['/tasks']);
      },
      error: () => {
        this.entrando.set(false);
        this.notify.error('❌ No se pudo abrir la demo. Inténtalo de nuevo en un momento.');
      }
    });
  }
}
