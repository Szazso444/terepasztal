import { hash2 } from '../../engine/rng';

/**
 * The noise the water's parts share: a square of bytes that repeats both ways. r and g are soft
 * clouds of two seeds, four sizes over each other; b is the web between bubbles, 1 on a wall and 0
 * in the middle of a bubble; a is a fine grain.
 */
export const NOISE_SIZE = 256;
/** Bubbles along a side. */
export const BUBBLES = 16;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const wrap = (k: number, n: number) => ((k % n) + n) % n;

/** Value noise with `cells` cells a side (`rows` down) that wraps, at (u, v) in 0..1. */
export function value(u: number, v: number, cells: number, seed: number, rows = cells) {
  const x = u * cells,
    y = v * rows,
    ix = Math.floor(x),
    iy = Math.floor(y),
    a = smooth(x - ix),
    b = smooth(y - iy),
    at = (i: number, j: number) => hash2(wrap(i, cells), wrap(j, rows), seed);
  return (
    (at(ix, iy) * (1 - a) + at(ix + 1, iy) * a) * (1 - b) +
    (at(ix, iy + 1) * (1 - a) + at(ix + 1, iy + 1) * a) * b
  );
}
function clouds(u: number, v: number, seed: number) {
  let sum = 0,
    size = 0.5;
  for (let o = 0; o < 4; o++) {
    sum += size * value(u, v, 5 * 2 ** o + (o & 1), seed + o);
    size /= 2;
  }
  // value noise keeps near its middle: stretched to use the bytes
  return Math.max(0, Math.min(1, (sum / 0.9375 - 0.5) * 1.7 + 0.5));
}
function web(u: number, v: number) {
  const x = u * BUBBLES,
    y = v * BUBBLES,
    ix = Math.floor(x),
    iy = Math.floor(y);
  let a = 9,
    b = 9;
  for (let j = iy - 1; j <= iy + 1; j++)
    for (let i = ix - 1; i <= ix + 1; i++) {
      const ki = wrap(i, BUBBLES),
        kj = wrap(j, BUBBLES),
        d = Math.hypot(
          i + 0.1 + 0.8 * hash2(ki, kj, 71) - x,
          j + 0.1 + 0.8 * hash2(ki, kj, 73) - y,
        );
      if (d < a) {
        b = a;
        a = d;
      } else if (d < b) b = d;
    }
  return 1 - Math.min(1, (b - a) / 0.75);
}

export function noisePixels(): Uint8Array {
  const n = NOISE_SIZE,
    out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n,
        v = (y + 0.5) / n,
        o = (y * n + x) * 4;
      out[o] = Math.round(clouds(u, v, 11) * 255);
      out[o + 1] = Math.round(clouds(u, v, 31) * 255);
      out[o + 2] = Math.round(web(u, v) * 255);
      out[o + 3] = Math.round((0.6 * value(u, v, 64, 51) + 0.4 * value(u, v, 128, 53)) * 255);
    }
  return out;
}
