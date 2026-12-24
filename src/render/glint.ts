/**
 * The light edge of a dark wire where something is behind it: as solid as the wire's place is
 * covered, and blending out over a short way past what covers it, so that it never begins with a
 * cut. Told by screen distance alone, so it runs on unbroken from one picture of a wire to the
 * next. Free of the scene.
 */
import type { Vec2 } from '../engine/iso';
import { glintStroke, type Stroke } from './wireStroke';

/** How far past what is behind it the edge blends out, screen px. */
export const BLEND_PX = 48;
/** Over another track's vehicle the edge is this much of itself, and thinner, world px. */
const OTHER = 0.5,
  OTHER_WIDTH = 0.24;
/** The points a wire is looked at along, world px apart. */
const STEP = 3;
/** The opacities an edge can take (`wireStroke`'s steps). */
const LEVELS = 8;

/** Something behind a wire: how far a point of the screen is outside it, world px. */
export interface Behind {
  /** 0 inside */
  away(p: Vec2): number;
  /** it is a vehicle of another track than the wire's */
  other?: boolean;
  /** nothing farther out than this box grown by the blend is touched */
  box: { x0: number; y0: number; x1: number; y1: number };
}

/** How far `p` is outside the convex or concave outline `pts`; 0 inside. */
export function outside(p: Vec2, pts: readonly Vec2[]): number {
  let inside = false,
    least = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j],
      b = pts[i],
      dx = b.x - a.x,
      dy = b.y - a.y,
      u = Math.min(
        1,
        Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
      );
    least = Math.min(least, Math.hypot(p.x - a.x - dx * u, p.y - a.y - dy * u));
    if (a.y > p.y !== b.y > p.y && p.x < a.x + (dx * (p.y - a.y)) / dy) inside = !inside;
  }
  return inside ? 0 : least;
}

/** How solid the edge is at `p`, 0 to 1 in `LEVELS` steps, and whether another track's. */
export function edgeAt(p: Vec2, things: readonly Behind[], ramp: number) {
  let level = 0,
    other = false;
  for (const t of things) {
    const b = t.box;
    if (p.x < b.x0 - ramp || p.x > b.x1 + ramp || p.y < b.y0 - ramp || p.y > b.y1 + ramp) continue;
    const w = Math.round(LEVELS * Math.max(0, 1 - t.away(p) / ramp) * (t.other ? OTHER : 1));
    if (w > level || (w === level && !t.other)) [level, other] = [w, !!t.other];
  }
  return { level, other };
}

/** Is anything within `reach` of `p`? */
function reached(p: Vec2, things: readonly Behind[], reach: number) {
  for (const t of things) {
    const b = t.box;
    if (p.x < b.x0 - reach || p.x > b.x1 + reach || p.y < b.y0 - reach || p.y > b.y1 + reach)
      continue;
    if (t.away(p) < reach) return true;
  }
  return false;
}

/**
 * The strokes of the light edge along `wires` for what is behind them, the blend `ramp` world px
 * long; and a short telling of them, the same while they would be drawn the same.
 */
export function edgeStrokes(
  wires: readonly Stroke[],
  things: readonly Behind[],
  ramp: number,
): { strokes: Stroke[]; told: string } {
  const strokes: Stroke[] = [];
  let told = '';
  if (things.length)
    for (const wire of wires) {
      let run: Vec2[] = [],
        level = 0,
        other = false;
      const end = () => {
        if (run.length > 1 && level) {
          const stroke = glintStroke(run);
          strokes.push({
            ...stroke,
            fade: level / LEVELS,
            width: other ? OTHER_WIDTH : stroke.width,
          });
          const a = run[0],
            z = run[run.length - 1];
          told += `${level}${other ? 'o' : ''}:${a.x.toFixed(0)},${a.y.toFixed(0)},${z.x.toFixed(0)};`;
        }
        run = [];
      };
      for (let i = 1; i < wire.pts.length; i++) {
        const a = wire.pts[i - 1],
          b = wire.pts[i],
          length = Math.hypot(b.x - a.x, b.y - a.y),
          n = Math.max(1, Math.ceil(length / STEP));
        // a segment out of everything's reach is passed over whole
        if (!reached({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, things, ramp + length / 2)) {
          end();
          level = 0;
          continue;
        }
        for (let k = 0; k < n; k++) {
          const at = (u: number) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }),
            here = edgeAt(at((k + 0.5) / n), things, ramp);
          if (here.level !== level || here.other !== other) {
            end();
            [level, other] = [here.level, here.other];
          }
          if (!run.length) run.push(at(k / n));
          run.push(at((k + 1) / n));
        }
      }
      end();
    }
  return { strokes, told };
}
