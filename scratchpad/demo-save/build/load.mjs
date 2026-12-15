// Put a save text in the page's storage and boot into it.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const text = readFileSync(process.argv[2], 'utf8');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('5173'));
await page.evaluate((text) => { try { window.game.settings.autosave = false; window.game.app.ticker.stop(); } catch {} sessionStorage.clear(); localStorage.setItem('terepasztal.save', text); sessionStorage.setItem('terepasztal.intent', JSON.stringify({ action: 'continue' })); }, text);
await page.reload();
await page.waitForFunction(() => window.game && window.game.fleet && window.game.regions && (!document.getElementById('loading-screen') || /Click to begin/.test(document.getElementById('loading-screen').innerText)), null, { timeout: 400000 });
if (await page.evaluate(() => !!document.getElementById('loading-screen'))) { await page.mouse.click(800, 450); await page.waitForTimeout(1500); }
console.log(JSON.stringify(await page.evaluate(() => { const g = window.game; g.settings.autosave = false; g.app.ticker.stop(); g.clock.setSpeed(0); return { map: g.map.w, owned: g.regions.ownedCount(), trains: g.fleet.trains.length, stations: g.builder.stations.length, tier: g.economy.tier }; })));
await browser.close();
