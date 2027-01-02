import { appendFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateMap } from '../world/mapgen';
import { tileLevels } from '../world/elevation';
import * as now from './groundLevels';
import * as old from './zz_old';
const out = '/tmp/claude-0/s/899592550582/scratchpad/relief-time.txt';
const MB = 1024 * 1024;
it('times', () => {
  writeFileSync(out, '');
  for (const seed of [4242, 7, 99]) {
    const L = tileLevels(generateMap(seed, { w: 352, h: 352 }));
    const all: any[] = [];
    for (let y = 0; y < 352; y += 8) for (let x = 0; x < 352; x += 8)
      all.push({ left: (x - y - 8) * 32 - 4, top: (x + y - 1) * 16 - 205, width: 520, height: 468,
        relief: now.levelSpan(L, 352, 352, { x, y, w: 8, h: 8 }) });
    const gazes: now.Gaze[] = [];
    for (const zoom of [0.263, 0.5, 0.75, 1, 1.5, 2]) for (let cx = 1; cx < 8; cx++) for (let cy = 1; cy < 8; cy++) {
      const tx = cx * 44, ty = cy * 44, x = (tx - ty) * 32, y = (tx + ty) * 16;
      gazes.push({ view: { x: x - 960 / zoom, y: y - 540 / zoom, w: 1920 / zoom, h: 1080 / zoom }, scale: zoom, panX: 0, panY: 0 });
    }
    // the old planner's most, per zoom
    for (const zoom of [0.263, 0.5, 0.75, 1, 1.5, 2]) {
      let a = 0;
      for (const g of gazes) if (g.scale === zoom) a = Math.max(a, old.planLevels(all, g).reduce((s, w) => s + old.levelBytes(520, 468, w.level), 0));
      appendFileSync(out, `seed ${seed} zoom ${zoom} oldHeld ${(a / MB).toFixed(1)}\n`);
    }
    const t = { old: [] as number[], now: [] as number[] };
    for (let round = 0; round < 12; round++)
      for (const [k, f] of round % 2 ? [['old', old.planLevels], ['now', now.planLevels]] as const : [['now', now.planLevels], ['old', old.planLevels]] as const) {
        const from = performance.now();
        for (const g of gazes) f(all, g);
        if (round >= 2) t[k].push((performance.now() - from) / gazes.length);
      }
    const med = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
    appendFileSync(out, `seed ${seed} ms a plan: old ${med(t.old).toFixed(3)} new ${med(t.now).toFixed(3)}\n`);
  }
}, 500000);
