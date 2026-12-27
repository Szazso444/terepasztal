// The towns' paving (src/sim/city.ts): where it lies, and that it stays by what is built.
import { describe, expect, it } from 'vitest';
import { Rng } from '../engine/rng';
import { Terrain, type GameMap } from '../world/tiles';
import { simWorld } from '../testing/simWorld';
import { cityTiles } from './city';
import type { House } from './houses';

const SIZE = 64;
const map = () => simWorld({ terrain: 'grass', size: SIZE, seed: 3 }).map;
const house = (x: number, y: number, residents: number, level: number) =>
  ({ x, y, residents, level, progress: 1, grow: 0, full: 0 }) as House;
const at = (tiles: Set<number>) =>
  [...tiles].map((k) => ({ x: k % SIZE, y: Math.floor(k / SIZE) }));
const all = () => true;

describe('town paving', () => {
  it('stays round the houses: one tall house does not pave the meadow', () => {
    const paved = at(cityTiles(map(), [house(20, 20, 300, 4)]));
    expect(paved.length).toBe(9);
    for (const t of paved) expect(Math.max(Math.abs(t.x - 20), Math.abs(t.y - 20))).toBeLessThan(2);
  });

  it('leaves a cottage its garden, however many people live near by', () => {
    const paved = cityTiles(map(), [house(20, 20, 300, 4), house(24, 20, 20, 1)]);
    expect(paved.has(20 * SIZE + 25)).toBe(false);
    expect(paved.has(20 * SIZE + 21)).toBe(true);
  });

  it('takes in the streets and the square of a crowded town, and none of a village', () => {
    const extra = { streets: [{ x: 22, y: 22 }], squares: [{ x: 18, y: 22 }] };
    const town = cityTiles(map(), [house(20, 20, 300, 4)], all, extra);
    expect(town.has(22 * SIZE + 22)).toBe(true);
    expect(town.has(22 * SIZE + 18)).toBe(true);
    expect(cityTiles(map(), [house(20, 20, 60, 2)], all, extra).size).toBe(0);
  });

  it('closes the gaps between paved tiles, so no lone tile of grass is left among them', () => {
    // two houses with one free column between their rings
    const paved = cityTiles(map(), [house(20, 20, 140, 3), house(24, 20, 140, 3)]);
    for (const y of [19, 20, 21]) expect(paved.has(y * SIZE + 22), String(y)).toBe(true);
  });
});

/** The crowded tiles by their definition: every 6 x 6 neighbourhood summed house by house. */
function crowdedTiles(w: number, h: number, houses: House[]) {
  const out = new Set<number>();
  for (let y = 0; y + 6 <= h; y++)
    for (let x = 0; x + 6 <= w; x++) {
      let n = 0;
      for (const o of houses)
        if (o.x >= x && o.x < x + 6 && o.y >= y && o.y < y + 6) n += o.residents;
      if (n < 200) continue;
      for (let dy = 0; dy < 6; dy++) for (let dx = 0; dx < 6; dx++) out.add((y + dy) * w + x + dx);
    }
  return out;
}

describe('where a town is crowded', () => {
  it('is wherever a neighbourhood holds the residents, at the edges of the map too', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = new Rng(seed),
        w = rng.int(4, 20),
        h = rng.int(4, 20),
        ground = { w, h, terrain: new Array(w * h).fill(Terrain.Grass) } as unknown as GameMap;
      const houses: House[] = [];
      for (let i = rng.int(0, 25); i > 0; i--)
        houses.push(house(rng.int(0, w - 1), rng.int(0, h - 1), rng.int(0, 90), 1));
      // every tile as a street: what gets paved is what is crowded
      const streets = Array.from({ length: w * h }, (_, k) => ({ x: k % w, y: Math.floor(k / w) }));
      const paved = cityTiles(ground, houses, all, { streets });
      expect(
        [...paved].sort((a, b) => a - b),
        `seed ${seed}`,
      ).toEqual([...crowdedTiles(w, h, houses)].sort((a, b) => a - b));
    }
  });
});
