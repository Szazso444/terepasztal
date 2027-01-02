/** Which train the cursor is on: every car counts along its whole length, where it is drawn. */
import type { Train } from '../sim/trains';

/** How far from the middle line of a car the cursor may be, world px across and up or down. */
const REACH = { x: 22, y: 16 };
/** A car's middle over the rail, world px. */
const MIDDLE = 10;
/** Up and down counts this much more than across: a car is wider on the screen than high. */
const TALLER = 1.6;

type Point = { x: number; y: number };

/**
 * The train of `trains` nearest to world point `m` within reach of one of its cars, or null.
 * `rail` is where the rail under a tile position is on the screen for a train: on a bridge or a
 * guideway that is high over the ground.
 */
export function trainAt(
  trains: readonly Train[],
  m: Point,
  rail: (t: Train, x: number, y: number, i: number) => Point,
): Train | null {
  let best: Train | null = null,
    nearest = Infinity;
  for (const t of trains)
    t.poses.forEach((p, i) => {
      // half a car, less what the reach adds at its ends
      const half = Math.max(0, (t.vehicleSpecs?.[i]?.L ?? 0) / 2 - 0.5),
        cos = Math.cos(p.heading) * half,
        sin = Math.sin(p.heading) * half,
        a = rail(t, p.x - cos, p.y - sin, i),
        b = rail(t, p.x + cos, p.y + sin, i),
        vx = b.x - a.x,
        vy = (b.y - a.y) * TALLER,
        wx = m.x - a.x,
        wy = (m.y + MIDDLE - a.y) * TALLER,
        long = vx * vx + vy * vy,
        k = long ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / long)) : 0,
        dx = Math.abs(wx - k * vx),
        dy = Math.abs(wy - k * vy),
        d = Math.hypot(dx, dy);
      if (dx > REACH.x || dy > REACH.y * TALLER || d >= nearest) return;
      nearest = d;
      best = t;
    });
  return best;
}
