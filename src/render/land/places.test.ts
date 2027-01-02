import { cragsNear } from './crags';
import { describe, expect, it } from 'vitest';
import banks from '../../../public/assets/banks.json';
import dressing from '../../../public/assets/dressing.json';
import isle from '../../../public/assets/isle.json';
import landSwamp from '../../../public/assets/land_swamp.json';
import landTaiga from '../../../public/assets/land_taiga.json';
import wood from '../../../public/assets/land_forest.json';
import landPlains from '../../../public/assets/land_plains.json';
import landUnder from '../../../public/assets/land_under.json';
import stone from '../../../public/assets/land_stone.json';
import props from '../../../public/assets/props.json';
import { ATLAS_GROUPS } from '../../art';
import { levelAt } from '../../world/elevation';
import { emptyMap, generateMap } from '../../world/mapgen';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../../world/tiles';
import type { IslePiece } from '../isle';
import type { BankContext } from '../riverBank';
import { paintedWater } from '../terrainMaterials';
import { fieldTree } from './fieldTrees';
import { DRY_BELT, edgeOf, onLand, parcelAt, parcelsIn, rangesIn } from './meadows';
import { DESERTS, LAND_PICTURES, PLACE_BOOKS, dryEdge, lonely, placeAt, placesFor } from './places';

const open: BankContext = { occupied: () => false, paved: () => false, deck: () => false };
const OPEN: number[] = [Terrain.Grass, Terrain.Hill, Terrain.Sand, Terrain.Rock, Terrain.Mountain];
type Set1 = IslePiece & { tx: number; ty: number };

function all(map: GameMap, ctx = open) {
  const out: Set1[] = [];
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++)
      for (const p of placesFor(map, tx, ty, ctx)) out.push({ ...p, tx, ty });
  return out;
}

describe('what the edge of the desert takes for a dry bush', () => {
  it('is of the desert, and never a wet or a cold country’s own', () => {
    for (const id of LAND_PICTURES)
      if (/^land_(swamp|taiga|forest|plains)\//.test(id)) expect(DESERTS.test(id), id).toBe(false);
    expect(DESERTS.test('land_taiga/deadtree')).toBe(false);
    expect(DESERTS.test('props/cactus_1')).toBe(true);
  });
});

describe('the places and drifts of open land', () => {
  const maps = [4242, 7, 91].map((seed) => generateMap(seed, { w: 96, h: 96 }));
  const set = maps.map((map) => all(map));

  it('has a picture for every piece of every table', () => {
    const shipped: Record<string, unknown> = {
      ...banks.frames,
      ...dressing.frames,
      ...isle.frames,
      ...landSwamp.frames,
      ...landTaiga.frames,
      ...wood.frames,
      ...props.frames,
      ...landPlains.frames,
      ...landUnder.frames,
      ...stone.frames,
    };
    for (const id of LAND_PICTURES) expect(shipped, id).toHaveProperty([id]);
  });

  it('uses only groups the game loads', () => {
    // a file no group names is never asked for, and its pieces are missing without a word
    const groups = ATLAS_GROUPS.map((g) => g.name);
    for (const id of LAND_PICTURES) expect(groups, id).toContain(id.split('/')[0]);
  });

  it('keeps every piece of a place within two tiles of its middle', () => {
    // a tile looks two tiles round for the places it holds a part of
    for (const [name, book] of Object.entries(PLACE_BOOKS))
      for (const place of book.places)
        for (const p of place.pieces)
          expect(
            Math.max(Math.abs(p.x), Math.abs(p.y)),
            `${name} ${place.name} ${p.id}`,
          ).toBeLessThan(1.5);
  });

  it('stands on open dry land, each piece on its own tile, and leaves most of it bare', () => {
    maps.forEach((map, m) => {
      let land = 0;
      for (const t of map.terrain) if (OPEN.includes(t)) land++;
      const tiles = new Set(set[m].map((p) => p.ty * map.w + p.tx));
      expect(tiles.size).toBeGreaterThan(land * 0.04);
      expect(tiles.size).toBeLessThan(land * 0.35);
      for (const p of set[m]) {
        const i = p.ty * map.w + p.tx;
        // a crag and what grows round it may stand at the edge of a wood
        if (!cragsNear(map, p.tx, p.ty)) expect(OPEN).toContain(map.terrain[i]);
        // a fence alone goes on over a beach, with thorn and reeds at its end by the water
        if (!/rail_|post|thornbush|reed_/.test(p.id))
          expect(map.biome[i], p.id).not.toBe(Biome.Beach);
        // clearing the tile clears the piece
        expect([Math.round(p.x) + 0, Math.round(p.y) + 0]).toEqual([p.tx, p.ty]);
      }
    });
  });

  it('is the same however often and in whatever order it is asked, and after the world grew', () => {
    const [map] = maps,
      again = generateMap(4242, { w: 96, h: 96 });
    for (let y = map.h - 1; y >= 0; y--)
      for (let x = map.w - 1; x >= 0; x--) placesFor(again, x, y, open);
    expect(all(again)).toEqual(set[0]);
    // the same land with a rim of 16 tiles more on two sides: what stood keeps its place in the world
    const wide = 16,
      w = map.w + wide,
      h = map.h + wide,
      grown: GameMap = {
        ...map,
        w,
        h,
        originX: map.originX - wide,
        originY: map.originY - wide,
        props: new Map(),
      };
    const planes = ['terrain', 'biome', 'climate', 'generatedLevel', 'flowDir'] as const;
    for (const plane of planes) {
      const from = map[plane];
      if (!from) continue;
      const to = new (from.constructor as Uint8ArrayConstructor)(w * h);
      for (let y = 0; y < map.h; y++)
        for (let x = 0; x < map.w; x++) to[(y + wide) * w + x + wide] = from[y * map.w + x];
      grown[plane] = to as never;
    }
    for (const [i, list] of map.props)
      grown.props.set((Math.floor(i / map.w) + wide) * w + (i % map.w) + wide, list);
    for (let y = 12; y < map.h - 12; y++)
      for (let x = 12; x < map.w - 12; x++) {
        const was = placesFor(map, x, y, open),
          is = placesFor(grown, x + wide, y + wide, open);
        expect(is.map((p) => [p.id, +(p.x - wide).toFixed(6), +(p.y - wide).toFixed(6)])).toEqual(
          was.map((p) => [p.id, +p.x.toFixed(6), +p.y.toFixed(6)]),
        );
      }
  });

  it('carries the side of a field on as a fence where its hedge cannot grow, on dry land alone', () => {
    let fences = 0;
    maps.forEach((map, m) => {
      onLand(map);
      for (const p of set[m]) {
        if (!/land_plains\/rail_[xy]$/.test(p.id)) continue;
        const field = parcelAt(map.seed, p.tx + map.originX, p.ty + map.originY)!;
        // it wanders in from the line as the hedge does, whose own gaps are closed with rails too
        expect(edgeOf(field, p.x + map.originX, p.y + map.originY)).toBeLessThan(1.9);
        fences++;
        expect(map.terrain[p.ty * map.w + p.tx]).not.toBe(Terrain.Water);
        expect(paintedWater(map, p.x, p.y)).toBeLessThan(0.3);
      }
    });
    expect(fences).toBeGreaterThan(5);
  });

  it('keeps every field off the strip where the grass dries out, and the desert off the fields', () => {
    let fields = 0;
    for (const seed of [4242, 7, 777, 31337, 90210, 5]) {
      const map = generateMap(seed, { w: 96, h: 96 }),
        dry = (x: number, y: number) => {
          const i = y * map.w + x;
          return (
            map.terrain[i] !== Terrain.Water &&
            [Biome.Desert, Biome.Mesa].includes(climateAtIndex(map, i))
          );
        };
      onLand(map);
      const from = [map.originX, map.originY] as const,
        ends = [map.originX + map.w - 1, map.originY + map.h - 1] as const;
      for (const p of [...parcelsIn(seed, ...from, ...ends), ...rangesIn(seed, ...from, ...ends)]) {
        fields++;
        for (let y = p.y0 - DRY_BELT; y < p.y1 + DRY_BELT; y++)
          for (let x = p.x0 - DRY_BELT; x < p.x1 + DRY_BELT; x++) {
            const tx = x - map.originX,
              ty = y - map.originY,
              // tiles beside the field's own nearest one
              dx = Math.max(p.x0 - x, 0, x - p.x1 + 1),
              dy = Math.max(p.y0 - y, 0, y - p.y1 + 1);
            if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) continue;
            if (Math.hypot(dx, dy) < DRY_BELT)
              expect(dry(tx, ty), `${seed}: ${x},${y}`).toBe(false);
            for (const q of map.props.get(ty * map.w + tx) ?? [])
              // (a dead tree on a marsh's own tile is the marsh's)
              if (
                /cactus|acacia|deadtree/.test(q.kind) &&
                (q.kind !== 'deadtree' || dry(tx, ty)) &&
                dryEdge(map, tx, ty)
              )
                expect(fieldTree(map, tx, ty, q)?.kind).toBe('dryshrub');
          }
      }
    }
    expect(fields).toBeGreaterThan(20);
  });

  it('gives way to whatever is built, paved or decked, a place too', () => {
    maps.forEach((map, m) => {
      const p = set[m][Math.floor(set[m].length / 2)];
      for (const rule of ['occupied', 'paved', 'deck'] as const) {
        const ctx = { ...open, [rule]: (x: number, y: number) => x === p.tx && y === p.ty };
        expect(placesFor(map, p.tx, p.ty, ctx)).toEqual([]);
        for (const q of all(map, ctx))
          expect([Math.round(q.x), Math.round(q.y)]).not.toEqual([p.tx, p.ty]);
      }
    });
  });

  it('leaves a balk of grass along every side that ends a grain field, and none inside it', () => {
    const map = emptyMap(5, 20, 20, Terrain.Grass);
    for (let y = 6; y < 11; y++)
      for (let x = 6; x < 11; x++)
        map.props.set(y * 20 + x, [{ kind: 'wheat', variant: 0, ox: 0, oy: 0 }]);
    const balks = (x: number, y: number) =>
      placesFor(map, x, y, open).filter((p) => p.id === 'land_under/uncut');
    let rim = 0;
    for (let y = 6; y < 11; y++)
      for (let x = 6; x < 11; x++) {
        if (x > 6 && x < 10 && y > 6 && y < 10) expect(balks(x, y)).toEqual([]);
        else rim += balks(x, y).length;
      }
    expect(rim).toBeGreaterThan(20);
    expect(placesFor(map, 6, 6, { ...open, occupied: () => true })).toEqual([]);
  });

  it('leaves clear ground round whatever is built', () => {
    maps.forEach((map, m) => {
      const planned = set[m].filter((p) => /land_plains\/(hedge|fold|lime)/.test(p.id));
      for (const p of planned.filter((_, n) => n % 9 === 0)) {
        const at = { x: p.tx + 1, y: p.ty },
          ctx = { ...open, occupied: (x: number, y: number) => x === at.x && y === at.y };
        for (let ty = at.y - 6; ty <= at.y + 6; ty++)
          for (let tx = at.x - 6; tx <= at.x + 6; tx++)
            for (const q of placesFor(map, tx, ty, ctx))
              if (/land_plains\/(hedge|fold|lime|stile)|land_plains\/gate_[xy]/.test(q.id))
                expect(Math.max(Math.abs(tx - at.x), Math.abs(ty - at.y)), q.id).toBeGreaterThan(2);
      }
    });
  });

  it('keeps two places apart, and none on the edge of a level but what needs no room', () => {
    const small = new Set(
      Object.values(PLACE_BOOKS).flatMap((b) =>
        b.places.filter((p) => p.edge).map((p) => p.pieces[0].id),
      ),
    );
    for (const id of small) expect(id).not.toMatch(/hut|adit|fold|spring/);
    for (const map of maps) {
      const middles: [number, number][] = [];
      for (let y = 0; y < map.h; y++)
        for (let x = 0; x < map.w; x++) {
          const place = placeAt(map, x, y);
          if (place) {
            middles.push([x, y]);
            if (place.length && small.has(place[0].id)) continue;
            for (const [dx, dy] of [
              [1, 0],
              [0, 1],
              [-1, 0],
              [0, -1],
            ])
              expect(levelAt(map, x + dx, y + dy)).toBe(levelAt(map, x, y));
          }
        }
      expect(middles.length).toBeGreaterThan(5);
      const least = Math.min(...Object.values(PLACE_BOOKS).map((b) => b.apart));
      middles.forEach(([ax, ay], n) => {
        for (const [bx, by] of middles.slice(n + 1))
          expect(Math.max(Math.abs(ax - bx), Math.abs(ay - by))).toBeGreaterThan(least);
      });
    }
  });

  it('gathers: a tile beside one with a drift has one far more often than any tile', () => {
    maps.forEach((map, m) => {
      const drift = set[m].filter((p) => /grass|flower|pop|ox|corn|clov|lup|heath|fern/.test(p.id)),
        tiles = new Set(drift.map((p) => p.ty * map.w + p.tx)),
        share = tiles.size / (map.w * map.h);
      let beside = 0;
      for (const i of tiles) if (tiles.has(i + 1)) beside++;
      expect(beside / tiles.size).toBeGreaterThan(share * 3);
    });
  });

  it('hides small things of the map on open land only, and never a tree or a deposit', () => {
    for (const map of maps)
      for (const [i, list] of map.props)
        for (const p of list)
          if (lonely(map, i % map.w, Math.floor(i / map.w), p)) {
            expect(map.terrain[i]).not.toBe(Terrain.Forest);
            expect([
              'stump',
              'log',
              'fern',
              'mushrooms',
              'heather',
              'dryshrub',
              'flowers',
              'bush',
              'rock',
              'boulder',
            ]).toContain(p.kind);
          }
  });
});
