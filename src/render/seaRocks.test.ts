import { describe, it, expect } from 'vitest';
import atlas from '../../public/assets/searocks.json';
import banks from '../../public/assets/banks.json';
import { generateMap } from '../world/mapgen';
import { Terrain, type GameMap } from '../world/tiles';
import type { BankContext, BankPiece } from './riverBank';
import { SPRAYED, SUNKEN, seaRocksFor } from './seaRocks';
import { shoreOf } from './water/shore';
import feet from './water/stoneFeet.json';

const open: BankContext = { occupied: () => false, paved: () => false, deck: () => false };
function all(map: GameMap, ctx = open) {
  const out: (BankPiece & { tile: number })[] = [];
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++)
      for (const p of seaRocksFor(map, x, y, ctx)) out.push({ ...p, tile: y * map.w + x });
  return out;
}

describe('sea rocks and reeds', () => {
  const maps = [4242, 777, 31337].map((seed) => generateMap(seed, { w: 96, h: 96 })),
    pieces = maps.map((m) => all(m));

  it('stand in still water on their own tile, the same each time', () => {
    maps.forEach((map, k) => {
      expect(pieces[k].length).toBeGreaterThan(20);
      expect(all(map)).toEqual(pieces[k]);
      for (const p of pieces[k]) {
        expect(map.terrain[p.tile]).toBe(Terrain.Water);
        expect(map.flowDir?.[p.tile] ?? 0).toBe(0);
        expect(Math.round(p.y) * map.w + Math.round(p.x)).toBe(p.tile);
        expect(shoreOf(map).line(p.x, p.y)).toBeGreaterThan(0);
      }
    });
  });

  it('keep rocks to the sea and reeds to the lakes', () => {
    maps.forEach((map, k) => {
      const { body } = shoreOf(map);
      for (const p of pieces[k]) {
        if (p.id in feet || SUNKEN.has(p.id)) expect(body[p.tile], p.id).toBe(2);
        if (/^(reeds|rushes|lilies)/.test(p.id)) expect(body[p.tile], p.id).toBe(1);
      }
    });
  });

  it('leave most of the shore free, in groups', () => {
    maps.forEach((map, k) => {
      const { body } = shoreOf(map),
        taken = new Set(pieces[k].filter((p) => p.foam).map((p) => p.tile));
      let shore = 0,
        held = 0;
      for (let y = 1; y < map.h - 1; y++)
        for (let x = 1; x < map.w - 1; x++) {
          const i = y * map.w + x;
          if (body[i] !== 2) continue;
          if (![1, -1, map.w, -map.w].some((d) => map.terrain[i + d] !== Terrain.Water)) continue;
          shore++;
          if (taken.has(i)) held++;
        }
      if (shore < 40) return;
      expect(held / shore).toBeGreaterThan(0.05);
      expect(held / shore).toBeLessThan(0.55);
    });
  });

  it('give way to what is built on the water, and keep off the tiles beside it', () => {
    const map = maps[0],
      built = new Set(pieces[0].filter((_, k) => k % 3 === 0).map((p) => p.tile)),
      has = (x: number, y: number) => built.has(y * map.w + x);
    for (const ctx of [
      { ...open, occupied: has },
      { ...open, deck: has },
    ])
      for (const p of all(map, ctx))
        for (const d of [0, 1, -1, map.w, -map.w]) expect(built.has(p.tile + d)).toBe(false);
  });

  it('have a picture each, and a foot in the water for every stone', () => {
    for (const p of pieces.flat()) {
      const frames = p.sheet === 'searocks' ? atlas.frames : banks.frames;
      expect(frames).toHaveProperty([`${p.sheet ?? 'banks'}/${p.id}`]);
      if (p.foam) expect(Object.keys(feet)).toContain(p.id);
    }
    for (const id of Object.keys(SPRAYED)) expect(Object.keys(feet)).toContain(id);
    for (const [id, at] of Object.entries(feet)) {
      expect(at.length % 2, id).toBe(0);
      expect(at.length, id).toBeGreaterThan(3);
      for (const v of at) expect(Math.abs(v), id).toBeLessThan(1);
    }
  });
});
