import { Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EstadoFiltro, FILTROS_INICIALES, TaskFilters, hayFiltrosActivos } from '../../models/task-filters';

/** Barra de búsqueda, filtros y orden del panel de tareas. El filtrado lo hace el componente padre. */
@Component({
  selector: 'app-task-filters',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './task-filters.html',
  styleUrl: './task-filters.scss'
})
export class TaskFiltersComponent {
  /** Enlace bidireccional: [(filters)]="..." en el padre. */
  readonly filters = model.required<TaskFilters>();
  readonly categorias = input<string[]>([]);
  readonly mostradas = input(0);
  readonly total = input(0);

  readonly prioridades = ['Alta', 'Media', 'Baja'];
  readonly estados: { valor: EstadoFiltro; etiqueta: string }[] = [
    { valor: 'todas', etiqueta: 'Todas' },
    { valor: 'pendientes', etiqueta: 'Pendientes' },
    { valor: 'completadas', etiqueta: 'Completadas' },
  ];

  readonly activos = computed(() => hayFiltrosActivos(this.filters()));

  set<K extends keyof TaskFilters>(campo: K, valor: TaskFilters[K]): void {
    this.filters.update(f => ({ ...f, [campo]: valor }));
  }

  limpiar(): void {
    // Se conserva el orden elegido: limpiar solo quita lo que oculta tareas.
    this.filters.update(f => ({ ...FILTROS_INICIALES, orden: f.orden }));
  }
}
