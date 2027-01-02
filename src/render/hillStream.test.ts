import { beforeAll, describe, expect, it } from 'vitest';
import { generateMap } from '../world/mapgen';
import { Terrain, type GameMap } from '../world/tiles';
import { isTree } from './assetScale';
import { fallDrop } from '../world/waterfalls';
import {
  HILL_HALF,
  cobble,
  courseAt,
  coursePoint,
  plumb,
  runAt,
  streamAt,
  type CoursePoint,
  type Lay,
  type StreamSite,
} from './hillStream';
import { bankFor } from './riverBank';
import { YOUNG, snowByIce, streamStones, treeHeight } from './streamStones';
import { channelsOf, isRiver, riverAt, type Channels, type RiverPoint } from './waterPaint';

const DX = [0, 1, 0, -1],
  DY = [-1, 0, 1, 0];
/** every way a stream can come in and go out */
const WAYS = [0, 1, 2, 3].flatMap((to) =>
  [-1, 0, 1, 2, 3].filter((from) => from < 0 || (from + 2) % 4 !== to).map((from) => [from, to]),
);

describe('the course of a stream through a tile', () => {
  it('is told the same both ways', () => {
    const p = [0, 0],
      c: CoursePoint = { s: 0, q: 0 };
    for (const [from, to] of WAYS)
      for (const s of [0.05, 0.3, 0.5, 0.8, 0.95])
        for (const q of [-0.3, 0, 0.2]) {
          coursePoint(from, to, s, q, p);
          courseAt(from, to, p[0], p[1], c);
          expect(c.s, `${from} ${to}`).toBeCloseTo(s, 6);
          expect(c.q, `${from} ${to}`).toBeCloseTo(q, 6);
        }
  });

  it('meets the next tile with no seam, in place and in what is drawn along it', () => {
    const a = [0, 0],
      b = [0, 0];
    for (const [from, to] of WAYS)
      for (const next of [0, 1, 2, 3]) {
        if ((to + 2) % 4 === next) continue;
        for (const q of [-0.2, 0, 0.13]) {
          coursePoint(from, to, 1, q, a);
          coursePoint(to, next, 0, q, b);
          expect(a[0]).toBeCloseTo(b[0] + DX[to], 6);
          expect(a[1]).toBeCloseTo(b[1] + DY[to], 6);
        }
        expect(runAt(from, to, 7, 9, 1)).toBeCloseTo(runAt(to, next, 7 + DX[to], 9 + DY[to], 0), 6);
        // and it goes on in a bend, so no streak of the picture stands still there
        expect(Math.abs(runAt(from, to, 7, 9, 1) - runAt(from, to, 7, 9, 0))).toBeGreaterThan(0.15);
      }
  });
});

describe('the rock beside the stream', () => {
  it('has blocks with lit and shaded sides, earth between them, and no colour of its own', () => {
    const c = [0, 0, 0];
    let light = 0,
      dark = 0;
    for (let y = 0; y < 60; y++)
      for (let x = 0; x < 60; x++) {
        cobble(x, y, 6, c);
        expect(c.every((v) => v > 20 && v < 232)).toBe(true);
        // warm, as the crags are
        expect(c[0]).toBeGreaterThan(c[2]);
        if (c[0] > 165) light++;
        if (c[0] < 100) dark++;
      }
    expect(light).toBeGreaterThan(300);
    expect(dark).toBeGreaterThan(300);
  });
});

describe('what falls over a step', () => {
  it('leaves its bed at the lip and comes back to it below, with no jump on the way', () => {
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
    ]) {
      expect(plumb(-0.3, dx, dy)).toBe(0);
      expect(Math.abs(plumb(0.75, dx, dy))).toBe(0);
      let most = 0;
      for (let at = -0.3; at < 0.8; at += 0.01) {
        most = Math.max(most, Math.abs(plumb(at, dx, dy)));
        expect(Math.abs(plumb(at + 0.01, dx, dy) - plumb(at, dx, dy))).toBeLessThan(0.012);
      }
      expect(most).toBeGreaterThan(0.1);
      // never as far as the stream is wide
      expect(most).toBeLessThan(2 * HILL_HALF);
    }
  });
});

describe('the falls of a world', () => {
  let map: GameMap, c: Channels;
  const falls: number[] = [];
  beforeAll(() => {
    map = generateMap(777, { w: 160, h: 160 });
    c = channelsOf(map, 11);
    for (let i = 0; i < map.w * map.h; i++) if (fallDrop(map.feature![i])) falls.push(i);
  });
  const river: RiverPoint = { water: 0, still: 0, bank: 0 };
  const paint = (tile: number, x: number, y: number) => {
    riverAt(c, map, tile, x, y, river);
    const o: Lay = { r: 0, g: 0, b: 0, a: 0, dark: 0 },
      flat = (v: number) => (out: number[]) => out.fill(v),
      site: StreamSite = {
        map,
        course: c.course,
        legs: c.legs[tile],
        tile,
        x,
        y,
        water: river.water,
        line: river.line!,
        steps: c.falls.get(tile),
        winter: 0,
        snow: 0,
        lineAt: (dx, dy) => {
          const at = Math.round(y + dy) * map.w + Math.round(x + dx),
            aside: RiverPoint = { water: 0, still: 0, bank: 0 };
          riverAt(c, map, isRiver(map, at) ? at : tile, x + dx, y + dy, aside);
          return aside.line!;
        },
        stone: flat(100),
        gravel: flat(100),
        fall: (_u, _v, out) => {
          out[0] = 90;
          out[1] = 160;
          out[2] = 180;
        },
      };
    streamAt(site, o);
    return { o, water: river.water };
  };

  it('are no wider than their stream: nothing of the water is laid beyond its banks', () => {
    expect(falls.length).toBeGreaterThan(20);
    for (const i of falls) {
      const x = i % map.w,
        y = (i - x) / map.w;
      for (let v = -0.48; v <= 0.48; v += 0.06)
        for (let u = -0.48; u <= 0.48; u += 0.06) {
          const { o, water } = paint(i, x + u, y + v);
          // on the banks there is stone alone: grey, where water is blue
          if (water === 0 && o.a > 0) expect(o.b - o.r, `${x + u}, ${y + v}`).toBeLessThan(5);
        }
    }
  });

  it('keep nearly one width down a hill, drawn in at a lip and wider in the pool below', () => {
    for (const i of falls) {
      if (c.course.high[i] < 1) continue;
      const to = map.flowDir![i] - 1,
        p = [0, 0];
      for (const s of [0.1, 0.4, 0.7, 0.95]) {
        let wide = 0;
        for (let q = -0.49; q < 0.49; q += 0.01) {
          coursePoint(c.course.from[i], to, s, q, p);
          riverAt(c, map, i, (i % map.w) + p[0], Math.floor(i / map.w) + p[1], river);
          if (river.water > 0.5) wide += 0.01;
        }
        if (c.course.milk[i] === 1 && s < 0.4) continue; // the mouth of the ice
        expect(wide, `${i} at ${s}`).toBeGreaterThan(2 * HILL_HALF - 0.09);
        expect(wide, `${i} at ${s}`).toBeLessThan(2 * HILL_HALF + 0.12);
      }
    }
  });

  it('have their stones beside the water, on their own tile', () => {
    let n = 0;
    for (let i = 0; i < map.w * map.h; i++) {
      if (!isRiver(map, i)) continue;
      const x = i % map.w,
        y = (i - x) / map.w;
      for (const p of streamStones(map, x, y) ?? []) {
        n++;
        expect([Math.round(p.x), Math.round(p.y)]).toEqual([x, y]);
        riverAt(c, map, i, p.x, p.y, river);
        expect(river.water).toBeLessThan(0.9);
      }
    }
    expect(n).toBeGreaterThan(20);
  });

  it('keep their stones clear of a bridge on the next tile', () => {
    // the stream of map 777 falls at (113, 76), beside a bridge on (113, 77)
    const free = { occupied: () => false, paved: () => false, deck: () => false },
      beside = { ...free, deck: (x: number, y: number) => x === 113 && y === 77 };
    expect(bankFor(map, 113, 76, free).length).toBeGreaterThan(0);
    for (const p of bankFor(map, 113, 76, beside)) expect(p.y).toBeLessThan(76.5 - 0.3);
  });

  it('shows the trees before them as young ones: every tree of the map still stands there', () => {
    let young = 0;
    for (const [i, list] of map.props)
      for (const p of list) {
        if (!isTree(p.kind)) continue;
        const high = treeHeight(map, i % map.w, Math.floor(i / map.w), p.ox, p.oy);
        // never nothing: high enough to be seen on its tile
        expect(high).toBeGreaterThanOrEqual(YOUNG[0]);
        if (high < Infinity) young++;
      }
    expect(YOUNG[0]).toBeGreaterThan(16);
    expect(young).toBeGreaterThan(3);
  });

  it('lay old snow near the ice alone, and only on ground that stands high', () => {
    let n = 0;
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++)
        for (const p of snowByIce(map, x, y)) {
          n++;
          expect(p.flat).toBe(true);
          expect([Math.round(p.x), Math.round(p.y)]).toEqual([x, y]);
          let near = false;
          for (let b = -3; b <= 3; b++)
            for (let a = -3; a <= 3; a++)
              near ||= map.terrain[(y + b) * map.w + x + a] === Terrain.Ice;
          expect(near).toBe(true);
        }
    expect(n).toBeGreaterThan(0);
  });
});
