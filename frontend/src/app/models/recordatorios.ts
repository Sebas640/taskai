import { Task } from './task';

/** Notificación del móvil que hay que programar para una tarea. */
export interface Recordatorio {
  id: number;
  title: string;
  body: string;
  at: Date;
}

/** Hora local del móvil a la que avisan los recordatorios. */
export const HORA_AVISO = 8;
// Android limita a 500 las alarmas de una app: se programan los avisos más cercanos, y los demás
// entran solos más adelante, porque el plan se rehace cada vez que se abre la app.
const MAXIMO = 100;

/**
 * Avisos de las tareas pendientes con fecha: el día anterior y el mismo día, como los correos.
 * Los que ya pasaron se descartan. Cada tarea usa siempre los mismos dos id.
 */
export function planificarRecordatorios(tareas: Task[], ahora: Date = new Date()): Recordatorio[] {
  const plan: Recordatorio[] = [];
  for (const tarea of tareas) {
    const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tarea.due_date ?? '');
    if (tarea.completed || !partes) continue;
    // Año, mes y día por separado: new Date("AAAA-MM-DD") sería medianoche UTC (el día antes en Bogotá).
    const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])];
    plan.push(
      { id: tarea.id * 2, title: '🔔 Para mañana', body: tarea.title, at: new Date(anio, mes, dia - 1, HORA_AVISO) },
      { id: tarea.id * 2 + 1, title: '⏰ Para hoy', body: tarea.title, at: new Date(anio, mes, dia, HORA_AVISO) },
    );
  }
  return plan
    .filter(r => r.at > ahora)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, MAXIMO);
}
