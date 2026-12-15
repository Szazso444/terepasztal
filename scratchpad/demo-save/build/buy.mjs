// Buy every chunk within RING rings of the start chunk through the game's own purchase, riding its reloads.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const RING = Number(process.argv[2] ?? 2);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('5173'));
const ready = async () => {
  await page.waitForFunction(() => window.game && window.game.fleet && window.game.regions && (!document.getElementById('loading-screen') || /Click to begin/.test(document.getElementById('loading-screen').innerText)), null, { timeout: 300000 });
  if (await page.evaluate(() => !!document.getElementById('loading-screen'))) { await page.mouse.click(800, 450); await page.waitForTimeout(1500); }
};
for (let round = 0; round < 60; round++) {
  await ready();
  const r = await page.evaluate((RING) => {
    const g = window.game;
    g.settings.autosave = false;
    g.economy.money = 5e7;
    const R = g.regions, rx = g.map.regionsX;
    const start = R.tiers.indexOf(0);
    const sx = start % rx, sy = Math.floor(start / rx);
    let bought = 0;
    for (let i = 0; i < R.unlocked.length; i++) {
      const d = Math.max(Math.abs((i % rx) - sx), Math.abs(Math.floor(i / rx) - sy));
      if (d > RING || R.unlocked[i] || !R.isRevealed(i)) continue;
      const mark = performance.now();
      if (g.buyChunk(i, true)) { bought++; return { bought, i, owned: R.ownedCount(), map: g.map.w, reloading: true }; }
    }
    return { bought, owned: R.ownedCount(), map: g.map.w, total: R.unlocked.length };
  }, RING);
  console.log(JSON.stringify(r));
  if (!r.bought) break;
  await page.waitForTimeout(2500);
}
await browser.close();
