import { describe, it, expect } from 'vitest';
import { emptyMap, generateMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { DEFAULT_RELIEF, buildRelief, reliefHeight } from './terrainRelief';
import { BASE_HIDDEN, hiddenBy, ledgeAt, tuftShows } from './cliffFace';
import { onWall, scatterFor, type ScatterContext } from './scatter';
import { levelAt } from '../world/elevation';

/** A 40 x 40 map whose level climbs in steps of four along x: 0 below x = 12, then 4, 8, 12, 12... */
function stair(rise = 4) {
  const map = emptyMap(7412, 40, 40);
  const levels = new Uint8Array(40 * 40);
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 40; x++) {
      const k = Math.max(0, Math.min(3, x - 11));
      levels[y * 40 + x] = k * rise;
      if (k) map.terrain[y * 40 + x] = Terrain.Mountain;
    }
  map.generatedLevel = levels;
  return map;
}

describe('the level treads of a rock wall', () => {
  it('counts the tread between two banks that keep climbing as wall, and no other flat ground', () => {
    const map = stair(),
      relief = buildRelief(map, new Set(), { ...DEFAULT_RELIEF, crags: false });
    // tile 13 stands at level 8 between a bank up from 4 and a bank up to 12: flat, but in the wall
    expect(reliefHeight(map, relief, 13, 20)).toBeCloseTo(8 * relief.style.step, 5);
    expect(reliefHeight(map, relief, 13.05, 20)).toBeCloseTo(8 * relief.style.step, 5);
    expect(ledgeAt(map, relief, 13, 20)).toBeGreaterThan(0.9);
    // the plain below the wall, the top of it, and the foot of the first bank are not
    expect(ledgeAt(map, relief, 5, 20)).toBe(0);
    expect(ledgeAt(map, relief, 20, 20)).toBe(0);
    expect(ledgeAt(map, relief, 11, 20)).toBe(0);
    // the same wall seen along y is the same wall
    const flipped = emptyMap(7412, 40, 40),
      levels = new Uint8Array(40 * 40);
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 40; x++) levels[y * 40 + x] = Math.max(0, Math.min(3, y - 11)) * 4;
    flipped.generatedLevel = levels;
    const r2 = buildRelief(flipped, new Set(), { ...DEFAULT_RELIEF, crags: false });
    expect(ledgeAt(flipped, r2, 20, 13)).toBeGreaterThan(0.9);
  });

  it('keeps no grass tuft on a bank, on a ledge in the wall or on ground a bank hides', () => {
    const map = stair(),
      relief = buildRelief(map, new Set());
    // open ground away from the wall
    expect(tuftShows(map, relief, 5, 20)).toBe(true);
    // the top of the wall is level ground in view
    expect(tuftShows(map, relief, 20, 20)).toBe(true);
    // the bank between tiles 11 and 12, and the tread inside the wall
    expect(tuftShows(map, relief, 11.5, 20)).toBe(false);
    expect(tuftShows(map, relief, 13, 20)).toBe(false);
    // ground at the wall's foot: the bank rises in front of it, nearer the camera, and hides it
    expect(tuftShows(map, relief, 11, 20)).toBe(false);
    expect(tuftShows(map, relief, 10.6, 20)).toBe(false);
  });
});

describe('scatter and walls', () => {
  const free: ScatterContext = { occupied: () => false, city: () => false, steep: () => true };
  it('puts nothing on a tile whose side neighbour is more than a level above or below it', () => {
    let walls = 0,
      near = 0;
    for (const seed of [4242, 1494166033, 7412]) {
      const map = generateMap(seed, { w: 96, h: 96 });
      for (let y = 0; y < map.h; y++)
        for (let x = 0; x < map.w; x++) {
          const here = levelAt(map, x, y),
            steep = [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].some(([dx, dy]) => Math.abs(levelAt(map, x + dx, y + dy) - here) > 1);
          expect(onWall(map, x, y)).toBe(steep);
          if (steep) {
            walls++;
            expect(scatterFor(map, x, y, free)).toEqual([]);
          } else if (scatterFor(map, x, y, free).length) near++;
        }
    }
    // the rule is tested on real walls, and scatter still grows elsewhere
    expect(walls).toBeGreaterThan(50);
    expect(near).toBeGreaterThan(50);
  }, 30_000);
});

describe('the ground a tree stands on', () => {
  it('is in view on open ground and on a level top, and hidden at the foot of a high wall', () => {
    const map = stair(),
      relief = buildRelief(map, new Set());
    // the camera looks from the low side (x, y grow towards it): a wall rising along x hides what lies
    // just behind its crest, not its foot, so look for the hidden ground up the bank, behind the lip
    expect(hiddenBy(map, relief, 5, 20)).toBeLessThan(BASE_HIDDEN);
    expect(hiddenBy(map, relief, 20, 20)).toBeLessThan(BASE_HIDDEN);
    let worst = 0;
    for (let x = 9; x < 15; x += 0.1) worst = Math.max(worst, hiddenBy(map, relief, x, 20));
    expect(worst).toBeGreaterThan(BASE_HIDDEN);
  });
});
