import { describe, expect, it } from 'vitest';
import first from '../../public/assets/structures.json';
import second from '../../public/assets/structures-2.json';
import WINDOWS from './buildingWindows.json';
import { windowPanes } from './buildingWindows';
import type { PNG } from 'pngjs';
// @ts-expect-error untyped node tool
import { readSheet } from '../../tools/sheet.mjs';

type Frames = Record<string, { x: number; y: number; w: number; h: number }>;
const sheets = [
  { frames: first.frames as Frames, png: 'public/assets/structures.png' },
  { frames: second.frames as Frames, png: 'public/assets/structures-2.png' },
].map(({ frames, png }) => ({ frames, image: readSheet(png) as PNG }));

/** Is the point (x, y) inside the polygon? */
function inside(p: readonly number[], x: number, y: number) {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (p[i + 1] > y !== p[j + 1] > y)
      if (x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  return hit;
}

describe('the panes of the pictures of works', () => {
  it('lie in the picture, on glass: a new picture needs new panes', () => {
    const seen = new Set<string>();
    for (const { image, key, f } of sheets.flatMap(({ frames, image }) =>
      Object.entries(frames).map(([key, f]) => ({ image, key, f })),
    )) {
      const panes = windowPanes(key);
      if (!panes) continue;
      seen.add(key.replace(/(_lv\d+|_\d+)(?=(_r[1-3])?$)/, ''));
      let glass = 0,
        all = 0;
      for (const p of [...(panes.lit ?? []), ...(panes.dim ?? [])]) {
        const xs = p.filter((_, i) => i % 2 === 0),
          ys = p.filter((_, i) => i % 2 === 1),
          [x0, x1, y0, y1] = [
            Math.min(...xs),
            Math.max(...xs),
            Math.min(...ys),
            Math.max(...ys),
          ] as const;
        expect(p.length, key).toBeGreaterThanOrEqual(6);
        expect(x0 >= 0 && y0 >= 0 && x1 <= f.w && y1 <= f.h, `${key} ${p.join()}`).toBe(true);
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            if (!inside(p, x + 0.5, y + 0.5)) continue;
            const i = ((f.y + y) * image.width + f.x + x) * 4,
              [r, , b, a] = image.data.subarray(i, i + 4);
            all++;
            if (a > 127 && b >= r) glass++;
          }
      }
      expect(glass / all, key).toBeGreaterThan(0.75);
    }
    expect([...seen].sort()).toEqual(Object.keys(WINDOWS).sort());
  });

  it('are known at every turn of a works that shows a window there', () => {
    for (const id of [
      'reactor',
      'fuel_works',
      'workshop',
      'electronics_works',
      'plastics_works',
      'luxury_works',
      'laboratory',
    ])
      for (const turn of ['', '_r1', '_r2', '_r3'])
        expect(windowPanes(`structures/${id}${turn}`)?.lit?.length, id + turn).toBeGreaterThan(5);
    // the winding house of the mine has none in its back and its far side
    for (const turn of ['_r2', '_r3'])
      expect(windowPanes(`structures/uranium_mine_1${turn}`)).toBeUndefined();
  });

  it('are the same at every level, and none are known for another picture', () => {
    expect(windowPanes('structures/workshop_lv3_r1')).toBe(windowPanes('structures/workshop_r1'));
    expect(windowPanes('structures/uranium_mine_4')).toBe(windowPanes('structures/uranium_mine_1'));
    expect(windowPanes('structures/farm_1')).toBeUndefined();
  });
});
