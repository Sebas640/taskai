import { Component, OnInit, inject, ChangeDetectorRef, DestroyRef, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TaskService } from '../../services/task';
import { NotificationService } from '../../services/notification';
import { Recurrencia, Task, TaskUpdateRequest } from '../../models/task';
import { OPCIONES_RECURRENCIA, describirRecurrencia } from '../../models/recurrencia';
import { describirFecha } from '../../models/fecha-legible';
import { TaskFormComponent } from '../task-form/task-form';
import { TaskFiltersComponent } from '../task-filters/task-filters';
import { FechaLegiblePipe } from '../../pipes/fecha-legible.pipe';
import { InstalarComponent } from '../shared/instalar/instalar';
import { AuthService } from '../../services/auth';
import { AppNativaService } from '../../services/app-nativa';
import { RecordatoriosService } from '../../services/recordatorios';
import { FILTROS_INICIALES, TaskFilters, aplicarFiltros } from '../../models/task-filters';

/** Valores editables de una tarjeta mientras está en modo edición. due_date '' = sin fecha. */
interface TaskDraft {
  title: string;
  due_date: string;
  category: string;
  priority: string;
  recurrence: Recurrencia | '';  // '' = no se repite
}

const PRIORIDADES = ['Alta', 'Media', 'Baja'];
const CATEGORIAS_SUGERIDAS = ['Trabajo', 'Estudio', 'Salud', 'Personal', 'Hogar', 'Finanzas', 'Descanso'];

@Component({
  selector: 'app-task-list',
  standalone: true,
  imports: [CommonModule, FormsModule, TaskFormComponent, TaskFiltersComponent, FechaLegiblePipe, InstalarComponent],
  templateUrl: './task-list.html',
  styleUrl: './task-list.scss'
})
export class TaskListComponent implements OnInit {
  private authService = inject(AuthService);
  private taskService = inject(TaskService);
  private notify = inject(NotificationService);
  private cdr = inject(ChangeDetectorRef);
  private recordatorios = inject(RecordatoriosService);
  private appNativa = inject(AppNativaService);
  private destroyRef = inject(DestroyRef);

  private _tasks: Task[] = [];
  get tasks(): Task[] {
    return this._tasks;
  }
  /** Asignar siempre una lista nueva (sin push/unshift): aquí se reprograman los avisos del móvil. */
  set tasks(tareas: Task[]) {
    this._tasks = tareas;
    // En la demo no: sus tareas son de ejemplo y compartidas. Sin sesión tampoco: una respuesta que
    // llega justo después de cerrarla volvería a programar los avisos recién borrados.
    this.recordatorios.sincronizar(this.esDemo || !this.authService.getToken() ? [] : tareas);
  }
  isLoading: boolean = true;
  errorMessage: string = '';

  // Edición: solo una tarjeta a la vez.
  readonly prioridades = PRIORIDADES;
  editingId: number | null = null;
  draft: TaskDraft = { title: '', due_date: '', category: '', priority: 'Media', recurrence: '' };
  readonly opcionesRecurrencia = OPCIONES_RECURRENCIA;
  readonly describirRecurrencia = describirRecurrencia;
  isSaving = false;

  // Pone el cursor en el título en cuanto aparece el formulario de edición.
  @ViewChild('editTitle') set editTitle(input: ElementRef<HTMLInputElement> | undefined) {
    input?.nativeElement.focus();
  }

  // Búsqueda y filtros: se aplican en el navegador sobre la lista ya cargada.
  filters: TaskFilters = { ...FILTROS_INICIALES };

  porId = (_: number, t: Task) => t.id;

  get tareasVisibles(): Task[] {
    return aplicarFiltros(this.tasks, this.filters);
  }

  /** Categorías que aparecen en las tareas del usuario (para el filtro), en orden alfabético. */
  get categoriasEnUso(): string[] {
    return [...new Set(this.tasks.map(t => t.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  }

  /** Sugerencias de categoría: las habituales más las que ya usa el usuario. */
  get categorias(): string[] {
    return [...new Set([...CATEGORIAS_SUGERIDAS, ...this.tasks.map(t => t.category).filter(Boolean)])];
  }

  ngOnInit(): void {
    this.loadTasks();
    // App de Android: al volver a ella, trae lo que haya cambiado desde la web sin molestar en pantalla.
    this.destroyRef.onDestroy(this.appNativa.alReanudar(() => this.refrescar()));
  }

  private refrescar(): void {
    if (this.isLoading || this.editingId !== null) return;
    this.taskService.getTasks().subscribe({
      next: (data) => {
        this.tasks = data;
        this.errorMessage = '';
        this.cdr.markForCheck();
      },
      error: () => {},  // sin conexión se queda la lista que ya había
    });
  }

  /** Sesión de la cuenta de demostración: se muestra un aviso y la invitación a registrarse. */
  readonly esDemo = this.authService.isDemo();

  onLogout(): void {
    this.authService.logout();
  }

  /** Desde la demo: cierra esa sesión y lleva al registro. */
  crearCuenta(): void {
    this.authService.logout('/register');
  }

  // Carga inicial de tareas desde FastAPI
  loadTasks(): void {
    this.isLoading = true;
    this.taskService.getTasks().subscribe({
      next: (data) => {
        this.tasks = data;
        this.isLoading = false;
        this.cdr.markForCheck();
      },
      error: (err) => {
        console.error('Error al cargar tareas:', err);
        this.errorMessage = 'No se pudieron cargar las tareas. Asegúrate de que el backend esté corriendo.';
        this.isLoading = false;
        this.cdr.markForCheck();
      }
    });
  }

  // Método público para agregar la nueva tarea creada sin recargar la página
  addTaskToList(newTask: Task): void {
    this.tasks = [newTask, ...this.tasks]; // La agrega al principio de la lista
    this.cdr.markForCheck();
  }

  // Cambiar estado completada/pendiente (PATCH) con actualización en tiempo real
  toggleStatus(task: Task): void {
    const updatedStatus = !task.completed;
    this.taskService.toggleTaskStatus(task.id, updatedStatus).subscribe({
      next: ({ siguiente, ...updatedTask }) => {
        // Nueva referencia de la lista y de la tarea para que la vista se actualice
        this.tasks = this.tasks.map(t => (t.id === updatedTask.id ? updatedTask : t));
        // Tarea recurrente completada: el backend creó la repetición siguiente.
        if (siguiente) this.tasks = [siguiente, ...this.tasks];
        this.cdr.markForCheck();

        this.notify.success(
          siguiente
            ? `✅ Completada. 🔁 Próxima: ${describirFecha(siguiente.due_date).texto}`
            : updatedTask.completed ? '✅ Tarea marcada como completada' : '📌 Tarea marcada como pendiente'
        );
      },
      error: (err) => {
        console.error('Error al actualizar estado:', err);
        this.notify.error('❌ Error al cambiar el estado de la tarea');
      }
    });
  }

  // Pedir otro consejo a la IA (uno a la vez: cada petición gasta cuota de Gemini)
  regenerandoId: number | null = null;

  pedirOtroConsejo(task: Task): void {
    if (this.regenerandoId !== null) return;
    this.regenerandoId = task.id;
    this.taskService.regenerarConsejo(task.id).subscribe({
      next: (actualizada) => {
        this.tasks = this.tasks.map(t => (t.id === actualizada.id ? actualizada : t));
        this.regenerandoId = null;
        this.cdr.markForCheck();
        this.notify.success('🤖 Nuevo consejo listo');
      },
      error: (err) => {
        this.regenerandoId = null;
        this.cdr.markForCheck();
        // 429 (límite o cuota), 503 (IA saturada), 502…: el backend explica el motivo en español.
        const motivo = typeof err?.error?.detail === 'string' ? err.error.detail : null;
        this.notify.error(motivo ? `⏳ ${motivo}` : '❌ No se pudo obtener otro consejo');
      }
    });
  }

  startEdit(task: Task): void {
    this.editingId = task.id;
    this.draft = {
      title: task.title,
      due_date: task.due_date ?? '',
      category: task.category,
      // Tareas antiguas pueden traer una prioridad fuera de la lista: se propone "Media".
      priority: PRIORIDADES.includes(task.priority) ? task.priority : 'Media',
      recurrence: task.recurrence ?? '',
    };
  }

  cancelEdit(): void {
    if (this.isSaving) return;
    this.editingId = null;
  }

  // Guardar edición (PUT): solo se envían los campos que cambiaron.
  saveEdit(task: Task): void {
    const title = this.draft.title.trim();
    const category = this.draft.category.trim();
    if (!title || !category) {
      this.notify.error('⚠️ El título y la categoría no pueden quedar vacíos');
      return;
    }

    const cambios: TaskUpdateRequest = {};
    if (title !== task.title) cambios.title = title;
    if (category !== task.category) cambios.category = category;
    if (this.draft.priority !== task.priority) cambios.priority = this.draft.priority;
    const dueDate = this.draft.due_date || null;
    if (dueDate !== task.due_date) cambios.due_date = dueDate;
    const recurrence = this.draft.recurrence || null;
    if (recurrence !== (task.recurrence ?? null)) cambios.recurrence = recurrence;
    if (recurrence && !dueDate) {
      this.notify.error('⚠️ Una tarea que se repite necesita una fecha');
      return;
    }

    if (Object.keys(cambios).length === 0) {
      this.editingId = null;
      return;
    }

    this.isSaving = true;
    this.taskService.updateTask(task.id, cambios).subscribe({
      next: (updatedTask) => {
        this.tasks = this.tasks.map(t => (t.id === updatedTask.id ? updatedTask : t));
        this.editingId = null;
        this.isSaving = false;
        this.cdr.markForCheck();
        this.notify.success('✏️ Tarea actualizada');
      },
      error: (err) => {
        console.error('Error al actualizar la tarea:', err);
        this.isSaving = false;
        this.cdr.markForCheck();
        // 422: la validación del backend explica qué campo está mal.
        const detalle = err?.status === 422 ? err.error?.detail?.[0]?.msg : null;
        this.notify.error(detalle ? `⚠️ ${String(detalle).replace(/^Value error, /, '')}`
                                  : '❌ No se pudo guardar la tarea');
      }
    });
  }

  // Eliminar tarea (DELETE) con actualización en tiempo real
  deleteTask(id: number): void {
    if (!confirm('¿Estás seguro de que deseas eliminar esta tarea?')) return;

    const startTime = performance.now();

    this.taskService.deleteTask(id).subscribe({
      next: () => {
        const endTime = performance.now();
        const duration = ((endTime - startTime) / 1000).toFixed(2);

        // Filtramos el arreglo (crea una nueva referencia de la lista)
        this.tasks = this.tasks.filter(t => t.id !== id);
        this.cdr.markForCheck();

        this.notify.success(`🗑️ Tarea eliminada correctamente en ${duration}s`);
      },
      error: (err) => {
        console.error('Error al eliminar tarea:', err);
        this.notify.error('❌ Error al eliminar la tarea');
      }
    });
  }
}
