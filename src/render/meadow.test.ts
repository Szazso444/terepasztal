import { describe, expect, it } from 'vitest';
import banks from '../../public/assets/banks.json';
import { generateMap } from '../world/mapgen';
import { Biome, climateAtIndex, Terrain, type GameMap } from '../world/tiles';
import { meadowFor, WILD_PLANTS } from './meadow';
import { wetAt, type BankContext, type BankPiece } from './riverBank';

const open: BankContext = { occupied: () => false, paved: () => false, deck: () => false };

const OPEN: number[] = [Terrain.Grass, Terrain.Hill, Terrain.Sand];

function all(map: GameMap, ctx = open) {
  const out: (BankPiece & { tx: number; ty: number })[] = [];
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++)
      for (const p of meadowFor(map, tx, ty, ctx)) out.push({ ...p, tx, ty });
  return out;
}

describe('wild plants', () => {
  const maps = [4242, 7, 91].map((seed) => generateMap(seed, { w: 96, h: 96 }));
  const plants = maps.map((map) => all(map));

  it('grow on open land only, the same each time, and leave most of it bare', () => {
    maps.forEach((map, m) => {
      expect(all(map)).toEqual(plants[m]);
      let land = 0;
      for (const t of map.terrain) if (OPEN.includes(t)) land++;
      expect(plants[m].length).toBeGreaterThan(land * 0.02);
      expect(plants[m].length).toBeLessThan(land * 0.3);
      for (const p of plants[m]) {
        expect(OPEN).toContain(map.terrain[p.ty * map.w + p.tx]);
        expect(map.props.get(p.ty * map.w + p.tx)?.length ?? 0).toBe(0);
        // it stands on its own tile, so clearing the tile clears the plant
        expect(Math.max(Math.abs(p.x - p.tx), Math.abs(p.y - p.ty))).toBeLessThan(0.5);
      }
    });
  });

  it('have a picture each, and every kind grows somewhere', () => {
    const seen = new Set(plants.flat().map((p) => p.id));
    for (const id of WILD_PLANTS) {
      expect(banks.frames, id).toHaveProperty([`banks/${id}`]);
      expect(seen, id).toContain(id);
    }
  });

  it('stand with a dry foot on the beach', () => {
    maps.forEach((map, m) => {
      for (const p of plants[m])
        if (map.biome[p.ty * map.w + p.tx] === Biome.Beach)
          for (const [a, b] of [
            [0, 0],
            [0.2, 0],
            [-0.2, 0],
            [0, 0.2],
            [0, -0.2],
          ])
            expect(wetAt(map, p.x + a, p.y + b, open), p.id).toBe(false);
    });
  });

  it('keep to their own country: shore things on beaches, cactus in the desert only', () => {
    maps.forEach((map, m) => {
      for (const p of plants[m]) {
        const i = p.ty * map.w + p.tx;
        if (/dunegrass|driftwood|seakale|rocks_weed/.test(p.id))
          expect(map.biome[i], p.id).toBe(Biome.Beach);
        if (/cactus|agave|sandstone|thornbush/.test(p.id))
          expect(climateAtIndex(map, i), p.id).toBe(Biome.Desert);
      }
    });
  });

  it('give way to whatever is built or laid', () => {
    const [map] = maps,
      [p] = plants[0];
    for (const rule of ['occupied', 'paved', 'deck'] as const)
      expect(
        meadowFor(map, p.tx, p.ty, {
          ...open,
          [rule]: (x: number, y: number) => x === p.tx && y === p.ty,
        }),
      ).toEqual([]);
  });

  it('make drifts of one kind: a flower stands beside its like more often than not', () => {
    let same = 0,
      other = 0;
    for (const list of plants) {
      const at = new Map(list.map((p) => [`${p.tx},${p.ty}`, p.id]));
      for (const p of list) {
        const next = at.get(`${p.tx + 1},${p.ty}`);
        if (!next || !/poppies|cornflowers|oxeyes|clover|lupins|heather$|cotton/.test(p.id))
          continue;
        if (next === p.id) same++;
        else other++;
      }
    }
    expect(same).toBeGreaterThan(other);
  });
});
