import { appendFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateMap } from '../world/mapgen';
import { tileLevels } from '../world/elevation';
import { levelBytes, levelSpan, limitFor, overlaps, planLevels, type Gaze } from './groundLevels';
const out = '/tmp/claude-0/s/899592550582/scratchpad/relief-measure.txt';
it('measures', () => {
  writeFileSync(out, '');
  const MB = 1024 * 1024;
  for (const seed of [4242, 7, 99]) {
    const m = generateMap(seed, { w: 352, h: 352 });
    const L = tileLevels(m);
    const all: any[] = [];
    for (let y = 0; y < 352; y += 8) for (let x = 0; x < 352; x += 8)
      all.push({ left: (x - y - 8) * 32 - 4, top: (x + y - 1) * 16 - 205, width: 520, height: 468,
        relief: levelSpan(L, 352, 352, { x, y, w: 8, h: 8 }) });
    const n = all.filter((p) => p.relief > 0).length;
    for (const zoom of [0.263, 0.5, 0.75, 1, 1.5, 2]) {
      let worstUn = 0, maxB = 0, unBy = '', need = 0;
      for (const moving of [0, 1])
      for (let cx = 1; cx < 8; cx++) for (let cy = 1; cy < 8; cy++) {
        const tx = cx * 44, ty = cy * 44, x = (tx - ty) * 32, y = (tx + ty) * 16;
        const gaze: Gaze = { view: { x: x - 960 / zoom, y: y - 540 / zoom, w: 1920 / zoom, h: 1080 / zoom }, scale: zoom, panX: moving, panY: 0 };
        const w = planLevels(all, gaze);
        let bytes = 0, un = 0, extra = 0; const by: number[] = [0,0,0,0,0,0,0,0,0,0,0,0,0];
        all.forEach((p, i) => { bytes += levelBytes(520, 468, w[i].level);
          if (p.relief && w[i].level > 1) { un++; by[p.relief]++; extra += levelBytes(520,468,1) - levelBytes(520,468,w[i].level); } });
        maxB = Math.max(maxB, bytes);
        need = Math.max(need, bytes + extra);
        if (un > worstUn) { worstUn = un; unBy = by.join(','); }
      }
      appendFileSync(out, `seed ${seed} zoom ${zoom} relief ${n} uncovered(worst) ${worstUn} [by diff ${unBy}] heldMax ${(maxB / MB).toFixed(1)} limit ${limitFor({ scale: zoom } as Gaze) / MB} need ${(need / MB).toFixed(1)}\n`);
    }
  }
}, 500000);
