import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import atlas from '../../public/assets/land_forest-2.json';
import { stripOf } from './cutout';

type Frame = { x: number; y: number; w: number; h: number; ax: number; ay: number; cut?: number[] };

describe('a picture drawn along its outline', () => {
  it('loses no texel of any picture that has one, and leaves out a good part of the frame', () => {
    const png = PNG.sync.read(readFileSync('public/assets/land_forest-2.png'));
    let drawn = 0,
      whole = 0;
    for (const [key, f] of Object.entries(atlas.frames as Record<string, Frame>)) {
      if (!f.cut) continue;
      const { positions, indices } = stripOf(f.cut, f.w, f.h, 0, 0),
        bands = f.cut.length / 2;
      expect(indices.length).toBe(bands * 6);
      for (let j = 0; j < bands; j++)
        drawn +=
          ((positions[j * 4 + 2] - positions[j * 4] + positions[j * 4 + 6] - positions[j * 4 + 4]) /
            2) *
          (f.h / bands);
      whole += f.w * f.h;
      for (let y = 0; y < f.h; y++) {
        const v = ((y + 0.5) / f.h) * bands,
          j = Math.min(bands - 1, Math.floor(v)),
          t = v - j,
          at = (q: number) => positions[j * 4 + q] * (1 - t) + positions[j * 4 + 4 + q] * t;
        for (let x = 0; x < f.w; x++)
          if (png.data[((f.y + y) * png.width + f.x + x) * 4 + 3])
            if (x < at(0) || x + 1 > at(2)) throw Error(`${key}: ${x},${y} is cut off`);
      }
    }
    expect(whole).toBeGreaterThan(0);
    expect(drawn / whole).toBeLessThan(0.84);
  });
});
