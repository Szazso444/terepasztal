import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { levelAt } from '../../world/elevation';
import { emptyMap, generateMap } from '../../world/mapgen';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../../world/tiles';
import type { IslePiece } from '../isle';
import type { BankContext } from '../riverBank';
import { cragsAt, cragsFor, cragsNear } from './crags';

const open: BankContext = { occupied: () => false, paved: () => false, deck: () => false };
/** A stony hill of terraces `deep` tiles wide that go down toward the camera, `rise` levels each. */
function terraces(
  seed: number,
  rise: number,
  deep: number,
  biome: Biome = Biome.Mountain,
): GameMap {
  const map = emptyMap(seed, 48, 48);
  map.generatedLevel = new Uint8Array(48 * 48);
  for (let y = 0; y < 48; y++)
    for (let x = 0; x < 48; x++) {
      const k = y * 48 + x;
      map.generatedLevel[k] =
        rise * Math.max(0, Math.min(5, Math.ceil((38 - Math.max(x, y)) / deep)));
      map.biome[k] = biome;
      map.terrain[k] = biome === Biome.Mountain ? Terrain.Mountain : Terrain.Grass;
    }
  map.climate = map.biome.map((b) => (b === Biome.Mountain ? Biome.Plains : b));
  return map;
}
const all = (map: GameMap, ctx = open) => {
  const out: IslePiece[] = [];
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++) out.push(...cragsFor(map, x, y, ctx));
  return out;
};
const great = (p: IslePiece) => /^land_(stone|desert)\/crag_/.test(p.id);
const maps = [777, 4242].map((seed) => generateMap(seed, { w: 128, h: 128 }));

/** The atlas a crag's picture is in, by its group. */
const atlases = Object.fromEntries(
  ['land_stone', 'land_desert'].map((group) => [
    group,
    {
      ...(JSON.parse(readFileSync(`public/assets/${group}.json`, 'utf8')) as {
        resolution: number;
        frames: Record<
          string,
          { x: number; y: number; w: number; h: number; ax: number; ay: number }
        >;
      }),
      sheet: PNG.sync.read(readFileSync(`public/assets/${group}.png`)),
    },
  ]),
);
/** Whether crag `p`, its foot at height `z`, covers point (X, Y) of the picture, world px. */
function covers(p: IslePiece, z: number, X: number, Y: number) {
  const { frames, resolution, sheet } = atlases[p.id.split('/')[0]],
    f = frames[p.id],
    k = resolution / (p.scale ?? 1),
    u = Math.round((X - (p.x - p.y) * 32) * k + f.ax),
    v = Math.round((Y - ((p.x + p.y) * 16 - z)) * k + f.ay);
  return (
    u >= 0 &&
    v >= 0 &&
    u < f.w &&
    v < f.h &&
    sheet.data[((f.y + v) * sheet.width + f.x + u) * 4 + 3] > 128
  );
}

describe('the crags of the hills', () => {
  it('stand on dry land below a step, never in the red country, and of sandstone in the desert', () => {
    let seen = 0;
    for (const map of maps)
      for (const p of all(map).filter((q) => great(q) && !/boulders/.test(q.id))) {
        const x = Math.round(p.x),
          y = Math.round(p.y),
          i = y * map.w + x,
          level = levelAt(map, x, y);
        seen++;
        const dry = climateAtIndex(map, i) === Biome.Desert;
        expect([Terrain.Water, Terrain.Ice, ...(dry ? [] : [Terrain.Sand])]).not.toContain(
          map.terrain[i],
        );
        expect(climateAtIndex(map, i)).not.toBe(Biome.Mesa);
        expect(p.id.startsWith('land_desert/')).toBe(dry);
        // higher ground lies right behind it
        const behind = [];
        for (let d = 0; d <= 3; d++)
          for (let e = 0; e <= 3; e++)
            if (x >= d && y >= e) behind.push(levelAt(map, x - d, y - e));
        expect(Math.max(...behind), `${p.id} at ${p.x},${p.y}`).toBeGreaterThan(level);
      }
    expect(seen).toBeGreaterThan(20);
    expect(all(terraces(3, 2, 2, Biome.Mesa))).toEqual([]);
  });

  it('are the same however they are asked, and stay when the map grows', () => {
    const [map] = maps,
      wide = 16,
      w = map.w + wide,
      h = map.h + wide,
      grown = {
        ...map,
        w,
        h,
        originX: map.originX - wide,
        originY: map.originY - wide,
        props: new Map(),
      } as GameMap;
    for (const plane of ['terrain', 'biome', 'climate', 'generatedLevel'] as const) {
      const from = map[plane]!,
        to = new Uint8Array(w * h);
      for (let y = 0; y < map.h; y++)
        to.set(from.subarray(y * map.w, (y + 1) * map.w), (y + wide) * w + wide);
      grown[plane] = to as never;
    }
    for (let y = 12; y < map.h - 12; y++)
      for (let x = 12; x < map.w - 12; x++) {
        const was = cragsFor(map, x, y, open).map((p) => `${p.id} ${p.scale}`);
        expect(cragsFor(grown, x + wide, y + wide, open).map((p) => `${p.id} ${p.scale}`)).toEqual(
          was,
        );
      }
  });

  it('never repeat a picture within a group, nor keep an even step between two', () => {
    const gaps: number[] = [];
    for (const map of maps)
      for (let y = 0; y < map.h; y++)
        for (let x = 0; x < map.w; x++) {
          const group = (cragsAt(map, x, y) ?? []).filter(great);
          const main = group.filter((p) => !/boulders|leaning/.test(p.id));
          expect(new Set(main.map((p) => p.id)).size).toBe(main.length);
          group.sort((p, q) => p.x - p.y - q.x + q.y);
          for (let k = 1; k < group.length; k++)
            gaps.push(group[k].x - group[k].y - group[k - 1].x + group[k - 1].y);
        }
    const mean = gaps.reduce((s, v) => s + v, 0) / gaps.length,
      spread = Math.sqrt(gaps.reduce((s, v) => s + (v - mean) ** 2, 0) / gaps.length);
    expect(gaps.length).toBeGreaterThan(10);
    expect(spread).toBeGreaterThan(mean * 0.2);
  });

  it('cover no more than trees may: most ledges show, and each of them somewhere', () => {
    for (const [rise, biome] of [
      [1, Biome.Mountain],
      [2, Biome.Mountain],
      [1, Biome.Desert],
      [2, Biome.Desert],
    ])
      for (const deep of [2, 3])
        for (let seed = 0; seed < 5; seed++) {
          const map = terraces(seed, rise, deep, biome),
            step = 9.8,
            crags = all(map)
              .filter(great)
              .map((p) => ({ p, z: levelAt(map, Math.round(p.x), Math.round(p.y)) * step })),
            ledges = new Map<number, [number, number]>();
          for (let y = 18; y < 40; y++)
            for (let x = 18; x < 40; x++) {
              const level = levelAt(map, x, y),
                z = level * step,
                hid = crags.some(({ p, z: foot }) =>
                  covers(p, foot, (x - y) * 32, (x + y) * 16 - z),
                ),
                own = ledges.get(level) ?? [0, 0];
              own[hid ? 1 : 0]++;
              ledges.set(level, own);
            }
          let hidden = 0,
            tiles = 0;
          for (const [level, [free, hid]] of ledges) {
            hidden += hid;
            tiles += free + hid;
            expect(free / (free + hid), `level ${level} seed ${seed}`).toBeGreaterThan(0.5);
          }
          expect(hidden / tiles, `rise ${rise} deep ${deep} seed ${seed}`).toBeLessThan(0.3);
        }
  });

  it('give way to what is built where they stand, behind them and right before them', () => {
    const map = maps[0],
      i = all(map).filter(great)[5],
      x = Math.round(i.x),
      y = Math.round(i.y),
      there = (bx: number, by: number) =>
        cragsFor(map, x, y, { ...open, occupied: (a, b) => a === bx && b === by }).some(
          (p) => p.id === i.id,
        );
    expect(there(-9, -9)).toBe(true);
    for (const [dx, dy] of [
      [0, 0],
      [-1, -1],
      [1, 0],
      [0, 1],
    ])
      expect(there(x + dx, y + dy), `${dx},${dy}`).toBe(false);
    expect(there(x + 5, y + 5)).toBe(true);
    expect(cragsNear(map, x, y)).toBe(true);
  });
});
