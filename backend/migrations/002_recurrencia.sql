-- Tareas recurrentes (backend/recurrencia.py): 'diaria', 'semanal', 'mensual' o NULL.
-- Se aplica sola al arrancar el backend (database.aplicar_migraciones). Idempotente.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recurrence VARCHAR(20) NULL;
