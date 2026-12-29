import { Component, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth';
import { esAppNativa } from '../../services/app-nativa';
import { NotificationService } from '../../services/notification';
import { DemoService } from '../../services/demo';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './login.html',
  styleUrl: './login.scss'
})
export class LoginComponent {
  email = '';
  password = '';
  errorMessage = '';
  isLoading = false;
  readonly esApp = esAppNativa();  // en la app no hay portada a la que volver

  readonly demo = inject(DemoService);
  private authService = inject(AuthService);
  private notify = inject(NotificationService);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  onLogin(): void {
    if (this.isLoading) return;

    this.isLoading = true;
    this.errorMessage = '';

    this.authService.login(this.email, this.password).subscribe({
      next: () => {
        this.isLoading = false;
        this.notify.success('👋 ¡Bienvenido de nuevo!');
        this.router.navigate(['/tasks']);
      },
      error: (err) => {
        // Solo un 401 significa "contraseña equivocada": sin conexión o con el servidor caído, no lo es.
        this.errorMessage = err?.status === 401
          ? 'Credenciales incorrectas o usuario no registrado.'
          : 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.';
        this.isLoading = false;
        this.cdr.markForCheck();
      }
    });
  }
}
