import { Terrain } from '../../world/tiles';

/**
 * Where on the land beside the water the waves do not run: up the bank of a line that climbs away
 * from the shore, and between two lines that lie side by side on one bed.
 */
export interface WashHost {
  map: { w: number; h: number; terrain: ArrayLike<number> };
  /** screen offset of the ground at a map point (negative is up) */
  elevation(x: number, y: number): number;
  /** the axis a line on tile (x, y) runs along, if it runs straight */
  line?(x: number, y: number): 'x' | 'y' | undefined;
}

/** Tiles from the water the waves can wet. */
export const REACH = 2;
/** World pixels over the water from which they begin to give out, and over which none runs. */
const RUNS_UP = [0.5, 3] as const;
/** From where to where, off the middle of one of two lines side by side, their bed keeps them off. */
const BED = [0.1, 0.26] as const;

const part = (v: number, [from, to]: readonly [number, number]) =>
  Math.max(0, Math.min(1, (v - from) / (to - from)));

/** How far the waves are kept off the point (x, y) of the land tile (tx, ty): 0 not, 1 wholly. */
export function keptOff(host: WashHost, x: number, y: number, tx: number, ty: number): number {
  const { map, elevation, line } = host,
    { w, h, terrain } = map;
  let near = Infinity,
    level = 0;
  for (let v = Math.max(0, ty - REACH); v <= Math.min(h - 1, ty + REACH); v++)
    for (let u = Math.max(0, tx - REACH); u <= Math.min(w - 1, tx + REACH); u++) {
      const d = Math.hypot(u - x, v - y);
      if (terrain[v * w + u] !== Terrain.Water || d >= near) continue;
      near = d;
      level = elevation(u, v);
    }
  if (near === Infinity) return 0;
  const up = part(level - elevation(x, y), RUNS_UP),
    axis = line?.(tx, ty);
  if (!axis) return up;
  const off = axis === 'x' ? y - ty : x - tx,
    [u, v] = axis === 'x' ? [tx, ty + Math.sign(off)] : [tx + Math.sign(off), ty];
  if (!off || u < 0 || v < 0 || u >= w || v >= h || line?.(u, v) !== axis) return up;
  return Math.max(up, part(Math.abs(off), BED));
}
