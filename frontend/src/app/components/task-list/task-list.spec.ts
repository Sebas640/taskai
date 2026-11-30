import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TaskListComponent } from './task-list';
import { Task } from '../../models/task';
import { environment } from '../../../environments/environment';

const TAREA: Task = {
  id: 7, title: 'Revisar informe', due_date: '2026-12-01', category: 'Trabajo', priority: 'Urgente',
  completed: false, ai_analysis: 'Empieza hoy.',
};

describe('TaskListComponent', () => {
  let component: TaskListComponent;
  let fixture: ComponentFixture<TaskListComponent>;
  let backend: HttpTestingController;
  const url = `${environment.apiUrl}/tasks`;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TaskListComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(TaskListComponent);
    component = fixture.componentInstance;
    backend = TestBed.inject(HttpTestingController);
    fixture.detectChanges();  // ngOnInit → GET /tasks
    backend.expectOne(url).flush([TAREA]);
    await fixture.whenStable();
  });

  afterEach(() => backend.verify());

  it('pinta las tareas recibidas', () => {
    expect((fixture.nativeElement as HTMLElement).querySelector('.task-title')?.textContent).toContain('Revisar informe');
  });

  it('al editar propone "Media" si la prioridad guardada no es válida', () => {
    component.startEdit(TAREA);
    expect(component.draft).toEqual({ title: 'Revisar informe', due_date: '2026-12-01', category: 'Trabajo', priority: 'Media' });
  });

  it('guarda solo los campos que cambiaron y actualiza la tarjeta', () => {
    component.startEdit(TAREA);
    component.draft.title = '  Revisar informe final ';
    component.draft.due_date = '';  // quitar la fecha
    component.saveEdit(TAREA);

    const put = backend.expectOne(`${url}/7`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ title: 'Revisar informe final', priority: 'Media', due_date: null });
    put.flush({ ...TAREA, title: 'Revisar informe final', priority: 'Media', due_date: null });

    expect(component.editingId).toBeNull();
    expect(component.tasks[0].title).toBe('Revisar informe final');
  });

  it('sin cambios no llama al backend', () => {
    const normal = { ...TAREA, priority: 'Alta' };
    component.startEdit(normal);
    component.saveEdit(normal);
    backend.expectNone(`${url}/7`);
    expect(component.editingId).toBeNull();
  });

  it('los filtros ocultan tareas y avisan si no queda ninguna', async () => {
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector('app-task-filters')).not.toBeNull();

    component.filters = { ...component.filters, estado: 'completadas' };
    fixture.changeDetectorRef.markForCheck();
    await fixture.whenStable();
    expect(html.querySelectorAll('.task-card').length).toBe(0);
    expect(html.textContent).toContain('Ninguna tarea coincide');
  });

  it('no envía un título vacío', () => {
    component.startEdit(TAREA);
    component.draft.title = '   ';
    component.saveEdit(TAREA);
    backend.expectNone(`${url}/7`);
    expect(component.editingId).toBe(7);  // el formulario sigue abierto
  });
});
