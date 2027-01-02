import { DIR_DX, DIR_DY, DIRS, type Vec2 } from '../engine/iso';
import { BORE_DROP, rampOf, type Bore } from '../world/below';
import { LEVEL_TILES, STANDARD_RISE, stretchShare } from '../world/clearance';
import { boreColumns, CLASS_N, type TrackClass } from '../world/track';
import { unitRailPaths } from '../world/trackGeom';

/*
 * A stretch off the ground (`Stretch`) as a line in the world, for the pictures of it and the trains
 * on it: its middle line from end to end, and how high its bed lies along it. It starts and ends on
 * the ground of its ramps. A bridge's bed is the rules' own: its feet's level and its rise. The rules
 * know no height below: a tunnel goes down on its ramps, and between the mouths runs evenly from the
 * one's depth to the other's.
 */

/** Points of the middle line a tile. */
const FINE = 8;

/** A mouth: the place on the ground where a ramp meets its portal. */
export interface Mouth {
  /** tiles; on the edge between the ramp's last tile and the first below */
  x: number;
  y: number;
  /** 1: the ramp runs along x; 0: along y */
  dir: 0 | 1;
  /** the line goes down away from the camera: its portal faces it */
  away: boolean;
  /** the level of the ramp's ground */
  level: number;
  /** how far along the line it is, tiles */
  at: number;
}

/** How far the bed of a railway comes down over a ramp: its wire is under the portal's edge then. */
const RAIL_DROP = 1.1;
/** How far the bed of each line comes down over a ramp of a tunnel, tiles of height. */
export const dropOf = (cls: TrackClass) =>
  cls === 'maglev' || cls === 'hyperloop' ? BORE_DROP[cls] : RAIL_DROP;

export interface BelowPath {
  cls: TrackClass;
  /** levels its high part stands over its feet, or under them where it is less than 0 */
  rise: number;
  /** tiles of each ramp */
  ramp: number;
  /** the middle line, tiles, `FINE` points a tile or more, and how far along it each lies */
  points: Vec2[];
  along: number[];
  length: number;
  mouths: [Mouth, Mouth];
  /** the ramp's tiles, those of one mouth and the other, by `x,y` */
  ramps: Map<string, 0 | 1>;
  /** every column of the stretch and the first and last point of the line in it */
  columns: Map<string, [number, number]>;
}

const key = (x: number, y: number) => `${x},${y}`;

export function belowPath(bore: Bore, levelAt: (x: number, y: number) => number): BelowPath {
  const { path } = bore,
    { cls } = bore,
    n = path.length,
    ramp = rampOf(bore),
    tiles = boreColumns(bore),
    points: Vec2[] = [],
    columns = new Map<string, [number, number]>(),
    ramps = new Map<string, 0 | 1>();
  const step = (a: number, b: number) => ({
      x: Math.sign(path[b][0] - path[a][0]),
      y: Math.sign(path[b][1] - path[a][1]),
    }),
    first = step(0, 1);
  let end: Vec2 = { x: path[0][0] - first.x / 2, y: path[0][1] - first.y / 2 };
  points.push(end);
  path.forEach(([x, y, rot, kind], i) => {
    const from = points.length - 1;
    if (kind === 'curve') {
      // its own arc, from the end the line comes in by
      const arc = unitRailPaths('curve', CLASS_N[cls], rot)[0].map((p) => ({
          x: p.x + x,
          y: p.y + y,
        })),
        far = arc[arc.length - 1],
        off = (p: Vec2) => Math.hypot(p.x - end.x, p.y - end.y);
      if (off(far) < off(arc[0])) arc.reverse();
      points.push(...arc.slice(1));
    } else {
      const d = { x: Math.round((x - end.x) * 2) / 2, y: Math.round((y - end.y) * 2) / 2 };
      for (let k = 1; k <= FINE; k++)
        points.push({ x: end.x + (d.x * 2 * k) / FINE, y: end.y + (d.y * 2 * k) / FINE });
    }
    end = points[points.length - 1];
    for (const t of tiles[i]) columns.set(key(t.x, t.y), [from, points.length - 1]);
    if (i < ramp) ramps.set(key(x, y), 0);
    else if (i >= n - ramp) ramps.set(key(x, y), 1);
  });
  const along = [0];
  for (let i = 1; i < points.length; i++)
    along.push(
      along[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y),
    );
  const length = along[along.length - 1],
    mouth = (tile: number, below: number, at: number): Mouth => {
      const [x, y] = path[tile],
        d = DIRS.find((k) => x + DIR_DX[k] === path[below][0] && y + DIR_DY[k] === path[below][1]),
        // under a turn the next piece's anchor is not beside it: the ramp's own way says it
        dx = d === undefined ? step(tile + (tile < below ? -1 : 1), tile).x : DIR_DX[d],
        dy = d === undefined ? step(tile + (tile < below ? -1 : 1), tile).y : DIR_DY[d];
      return {
        x: x + dx / 2,
        y: y + dy / 2,
        dir: dx ? 1 : 0,
        away: dx + dy < 0,
        level: levelAt(x, y),
        at,
      };
    };
  return {
    cls,
    rise: bore.way === 'over' ? (bore.rise ?? STANDARD_RISE) : -dropOf(cls) / LEVEL_TILES,
    ramp,
    points,
    along,
    length,
    mouths: [mouth(ramp - 1, ramp, ramp), mouth(n - ramp, n - ramp - 1, length - ramp)],
    ramps,
    columns,
  };
}

/** How many tiles outside its nearer mouth a place `s` along the line is; less than 0 past it. */
export function outside(p: BelowPath, s: number): number {
  return Math.max(p.mouths[0].at - s, s - p.mouths[1].at);
}
/** The mouth nearer to a place `s` along the line. */
export const nearerMouth = (p: BelowPath, s: number): 0 | 1 => (s < p.length / 2 ? 0 : 1);

/** The level of the ground the line belongs to at `s` along it: even between the two ramps. */
export function groundLevel(p: BelowPath, s: number): number {
  const [a, b] = p.mouths,
    u = Math.min(1, Math.max(0, (s - a.at) / (b.at - a.at)));
  return a.level + (b.level - a.level) * u * u * (3 - 2 * u);
}
/** The level of the bed at `s` along the line. */
export function bedLevel(p: BelowPath, s: number): number {
  return groundLevel(p, s) + p.rise * stretchShare(outside(p, s), p.ramp);
}

const HAIR = 0.02;
/** `at` of (x, y), or, on the edge between two tiles, of a place a hair to one side of it. */
export function eitherSide<T>(
  x: number,
  y: number,
  at: (x: number, y: number) => T | undefined,
): T | undefined {
  for (const [dx, dy] of [
    [0, 0],
    [HAIR, 0],
    [-HAIR, 0],
    [0, HAIR],
    [0, -HAIR],
  ]) {
    const found = at(x + dx, y + dy);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** How far along the line the place (x, y) is, by its column; undefined off the stretch. */
export function placeOn(p: BelowPath, x: number, y: number): number | undefined {
  const span = p.columns.get(key(Math.round(x), Math.round(y)));
  if (!span) return undefined;
  let best = Infinity,
    at = 0;
  for (let i = span[0]; i < span[1]; i++) {
    const a = p.points[i],
      b = p.points[i + 1],
      dx = b.x - a.x,
      dy = b.y - a.y,
      u = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))),
      d = Math.hypot(x - a.x - dx * u, y - a.y - dy * u);
    if (d < best - 1e-9) {
      best = d;
      at = p.along[i] + (p.along[i + 1] - p.along[i]) * u;
    }
  }
  return at;
}

/** The part of the middle line from `from` to `to` along it. */
export function stretchOf(p: BelowPath, from: number, to: number): { p: Vec2; s: number }[] {
  const out: { p: Vec2; s: number }[] = [],
    at = (s: number) => {
      let i = 1;
      while (i < p.along.length - 1 && p.along[i] < s) i++;
      const a = p.points[i - 1],
        b = p.points[i],
        u = (s - p.along[i - 1]) / (p.along[i] - p.along[i - 1] || 1);
      return { p: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, s };
    };
  out.push(at(from));
  p.along.forEach((s, i) => {
    if (s > from + 1e-6 && s < to - 1e-6) out.push({ p: p.points[i], s });
  });
  out.push(at(to));
  return out;
}
