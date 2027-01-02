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
 * `"drifts"` makes snow blown up against a foot (`driftOf`), `"feet"` darkens an animal's pale legs (`dimFeet`),
 * `"rims"` lights its outline (`rimOn`), `"coats"` is how much of its red, green and blue stays, `"cuts"` takes one thing out of a painted pair by an outline (`cutOut`),
 * `"variants"` makes more plants out of a painted one (`variantOf`), `"trodden"` bare earth and paths
 * round a place (`troddenOf`).
 *
 * `"sun"` lights plants from the upper left (`sunOn`),
 * `"mist"` a wisp of it (`mistOf`).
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
import { clumpOf, mirroredOf, ripple, sunk } from './waterline.mjs';

const KINDS = ['small', 'tall', 'trunk', 'tree', 'part', 'beast', 'post', 'sod'];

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
  DARK = 0.66;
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
        a = DARK * (1 - 0.7 * Math.min(1, up / high));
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
/** Grass round a foot, with the soft dark patch under it where that touches the ground. */
export function trodden(png) {
  const { width: w, height: h, data } = png,
    out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4,
        d = ((x / w - 0.5) / 0.36) ** 2 + ((y / h - 0.56) / 0.3) ** 2,
        a = data[k + 3] / 255,
        under = d < 1 ? 0.62 * (1 - d) ** 0.7 * (1 - a) : 0,
        whole = a + under;
      if (whole < 0.02) continue;
      // in greys, as the rest of these pictures: the land gives them its tone
      for (let c = 0; c < 3; c++)
        out.data[k + c] = Math.round((data[k + c] * a + 58 * under) / whole);
      out.data[k + 3] = Math.round(whole * 255);
    }
  return out;
}

/** Green of the blades before a foot, from the shaded to the lit. */
const BLADES = [
  [58, 84, 34],
  [98, 122, 46],
  [142, 152, 62],
];
/**
 * The picture with each foot it stands on set into the grass: a small dark patch where it touches the
 * ground and a few blades before it. A foot is where its lower edge comes down further than beside it.
 */
export function rooted(png) {
  const { width: w, height: h, data } = png,
    out = new PNG({ width: w, height: h + 4 });
  out.data.fill(0);
  PNG.bitblt(png, out, 0, 0, w, h, 0, 0);
  const low = Array.from({ length: w }, (_, x) => {
      let y = h - 1;
      while (y >= 0 && data[(y * w + x) * 4 + 3] < 200) y--;
      return y;
    }),
    feet = [];
  for (let x = 0; x < w; x++) {
    if (low[x] < 0) continue;
    let x1 = x;
    while (x1 + 1 < w && low[x1 + 1] >= 0 && Math.abs(low[x1 + 1] - low[x1]) <= 2) x1++;
    // a run of the lower edge that stands out below what is on both sides of it
    const under = Math.max(...low.slice(x, x1 + 1)),
      beside = Math.max(low[x - 1] ?? -1, low[x1 + 1] ?? -1);
    // (a tail hangs higher)
    if (x1 - x < 34 && under - beside > 5 && under > h * 0.58)
      feet.push([(x + x1) / 2, under, (x1 - x + 1) / 2]);
    x = x1;
  }
  const mix = (x, y, c, a) => {
    if (x < 0 || y < 0 || x >= w || y >= h + 4) return;
    const k = (y * w + x) * 4,
      was = out.data[k + 3] / 255,
      whole = a + was * (1 - a);
    c.forEach((v, i) => {
      out.data[k + i] = Math.round((v * a + out.data[k + i] * was * (1 - a)) / whole);
    });
    out.data[k + 3] = Math.round(whole * 255);
  };
  // what lies on the ground with all its length has the patch along its lower edge
  if (!feet.length)
    for (let x = 0; x < w; x++)
      if (low[x] > h * 0.4)
        for (let y = 1; y <= 4; y++) mix(x + 1, low[x] + y, SHADE, 0.6 * (1 - y / 5));
  for (const [fx, fy, half] of feet) {
    const rx = half + 5,
      ry = 3.4;
    for (let y = -4; y <= 4; y++)
      for (let x = -Math.ceil(rx); x <= rx + 2; x++) {
        const d = ((x - 1.5) / rx) ** 2 + (y / ry) ** 2,
          px = Math.round(fx + x),
          py = Math.round(fy + y);
        // on the ground: behind the foot itself
        if (d < 1 && !(data[(py * w + px) * 4 + 3] > 200 && py < h))
          mix(px, py, SHADE, 0.72 * (1 - d) ** 0.6);
      }
    const many = 3 + Math.round(half / 2.5);
    for (let n = 0; n < many; n++) {
      const roll = (k) =>
          (((Math.sin((fx + n * 7.3 + k * 31.7) * 12.9898) * 43758.5453) % 1) + 1) % 1,
        x0 = fx + (n / (many - 1) - 0.5) * 2 * (half + 2.5) + (roll(1) - 0.5) * 2,
        high = 4 + roll(2) * 5,
        lean = (roll(3) - 0.45) * 4,
        tone = BLADES[Math.floor(roll(4) * 3)];
      for (let t = 0; t <= high; t++)
        for (const side of t < high * 0.45 ? [0, 1] : [0])
          mix(Math.round(x0 + (lean * t) / high + side), Math.round(fy + 2 - t), tone, 0.95);
    }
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
    // a width between two texels leaves an empty picture
    if (!Number.isInteger(width * RESOLUTION))
      throw Error(`${biome}/${id}: ${width} is no quarter px`);
    const from = part ? new PNG({ width: png.width, height: png.height }) : png;
    if (part) {
      png.data.copy(from.data);
      trim(from, cells, i, part);
    }
    // finishSheet reads the cell of a piece's place in the list
    const held = kind === 'part' || kind === 'sod',
      as = held
        ? 'tall'
        : kind === 'tree'
          ? 'trunk'
          : kind === 'beast' || kind === 'post'
            ? 'tall'
            : kind,
      own = cell(from, cells, cells, i),
      list = [{ id, width, foot: held ? 0.2 : foot, kind: as }],
      frames = finishSheet(
        kind === 'tree' && /^birch/.test(id) ? withoutScraps(own) : own,
        1,
        list,
        group,
      );
    if (kind === 'tree') return [frames[0]];
    if (kind === 'post') return [{ ...frames[0], png: capPng(rooted(frames[0].png)).png }];
    if (kind === 'beast') {
      // both ways round, as the light does not turn with the beast
      const [f] = frames,
        turned = { key: `${f.key}_m`, png: mirror(f.png), ax: f.png.width - f.ax, ay: f.ay };
      return [f, turned].map((one) => ({ ...one, png: capPng(rooted(withShade(one.png))).png }));
    }
    if (kind === 'sod') frames[0] = { ...frames[0], png: capPng(trodden(frames[0].png)).png };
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

/**
 * Another plant out of a painted one: `wide` and `high` times as large, its colours times `tone`,
 * and leaning by `lean` (a share of its height), so that a grove is not one stamp.
 */
export function variantOf(
  items,
  group,
  id,
  { of, wide = 1, high = 1, tone = [1, 1, 1], lean = 0, sunk = 0, uneven = 0, full = 0 },
) {
  return ['', '_shade'].flatMap((suffix) => {
    const f = items.find((q) => q.key === `${group}/${of}${suffix}`);
    if (!f) return [];
    const { width, height, data } = f.png,
      shift = suffix ? 0 : Math.ceil(Math.abs(lean) * height * high),
      png = new PNG({
        width: Math.ceil(width * wide) + 2 * shift,
        height: Math.ceil(height * high),
      }),
      ax = f.ax * wide + shift,
      ay = f.ay * high;
    png.data.fill(0);
    for (let y = 0; y < png.height; y++)
      for (let x = 0; x < png.width; x++) {
        // bent more toward its top; four samples a texel
        const up = Math.max(0, (ay - y) / ay),
          // boughs longer here and shorter there, each side for itself
          reach =
            uneven && !suffix
              ? 1 + uneven * (noise(x < ax ? 40 : 90, y, 24 * high, id.length * 7) - 0.4) * 2
              : 1,
          sum = [0, 0, 0, 0];
        for (const [i, j] of [
          [0.25, 0.25],
          [0.75, 0.25],
          [0.25, 0.75],
          [0.75, 0.75],
        ]) {
          const u = Math.floor(
              (ax +
                (x + i - ax) / Math.max(0.4, reach) -
                (suffix ? 0 : shift + lean * up * up * height * high)) /
                wide,
            ),
            v = Math.floor((y + j) / high);
          if (u < 0 || v < 0 || u >= width || v >= height) continue;
          const k = (v * width + u) * 4,
            a = data[k + 3] / 4;
          for (let c = 0; c < 3; c++) sum[c] += data[k + c] * a;
          sum[3] += a;
        }
        // the boughs of its far side, in shade behind the near ones: no comb one sees through
        if (full && !suffix && sum[3] < 200 && y < ay * 0.72) {
          const u = Math.floor(
              ax / wide +
                (x - shift - lean * up * up * height * high - ax + shift) / (0.78 * wide * reach),
            ),
            k = (Math.floor(y / high - 13) * width + u) * 4;
          if (u >= 0 && u < width && data[k + 3] > 100) {
            const a = ((255 - sum[3]) * data[k + 3]) / 255;
            for (let c = 0; c < 3; c++) sum[c] += data[k + c] * full * a;
            sum[3] += a;
          }
        }
        if (sum[3] < 1) continue;
        // its foot is in the ground: cut off along a ragged line, moss grown up to it
        const deep = sunk
          ? y -
            (ay + (0.5 - sunk) * ay - 5 * Math.abs(x / png.width - 0.5)) -
            (noise(x, 3, 9, 31) - 0.5) * 16
          : -99;
        if (deep > 0) {
          if (deep > 7) continue;
          sum[0] = 62 * sum[3];
          sum[1] = (92 - 6 * deep) * sum[3];
          sum[2] = 60 * sum[3];
        }
        const k = (y * png.width + x) * 4;
        for (let c = 0; c < 3; c++)
          png.data[k + c] = Math.min(255, Math.round((sum[c] / sum[3]) * (suffix ? 1 : tone[c])));
        png.data[k + 3] = Math.round(sum[3]);
      }
    return [{ key: `${group}/${id}${suffix}`, png: capPng(png).png, ax, ay }];
  });
}

/** A number 0 to 1 for a texel, the same every time. */
const lot = (x, y, seed) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Value noise of `size` texels. */
const noise = (x, y, size, seed) => {
  const a = x / size,
    b = y / size,
    i = Math.floor(a),
    j = Math.floor(b),
    s = (t) => t * t * (3 - 2 * t),
    u = s(a - i),
    v = s(b - j);
  return (
    (lot(i, j, seed) * (1 - u) + lot(i + 1, j, seed) * u) * (1 - v) +
    (lot(i, j + 1, seed) * (1 - u) + lot(i + 1, j + 1, seed) * u) * v
  );
};
/**
 * Earth trodden bare: runs from point to point (`path`, tiles from the middle, with a half width at
 * each), its rim ragged, chips, prints and pebbles on it, `dark` spots in the shade of what stands
 * there (x, y, half width in tiles).
 */
export function troddenOf(group, id, { paths, dark = [], size }) {
  const w = Math.ceil(size * 64 * RESOLUTION),
    h = Math.ceil(size * 32 * RESOLUTION),
    png = new PNG({ width: w, height: h });
  png.data.fill(0);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const X = (x - w / 2) / RESOLUTION,
        Y = (y - h / 2) / RESOLUTION,
        tx = X / 64 + Y / 32,
        ty = Y / 32 - X / 64;
      let deep = -1;
      for (const path of paths)
        for (let k = 0; k < path.length - (path.length > 1 ? 1 : 0); k++) {
          const [ax, ay, ar] = path[k],
            [bx, by, br] = path[k + 1] ?? path[k],
            dx = bx - ax,
            dy = by - ay,
            t = Math.max(
              0,
              Math.min(1, ((tx - ax) * dx + (ty - ay) * dy) / (dx * dx + dy * dy || 1)),
            );
          deep = Math.max(
            deep,
            ar + (br - ar) * t - Math.hypot(tx - ax - dx * t, ty - ay - dy * t),
          );
        }
      const rag = (noise(x, y * 2, 26, 5) - 0.5) * 0.2 + (noise(x, y * 2, 9, 7) - 0.5) * 0.12,
        a = Math.max(0, Math.min(1, (deep + rag) / 0.045));
      if (a <= 0) continue;
      // streaks along the ground, chips of light and dark, pebbles
      const chip = lot(x >> 1, y >> 1, 11),
        pebble = lot(x >> 2, y >> 1, 13);
      let light = 0.82 + 0.3 * noise(x, y * 2.2, 14, 17) + 0.16 * (noise(x, y * 2, 5, 19) - 0.5);
      if (chip < 0.05) light *= 0.72;
      else if (chip > 0.965) light *= 1.24;
      let tone = pebble > 0.992 ? [168, 164, 152] : [122, 98, 70];
      // its rim is damp and dark
      light *= 0.78 + 0.22 * Math.min(1, (deep + rag) / 0.1);
      let shade = 0;
      for (const [sx, sy, r] of dark) {
        const d = Math.hypot(tx - sx, ty - sy) / r;
        shade = Math.max(shade, Math.min(1, (1.15 - d) * 2.6));
      }
      light *= 1 - 0.45 * Math.max(0, shade);
      png.data.set(
        [...tone.map((c) => Math.min(215, Math.round(c * light))), Math.round(235 * a)],
        (y * w + x) * 4,
      );
    }
  return { key: `${group}/${id}`, png: capPng(png).png, ax: w / 2, ay: h / 2 };
}

/**
 * The sun over the painted plants: their upper left warmer and lighter, their foot darker and cool,
 * so that a grove has a lit side as the ground has.
 */
export function sunOn({ png, ay }, much = 1) {
  const { width: w, height: h, data } = png;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (data[k + 3] < 90) continue;
      const up = Math.max(0, Math.min(1, (ay - y) / Math.max(1, ay - PAD))),
        left = 1 - x / w,
        t = 0.95 * up + 0.75 * left - 0.72,
        lit = Math.max(0, t) * much,
        dim = Math.max(0, -t) * much;
      data[k] = Math.min(235, data[k] * (1 + 0.62 * lit - 0.62 * dim));
      data[k + 1] = Math.min(235, data[k + 1] * (1 + 0.5 * lit - 0.5 * dim));
      data[k + 2] = Math.min(225, data[k + 2] * (1 + 0.12 * lit - 0.28 * dim));
    }
}

/** Snow blown up against the foot of a plant, `wide` x `high` world px: a lit crest, and below it the colour of the snow it runs out into. */
function driftOf(group, id, [wide, high, seed]) {
  const w = wide * RESOLUTION,
    h = high * RESOLUTION,
    png = new PNG({ width: w, height: h });
  png.data.fill(0);
  for (let x = 0; x < w; x++) {
    const u = ((x + 0.5) / w) * 2 - 1,
      body = Math.max(0, 1 - u * u) ** 0.8,
      // tongues that climb here and sink there
      top =
        h * (0.72 - body * (0.28 + 0.5 * noise(x, 7, 13, seed) + 0.16 * noise(x, 3, 5, seed + 1))),
      foot = h * (0.72 + 0.26 * body);
    for (let y = Math.max(0, Math.floor(top)); y < foot; y++) {
      const v = (y - top) / Math.max(1, foot - top),
        a = Math.min(1, (y + 1 - top) * 0.7) * Math.min(1, (1 - v) * 1.7) * Math.min(1, body * 2.2),
        k = v < 0.15 ? 0 : Math.min(1, (v - 0.15) / 0.3);
      png.data.set(
        [226 - 17 * k, 230 - 12 * k, 233 - 4 * k, 255 * a].map(Math.round),
        (y * w + x) * 4,
      );
    }
  }
  return { key: `${group}/${id}`, png: capPng(png).png, ax: w / 2, ay: h * 0.72 };
}

/** A wisp of mist `wide` x `high` world px: cool white, thick in its middle, with no edge anywhere. */
export function mistOf(group, id, [wide, high]) {
  const w = wide * RESOLUTION,
    h = high * RESOLUTION,
    png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w - 0.5,
        v = (y + 0.5) / h - 0.5,
        fade = Math.max(0, 1 - 4 * (u * u + v * v)) ** 1.8,
        thick = 0.55 + 0.45 * noise(x, y * 2.6, 34, 23) + 0.25 * (noise(x, y * 2.6, 13, 29) - 0.5);
      png.data.set([206, 218, 224, Math.round(200 * fade * thick)], (y * w + x) * 4);
    }
  return { key: `${group}/${id}`, png: capPng(png).png, ax: w / 2, ay: h / 2 };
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

/** Darkens the picture of an animal below `from` (a share of its height) to `tone`: pale legs are lost in straw. */
function dimFeet({ width, height, data }, from, tone) {
  for (let y = Math.round(from * height); y < height; y++) {
    const k = 1 + (tone - 1) * Math.min(1, (y / height - from) / 0.1);
    for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) data[(y * width + x) * 4 + c] *= k;
  }
}

/** Light along the upper left outline of an animal, `wide` texels in, so that it stands out from dark ground. */
function rimOn({ width, height, data }, wide, much) {
  const solid = Uint8Array.from({ length: width * height }, (_, i) => +(data[i * 4 + 3] > 140)),
    at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : solid[y * width + x]);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!at(x, y)) continue;
      let far = 0;
      while (far < wide && at(x - far - 1, y - far - 1) && at(x, y - 2 * far - 1)) far++;
      const lit = much * (1 - far / wide),
        k = (y * width + x) * 4;
      [255, 226, 178].forEach((v, c) => (data[k + c] += (v - data[k + c]) * lit));
    }
}

/** One thing out of a painted pair: what of box `box` of sheet `file` lies inside the outline `points`. */
function cutOut(dir, group, id, { file, box, points, width, foot, kind }) {
  const painted = PNG.sync.read(readFileSync(join(dir, file))),
    [x0, y0, x1, y1] = box,
    own = new PNG({ width: x1 - x0, height: y1 - y0 });
  PNG.bitblt(painted, own, x0, y0, x1 - x0, y1 - y0, 0, 0);
  for (let y = 0; y < own.height; y++)
    for (let x = 0; x < own.width; x++) {
      let within = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [ax, ay] = points[i],
          [bx, by] = points[j];
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
      }
      if (!within) own.data[(y * own.width + x) * 4 + 3] = 0;
    }
  return finishSheet(own, 1, [{ id, width, foot, kind }], group);
}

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
      sunk: footed = {},
      sunlit: suns = {},
      mirrored = [],
      cuts = {},
      drifts = {},
      feet = {},
      rims = {},
      coats = {},
      variants = {},
      trodden = {},
      mist = {},
      sun = {},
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
  for (const [id, foot] of Object.entries(footed)) {
    const i = whole.findIndex((f) => f.key === `${group}/${id}`);
    whole.splice(i, 1, ...sunk(whole[i], foot));
  }
  if (Object.keys(footed).length) whole.push(ripple(`${group}/ripple`, 80));
  for (const id of mirrored) whole.push(mirroredOf(whole.find((f) => f.key === `${group}/${id}`)));
  for (const [id, of] of Object.entries(cuts)) whole.push(...cutOut(dir, group, id, of));
  for (const [id, [from, tone]] of Object.entries(feet))
    dimFeet(whole.find((f) => f.key === `${group}/${id}`).png, from, tone);
  for (const [id, tone] of Object.entries(coats)) {
    const { data } = whole.find((f) => f.key === `${group}/${id}`).png;
    for (let k = 0; k < data.length; k++) if (k % 4 < 3) data[k] *= tone[k % 4];
  }
  for (const [id, [wide, much]] of Object.entries(rims))
    rimOn(whole.find((f) => f.key === `${group}/${id}`).png, wide, much);
  for (const [id, of] of Object.entries(legs))
    whole.push(
      ...stepsOf(
        whole.find((f) => f.key === `${group}/${id}`),
        of,
      ),
    );
  for (const [id, much] of Object.entries(sun)) {
    const f = whole.find((q) => q.key === `${group}/${id}`);
    sunOn(f, much);
    f.png = capPng(f.png).png;
  }
  for (const [id, of] of Object.entries(variants)) whole.push(...variantOf(whole, group, id, of));
  for (const [id, size] of Object.entries(drifts)) whole.push(driftOf(group, id, size));
  for (const [id, of] of Object.entries(trodden)) whole.push(troddenOf(group, id, of));
  for (const [id, size] of Object.entries(mist)) whole.push(mistOf(group, id, size));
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
