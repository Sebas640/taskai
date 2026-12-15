import { Recurrencia } from './task';

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export const OPCIONES_RECURRENCIA: { valor: Recurrencia | ''; etiqueta: string }[] = [
  { valor: '', etiqueta: 'No se repite' },
  { valor: 'diaria', etiqueta: 'Cada día' },
  { valor: 'semanal', etiqueta: 'Cada semana' },
  { valor: 'mensual', etiqueta: 'Cada mes' },
];

/**
 * Etiqueta de la tarjeta: "Cada día", "Cada lunes", "Cada mes, el día 5". El día sale de la fecha de
 * la tarea, leída por partes (new Date("AAAA-MM-DD") sería medianoche UTC: el día anterior en Colombia).
 */
export function describirRecurrencia(recurrencia: Recurrencia | null | undefined, iso: string | null): string | null {
  if (!recurrencia) return null;
  const partes = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (recurrencia === 'diaria') return 'Cada día';
  if (!partes) return recurrencia === 'semanal' ? 'Cada semana' : 'Cada mes';
  const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  if (recurrencia === 'semanal') return `Cada ${DIAS[new Date(anio, mes - 1, dia).getDay()]}`;
  return `Cada mes, el día ${dia}`;
}
