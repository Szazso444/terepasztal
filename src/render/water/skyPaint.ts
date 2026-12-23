import { hash2 } from '../../engine/rng';
import { value } from './noise';

/**
 * What the sky leaves on the water, painted once as two squares of numbers that repeat both ways.
 * They lie on the screen, not on the ground: a glint is as wide as the eye sees it, and level.
 * sky.ts lets the glints come and go by their turn, so one look at a sheet is enough.
 */
/** The glints' sheet: pixels a side, and pixels for a world pixel. */
export const GLINTS_SIZE = 1024;
export const GLINTS_RES = 2;
/** The rings' sheet. */
export const RINGS_SIZE = 512;
export const RINGS_RES = 2;

/** Half the width of the widest ring, in world pixels. */
export const RING_MOST = 9;

const TAU = Math.PI * 2;
const byte = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255));

/**
 * The three sizes of glint: how many on the sheet, half the length from and to and half the
 * thickness from and to in world pixels, the least share of light at which the first of them shows,
 * and how bright its core is.
 */
const SIZES = [
  { count: 15000, long: [0.7, 2.1], thick: [0.5, 0.8], from: 0.04, core: [0.3, 0.9] },
  { count: 3600, long: [2.8, 7.5], thick: [0.7, 1.3], from: 0.16, core: [0.55, 1] },
  { count: 260, long: [8, 16], thick: [1.1, 2.1], from: 0.45, core: [0.75, 1] },
] as const;

/**
 * r: how bright the glint is here, its core bright and its rim dim
 * g: its turn: the share of light at which it shows, 1 where there is none
 * b: its phase, the same all over a glint
 * a: the chop between them, soft level bars, 0.5 in the middle
 */
export function glintPixels(): Uint8Array {
  const n = GLINTS_SIZE,
    out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const o = (y * n + x) * 4;
      out[o + 1] = 255;
      if (y & 1 || x & 3) continue;
      const u = x / n,
        v = y / n,
        a = byte(
          0.5 + 1.5 * (0.6 * value(u, v, 18, 611, 120) + 0.4 * value(u, v, 34, 613, 211) - 0.5),
        );
      // a soft picture: a quarter of its points are worked out
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 4; i++) out[((y + j) * n + x + i) * 4 + 3] = a;
    }
  SIZES.forEach(({ count, long, thick, from, core }, s) => {
    const seed = 620 + s * 10;
    for (let k = 0; k < count; k++) {
      const h = (c: number) => hash2(k, c, seed),
        x = h(1) * n,
        y = h(2) * n,
        l = (long[0] + (long[1] - long[0]) * h(3) ** 1.6) * GLINTS_RES,
        t = (thick[0] + (thick[1] - thick[0]) * h(4)) * GLINTS_RES,
        turn = byte(from + (0.97 - from) * h(5)),
        phase = byte(h(6)),
        bright = core[0] + (core[1] - core[0]) * h(7),
        slant = 0.16 * (h(8) - 0.5),
        bend = 0.13 * (h(9) - 0.35) * l,
        wave = 0.1 * t * h(10) * l ** 0.5,
        turns = 1 + 2 * h(11),
        reach = Math.ceil(t + Math.abs(bend) + wave + Math.abs(slant) * l + 1);
      for (let j = -reach; j <= reach; j++)
        for (let i = -Math.ceil(l); i <= l; i++) {
          const u = i / l,
            // the ends lie between two pixels
            taper = Math.max(0, 1 - u * u),
            at = slant * i - bend * taper + wave * Math.sin(u * turns * Math.PI + phase),
            // uneven along its length, so no two ends are alike
            half = t * taper * (0.8 + 0.2 * Math.sin(u * 5 + phase)),
            off = Math.abs(j - at) / Math.max(0.5, half);
          if (off >= 1) continue;
          const v = byte((1 - off ** 1.7) * Math.min(1, 1.35 * Math.sqrt(taper)) * bright),
            o = ((((Math.round(y) + j + n) % n) * n + ((Math.round(x) + i + n) % n)) * 4) | 0;
          if (v <= out[o]) continue;
          out[o] = v;
          out[o + 1] = turn;
          out[o + 2] = phase;
        }
    }
  });
  return out;
}

/**
 * The places where drops fall, none over another.
 *
 * r: how far from the drop, 0 at it to 1 at its widest ring and outside
 * g: its phase
 * b: its size, as a share of the largest
 * a: which side of the drop the point lies on: 1 toward the light, 0 away from it
 */
export function ringPixels(): Uint8Array {
  const n = RINGS_SIZE,
    out = new Uint8Array(n * n * 4);
  for (let k = 0; k < n * n; k++) out[k * 4] = 255;
  const laid: { x: number; y: number; r: number }[] = [],
    most = RING_MOST * RINGS_RES;
  for (let k = 0; k < 3600; k++) {
    const h = (c: number) => hash2(k, c, 653),
      x = h(1) * n,
      y = h(2) * n,
      // many small ones, a few wide
      size = 0.16 + 0.84 * h(3) ** (k < 900 ? 1.4 : 6),
      r = size * most,
      free = laid.every((q) => {
        const dx = Math.abs(q.x - x),
          dy = Math.abs(q.y - y);
        return Math.hypot(Math.min(dx, n - dx), 2 * Math.min(dy, n - dy)) > (q.r + r) * 0.98;
      });
    if (!free) continue;
    laid.push({ x, y, r });
    const phase = byte(h(4));
    for (let j = -Math.ceil(r / 2); j <= r / 2; j++)
      for (let i = -Math.ceil(r); i <= r; i++) {
        const d = Math.hypot(i, j * 2) / r;
        if (d >= 1) continue;
        const o = ((((Math.round(y) + j + n) % n) * n + ((Math.round(x) + i + n) % n)) * 4) | 0;
        out[o] = byte(d);
        out[o + 1] = phase;
        out[o + 2] = byte(size);
        out[o + 3] = byte(0.5 - 0.5 * Math.sin(Math.atan2(j * 2, i) + TAU / 8));
      }
  }
  return out;
}
