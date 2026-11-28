import { Injectable, signal } from '@angular/core';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastMessage {
  text: string;
  type: ToastType;
}

/**
 * Estado central de las notificaciones flotantes.
 * Al exponerse como signal, la aplicación zoneless se refresca sola:
 * los componentes ya no necesitan llamar a ChangeDetectorRef.
 */
@Injectable({
  providedIn: 'root'
})
export class NotificationService {
  private static readonly DURATION_MS = 5000;

  private readonly _current = signal<ToastMessage | null>(null);
  readonly current = this._current.asReadonly();

  private timeoutId: ReturnType<typeof setTimeout> | null = null;

  success(text: string): void {
    this.show(text, 'success');
  }

  error(text: string): void {
    this.show(text, 'error');
  }

  /** Aviso informativo. Con sticky = true no se oculta solo: lo cierra quien lo abrió (dismiss). */
  info(text: string, sticky = false): void {
    this.show(text, 'info', sticky ? null : NotificationService.DURATION_MS);
  }

  show(text: string, type: ToastType = 'success', durationMs: number | null = NotificationService.DURATION_MS): void {
    this.clearTimer();
    this._current.set({ text, type });
    if (durationMs !== null) {
      this.timeoutId = setTimeout(() => this.dismiss(), durationMs);
    }
  }

  /**
   * Cierra el aviso visible. Con onlyText, solo si sigue siendo ese aviso: así quien cierra un aviso
   * propio (p. ej. "servidor despertando") no borra otro más reciente (p. ej. un error).
   */
  dismiss(onlyText?: string): void {
    if (onlyText !== undefined && this._current()?.text !== onlyText) return;
    this.clearTimer();
    this._current.set(null);
  }

  private clearTimer(): void {
    if (this.timeoutId !== null) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
  }
}
