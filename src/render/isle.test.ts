import { describe, expect, it } from 'vitest';
import banks from '../../public/assets/banks.json';
import isle from '../../public/assets/isle.json';
import { emptyMap, generateMap } from '../world/mapgen';
import { Biome, climateAtIndex, Terrain, type GameMap } from '../world/tiles';
import { bankOf } from './beachPaint';
import {
  hasOwnRocks,
  ISLE_SPRAYED,
  isleFor,
  LOW_ISLE,
  onIsle,
  palmAt,
  type IslePiece,
} from './isle';
import type { BankContext } from './riverBank';
import { seaRocksFor, SUNKEN } from './seaRocks';
import feet from './water/isleFeet.json';
import { shoreOf } from './water/shore';

const open: BankContext = { occupied: () => false, paved: () => false, deck: () => false };
type Seen = IslePiece & { tx: number; ty: number };
function all(map: GameMap, ctx = open) {
  const out: Seen[] = [];
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++)
      for (const p of isleFor(map, tx, ty, ctx)) out.push({ ...p, tx, ty });
  return out;
}
/** A round island of grass in a ring of sand, `r` tiles out from the middle of a sea. */
function island(r: number, ox = 0, oy = 0, size = 30, cx = 15, cy = 15) {
  const m = emptyMap(7, size, size, Terrain.Water, ox, oy);
  m.biome.fill(Biome.Ocean);
  m.climate = new Uint8Array(size * size).fill(Biome.Ocean);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > r) continue;
      m.terrain[y * size + x] = d > r - 1.2 ? Terrain.Sand : Terrain.Grass;
      if (d > r - 1.2) m.biome[y * size + x] = Biome.Beach;
    }
  return m;
}
const STONE = /reef|crag|shelf|boulders|leaning|skerry|twins|mossy/;

describe('islands and beaches', () => {
  const maps = [4242, 777, 31337].map((seed) => generateMap(seed, { w: 96, h: 96 })),
    seen = maps.map((map) => all(map));

  it('are dressed the same each time, by pieces that have a picture', () => {
    const frames: Record<string, unknown> = { ...banks.frames, ...isle.frames };
    maps.forEach((map, m) => {
      expect(all(map)).toEqual(seen[m]);
      expect(seen[m].length).toBeGreaterThan(50);
      for (const p of seen[m]) expect(frames, p.id).toHaveProperty([p.id]);
    });
    for (const id of LOW_ISLE) expect(frames, id).toHaveProperty([id]);
  });

  it('keep to the coast: nothing off an island, a beach or the water beside an island', () => {
    maps.forEach((map, m) => {
      for (const p of seen[m]) {
        const i = p.ty * map.w + p.tx,
          // the painted shore wanders into the water's tiles, and so does what stands on it
          coast =
            onIsle(map, p.tx, p.ty) ||
            map.biome[i] === Biome.Beach ||
            (map.terrain[i] === Terrain.Water &&
              [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => onIsle(map, p.tx + dx, p.ty + dy))));
        expect(coast, `${p.id} at ${p.tx},${p.ty}`).toBe(true);
        // on its own tile, so that building there clears it; a palm on a rock goes with the rock
        if (p.on) continue;
        expect(Math.max(Math.abs(p.x - p.tx), Math.abs(p.y - p.ty))).toBeLessThanOrEqual(0.5);
        if (/palm|almond|banana|hibiscus/.test(p.id))
          expect(climateAtIndex(map, i), p.id).toBe(Biome.Ocean);
      }
    });
  });

  it('stand with a dry foot, but for stones and a wreck', () => {
    maps.forEach((map, m) => {
      for (const p of seen[m])
        if (!STONE.test(p.id) && !p.on && !p.shadow)
          expect(shoreOf(map).line(p.x, p.y), p.id).toBeLessThan(-0.1);
    });
  });

  it('show a foot under water and foam only where there is water before the stone', () => {
    let wet = 0;
    maps.forEach((map, m) => {
      for (const p of seen[m]) {
        if (!p.foam) continue;
        wet++;
        expect(p.id).toMatch(STONE);
        expect(shoreOf(map).line(p.x + 0.3, p.y + 0.3)).toBeGreaterThan(0);
      }
    });
    expect(wet).toBeGreaterThan(5);
  });

  it('have a foot in the water for every stone, for the foam and the spray', () => {
    for (const p of seen.flat()) if (p.foam) expect(Object.keys(feet)).toContain(p.id);
    for (const id of Object.keys(ISLE_SPRAYED)) expect(Object.keys(feet)).toContain(id);
  });

  it('have one family of rock: no rock of the sea by an island, and those elsewhere stay', () => {
    let kept = 0;
    maps.forEach((map) => {
      for (let y = 0; y < map.h; y++)
        for (let x = 0; x < map.w; x++)
          for (const p of seaRocksFor(map, x, y, open)) {
            if (!p.foam && !SUNKEN.has(p.id)) expect(hasOwnRocks(map, p)).toBe(false);
            else if ([-1, 0, 1].some((b) => [-1, 0, 1].some((a) => onIsle(map, x + a, y + b))))
              expect(hasOwnRocks(map, p), `${p.id} at ${x},${y}`).toBe(true);
            else if (!hasOwnRocks(map, p)) kept++;
          }
    });
    expect(kept).toBeGreaterThan(20);
  });

  it('give way: a tile built on, paved or under a deck takes nothing, nor does a footing beside it', () => {
    const map = maps[0];
    for (const rule of ['occupied', 'paved', 'deck'] as const) {
      const p = seen[0].find((q) => onIsle(map, q.tx, q.ty))!,
        ctx = { ...open, [rule]: (x: number, y: number) => x === p.tx && y === p.ty };
      expect(isleFor(map, p.tx, p.ty, ctx)).toEqual([]);
      for (const q of all(map, ctx))
        if (!q.shadow && !q.on)
          expect(Math.round(q.x) === p.tx && Math.round(q.y) === p.ty, q.id).toBe(false);
    }
  });

  it('move nothing when the map grows', () => {
    const small = island(5, 100, 200),
      large = island(5, 95, 193, 44, 20, 22),
      list = (m: GameMap) =>
        all(m)
          .map((p) => `${p.id} ${(p.x + m.originX).toFixed(4)} ${(p.y + m.originY).toFixed(4)}`)
          .sort();
    expect(list(small).length).toBeGreaterThan(40);
    expect(list(large)).toEqual(list(small));
  });

  it('give every island a place of its own: people have been on it, and palms grow', () => {
    for (let k = 0; k < 12; k++) {
      const pieces = all(island(3.4 + (k % 3), k * 71, k * 37));
      expect(
        pieces.some((p) =>
          /hut|shelter|boat|wreck|fire|whale|tower|anchor|bell|cannons|tidepool|standing|mast|tent/.test(
            p.id,
          ),
        ),
        `island ${k}`,
      ).toBe(true);
      expect(
        pieces.some((p) => /palm/.test(p.id)),
        `island ${k}`,
      ).toBe(true);
    }
  });

  it('have a high point on every larger island, with palms on it that go with it', () => {
    for (let k = 0; k < 8; k++) {
      const m = island(5.5, k * 53, k * 91),
        pieces = all(m),
        rock = pieces.find((p) => /knoll/.test(p.id));
      expect(rock, `island ${k}`).toBeDefined();
      expect(pieces.some((p) => p.on && /palm/.test(p.id))).toBe(true);
      const built = all(m, { ...open, occupied: (x, y) => x === rock!.tx && y === rock!.ty });
      for (const p of built) {
        const at = p.on ?? p;
        expect(Math.round(at.x) === rock!.tx && Math.round(at.y) === rock!.ty, p.id).toBe(false);
      }
    }
  });

  it('lean a palm out over the water beside it', () => {
    const m = island(5);
    // the shore to the right of the screen is that along +x -y, to the left that along -x +y
    expect(palmAt(m, 18, 12)).toMatch(/palm_(right|reach|old)/);
    expect(palmAt(m, 12, 18)).toMatch(/palm_(left|low|half)/);
  });
});

describe('the green of an island', () => {
  it('covers its inside, leaves its shore bare, and is nowhere else', () => {
    const m = island(5.4),
      shore = shoreOf(m);
    expect(shore.green(15, 15)).toBe(1);
    expect(shore.turf(15, 15)).toBeGreaterThan(0);
    for (let y = 5; y < 25; y += 0.13)
      for (let x = 5; x < 25; x += 0.17)
        if (shore.line(x, y) > -0.2) expect(shore.green(x, y)).toBe(0);
    const main = island(5.4);
    main.climate!.fill(Biome.Plains);
    expect(shoreOf(main).green(15, 15)).toBe(0);
  });

  it('stands over the sand in a bank with a face toward the camera, and has no straight edge', () => {
    const m = island(5.4),
      shore = shoreOf(m);
    let faces = 0,
      steepest = 0;
    for (let y = 8; y < 22; y += 0.03) {
      const x = 15,
        turf = shore.turf(x, y);
      // far out on the sand it says no more than that there is none
      if (turf > -0.3)
        steepest = Math.max(steepest, Math.abs(shore.turf(x, y + 0.01) - turf) / 0.01);
      const b = bankOf(shore, x, y, x, y, turf);
      expect(b.top + b.face).toBeLessThanOrEqual(1.001);
      if (b.face > 0.5) faces++;
    }
    expect(faces).toBeGreaterThan(1);
    // it runs on from tile to tile
    expect(steepest).toBeLessThan(8);
    expect(shore.bankAt(15, 15)).toBeGreaterThan(3);
    expect(shore.bankAt(1, 1)).toBe(0);
  });

  it('counts the tiles to the water', () => {
    const { inland } = shoreOf(island(5.4));
    expect(inland[15 * 30 + 15]).toBeGreaterThan(4);
    expect(inland[0]).toBe(0);
    expect(inland[15 * 30 + 20]).toBe(1);
  });
});
