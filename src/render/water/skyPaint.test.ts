import { describe, expect, it } from 'vitest';
import { GLINTS_SIZE, RINGS_SIZE, glintPixels, ringPixels } from './skyPaint';

describe('the painted sheets of the sky', () => {
  it('has more glints the more light falls, and none without any', () => {
    const p = glintPixels(),
      shown = (light: number) => {
        let n = 0;
        for (let o = 0; o < p.length; o += 4) if (p[o] > 40 && p[o + 1] < light * 255) n++;
        return n / (GLINTS_SIZE * GLINTS_SIZE);
      };
    expect(shown(0)).toBe(0);
    const steps = [0.1, 0.3, 0.5, 0.7, 0.9].map(shown);
    for (let k = 1; k < steps.length; k++) expect(steps[k]).toBeGreaterThan(steps[k - 1]);
    // under the brightest light there is still water between them
    expect(steps.at(-1)).toBeLessThan(0.6);
  });

  it('gives a point outside every glint no turn at all', () => {
    const p = glintPixels();
    for (let o = 0; o < p.length; o += 4)
      if (!p[o] && p[o + 1] !== 255) expect(p[o]).toBeGreaterThan(0);
  });

  it('repeats both sheets without a seam', () => {
    for (const [p, n, c] of [
      [glintPixels(), GLINTS_SIZE, 3],
      [ringPixels(), RINGS_SIZE, 0],
    ] as const) {
      const at = (x: number, y: number) => p[(y * n + x) * 4 + c];
      let over = 0,
        inside = 0;
      for (let k = 0; k < n; k++) {
        over += Math.abs(at(0, k) - at(n - 1, k)) + Math.abs(at(k, 0) - at(k, n - 1));
        for (const m of [100, 200, 300, 400])
          inside += (Math.abs(at(m, k) - at(m - 1, k)) + Math.abs(at(k, m) - at(k, m - 1))) / 4;
      }
      expect(over).toBeLessThan(inside * 2 + 400);
    }
  });
});
