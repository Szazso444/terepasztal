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
 * leave a part of that out again. Sheets are `cells` x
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
import { capPng } from './atlas-cap.mjs';
import { packFrames } from './illustrated-sprites.mjs';
import { cell, mirror } from './interface-icons.mjs';
import { isMain } from './is-main.mjs';
import { finishSheet, RESOLUTION } from './isle-sprites.mjs';

const KINDS = ['small', 'tall', 'trunk', 'tree', 'part', 'beast'];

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

/** How far (texels) from the outside a scrap may lie, and the most texels of one. */
const RIM = 7,
  SCRAP = 1100;
/**
 * A crown without the scraps of bark at its rim: a painted birch has bits of its white trunk there,
 * which look like holes in the leaves. They take the colour of the leaves beside them.
 */
export function withoutScraps(png) {
  const { width: w, height: h, data } = png,
    solid = (p) => data[p * 4 + 3] >= SPECK_ALPHA,
    bark = (p) => {
      const [r, g, b] = data.subarray(p * 4, p * 4 + 3),
        most = Math.max(r, g, b);
      // a leaf is green even in its shade; bark, its outline and its half tones are not
      return solid(p) && (most - Math.min(r, g, b) < most * 0.36 || g < r * 0.9);
    },
    // how far each texel is from the clear ground round the picture, in steps up to RIM
    out = new Uint8Array(w * h).fill(255);
  let edge = [],
    top = h,
    low = 0;
  for (let p = 0; p < w * h; p++) {
    if (solid(p)) {
      top = Math.min(top, Math.floor(p / w));
      low = Math.floor(p / w);
    }
    const x = p % w;
    if (!solid(p) && (x === 0 || x === w - 1 || p < w || p >= w * (h - 1))) {
      out[p] = 0;
      edge.push(p);
    }
  }
  const beside = (p) => [p % w ? p - 1 : -1, p % w < w - 1 ? p + 1 : -1, p - w, p + w];
  for (const stack = [...edge]; stack.length;)
    for (const n of beside(stack.pop()))
      if (n >= 0 && n < w * h && out[n] && !solid(n)) {
        out[n] = 0;
        edge.push(n);
        stack.push(n);
      }
  for (let step = 1; step <= RIM; step++)
    edge = edge.flatMap((p) =>
      beside(p).filter((n) => n >= 0 && n < w * h && out[n] === 255 && ((out[n] = step), true)),
    );
  const crown = (top + (low - top) * 0.62) * w,
    seen = new Uint8Array(w * h),
    result = new PNG({ width: w, height: h });
  data.copy(result.data);
  for (let s = 0; s < crown; s++) {
    if (seen[s] || !bark(s)) continue;
    const part = [s];
    seen[s] = 1;
    for (const p of part)
      for (const n of beside(p))
        if (n >= 0 && n < w * h && !seen[n] && bark(n)) {
          seen[n] = 1;
          part.push(n);
        }
    if (part.length > SCRAP || !part.some((p) => out[p] <= RIM)) continue;
    for (const p of part) {
      // the nearest leaf along either axis, and how light the scrap itself was there
      let leaf = -1;
      for (let d = 1; d < 40 && leaf < 0; d++)
        for (const n of [p + d * w, p + d, p - d, p - d * w])
          if (leaf < 0 && n >= 0 && n < w * h && solid(n) && !bark(n)) leaf = n;
      if (leaf < 0) {
        result.data[p * 4 + 3] = 0;
        continue;
      }
      const light = 0.78 + (0.34 * (data[p * 4] + data[p * 4 + 1] + data[p * 4 + 2])) / 765;
      for (let c = 0; c < 3; c++)
        result.data[p * 4 + c] = Math.min(255, Math.round(data[leaf * 4 + c] * light));
    }
  }
  return result;
}

/** How far the shade of a beast falls to the right and down for its height, and how dark it is at the hooves. */
const FALL_X = 0.5,
  FALL_Y = 0.12,
  DARK = 0.62;
/**
 * A beast with its shade on the ground: its own outline laid down to the lower right, darkest at the
 * hooves and gone at the height of its back. Each of several in one picture stands on its own feet.
 */
export function withShade(png) {
  // room for it on the right
  const out = new PNG({ width: png.width + Math.ceil(png.height * FALL_X), height: png.height });
  out.data.fill(0);
  PNG.bitblt(png, out, 0, 0, png.width, png.height, 0, 0);
  const { width: w, height: h } = out,
    data = Uint8Array.from(out.data),
    solid = (p) => data[p * 4 + 3] > 127,
    seen = new Uint8Array(w * h);
  let shade = new Float32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !solid(s)) continue;
    const part = [s];
    seen[s] = 1;
    let foot = 0,
      back = h;
    for (const p of part) {
      foot = Math.max(foot, Math.floor(p / w));
      back = Math.min(back, Math.floor(p / w));
      for (const n of [p % w ? p - 1 : -1, p % w < w - 1 ? p + 1 : -1, p - w, p + w])
        if (n >= 0 && n < w * h && !seen[n] && solid(n)) {
          seen[n] = 1;
          part.push(n);
        }
    }
    if (part.length < 200) {
      // a crumb of the one beside it on the sheet
      for (const p of part) data[p * 4 + 3] = out.data[p * 4 + 3] = 0;
      continue;
    }
    const high = foot - back,
      // the far feet stand higher on the picture than the near ones
      ground = foot - 0.09 * high;
    for (const p of part) {
      const up = Math.max(0, ground - Math.floor(p / w)),
        x = Math.round((p % w) + up * FALL_X),
        y = Math.round(ground + up * FALL_Y),
        a = DARK * (1 - 0.8 * Math.min(1, up / high)) ** 1.4;
      for (let v = -2; v <= 2; v++)
        if (x < w && y + v < h && y + v >= 0) {
          const k = (y + v) * w + x;
          shade[k] = Math.max(shade[k], a);
        }
    }
  }
  // soft at its edge
  const r = 2;
  for (const step of [1, w, 1, w]) {
    const next = new Float32Array(w * h);
    for (let k = 0; k < w * h; k++) {
      let sum = 0;
      for (let d = -r; d <= r; d++)
        if (step > 1 || ((k % w) + d >= 0 && (k % w) + d < w)) sum += shade[k + d * step] ?? 0;
      next[k] = sum / (2 * r + 1);
    }
    shade = next;
  }
  for (let k = 0; k < w * h; k++) {
    const a = data[k * 4 + 3] / 255,
      under = shade[k] * (1 - a),
      whole = a + under;
    if (whole < 0.02) continue;
    SHADE.forEach((c, i) => {
      out.data[k * 4 + i] = Math.round((data[k * 4 + i] * a + c * under) / whole);
    });
    out.data[k * 4 + 3] = Math.round(whole * 255);
  }
  return out;
}
/** The colour of that shade: grass that gets no sun. */
const SHADE = [38, 50, 24];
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
      as = held ? 'tall' : kind === 'tree' ? 'trunk' : kind === 'beast' ? 'tall' : kind,
      own = cell(from, cells, cells, i),
      list = [{ id, width, foot: held ? 0.2 : foot, kind: as }],
      frames = finishSheet(/^birch/.test(id) ? withoutScraps(own) : own, 1, list, group);
    if (kind === 'tree') return [frames[0]];
    if (kind === 'beast') {
      // both ways round, as the light does not turn with the beast
      const [f] = frames,
        turned = { key: `${f.key}_m`, png: mirror(f.png), ax: f.png.width - f.ax, ay: f.ay };
      return [f, turned].map((one) => ({ ...one, png: capPng(withShade(one.png)).png }));
    }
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
  const items = sheets.flatMap(({ file, cells, pieces }) =>
    framesOf(join(dir, file), cells, pieces, group, biome).map(snug),
  );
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
