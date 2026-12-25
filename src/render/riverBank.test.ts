import { describe, it, expect } from 'vitest';
import banks from '../../public/assets/banks.json';
import marsh from '../../public/assets/land_swamp.json';
import { generateMap } from '../world/mapgen';
import { Biome, Terrain, type GameMap } from '../world/tiles';
import { LOW_ISLE } from './isle';
import { LAND_PICTURES } from './land/places';
import { bankFor, TALL, wetAt, type BankContext, type BankPiece } from './riverBank';
import { WATER_LIFE } from './waterLife';

const open: BankContext = { occupied: () => false, paved: () => false, deck: () => false };
const PLANT = /^(reed|fern|shrub|stones_)/;

function all(map: GameMap, ctx: BankContext) {
  const out: (BankPiece & { tx: number; ty: number })[] = [];
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++)
      for (const p of bankFor(map, tx, ty, ctx)) out.push({ ...p, tx, ty });
  return out;
}

describe('river banks', () => {
  // made once, before the tests: a map takes about a second, and a test has five
  const maps = [4242, 7, 31337].map((seed) => generateMap(seed, { w: 96, h: 96 }));
  const map = maps[0];
  const pieces = all(map, open);

  it('stands along the water, not all over the land, the same each time', () => {
    expect(pieces.length).toBeGreaterThan(50);
    expect(all(map, open)).toEqual(pieces);
    const shore = new Set<number>();
    for (const p of pieces) {
      shore.add(p.ty * map.w + p.tx);
      expect(Math.max(Math.abs(p.x - p.tx), Math.abs(p.y - p.ty))).toBeLessThan(1);
      let near = false;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (map.terrain[(p.ty + dy) * map.w + p.tx + dx] === Terrain.Water) near = true;
      expect(near).toBe(true);
    }
    // and the bank has gaps: some shore tiles take nothing
    let tiles = 0,
      bare = 0;
    for (let y = 1; y < map.h - 1; y++)
      for (let x = 1; x < map.w - 1; x++) {
        const i = y * map.w + x;
        if (!map.flowDir?.[i] || map.terrain[i] !== Terrain.Water) continue;
        tiles++;
        if (!shore.has(i)) bare++;
      }
    expect(bare).toBeGreaterThan(0);
    expect(bare).toBeLessThan(tiles);
  });

  it('puts foam only where the painter has water, and shrubs only where it has none', () => {
    for (const p of pieces) {
      if (p.foam) {
        expect(wetAt(map, p.x, p.y, open)).toBe(true);
        expect(wetAt(map, p.x + 0.13, p.y + 0.13, open)).toBe(true);
      }
      if (p.id.startsWith('shrub')) expect(wetAt(map, p.x, p.y, open)).toBe(false);
    }
  });

  it('keeps off every tile that is built on, paved or bridged, and gives way to a new one', () => {
    const taken = new Set(pieces.filter((_, k) => k % 3 === 0).map((p) => p.ty * map.w + p.tx));
    const has = (x: number, y: number) => taken.has(y * map.w + x);
    for (const ctx of [
      { ...open, occupied: has },
      { ...open, paved: has },
      { ...open, deck: has },
    ])
      for (const p of all(map, ctx)) expect(has(Math.round(p.x), Math.round(p.y))).toBe(false);
  });

  it('stands only low stones in front of a bridge deck', () => {
    const deck = new Set(
      pieces
        .filter((p, k) => k % 5 === 0 && map.flowDir?.[p.ty * map.w + p.tx])
        .map((p) => p.ty * map.w + p.tx),
    );
    const has = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < map.w && y < map.h && deck.has(y * map.w + x);
    for (const p of all(map, { ...open, deck: has })) {
      const tx = Math.round(p.x),
        ty = Math.round(p.y),
        front = has(tx - 1, ty) || has(tx, ty - 1) || has(tx - 1, ty - 1);
      if (front) expect(TALL.has(p.id) || p.id.startsWith('shrub')).toBe(false);
    }
  });

  it('has a picture for every piece, uses most of them, and mixes the stones of a river', () => {
    const used = new Set<string>();
    for (const m of maps) for (const p of m === map ? pieces : all(m, open)) used.add(p.id);
    // the marsh's own banks have its own plants
    const own = (id: string) => id.startsWith('land_swamp/');
    for (const id of used)
      if (own(id)) expect(marsh.frames).toHaveProperty([id]);
      else expect(banks.frames).toHaveProperty([`banks/${id}`]);
    // the wild plants, those of the beaches and the life on the water are in the same atlas, with tests of their own
    const shipped = Object.keys(banks.frames).filter(
      (k) =>
        !/_(shade|foam)$/.test(k) &&
        !LAND_PICTURES.has(k) &&
        !LOW_ISLE.has(k) &&
        !WATER_LIFE.has(k.slice(6)),
    );
    const unused = shipped.filter((k) => !used.has(k.slice(6)));
    expect(unused).toEqual([]);
    const stones = pieces.filter((p) => !/^(reed|fern|shrub|land_swamp)/.test(p.id)),
      most = Math.max(
        ...[...used].map((id) => stones.filter((p) => p.id === id).length / stones.length),
      );
    expect(most, 'share of the commonest stone').toBeLessThan(0.25);
  });

  it('grows nothing in the desert', () => {
    const dry: GameMap = { ...map, biome: map.biome.map(() => Biome.Desert), climate: undefined };
    dry.terrain = map.terrain.slice();
    for (const p of all(dry, open)) expect(PLANT.test(p.id)).toBe(false);
  });

  it('grows the marsh its own plants on its banks, and nobody else', () => {
    let own = 0;
    for (const m of maps)
      for (const p of all(m, open)) {
        const i = Math.round(p.y) * m.w + Math.round(p.x);
        if (!p.id.startsWith('land_swamp/')) continue;
        own++;
        let near = false;
        for (const j of [i, i - 1, i + 1, i - m.w, i + m.w, i - m.w - 1, i - m.w + 1])
          if (m.biome[j] === Biome.Swamp || m.climate?.[j] === Biome.Swamp) near = true;
        expect(near, `${p.id} ${p.x},${p.y}`).toBe(true);
      }
    expect(own).toBeGreaterThan(20);
  });
});
