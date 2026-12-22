import { describe, expect, it } from 'vitest';
import { duneLight, sandShare } from './duneLight';

const SAND = [238, 214, 150],
  GRASS = [142, 156, 58],
  ROCK = [168, 166, 158],
  SNOW = [234, 239, 246];

describe('the shade of a dune', () => {
  it('is for sand only', () => {
    expect(sandShare(SAND[0], SAND[1], SAND[2])).toBe(1);
    for (const c of [GRASS, ROCK, SNOW]) {
      const lit = [...c];
      expect(sandShare(c[0], c[1], c[2])).toBe(0);
      expect(duneLight(lit, 0.6)).toBe(0.6);
      expect(lit).toEqual(c);
    }
  });

  it('leaves lit sand as it is', () => {
    const lit = [...SAND];
    expect(duneLight(lit, 1.2)).toBe(1.2);
    expect(lit).toEqual(SAND);
  });

  it('keeps shaded sand red before green, and darker the deeper the shade', () => {
    let before = Infinity;
    for (let shade = 1; shade >= 0.4; shade -= 0.02) {
      const c = [...SAND],
        light = duneLight(c, shade),
        [r, g, b] = c.map((v) => v * light);
      expect(r - g).toBeGreaterThanOrEqual((SAND[0] - SAND[1]) * light - 1e-9);
      expect(b).toBeLessThan(g);
      const luma = 0.3 * r + 0.59 * g + 0.11 * b;
      expect(luma).toBeLessThan(before);
      before = luma;
    }
  });
});
