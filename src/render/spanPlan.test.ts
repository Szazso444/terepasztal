import { describe, expect, it, vi } from 'vitest';
import { depthKey, Dir, type Vec2 } from '../engine/iso';
import { UP_TILE_PX } from '../sim/body';
import { straightStretch } from '../testing/bores';
import { onRampOf, rampOf, type Bore, type BorePiece } from '../world/below';
import { LEVEL_TILES, minRise, rampLength, WIRE_UNDER_DECK } from '../world/clearance';
import { emptyMap } from '../world/mapgen';
import { bridgeLevel } from '../world/railProfile';
import { Terrain } from '../world/tiles';
import { boreColumns, CLASS_N, TRACK_CLASSES, TrackGraph, type TrackClass } from '../world/track';
import { tileLines } from './overheadPlan';
import { bedLevel, placeOn } from './belowPath';
import { depthsOf, outerOf, placeAt, planSpan, type SpanGround, type Under } from './spanPlan';
import { archOf, SLAB } from './viaductArt';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const PX = LEVEL_TILES * UP_TILE_PX;
const RAILS = ['narrow', 'branch', 'main', 'trunk'] as const;
const open: SpanGround = {
  levelAt: () => 0,
  levelPx: () => PX,
  water: () => false,
  under: () => 'open',
  lines: () => [],
};
/** The ground with a line along `at` over one tile. */
const crossed = (x: number, y: number, along: 'x' | 'y', what: Under = 'line'): SpanGround => ({
  ...open,
  under: (tx, ty) => (tx === x && ty === y ? what : 'open'),
  lines: (tx, ty) =>
    (along === 'x' ? ty === y : tx === x)
      ? [
          [-0.5, -0.25, 0, 0.25, 0.5].map((d): Vec2 =>
            along === 'x' ? { x: tx + d, y } : { x, y: ty + d },
          ),
        ]
      : [],
});
/** A branch bridge that runs east and turns to the south on its high part. */
const turning = (cls: TrackClass = 'branch'): Bore => {
  const r = rampLength(cls),
    n = 2,
    path: BorePiece[] = [
      ...Array.from({ length: r + 2 }, (_, i): BorePiece => [10 + i, 10, 1, 'straight']),
      [10 + r + 2, 10, 2, 'curve'],
      ...Array.from({ length: r + 2 }, (_, i): BorePiece => [
        10 + r + 2 + n - 1,
        10 + n + i,
        0,
        'straight',
      ]),
    ];
  return { cls, way: 'over', path, wet: [], ramp: r, rise: 4, tier: 1 };
};

describe('the plan of a bridge', () => {
  it('has the bed the rules lift its trains to, on the ramps, the high part and in a curve', () => {
    const map = emptyMap(1, 64, 64, Terrain.Grass);
    for (const b of [
      ...TRACK_CLASSES.flatMap((cls) =>
        [Dir.E, Dir.S, Dir.W, Dir.N].map((d) =>
          straightStretch(30, 30, d, { cls, rise: minRise(cls) }),
        ),
      ),
      turning(),
    ]) {
      const { path } = planSpan(b, open);
      for (let s = 0.02; s < path.length; s += 0.13) {
        const p = placeAt(path, s);
        expect(bedLevel(path, s), `${b.cls} ${s}`).toBeCloseTo(bridgeLevel(map, b, p.x, p.y), 1);
      }
    }
  });

  it('is cut without a gap, and every tile of it is found on it', () => {
    for (const b of [straightStretch(10, 10, Dir.E, { cls: 'trunk' }), turning()]) {
      const plan = planSpan(b, open);
      expect(plan.pieces[0].from).toBe(0);
      expect(plan.pieces.at(-1)!.to).toBeCloseTo(plan.path.length);
      for (let i = 1; i < plan.pieces.length; i++)
        expect(plan.pieces[i].from).toBeCloseTo(plan.pieces[i - 1].to);
      for (const p of plan.pieces) {
        expect(p.to - p.from).toBeGreaterThan(0.7);
        expect(p.to - p.from).toBeLessThan(1.3);
        expect(placeOn(plan.path, p.mid.x, p.mid.y)).toBeCloseTo((p.from + p.to) / 2, 1);
      }
    }
  });

  it('stands on arches wherever there is room, and on banks at the feet of its ramps', () => {
    for (const cls of RAILS)
      for (const rise of [4, 5, 6, 7, 8]) {
        const { pieces, joints } = planSpan(straightStretch(10, 10, Dir.E, { cls, rise }), open);
        expect(pieces[0].body).toBe('bank');
        expect(pieces.at(-1)!.body).toBe('bank');
        for (const p of pieces)
          if (!p.ramp) {
            expect(p.body, `${cls} ${rise}`).toBe('arch');
            for (const j of p.joints) expect(joints[j].held).toBe('pier');
          }
      }
  });

  it('leaves the lowest wire and a train room under the arch of a crossing', () => {
    for (const cls of RAILS) {
      const plan = planSpan(straightStretch(10, 10, Dir.E, { cls }), open),
        bed = (s: number) => bedLevel(plan.path, s) * PX,
        mid = plan.pieces[plan.pieces.length >> 1],
        { spring, rise } = archOf(mid.from, mid.to, bed),
        at = (d: number) => (spring + rise * Math.sqrt(1 - (d / 0.39) ** 2)) / UP_TILE_PX;
      expect(bed((mid.from + mid.to) / 2) / UP_TILE_PX - SLAB).toBeGreaterThan(0.9);
      expect(at(0)).toBeGreaterThan(WIRE_UNDER_DECK);
      // the shoulders of a car's roof
      expect(at(0.2)).toBeGreaterThan(0.7);
    }
  });

  it('puts no pier in the way of what runs below', () => {
    const b = straightStretch(10, 10, Dir.E, { cls: 'main', high: 5 }),
      across = b.path[b.path.length >> 1][0];
    // a line square under it runs through an arch
    const square = planSpan(b, crossed(across, 10, 'y'));
    expect(square.pieces.filter((p) => p.under === 'line')).toHaveLength(1);
    expect(square.pieces.find((p) => p.under === 'line')!.body).toBe('arch');
    // one that runs along under it has posts to either side, clear of its cars
    const along = planSpan(b, crossed(across, 10, 'x'));
    for (const [i, j] of along.joints.entries()) {
      if (i <= rampOf(b) || i >= along.joints.length - 1 - rampOf(b)) continue;
      expect(j.held).toBe('posts');
    }
    // over one that lies askew, where neither fits, there is a slab and no arch
    const askew: SpanGround = {
      ...open,
      lines: (x, y) =>
        y === 10 ? [[-0.5, -0.25, 0, 0.25, 0.5].map((d) => ({ x: x + d, y: y + d * 0.9 }))] : [],
    };
    for (const p of planSpan(b, askew).pieces) if (!p.ramp) expect(p.body).not.toBe('arch');
  });

  it('stands on no track below that turns under it, at any place along it', () => {
    for (const cls of ['narrow', 'branch', 'main', 'trunk'] as const)
      for (const rot of [0, 1, 2, 3])
        for (let row = 0; row < CLASS_N[cls]; row++) {
          const track = new TrackGraph(64, 64);
          track.place(20, 20, 'curve', rot, cls);
          const b = straightStretch(4, 20 + row, Dir.E, { cls: 'trunk', high: 22 }),
            { path, joints } = planSpan(b, { ...open, lines: (x, y) => tileLines(track, x, y) }),
            rails = [...track.tiles()].flatMap((t) => tileLines(track, t.x, t.y).flat());
          for (const j of joints) {
            if (j.held !== 'pier' && j.held !== 'posts') continue;
            const p = placeAt(path, j.s),
              feet =
                j.held === 'pier'
                  ? [[0, outerOf('trunk'), 0.11]]
                  : [-1, 1].map((k) => [k * (outerOf('trunk') - 0.055), 0.055, 0.055]);
            for (const [v, wide, long] of feet)
              for (const r of rails) {
                const along = Math.max(0, Math.abs(r.x - p.x) - long),
                  across = Math.max(0, Math.abs(r.y - p.y - v) - wide);
                expect(Math.hypot(along, across), `${cls} ${rot} ${row}`).toBeGreaterThan(0.26);
              }
          }
        }
  });

  it('keeps its own ramps out of the way of its piers', () => {
    const b = straightStretch(10, 10, Dir.E, { cls: 'main' }),
      own = new Set(
        boreColumns(b)
          .filter((_, i) => onRampOf(i, b.path.length, rampOf(b)))
          .flat()
          .map((t) => `${t.x},${t.y}`),
      ),
      plan = planSpan(b, {
        ...open,
        lines: (x, y) => (own.has(`${x},${y}`) ? [[{ x, y }]] : []),
      });
    expect(plan.joints.every((j) => j.held === 'pier' || j.held === 'bank')).toBe(true);
  });
});

describe('the depths of a bridge', () => {
  /** What a car or a house whose middle is on (x, y) is drawn at. */
  const own = (x: number, y: number) => depthKey(x, y, 20);
  it('lie over what is under it, on its own tile and as far as that shows past it', () => {
    for (const d of [Dir.E, Dir.S, Dir.W, Dir.N])
      for (const what of ['built', 'line', 'raised'] as const) {
        const b = straightStretch(30, 30, d, { cls: 'main', high: 5 }),
          [x, y] = b.path[b.path.length >> 1],
          alongX = d === Dir.E || d === Dir.W,
          { pieces } = planSpan(b, crossed(x, y, alongX ? 'y' : 'x', what)),
          z = depthsOf(pieces),
          at = pieces.findIndex((p) => p.under === what),
          // a long car reaches out before the bridge on both sides
          reach = what === 'built' ? [0] : [-1, 0, 1.2];
        for (const r of reach) {
          const car = alongX ? own(x, y + r) : own(x + r, y);
          expect(z[at].body).toBeGreaterThan(car);
          // the next piece towards the camera has the roof before it on the screen
          const next = pieces[at + 1].mid.x + pieces[at + 1].mid.y > x + y ? at + 1 : at - 1;
          expect(z[next].body).toBeGreaterThan(car);
        }
      }
  });
  it('stay under what stands in front of a bridge that passes over nothing', () => {
    const { pieces } = planSpan(straightStretch(30, 30, Dir.E, { cls: 'branch' }), open);
    depthsOf(pieces).forEach((z, i) => {
      const { x, y } = pieces[i].mid;
      expect(z.front).toBeLessThan(own(x, y + 1));
      expect(z.front).toBeGreaterThan(z.body);
      expect(z.body).toBeGreaterThan(own(x, y - 1));
    });
  });
  it('knows its own width', () => {
    for (const cls of TRACK_CLASSES) expect(outerOf(cls)).toBeLessThan(0.5);
  });
});
