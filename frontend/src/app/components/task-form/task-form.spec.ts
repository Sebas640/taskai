import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TaskFormComponent } from './task-form';
import { NotificationService } from '../../services/notification';
import { environment } from '../../../environments/environment';

describe('TaskFormComponent', () => {
  let component: TaskFormComponent;
  let fixture: ComponentFixture<TaskFormComponent>;
  let backend: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TaskFormComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(TaskFormComponent);
    component = fixture.componentInstance;
    backend = TestBed.inject(HttpTestingController);
    await fixture.whenStable();
  });

  afterEach(() => backend.verify());

  it('no envía texto vacío', () => {
    component.taskText = '   ';
    component.onSubmit();
    backend.expectNone(`${environment.apiUrl}/process-task`);
  });

  it('muestra el motivo que da el backend cuando la IA está saturada (503)', () => {
    component.taskText = 'Mañana entrego el informe';
    component.onSubmit();
    backend.expectOne(`${environment.apiUrl}/process-task`)
      .flush({ detail: 'La IA está saturada.' }, { status: 503, statusText: 'Unavailable' });
    expect(component.errorMessage).toBe('La IA está saturada.');
    expect(TestBed.inject(NotificationService).current()?.type).toBe('error');
  });
});
