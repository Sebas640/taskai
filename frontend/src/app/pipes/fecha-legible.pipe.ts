import { Pipe, PipeTransform } from '@angular/core';
import { FechaLegible, describirFecha } from '../models/fecha-legible';

/**
 * {{ task.due_date | fechaLegible: task.completed }} → { texto, estado }.
 * Pipe puro: solo se recalcula cuando cambian la fecha o el estado de la tarea. "Hoy" se toma al
 * calcular, así que si la página queda abierta pasada la medianoche se actualiza al recargar.
 */
@Pipe({ name: 'fechaLegible', standalone: true })
export class FechaLegiblePipe implements PipeTransform {
  transform(iso: string | null, completada = false): FechaLegible {
    return describirFecha(iso, completada);
  }
}
