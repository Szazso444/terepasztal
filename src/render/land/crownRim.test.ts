import { describe, expect, it } from 'vitest';
import stand from '../../../public/assets/land_forest-2.json';
import { shadedCells, type Crown } from './crownRim';

type Rim = { cells: number[]; solid: number[] };
const rims = Object.entries(stand.frames)
  .filter(([k]) => k.endsWith('_rim'))
  .map(([, f]) => f as unknown as Rim);

describe('the shade of a crown', () => {
  it('falls on no ground: a tree with none behind it has none', () => {
    expect(rims.length).toBeGreaterThan(10);
    for (const { cells } of rims) expect(shadedCells(0, 0, cells, [])).toEqual([]);
  });

  it('falls only where the leaves of a crown behind close, over all of each cell', () => {
    let laid = 0;
    for (const a of rims)
      for (const b of rims.slice(0, 6))
        for (const [dx, dy] of [
          [32, -16],
          [-32, -16],
          [0, -32],
          [70, -40],
        ]) {
          const behind: Crown = { x: dx, y: dy, solid: b.solid },
            cells = shadedCells(0, 0, a.cells, [behind]);
          laid += cells.length;
          for (let i = 0; i < cells.length; i += 2)
            for (let v = 1; v < 8; v += 3)
              for (let u = 1; u < 8; u += 3) {
                const row = Math.floor((dy - cells[i + 1] * 8 - v) / 4),
                  at = Math.floor((cells[i] * 8 + u - dx) / 4);
                expect(at).toBeGreaterThanOrEqual(b.solid[row * 2]);
                expect(at).toBeLessThan(b.solid[row * 2 + 1]);
              }
        }
    expect(laid).toBeGreaterThan(300);
  });
});
