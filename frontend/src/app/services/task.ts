import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { SIN_AVISO_LENTO } from '../interceptors/slow-server.interceptor';
import { Observable } from 'rxjs';
import { Task, TaskCreateRequest, TaskUpdateRequest, ToggleResponse } from '../models/task';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class TaskService {
  private http = inject(HttpClient);
  private apiUrl = environment.apiUrl;

  // GET: Obtener todas las tareas
  getTasks(): Observable<Task[]> {
    return this.http.get<Task[]>(`${this.apiUrl}/tasks`);
  }

  // POST: Enviar texto a la IA para crear tarea
  processTask(text: string): Observable<Task> {
    const payload: TaskCreateRequest = { text };
    return this.http.post<Task>(`${this.apiUrl}/process-task`, payload);
  }

  // PATCH: Cambiar estado (completed)
  toggleTaskStatus(id: number, completed: boolean): Observable<ToggleResponse> {
    return this.http.patch<ToggleResponse>(`${this.apiUrl}/tasks/${id}/toggle`, { completed });
  }

  // PUT: Actualización manual
  updateTask(id: number, taskData: TaskUpdateRequest): Observable<Task> {
    return this.http.put<Task>(`${this.apiUrl}/tasks/${id}`, taskData);
  }

  // POST: pedir otro consejo a la IA (devuelve la tarea con el consejo nuevo). Gemini puede tardar:
  // el botón ya dice "Pensando…", así que no se muestra el aviso de "servidor activándose".
  regenerarConsejo(id: number): Observable<Task> {
    return this.http.post<Task>(`${this.apiUrl}/tasks/${id}/consejo`, {},
      { context: new HttpContext().set(SIN_AVISO_LENTO, true) });
  }

  // DELETE: Eliminar tarea
  deleteTask(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/tasks/${id}`);
  }
}
