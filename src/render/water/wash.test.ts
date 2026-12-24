import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Terrain } from '../../world/tiles';
import { keptOff } from './wash';

/** Water up to x = 4, land from x = 5 on. */
const map = emptyMap(1, 16, 16);
for (let y = 0; y < 16; y++) for (let x = 0; x < 5; x++) map.terrain[y * 16 + x] = Terrain.Water;
const level = () => 0;

describe('where the waves run up the land', () => {
  it('is all of a level beach, and all of the ground beside one line', () => {
    const line = (_x: number, y: number) => (y === 6 ? ('x' as const) : undefined);
    for (let y = 5.55; y < 6.45; y += 0.1) {
      expect(keptOff({ map, elevation: level }, 5.2, y, 5, 6)).toBe(0);
      expect(keptOff({ map, elevation: level, line }, 5.2, y, 5, 6)).toBe(0);
    }
  });

  it('is not between two lines side by side, but still is on their outer sides', () => {
    const across = (along: 'x' | 'y') => {
      const line = (x: number, y: number) =>
        [5, 6].includes(along === 'x' ? y : x) ? along : undefined;
      const host = { map, elevation: level, line };
      return (w: number) => {
        const t = Math.round(w);
        return along === 'x' ? keptOff(host, 5, w, 5, t) : keptOff(host, w, 9, t, 9);
      };
    };
    for (const at of [across('x'), across('y')]) {
      for (const w of [5.3, 5.45, 5.55, 5.7]) expect(at(w)).toBe(1);
      for (const w of [4.6, 4.8, 6.2, 6.4]) expect(at(w)).toBe(0);
    }
  });

  it('ends on ground that rises from the shore, little by little', () => {
    const elevation = (x: number) => -4 * Math.max(0, x - 5);
    const at = [5, 5.2, 5.4, 5.6, 5.8].map((x) => keptOff({ map, elevation }, x, 9, 5, 9));
    expect(at[0]).toBe(0);
    expect(at.at(-1)).toBe(1);
    for (let i = 1; i < at.length; i++) {
      expect(at[i]).toBeGreaterThanOrEqual(at[i - 1]);
      expect(at[i] - at[i - 1]).toBeLessThan(0.5);
    }
  });
});
