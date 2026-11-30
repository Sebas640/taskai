import { Task } from './task';
import { FILTROS_INICIALES, TaskFilters, aplicarFiltros, hayFiltrosActivos } from './task-filters';

const t = (id: number, title: string, extra: Partial<Task> = {}): Task => ({
  id, title, due_date: null, category: 'Trabajo', priority: 'Media', completed: false, ...extra,
});

const TAREAS: Task[] = [
  t(1, 'Examen de cálculo', { category: 'Estudio', priority: 'Alta', due_date: '2026-12-10' }),
  t(2, 'Revisar informe de ventas', { priority: 'Baja', due_date: '2026-12-02', completed: true }),
  t(3, 'Llamar al médico', { category: 'Salud', priority: 'Alta' }),
  t(4, 'Preparar presentación', { priority: 'Media', due_date: '2026-12-05' }),
];

const filtrar = (cambios: Partial<TaskFilters>) =>
  aplicarFiltros(TAREAS, { ...FILTROS_INICIALES, ...cambios }).map(x => x.id);

describe('Filtros de tareas', () => {
  it('sin filtros muestra todas, las más recientes primero', () => {
    expect(filtrar({})).toEqual([4, 3, 2, 1]);
  });

  it('la búsqueda ignora mayúsculas y tildes, y busca también en la categoría', () => {
    expect(filtrar({ texto: 'CALCULO' })).toEqual([1]);
    expect(filtrar({ texto: 'medico' })).toEqual([3]);
    expect(filtrar({ texto: 'salud' })).toEqual([3]);
  });

  it('con varias palabras exige todas, en cualquier orden', () => {
    expect(filtrar({ texto: 'ventas informe' })).toEqual([2]);
    expect(filtrar({ texto: 'informe médico' })).toEqual([]);
  });

  it('filtra por estado, categoría y prioridad combinados', () => {
    expect(filtrar({ estado: 'completadas' })).toEqual([2]);
    expect(filtrar({ estado: 'pendientes' })).toEqual([4, 3, 1]);
    expect(filtrar({ categoria: 'Trabajo', estado: 'pendientes' })).toEqual([4]);
    expect(filtrar({ prioridad: 'Alta' })).toEqual([3, 1]);
  });

  it('ordena por fecha límite con las tareas sin fecha al final', () => {
    expect(filtrar({ orden: 'fecha' })).toEqual([2, 4, 1, 3]);
  });

  it('ordena por prioridad y, a igual prioridad, las más recientes primero', () => {
    expect(filtrar({ orden: 'prioridad' })).toEqual([3, 1, 4, 2]);
  });

  it('no modifica la lista original', () => {
    const copia = TAREAS.map(x => x.id);
    aplicarFiltros(TAREAS, { ...FILTROS_INICIALES, orden: 'fecha' });
    expect(TAREAS.map(x => x.id)).toEqual(copia);
  });

  it('el orden no cuenta como filtro activo', () => {
    expect(hayFiltrosActivos({ ...FILTROS_INICIALES, orden: 'fecha' })).toBe(false);
    expect(hayFiltrosActivos({ ...FILTROS_INICIALES, texto: '  ' })).toBe(false);
    expect(hayFiltrosActivos({ ...FILTROS_INICIALES, estado: 'pendientes' })).toBe(true);
  });
});
