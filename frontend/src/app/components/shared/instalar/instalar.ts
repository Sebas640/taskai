import { Component, inject } from '@angular/core';
import { AppInstalableService } from '../../../services/app-instalable';

/**
 * "📲 Instalar app" (Chrome, Edge, Android) o, en iPhone/iPad, cómo añadirla a la pantalla de inicio.
 * No muestra nada si la app ya está instalada o el navegador no lo permite.
 */
@Component({
  selector: 'app-instalar',
  standalone: true,
  template: `
    @if (app.instalable()) {
      <button type="button" class="btn-instalar" (click)="app.instalar()">📲 Instalar app</button>
    } @else if (app.mostrarAyudaIOS()) {
      <p class="ayuda-ios">📲 Para instalarla en tu iPhone: pulsa <strong>Compartir</strong> y luego
        <strong>"Añadir a pantalla de inicio"</strong>.</p>
    }
  `,
  styles: `
    :host { display: contents; }
    .btn-instalar {
      padding: 0.55rem 1.1rem;
      border-radius: 10px;
      border: 1px solid rgba(96, 165, 250, 0.45);
      background: rgba(59, 130, 246, 0.15);
      color: #bfdbfe;
      font: inherit;
      font-size: 0.9rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.25s ease;
    }
    .btn-instalar:hover { background: rgba(59, 130, 246, 0.3); color: #fff; }
    .ayuda-ios { margin: 0; font-size: 0.85rem; line-height: 1.5; color: #94a3b8; }
    .ayuda-ios strong { color: #cbd5e1; }
  `
})
export class InstalarComponent {
  readonly app = inject(AppInstalableService);
}
