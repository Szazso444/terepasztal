import { describe, expect, it } from 'vitest';
import { generateMap } from '../world/mapgen';
import { levelAt } from '../world/elevation';
import { seaCovers } from './edgeCoast';
import { REEF_REACH, reefsOf } from './reefs';

const maps = [4242, 777, 31337].map((seed) => generateMap(seed, { w: 96, h: 96 }));

describe('the rocks round the map', () => {
  it('stand in the sea past the map or in its coast, never on land', () => {
    for (const map of maps)
      for (const r of reefsOf(map)) {
        const inside = Math.min(r.x + 0.5, r.y + 0.5, map.w - 0.5 - r.x, map.h - 0.5 - r.y);
        expect(inside).toBeGreaterThanOrEqual(-REEF_REACH - 1e-9);
        if (inside > 0) expect(seaCovers(r.x, r.y, map.w, map.h, 0), `${r.x}, ${r.y}`).toBe(true);
      }
  });

  it('lie before the map past its lower edges, and behind it off low ground alone', () => {
    for (const map of maps)
      for (const r of reefsOf(map)) {
        expect(r.front).toBe(r.x > -0.5 && r.y > -0.5);
        if (r.front) continue;
        expect(levelAt(map, r.off.x, r.off.y)).toBe(0);
      }
  });

  it('gather in knots, with open water between them', () => {
    for (const map of maps) {
      const along = reefsOf(map)
        .filter((r) => r.y > map.h - 6)
        .map((r) => r.x)
        .sort((a, b) => a - b);
      expect(along.length).toBeGreaterThan(8);
      expect(along.length).toBeLessThan(80);
      const gaps = along.slice(1).map((x, i) => x - along[i]);
      expect(Math.max(...gaps)).toBeGreaterThan(5);
      expect(gaps.filter((g) => g < 1.6).length).toBeGreaterThan(gaps.length / 2);
    }
  });

  it('are the same rocks every time', () => {
    expect(reefsOf(maps[0])).toEqual(reefsOf(maps[0]));
  });
});
