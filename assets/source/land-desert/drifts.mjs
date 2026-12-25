// Draws drifts.png: two heaps of blown sand that lie against what is half under it (a ruin's foot),
// in the colours of the desert's ground (src/render/land/desert.ts), each with a lit side, a crisp
// crest and a side in warm shade. Two cells of two rows are used.
//
//   node assets/source/land-desert/drifts.mjs
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const CELL = 320,
  png = new PNG({ width: CELL * 2, height: CELL * 2 }),
  FLAT = [234, 197, 134],
  LIT = [251, 222, 160],
  CREST = [255, 240, 196],
  SHADE = [206, 153, 97],
  DEEP = [182, 126, 76];
const unit = (t) => Math.max(0, Math.min(1, t)),
  mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * unit(t)),
  wave = (x, k) => Math.sin(x * 0.043 + k) * 0.6 + Math.sin(x * 0.101 + k * 2.3) * 0.4;

function heap(cx, cy, wide, high, deep, k) {
  for (let y = -CELL / 2; y < CELL / 2; y++)
    for (let x = -CELL / 2; x < CELL / 2; x++) {
      const u = x / wide;
      if (Math.abs(u) >= 1) continue;
      // the outline: a back that rises slowly from the left and falls quicker to the right
      const lean = u < 0.18 ? (u + 1) / 1.18 : (1 - u) / 0.82,
        up = high * lean * lean * (3 - 2 * lean) + wave(x, k) * 2.2 * lean,
        down = deep * Math.sqrt(1 - u * u) * (0.82 + 0.18 * wave(x, k + 1)) + 1;
      if (y < -up || y > down) continue;
      // the crest runs from the top of the heap down to its near foot
      const v = (y + up) / (up + down),
        crest = 0.18 + 0.34 * v * v + 0.05 * Math.sin(v * 5 + k),
        d = u - crest,
        ripple = 0.5 + 0.5 * Math.sin(y * 0.62 + x * 0.21 + 2.4 * wave(x, k + 2)),
        c =
          d < 0
            ? d > -0.025
              ? CREST
              : mix(mix(FLAT, LIT, 0.35 + lean * 0.9 + d * 0.3), FLAT, v * v * 1.1 + ripple * 0.13)
            : mix(mix(SHADE, DEEP, (1 - v) * 1.1 - d * 1.3), FLAT, v * v * v + d * 0.5),
        // its foot runs out in the ground without a line
        foot = unit((down - y) / (deep * 0.3)),
        side = unit((1 - Math.abs(u)) / 0.12);
      const i = ((cy + y) * png.width + cx + x) * 4;
      for (let q = 0; q < 3; q++) png.data[i + q] = Math.round(c[q]);
      png.data[i + 3] = Math.round(255 * Math.min(1, foot * 1.15) * Math.min(1, side * 1.2));
    }
}
heap(CELL / 2, CELL / 2 + 30, 128, 62, 34, 0.7);
heap(CELL * 1.5, CELL / 2 + 30, 128, 34, 26, 2.9);
writeFileSync(new URL('drifts.png', import.meta.url), PNG.sync.write(png));
