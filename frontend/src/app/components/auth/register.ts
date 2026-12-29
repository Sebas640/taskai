import { Component, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth';
import { esAppNativa } from '../../services/app-nativa';
import { NotificationService } from '../../services/notification';
import { LONGITUD_MINIMA_CONTRASENA, validarContrasena } from '../../models/auth';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './register.html',
  styleUrl: './register.scss'
})
export class RegisterComponent {
  full_name = '';
  email = '';
  password = '';
  errorMessage = '';
  isLoading = false;
  readonly esApp = esAppNativa();  // en la app no hay portada a la que volver
  readonly minimo = LONGITUD_MINIMA_CONTRASENA;

  private authService = inject(AuthService);
  private notify = inject(NotificationService);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  onRegister(): void {
    if (this.isLoading) return;

    const problema = validarContrasena(this.password);
    if (problema) {
      this.errorMessage = problema;
      return;
    }

    this.isLoading = true;
    this.errorMessage = '';

    const userData = {
      full_name: this.full_name,
      email: this.email,
      password: this.password
    };

    this.authService.register(userData).subscribe({
      next: () => {
        this.isLoading = false;
        this.notify.success('🎉 Cuenta creada. Ya puedes iniciar sesión.');
        this.router.navigate(['/login']);
      },
      error: (err) => {
        // 400: correo ya registrado; 422: datos no válidos (el backend dice cuál); otro: fallo genérico.
        const detalle = err?.status === 422 ? err.error?.detail?.[0]?.msg : null;
        this.errorMessage = err?.status === 400
          ? 'Ese correo ya está registrado. ¿Quieres iniciar sesión o recuperar tu contraseña?'
          : detalle
            ? String(detalle).replace(/^Value error, /, '')
            : 'No se pudo completar el registro. Inténtalo de nuevo en unos minutos.';
        this.isLoading = false;
        this.cdr.markForCheck();
      }
    });
  }
}
