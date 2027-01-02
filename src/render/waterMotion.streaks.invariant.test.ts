import { describe, expect, it } from 'vitest';
import { generateMap } from '../world/mapgen';
import type { GameMap } from '../world/tiles';
import { waterfallAt } from '../world/waterfalls';
import { viewTileRows } from './worldRenderer';
import { WaterMotion, type WaterWind } from './waterMotion';
import { channelsOf } from './waterPaint';

/**
 * #559: drawStreaks must keep drawing the same streaks. The test records every command still sent
 * to the Graphics (the springs and the rain rings: method, arguments, style, in order) and hashes
 * the numbers of every streak mesh (to `STEPS`) after each refresh (positions, indices, tint, alpha), so a
 * changed coordinate, order or style changes the hash. The foam's quads (`FoamMesh`) are recorded as
 * they are asked for. The goldens were taken again when the streaks moved from Graphics strokes to
 * meshes, and when the foam's streaks became painted quads; the geometry test below ties the meshes
 * to the buckets they came from.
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

type Part = {
  batch: { vertices: number; indexCount: number; positions: Float32Array; indices: Uint32Array };
  mesh: { tint: number; alpha: number; visible: boolean };
};
const partsOf = (motion: WaterMotion) => (motion as unknown as { parts: Part[][] }).parts;

function hashMeshes(motion: WaterMotion, rec: Recorder) {
  for (const row of partsOf(motion))
    for (const { batch, mesh } of row) {
      rec.value([batch.vertices, batch.indexCount, mesh.tint, mesh.alpha, mesh.visible ? 1 : 0]);
      for (let i = 0; i < batch.vertices * 2; i++) rec.num(batch.positions[i]);
      for (let i = 0; i < batch.indexCount; i++) rec.num(batch.indices[i]);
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

/** `rest`: without the falls and the streams on hills, whose streaks run another way (runStreaks). */
function run(c: Case, map: GameMap, rest = false) {
  const motion = new WaterMotion(map, elevation, () => true);
  if (rest) {
    const { course } = channelsOf(map, 1);
    motion.iced = (x, y) => !!waterfallAt(map, x, y) || course.high[y * map.w + x] > 0.02;
  }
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
    hashMeshes(motion, rec);
    const lists = motion as unknown as Record<string, { n: number }[]>;
    for (const name of ['fine', 'broad', 'falling', 'wet', 'film'])
      rec.filled[name] = (rec.filled[name] ?? 0) + lists[name].reduce((n, b) => n + b.n, 0);
    const { falls } = motion as unknown as { falls: { count: number } };
    rec.filled.falls = (rec.filled.falls ?? 0) + falls.count;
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
    min: { stroke: 4 },
  },
  {
    seed: 7412,
    size: 96,
    view: near,
    clocks: [5.2, 5.8, 22.7],
    wind: { strength: 0.7, tile: { x: 0.6, y: 0.8 } },
    rain: 0.8,
    min: { stroke: 4, ellipse: 20 },
  },
  {
    seed: 31,
    size: 128,
    view: { x: -2000, y: 0, w: 2400, h: 1800 },
    clocks: [1.5, 9.75, 60.1],
    wind: { strength: 0.95, tile: { x: -1, y: 0 } },
    rain: 0.3,
    min: { stroke: 4 },
  },
  {
    seed: 905,
    size: 160,
    view: { x: -2400, y: 200, w: 2500, h: 2000 },
    clocks: [2.2, 11.4],
    wind: { strength: 0.5, tile: { x: 0, y: -1 } },
    rain: 1,
    min: { stroke: 4 },
  },
  {
    seed: 4242,
    size: 96,
    view: wide,
    clocks: [0.3, 8.8],
    wind: { strength: 0.25, tile: { x: -0.7, y: 0.7 } },
    rain: 0.1,
    min: { stroke: 2 },
  },
];

/**
 * Hashes of the mesh implementation, the numbers rounded to `STEPS`. They are taken again when the shore
 * the streaks lie along moves (water/shore.ts, `waterline`): then the implementation is not what changed.
 * Cases 0, 1 and 3 were taken again when the streaks of falls and of streams on hills were made to follow
 * the course of the water over its steps and round its bends (hillStream.ts). `REST` is the same with
 * those tiles left out: the code before that change and the code after it both gave these numbers, so
 * nothing else moved. (And again when falls that face the view got water of their own, fallMesh.ts.)
 */
const GOLDEN: number[] = [3881206518, 1436092084, 3634779968, 1590183574, 1486999712];
const REST: number[] = [3571815414, 2332020419, 3634779968, 3650919766, 1486999712];

describe('drawStreaks draws what it always drew (#559)', () => {
  CASES.forEach((c, i) => {
    it(`case ${i}: seed ${c.seed}`, () => {
      const map = generateMap(c.seed, { w: c.size, h: c.size });
      const rec = run(c, map);
      for (const [k, n] of Object.entries(c.min))
        expect(rec.counts[k] ?? 0).toBeGreaterThanOrEqual(n);
      expect(rec.hash).toBe(GOLDEN[i]);
      expect(run(c, map, true).hash, 'beside falls and hill streams').toBe(REST[i]);
    });
  });

  it('every bucketed segment and quad is in its mesh, and nothing else is visible', () => {
    for (const c of CASES) {
      const map = generateMap(c.seed, { w: c.size, h: c.size });
      const motion = new WaterMotion(map, elevation, () => true);
      const rows = () => viewTileRows(c.view, 120, map.w, map.h);
      for (const clock of c.clocks) {
        motion.update(0.04, clock, c.view, rows, map.w * map.h, c.wind, c.rain);
        const lists = motion as unknown as Record<string, { n: number }[]>;
        const names = ['wet', 'film', 'broad', 'fine', 'falling'];
        const parts = partsOf(motion);
        names.forEach((name, pass) => {
          const width = [0, 0, 1, 1, 1][pass];
          for (let a = 0; a < parts[pass].length; a++) {
            const b = parts[pass][a].batch;
            const n = a === 0 ? 0 : lists[name][a].n / (width ? 4 : 8);
            expect(b.vertices, `${name} ${a}`).toBe(n * (width ? 6 : 4));
            expect(b.indexCount).toBe(n * (width ? 12 : 6));
            // every index a draw of the whole array reads is inside this fill's vertices, or 0
            // (one assertion a mesh: one an index took over the 5 s limit on CI)
            let top = 0;
            for (let i = 0; i < b.indices.length; i++) top = Math.max(top, b.indices[i]);
            expect(top, `${name} ${a}`).toBeLessThan(Math.max(1, b.vertices));
          }
        });
      }
    }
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
    for (const k of ['fine', 'broad', 'wet', 'film', 'edge', 'cap'])
      expect(total[k], k).toBeGreaterThan(100);
    // the brink of a fall that faces away; one that faces the view has water of its own (fallMesh.ts)
    expect(total.falling).toBeGreaterThan(0);
    expect(total.falls).toBeGreaterThan(20);
    expect(circles).toBeGreaterThan(0);
    expect(rings).toBeGreaterThan(100);
  });
});
