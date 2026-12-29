import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TaskListComponent } from './task-list';
import { Task } from '../../models/task';
import { environment } from '../../../environments/environment';
import { NotificationService } from '../../services/notification';
import { RecordatoriosService } from '../../services/recordatorios';
import { SIN_AVISO_LENTO } from '../../interceptors/slow-server.interceptor';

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

  it('reprograma los avisos del móvil al cambiar la lista, y ninguno si ya no hay sesión', () => {
    const sincronizar = vi.spyOn(TestBed.inject(RecordatoriosService), 'sincronizar');
    localStorage.setItem('access_token', 'x');
    component.addTaskToList({ ...TAREA, id: 8 });
    expect(sincronizar.mock.lastCall?.[0].map(t => t.id)).toEqual([8, 7]);

    localStorage.removeItem('access_token');
    component.addTaskToList({ ...TAREA, id: 9 });
    expect(sincronizar.mock.lastCall?.[0]).toEqual([]);
  });

  it('al editar propone "Media" si la prioridad guardada no es válida', () => {
    component.startEdit(TAREA);
    expect(component.draft).toEqual({ title: 'Revisar informe', due_date: '2026-12-01', category: 'Trabajo', priority: 'Media', recurrence: '' });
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

  it('al completar una recurrente añade la repetición siguiente y la anuncia', () => {
    const gym: Task = { ...TAREA, id: 7, recurrence: 'semanal', priority: 'Media' };
    component.tasks = [gym];
    component.toggleStatus(gym);
    const siguiente: Task = { ...gym, id: 8, due_date: '2026-12-08' };
    backend.expectOne(`${url}/7/toggle`).flush({ ...gym, completed: true, recurrence: null, siguiente });

    expect(component.tasks.map(t => t.id)).toEqual([8, 7]);
    expect(component.tasks[1].completed).toBe(true);
    expect(TestBed.inject(NotificationService).current()?.text).toContain('Próxima');
  });

  it('envía la repetición al editar y exige fecha para repetir', () => {
    const normal = { ...TAREA, priority: 'Media' };
    component.startEdit(normal);
    component.draft.recurrence = 'mensual';
    component.saveEdit(normal);
    expect(backend.expectOne(`${url}/7`).request.body).toEqual({ recurrence: 'mensual' });

    component.startEdit(normal);
    component.draft.recurrence = 'semanal';
    component.draft.due_date = '';
    component.saveEdit(normal);
    backend.expectNone(`${url}/7`);
    expect(component.editingId).toBe(7);
  });

  it('pide otro consejo y lo muestra en la tarjeta', () => {
    component.pedirOtroConsejo(TAREA);
    expect(component.regenerandoId).toBe(7);
    component.pedirOtroConsejo(TAREA);  // un segundo clic mientras piensa no lanza otra petición
    const req = backend.expectOne(`${url}/7/consejo`);
    expect(req.request.method).toBe('POST');
    expect(req.request.context.get(SIN_AVISO_LENTO)).toBe(true);  // la espera la explica "Pensando…"
    req.flush({ ...TAREA, ai_analysis: 'Explícalo en voz alta.' });

    expect(component.regenerandoId).toBeNull();
    expect(component.tasks[0].ai_analysis).toBe('Explícalo en voz alta.');
  });

  it('si la IA no puede, conserva el consejo y explica el motivo', () => {
    component.pedirOtroConsejo(TAREA);
    backend.expectOne(`${url}/7/consejo`)
      .flush({ detail: 'La IA está saturada en este momento.' }, { status: 503, statusText: 'Unavailable' });
    expect(component.tasks[0].ai_analysis).toBe('Empieza hoy.');
    expect(TestBed.inject(NotificationService).current()?.text).toContain('saturada');
  });

  it('no envía un título vacío', () => {
    component.startEdit(TAREA);
    component.draft.title = '   ';
    component.saveEdit(TAREA);
    backend.expectNone(`${url}/7`);
    expect(component.editingId).toBe(7);  // el formulario sigue abierto
  });
});
