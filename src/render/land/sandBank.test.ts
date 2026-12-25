import { describe, expect, it } from 'vitest';
import { lightSand, newSandBank, sandBankAt } from './sandBank';

const STEP = 10;
/** A level that ends along x = 0: higher at negative x (`side` 1) or at positive. */
const bankOf = (side: 1 | -1) => (x: number) => {
  const t = Math.max(0, Math.min(1, 0.5 - (side * x) / 0.5));
  return STEP * t * t * (3 - 2 * t);
};
const luma = (c: number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
/** The light of the sand along a line across the bank. */
function across(height: (x: number, y: number) => number, along: 'x' | 'y', cold = 0) {
  const out: number[] = [];
  for (let d = -1.5; d <= 1.5; d += 0.02) {
    const bank = newSandBank(),
      [x, y] = along === 'x' ? [d, 3] : [3, d],
      color = [226, 186, 126];
    sandBankAt(height, STEP, x, y, x + 40, y + 60, bank);
    lightSand(color, bank, 1, x + 40, y + 60, height(x, y) / STEP, cold);
    for (const c of color) expect(c >= 0 && c <= 255).toBe(true);
    out.push(luma(color));
  }
  return out;
}

describe('a step of the sand desert', () => {
  for (const cold of [0, 1])
    it(`shows on either side the camera sees${cold ? ', in winter too' : ''}`, () => {
      const dark = across(bankOf(1), 'x', cold),
        lit = across((_, y) => bankOf(1)(y), 'y', cold);
      // away from the sun it is much darker than the ground above it, toward the sun lighter than below
      expect(dark[0] - Math.min(...dark)).toBeGreaterThan(35);
      expect(Math.max(...lit) - Math.min(...lit.slice(lit.length >> 1))).toBeGreaterThan(18);
    });

  it('leaves level ground as it is', () => {
    const flat = across(() => 20, 'x');
    for (const v of flat) expect(v).toBeCloseTo(flat[0], 6);
  });
});
