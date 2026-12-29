import { Component, inject } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { RouterOutlet } from '@angular/router';
import { ToastComponent } from './components/shared/toast/toast';
import { SIN_AVISO_LENTO } from './interceptors/slow-server.interceptor';
import { environment } from '../environments/environment';
import { AppInstalableService } from './services/app-instalable';
import { AppNativaService } from './services/app-nativa';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, ToastComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class AppComponent {
  title = 'TaskAI';

  constructor() {
    // App instalable: botón "Instalar app" y actualizaciones del service worker.
    inject(AppInstalableService).iniciar();
    // App de Android: botón atrás.
    inject(AppNativaService).iniciar();

    // "Despertador": el backend gratuito de Render duerme tras 15 min sin uso. Se le llama en cuanto
    // se abre la web para que vaya arrancando mientras el visitante lee la portada o inicia sesión.
    inject(HttpClient)
      .get(new URL('/', environment.apiUrl).href, { context: new HttpContext().set(SIN_AVISO_LENTO, true) })
      .subscribe({ error: () => {} }); // si falla, ya se verá en la primera petición real
  }
}
