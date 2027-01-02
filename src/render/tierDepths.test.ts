import { Container, Texture } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { depthKey, Dir, ELEV_PX, type Vec2 } from '../engine/iso';
import GEAR from '../data/gear.json';
import FIT from '../data/locoFit.json';
import { straightStretch } from '../testing/bores';
import type { Bore } from '../world/below';
import type { TrackClass } from '../world/track';
import { bedLevel, placeOn } from './belowPath';
import { HyperTubes } from './hyperTube';
import { RaisedBeams } from './raisedBeam';
import { LONGEST_BODY } from './rideDepth';
import { outerOf, placeAt, type SpanPiece, type SpanPlan } from './spanPlan';
import { SpanView, type SpanHost } from './spanView';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/** What the view keeps of a bridge, as far as this looks into it. */
interface Stood {
  bore: Bore;
  plan: SpanPlan;
  pieces: {
    piece: SpanPiece;
    posts: { sprite: Container }[];
    bodyZ: number;
    frontNow: number;
  }[];
}
/** Where two lines meet. */
const AT = 40;
const LOW = ['main', 'maglev', 'hyperloop'] as const;
const HIGH = [
  ['main', 8],
  ['maglev', 7],
  ['maglev', 8],
  ['hyperloop', 5],
  ['hyperloop', 8],
] as const;
const HALVES = [0.5, 1, 1.5, LONGEST_BODY / 2];

describe('a bridge over another line, with trains on either', () => {
  beforeAll(() => {
    // a canvas that takes every call and draws nothing
    const context: unknown = new Proxy(() => undefined, {
      get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : context),
      set: () => true,
      apply: () => context,
    });
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => context }),
    });
    vi.stubGlobal('Path2D', class {});
    vi.stubGlobal('DOMMatrix', class {});
    vi.spyOn(Texture, 'from').mockReturnValue(Texture.EMPTY);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const bridge = (cls: TrackClass, rise: number, tier: 1 | 2, alongX: boolean): Bore => {
    const high = 9,
      b = straightStretch(0, 0, alongX ? Dir.E : Dir.S, { cls, rise, tier, high }),
      from = AT - (b.path.length >> 1);
    for (const p of b.path) {
      p[0] += alongX ? from : AT;
      p[1] += alongX ? AT : from;
    }
    return b;
  };
  function stand(bores: Bore[], more: Partial<SpanHost> = {}) {
    const objects = new Container(),
      stone = {} as CanvasImageSource,
      host: SpanHost = {
        objects,
        shade: new Container(),
        levelAt: () => 0,
        levelPx: () => ELEV_PX,
        water: () => false,
        under: (x, y, tier) =>
          x === AT && y === AT && (tier > 1 || more.under?.(x, y, tier)) ? 'raised' : 'open',
        lines: () => [],
        tint: () => 0xffffff,
        stone: () => ({ top: stone, wall: stone, trim: stone }),
        track: () => null,
        ...(more.below && { below: more.below }),
      };
    const view = new SpanView(host);
    view.sync(bores);
    const standing = (view as unknown as { standing: Stood[] }).standing;
    return { view, objects, of: (b: Bore) => standing.find((s) => s.bore === b)! };
  }
  type View = ReturnType<typeof stand>;
  const place = (alongX: boolean, d: number, v = 0): Vec2 =>
    alongX ? { x: AT + d, y: AT + v } : { x: AT + v, y: AT + d };
  /** A frame with a car `d` tiles past the crossing on `level`, along x or not; its depth. */
  const ride = ({ view }: View, cars: { d: number; half: number; level: number; x: boolean }[]) => {
    view.begin();
    const z = cars.map((c) => {
      const { x, y } = place(c.x, c.d);
      view.enter(x, y, c.level);
      return view.ride(x, y, c.half, depthKey(x, y, 15))!;
    });
    view.end();
    return z;
  };
  /** The piece of `s` that hides what is at `at`, `h` world px over the sea; undefined: none does. */
  const hides = (s: Stood, at: Vec2, h: number) =>
    s.pieces.find(({ piece }) => {
      const mid = (piece.from + piece.to) / 2,
        // the line of sight passes a point as much nearer the camera as it is higher
        t = (bedLevel(s.plan.path, mid) * ELEV_PX - h) / 32,
        q = { x: at.x + t, y: at.y + t },
        p = placeAt(s.plan.path, mid),
        along = (q.x - p.x) * p.way.x + (q.y - p.y) * p.way.y,
        across = Math.abs((q.y - p.y) * p.way.x - (q.x - p.x) * p.way.y);
      return (
        t > 0 &&
        along >= piece.from - mid &&
        along <= piece.to - mid &&
        across <= outerOf(s.bore.cls)
      );
    });
  /** Every place along the lower line near the crossing, and what stands there with its depth. */
  const lowerParts = (low: Stood, lowX: boolean) =>
    Array.from({ length: 33 }, (_, i) => (i - 16) / 8).flatMap((d) => {
      const m = place(lowX, d),
        s = placeOn(low.plan.path, m.x, m.y)!,
        h = bedLevel(low.plan.path, s) * ELEV_PX,
        p = low.pieces.find((q) => s <= q.piece.to + 1e-6)!,
        outer = outerOf(low.bore.cls);
      return [-outer, 0, outer].map((v) => ({
        at: place(lowX, d, v),
        h,
        z: Math.max(p.frontNow, p.bodyZ),
      }));
    });

  for (const lowX of [true, false])
    for (const lowCls of LOW)
      for (const [highCls, rise] of HIGH)
        it(`${highCls} at ${rise} over ${lowCls}, the lower one along ${lowX ? 'x' : 'y'}`, () => {
          const a = bridge(lowCls, 4, 1, lowX),
            b = bridge(highCls, rise, 2, !lowX),
            v = stand([b, a]),
            low = v.of(a),
            high = v.of(b);
          const check = (what: string, cars: { d: number; z: number; half: number }[] = []) => {
            let seen = 0;
            const parts = [
              ...lowerParts(low, lowX),
              ...cars.flatMap(({ d, z, half }) =>
                [-1, -0.5, 0, 0.5, 1].flatMap((k) =>
                  [-0.2, 0.2].map((side) => ({ at: place(lowX, d + k * half, side), h: 40, z })),
                ),
              ),
            ];
            for (const p of parts) {
              const over = hides(high, p.at, p.h);
              if (!over) continue;
              seen++;
              expect(over.bodyZ, `${what} at ${p.at.x},${p.at.y}`).toBeGreaterThan(p.z);
            }
            expect(seen).toBeGreaterThan(5);
          };
          ride(v, []);
          check('no train');
          for (const half of HALVES)
            for (let d = -5; d <= 5; d += 0.25) {
              const [z] = ride(v, [{ d, half, level: 1, x: lowX }]);
              check(`a car ${half * 2} long, ${d} past`, [{ d, z, half }]);
              // on both: the upper one's car over all of its bridge, under its front, whatever runs below
              const [z1, z2] = ride(v, [
                { d, half, level: 1, x: lowX },
                { d: d / 2, half, level: 2, x: !lowX },
              ]);
              check(`cars on both, ${d} past`, [{ d, z: z1, half }]);
              for (const p of high.pieces) {
                const m = place(!lowX, d / 2),
                  s = placeOn(high.plan.path, m.x, m.y)!;
                if (p.piece.to < s - half || p.piece.from > s + half) continue;
                expect(z2).toBeGreaterThan(p.bodyZ);
                expect(p.frontNow).toBeGreaterThan(z2);
              }
              // on the upper one alone
              ride(v, [{ d: d / 2, half, level: 2, x: !lowX }]);
              check(`a car above, ${d / 2} past`);
            }
        });

  it('lies piece over piece towards the camera, so that no seam shows past the crossing', () => {
    for (const lowX of [true, false])
      for (const [cls, rise] of HIGH) {
        const a = bridge('main', 4, 1, lowX),
          b = bridge(cls, rise, 2, !lowX),
          { pieces } = stand([a, b]).of(b),
          from = pieces.findIndex((p) => p.piece.under === 'raised');
        for (let i = from + 1; i < pieces.length; i++)
          expect(pieces[i].bodyZ).toBeGreaterThan(pieces[i - 1].bodyZ);
      }
  });

  it('has what holds it up on the near side before the lower train, on the far side behind it', () => {
    for (const lowX of [true, false])
      for (const cls of ['main', 'maglev'] as const) {
        const a = bridge('main', 4, 1, lowX),
          b = bridge(cls, 8, 2, !lowX),
          v = stand([a, b]),
          high = v.of(b),
          low = v.of(a),
          i = high.pieces.findIndex((p) => p.piece.under === 'raised'),
          // of two pieces the one behind has the pier between them
          near = high.pieces[i].posts.map((p) => p.sprite.zIndex),
          far = high.pieces[i - 1].posts.map((p) => p.sprite.zIndex);
        let front = -Infinity;
        for (let d = -5; d <= 5; d += 0.25) {
          ride(v, [{ d, half: LONGEST_BODY / 2, level: 1, x: lowX }]);
          front = Math.max(
            front,
            ...low.pieces
              .filter((p) => Math.hypot(p.piece.mid.x - AT, p.piece.mid.y - AT) < 0.9)
              .map((p) => p.frontNow),
          );
        }
        expect(Math.max(...near)).toBeGreaterThan(front);
        const under = low.pieces.find((p) => p.piece.mid.x === AT && p.piece.mid.y === AT)!;
        for (const z of far) expect(z).toBeLessThan(under.bodyZ);
      }
  });

  it('reckons with the longest body there is', () => {
    for (const [id, { tiles }] of Object.entries(FIT))
      for (const p of (GEAR as Record<string, { parts: { from: number; to: number }[] }>)[id].parts)
        expect(tiles * (p.to - p.from), id).toBeLessThanOrEqual(LONGEST_BODY);
  });

  it('goes over all that a train raises of a tube or guideway that stands on the ground', () => {
    for (const lowX of [true, false])
      for (const kind of ['tube', 'beam'] as const) {
        const layer = new Container(),
          tubes = new HyperTubes(layer),
          beams = new RaisedBeams(layer),
          dir = lowX ? 1 : 0,
          heights = [6, 6, 6];
        for (let k = AT - 8; k <= AT + 8; k++) {
          const [x, y] = lowX ? [k, AT] : [AT, k],
            // it crosses a line itself, a little before the bridge
            over = k === AT + 2 ? 'line' : undefined,
            p = { x: 0, y: 0 };
          if (kind === 'tube') tubes.set(x, y, p, { dir, heights, below: over });
          else beams.set(x, y, p, { dir, heights, ground: 0, over } as never);
        }
        const b = bridge('main', 6, 1, !lowX),
          v = stand([b], {
            under: () => 'raised',
            below: (x, y) => tubes.below(x, y) ?? beams.below(x, y),
          }),
          body = v.of(b).pieces.find((p) => p.piece.under === 'raised')!.bodyZ;
        for (let d = -5; d <= 5; d += 0.25) {
          const { x, y } = place(lowX, d),
            angle = lowX ? 0 : Math.PI / 2;
          if (Math.abs(d) > LONGEST_BODY / 2 + outerOf('main')) continue;
          tubes.begin();
          const z = (kind === 'tube' ? tubes : beams).ride(
            x,
            y,
            angle,
            LONGEST_BODY / 2,
            depthKey(x, y, 15),
          );
          tubes.end();
          expect(body, `${kind} ${d}`).toBeGreaterThan(z + 1);
        }
      }
  });
});
