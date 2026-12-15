export type Recurrencia = 'diaria' | 'semanal' | 'mensual';

export interface Task {
  id: number;
  title: string;
  due_date: string | null;
  category: string;
  priority: string;
  completed: boolean;
  ai_analysis?: string;
  recurrence?: Recurrencia | null;
}

/** Respuesta de completar/descompletar: al completar una recurrente trae la repetición siguiente. */
export interface ToggleResponse extends Task {
  siguiente?: Task | null;
}

export interface TaskCreateRequest {
  text: string;
}

export interface TaskUpdateRequest {
  title?: string;
  due_date?: string | null;
  category?: string;
  priority?: string;
  completed?: boolean;
  recurrence?: Recurrencia | null;
}
