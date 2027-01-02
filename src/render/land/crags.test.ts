import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { levelAt } from '../../world/elevation';
import { emptyMap, generateMap } from '../../world/mapgen';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../../world/tiles';
import type { IslePiece } from '../isle';
import type { BankContext } from '../riverBank';
import { cragsAt, cragsFor, cragsNear } from './crags';
import { HillForm, waveAt } from './treads';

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
/** Whether tile (x, y) is of a level of at most four tiles that stands up by itself. */
function knoll(map: GameMap, x: number, y: number) {
  const level = levelAt(map, x, y),
    all = [[x, y]];
  for (let n = 0; n < all.length && all.length < 6; n++)
    for (const [a, b] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]) {
      const p = all[n][0] + a,
        q = all[n][1] + b;
      if (levelAt(map, p, q) >= level && !all.some(([c, d]) => c === p && d === q))
        all.push([p, q]);
    }
  return level > 0 && all.length <= 4;
}
/** World px the edge of the upper turf lies over the middle of a step's slope (turfSlope.ts). */
const TURF = 8;
const great = (p: IslePiece) => p.id.startsWith('land_stone/crag_');
const maps = [777, 4242].map((seed) => generateMap(seed, { w: 128, h: 128 }));

const { frames, resolution } = JSON.parse(
    readFileSync('public/assets/land_stone.json', 'utf8'),
  ) as {
    resolution: number;
    frames: Record<string, { x: number; y: number; w: number; h: number; ax: number; ay: number }>;
  },
  sheet = PNG.sync.read(readFileSync('public/assets/land_stone.png'));
/** Whether crag `p`, its foot at height `z`, covers point (X, Y) of the picture, world px. */
function covers(p: IslePiece, z: number, X: number, Y: number) {
  const f = frames[p.id],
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
  it('stand on dry land below a step, never in the red country or in the desert', () => {
    let seen = 0;
    for (const map of maps)
      for (const p of all(map).filter((q) => great(q) && !/boulders/.test(q.id))) {
        const x = Math.round(p.x),
          y = Math.round(p.y),
          i = y * map.w + x,
          level = levelAt(map, x, y);
        seen++;
        expect([Terrain.Water, Terrain.Ice, Terrain.Sand]).not.toContain(map.terrain[i]);
        expect([Biome.Mesa, Biome.Desert]).not.toContain(climateAtIndex(map, i));
        // higher ground lies right behind it
        const behind = [];
        for (let d = 0; d <= 3; d++)
          for (let e = 0; e <= 3; e++)
            if (x >= d && y >= e) behind.push(levelAt(map, x - d, y - e));
        expect(Math.max(...behind), `${p.id} at ${p.x},${p.y}`).toBeGreaterThan(level);
      }
    expect(seen).toBeGreaterThan(20);
    expect(all(terraces(3, 2, 2, Biome.Mesa))).toEqual([]);
    expect(all(terraces(3, 2, 2, Biome.Desert))).toEqual([]);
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
    // (what a great mass near the new land changes about it lies nearer the old edge than this)
    for (let y = 26; y < map.h - 26; y++)
      for (let x = 26; x < map.w - 26; x++) {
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
    for (const rise of [1, 2])
      for (const deep of [2, 3])
        for (let seed = 0; seed < 5; seed++) {
          const map = terraces(seed, rise, deep),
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
      // (one large enough to hide the tile behind it)
      i = all(map).filter((p) => great(p) && (frames[p.id].w / resolution) * p.scale! > 56)[5],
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

  it('make about a third of the banks of stony land stone, and never all of a stretch', () => {
    let steps = 0,
      wide = 0;
    for (const map of maps)
      for (let y = 0; y < map.h - 1; y++)
        for (let x = 0; x < map.w - 1; x++) {
          const k = y * map.w + x;
          if (![Terrain.Rock, Terrain.Mountain].includes(map.terrain[k])) continue;
          for (const [a, b] of [
            [1, 0],
            [0, 1],
          ])
            if (levelAt(map, x, y) > levelAt(map, x + a, y + b)) steps++;
          for (const p of cragsFor(map, x, y, open).filter(
            (q) => great(q) || /sunk_crag_|fall_/.test(q.id),
          ))
            wide += (frames[p.id].w / resolution) * (p.scale ?? 1) * 0.8;
        }
    expect(steps).toBeGreaterThan(100);
    expect(wide / 32 / steps).toBeGreaterThan(0.15);
    expect(wide / 32 / steps).toBeLessThan(0.45);
  });

  it('never stand one on the head of another on a mountain: a strip of tread shows between', () => {
    let pairs = 0;
    for (const map of [...maps, generateMap(777, { w: 160, h: 160 })]) {
      const rock = all(map)
        .filter((p) => great(p) && !/boulders|leaning/.test(p.id))
        .filter((p) => map.terrain[Math.round(p.y) * map.w + Math.round(p.x)] === Terrain.Mountain)
        .map((p) => {
          const level = levelAt(map, Math.round(p.x), Math.round(p.y)),
            size = (p.scale ?? 1) / resolution;
          return {
            level,
            X: (p.x - p.y) * 32,
            Y: (p.x + p.y) * 16 - level * 9.8,
            wide: frames[p.id].w * size,
            high: frames[p.id].ay * size,
          };
        });
      for (const back of rock)
        for (const front of rock) {
          if (front.level >= back.level || front.Y <= back.Y || front.Y - back.Y > 90) continue;
          if (Math.abs(front.X - back.X) > 0.115 * (front.wide + back.wide)) continue;
          pairs++;
          // the front one's top does not reach over the back one's foot
          expect(front.Y - front.high).toBeGreaterThan(back.Y - 4);
        }
    }
    expect(pairs).toBeGreaterThan(0);
  });

  it('run out along their step in low outcrops, never far from the crag they belong to', () => {
    let low = 0;
    for (const map of maps) {
      const list = all(map),
        crags = list.filter(great);
      for (const p of list) {
        if (!/sunk_crag_|fall_/.test(p.id)) continue;
        const k = Math.round(p.y) * map.w + Math.round(p.x);
        if (![Terrain.Rock, Terrain.Mountain].includes(map.terrain[k])) continue;
        // the rock of a knoll stands there because the knoll does, wherever the crags are; the next
        // test has those
        if (knoll(map, Math.round(p.x), Math.round(p.y))) continue;
        low++;
        // lower than the crag it belongs to; what joins two of them may be as high as the lesser
        const tall = (q: IslePiece) => (frames[q.id].ay / resolution) * (q.scale ?? 1),
          by = crags.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1.75);
        expect(tall(p)).toBeLessThan(Math.max(24, ...by.map(tall)));
        // (a crag that would stand on another's head is gone, what lay beside it stays)
        expect(Math.min(...crags.map((q) => Math.hypot(q.x - p.x, q.y - p.y)))).toBeLessThan(7);
      }
    }
    expect(low).toBeGreaterThan(10);
  });

  it('stand on every knoll of a few stony tiles, one on each, unless it is built on', () => {
    const map = terraces(5, 0, 4);
    for (const [x, y] of [
      [20, 20],
      [21, 20],
      [30, 12],
    ])
      map.generatedLevel![y * 48 + x] = 1;
    // six tiles are a tread and no knoll
    for (let k = 0; k < 6; k++) map.generatedLevel![(36 + (k >> 1)) * 48 + 12 + (k & 1)] = 1;
    const rocks = all(map).filter((p) => /sunk_crag_/.test(p.id));
    expect(rocks.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).sort()).toEqual([
      '21,20',
      '30,12',
    ]);
    const built = { ...open, occupied: (x: number, y: number) => x === 30 && y === 12 };
    expect(all(map, built).filter((p) => /sunk_crag_/.test(p.id))).toHaveLength(1);
  });

  it('are the face itself on long runs of a steep slope: their top is the edge, their foot the tread', () => {
    const map = generateMap(777, { w: 160, h: 160 }),
      faces = all(map).filter((p) => p.z !== undefined && /face_|crag_/.test(p.id)),
      hill = new HillForm();
    hill.begin(
      new Uint8Array(160 * 160).map((_, k) => levelAt(map, k % 160, Math.floor(k / 160))),
      ...([160, 160, 0, 0, 160, 160] as const),
    );
    expect(faces.length).toBeGreaterThan(20);
    for (const p of faces) {
      // the height of the picture's top over the map point it is seen at is that of a level's line
      // (over its foot, where the rock of the picture begins)
      const f = frames[p.id];
      let row = 0;
      while (sheet.data[((f.y + row) * sheet.width + Math.round(f.x + f.ax)) * 4 + 3] < 128) row++;
      const top = ((f.ay - row) / resolution) * (p.scale ?? 1),
        Y = (p.x + p.y) * 16 - p.z! - top;
      let near = 99;
      for (let s = (p.x + p.y) / 2 - 2; s < (p.x + p.y) / 2 + 0.3; s += 0.01) {
        const x = s + (p.x - p.y) / 2,
          y = s - (p.x - p.y) / 2;
        hill.read(x, y);
        const own = hill.h,
          h = own + waveAt(hill, x + map.originX, y + map.originY);
        if (Math.abs(h - Math.floor(h) - 0.5) < 0.04)
          near = Math.min(near, Math.abs(s * 32 - own * 9.8 - TURF - Y));
      }
      expect(near, p.id).toBeLessThan(8);
    }
    // most of them have the next one right beside them
    const joined = faces.filter((p) =>
      faces.some(
        (q) =>
          q !== p &&
          Math.abs(Math.abs(q.x - q.y - p.x + p.y) * 32 - 38) < 16 &&
          Math.hypot(q.x - p.x, q.y - p.y) < 1.6,
      ),
    );
    expect(joined.length / faces.length).toBeGreaterThan(0.6);
  });

  it('leave a stream half a tile of bank on stony land', () => {
    // a mountain with a glacier's stream down its side
    let near = 0;
    for (const map of [generateMap(777, { w: 160, h: 160 })])
      for (let y = 2; y < map.h - 2; y++)
        for (let x = 2; x < map.w - 2; x++) {
          if (![Terrain.Rock, Terrain.Mountain].includes(map.terrain[y * map.w + x])) continue;
          for (const p of cragsFor(map, x, y, open).filter(great)) {
            const half = ((frames[p.id].w / resolution) * (p.scale ?? 1)) / 64;
            for (let ty = y - 2; ty <= y + 2; ty++)
              for (let tx = x - 2; tx <= x + 2; tx++)
                if ([Terrain.Water, Terrain.Ice].includes(map.terrain[ty * map.w + tx])) {
                  near++;
                  expect(Math.hypot(tx - p.x, ty - p.y) - half * 0.7).toBeGreaterThan(0.75);
                }
          }
        }
    expect(near).toBeGreaterThan(5);
  });
});
