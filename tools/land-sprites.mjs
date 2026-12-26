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
 * A sheet whose pieces reach over the lines between its cells says where each of them is:
 * `"boxes": { "hut": [x0, y0, x1, y1] }`, in the sheet's pixels.
 *
 * `"light": [red, green, blue]` brightens a sheet that was painted darker than the others.
 *
 * `"sunlit": { "alder": 1 }` lights a crown that was painted flat: bright at its upper left, dark at its
 * lower right, by so much; `[strength, height]` for a crown that ends at that share of the picture.
 *
 * `"sunk": { "alder": [0.3, 0.04] }` sinks a foot, half so wide and deep (shares of the picture's width), to
 * the waterline and adds `<id>_wet`, and one `ripple` for them all; `"clumps"` cuts a clump out of a painted belt (waterline.mjs).
 *
 * `"mirrored": ["walk_x"]` adds `<id>_wet` to what stands over the water on posts: its shade and reflection.
 *
 * `"legs": { "elk": [[0.39, 0.51, 0.66], ...] }` in pieces.json gives an animal its steps, `<id>_walk0` to
 * `_walk3`: per leg where it stands in the picture (from, to across, and where it begins from the top,
 * as shares of the picture), and each leg swings about that height.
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
import { cell } from './interface-icons.mjs';
import { isMain } from './is-main.mjs';
import { finishSheet, RESOLUTION } from './isle-sprites.mjs';
import { clumpOf, mirroredOf, ripple, sunk } from './waterline.mjs';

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

/** Clear texels finishSheet leaves round a picture, and how far a foot swings, a share of the width. */
const PAD = 12,
  SWING = 0.045;
/** The four steps of an animal's walk, out of the one picture `f` of it: its legs swing in turn. */
export function stepsOf(f, legs) {
  const { width, height, data } = f.png,
    w = width - 2 * PAD,
    h = height - 2 * PAD;
  return [0, 1, 2, 3].map((n) => {
    const png = new PNG({ width, height });
    data.copy(png.data);
    const boxes = legs.map(([x0, x1, top], q) => ({
        x0: Math.round(PAD + x0 * w),
        x1: Math.round(PAD + x1 * w),
        top: Math.round(PAD + top * h),
        // the legs of a pair go against each other, and so do the fore and the hind pair
        swing: Math.sin(((n + (q % 4 === 0 || q % 4 === 3 ? 0 : 2)) / 4) * Math.PI * 2 + 0.6) * w,
      })),
      solid = (k) => data[k + 3] > 150;
    for (const { x0, x1, top } of boxes)
      for (let y = top; y < height; y++)
        for (let x = x0; x < x1; x++) {
          // where a leg was, its shadow on the ground is left
          const k = (y * width + x) * 4;
          if (solid(k)) png.data.set([62, 50, 48, y > height - PAD - 0.12 * h ? 70 : 0], k);
        }
    for (const { x0, x1, top, swing } of boxes)
      for (let y = top; y < height; y++) {
        const by = Math.round(((y - top) / (height - PAD - top)) * SWING * swing);
        for (let x = x0; x < x1; x++) {
          const to = x + by,
            k = (y * width + x) * 4;
          if (to < 0 || to >= width || !solid(k)) continue;
          data.copy(png.data, (y * width + to) * 4, k, k + 4);
        }
      }
    return { ...f, key: `${f.key}_walk${n}`, png };
  });
}

/** The sheet with its red, green and blue brightened by `light`, for one that was painted too dark. */
function lit(png, light) {
  if (light)
    for (let i = 0; i < png.data.length; i++)
      if (i % 4 < 3) png.data[i] = Math.min(255, Math.round(png.data[i] * light[i % 4]));
  return png;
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

/** The picture of a tree with one lit and one dark side; `high` is the share of it that is crown. */
function sunlit({ png, ...frame }, [much, high]) {
  const { width: w, height: h } = png,
    out = new PNG({ width: w, height: h });
  png.data.copy(out.data);
  const light = (x, y) => {
    let sum = 0,
      n = 0;
    for (let b = -2; b <= 2; b++)
      for (let a = -2; a <= 2; a++) {
        const k =
          (Math.max(0, Math.min(h - 1, y + b)) * w + Math.max(0, Math.min(w - 1, x + a))) * 4;
        if (png.data[k + 3] < 128) continue;
        sum += png.data[k] * 0.3 + png.data[k + 1] * 0.6 + png.data[k + 2] * 0.1;
        n++;
      }
    return n ? sum / n : 0;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (!png.data[k + 3]) continue;
      // the clumps of leaves break the line between the two sides
      const down = Math.min(1, y / (h * high)),
        away = (x / w - 0.42) * 1.15 + (down - 0.42) * 1.25 - (light(x, y) - 78) / 150,
        t = Math.max(0, Math.min(1, 0.5 - away * 1.15)),
        soft = t * t * (3 - 2 * t),
        crown = y < h * high ? 1 : 0.45,
        tone = [0.6 + 0.82 * soft, 0.7 + 0.73 * soft, 0.76 + 0.4 * soft];
      for (let c = 0; c < 3; c++)
        out.data[k + c] = Math.min(255, png.data[k + c] * (1 + (tone[c] - 1) * much * crown));
    }
  return { ...frame, png: capPng(out).png };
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
      legs = {},
      sunk: feet = {},
      sunlit: suns = {},
      mirrored = [],
    } = JSON.parse(readFileSync(join(dir, 'pieces.json'), 'utf8'));
  const whole = sheets.flatMap(({ file, cells, boxes = {}, clumps = {}, light, pieces }) => {
    const painted = lit(PNG.sync.read(readFileSync(join(dir, file))), light),
      all = pieces.map((piece) => {
        const [id, width, foot, kind] = piece ?? [];
        if (piece && !KINDS.includes(kind)) throw Error(`${biome}/${id}: no kind '${kind}'`);
        return { id, width, foot, kind };
      });
    if (!all.some((p) => boxes[p.id] || clumps[p.id]))
      return framesOf(join(dir, file), cells, pieces, group, biome);
    return all.flatMap((piece) => {
      if (clumps[piece.id])
        return finishSheet(clumpOf(painted, clumps[piece.id]), 1, [piece], group);
      const [x0, y0, x1, y1] = boxes[piece.id],
        own = new PNG({ width: x1 - x0, height: y1 - y0 });
      PNG.bitblt(painted, own, x0, y0, x1 - x0, y1 - y0, 0, 0);
      return finishSheet(own, 1, [piece], group);
    });
  });
  for (const [id, sun] of Object.entries(suns)) {
    const i = whole.findIndex((f) => f.key === `${group}/${id}`);
    whole[i] = sunlit(whole[i], sun);
  }
  for (const [id, foot] of Object.entries(feet)) {
    const i = whole.findIndex((f) => f.key === `${group}/${id}`);
    whole.splice(i, 1, ...sunk(whole[i], foot));
  }
  if (Object.keys(feet).length) whole.push(ripple(`${group}/ripple`, 80));
  for (const id of mirrored) whole.push(mirroredOf(whole.find((f) => f.key === `${group}/${id}`)));
  for (const [id, of] of Object.entries(legs))
    whole.push(
      ...stepsOf(
        whole.find((f) => f.key === `${group}/${id}`),
        of,
      ),
    );
  const items = whole.map(snug);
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
