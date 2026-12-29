import { planificarRecordatorios } from '../models/recordatorios';
import { Task } from '../models/task';
import { esMasNueva } from './app-instalable';
import { RecordatoriosService } from './recordatorios';

const tarea = (id: number, due_date: string | null, completed = false): Task =>
  ({ id, title: `Tarea ${id}`, due_date, category: 'Trabajo', priority: 'Media', completed });

describe('Plan de recordatorios', () => {
  const ahora = new Date(2026, 11, 10, 9, 0);  // 10 de diciembre, 9:00: el aviso de las 8:00 ya pasó

  it('avisa a las 8:00 del día anterior y del mismo día', () => {
    const plan = planificarRecordatorios([tarea(3, '2026-12-15')], ahora);
    expect(plan.map(r => [r.id, r.title, r.at])).toEqual([
      [6, '🔔 Para mañana', new Date(2026, 11, 14, 8)],
      [7, '⏰ Para hoy', new Date(2026, 11, 15, 8)],
    ]);
    expect(plan[0].body).toBe('Tarea 3');
  });

  it('descarta los avisos ya pasados, las completadas y las que no tienen fecha', () => {
    const plan = planificarRecordatorios(
      [tarea(1, '2026-12-10'), tarea(2, '2026-12-11'), tarea(3, '2026-12-20', true), tarea(4, null)], ahora);
    expect(plan.map(r => r.id)).toEqual([5]);  // solo el "Hoy" de la tarea 2
  });

  it('el día anterior al 1 de mes es el último del mes previo', () => {
    expect(planificarRecordatorios([tarea(1, '2027-01-01')], ahora)[0].at).toEqual(new Date(2026, 11, 31, 8));
  });

  it('con muchas tareas programa solo los avisos más cercanos', () => {
    const muchas = Array.from({ length: 80 }, (_, i) => tarea(i + 1, `2027-02-${String(28 - (i % 28)).padStart(2, '0')}`));
    const plan = planificarRecordatorios(muchas, ahora);
    expect(plan.length).toBe(100);
    expect(plan[0].at).toEqual(new Date(2027, 0, 31, 8));
  });
});

describe('RecordatoriosService', () => {
  function crear(permiso: string, respuesta = permiso) {
    const plugin = {
      cancelAll: vi.fn().mockResolvedValue(undefined),
      removeAllDeliveredNotifications: vi.fn().mockResolvedValue(undefined),
      createChannel: vi.fn().mockResolvedValue(undefined),
      checkPermissions: vi.fn().mockResolvedValue({ display: permiso }),
      requestPermissions: vi.fn().mockResolvedValue({ display: respuesta }),
      schedule: vi.fn().mockResolvedValue({ notifications: [] }),
    };
    const servicio = new RecordatoriosService();
    servicio.activo = true;
    servicio.plugin = plugin as unknown as RecordatoriosService['plugin'];
    return { servicio, plugin };
  }
  const futura = tarea(5, '2099-01-10');

  it('en la web no hace nada', async () => {
    const { servicio, plugin } = crear('granted');
    servicio.activo = false;
    await servicio.sincronizar([futura]);
    expect(plugin.cancelAll).not.toHaveBeenCalled();
  });

  it('pide permiso la primera vez y programa sin alarmas exactas', async () => {
    const { servicio, plugin } = crear('prompt', 'granted');
    await servicio.sincronizar([futura]);
    expect(plugin.cancelAll).toHaveBeenCalledOnce();
    const { notifications } = plugin.schedule.mock.calls[0][0];
    expect(notifications.map((n: { id: number }) => n.id)).toEqual([10, 11]);
    expect(notifications[0].isExactNotification).toBe(false);
  });

  it('si el permiso está denegado no insiste ni programa', async () => {
    const { servicio, plugin } = crear('denied');
    await servicio.sincronizar([futura]);
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
    expect(plugin.schedule).not.toHaveBeenCalled();
  });

  it('al cerrar sesión borra los avisos, también los que están a la vista, sin pedir permiso', async () => {
    const { servicio, plugin } = crear('prompt');
    await servicio.cancelar();
    expect(plugin.cancelAll).toHaveBeenCalledOnce();
    expect(plugin.removeAllDeliveredNotifications).toHaveBeenCalledOnce();
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
  });
});

describe('Versión nueva de la app', () => {
  it('compara la etiqueta del release con la versión instalada', () => {
    expect(esMasNueva('app-v2.0.1', '2.0.0')).toBe(true);
    expect(esMasNueva('app-v2.10.0', '2.9.0')).toBe(true);
    expect(esMasNueva('app-v2.0.0', '2.0.0')).toBe(false);
    expect(esMasNueva('app-v1.0.0', '2.0.0')).toBe(false);
    expect(esMasNueva(undefined, '2.0.0')).toBe(false);  // GitHub no respondió lo esperado
  });
});
