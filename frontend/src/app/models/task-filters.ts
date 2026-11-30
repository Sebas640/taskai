import { Task } from './task';

export type EstadoFiltro = 'todas' | 'pendientes' | 'completadas';
export type OrdenTareas = 'recientes' | 'fecha' | 'prioridad';

/** Filtros del panel de tareas. Cadena vacía en categoría/prioridad = sin filtrar. */
export interface TaskFilters {
  texto: string;
  estado: EstadoFiltro;
  categoria: string;
  prioridad: string;
  orden: OrdenTareas;
}

export const FILTROS_INICIALES: TaskFilters = {
  texto: '', estado: 'todas', categoria: '', prioridad: '', orden: 'recientes',
};

const PESO_PRIORIDAD: Record<string, number> = { Alta: 0, Media: 1, Baja: 2 };

/** Minúsculas y sin tildes: "Cálculo" y "calculo" se consideran iguales al buscar. */
export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

/** ¿Hay algún filtro que oculte tareas? (El orden no cuenta: no oculta nada.) */
export function hayFiltrosActivos(f: TaskFilters): boolean {
  return !!f.texto.trim() || f.estado !== 'todas' || !!f.categoria || !!f.prioridad;
}

/** Devuelve una lista nueva con las tareas que cumplen los filtros, en el orden pedido. */
export function aplicarFiltros(tareas: Task[], f: TaskFilters): Task[] {
  const palabras = normalizar(f.texto).split(/\s+/).filter(Boolean);

  const filtradas = tareas.filter(t => {
    if (f.estado === 'pendientes' && t.completed) return false;
    if (f.estado === 'completadas' && !t.completed) return false;
    if (f.categoria && t.category !== f.categoria) return false;
    if (f.prioridad && t.priority !== f.prioridad) return false;
    // Cada palabra buscada debe aparecer en el título o la categoría, en cualquier orden.
    const donde = normalizar(`${t.title} ${t.category}`);
    return palabras.every(p => donde.includes(p));
  });

  switch (f.orden) {
    case 'fecha':
      // Las más próximas primero; las que no tienen fecha, al final. (AAAA-MM-DD se ordena como texto.)
      return filtradas.sort((a, b) =>
        (a.due_date ?? '9999-12-31').localeCompare(b.due_date ?? '9999-12-31') || b.id - a.id);
    case 'prioridad':
      return filtradas.sort((a, b) =>
        (PESO_PRIORIDAD[a.priority] ?? 3) - (PESO_PRIORIDAD[b.priority] ?? 3) || b.id - a.id);
    default:
      return filtradas.sort((a, b) => b.id - a.id);
  }
}
