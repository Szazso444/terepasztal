import { describe, expect, it } from 'vitest';
import banks from '../../public/assets/banks.json';
import { generateMap } from '../world/mapgen';
import { Biome, Terrain, type GameMap } from '../world/tiles';
import type { BankContext, BankPiece } from './riverBank';
import { BOATS } from './sailing';
import { AFLOAT, WATER_LIFE, waterLifeFor } from './waterLife';
import { isRiver } from './waterPaint';

const open: BankContext = { occupied: () => false, paved: () => false, deck: () => false };

function all(map: GameMap, ctx = open) {
  const out: (BankPiece & { tx: number; ty: number })[] = [];
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++)
      for (const p of waterLifeFor(map, tx, ty, ctx)) out.push({ ...p, tx, ty });
  return out;
}

describe('life on the water', () => {
  const maps = [4242, 7, 91, 12, 35, 77].map((seed) => generateMap(seed, { w: 128, h: 128 }));
  const found = maps.map((map) => all(map));

  it('is the same each time, on still water only, on its own tile', () => {
    maps.forEach((map, m) => {
      expect(all(map)).toEqual(found[m]);
      for (const p of found[m]) {
        const i = p.ty * map.w + p.tx;
        expect(map.terrain[i]).toBe(Terrain.Water);
        expect(isRiver(map, i)).toBe(false);
        expect(Math.max(Math.abs(p.x - p.tx), Math.abs(p.y - p.ty))).toBeLessThan(0.5);
      }
    });
  });

  it('leaves most of the water open', () => {
    maps.forEach((map, m) => {
      const water = map.terrain.reduce((n, t) => n + (t === Terrain.Water ? 1 : 0), 0);
      expect(found[m].length).toBeLessThan(water * 0.12);
    });
  });

  it('keeps ships to the sea, swans and lilies to the lakes, and every kind somewhere', () => {
    const seen = new Set<string>();
    maps.forEach((map, m) => {
      for (const p of found[m]) {
        seen.add(p.id);
        const sea = map.biome[p.ty * map.w + p.tx] === Biome.Ocean;
        if (/fishing|tug|buoy|lighthouse/.test(p.id)) expect(sea, p.id).toBe(true);
        if (/swan|ducks|lilies|heron|weir/.test(p.id)) expect(sea, p.id).toBe(false);
      }
    });
    for (const id of WATER_LIFE) {
      // the boats have pictures of their own (sailing.test.ts)
      if (!BOATS[id]) expect(banks.frames, id).toHaveProperty([`banks/${id}`]);
      expect(seen, id).toContain(id);
    }
    for (const id of AFLOAT) expect(WATER_LIFE).toContain(id);
  });

  it('gives way to a bridge and to whatever stands in the water', () => {
    const [map] = maps,
      [p] = found[0],
      here = (x: number, y: number) => x === p.tx && y === p.ty;
    expect(waterLifeFor(map, p.tx, p.ty, { ...open, occupied: here })).toEqual([]);
    expect(waterLifeFor(map, p.tx, p.ty, { ...open, deck: here })).toEqual([]);
  });
});
