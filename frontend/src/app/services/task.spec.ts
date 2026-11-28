import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TaskService } from './task';
import { environment } from '../../environments/environment';

describe('TaskService', () => {
  let service: TaskService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(TaskService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('usa los endpoints y métodos de la API', () => {
    const api = environment.apiUrl;
    service.getTasks().subscribe();
    service.processTask('Mañana gimnasio').subscribe();
    service.updateTask(3, { priority: 'Alta' }).subscribe();
    service.toggleTaskStatus(3, true).subscribe();
    service.deleteTask(3).subscribe();

    expect(backend.expectOne({ method: 'GET', url: `${api}/tasks` })).toBeTruthy();
    expect(backend.expectOne({ method: 'POST', url: `${api}/process-task` }).request.body).toEqual({ text: 'Mañana gimnasio' });
    expect(backend.expectOne({ method: 'PUT', url: `${api}/tasks/3` }).request.body).toEqual({ priority: 'Alta' });
    expect(backend.expectOne({ method: 'PATCH', url: `${api}/tasks/3/toggle` })).toBeTruthy();
    expect(backend.expectOne({ method: 'DELETE', url: `${api}/tasks/3` })).toBeTruthy();
  });
});
