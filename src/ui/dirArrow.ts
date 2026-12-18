import { DIR_DX, DIR_DY, HALF_H, HALF_W, type Dir } from '../engine/iso';

/** A point in world pixels. */
export interface Pt {
  x: number;
  y: number;
}

/** One tile step in direction `d`, as world pixels: north is up and to the right on the 2:1 map. */
export function stepVector(d: Dir): Pt {
  return { x: (DIR_DX[d] - DIR_DY[d]) * HALF_W, y: (DIR_DX[d] + DIR_DY[d]) * HALF_H };
}

/** The unit vector of `stepVector`, the way an arrow drawn for `d` points on screen. */
export function headingOf(d: Dir): Pt {
  const v = stepVector(d);
  const l = Math.hypot(v.x, v.y);
  return { x: v.x / l, y: v.y / l };
}

/**
 * The outline of an arrow, seven points, whose middle stands on `at` and which points the way the
 * map's direction `d` runs on screen. `length` is tip to tail, `width` the shaft's.
 */
export function arrowPolygon(at: Pt, d: Dir, length: number, width: number): Pt[] {
  const u = headingOf(d);
  const n = { x: -u.y, y: u.x };
  const half = length / 2;
  const w = width / 2;
  const hw = width * 1.3;
  const at2 = (along: number, across: number): Pt => ({
    x: at.x + u.x * along + n.x * across,
    y: at.y + u.y * along + n.y * across,
  });
  const neck = half * 0.1;
  return [
    at2(-half, w),
    at2(neck, w),
    at2(neck, hw),
    at2(half, 0),
    at2(neck, -hw),
    at2(neck, -w),
    at2(-half, -w),
  ];
}

/** A tile's diamond, `k` of its full size, around `centre`. */
export function diamondPolygon(centre: Pt, k = 0.92): Pt[] {
  return [
    { x: centre.x, y: centre.y - HALF_H * k },
    { x: centre.x + HALF_W * k, y: centre.y },
    { x: centre.x, y: centre.y + HALF_H * k },
    { x: centre.x - HALF_W * k, y: centre.y },
  ];
}

/** The middle of tile edge `d`, the point a rail crosses to the next tile there. */
export function edgeMiddle(centre: Pt, d: Dir): Pt {
  const v = stepVector(d);
  return { x: centre.x + v.x / 2, y: centre.y + v.y / 2 };
}
