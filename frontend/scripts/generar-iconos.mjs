// Genera los PNG de la PWA (public/icons) desde public/icons/icon.svg con Edge headless + CDP.
// Desde frontend/:  node scripts/generar-iconos.mjs public/icons/icon.svg public/icons
// Requiere Node 22+ (WebSocket global) y Microsoft Edge en la ruta de Windows de abajo.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [, , SVG, SALIDA] = process.argv;
const svg = readFileSync(SVG, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const interior = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

// Maskable / Apple: fondo a sangre (sin esquinas transparentes) y el dibujo reducido al 80 % para
// quedar dentro de la zona segura circular de Android (radio 40 %).
const aSangre = (escala) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#0b0f19"/>
  <g transform="translate(256 256) scale(${escala}) translate(-256 -256)">
    ${interior.replace(/<rect width="512" height="512" rx="112" fill="#0b0f19"\/>/, '')}
  </g></svg>`;

const salidas = [
  ['icon-192.png', 192, svg],
  ['icon-512.png', 512, svg],
  ['maskable-192.png', 192, aSangre(0.8)],
  ['maskable-512.png', 512, aSangre(0.8)],
  ['apple-touch-icon.png', 180, aSangre(0.92)],
];

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const PUERTO = 9334;
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  '--headless=new', `--remote-debugging-port=${PUERTO}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'edge-iconos-'))}`,
  '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank',
], { stdio: 'ignore' });

try {
  let destino;
  for (let i = 0; i < 40 && !destino; i++) {
    await espera(250);
    try { destino = (await (await fetch(`http://127.0.0.1:${PUERTO}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  const ws = new WebSocket(destino.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pend = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  const cdp = (method, params = {}) => new Promise((res, rej) => {
    const n = ++id;
    pend.set(n, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });

  await cdp('Page.enable');
  await cdp('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  for (const [nombre, tam, codigo] of salidas) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: tam, height: tam, deviceScaleFactor: 1, mobile: false });
    const html = `<html><body style="margin:0;background:transparent">${codigo.replace('<svg ', `<svg width="${tam}" height="${tam}" `)}</body></html>`;
    await cdp('Page.navigate', { url: 'data:text/html;base64,' + Buffer.from(html).toString('base64') });
    await espera(400);
    const { data } = await cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: tam, height: tam, scale: 1 } });
    writeFileSync(join(SALIDA, nombre), Buffer.from(data, 'base64'));
    console.log('generado', nombre);
  }
  ws.close();
} finally {
  edge.kill();
}
