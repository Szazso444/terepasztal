// Supervisor render driver for cloud runs: shows a built game in headless Chrome on the software renderer, no server.
// Chrome's requests to ORIGIN are answered from a dist folder on disk over the DevTools protocol.
//
//   node drive.mjs <distDir> <script.mjs> <outDir>        (CHROME=<binary> and PORT=<n> are optional)
//
// The script's default export gets an api: nav(hash), ev(expr), shot(name), move/down/up/click,
// drag(from, to, {shift, steps, button}), key(code, {key, shift}), sleep(ms), log(...).
/* global WebSocket */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [distArg, scriptArg, outArg] = process.argv.slice(2);
const dist = resolve(distArg);
const out = resolve(outArg ?? 'out');
mkdirSync(out, { recursive: true });
const ORIGIN = 'http://localhost:5399';
// 0: Chrome picks a free port and writes it into its profile, so runs side by side cannot collide
const PORT = Number(process.env.PORT ?? 0);
const CHROME =
  process.env.CHROME ??
  ['/usr/bin/google-chrome', '/opt/pw-browsers/chromium', '/usr/bin/chromium'].find(existsSync) ??
  'google-chrome';
const PROFILE = mkdtempSync(join(tmpdir(), 'render-chrome-'));
const W = 1600;
const H = 1000;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
  '.txt': 'text/plain',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(
  CHROME,
  [
    ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    '--headless=new',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    `--window-size=${W},${H}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    // no calls home from the browser itself
    '--disable-background-networking',
    '--disable-component-update',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
let code = 0;
try {
  let targets;
  let port = PORT;
  for (let i = 0; i < 60 && !targets; i++) {
    try {
      if (!port) port = Number(readFileSync(join(PROFILE, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    } catch {
      await sleep(250);
    }
  }
  if (!targets) throw new Error('Chrome did not answer');
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let nextId = 0;
  const pending = new Map();
  const consoleLines = [];
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++nextId;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) {
      const p = pending.get(d.id);
      pending.delete(d.id);
      if (d.error) p.rej(new Error(JSON.stringify(d.error)));
      else p.res(d.result);
      return;
    }
    if (d.method === 'Fetch.requestPaused') {
      const { requestId, request } = d.params;
      const u = new URL(request.url);
      let rel = decodeURIComponent(u.pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      const file = join(dist, rel);
      if (file.startsWith(dist) && existsSync(file) && statSync(file).isFile()) {
        send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 200,
          responseHeaders: [
            { name: 'Content-Type', value: MIME[extname(file).toLowerCase()] ?? 'application/octet-stream' },
            { name: 'Cache-Control', value: 'no-store' },
          ],
          body: readFileSync(file).toString('base64'),
        }).catch(() => {});
      } else {
        consoleLines.push(`404 ${rel}`);
        send('Fetch.fulfillRequest', { requestId, responseCode: 404, body: '' }).catch(() => {});
      }
    } else if (d.method === 'Runtime.consoleAPICalled') {
      if (d.params.type === 'error' || d.params.type === 'warning')
        consoleLines.push(
          `${d.params.type}: ${d.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`.slice(0, 400),
        );
    } else if (d.method === 'Runtime.exceptionThrown') {
      consoleLines.push(
        `exception: ${d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text}`.slice(0, 600),
      );
    }
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: `${ORIGIN}/*` }] });
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 120000 });
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  let mods = 0;
  const mouse = (type, x, y, extra = {}) =>
    send('Input.dispatchMouseEvent', { type, x, y, modifiers: mods, ...extra });
  const api = {
    out,
    sleep,
    ev,
    send,
    log: (...a) => console.log(...a),
    consoleLines,
    async nav(hash = '') {
      await send('Page.navigate', { url: 'about:blank' });
      await sleep(200);
      await send('Page.navigate', { url: `${ORIGIN}/${hash}` });
      for (let i = 0; i < 240; i++) {
        await sleep(500);
        if (await ev('!!window.game').catch(() => false)) break;
      }
      for (let i = 0; i < 240; i++) {
        const st = await ev("(()=>{const s=document.getElementById('loading-screen');return !s?'gone':s.classList.contains('ls-ready')?'ready':'wait'})()");
        if (st === 'gone') break;
        if (st === 'ready') await api.click(800, 500);
        await sleep(500);
      }
      await sleep(1000);
    },
    async shot(name, clip) {
      const r = await send('Page.captureScreenshot', {
        format: 'png',
        ...(clip ? { clip: { ...clip, scale: clip.scale ?? 1 } } : {}),
      });
      const f = join(out, `${name}.png`);
      writeFileSync(f, Buffer.from(r.data, 'base64'));
      return f;
    },
    move: (x, y, buttons = 0) => mouse('mouseMoved', x, y, { buttons }),
    down: (x, y, button = 'left') =>
      mouse('mousePressed', x, y, { button, buttons: button === 'left' ? 1 : 2, clickCount: 1 }),
    up: (x, y, button = 'left') => mouse('mouseReleased', x, y, { button, buttons: 0, clickCount: 1 }),
    async click(x, y, button = 'left') {
      await api.move(x, y);
      await sleep(60);
      await api.down(x, y, button);
      await sleep(40);
      await api.up(x, y, button);
      await sleep(120);
    },
    async drag(a, b, { shift = false, steps = 12, button = 'left' } = {}) {
      mods = shift ? 8 : 0;
      if (shift)
        await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: 8 });
      await api.move(a[0], a[1]);
      await sleep(60);
      await api.down(a[0], a[1], button);
      for (let i = 1; i <= steps; i++) {
        await api.move(a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps, button === 'left' ? 1 : 2);
        await sleep(30);
      }
      await sleep(80);
      await api.up(b[0], b[1], button);
      if (shift)
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
      mods = 0;
      await sleep(150);
    },
    async key(codeName, { key = codeName, vk = 0, shift = false } = {}) {
      const p = { key, code: codeName, windowsVirtualKeyCode: vk, modifiers: shift ? 8 : 0 };
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...p });
      if (key.length === 1) await send('Input.dispatchKeyEvent', { type: 'char', text: key, ...p });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
      await sleep(80);
    },
  };
  const script = (await import(pathToFileURL(resolve(scriptArg)).href)).default;
  await script(api);
  if (consoleLines.length) console.log('--- console ---\n' + [...new Set(consoleLines)].slice(0, 40).join('\n'));
} catch (e) {
  console.error('DRIVE ERROR', e);
  code = 1;
} finally {
  chrome.kill();
  setTimeout(() => {
    try {
      rmSync(PROFILE, { recursive: true, force: true });
    } catch {}
    process.exit(code);
  }, 1500);
}
