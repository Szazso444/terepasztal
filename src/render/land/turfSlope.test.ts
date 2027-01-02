import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Biome } from '../../world/tiles';
import { buildRelief, reliefHeight } from '../terrainRelief';
import { isLitter, slopeLight } from './turfSlope';
import { Verdure } from './verdure';

const W = 24,
  LEFT = -800,
  TOP = -100,
  WIDE = 1600,
  HIGH = 900;
/** A forest country with a plateau one level up in the middle of it, its slopes laid into one picture. */
const map = emptyMap(3, W, W);
map.generatedLevel = new Uint8Array(W * W);
for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) map.generatedLevel[y * W + x] = 1;
map.biome!.fill(Biome.Forest);
const relief = buildRelief(map, new Set()),
  laid = (area = { x: 0, y: 0, w: W, h: W }, free = () => true) => {
    const green = new Verdure();
    green.begin(
      map,
      relief,
      area,
      { left: LEFT, top: TOP, width: WIDE, height: HIGH, scale: 1 },
      free,
      (_x, _y, out) => {
        [out[0], out[1], out[2]] = GRASS;
        return true;
      },
    );
    return green;
  },
  GRASS = [124, 138, 52],
  luma = (c: readonly number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2],
  slopes = laid();
/** The brightness of a pixel against the meadow's, its blades with it or not. */
const bright = (green: Verdure, X: number, Y: number, blades = true) => {
  const p = Math.round(Y - TOP) * WIDE + Math.round(X - LEFT),
    c = [...GRASS];
  green.slopes.paint(p, c, 1, 0);
  if (blades && green.turf(p) > 0) green.lay(p, c, GRASS, 1);
  return luma(c) / luma(GRASS);
};
/** The picture's point of map point (x, y). */
const seen = (x: number, y: number) =>
  [(x - y) * 32, (x + y) * 16 - reliefHeight(map, relief, x, y)] as const;
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
/** The sides of the plateau that face the camera, a point `t` along each. */
const FRONT: ((t: number) => readonly [number, number])[] = [
  (t: number) => [15.5, t] as const,
  (t: number) => [t, 15.5] as const,
];

describe('a slope with a face', () => {
  it('leaves level ground as it was', () => {
    for (const [x, y] of [
      [12, 12],
      [4, 4],
      [20, 6],
    ])
      expect(bright(slopes, ...seen(x, y))).toBe(1);
  });

  it('tells the two levels apart all along: a lit shoulder over a dark face', () => {
    for (const side of FRONT)
      for (let t = 9; t < 15; t += 0.25) {
        // the mean of a hand's breadth of the line, straight down the picture
        const rows = Array.from({ length: 56 }, (_, k) =>
          mean(
            [-3, -2, -1, 0, 1, 2, 3].map((d) => {
              const [X, Y] = seen(...side(t));
              return bright(slopes, X + d, Y + k - 30);
            }),
          ),
        );
        expect(Math.max(...rows) / Math.min(...rows)).toBeGreaterThan(1.45);
        expect(Math.min(...rows)).toBeGreaterThan(0.3);
        // the light is above the dark
        expect(rows.indexOf(Math.max(...rows))).toBeLessThan(rows.indexOf(Math.min(...rows)));
      }
  });

  it('hides no level, not even one that is a single tile wide', () => {
    // all over the world's waves: a knoll and a hole in every seventh tile
    const spots = emptyMap(3, 64, 64),
      levels = (spots.generatedLevel = new Uint8Array(64 * 64).fill(1));
    spots.biome!.fill(Biome.Forest);
    const tiles: [number, number][] = [];
    for (let y = 6; y < 58; y += 7)
      for (let x = 6; x < 58; x += 7) {
        levels[y * 64 + x] = (x + y) % 2 ? 2 : 0;
        tiles.push([x, y]);
      }
    const rises = buildRelief(spots, new Set());
    for (const [x, y] of tiles) {
      const green = new Verdure(),
        left = (x - y) * 32 - 100,
        top = (x + y) * 16 - 90;
      green.begin(
        spots,
        rises,
        { x: x - 2, y: y - 2, w: 5, h: 5 },
        { left, top, width: 200, height: 180, scale: 1 },
        () => true,
      );
      let dark = 0;
      for (let p = 0; p < 200 * 180; p++) {
        const v = green.slopes.at(p);
        if (v > 0.2 && v < 1.2) dark++;
      }
      expect(dark, `tile ${x}, ${y}`).toBeGreaterThan(60);
    }
  });

  it('has no cut edge: its light never jumps', () => {
    for (const near of [1, 0, -1])
      for (let v = -1; v < 2; v += 0.02)
        expect(Math.abs(slopeLight(v + 0.02, near, 0) - slopeLight(v, near, 0))).toBeLessThan(0.07);
    let jumps = 0,
      all = 0;
    for (const side of FRONT)
      for (let t = 9; t < 15; t += 0.1)
        for (let k = -30; k < 26; k++) {
          const [X, Y] = seen(...side(t));
          all++;
          if (Math.abs(bright(slopes, X, Y + k, false) - bright(slopes, X, Y + k + 1, false)) > 0.3)
            jumps++;
        }
    expect(jumps / all).toBeLessThan(0.02);
  });

  it('runs in no straight line', () => {
    for (const side of FRONT) {
      // how far below the tiles' own line the middle of the face lies, along the side. (Not where it is
      // darkest: bare earth in it is lighter than the shade at its foot.)
      const off = Array.from({ length: 24 }, (_, n) => {
        const [X, Y] = seen(...side(9 + n / 4));
        for (let k = -30; k < 26; k++) {
          const v = slopes.slopes.at(Math.round(Y + k - TOP) * WIDE + Math.round(X - LEFT));
          if (v >= 0.5 && v < 1) return k;
        }
        return NaN;
      });
      for (let n = 0; n + 8 <= off.length; n++) {
        const part = off.slice(n, n + 8);
        expect(Math.max(...part) - Math.min(...part)).toBeGreaterThan(1);
      }
      // and stays at its step, within two thirds of a tile
      for (const v of off) expect(Math.abs(v)).toBeLessThan(0.67 * 32);
    }
  });

  it('is the same from two chunks', () => {
    const a = laid({ x: 8, y: 8, w: 8, h: 8 }),
      b = laid({ x: 16, y: 8, w: 8, h: 8 });
    // on both sides of their border, x 15.5
    for (let y = 9; y < 15; y += 0.05)
      for (const x of [15.3, 15.5, 15.7]) {
        const at = seen(x, y);
        expect(bright(a, ...at)).toBeCloseTo(bright(b, ...at), 5);
      }
  });

  it('grows nothing where something is built', () => {
    const bare = laid(undefined, () => false);
    for (const side of FRONT)
      for (let t = 9; t < 15; t += 0.1)
        for (let k = -20; k < 20; k++) {
          const [X, Y] = seen(...side(t));
          expect(bare.turf(Math.round(Y + k - TOP) * WIDE + Math.round(X - LEFT))).toBe(0);
        }
  });

  it('tells fallen leaves from grass and straw', () => {
    for (const leaves of [
      [124, 101, 67],
      [176, 116, 54],
      [204, 150, 48],
      [110, 104, 60],
    ])
      expect(isLitter(leaves)).toBe(true);
    for (const grass of [
      [124, 138, 54],
      [160, 148, 70],
      [190, 172, 96],
      [76, 106, 48],
    ])
      expect(isLitter(grass)).toBe(false);
  });

  it('keeps a cap of snow on its shoulder and little on its face', () => {
    const cap: number[] = [],
      face: number[] = [];
    for (let p = 0; p < WIDE * HIGH; p++) {
      const v = slopes.slopes.at(p);
      if (v > -0.35 && v < -0.2) cap.push(slopes.slopes.snowOn(p, 0.6, 0.9));
      if (v > 0.45 && v < 0.55) face.push(slopes.slopes.snowOn(p, 0.6, 0.9));
    }
    // (here and there the sun has had it)
    expect(mean(cap)).toBeGreaterThan(0.75);
    // (in lengths it lies right down the face, and breaks the dark band)
    expect(mean(face)).toBeLessThan(0.5);
    expect(face.filter((v) => v < 0.2).length / face.length).toBeGreaterThan(0.4);
    expect(face.filter((v) => v > 0.7).length / face.length).toBeGreaterThan(0.15);
    expect(mean(cap) / mean(face)).toBeGreaterThan(1.6);
  });
});
