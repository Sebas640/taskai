-- Columnas para los recordatorios por correo del flujo de n8n (automation/).
-- Base.metadata.create_all() no añade columnas a tablas existentes: este archivo lo aplica el
-- backend al arrancar (database.aplicar_migraciones). Es idempotente: se puede ejecutar varias veces.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reminder_day_before_sent_at TIMESTAMP NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reminder_same_day_sent_at TIMESTAMP NULL;
