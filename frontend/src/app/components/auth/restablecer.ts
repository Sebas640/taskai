import { Component, OnInit, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth';
import { NotificationService } from '../../services/notification';

export const LONGITUD_MINIMA_CONTRASENA = 8;  // la misma regla que el backend

/** /restablecer?token=…: el enlace del correo. Pide la contraseña nueva y la guarda. */
@Component({
  selector: 'app-restablecer',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './restablecer.html',
  styleUrl: './login.scss'
})
export class RestablecerComponent implements OnInit {
  private authService = inject(AuthService);
  private notify = inject(NotificationService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private location = inject(Location);

  readonly minimo = LONGITUD_MINIMA_CONTRASENA;
  token = '';
  password = '';
  confirmacion = '';
  readonly isLoading = signal(false);
  readonly errorMessage = signal('');
  /** El enlace ya no sirve (caducado, usado o incompleto): solo se ofrece pedir otro. */
  readonly enlaceInvalido = signal(false);

  ngOnInit(): void {
    this.token = this.route.snapshot.queryParamMap.get('token') ?? '';
    if (!this.token) {
      this.enlaceInvalido.set(true);
      return;
    }
    // Se quita el token de la barra de direcciones y del historial: es una llave de un solo uso.
    this.location.replaceState('/restablecer');
  }

  onSubmit(): void {
    if (this.isLoading()) return;
    if (this.password.length < this.minimo) {
      this.errorMessage.set(`La contraseña debe tener al menos ${this.minimo} caracteres.`);
      return;
    }
    if (this.password !== this.confirmacion) {
      this.errorMessage.set('Las dos contraseñas no coinciden.');
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set('');
    this.authService.resetPassword(this.token, this.password).subscribe({
      next: () => {
        this.isLoading.set(false);
        this.notify.success('🔑 Contraseña actualizada. Ya puedes iniciar sesión.');
        this.router.navigate(['/login']);
      },
      error: (err) => {
        this.isLoading.set(false);
        if (err?.status === 400) {
          this.enlaceInvalido.set(true);
        } else {
          const detalle = err?.status === 422 ? err.error?.detail?.[0]?.msg : null;
          this.errorMessage.set(detalle ? String(detalle).replace(/^Value error, /, '')
                                        : 'No se pudo guardar la contraseña. Inténtalo de nuevo.');
        }
      }
    });
  }
}
