// Draws drifts.png: two heaps of blown sand that lie against what is half under it (a ruin's foot),
// in the colours of the desert's ground (src/render/land/desert.ts), each with a lit side, a crisp
// crest and a side in warm shade; and two patches of trodden ground, with the prints of feet and
// hooves, for the places where people and animals stand.
//
//   node assets/source/land-desert/drifts.mjs
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const CELL = 320,
  png = new PNG({ width: CELL * 2, height: CELL * 2 }),
  FLAT = [224, 184, 122],
  LIT = [246, 214, 152],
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
        up = high * Math.sin((lean * Math.PI) / 2) ** 1.35 + wave(x, k) * 3 * lean,
        down = deep * Math.sqrt(1 - u * u) * (0.82 + 0.18 * wave(x, k + 1)) + 1;
      if (y < -up || y > down) continue;
      // the crest runs from the top of the heap down to its near foot
      const v = (y + up) / (up + down),
        crest = 0.18 - 0.3 * Math.sin(v * 2.6) + 0.62 * v * v,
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
heap(CELL / 2, CELL / 2 + 30, 128, 46, 34, 0.7);
heap(CELL * 1.5, CELL / 2 + 30, 128, 24, 24, 2.9);
/** Trodden ground: darker packed sand with a torn rim, tracks of prints across it. */
function trodden(cx, cy, wide, deep, k) {
  const at = (x, y) => ((cy + y) * png.width + cx + x) * 4,
    rnd = (n) => {
      const v = Math.sin(n * 91.7 + k * 37.3) * 43758.5;
      return v - Math.floor(v);
    };
  // the rim is made of strokes that lie along the wind, so it breaks up as the ground's edges do
  for (let n = 0; n < 300; n++) {
    const a = rnd(n) * 6.283,
      d = Math.sqrt(rnd(n + 500)) * 0.86,
      sx = Math.cos(a) * d * wide,
      sy = Math.sin(a) * d * deep,
      rx = 9 + 20 * rnd(n + 1000),
      ry = 3 + 4 * rnd(n + 1500),
      c = mix([216, 172, 112], [200, 152, 95], rnd(n + 2000)),
      cover = d > 0.7 ? 0.32 : 0.4;
    for (let y = Math.floor(sy - ry); y <= sy + ry; y++)
      for (let x = Math.floor(sx - rx); x <= sx + rx; x++) {
        if (((x - sx) / rx) ** 2 + ((y - sy + (x - sx) * 0.16) / ry) ** 2 > 1) continue;
        if (Math.abs(x) >= CELL / 2 - 2 || Math.abs(y) >= CELL / 2 - 2) continue;
        const i = at(x, y),
          had = png.data[i + 3] / 255,
          all = cover + had * (1 - cover);
        for (let q = 0; q < 3; q++)
          png.data[i + q] = (c[q] * cover + png.data[i + q] * had * (1 - cover)) / all;
        png.data[i + 3] = Math.round(255 * all);
      }
  }
  // the prints: a dark hollow with a lit lip, in lines that cross
  for (let line = 0; line < 5; line++) {
    const turn = rnd(line + 3000) * 3.14,
      off = (rnd(line + 3100) - 0.5) * 1.1;
    for (let n = -9; n <= 9; n++) {
      const u = n / 9.5,
        x0 = (Math.cos(turn) * u - Math.sin(turn) * off) * wide,
        y0 = (Math.sin(turn) * u + Math.cos(turn) * off) * deep + (n % 2) * 3;
      if ((x0 / wide) ** 2 + (y0 / deep) ** 2 > 0.75) continue;
      for (let y = -4; y <= 4; y++)
        for (let x = -5; x <= 5; x++) {
          const e = (x / 3.1) ** 2 + (y / 1.9) ** 2,
            lip = ((x - 1.2) / 3.2) ** 2 + ((y - 1.2) / 2) ** 2;
          if (e > 1 && lip > 1) continue;
          const i = at(Math.round(x0) + x, Math.round(y0) + y);
          if (png.data[i + 3] < 90) continue;
          const c = e <= 1 ? [166, 116, 72] : [246, 214, 154];
          for (let q = 0; q < 3; q++) png.data[i + q] += (c[q] - png.data[i + q]) * 0.42;
        }
    }
  }
}
trodden(CELL / 2, CELL * 1.5, 138, 70, 1.3);
trodden(CELL * 1.5, CELL * 1.5, 138, 66, 4.1);
writeFileSync(new URL('drifts.png', import.meta.url), PNG.sync.write(png));
