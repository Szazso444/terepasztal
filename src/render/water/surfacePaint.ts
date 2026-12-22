import { hash2 } from '../../engine/rng';
import { value } from './noise';

/**
 * The top of the open water, painted once as a square of numbers that repeats both ways. It lies on
 * the ground plane with the wind blowing down it, so what is long across the wind is long across
 * the picture. surface.ts moves its channels at their own speeds.
 *
 * r: the slope of the swells, 0.5 level, above it lit
 * g: the broad patches of the gusts, 0.5 in the middle
 * b: the bright crests of the wind's ripples, single dashes in loose groups
 * a: the small waves everywhere between them, 0.5 level
 */
export const SURFACE_SIZE = 1024;

const TAU = Math.PI * 2;
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const byte = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255));

/**
 * The slope along the wind of a sea of many waves, each of its own length, heading and phase, on a
 * `n` x `n` square: waves in groups, no two crests alike. Each is `from` to `to` waves down the
 * square and off the wind by a share `off` of that at most.
 */
function sea(n: number, count: number, from: number, to: number, off: number, seed: number) {
  const out = new Float32Array(n * n);
  let power = 0;
  for (let k = 0; k < count; k++) {
    const down = Math.round(from + (to - from) * ((k + 0.5) / count)),
      reach = Math.max(1, Math.round(down * off)),
      across = Math.round((hash2(k, 1, seed) + hash2(k, 2, seed) - 1) * reach),
      phase = hash2(k, 3, seed) * TAU,
      size = Math.sqrt(from / down) * (0.6 + 0.8 * hash2(k, 4, seed));
    power += (size * size) / 2;
    // sin(a + b) from tables of the two
    const sx = new Float32Array(n),
      cx = new Float32Array(n);
    for (let x = 0; x < n; x++) {
      sx[x] = Math.sin((across * x * TAU) / n + phase) * size;
      cx[x] = Math.cos((across * x * TAU) / n + phase) * size;
    }
    for (let y = 0; y < n; y++) {
      const s = Math.sin((down * y * TAU) / n),
        c = Math.cos((down * y * TAU) / n);
      for (let x = 0, o = y * n; x < n; x++, o++) out[o] += sx[x] * c + cx[x] * s;
    }
  }
  const even = 1 / Math.sqrt(power);
  for (let k = 0; k < out.length; k++) out[k] *= even;
  return out;
}

export function surfacePixels(): Uint8Array {
  const n = SURFACE_SIZE,
    m = n / 2,
    pixels = new Uint8Array(n * n * 4),
    swell = sea(m, 30, 8, 30, 0.8, 401),
    small = sea(m, 38, 40, 124, 1.1, 409);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const o = (y * n + x) * 4,
        k = (y >> 1) * m + (x >> 1),
        u = x / n,
        v = y / n;
      pixels[o] = byte(0.5 + 0.2 * swell[k]);
      pixels[o + 1] = byte(
        0.5 + 1.1 * (0.65 * value(u, v, 3, 421, 5) + 0.35 * value(u, v, 8, 423, 12) - 0.5),
      );
      pixels[o + 3] = byte(0.5 + 0.2 * small[k]);
    }
  // the dashes: thin and tapered, in loose drifts of their own lengths with empty water between
  for (let k = 0; k < 9000; k++) {
    const x = hash2(k, 1, 431) * n,
      y = hash2(k, 2, 431) * n,
      group = value(x / n, y / n, 7, 433, 13) * 0.68 + value(x / n, y / n, 23, 435, 41) * 0.32,
      strong = smooth((group - 0.57) / 0.2);
    if (hash2(k, 3, 431) >= strong) continue;
    // a drift has long dashes or short ones
    const drift = value(x / n, y / n, 5, 437, 8),
      long = 1.4 + (2 + 7 * drift) * hash2(k, 4, 431) ** 1.7,
      bright = (0.16 + 0.84 * hash2(k, 5, 431) ** 2.4) * (0.4 + 0.6 * strong),
      thick = 0.45 + 0.55 * bright,
      bend = 0.14 * (hash2(k, 6, 431) - 0.4),
      slant = 0.34 * (hash2(k, 7, 431) - 0.5);
    for (let j = Math.floor(-3 - long * 0.3); j <= 3 + long * 0.3; j++)
      for (let i = Math.floor(-long); i <= long; i++) {
        const t = i / long,
          at = slant * i - bend * long * (1 - t * t) * 0.8,
          half = thick * Math.sqrt(Math.max(0, 1 - t * t)),
          a = smooth((half + 0.6 - Math.abs(j - at)) / 1.1) * bright;
        if (a <= 0) continue;
        const o = (((Math.round(y) + j + n) % n) * n + ((Math.round(x) + i + n) % n)) * 4 + 2;
        pixels[o] = Math.max(pixels[o], byte(a));
      }
  }
  return pixels;
}
