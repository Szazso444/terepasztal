import { depthKey, type Vec2 } from '../engine/iso';
import { rampOf, onRampOf, type Bore } from '../world/below';
import { boreColumns, type TrackClass } from '../world/track';
import { bedLevel, belowPath, placeOn, type BelowPath } from './belowPath';
import { FAR_LAYER, OVER_FAR, OVER_RAISED } from './hyperTube';
import { bothBelow, CAR_OVER, RIDE_OVER, RIDE_REACH, type Below } from './rideDepth';
import { PIER, roomForArch, VIADUCT, type RailLine } from './viaductArt';

/*
 * A bridge (`Stretch`, way `over`) as it is to be drawn: cut along its line into pieces about a tile
 * long, each with what holds it up and how high over what runs below it is drawn. Geometry only;
 * `spanView.ts` stands the pictures.
 */

/** What the plan asks of the world. */
export interface SpanGround {
  levelAt(x: number, y: number): number;
  /** the world px a level is high */
  levelPx(): number;
  water(x: number, y: number): boolean;
  /** what the bridge of tier `tier` passes over on the tile */
  under(x: number, y: number, tier: number): Under;
  /** the middle lines of rails and roads below a bridge of tier `tier` on the tile, tiles */
  lines(x: number, y: number, tier: number): readonly (readonly Vec2[])[];
  /** what runs below a bridge of tier `tier` on the tile, its cars with it */
  below?(x: number, y: number, tier: number): Below | undefined;
}
/** Nothing that stands up, a house or a works, a line or a road, a line that is itself up. */
export type Under = 'open' | 'built' | 'line' | 'raised';
const UNDERS: readonly Under[] = ['open', 'built', 'line', 'raised'];

/**
 * How a joint between two pieces is held: a pier the width of the bridge, two posts at its edges
 * where a line runs along under it, nothing where one runs there too, or a bank.
 */
export type Held = 'pier' | 'posts' | 'none' | 'bank';
export interface Joint {
  s: number;
  held: Held;
  /** the ground's height there, world px, and whether it is water */
  foot: number;
  wet: boolean;
  /** does a house stand on the tile before it, towards the camera */
  housed: boolean;
}
export interface SpanPiece {
  /** along the line, tiles */
  from: number;
  to: number;
  /** the place of its middle, tiles */
  mid: Vec2;
  /** the joints at its two ends, by index */
  joints: [number, number];
  /** a bank with walls, an arch, or a flat slab */
  body: 'bank' | 'arch' | 'slab';
  under: Under;
  /** what runs under it: how deep that is drawn at most, and its bed */
  below?: Below;
  /** the tiles it lies on, `x,y` */
  tiles: string[];
  ramp: boolean;
}
export interface SpanPlan {
  path: BelowPath;
  tier: 1 | 2;
  pieces: SpanPiece[];
  joints: Joint[];
}

/** How far from the middle of a line below a pier must stand, tiles: a car and a hand's breadth. */
const CLEAR = 0.27;
/** How thick the two posts of a joint are, half, tiles. */
export const POST = 0.055;

/** The outer edge of a bridge of `cls`, tiles from its middle line. */
export const outerOf = (cls: TrackClass) =>
  cls === 'maglev' || cls === 'hyperloop' ? 0.3 : VIADUCT[cls as RailLine].outer;

/** The place `s` along a path and the way it runs there. */
export function placeAt(p: BelowPath, s: number): { x: number; y: number; way: Vec2 } {
  let i = 1;
  while (i < p.along.length - 1 && p.along[i] < s - 1e-9) i++;
  const a = p.points[i - 1],
    b = p.points[i],
    d = p.along[i] - p.along[i - 1] || 1,
    u = (s - p.along[i - 1]) / d,
    // the way turns evenly from point to point, so that pieces meet without a corner
    way = (k: number): Vec2 => {
      const q = p.points[Math.max(0, k - 1)],
        r = p.points[Math.min(p.points.length - 1, k + 1)],
        l = Math.hypot(r.x - q.x, r.y - q.y) || 1;
      return { x: (r.x - q.x) / l, y: (r.y - q.y) / l };
    },
    v = way(i - 1),
    w = way(i),
    m = Math.min(1, Math.max(0, u)),
    x = v.x + (w.x - v.x) * m,
    y = v.y + (w.y - v.y) * m,
    l = Math.hypot(x, y) || 1;
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    way: { x: x / l, y: y / l },
  };
}

/** Does a post of half size `half`, `v` tiles beside the line, stand clear of `lines`? */
function clears(at: Vec2, way: Vec2, v: number, half: Vec2, lines: readonly (readonly Vec2[])[]) {
  return lines.every((line) =>
    line.every((q) => {
      const dx = q.x - at.x,
        dy = q.y - at.y,
        along = Math.max(0, Math.abs(dx * way.x + dy * way.y) - half.x),
        across = Math.max(0, Math.abs(-dx * way.y + dy * way.x - v) - half.y);
      return Math.hypot(along, across) >= CLEAR;
    }),
  );
}

export function planSpan(bore: Bore, g: SpanGround): SpanPlan {
  const path = belowPath(bore, g.levelAt),
    { cls } = path,
    tier = bore.tier ?? 1,
    n = bore.path.length,
    ramp = rampOf(bore),
    columns = boreColumns(bore),
    levelPx = g.levelPx(),
    marks: { s: number; tiles: { x: number; y: number }[]; ramp: boolean }[] = [];
  // a straight is a piece, a curve as many as it is tiles long
  let s = 0;
  columns.forEach((tiles, i) => {
    const [first, last] = path.columns.get(`${tiles[0].x},${tiles[0].y}`)!,
      long = path.along[last] - path.along[first],
      parts = Math.max(1, Math.round(long));
    for (let k = 0; k < parts; k++)
      marks.push({ s: s + (long * k) / parts, tiles, ramp: onRampOf(i, n, ramp) });
    s += long;
  });
  const ends = [...marks.map((m) => m.s), path.length];
  const floor = (p: Vec2) => {
    const x = Math.round(p.x),
      y = Math.round(p.y);
    return { level: g.levelAt(x, y), wet: g.water(x, y) };
  };
  const joints = ends.map((s): Joint => {
    const p = placeAt(path, s),
      // the lower of the two tiles it stands between
      two = [-0.3, 0.3].map((d) => floor({ x: p.x + p.way.x * d, y: p.y + p.way.y * d })),
      foot = Math.min(...two.map((f) => f.level)) * levelPx,
      wet = two.some((f) => f.wet),
      outer = outerOf(cls),
      near: (readonly Vec2[])[] = [];
    for (let y = Math.round(p.y - 0.8); y <= Math.round(p.y + 0.8); y++)
      for (let x = Math.round(p.x - 0.8); x <= Math.round(p.x + 0.8); x++)
        // its own ramps lie on the ground too
        if (!path.ramps.has(`${x},${y}`)) near.push(...g.lines(x, y, tier));
    const beam = cls === 'maglev' || cls === 'hyperloop',
      whole = beam ? { x: 0.09, y: 0.12 } : { x: PIER, y: outer },
      held: Held = clears(p, p.way, 0, whole, near)
        ? 'pier'
        : !beam &&
            [-1, 1].every((k) => clears(p, p.way, k * (outer - POST), { x: POST, y: POST }, near))
          ? 'posts'
          : 'none';
    const housed = g.under(Math.floor(p.x + 1), Math.floor(p.y + 1), tier) === 'built';
    return { s, held, foot, wet, housed };
  });
  const pieces = marks.map((m, i): SpanPiece => {
    const from = m.s,
      to = ends[i + 1],
      mid = placeAt(path, (from + to) / 2),
      bed = (s: number) => bedLevel(path, s) * levelPx,
      a = placeAt(path, from + 0.02),
      b = placeAt(path, to - 0.02),
      over = [a, mid, b].map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      tiles = [...new Set(over.map((t) => `${t.x},${t.y}`))],
      ground = Math.max(joints[i].foot, joints[i + 1].foot),
      under = m.ramp
        ? 'open'
        : UNDERS[Math.max(...over.map((t) => UNDERS.indexOf(g.under(t.x, t.y, tier))))],
      arch = roomForArch(from, to, bed, ground),
      runs = m.ramp
        ? undefined
        : over.map((t) => g.below?.(t.x, t.y, tier)).reduce(bothBelow, undefined);
    return {
      from,
      to,
      mid: { x: mid.x, y: mid.y },
      joints: [i, i + 1],
      body: !arch && m.ramp ? 'bank' : arch ? 'arch' : 'slab',
      under,
      ...(runs && { below: runs }),
      tiles,
      ramp: m.ramp,
    };
  });
  // an arch needs a pier, or the bank, at either end
  for (const p of pieces)
    if (p.body === 'arch' && p.joints.some((j) => joints[j].held !== 'pier')) p.body = 'slab';
  joints.forEach((j, i) => {
    const beside = [pieces[i - 1], pieces[i]];
    if (beside.every((p) => !p || p.body === 'bank')) j.held = 'bank';
  });
  return { path, tier, pieces, joints };
}

/** How far over the things of its own tile each piece's body is drawn, by what is under it. */
const BODY: Record<Under, number> = {
  open: FAR_LAYER,
  // over a house of its own tile, and under the next one's
  built: 40,
  line: OVER_FAR,
  raised: OVER_FAR + OVER_RAISED,
};
/** The front over that: past what stands on the tile, and under what stands before it. */
const FRONT = 60,
  FRONT_OVER = 16;

/** The depths of a piece: of its body and its front, and whether it is raised over its own place. */
export interface SpanDepth {
  body: number;
  front: number;
  raised: boolean;
}
/**
 * The depths of the pieces of a bridge. What runs under a bridge is lower than it, and so lies on
 * the screen behind the pieces towards the camera too: they are over it as well, and over all that a
 * train on it raises, each over the one behind it, until they are by their own place.
 */
export function depthsOf(pieces: readonly SpanPiece[]): SpanDepth[] {
  const own = pieces.map((p) => depthKey(p.mid.x, p.mid.y)),
    body = pieces.map((p, i) => Math.max(own[i] + BODY[p.under], p.below ? p.below.z + 1 : -1e9)),
    lifted = [...body];
  pieces.forEach((p, i) => {
    if (p.under === 'open') return;
    for (const way of [-1, 1])
      for (let k = i + way, z = body[i] + 0.5; pieces[k]; k += way, z += 0.5) {
        if (own[k] <= own[k - way] || body[k] >= z) break;
        lifted[k] = Math.max(lifted[k], z);
      }
  });
  return lifted.map((z, i) => ({
    body: z,
    front: Math.max(own[i] + FRONT, z + FRONT_OVER),
    raised: z > own[i] + BODY.open,
  }));
}

/** What a bridge is to one that passes over its tile (x, y); undefined where it does not run high. */
export function spanBelow(
  { path, pieces }: SpanPlan,
  x: number,
  y: number,
  levelPx: number,
): Below | undefined {
  const s = path.ramps.has(`${x},${y}`) ? undefined : placeOn(path, x, y);
  if (s === undefined) return undefined;
  const z = depthsOf(pieces);
  return {
    z: Math.max(
      depthKey(x, y) + CAR_OVER,
      ...pieces.flatMap((p, i) =>
        p.to > s - RIDE_REACH && p.from < s + RIDE_REACH ? [z[i].front, z[i].body + RIDE_OVER] : [],
      ),
    ),
    bed: bedLevel(path, s) * levelPx,
  };
}
