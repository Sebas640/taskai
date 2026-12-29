import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { planificarRecordatorios } from '../models/recordatorios';
import { Task } from '../models/task';

const CANAL = 'recordatorios';

/**
 * Notificaciones de recordatorio en la app de Android. En la web no hace nada: allí avisan los correos.
 * Las guarda y lanza el propio móvil, así que funcionan sin conexión y con la app cerrada. Por lo
 * mismo, un cambio hecho desde la web no se refleja hasta que se vuelve a abrir la app.
 */
@Injectable({ providedIn: 'root' })
export class RecordatoriosService {
  // Campos (y no llamadas directas) para poder simularlos en los tests.
  activo = Capacitor.isNativePlatform();
  plugin = LocalNotifications;
  // En cola: cada cambio borra y reprograma todo, y dos a la vez podrían mezclarse.
  private cola: Promise<void> = Promise.resolve();

  /** Deja programados exactamente los avisos de estas tareas. */
  sincronizar(tareas: Task[]): Promise<void> {
    if (!this.activo) return Promise.resolve();
    return this.enCola(async () => {
      await this.plugin.cancelAll();
      const plan = planificarRecordatorios(tareas);
      if (plan.length === 0 || !(await this.tienePermiso())) return;
      await this.plugin.createChannel({
        id: CANAL, name: 'Recordatorios de tareas', importance: 4, visibility: 0,
      });
      await this.plugin.schedule({
        notifications: plan.map(({ at, ...aviso }) => ({
          ...aviso,
          channelId: CANAL,
          schedule: { at, allowWhileIdle: true },
          // Con true (el valor por defecto) Android abriría sus ajustes de "Alarmas y recordatorios".
          isExactNotification: false,
        })),
      });
    });
  }

  /** Al cerrar sesión: ni avisos futuros ni notificaciones a la vista con tareas de esa cuenta. */
  cancelar(): Promise<void> {
    if (!this.activo) return Promise.resolve();
    return this.enCola(async () => {
      await this.plugin.cancelAll();
      await this.plugin.removeAllDeliveredNotifications();
    });
  }

  /** La primera vez que hay algo que avisar, Android 13+ pregunta. Si se rechazó, no se insiste. */
  private async tienePermiso(): Promise<boolean> {
    let { display } = await this.plugin.checkPermissions();
    if (display === 'prompt' || display === 'prompt-with-rationale') {
      ({ display } = await this.plugin.requestPermissions());
    }
    return display === 'granted';
  }

  private enCola(tarea: () => Promise<void>): Promise<void> {
    this.cola = this.cola.then(tarea).catch((e) => console.error('Error al programar los recordatorios:', e));
    return this.cola;
  }
}
