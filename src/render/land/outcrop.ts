/**
 * Bare rock on the steps of the land. A step that breaks out in rock is a cliff: a few broad faces,
 * two or three tiles wide and as tall as the step, one side of it in the sun and one in the shade,
 * split by a few deep cracks and a ledge or two. Some blocks stand out before them and rubble lies at
 * the foot; turf hangs over the top, and at both ends the rock sinks back into the bank.
 *
 * All of it is bodies with upright sides (`Body`), drawn in the plane of the picture before the
 * chunk's pixels are painted, and only on the two sides of a hill the camera sees. It changes no
 * height and it casts no shadow.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import type { TerrainRelief } from '../terrainRelief';

type RGB = readonly [number, number, number];
type Point = [number, number];

/** The rock in its cracks, on its dark side, between, on its sunny side, on top, and along an edge. */
const RAMP: readonly RGB[] = [
  [60, 51, 48],
  [96, 84, 80],
  [137, 122, 110],
  [179, 163, 142],
  [211, 197, 172],
  [234, 223, 200],
];

/** The share of the steps, by how many levels they are, that break out in rock: on stony land, else. */
const STONY = [0, 0.42, 0.72, 0.96, 1.1],
  GREEN = [0, 0.06, 0.45, 0.94, 1.1];
/** Tiles across a run of rock and the gap to the next, about. */
const RUN = 5;
/** How far out and how far back (tiles from the line between two tiles) the rock of a step reaches. */
const FRONT = 0.16,
  BACK = 0.34;

/** What is drawn at one depth. */
interface Item {
  /** how near the camera its foot is, and the order among equals */
  depth: number;
  order: number;
  draw: () => void;
}
/** An upright body of rock: its plan in map tiles. */
interface Body {
  plan: Point[];
  /** world px of its foot, and of its top at each corner */
  z0: number;
  z1: number[];
  seed: number;
  /** a cliff's front edge from end to end, and whether a crack or a corner is at either */
  front?: Point[];
  split?: [boolean, boolean];
  /** how much of its top, from the back, is turf, 0 to 1 */
  turf: number;
  /** how ragged its foot is in the grass, world px */
  sunk: number;
}
/** Where the rock of a step ends: the point it shares with the next step, and what goes on there. */
interface End {
  at: Point;
  /** the middle of the next step */
  on: Point | null;
  /** the bank goes on as turf */
  turf: boolean;
  /** the face does not go on */
  split: boolean;
  /** the world's rolls for the point, the same from both steps */
  key?: (n: number) => number;
}
/** The step between tile (x, y) and the lower one at its right (`axis` 0) or left (1) front side. */
interface Step {
  x: number;
  y: number;
  axis: 0 | 1;
  lo: number;
  hi: number;
}

/** How much a step is rock: above 0 it is. */
export function rockiness(
  map: Pick<
    LandscapeMap,
    'w' | 'h' | 'seed' | 'originX' | 'originY' | 'terrain' | 'biome' | 'climate'
  >,
  rises: number,
  s: Pick<Step, 'x' | 'y' | 'axis'>,
): number {
  const { w } = map,
    k = s.y * w + s.x,
    n = s.axis ? k + w : k + 1;
  let stony = false;
  for (const i of [k, n]) {
    const t = map.terrain[i],
      climate = climateAtIndex(map, i);
    if (t === Terrain.Ice || t === Terrain.Sand) return -1;
    if (climate === Biome.Mesa || climate === Biome.Desert) return -1;
    if (t === Terrain.Mountain || map.biome[i] === Biome.Mountain) stony = true;
  }
  const rise = Math.min(4, rises);
  if (rise <= 0) return -1;
  const wx = s.x + map.originX + (s.axis ? 0 : 0.5),
    wy = s.y + map.originY + (s.axis ? 0.5 : 0),
    own = map.seed + 5301,
    // value noise keeps to its middle: stretched so that a share of it is a share of the steps
    n1 = 0.5 + 1.9 * (surfaceNoise(wx / RUN, wy / RUN, own) - 0.5);
  return (stony ? STONY : GREEN)[rise] - n1;
}

type StepAt = (x: number, y: number, axis: 0 | 1) => Step | null;
/** The steps a line of steps could go on with at its far (-1) or near (1) end, the likeliest first. */
function onward(s: Step, way: -1 | 1, stepAt: StepAt): Step[] {
  const { x, y, axis } = s,
    list =
      way > 0
        ? [stepAt(x, y, axis ? 0 : 1), axis ? stepAt(x + 1, y, 1) : stepAt(x, y + 1, 0)]
        : axis
          ? [stepAt(x - 1, y + 1, 0), stepAt(x - 1, y, 1)]
          : [stepAt(x + 1, y - 1, 1), stepAt(x, y - 1, 0)];
  return list
    .filter((t): t is Step => !!t && Math.min(t.hi, s.hi) > Math.max(t.lo, s.lo))
    .sort((p, q) => Math.abs(p.hi - s.hi) - Math.abs(q.hi - s.hi));
}
/** The step that goes on from `s`, if both take each other for the next. */
function neighbour(s: Step, way: -1 | 1, stepAt: StepAt): Step | null {
  const to = onward(s, way, stepAt)[0];
  if (!to) return null;
  for (const back of [-1, 1] as const) {
    const from = onward(to, back, stepAt)[0];
    if (from && from.x === s.x && from.y === s.y && from.axis === s.axis) return to;
  }
  return null;
}

/** The rock of one chunk. */
export class Outcrops {
  /** whether any is on the chunk */
  any = false;
  /** per pixel: the rock's colour, and 255 where it is rock */
  private px = new Uint8Array(0);
  /** per pixel: what the turf there is multiplied by, in hundredths (0: the ground is as it was) */
  private shade = new Uint8Array(0);
  /** per pixel: 1 on a flat top */
  private tops = new Uint8Array(0);
  private width = 0;
  private height = 0;
  private scale = 1;
  /** the picture's corner in world px */
  private left = 0;
  private top = 0;
  private readonly items: Item[] = [];

  /**
   * Lays the rock of map rectangle (x, y, w, h) into a picture `width` x `height` with (left, top) at
   * its corner and `scale` pixels to a world pixel. `free` says whether a tile may carry rock: nothing
   * is laid where something is built.
   */
  begin(
    map: LandscapeMap,
    relief: TerrainRelief,
    area: { x: number; y: number; w: number; h: number },
    picture: { left: number; top: number; width: number; height: number; scale: number },
    free: (tile: number) => boolean,
  ) {
    this.any = false;
    const levels = relief.tiles;
    if (!levels) return;
    this.width = picture.width;
    this.height = picture.height;
    this.scale = picture.scale;
    this.left = picture.left;
    this.top = picture.top;
    this.items.length = 0;
    const { step } = relief.style,
      { w, h } = map,
      stepAt = (x: number, y: number, axis: 0 | 1): Step | null => {
        if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return null;
        const k = y * w + x,
          n = axis ? k + w : k + 1;
        if (levels[k] <= levels[n]) return null;
        return { x, y, axis, lo: levels[n] * step, hi: levels[k] * step };
      },
      /** whether the step there is rock */
      isRock = (s: Step) => {
        const k = s.y * w + s.x;
        if (!free(k) || !free(s.axis ? k + w : k + 1)) return false;
        return rockiness(map, Math.round((s.hi - s.lo) / step), s) > 0;
      };
    // rock stands before what lies up to its own height behind it
    for (let y = Math.max(0, area.y - 2); y < Math.min(h - 1, area.y + area.h + 3); y++)
      for (let x = Math.max(0, area.x - 2); x < Math.min(w - 1, area.x + area.w + 3); x++)
        for (const axis of [0, 1] as const) {
          const s = stepAt(x, y, axis);
          if (s && isRock(s)) this.lay(map, s, step, stepAt, isRock);
        }
    if (!this.items.length) return;
    this.any = true;
    const size = this.width * this.height;
    if (this.tops.length < size) {
      this.px = new Uint8Array(size * 4);
      this.shade = new Uint8Array(size);
      this.tops = new Uint8Array(size);
    } else {
      this.px.fill(0, 0, size * 4);
      this.shade.fill(0, 0, size);
      this.tops.fill(0, 0, size);
    }
    this.items.sort((a, b) => a.depth - b.depth || a.order - b.order);
    for (const i of this.items) i.draw();
    this.items.length = 0;
  }

  /**
   * Lays out the rock of one step. The cliff runs from the middle of one step to the middle of the
   * next, so a line that goes in a zigzag round the tiles is one straight face. Where two steps meet
   * they share a point, how far out and how high the rock is there: a face goes on from step to step
   * until the world's seed breaks it.
   */
  private lay(
    map: LandscapeMap,
    s: Step,
    step: number,
    stepAt: StepAt,
    isRock: (s: Step) => boolean,
  ) {
    const { axis } = s,
      rise = Math.round((s.hi - s.lo) / step),
      tall = s.hi - s.lo,
      wx = s.x + map.originX,
      wy = s.y + map.originY,
      own = (n: number) => hash2(wx * 2 + axis + n * 131, wy + n * 17, map.seed + 5313),
      middle: Point = axis ? [s.x, s.y + 0.5] : [s.x + 0.5, s.y],
      ends = ([-1, 1] as const).map((way): End => {
        const to = neighbour(s, way, stepAt);
        if (!to) {
          // it ends at a corner that turns away, or against higher ground
          const at: Point = axis ? [s.x + way * 0.5, middle[1]] : [middle[0], s.y + way * 0.5];
          return { at, on: null, turf: false, split: true };
        }
        const m: Point = to.axis ? [to.x, to.y + 0.5] : [to.x + 0.5, to.y],
          at: Point = [(middle[0] + m[0]) / 2, (middle[1] + m[1]) / 2],
          turf = !isRock(to),
          key = (n: number) =>
            hash2(
              Math.round((at[0] + map.originX) * 4) + n * 101,
              Math.round((at[1] + map.originY) * 4),
              map.seed + 5315,
            );
        return { at, on: m, turf, split: turf || to.hi !== s.hi || key(1) < 0.36, key };
      }),
      // a step along the cliff, from its far or left end to the other, and the way out from there
      [e0, e1] = ends,
      way = (p: Point, q: Point): Point => {
        const dx = q[0] - p[0],
          dy = q[1] - p[1],
          l = Math.hypot(dx, dy) || 1,
          // steps on `axis` 1 run along x with the low ground at higher y
          n: Point = axis ? [-dy / l, dx / l] : [dy / l, -dx / l];
        return n[0] + n[1] < 0 ? [-n[0], -n[1]] : n;
      },
      nm = way(e0.at, e1.at),
      n0 = e0.on ? way(e0.on, middle) : nm,
      n1 = e1.on ? way(middle, e1.on) : nm,
      swell = (p: Point, n: number, across: number) =>
        surfaceNoise((p[0] + map.originX) / across, (p[1] + map.originY) / across, 5361 + n),
      /** how far out the rock stands at a point, and how high over the upper ground */
      outAt = (p: Point) => FRONT + 0.3 * (swell(p, 0, 1.3) - 0.5),
      overAt = (p: Point) => 1.5 + (rise > 1 ? 9 : 5) * (swell(p, 1, 1.7) - 0.42),
      node = (e: End, n: Point) => {
        const r = (q: number) => (e.split ? own(q + (e === e0 ? 20 : 30)) : e.key!(q + 2)),
          sink = e.turf ? 1 : 0;
        return {
          at: e.at,
          n,
          out: outAt(e.at) + (e.split ? 0.16 : 0.05) * (r(0) - 0.5) - 0.26 * sink,
          top:
            s.lo + (tall + overAt(e.at) + (e.split ? 4 : 1.5) * (r(1) - 0.5)) * (1 - 0.62 * sink),
        };
      },
      a = node(e0, n0),
      b = node(e1, n1),
      m = {
        at: middle,
        n: nm,
        out: outAt(middle) + 0.07 * (own(1) - 0.5) - (e0.turf || e1.turf ? 0.03 : 0),
        top: s.lo + tall + overAt(middle) + 2 * (own(2) - 0.5),
      },
      off = (p: Point, n: Point, o: number): Point => [p[0] + n[0] * o, p[1] + n[1] * o];
    const body = (b: Body, order: number) => {
      const at = b.front ?? b.plan,
        x = at.reduce((q, p) => q + p[0], 0) / at.length,
        y = at.reduce((q, p) => q + p[1], 0) / at.length;
      this.items.push({ depth: x + y, order, draw: () => this.draw(b, map) });
    };
    // between the shared points it is broken into planes: some stand out, and here and there a deep
    // crack runs down between two of them
    type Node = Pick<typeof m, 'at' | 'n' | 'out' | 'top'>;
    const nodes: Node[] = [a];
    for (const [k, p, q] of [
      [0, a, m],
      [1, m, b],
    ] as const) {
      const between = (f: number, out: number, up: number): Node => ({
          at: [p.at[0] + (q.at[0] - p.at[0]) * f, p.at[1] + (q.at[1] - p.at[1]) * f],
          n: [p.n[0] + (q.n[0] - p.n[0]) * f, p.n[1] + (q.n[1] - p.n[1]) * f],
          out: p.out + (q.out - p.out) * f + out,
          top: p.top + (q.top - p.top) * f + up,
        }),
        r = (n: number) => own(500 + k * 20 + n),
        rough = e0.turf || e1.turf ? 0.3 : 1,
        f = 0.3 + 0.4 * r(0),
        out = 0.17 * (r(1) - 0.42) * rough,
        up = (rise > 1 ? 5 : 3) * (r(2) - 0.5) * rough;
      if (r(3) < 0.62 * rough) {
        // one side of the crack stands further out and higher than the other
        nodes.push(between(f - 0.07, out, up));
        nodes.push(between(f, -0.1, up - 2.5));
        nodes.push(between(f + 0.05, out * 0.2 + 0.05 * (r(4) - 0.5), -up * 0.4));
      } else nodes.push(between(f, out, up));
      nodes.push(q);
    }
    const slab = (
      more: number,
      high: (q: Node) => number,
      turf: number,
      sunk: number,
      seed: number,
    ) => {
      const front = nodes.map((q) => off(q.at, q.n, q.out + more)),
        // a ledge ends at the face behind it
        back = nodes.map((q) => off(q.at, q.n, seed ? q.out : -BACK)).reverse(),
        tops = nodes.map(high);
      // where the rock breaks it breaks at a slant, not along the picture's upright
      const slant = (list: Point[], i: number, by: number) => {
          const [dx, dy] = [e1.at[0] - e0.at[0], e1.at[1] - e0.at[1]];
          list[i] = [list[i][0] + dx * by, list[i][1] + dy * by];
        },
        last = nodes.length - 1;
      if (e0.split) {
        slant(front, 0, 0.12 * (own(70 + seed) - 0.6));
        slant(back, last, 0.34 * (own(71 + seed) - 0.5));
      }
      if (e1.split) {
        slant(front, last, 0.12 * (own(72 + seed) - 0.4));
        slant(back, 0, 0.34 * (own(73 + seed) - 0.5));
      }
      body(
        {
          plan: [...front, ...back],
          front,
          z0: s.lo - 0.5,
          z1: [...tops, ...[...tops].reverse()],
          seed: (wx * 2 + axis) * 61 + wy * 7 + seed,
          turf,
          sunk,
          split: [e0.split, e1.split],
        },
        1 + more,
      );
    };
    // the ground before it lies level: the slope of the bank is under the rock
    const foot = [a, m, b].map((q) => this.on(off(q.at, q.n, 0.42), s.lo)),
      wall = [a, m, b].map((q) => this.on(off(q.at, q.n, 0), s.lo)).reverse();
    if (!e0.turf && !e1.turf)
      this.items.push({
        depth: middle[0] + middle[1] - 0.6,
        order: 0,
        draw: () => {
          for (const i of [0, 1])
            this.dim([foot[i], foot[i + 1], wall[1 - i], wall[2 - i]], 100, true);
        },
      });
    // the body of the cliff, and on most of a tall one a ledge that stands out below
    const green = 0.3 + 0.5 * swell(middle, 2, 2.3),
      ledge = rise > 1 && !e0.turf && !e1.turf && swell(middle, 3, 1.9) > 0.42;
    slab(0, (q) => q.top, e0.turf || e1.turf ? 1 : green, ledge ? 0 : 1.6, 0);
    if (ledge) {
      const share = (p: Point) => 0.3 + 0.7 * (swell(p, 4, 2.1) - 0.3);
      slab(0.08 + 0.1 * own(3), (q) => s.lo + tall * Math.min(0.72, share(q.at)), 0.2, 1.6, 3);
    }
    // turf over the upper edge
    for (const [q, n] of [
      [a, 0],
      [m, 1],
    ] as const) {
      if (own(5 + n) > (e0.turf || e1.turf ? 1 : 0.5)) continue;
      const [X, Y] = this.on(off(q.at, q.n, q.out + 0.01), q.top),
        wide = 4 + 6 * own(7 + n);
      this.items.push({
        depth: q.at[0] + q.at[1] + q.out + 0.03,
        order: 3,
        draw: () => this.clump(X, Y + 0.4, wide, (i) => own(50 + n * 40 + i)),
      });
    }
    // some blocks that stand out of the face, and the rubble before it, the largest nearest; little of
    // it where the ground before the cliff is a ledge itself
    const lx = s.x + (axis ? 0 : 1),
      ly = s.y + axis,
      narrow = !!stepAt(lx, ly, 0) || !!stepAt(lx, ly, 1),
      box = (
        t: number,
        o: number,
        wide: number,
        deep: number,
        high: number,
        n: number,
        sunk: number,
      ) => {
        const [p, q, f] = t < 0 ? [a, m, t + 1] : [m, b, t],
          [mx, my] = off(
            [p.at[0] + (q.at[0] - p.at[0]) * f, p.at[1] + (q.at[1] - p.at[1]) * f],
            nm,
            o + p.out + (q.out - p.out) * f,
          ),
          turn = Math.atan2(nm[0], nm[1]) + (own(n) - 0.5) * (wide > 0.5 ? 0.6 : 0.9),
          c = Math.cos(turn),
          i = Math.sin(turn),
          plan = (
            [
              [-1, 1],
              [-0.1 + 0.5 * own(n + 1), 1.16],
              [1, 1 - 0.4 * own(n + 2)],
              [1 - 0.3 * own(n + 3), -1],
              [-1, -1 + 0.4 * own(n + 4)],
            ] as Point[]
          ).map(([p, r]): Point => {
            const u = (p * wide) / 2,
              v = (r * deep) / 2;
            return [mx + u * c + v * i, my - u * i + v * c];
          });
        body(
          {
            plan,
            z0: s.lo - 0.4,
            z1: plan.map((_, k) => s.lo + high * (0.88 + 0.24 * own(n + 5 + k))),
            seed: n + wx * 53 + wy * 7,
            turf: 0,
            sunk,
          },
          4,
        );
      },
      some = narrow ? 0.45 : 1;
    if (e0.turf || e1.turf) return;
    // a buttress: a mass that stands before the face and over its edge, with a lower one against it
    if (rise > 1 && own(60) < 0.42) {
      const wide = 0.62 + 0.34 * own(61),
        t = (own(62) - 0.5) * 0.8,
        high = tall * (1.02 + 0.3 * own(63)) + 2;
      box(t, -0.02, wide, 0.42 + 0.14 * own(64), high, 600, 1.8);
      const by = own(65) < 0.5 ? -1 : 1;
      box(
        t + by * wide * 0.72,
        0.03 + 0.06 * own(66),
        wide * 0.62,
        0.36,
        high * (0.45 + 0.25 * own(67)),
        620,
        1.8,
      );
    }
    const blocks = Math.floor(own(9) * (rise > 1 ? 2.5 : 1.4) * some);
    for (let i = 0; i < blocks; i++) {
      const wide = (0.3 + 0.24 * own(12 + i)) * (rise > 2 ? 1.25 : 0.9);
      box(
        (own(14 + i) - 0.5) * 1.6,
        0.06 + 0.1 * own(16 + i),
        wide,
        wide * 0.8,
        Math.min(tall * 0.62, wide * (20 + 18 * own(18 + i))),
        200 + i * 20,
        1.8,
      );
    }
    const rubble =
      own(40) < (rise > 1 ? 0.75 : 0.35) * some
        ? 2 + Math.floor(own(41) * (rise > 1 ? 5 : 2.5))
        : 0;
    for (let i = 0; i < rubble * (narrow ? 0.5 : 1); i++) {
      const far = (i + own(300 + i)) / 7,
        wide = (0.24 - 0.15 * far) * (0.8 + 0.5 * own(310 + i));
      box(
        // they lie together, not strewn
        Math.max(-1, Math.min(1, (own(42) - 0.5) * 1.4 + (own(320 + i) - 0.5) * 1.1)),
        0.12 + far * (narrow ? 0.12 : 0.36),
        wide,
        wide * (0.7 + 0.3 * own(330 + i)),
        wide * (11 + 10 * own(340 + i)),
        400 + i * 20,
        1,
      );
    }
    for (let i = 0; i < 3; i++) {
      if (own(44 + i) > 0.5) continue;
      const q = [a, m, b][i],
        [X, Y] = this.on(off(q.at, q.n, q.out + 0.05 + 0.12 * own(47 + i)), s.lo);
      this.items.push({
        depth: q.at[0] + q.at[1] + q.out + 0.12,
        order: 5,
        draw: () => this.grass(X, Y, 5 + 6 * own(350 + i), (n) => own(360 + i * 20 + n)),
      });
    }
  }

  /** The picture's world px of map point (x, y) at height `z`. */
  private on([x, y]: Point, z: number): Point {
    return [(x - y) * 32, (x + y) * 16 - z];
  }

  /** Draws a body: the turf's contact, its sides that are seen, its top, and the grass at its foot. */
  private draw(b: Body, map: LandscapeMap) {
    const { z0, seed } = b,
      // the way round that has the way out on its right
      turns = b.plan.reduce((sum, [x, y], i) => {
        const [p, q] = b.plan[(i + 1) % b.plan.length];
        return sum + x * q - y * p;
      }, 0),
      plan = turns > 0 ? b.plan : [...b.plan].reverse(),
      z1 = turns > 0 ? b.z1 : [...b.z1].reverse(),
      n = plan.length,
      foot = plan.map((p) => this.on(p, z0)),
      crown = plan.map((p, q) => this.on(p, z1[q])),
      shift = ((map.originX - map.originY) * 32) | 0,
      cx = foot.reduce((s, p) => s + p[0], 0) / n,
      cy = foot.reduce((s, p) => s + p[1], 0) / n;
    if (b.sunk)
      for (const [by, k] of [
        [3.2, 84],
        [1.7, 62],
      ])
        this.dim(
          foot.map(([x, y]): Point => {
            const l = Math.hypot(x - cx, (y - cy) * 2) || 1;
            return [x + ((x - cx) / l) * by + 0.6, y + (((y - cy) * 2) / l) * by * 0.55 + 0.7];
          }),
          k,
          true,
        );
    for (let q = 0; q < n; q++) {
      const e = (q + 1) % n,
        // out of the body, on the map
        nx = plan[e][1] - plan[q][1],
        ny = plan[q][0] - plan[e][0];
      if (nx + ny <= 0.0005) continue;
      const { front, split } = b,
        at = [plan[q], plan[e]].map((p) => front?.indexOf(p) ?? -1),
        last = front ? front.length - 1 : 0,
        // the end of a cliff that goes on is no side of it
        end = at[0] < 0 || at[1] < 0;
      if (front && split && end && !split[at[0] === 0 || at[1] === 0 ? 0 : 1]) continue;
      // whether a crack or a corner is at each end of this side
      const open = at.map(
        (i) => !front || !split || end || (i === 0 ? split[0] : i === last && split[1]),
      );
      if (foot[q][0] > foot[e][0]) open.reverse();
      const l = Math.hypot(nx, ny),
        [xa, xb] = [foot[q], foot[e]].sort((s, t) => s[0] - t[0]),
        [ta, tb] = [crown[q], crown[e]].sort((s, t) => s[0] - t[0]);
      this.side(
        xa,
        xb,
        ta,
        tb,
        Math.max(-1, Math.min(1, (1.6 * (ny - nx)) / l)),
        seed + q * 3,
        shift,
        b.sunk > 0,
        [open[0], open[1]],
      );
    }
    this.crown(crown, b, shift);
    if (b.sunk) this.sink(foot, b.sunk, seed);
  }

  /**
   * One side: from foot `xa` to `xb` (left to right) up to `ta` and `tb`. `way` is 1 where it looks to
   * the sun and -1 where it looks away.
   */
  private side(
    xa: Point,
    xb: Point,
    ta: Point,
    tb: Point,
    way: number,
    seed: number,
    shift: number,
    stands: boolean,
    /** whether a crack or a corner is at its left and its right end */
    split: readonly [boolean, boolean],
  ) {
    const wide = xb[0] - xa[0];
    if (wide < 0.4) return;
    const base = 1.92 + 0.98 * way,
      { shade, tops } = this;
    this.each([xa, xb, tb, ta], (p, X, Y) => {
      const f = (X - xa[0]) / wide,
        up = xa[1] + (xb[1] - xa[1]) * f - Y,
        down = Y - (ta[1] + (tb[1] - ta[1]) * f),
        gx = X + shift,
        // broad planes, steeper than wide, each a shade apart, and the fine relief on them
        plane = cellTone(gx * 0.105, (Y + gx * 0.18) * 0.075, 5333),
        chip = cellTone(gx * 0.27, Y * 0.24, 5335),
        rough = surfaceNoise(gx * 0.55, Y * 0.5, 5337) - 0.5,
        side = Math.min(split[0] ? X - xa[0] : 99, split[1] ? xb[0] - X : 99);
      let l = base + 0.62 * (plane.tone - 0.5) + 0.3 * (chip.tone - 0.5) + 0.6 * rough;
      // the edge between two planes catches the light on one side
      if (plane.edge < 0.07) l += plane.left ? 0.38 : -0.5;
      // pits
      if (surfaceNoise(gx * 0.8 + 31, Y * 0.95, 5339) > 0.8 + 0.5 * (0.6 - plane.tone)) l -= 0.45;
      // the chipped upper edge, broader here and there
      const lip = 0.9 + 1.7 * surfaceNoise(gx * 0.3, 3.7, 5341);
      if (down < lip) l += 0.75 - 0.3 * (down / lip);
      else if (down < lip + 0.9) l -= 0.18;
      // the crack beside it, deeper downward
      const gap = 0.55 + 0.75 * surfaceNoise(Y * 0.35, seed, 5343) * Math.min(1, down / 5);
      if (side < gap) l -= 1.35;
      else if (side < gap + 0.8) l += X - xa[0] < wide / 2 ? 0.28 : -0.2;
      // into the ground it darkens
      if (stands && up < 3.4) l -= 0.62 * (1 - up / 3.4);
      this.paint(p, l, gx, Y);
      shade[p] = 0;
      tops[p] = 0;
    });
  }

  /** The top of a body: worn stone along the front edge, turf from the back over the rest. */
  private crown(points: Point[], b: Body, shift: number) {
    const { px, shade, tops } = this,
      y0 = Math.min(...points.map((p) => p[1])),
      y1 = Math.max(...points.map((p) => p[1]));
    // the front edge on the picture, from left to right, going on past its ends
    const edge = b.front?.map((p, i) => this.on(p, b.z1[i])).sort((p, q) => p[0] - q[0]),
      line =
        edge &&
        ((X: number) => {
          let i = 1;
          while (i < edge.length - 1 && edge[i][0] < X) i++;
          const [p, q] = [edge[i - 1], edge[i]];
          return p[1] + ((q[1] - p[1]) * (X - p[0])) / (q[0] - p[0] || 1);
        });
    this.each(points, (p, X, Y) => {
      const gx = X + shift,
        // how far from the front edge, world px
        in1 = Math.max(0, (line ? line(X) : under(points, X)) - Y),
        rag = surfaceNoise(gx * 0.42, Y * 0.6, 5345),
        deep = b.front ? 8 : (y1 - y0) * 0.6;
      if (b.turf > 0 && in1 > 0.5 + deep * (1 - b.turf) + 3.4 * (rag - 0.4)) {
        px[p * 4 + 3] = 0;
        // dark along its rim, where it lies over the stone
        const rim = in1 - (0.5 + deep * (1 - b.turf) + 3.4 * (rag - 0.4));
        shade[p] = rim < 0.8 ? 74 : 100;
        tops[p] = 0;
        return;
      }
      const plane = cellTone(gx * 0.1 + b.seed * 0.7, Y * 0.17, 5347);
      let l = 4.05 + 0.6 * (plane.tone - 0.5) + 0.8 * (surfaceNoise(gx * 0.5, Y * 0.8, 5349) - 0.5);
      if (plane.edge < 0.06) l -= 0.4;
      if (in1 < 0.9) l += 0.55;
      this.paint(p, l, gx, Y);
      shade[p] = 0;
      tops[p] = 1;
    });
  }

  /** Sets pixel `p` to rock of `light` (0 in a crack to 5 on a lit edge). */
  private paint(p: number, light: number, gx: number, Y: number) {
    const l = Math.max(0, Math.min(4.999, light)),
      i = Math.floor(l),
      f = l - i,
      // warm here, cool there, and a little green where the wet runs down
      hue = (surfaceNoise(gx * 0.045, Y * 0.06, 5351) - 0.46) * 0.13,
      moss = Math.max(0, surfaceNoise(gx * 0.12, Y * 0.05, 5353) - 0.76) * 0.3,
      { px } = this,
      low = RAMP[i],
      high = RAMP[i + 1];
    px[p * 4] = Math.min(255, (low[0] + (high[0] - low[0]) * f) * (1 + hue - moss));
    px[p * 4 + 1] = Math.min(255, (low[1] + (high[1] - low[1]) * f) * (1 + hue * 0.35));
    px[p * 4 + 2] = Math.min(255, (low[2] + (high[2] - low[2]) * f) * (1 - hue * 0.7 - moss));
    px[p * 4 + 3] = 255;
  }

  /** Blades of turf before a body's foot. */
  private sink(foot: Point[], deep: number, seed: number) {
    const x0 = Math.min(...foot.map((p) => p[0])),
      x1 = Math.max(...foot.map((p) => p[0])),
      n = Math.max(2, Math.round((x1 - x0) / 1.9));
    for (let i = 0; i < n; i++) {
      const r = (q: number) => hash2(seed * 3 + i, q, 5355),
        x = x0 + ((i + 0.2 + 0.6 * r(1)) / n) * (x1 - x0),
        y = under(foot, x);
      if (y === -Infinity || r(2) < 0.25) continue;
      const h = 0.7 + deep * (0.3 + 1.3 * r(3) ** 2);
      this.dim(
        [
          [x - 1, y + 1],
          [x + 1, y + 1],
          [x + (r(4) - 0.5) * 2.2, y - h],
        ],
        [78, 92, 108][i % 3],
      );
    }
  }

  /** A clump of turf that hangs over an edge: soft and rounded, a little dark along its underside. */
  private clump(X: number, Y: number, wide: number, roll: (n: number) => number, flat = false) {
    const n = 3 + Math.floor(wide / 3);
    for (const [down, k] of [
      [1.3, 66],
      [0, 97],
      [-1.3, 112],
    ])
      for (let i = 0; i < n; i++) {
        const x = X + ((i + 0.5) / n - 0.5) * 2 * wide + (roll(i) - 0.5) * 2,
          // it follows the edge down on the side it hangs
          r = (1.6 + 1.7 * roll(10 + i)) * (1 - 0.4 * Math.abs((i + 0.5) / n - 0.5) * 2),
          y = Y + (roll(20 + i) - 0.5) * 1.6 + down * (flat ? 0.5 : 1);
        this.dim(
          [0, 1, 2, 3, 4, 5, 6].map((q): Point => {
            const a = (q / 7) * Math.PI * 2;
            return [x + Math.cos(a) * r * 1.25, y + Math.sin(a) * r * (flat ? 0.55 : 0.85)];
          }),
          k,
        );
      }
  }

  /** A tuft of tall grass. */
  private grass(X: number, Y: number, high: number, roll: (n: number) => number) {
    const n = 7 + Math.floor(roll(0) * 5);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n - 0.5,
        x = X + f * 6.5,
        h = high * (1 - 1.1 * f * f) * (0.7 + 0.5 * roll(1 + i));
      this.dim(
        [
          [x - 0.75, Y + 0.6],
          [x + 0.75, Y + 0.6],
          [x + f * 9 + (roll(12 + (i % 12)) - 0.5) * 2, Y - h],
        ],
        [74, 96, 122, 108][i % 4],
      );
    }
  }

  /** Lays the ground itself over an outline, `k` hundredths as light as it is; `below`: rock that is there stays. */
  private dim(points: readonly Point[], k: number, below = false) {
    const { px, shade, tops } = this;
    this.each(points, (p) => {
      if (below && px[p * 4 + 3]) {
        // the contact darkens rock that stands behind as it does the ground
        for (let c = 0; c < 3; c++) px[p * 4 + c] *= k / 100;
        return;
      }
      px[p * 4 + 3] = 0;
      shade[p] = k;
      tops[p] = 0;
    });
  }
  /** Every pixel of an outline that a row crosses twice. */
  private each(points: readonly Point[], of: (p: number, X: number, Y: number) => void) {
    const { width, height, scale, left, top } = this;
    let y0 = Infinity,
      y1 = -Infinity;
    for (const p of points) {
      y0 = Math.min(y0, p[1]);
      y1 = Math.max(y1, p[1]);
    }
    const from = Math.max(0, Math.ceil((y0 - top) * scale - 0.5)),
      till = Math.min(height - 1, Math.ceil((y1 - top) * scale - 0.5) - 1);
    for (let j = from; j <= till; j++) {
      const y = top + (j + 0.5) / scale;
      let a = Infinity,
        b = -Infinity;
      for (let i = 0, q = points.length - 1; i < points.length; q = i++) {
        const [ax, ay] = points[i],
          [bx, by] = points[q];
        if (ay > y === by > y) continue;
        const x = ax + ((bx - ax) * (y - ay)) / (by - ay);
        if (x < a) a = x;
        if (x > b) b = x;
      }
      const i1 = Math.min(width - 1, Math.ceil((b - left) * scale - 0.5) - 1);
      for (let i = Math.max(0, Math.ceil((a - left) * scale - 0.5)); i <= i1; i++)
        of(j * width + i, left + (i + 0.5) / scale, y);
    }
  }

  /** Whether pixel `p` is rock. */
  rock(p: number) {
    return this.any && this.px[p * 4 + 3] > 0;
  }
  /** Whether it is a flat top, where snow lies. */
  flat(p: number) {
    return this.any && this.tops[p] > 0;
  }
  /** What the turf at pixel `p` is multiplied by, on and before the rock; 0 where the ground is as it was. */
  turf(p: number) {
    return this.any ? this.shade[p] / 100 : 0;
  }
  colour(p: number, out: number[]) {
    for (let c = 0; c < 3; c++) out[c] = this.px[p * 4 + c];
  }
}

/** The cell of a jittered lattice a point lies in: its tone 0 to 1, how near its edge, and on which side. */
const cell = { tone: 0, edge: 0, left: false };
function cellTone(x: number, y: number, seed: number) {
  const i = Math.floor(x),
    j = Math.floor(y);
  let d1 = 99,
    d2 = 99,
    x1 = 0,
    x2 = 0;
  for (let q = -1; q <= 1; q++)
    for (let p = -1; p <= 1; p++) {
      const cx = i + p + 0.15 + 0.7 * hash2(i + p, j + q, seed),
        cy = j + q + 0.15 + 0.7 * hash2(i + p, j + q, seed + 1),
        d = Math.abs(x - cx) + Math.abs(y - cy) * 0.9;
      if (d < d1) {
        d2 = d1;
        x2 = x1;
        d1 = d;
        x1 = cx;
        cell.tone = hash2(i + p, j + q, seed + 2);
      } else if (d < d2) {
        d2 = d;
        x2 = cx;
      }
    }
  cell.edge = d2 - d1;
  cell.left = x1 > x2;
  return { tone: cell.tone, edge: cell.edge, left: cell.left };
}
/** The lower outline of some points at `x`; -Infinity beside it. */
function under(points: readonly Point[], x: number) {
  let y = -Infinity;
  for (let q = 0; q < points.length; q++) {
    const a = points[q],
      b = points[(q + 1) % points.length];
    if (a[0] > x === b[0] > x) continue;
    y = Math.max(y, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]));
  }
  return y;
}
