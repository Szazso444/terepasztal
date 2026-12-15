// Seed scouting for the demo save: the 7x7-chunk world of a seed as a terrain picture.
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { generateMap } from '../../../src/world/mapgen';
import { rules } from '../../../src/sim/rules';
const paramsFromRules = (size: number) => ({ w: size, h: size, waterLevel: rules.waterLevel, hillLevel: rules.hillLevel, rockLevel: rules.rockLevel, forestDensity: rules.forestDensity });

const COL: Record<number, [number, number, number]> = {
  0: [120, 170, 80], 1: [40, 100, 50], 2: [170, 150, 90], 3: [60, 110, 200],
  4: [130, 130, 130], 5: [225, 205, 140], 6: [70, 70, 75], 7: [230, 240, 250],
};
const S = 3;
const out = process.argv[2];
for (const seed of process.argv.slice(3).map(Number)) {
  const base = paramsFromRules(160);
  const ring = 1;
  const p = { ...base, w: base.w + 64 * ring, h: base.h + 64 * ring, originX: -32 * ring, originY: -32 * ring };
  const map = generateMap(seed, p, 'full');
  const png = new PNG({ width: map.w * S, height: map.h * S });
  const count = new Array(8).fill(0);
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++) {
      const t = map.terrain[y * map.w + x];
      count[t]++;
      let c = COL[t];
      if (x % 32 === 0 || y % 32 === 0) c = [c[0] * 0.6, c[1] * 0.6, c[2] * 0.6];
      for (let dy = 0; dy < S; dy++)
        for (let dx = 0; dx < S; dx++) {
          const i = ((y * S + dy) * png.width + x * S + dx) * 4;
          png.data[i] = c[0]; png.data[i + 1] = c[1]; png.data[i + 2] = c[2]; png.data[i + 3] = 255;
        }
    }
  writeFileSync(`${out}/seed-${seed}.png`, PNG.sync.write(png));
  console.log(seed, count.map((n) => Math.round((100 * n) / (map.w * map.h))).join(' '));
}
