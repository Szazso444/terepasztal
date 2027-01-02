#!/usr/bin/env node
/**
 * Cuts a biome's own things (its plants, stones, what people left there) out of painted sheets and
 * packs them into the atlas group `land_<biome>` (`public/assets/land_<biome>.{png,json}`). One
 * folder per biome holds its sheets and says what is on them:
 *
 *   assets/source/land-<biome>/pieces.json
 *     { "sheets": [{ "file": "a1.png", "cells": 4,
 *                    "pieces": [["skull", 9, 0.24, "small"], ["windpump", 34, 0.05, "tall"]] }] }
 *
 * A piece is its id, its width in world px (whole quarters), how far above its lowest point the middle of its footing
 * lies (a share of the width), and its kind: `small` (its contact shadow is in the picture), `tall`
 * (it throws a shadow, `_shade`), `trunk` (tall, standing on the foot of its trunk), `tree` (the same without a
 * shadow: it has a pool of shade, src/render/land/under.ts) or `part` (no
 * shadow, held by its middle: a wheel, a bird in the air). A piece of null leaves a cell out. A fifth
 * value `[x0, y0, x1, y1]` takes only that part of the cell (shares of it); four more numbers
 * leave a part of that out again. A sheet's `ease` (0 to 1) takes that much of the dark contour off its pieces;
 * its `root` cuts their feet to blades that many texels high; its
 * `sunk` (`{ of, below, tone }`) names those that are there a second time as `sunk_<id>`, half under the turf;
 * its `bent` (`{ <id>: { of, lean, wide, high, drop, turf } }`) makes other rocks of its pieces. Sheets are `cells` x
 * `cells`, row by row, on a flat backdrop, as tools/isle-sprites.mjs takes them; the loose specks a
 * painted sheet has between its pieces are left out.
 *
 *   node tools/land-sprites.mjs <biome>            # writes the atlas
 *   node tools/land-sprites.mjs <biome> --check    # exits 1 if the shipped atlas differs
 *
 * Then: a line `{ name: 'land_<biome>', generate: emptyAtlas }` in src/art/index.ts, and the pieces
 * by `land_<biome>/<id>` in src/render/land/places/<biome>.ts. The season comes over a picture by
 * its name (PLANTS, src/render/seasonCoat.ts).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { packFrames } from './illustrated-sprites.mjs';
import { cell } from './interface-icons.mjs';
import { isMain } from './is-main.mjs';
import { finishSheet, RESOLUTION } from './isle-sprites.mjs';

const KINDS = ['small', 'tall', 'trunk', 'tree', 'part'];

/** The frame without its clear margin but for a texel: what is clear is drawn and paid for all the same. */
export function snug(f) {
  const { width: w, height: h, data } = f.png;
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3]) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  if (x1 < 0) return f;
  const png = new PNG({ width: x1 - x0 + 3, height: y1 - y0 + 3 });
  png.data.fill(0);
  PNG.bitblt(f.png, png, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 1, 1);
  return { ...f, png, ax: f.ax - x0 + 1, ay: f.ay - y0 + 1 };
}
/** Fewer texels than this that hang together, and the alpha a texel counts from: a speck. */
const SPECK = 70,
  SPECK_ALPHA = 40;

/** The sheet without its specks: loose crumbs of paint between and round the pieces. */
export function withoutSpecks(png) {
  const { width: w, height: h, data } = png,
    seen = new Uint8Array(w * h),
    out = new PNG({ width: w, height: h });
  data.copy(out.data);
  const stack = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s]) continue;
    seen[s] = 1;
    if (data[s * 4 + 3] < SPECK_ALPHA) {
      out.data[s * 4 + 3] = 0;
      continue;
    }
    const part = [s];
    stack.push(s);
    while (stack.length) {
      const p = stack.pop(),
        x = p % w;
      for (const n of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
        if (n >= 0 && n < w * h && !seen[n] && data[n * 4 + 3] >= SPECK_ALPHA) {
          seen[n] = 1;
          stack.push(n);
          part.push(n);
        }
    }
    if (part.length < SPECK) for (const p of part) out.data[p * 4 + 3] = 0;
  }
  return out;
}

/** The part [x0, y0, x1, y1] (shares of a cell) of cell `i` without [a0, b0, a1, b1], the rest of it cleared. */
function trim(png, cells, i, [x0, y0, x1, y1, a0 = 2, b0 = 2, a1 = 2, b1 = 2]) {
  const side = png.width / cells,
    left = (i % cells) * side,
    top = Math.floor(i / cells) * side;
  for (let y = Math.ceil(top); y < top + side; y++)
    for (let x = Math.ceil(left); x < left + side; x++) {
      const u = (x - left) / side,
        v = (y - top) / side;
      if (u < x0 || u >= x1 || v < y0 || v >= y1 || (u >= a0 && u < a1 && v >= b0 && v < b1))
        png.data[(y * png.width + x) * 4 + 3] = 0;
    }
}

/** How far in from its outline a picture's dark contour reaches, and how dark a texel of it is at most. */
const CONTOUR = 3,
  INK = 105;
/**
 * The frame with its outer contour eased by `share` (0 to 1): the ink along the outline takes the colour
 * of what lies a little further in, so a rock stands in the grass and is not cut out of it.
 */
export function eased(f, share) {
  const { width: w, height: h, data } = f.png,
    from = Buffer.from(data),
    alpha = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : from[(y * w + x) * 4 + 3]),
    luma = (k) => 0.3 * from[k] + 0.59 * from[k + 1] + 0.11 * from[k + 2];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (!from[k + 3] || luma(k) >= INK) continue;
      // the way in: away from the clear texels about
      let near = 0,
        dx = 0,
        dy = 0;
      for (let q = -CONTOUR; q <= CONTOUR; q++)
        for (let p = -CONTOUR; p <= CONTOUR; p++)
          if (alpha(x + p, y + q) < 128) {
            near++;
            dx -= p;
            dy -= q;
          }
      const l = Math.hypot(dx, dy);
      if (!near || !l) continue;
      const sum = [0, 0, 0];
      let n = 0;
      for (let d = 4; d <= 9; d++) {
        const u = Math.round(x + (dx / l) * d),
          v = Math.round(y + (dy / l) * d);
        if (alpha(u, v) < 200) continue;
        for (let c = 0; c < 3; c++) sum[c] += from[(v * w + u) * 4 + c];
        n++;
      }
      if (!n) continue;
      const k2 = share * (1 - luma(k) / INK) ** 0.4;
      for (let c = 0; c < 3; c++)
        data[k + c] = Math.round(from[k + c] + ((sum[c] / n) * 0.8 - from[k + c]) * k2);
    }
  return f;
}

/**
 * The frame `key` as a stone half under the turf: its foot is gone, along a line of blades that stand up
 * before it, and its colour is multiplied by `tone`. `below` is how much of its height stays.
 */
export function sunk(f, key, below, tone) {
  const { width: w, height: h } = f.png,
    png = new PNG({ width: w, height: h });
  f.png.data.copy(png.data);
  let x0 = w,
    x1 = 0,
    y1 = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (png.data[(y * w + x) * 4 + 3] > 40) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  const line = Math.round(y1 * below),
    middle = (x0 + x1) / 2,
    half = Math.max(1, (x1 - x0) / 2);
  for (let x = 0; x < w; x++) {
    // blades some six texels wide, each a point, and the line rises to both ends of the stone
    const blade = Math.abs(((((x * 0.83 + 3 * Math.sin(x * 0.31)) % 7) + 7) % 7) - 3.5) / 3.5,
      till = line - blade * (7 + 4 * Math.sin(x * 0.17)) - 9 * ((x - middle) / half) ** 2;
    for (let y = 0; y < h; y++) {
      const k = (y * w + x) * 4;
      if (y > till) png.data[k + 3] = 0;
      for (let c = 0; c < 3; c++) png.data[k + c] = Math.round(png.data[k + c] * tone[c]);
    }
  }
  return { key, png, ax: f.ax, ay: Math.min(f.ay, line - 4) };
}

/** The grass that hangs over a rock's top edge: in shade, its own and lit. */
const TURF = [
  [104, 114, 50],
  [134, 142, 62],
  [156, 160, 74],
  [178, 178, 90],
];
/**
 * Turf over the top edge of a picture, about `depth` texels: a sod, and over it single blades that hang
 * down in tufts of unequal length, each narrowing to its point, and their shade on the rock.
 */
function overhung({ width: w, height: h, data }, depth) {
  const roll = (n) => {
      const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return v - Math.floor(v);
    },
    top = Array.from({ length: w }, (_, x) => {
      let y = 0;
      while (y < h && data[(y * w + x) * 4 + 3] < 128) y++;
      return y;
    }),
    over = new Float32Array(w * h),
    tuft = (x) =>
      Math.max(0, Math.sin(x * 0.043) + 0.7 * Math.sin(x * 0.107 + 2) + 0.4 * Math.sin(x * 0.23)),
    lay = (x, y, tone, light) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const k = (y * w + x) * 4;
      if (data[k + 3] < 40) return;
      over[y * w + x] = 1;
      for (let c = 0; c < 3; c++) data[k + c] = Math.min(255, Math.round(TURF[tone][c] * light));
    },
    from = Buffer.from(data);
  for (let x = 0; x < w; x++) {
    if (top[x] > h * 0.72) continue;
    const sod = depth * (0.3 + 0.16 * tuft(x));
    for (let d = 0; d < sod; d++)
      lay(x, top[x] + d, 1, 1.05 - 0.25 * (d / sod) + 0.1 * (roll(x * 3 + d) - 0.5));
  }
  for (let n = 0; n < w / 2.2; n++) {
    const x0 = Math.floor(roll(n) * w),
      much = tuft(x0);
    if (top[x0] > h * 0.72) continue;
    const long = depth * (0.35 + 0.45 * roll(n + 500) + 0.5 * much * roll(n + 900)),
      wide = 2.6 + 2.2 * roll(n + 1300),
      lean = (roll(n + 1500) - 0.5) * 0.7,
      tone = Math.floor(3.99 * roll(n + 1700) ** 1.3),
      y0 = top[x0] - 1;
    for (let d = 0; d < long; d++) {
      const t = d / long,
        half = wide * (1 - t) ** 0.8;
      for (let x = Math.ceil(x0 + lean * d - half); x <= x0 + lean * d + half; x++)
        lay(x, y0 + d, tone, 1.08 - 0.22 * t);
    }
  }
  // the shade under it
  for (let x = 0; x < w; x++)
    for (let y = h - 1; y > 0; y--) {
      const k = y * w + x;
      if (over[k] || from[k * 4 + 3] < 40) continue;
      let near = 0;
      for (let d = 1; d <= 6 && y - d >= 0; d++)
        if (over[k - d * w]) near = Math.max(near, 1 - d / 7);
      if (near)
        for (let c = 0; c < 3; c++)
          data[k * 4 + c] = Math.round(data[k * 4 + c] * (1 - 0.42 * near));
    }
}

/**
 * The frame `key` as another rock: `wide` and `high` times its size, and its columns lean `lean` to the
 * right for every texel up. It falls `drop` texels for every one to the right, its columns upright, as the
 * step does whose face it is. It stands on the same foot. With `turf` the ground above hangs over its
 * top edge in blades, about that many texels.
 */
export function bent(f, key, { lean = 0, wide = 1, high = 1, drop = 0, turf = 0 }) {
  const { width: w, height: h, data } = f.png,
    fall = Math.abs(drop) * w * wide * 0.5,
    foot = f.ay * high + fall,
    H = Math.ceil(h * high + 2 * fall),
    left = Math.ceil(Math.max(0, -lean * foot, lean * (H - foot))),
    W = Math.ceil(w * wide + Math.abs(lean) * H) + 2,
    png = new PNG({ width: W, height: H });
  png.data.fill(0);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5 - left - lean * (foot - y)) / wide - 0.5,
        v = (y + 0.5 - fall - drop * (x - left - f.ax * wide)) / high - 0.5,
        i = Math.floor(u),
        j = Math.floor(v),
        sum = [0, 0, 0, 0];
      for (let q = 0; q < 4; q++) {
        const a = i + (q & 1),
          b = j + (q >> 1);
        if (a < 0 || b < 0 || a >= w || b >= h) continue;
        const k = (b * w + a) * 4,
          much = (q & 1 ? u - i : 1 - u + i) * (q >> 1 ? v - j : 1 - v + j) * data[k + 3];
        for (let c = 0; c < 3; c++) sum[c] += data[k + c] * much;
        sum[3] += much;
      }
      if (sum[3] < 1) continue;
      const k = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) png.data[k + c] = Math.round(sum[c] / sum[3]);
      png.data[k + 3] = Math.round(sum[3]);
    }
  if (turf) overhung(png, turf);
  return { ...f, key, png, ax: f.ax * wide + left, ay: foot };
}

/** The frame with its foot cut to blades up to `depth` texels high, which the ground's turf shows through. */
export function rooted(f, depth) {
  const { width: w, height: h, data } = f.png,
    foot = Array.from({ length: w }, (_, x) => {
      let y = h - 1;
      while (y >= 0 && data[(y * w + x) * 4 + 3] < 128) y--;
      return y;
    });
  for (let x = 0; x < w; x++) {
    if (foot[x] < h * 0.5) continue;
    const blade = 1 - Math.abs(((((x * 0.9 + 3 * Math.sin(x * 0.23)) % 8) + 8) % 8) - 4) / 4,
      high = depth * blade * (0.55 + 0.45 * Math.sin(x * 0.11 + 1));
    for (let y = Math.ceil(foot[x] - high); y < h; y++)
      if (y > foot[x] - high) data[(y * w + x) * 4 + 3] = 0;
  }
  return f;
}

/** The finished frames of one sheet of a biome. */
function framesOf(path, cells, pieces, group, biome) {
  const png = withoutSpecks(PNG.sync.read(readFileSync(path)));
  return pieces.flatMap((piece, i) => {
    if (!piece) return [];
    const [id, width, foot, kind, part] = piece;
    if (!KINDS.includes(kind)) throw Error(`${biome}/${id}: no kind '${kind}'`);
    const from = part ? new PNG({ width: png.width, height: png.height }) : png;
    if (part) {
      png.data.copy(from.data);
      trim(from, cells, i, part);
    }
    // finishSheet reads the cell of a piece's place in the list
    const held = kind === 'part',
      as = held ? 'tall' : kind === 'tree' ? 'trunk' : kind,
      list = [{ id, width, foot: held ? 0.2 : foot, kind: as }],
      frames = finishSheet(cell(from, cells, cells, i), 1, list, group);
    if (kind === 'tree') return [frames[0]];
    return held
      ? [{ ...frames[0], ax: frames[0].png.width / 2, ay: frames[0].png.height / 2 }]
      : frames;
  });
}

/** Bands a picture is cut out in, and the share of its frame that has to go for it to be worth it. */
const BANDS = 7,
  WORTH = 0.12;
/** How far the paint reaches left and right in each band, shares of the width; null for a full frame. */
export function cutOf({ width: w, height: h, data }) {
  const ends = [];
  let area = 0;
  for (let j = 0; j < BANDS; j++) {
    let x0 = w,
      x1 = 0;
    // a row more on each side: the texels between two bands are read by both
    for (
      let y = Math.max(0, Math.floor((j * h) / BANDS) - 1);
      y < Math.min(h, ((j + 1) * h) / BANDS + 1);
      y++
    )
      for (let x = 0; x < w; x++)
        if (data[(y * w + x) * 4 + 3]) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x + 1);
        }
    if (x1 <= x0) x0 = x1 = w >> 1;
    ends.push([Math.max(0, x0 - 1), Math.min(w, x1 + 1)]);
  }
  for (let j = 0; j < BANDS; j++) {
    const at = (k, q) =>
      Math[q ? 'max' : 'min'](ends[Math.max(0, k - 1)][q], ends[Math.min(BANDS - 1, k)][q]);
    area += (at(j, 1) - at(j, 0) + at(j + 1, 1) - at(j + 1, 0)) / 2 / w / BANDS;
  }
  if (1 - area < WORTH) return null;
  return ends
    .flat()
    .map((x, q) => (q % 2 ? Math.ceil((x / w) * 1e4) : Math.floor((x / w) * 1e4)) / 1e4);
}

/** The biomes that have a folder of their own. */
export const biomes = (source = 'assets/source') =>
  readdirSync(source)
    .filter((d) => d.startsWith('land-') && existsSync(join(source, d, 'pieces.json')))
    .map((d) => d.slice(5));

/** Builds one biome's atlas; writes it unless `check` is set. */
export function run(
  biome,
  { source = 'assets/source', assets = 'public/assets', check = false } = {},
) {
  const dir = join(source, `land-${biome}`),
    group = `land_${biome}`,
    { sheets } = JSON.parse(readFileSync(join(dir, 'pieces.json'), 'utf8'));
  const items = sheets.flatMap(({ file, cells, pieces, ease, root, sunk: half, bent: turned }) => {
    const frames = framesOf(join(dir, file), cells, pieces, group, biome);
    return [
      ...frames,
      ...(half?.of ?? []).map((id) =>
        sunk(
          frames.find((f) => f.key === `${group}/${id}`),
          `${group}/sunk_${id}`,
          half.below,
          half.tone,
        ),
      ),
      ...Object.entries(turned ?? {}).map(([key, { of, ...how }]) =>
        bent(
          frames.find((f) => f.key === `${group}/${of}`),
          `${group}/${key}`,
          how,
        ),
      ),
    ].map((f) => {
      const e = ease ? eased(f, ease) : f;
      return snug(root ? rooted(e, root) : e);
    });
  });
  const { sheet, frames } = packFrames(items, 2048);
  for (const { key, png } of items) {
    const cut = cutOf(png);
    if (cut) frames[key].cut = cut;
  }
  const text = JSON.stringify({ resolution: RESOLUTION, frames }, null, 2) + '\n',
    png = join(assets, `${group}.png`),
    json = join(assets, `${group}.json`);
  if (check) {
    const shipped = existsSync(png) && PNG.sync.read(readFileSync(png));
    return {
      items,
      same:
        !!shipped &&
        shipped.width === sheet.width &&
        Buffer.compare(shipped.data, sheet.data) === 0 &&
        readFileSync(json, 'utf8').replaceAll('\r\n', '\n') === text,
    };
  }
  writeFileSync(png, PNG.sync.write(sheet));
  writeFileSync(json, text);
  return { items, same: false };
}

if (isMain(import.meta.url)) {
  const [biome] = process.argv.slice(2).filter((a) => !a.startsWith('--')),
    check = process.argv.includes('--check');
  if (!biome) {
    console.log('which biome? it needs assets/source/land-<biome>/pieces.json');
    process.exit(1);
  }
  const { same, items } = run(biome, { check });
  console.log(
    `land_${biome}: ${items.length} frames${check ? (same ? ', up to date' : ', differs') : ''}`,
  );
  process.exit(check && !same ? 1 : 0);
}
