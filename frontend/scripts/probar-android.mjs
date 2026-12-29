// Prueba la app en un Android conectado por adb (en CI, un emulador): login, permiso, aviso y salida.
// Necesita el APK de pruebas instalado y un backend local; lo prepara todo .github/workflows/android.yml.
// Uso: node scripts/probar-android.mjs <carpeta_capturas>
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = 'io.github.sebas640.taskai';
const API = 'http://localhost:8000/api';
const CUENTA = { email: 'prueba.android@example.com', password: 'solo-para-la-prueba' };
const SALIDA = process.argv[2];
mkdirSync(SALIDA, { recursive: true });

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 64e6 });
const shell = (cmd) => adb('shell', cmd);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const captura = (nombre) =>
  writeFileSync(join(SALIDA, nombre + '.png'), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));

/** Repite hasta que la función devuelva algo; si no, falla con el motivo y una captura. */
async function hasta(que, fn, segundos = 30) {
  let ultimo;
  for (const fin = Date.now() + segundos * 1000; Date.now() < fin; await espera(500)) {
    try { ultimo = await fn(); if (ultimo) { console.log('OK  ', que); return ultimo; } } catch (e) { ultimo = e.message; }
  }
  captura('fallo');
  throw new Error(`No se cumplió: ${que} (último valor: ${JSON.stringify(ultimo)})`);
}

/** Ejecuta JavaScript dentro de la app (solo el APK de pruebas lo permite). */
async function conectar() {
  const pid = await hasta('la app está en marcha', () => shell(`pidof ${APP} || true`).trim());
  adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`);
  const pagina = await hasta('el WebView responde', async () =>
    (await (await fetch('http://127.0.0.1:9222/json/list')).json()).find((t) => t.type === 'page' && t.url.startsWith('https://localhost')));
  const ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise((r, x) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', x, { once: true }); });
  const pendientes = new Map();
  let id = 0;
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); pendientes.get(m.id)?.(m); pendientes.delete(m.id); });
  return (expression) => new Promise((res, rej) => {
    pendientes.set(++id, (m) => m.result?.exceptionDetails || m.error
      ? rej(new Error(JSON.stringify(m.error ?? m.result.exceptionDetails))) : res(m.result.result.value));
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
}

const api = async (ruta, opciones) => {
  const r = await fetch(API + ruta, opciones);
  if (!r.ok) throw new Error(`${ruta}: ${r.status} ${await r.text()}`);
  return r.json();
};
const json = { 'Content-Type': 'application/json' };

// --- Datos: el móvil marca las 7:00 y hay una tarea para mañana, así que el aviso toca a las 8:00 ---
adb('root'); adb('wait-for-device');
adb('reverse', 'tcp:8000', 'tcp:8000');  // después de root: reiniciar adbd borra los túneles
shell('settings put global auto_time 0');
const hoy = new Date().toISOString().slice(0, 10);
const ponerHora = (hhmm) => shell(`date -u ${hoy.slice(5, 7)}${hoy.slice(8, 10)}${hhmm}${hoy.slice(0, 4)}.00 && am broadcast -a android.intent.action.TIME_SET > /dev/null`);
shell('setprop persist.sys.timezone UTC');
ponerHora('0700');
const manana = new Date(Date.parse(hoy) + 86_400_000).toISOString().slice(0, 10);

await api('/auth/register', { method: 'POST', headers: json, body: JSON.stringify({ ...CUENTA, full_name: 'Prueba Android' }) });
const { access_token } = await api('/auth/login', { method: 'POST', body: new URLSearchParams({ username: CUENTA.email, password: CUENTA.password }) });
execFileSync('psql', [process.env.DATABASE_URL, '-c',
  `INSERT INTO tasks (title, due_date, category, priority, completed, owner_id)
   SELECT 'Entregar el informe', '${manana}', 'Trabajo', 'Alta', false, id FROM users WHERE email = '${CUENTA.email}'`]);
if ((await api('/tasks', { headers: { Authorization: `Bearer ${access_token}` } })).length !== 1) throw new Error('no se creó la tarea');

// --- 1. Arranque y login ---
shell(`am start -W -n ${APP}/.MainActivity`);
await espera(1500);
let js = await conectar();
await hasta('arranca en el login, no en la portada', () => js(`location.pathname === '/login' && !!document.querySelector('form')`));
captura('1-login');
await js(`(() => { const poner = (s, v) => { const i = document.querySelector(s); i.value = v; i.dispatchEvent(new Event('input')); };
  poner('input[type=email]', '${CUENTA.email}'); poner('input[type=password]', '${CUENTA.password}');
  setTimeout(() => document.querySelector('form button[type=submit]').click(), 300); })()`);
await hasta('muestra la tarea', () => js(`document.querySelector('.task-title')?.textContent.includes('Entregar el informe')`));

// --- 2. Permiso de notificaciones (diálogo de Android) ---
const boton = await hasta('Android pide permiso para notificar', () => {
  shell('uiautomator dump /sdcard/v.xml');
  return /resource-id="[^"]*permission_allow_button"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(shell('cat /sdcard/v.xml'))?.slice(1).map(Number);
});
captura('2-permiso');
shell(`input tap ${(boton[0] + boton[2]) / 2} ${(boton[1] + boton[3]) / 2}`);
// getAll y no getPending: este último cuenta también las notificaciones ya mostradas que siguen a la vista.
const PENDIENTES = `Capacitor.Plugins.LocalNotifications.getAll({ state: 'SCHEDULED' }).then(r => r.notifications.length)`;
await hasta('programa los dos avisos (víspera y mismo día)', async () => (await js(PENDIENTES)) === 2);
await espera(5500);  // que se vaya el saludo
captura('3-tareas');
const alarmaExacta = shell(`dumpsys package ${APP}`).includes('SCHEDULE_EXACT_ALARM');
if (alarmaExacta) throw new Error('la app no debería pedir alarmas exactas');

// --- 3. Botón atrás: desde las tareas sale de la app, no vuelve al login ---
const enPrimerPlano = () => /(?:topResumedActivity|mResumedActivity)[^\n]*/.exec(shell('dumpsys activity activities'))?.[0].includes(APP);
shell('input keyevent KEYCODE_BACK');
await hasta('el botón atrás sale de la app', () => !enPrimerPlano());

// --- 4. Con la app cerrada, a la hora del aviso ---
ponerHora('0930');  // con margen: las alarmas no exactas pueden retrasarse hasta una hora
await hasta('llega la notificación', () => {
  const n = shell('dumpsys notification --noredact');
  return n.includes('Entregar el informe') && n.includes('recordatorios');
}, 60);
shell('cmd statusbar expand-notifications');
await espera(2000);
captura('4-notificacion');
shell('cmd statusbar collapse');

// --- 5. Al volver y cerrar sesión no queda ningún aviso ---
shell(`am start -W -n ${APP}/.MainActivity`);
js = await conectar();
await hasta('sigue con la sesión abierta', () => js(`location.pathname === '/tasks'`));
await hasta('queda programado el aviso del mismo día', async () => (await js(PENDIENTES)) === 1);
await js(`document.querySelector('.btn-logout').click()`);
await hasta('cerrar sesión lleva al login', () => js(`location.pathname === '/login'`));
await hasta('cerrar sesión borra los avisos futuros', async () => (await js(PENDIENTES)) === 0);
await hasta('y quita la notificación que estaba a la vista', () => !shell('cmd notification list').includes(APP));
console.log('TODO CORRECTO');
process.exit(0);
