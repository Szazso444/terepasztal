/**
 * The way a harbour's tug keeps open through the ice (src/sim/ice.ts `TUG_LEVEL`): along the courses
 * of its boats. Every tile has how near a course passes its middle, 255 on it and 0 from
 * `LANE_REACH` tiles off; the water's shader reads it between the tiles (water/ice.ts).
 */
export const LANE_REACH = 1.5;
/** From this cover on a tile is too broken for anyone to go on it. */
export const LANE_TILE = 90;

export function laneCover(
  w: number,
  h: number,
  courses: readonly (readonly { x: number; y: number }[])[],
): Uint8Array {
  const out = new Uint8Array(w * h);
  for (const course of courses)
    for (const p of course)
      for (let y = Math.ceil(p.y - LANE_REACH); y <= p.y + LANE_REACH; y++)
        for (let x = Math.ceil(p.x - LANE_REACH); x <= p.x + LANE_REACH; x++) {
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const near = 1 - Math.hypot(x - p.x, y - p.y) / LANE_REACH,
            i = y * w + x;
          if (near * 255 > out[i]) out[i] = Math.round(near * 255);
        }
  return out;
}
