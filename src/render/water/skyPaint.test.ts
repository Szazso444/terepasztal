import { describe, expect, it } from 'vitest';
import {
  GLINTS_SIZE,
  RINGS_SIZE,
  STROKES_SIZE,
  glintPixels,
  ringPixels,
  strokePixels,
} from './skyPaint';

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

  it('mirrors a lamp in strokes that lie close: a column through the sheet meets water and stroke by turns', () => {
    const p = strokePixels(),
      n = STROKES_SIZE;
    for (let x = 7; x < n; x += 61) {
      let lit = 0,
        turns = 0,
        was = false;
      for (let y = 0; y < n; y++) {
        const on = p[(y * n + x) * 4] > 60;
        if (on) lit++;
        if (on !== was) turns++;
        was = on;
      }
      expect(lit / n, `column ${x}`).toBeGreaterThan(0.2);
      expect(lit / n, `column ${x}`).toBeLessThan(0.9);
      expect(turns, `column ${x}`).toBeGreaterThan(40);
    }
  });

  it('repeats its sheets without a seam', () => {
    for (const [p, n, c] of [
      [glintPixels(), GLINTS_SIZE, 3],
      [ringPixels(), RINGS_SIZE, 0],
      [strokePixels(), STROKES_SIZE, 0],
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
