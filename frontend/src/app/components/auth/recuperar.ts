import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth';

/** /recuperar: pide el correo y solicita el enlace para restablecer la contraseña. */
@Component({
  selector: 'app-recuperar',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './recuperar.html',
  styleUrl: './login.scss'
})
export class RecuperarComponent {
  private authService = inject(AuthService);

  email = '';
  readonly isLoading = signal(false);
  readonly enviado = signal<string | null>(null);  // mensaje del backend tras solicitarlo
  readonly errorMessage = signal('');

  onSubmit(): void {
    if (this.isLoading() || !this.email.trim()) return;
    this.isLoading.set(true);
    this.errorMessage.set('');

    this.authService.forgotPassword(this.email.trim()).subscribe({
      next: (r) => {
        this.isLoading.set(false);
        this.enviado.set(r.detail);
      },
      error: (err) => {
        this.isLoading.set(false);
        this.errorMessage.set(err?.status === 422
          ? 'Escribe un correo electrónico válido.'
          : 'No se pudo enviar la solicitud. Inténtalo de nuevo en unos minutos.');
      }
    });
  }
}
