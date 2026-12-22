import { describe, expect, it } from 'vitest';
import { generateMap } from '../world/mapgen';
import type { GameMap } from '../world/tiles';
import { viewTileRows } from './worldRenderer';
import { WaterMotion, type WaterWind } from './waterMotion';

/**
 * #559: drawStreaks must draw exactly what it drew when it allocated freely. The test records
 * every command it sends to the Graphics (method, arguments, style, in order) and hashes the
 * numbers (to `STEPS`), so a changed coordinate, order or style changes the hash. The golden values were
 * taken from the allocating implementation, and again when the foam became a painted mesh.
 */

const METHODS = [
  'clear',
  'moveTo',
  'lineTo',
  'closePath',
  'stroke',
  'fill',
  'ellipse',
  'circle',
  'poly',
] as const;

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
/**
 * Steps a unit is cut into before it is hashed: about 0.0001 px. Math.sin, exp, atan2 and tanh may
 * differ in their last bit from one V8 to the next, so exact floats hash apart on another Node.
 * The number is odd on purpose, so no round coordinate lies where the rounding turns.
 */
const STEPS = 8191.37;

class Recorder {
  hash = 0x811c9dc5;
  counts: Record<string, number> = {};
  /** Values held in each bucket list after each frame: which kinds of streak were drawn. */
  filled: Record<string, number> = {};
  private mix(v: number) {
    this.hash = Math.imul(this.hash ^ v, 0x01000193) >>> 0;
  }
  num(v: number) {
    f64[0] = Math.round(v * STEPS) + 0;
    this.mix(u32[0]);
    this.mix(u32[1]);
  }
  value(v: unknown) {
    if (typeof v === 'number') this.num(v);
    else if (typeof v === 'string') for (let i = 0; i < v.length; i++) this.mix(v.charCodeAt(i));
    else if (v && typeof v === 'object')
      for (const k of Object.keys(v).sort()) {
        this.value(k);
        this.value((v as Record<string, unknown>)[k]);
      }
    else this.mix(v === undefined ? 7 : 11);
  }
  record(name: string, args: unknown[]) {
    this.counts[name] = (this.counts[name] ?? 0) + 1;
    this.value(name);
    this.mix(args.length);
    for (const a of args) this.value(a);
  }
}

function spy(motion: WaterMotion, rec: Recorder) {
  const g = (motion as unknown as { strokes: Record<string, (...a: unknown[]) => unknown> })
    .strokes;
  for (const name of METHODS) {
    const orig = g[name].bind(g);
    g[name] = (...args: unknown[]) => {
      rec.record(name, args);
      return orig(...args);
    };
  }
}

type Case = {
  seed: number;
  size: number;
  view: { x: number; y: number; w: number; h: number };
  clocks: number[];
  wind: WaterWind;
  rain: number;
  /** Command counts the case must reach, so it cannot pass by drawing nothing. */
  min: Partial<Record<(typeof METHODS)[number], number>>;
};

const elevation = (x: number, y: number) =>
  3 * Math.sin(x * 0.31) + 2 * Math.cos(y * 0.17 + x * 0.05);

function run(c: Case, map: GameMap) {
  const motion = new WaterMotion(map, elevation, () => true);
  const rec = new Recorder();
  spy(motion, rec);
  // the foam of the waves and the white caps are quads of a mesh of their own
  const { foam } = motion as unknown as {
    foam: Record<'edge' | 'cap', (p: ArrayLike<number>, ...a: number[]) => void>;
  };
  for (const name of ['edge', 'cap'] as const) {
    const orig = foam[name].bind(foam);
    foam[name] = (p, ...a) => {
      rec.record(name, [...Array.from(p), ...a]);
      rec.filled[name] = (rec.filled[name] ?? 0) + 1;
      orig(p, ...a);
    };
  }
  const rows = () => viewTileRows(c.view, 120, map.w, map.h);
  let last = 0;
  for (const clock of c.clocks) {
    motion.update(clock - last + 0.04, clock, c.view, rows, map.w * map.h, c.wind, c.rain);
    last = clock;
    const lists = motion as unknown as Record<string, { n: number }[]>;
    for (const name of ['fine', 'broad', 'falling', 'wet', 'film'])
      rec.filled[name] = (rec.filled[name] ?? 0) + lists[name].reduce((n, b) => n + b.n, 0);
  }
  return rec;
}

const wide = { x: -1500, y: -100, w: 3000, h: 2200 };
const near = { x: 100, y: 500, w: 1100, h: 800 };
const CASES: Case[] = [
  {
    seed: 7412,
    size: 96,
    view: wide,
    clocks: [3.1, 3.9, 17.25, 40.5],
    wind: { strength: 0, tile: { x: 1, y: 0 } },
    rain: 0,
    min: { moveTo: 200, lineTo: 200, stroke: 4 },
  },
  {
    seed: 7412,
    size: 96,
    view: near,
    clocks: [5.2, 5.8, 22.7],
    wind: { strength: 0.7, tile: { x: 0.6, y: 0.8 } },
    rain: 0.8,
    min: { moveTo: 200, lineTo: 200, stroke: 4, ellipse: 20 },
  },
  {
    seed: 31,
    size: 128,
    view: { x: -2000, y: 0, w: 2400, h: 1800 },
    clocks: [1.5, 9.75, 60.1],
    wind: { strength: 0.95, tile: { x: -1, y: 0 } },
    rain: 0.3,
    min: { moveTo: 200, lineTo: 200, stroke: 4 },
  },
  {
    seed: 905,
    size: 160,
    view: { x: -2400, y: 200, w: 2500, h: 2000 },
    clocks: [2.2, 11.4],
    wind: { strength: 0.5, tile: { x: 0, y: -1 } },
    rain: 1,
    min: { moveTo: 200, lineTo: 200, stroke: 4 },
  },
  {
    seed: 4242,
    size: 96,
    view: wide,
    clocks: [0.3, 8.8],
    wind: { strength: 0.25, tile: { x: -0.7, y: 0.7 } },
    rain: 0.1,
    min: { moveTo: 100, lineTo: 100, stroke: 2 },
  },
];

/**
 * Hashes taken from the allocating implementation (develop at b49e4555); cases 1 to 4 were taken again
 * on 2026-12-20, when the borders' wander (`borderWander`) moved the painted shore the streaks lie
 * along, and cases 1 to 3 again on 2026-12-21, when the coast's own warp widened (0.12 to 0.22
 * tile) and a river's width began to swell and narrow (`waterline`): the implementation was not
 * what changed, the shoreline it is given was. Case 0 and case 4 kept their values. All five were
 * then written again with the numbers rounded to `STEPS`, from a run whose exact hashes were still
 * the earlier ones: case 1 hashed apart on the Node 22 of the CI by exact bits.
 */
const GOLDEN: number[] = [3113516876, 521376440, 3415631966, 3568951026, 3800545003];

describe('drawStreaks draws what it always drew (#559)', () => {
  CASES.forEach((c, i) => {
    it(`case ${i}: seed ${c.seed}`, () => {
      const map = generateMap(c.seed, { w: c.size, h: c.size });
      const rec = run(c, map);
      for (const [k, n] of Object.entries(c.min))
        expect(rec.counts[k] ?? 0).toBeGreaterThanOrEqual(n);
      expect(rec.hash).toBe(GOLDEN[i]);
    });
  });

  it('the cases reach every kind of streak, the springs and the rain between them', () => {
    const total: Record<string, number> = {};
    let circles = 0;
    let rings = 0;
    for (const c of CASES) {
      const rec = run(c, generateMap(c.seed, { w: c.size, h: c.size }));
      for (const [k, n] of Object.entries(rec.filled)) total[k] = (total[k] ?? 0) + n;
      circles += rec.counts.circle ?? 0;
      rings += rec.counts.ellipse ?? 0;
    }
    for (const k of ['fine', 'broad', 'falling', 'wet', 'film', 'edge', 'cap'])
      expect(total[k], k).toBeGreaterThan(100);
    expect(circles).toBeGreaterThan(0);
    expect(rings).toBeGreaterThan(100);
  });
});
