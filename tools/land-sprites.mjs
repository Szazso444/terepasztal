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
 * leave a part of that out again. A sheet's `bent` (`{ <id>: { of, lean, wide, high, drop } }`) makes other
 * rocks of its pieces. Sheets are `cells` x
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
import { capPng } from './atlas-cap.mjs';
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

/** The finished frames of one sheet of a biome. */
function framesOf(path, cells, pieces, group, biome, rows = cells) {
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
      frames = finishSheet(cell(from, cells, rows, i), 1, list, group);
    if (kind === 'tree') return [frames[0]];
    return held
      ? [{ ...frames[0], ax: frames[0].png.width / 2, ay: frames[0].png.height / 2 }]
      : frames;
  });
}

/** How far across and down the picture a point one texel up throws its shadow, and what colour that is. */
const WHOLE = [0.72, 0.3],
  WHOLE_SHADE = [92, 58, 40],
  WHOLE_COVER = 0.36;
/**
 * `"shade": "whole"` in pieces.json: the shadow of a thing in open country, from its foot to its top. A
 * thin trunk's shade is not lost in it, as it is in the soft one, so the crown's does not lie apart.
 */
export function wholeShade(f, apart = false) {
  const { png, ax, ay } = f,
    [across, down] = WHOLE,
    feet = apart ? feetOf(png, ay) : null,
    // what stands further back throws its shade from further up the picture
    over = feet ? Math.max(0, ay - feet.reduce((a, b) => (b ? Math.min(a, b) : a), ay)) : 0,
    w = Math.ceil(png.width + (feet ? png.height : ay) * across) + 4,
    h = Math.ceil(png.height - ay + ay * down) + 8 + over,
    plane = new Float32Array(w * h);
  for (let y = 0; y < (feet ? png.height : ay); y++)
    for (let x = 0; x < png.width; x++) {
      if (png.data[(y * png.width + x) * 4 + 3] < 110) continue;
      const foot = feet ? feet[y * png.width + x] : ay,
        up = foot - y,
        px = Math.round(x + up * across) + 2,
        py = Math.round(up * down) + 3 + foot - ay + over;
      for (let v = -1; v <= 1; v++) if (px < w && py + v < h) plane[(py + v) * w + px] = 1;
    }
  // it begins under the foot itself, broad: a thin trunk alone would leave its shade lying apart
  if (!apart) {
    const wide = Math.max(7, Math.min(20, png.width * 0.09));
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (
          ((x - ax - 2 - wide * 0.7) / (wide * 1.5)) ** 2 + ((y - over - 4) / (wide * 0.36)) ** 2 <
          1
        )
          plane[y * w + x] = 1;
  }
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0,
        all = 0;
      for (let v = -2; v <= 2; v++)
        for (let u = -2; u <= 2; u++) {
          const k = 3 - Math.max(Math.abs(u), Math.abs(v));
          all += k;
          if (x + u >= 0 && y + v >= 0 && x + u < w && y + v < h)
            sum += k * plane[(y + v) * w + x + u];
        }
      const a = Math.round(255 * WHOLE_COVER * Math.min(1, (sum / all) * 1.2));
      if (a > 1) out.data.set([...WHOLE_SHADE, a], (y * w + x) * 4);
    }
  return { key: `${f.key}_shade`, png: capPng(out).png, ax: ax + 2, ay: 3 + over };
}
/** Per texel the row on which the thing it belongs to stands, for a picture of several that do not touch. */
function feetOf({ width: w, height: h, data }, ay) {
  const out = new Int32Array(w * h),
    solid = (k) => data[k * 4 + 3] >= 110;
  for (let s = 0; s < w * h; s++) {
    if (out[s] || !solid(s)) continue;
    const all = [s];
    out[s] = 1;
    let foot = 0;
    for (let n = 0; n < all.length; n++) {
      const x = all[n] % w,
        y = (all[n] - x) / w;
      foot = Math.max(foot, y);
      for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++)
        for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++)
          if (!out[b * w + a] && solid(b * w + a)) {
            out[b * w + a] = 1;
            all.push(b * w + a);
          }
    }
    // between the near feet and the far ones; a crumb belongs to the whole
    for (const k of all) out[k] = all.length > 400 ? foot - 3 : ay;
  }
  return out;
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

/** By how light a stone is painted, the colour of sandstone: its joints, its body, its lit tops. */
const BAKED = [
  [0, 60, 38, 30],
  [45, 116, 74, 48],
  [90, 176, 120, 74],
  [140, 208, 154, 100],
  [200, 236, 194, 136],
  [256, 250, 222, 172],
];
const TURF_SAND = [240, 200, 134];
/** `"sandstone": [ids]` in pieces.json: grey and black stones in the colour of the land's own rock. */
function sunBaked(f) {
  const png = new PNG({ width: f.png.width, height: f.png.height });
  f.png.data.copy(png.data);
  for (let k = 0; k < png.data.length; k += 4) {
    const [r, g, b] = png.data.subarray(k, k + 3),
      luma = 0.3 * r + 0.59 * g + 0.11 * b,
      q = BAKED.findIndex((p) => p[0] > luma),
      [from, to] = [BAKED[q - 1], BAKED[q]],
      t = (luma - from[0]) / (to[0] - from[0]);
    // turf on it is blown sand, and the grass round it is dry
    const turf = Math.max(0, Math.min(1, (Math.min(g / r - 1, g / b - 1.25) + 0.03) / 0.09));
    for (let c = 0; c < 3; c++) {
      const stone = from[c + 1] + (to[c + 1] - from[c + 1]) * t,
        sand = TURF_SAND[c] * (0.74 + luma / 520);
      png.data[k + c] = Math.min(255, Math.round(stone + (sand - stone) * turf));
    }
  }
  return { ...f, png };
}

/**
 * The frame `key` as another rock: `wide` and `high` times its size, and its columns lean `lean` to the
 * right for every texel up. It falls `drop` texels for every one to the right, its columns upright, as the
 * step does whose face it is. It stands on the same foot.
 */
export function bent(f, key, { lean = 0, wide = 1, high = 1, drop = 0 }) {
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
  return { ...f, key, png, ax: f.ax * wide + left, ay: foot };
}

/**
 * `"sunk": { id: world px }` in pieces.json: a stone that stands in the sand by that much. Its lower rim, with
 * the crumbs and the pale dust painted there, goes under a wavy line and thins out over it.
 */
function sunk(f, deep) {
  const { width: w, height: h } = f.png,
    png = new PNG({ width: w, height: h });
  f.png.data.copy(png.data);
  const foot = new Float32Array(w).fill(-1);
  for (let x = 0; x < w; x++)
    for (let y = h - 1; y >= 0 && foot[x] < 0; y--)
      if (png.data[(y * w + x) * 4 + 3] > 128) foot[x] = y;
  const reach = Math.round(w * 0.07),
    soft = 1.3 * RESOLUTION;
  for (let x = 0; x < w; x++) {
    let sum = 0,
      n = 0;
    for (let q = Math.max(0, x - reach); q <= Math.min(w - 1, x + reach); q++)
      if (foot[q] >= 0) {
        sum += foot[q];
        n++;
      }
    if (!n) continue;
    const t = x / RESOLUTION,
      wave = 0.8 + 0.28 * Math.sin(t * 0.31 + w) + 0.16 * Math.sin(t * 0.83 + h),
      line = sum / n - deep * RESOLUTION * wave;
    for (let y = 0; y < h; y++) {
      const k = (y * w + x) * 4 + 3;
      png.data[k] = Math.round(png.data[k] * Math.max(0, Math.min(1, (line - y) / soft)));
    }
  }
  return { ...f, png };
}
/**
 * `"bare": [ids]` in pieces.json: stones painted with a round of sand about them, which is left out: what is
 * light and far from the middle is sand, and the ground has its own.
 */
function bared(f) {
  const { width: w, height: h } = f.png,
    png = new PNG({ width: w, height: h });
  f.png.data.copy(png.data);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4,
        [r, g, b] = png.data.subarray(k, k + 3),
        light = Math.max(0, Math.min(1, (0.3 * r + 0.59 * g + 0.11 * b - 128) / 50)),
        far = Math.hypot(x / w - 0.5, (y / h - 0.5) * (y * 2 < h ? 0.7 : 1.05)),
        keep = 1 - Math.max(0, Math.min(1, (far - (0.34 - 0.1 * light)) / 0.06));
      png.data[k + 3] = Math.round(png.data[k + 3] * keep);
    }
  return { ...f, png };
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
    {
      sheets,
      shade,
      sandstone = [],
      sunk: deep = {},
      bare = [],
      apart = [],
    } = JSON.parse(readFileSync(join(dir, 'pieces.json'), 'utf8'));
  const cut = sheets.flatMap(({ file, cells, rows, pieces, bent: turned = {}, drop = [] }) => {
      const frames = framesOf(join(dir, file), cells, pieces, group, biome, rows);
      return [
        // (`drop`: painted for the rocks that are bent from it alone)
        ...frames.filter((f) => !drop.includes(f.key.split('/')[1])),
        ...Object.entries(turned).map(([id, { of, ...how }]) =>
          bent(
            frames.find((f) => f.key === `${group}/${of}`),
            `${group}/${id}`,
            how,
          ),
        ),
      ];
    }),
    items = (
      shade === 'whole'
        ? cut.map((f) =>
            f.key.endsWith('_shade')
              ? wholeShade(
                  cut.find((o) => o.key === f.key.slice(0, -6)),
                  apart.includes(f.key.split('/')[1].slice(0, -6)),
                )
              : f,
          )
        : cut
    )
      .map(snug)
      .map((f) => {
        const id = f.key.split('/')[1];
        if (sandstone.includes(id)) f = sunBaked(f);
        if (bare.includes(id)) f = bared(f);
        if (deep[id]) f = sunk(f, deep[id]);
        // what was thinned out leaves no haze
        return bare.includes(id) || deep[id] ? { ...f, png: capPng(f.png).png } : f;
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
