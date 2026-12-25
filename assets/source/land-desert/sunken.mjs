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
  png = new PNG({ width: CELL * 3, height: CELL * 3 });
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
        b = (y * png.width + (to % 3) * CELL + x) * 4;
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
/** A low heap of blown sand with litter and a few stones: what lies at a plant's foot. */
function heap(cx, cy, wide, high, k) {
  const at = (x, y) => ((cy + y) * png.width + cx + x) * 4,
    rnd = (n) => {
      const v = Math.sin(n * 71.3 + k * 19.7) * 43758.5;
      return v - Math.floor(v);
    },
    put = (x, y, c, a) => {
      const i = at(Math.round(x), Math.round(y)),
        had = png.data[i + 3] / 255,
        all = a + had * (1 - a);
      if (all <= 0) return;
      for (let q = 0; q < 3; q++)
        png.data[i + q] = Math.round((c[q] * a + png.data[i + q] * had * (1 - a)) / all);
      png.data[i + 3] = Math.round(255 * all);
    };
  for (let y = -high * 1.2; y <= high * 1.2; y++)
    for (let x = -wide; x <= wide; x++) {
      const u = x / wide,
        // longer to the lee, its rim torn along the wind
        v = (y - 5 * u) / (high * (1 + 0.16 * wave(x, k))),
        r = Math.hypot(u < 0 ? u * 1.12 : u, v);
      if (r >= 1) continue;
      const up = Math.cos((r * Math.PI) / 2),
        side = -u * 0.8 - v * 0.55 + 0.1 * Math.sin(y * 0.9 + x * 0.12 + 2 * wave(x, k + 1)),
        c =
          side > 0
            ? mix([232, 194, 130], [253, 226, 168], unit(side * 1.5) * up + 0.1)
            : mix([228, 188, 126], [188, 134, 84], unit(-side * 1.7) * (0.35 + 0.65 * up));
      put(x, y, c, unit((1 - r) * 3.6));
    }
  // litter: short dry blades and twigs lying about
  for (let n = 0; n < 46; n++) {
    const a = rnd(n) * 6.28,
      d = 0.25 + 0.7 * Math.sqrt(rnd(n + 60)),
      x = Math.cos(a) * d * wide,
      y = Math.sin(a) * d * high + 4,
      turn = rnd(n + 120) * 3.1,
      long = 5 + 9 * rnd(n + 180),
      c = [
        [150, 112, 66],
        [120, 84, 54],
        [204, 172, 104],
      ][Math.floor(rnd(n + 240) * 3)];
    for (let t = 0; t < long; t += 0.5)
      for (const w of [0, 1])
        put(x + Math.cos(turn) * t, y + Math.sin(turn) * t * 0.5 + w, c, 0.62);
  }
  // stones, each with a lit top and a dark foot
  for (let n = 0; n < 6; n++) {
    const a = 0.2 + rnd(n + 300) * 3.4,
      x = Math.cos(a) * wide * (0.45 + 0.4 * rnd(n + 310)),
      y = Math.sin(a) * high * (0.45 + 0.4 * rnd(n + 320)) + 3,
      r = 4 + 6 * rnd(n + 330) ** 2;
    for (let v = -r; v <= r; v++)
      for (let u = -r * 1.5; u <= r * 1.5; u++) {
        const e = (u / (r * 1.5)) ** 2 + (v / (r * 0.8)) ** 2;
        if (((u - 2) / (r * 1.5)) ** 2 + ((v - 2.4) / (r * 0.8)) ** 2 <= 1 && e > 1)
          put(x + u, y + v, [104, 70, 46], 0.5);
        if (e <= 1)
          put(x + u, y + v, v < -r * 0.12 - u * 0.12 ? [226, 190, 142] : [150, 108, 76], 1);
      }
  }
}
heap(170, 852, 132, 44, 0.6);
heap(511, 852, 132, 40, 2.2);
heap(852, 852, 130, 46, 3.9);
writeFileSync(new URL('sunken.png', import.meta.url), PNG.sync.write(png));
