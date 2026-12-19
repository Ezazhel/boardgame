/**
 * Print-and-play : `npm run pnp`.
 * Lance le serveur Vite et Chrome sans fenêtre, puis écrit :
 * - print/monstres-pnp.pdf : planches A4, monstres en 3 × 3 cartes poker (63 × 88 mm), enfants en 4 × 4 mini-euro verticales (44 × 68 mm), traits de coupe ;
 * - print/cartes/NNN-nom.png : chaque carte seule, 750 × 1050 px (enfants : 680 × 1052) ;
 * - docs/regles.pdf : les règles (regles.html), avec l'index des effets.
 * Chrome : CHROME=/chemin/vers/chrome pour un autre emplacement.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'print');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333;

const server = await createServer({ root, logLevel: 'error', server: { port: 5199, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0];

const profile = mkdtempSync(join(tmpdir(), 'pnp-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--hide-scrollbars', 'about:blank'], {
  stdio: 'ignore',
});

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await new Promise((r) => setTimeout(r, 200));
    target = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json(), () => undefined);
  }
  if (!target) throw new Error('Chrome ne répond pas.');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  let seq = 0;
  const waiting = new Map();
  const events = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) {
      const { res, rej } = waiting.get(msg.id);
      waiting.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    } else if (msg.method) events.push(msg.method);
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      waiting.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  const open = async (url) => {
    events.length = 0;
    await send('Page.navigate', { url });
    while (!events.includes('Page.loadEventFired')) await new Promise((r) => setTimeout(r, 50));
    await evaluate('document.fonts.ready.then(() => true)');
  };

  await send('Page.enable');
  mkdirSync(join(out, 'cartes'), { recursive: true });

  await open(`${base}print.html`);
  const pdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
  writeFileSync(join(out, 'monstres-pnp.pdf'), Buffer.from(pdf.data, 'base64'));
  console.log('print/monstres-pnp.pdf');

  // Les règles, avec l'index des effets calculé depuis le paquet.
  await open(`${base}regles.html`);
  const rules = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
  writeFileSync(join(root, 'docs', 'regles.pdf'), Buffer.from(rules.data, 'base64'));
  console.log('docs/regles.pdf');

  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 1200, deviceScaleFactor: 1, mobile: false });
  await open(`${base}print.html?solo`);
  const rects = await evaluate(`[...document.querySelectorAll('.pnp-one')].map((e) => {
    const r = e.firstElementChild.getBoundingClientRect();
    return { file: e.dataset.file, x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
  })`);
  for (const r of rects) {
    const shot = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: { x: r.x, y: r.y, width: Math.round(r.width), height: Math.round(r.height), scale: 1 },
    });
    writeFileSync(join(out, 'cartes', `${r.file}.png`), Buffer.from(shot.data, 'base64'));
  }
  console.log(`print/cartes/ : ${rects.length} cartes`);
  ws.close();
} finally {
  const gone = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await gone;
  await server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
