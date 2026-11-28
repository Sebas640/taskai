import { HttpContextToken, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { finalize } from 'rxjs';
import { NotificationService } from '../services/notification';

/**
 * El backend está en el plan gratuito de Render, que lo "duerme" tras 15 minutos sin uso y tarda
 * cerca de un minuto en despertarlo. Si una petición tarda, se explica en vez de dejar al usuario
 * esperando sin saber por qué; el aviso se cierra solo al llegar la respuesta.
 */
const UMBRAL_MS = 5000;
export const AVISO_SERVIDOR_LENTO = '⏳ El servidor se está activando, puede tardar hasta un minuto…';

/** Peticiones que no deben mostrar el aviso (p. ej. el "despertador" en segundo plano). */
export const SIN_AVISO_LENTO = new HttpContextToken<boolean>(() => false);

export const slowServerInterceptor: HttpInterceptorFn = (req, next) => {
  // La creación de tareas ya muestra "Procesando con Gemini..." y tarda varios segundos por la IA.
  if (req.context.get(SIN_AVISO_LENTO) || req.url.endsWith('/process-task')) {
    return next(req);
  }

  const notify = inject(NotificationService);
  let mostrado = false;
  const temporizador = setTimeout(() => {
    mostrado = true;
    notify.info(AVISO_SERVIDOR_LENTO, true);
  }, UMBRAL_MS);

  return next(req).pipe(
    finalize(() => {
      clearTimeout(temporizador);
      if (mostrado) notify.dismiss(AVISO_SERVIDOR_LENTO);
    }),
  );
};
