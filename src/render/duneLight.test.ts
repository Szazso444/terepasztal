import { describe, expect, it } from 'vitest';
import { duneLight } from './duneLight';

const SAND = [238, 214, 150];

describe('the shade of a dune', () => {
  it('is for sand only, and leaves lit sand as it is', () => {
    const c = [...SAND];
    expect(duneLight(c, 0.6, 0)).toBe(0.6);
    expect(duneLight(c, 1.2, 1)).toBe(1.2);
    expect(c).toEqual(SAND);
  });

  it('keeps shaded sand red before green, and darker the deeper the shade', () => {
    for (const sand of [0.3, 1]) {
      let before = Infinity;
      for (let shade = 1; shade >= 0.4; shade -= 0.02) {
        const c = [...SAND],
          light = duneLight(c, shade, sand),
          [r, g, b] = c.map((v) => v * light);
        expect(light).toBeGreaterThanOrEqual(shade);
        expect(r - g).toBeGreaterThanOrEqual((SAND[0] - SAND[1]) * light - 1e-9);
        expect(b).toBeLessThan(g);
        const luma = 0.3 * r + 0.59 * g + 0.11 * b;
        expect(luma).toBeLessThan(before);
        before = luma;
      }
    }
  });
});
