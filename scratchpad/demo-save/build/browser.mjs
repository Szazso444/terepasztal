// Long-lived headless Chromium with a CDP port, so step scripts can attach to the same page.
// These flags draw WebGL in software, for a container with no GPU (where this save was built). On a machine
// with a GPU use the flags AGENTS.md gives instead (--use-angle=d3d11 --ignore-gpu-blocklist --enable-gpu):
// SwiftShader holds every core, and its texture limit leaves the track atlas black in screenshots.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  args: ['--remote-debugging-port=9222', '--ignore-gpu-blocklist', '--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('[' + m.type() + ']', m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 600)));
await page.goto('http://127.0.0.1:5173/');
console.log('ready');
await new Promise(() => {});
