/** Cómo se muestra la fecha límite de una tarea. */
export interface FechaLegible {
  texto: string;
  /** Para resaltarla: vencida (pasada y pendiente), hoy, mañana, o nada especial. */
  estado: 'vencida' | 'hoy' | 'manana' | 'normal' | 'sin-fecha';
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MS_DIA = 86_400_000;

/**
 * Convierte "AAAA-MM-DD" en un texto como "Mañana" o "Viernes 5 de diciembre".
 *
 * La fecha se construye con año, mes y día locales: `new Date("2026-12-05")` la interpretaría como
 * medianoche UTC, que en Colombia (UTC-5) aún es el 4 de diciembre.
 */
export function describirFecha(iso: string | null, completada = false, hoy: Date = new Date()): FechaLegible {
  if (!iso) return { texto: 'Sin fecha fijada', estado: 'sin-fecha' };

  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!partes) return { texto: iso, estado: 'normal' };
  const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const fecha = new Date(anio, mes - 1, dia);

  // Diferencia en días naturales (Date.UTC evita desfases por cambios de horario).
  const diferencia = Math.round(
    (Date.UTC(anio, mes - 1, dia) - Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) / MS_DIA);

  if (diferencia === 0) return { texto: 'Hoy', estado: 'hoy' };
  if (diferencia === 1) return { texto: 'Mañana', estado: 'manana' };

  let texto = diferencia === -1
    ? 'Ayer'
    : `${DIAS[fecha.getDay()]} ${dia} de ${MESES[mes - 1]}${anio !== hoy.getFullYear() ? ` de ${anio}` : ''}`;
  texto = texto.charAt(0).toUpperCase() + texto.slice(1);

  if (diferencia < 0 && !completada) return { texto: `${texto} (vencida)`, estado: 'vencida' };
  return { texto, estado: 'normal' };
}
