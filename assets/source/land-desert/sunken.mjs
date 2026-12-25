// Makes sunken.png out of places-a1.png: the ruins (columns, arch) half under sand, their feet gone
// in a broken line, so they stand in the ground whatever its colour is; and two patches of trodden
// ground with the prints of feet and hooves, dark and thin, for the places where people stand.
//
//   node assets/source/land-desert/sunken.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';
import { PNG } from 'pngjs';

const CELL = 341,
  from = PNG.sync.read(readFileSync(new URL('places-a1.png', import.meta.url))),
  png = new PNG({ width: CELL * 2, height: CELL * 2 });
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t),
  unit = (t) => Math.max(0, Math.min(1, t)),
  wave = (x, k) =>
    Math.sin(x * 0.031 + k) * 0.5 +
    Math.sin(x * 0.083 + k * 2.3) * 0.3 +
    Math.sin(x * 0.17 + k) * 0.12;

/** Cell (i, j) of the painted sheet into cell `to`, sunk by `least` to `most` px. */
function sunken(i, j, to, least, most, k) {
  const x0 = Math.round((i * from.width) / 3),
    y0 = Math.round((j * from.height) / 3),
    foot = new Array(CELL).fill(-1);
  const alpha = (x, y) => from.data[((y0 + y) * from.width + x0 + x) * 4 + 3];
  for (let x = 0; x < CELL; x++)
    for (let y = CELL - 1; y >= 0 && foot[x] < 0; y--) {
      // a run of paint and not a loose speck
      let run = 0;
      while (run < 9 && y - run >= 0 && alpha(x, y - run) > 120) run++;
      if (run === 9) foot[x] = y;
    }
  // the ground's line: the lowest foot about, without steps
  const lows = foot.map((_, x) => Math.max(...foot.slice(Math.max(0, x - 22), x + 23)));
  for (let x = 0; x < CELL; x++) {
    let low = 0,
      n = 0;
    for (let d = -14; d <= 14; d++)
      if (lows[x + d] >= 0) {
        low += lows[x + d];
        n++;
      }
    if (!n) continue;
    low /= n;
    const line = low - least - (most - least) * (0.5 + 0.5 * wave(x, k));
    for (let y = 0; y < CELL; y++) {
      const a = ((y0 + y) * from.width + x0 + x) * 4,
        b = (y * png.width + (to % 2) * CELL + x) * 4;
      for (let q = 0; q < 3; q++) png.data[b + q] = from.data[a + q];
      png.data[b + 3] = Math.round(from.data[a + 3] * unit((line - y) / 7));
      // sand lies up against it: the last of the stone is paler
      const dust = 0.6 * unit(1 - (line - y) / 26);
      if (dust > 0)
        for (let q = 0; q < 3; q++)
          png.data[b + q] += ([238, 206, 150][q] - png.data[b + q]) * dust;
    }
  }
}
sunken(1, 1, 0, 6, 44, 0.4);
sunken(2, 1, 1, 14, 66, 2.1);

/** Trodden ground: darker packed sand with a torn rim, tracks of prints across it. */
function trodden(cx, cy, wide, deep, k) {
  const soft = new Float32Array(png.data.length),
    at = (x, y) => ((cy + y) * png.width + cx + x) * 4,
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
      c = mix([172, 122, 74], [140, 94, 56], rnd(n + 2000)),
      cover = d > 0.7 ? 0.07 : 0.1;
    for (let y = Math.floor(sy - ry); y <= sy + ry; y++)
      for (let x = Math.floor(sx - rx); x <= sx + rx; x++) {
        if (((x - sx) / rx) ** 2 + ((y - sy + (x - sx) * 0.16) / ry) ** 2 > 1) continue;
        if (Math.abs(x) >= CELL / 2 - 2 || Math.abs(y) >= CELL / 2 - 2) continue;
        const i = at(x, y),
          had = soft[i + 3] / 255,
          all = cover + had * (1 - cover);
        for (let q = 0; q < 3; q++)
          soft[i + q] = (c[q] * cover + soft[i + q] * had * (1 - cover)) / all;
        soft[i + 3] = 255 * all;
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
          if (soft[i + 3] < 20) continue;
          const c = e <= 1 ? [112, 74, 46] : [255, 234, 186];
          for (let q = 0; q < 3; q++) soft[i + q] = c[q];
          soft[i + 3] = Math.max(soft[i + 3], e <= 1 ? 105 : 80);
        }
    }
  }
  for (let i = 0; i < soft.length; i++)
    if (soft[i]) png.data[i] = Math.min(255, Math.round(soft[i]));
}
trodden(170, 511, 138, 70, 1.3);
trodden(511, 511, 138, 66, 4.1);
writeFileSync(new URL('sunken.png', import.meta.url), PNG.sync.write(png));
