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
 * leave a part of that out again, and `{ "within": [[x, y], ...] }` cuts along an outline. Sheets are `cells` x
 * `cells`, row by row, on a flat backdrop, as tools/isle-sprites.mjs takes them; the loose specks a
 * painted sheet has between its pieces are left out.
 *
 *   node tools/land-sprites.mjs <biome>            # writes the atlas
 *   node tools/land-sprites.mjs <biome> --check    # exits 1 if the shipped atlas differs
 *
 * A sheet whose pieces reach over the lines between its cells says where each of them is:
 * `"boxes": { "hut": [x0, y0, x1, y1] }`, in the sheet's pixels.
 *
 * `"legs": { "elk": [[0.39, 0.51, 0.66], ...] }` in pieces.json gives an animal its steps, `<id>_walk0` to
 * `_walk3`: per leg where it stands in the picture (from, to across, and where it begins from the top,
 * as shares of the picture), and each leg swings about that height.
 *
 * `"variants"` makes more plants out of a painted one (`variantOf`), `"trodden"` bare earth and paths
 * round a place (`troddenOf`).
 *
 * `"cast": true` has one rule for every piece but a `part`: a contact shadow in the picture and a thrown
 * one (`_shade`) as long as it is high. `"groups"` sets pieces together as one picture (`groupOf`),
 * `"tones"` times a piece's colours, `"mats"` lays tufts of dry grass on the ground (`matOf`), `"frost"` thin snow
 * (`frostOf`), `"rails"` a mine's track (`railsOf`), `"wires"` hangs lines from pole to pole (`wireOf`),
 * `"parts"` names pieces that only stand in groups and are not packed, `"mirrors"` turns a piece about and gives it its own shadow (`mirrorOf`).
 * `"sun"` lights plants from the upper left (`sunOn`), `"snow"` makes heaps of old snow (`snowOf`),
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
import { cell } from './interface-icons.mjs';
import { isMain } from './is-main.mjs';
import { castOf, finishSheet, grounded, RESOLUTION, trimmed } from './isle-sprites.mjs';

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

/** Cell `i` without what lies outside the outline `points` (shares of the cell). */
function cutOut(png, cells, i, points) {
  const side = png.width / cells,
    left = (i % cells) * side,
    top = Math.floor(i / cells) * side;
  for (let y = Math.ceil(top); y < top + side; y++)
    for (let x = Math.ceil(left); x < left + side; x++) {
      const u = (x + 0.5 - left) / side,
        v = (y + 0.5 - top) / side;
      let inside = false;
      points.forEach(([ax, ay], n) => {
        const [bx, by] = points[(n + 1) % points.length];
        if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside;
      });
      if (!inside) png.data[(y * png.width + x) * 4 + 3] = 0;
    }
}

/** The finished frames of one sheet of a biome. */
function framesOf(path, cells, pieces, group, biome, cast = false) {
  const png = withoutSpecks(PNG.sync.read(readFileSync(path)));
  return pieces.flatMap((piece, i) => {
    if (!piece) return [];
    const [id, width, foot, kind, part] = piece;
    if (!KINDS.includes(kind)) throw Error(`${biome}/${id}: no kind '${kind}'`);
    const from = part ? new PNG({ width: png.width, height: png.height }) : png;
    if (part) {
      png.data.copy(from.data);
      if (part.within) cutOut(from, cells, i, part.within);
      else trim(from, cells, i, part);
    }
    // finishSheet reads the cell of a piece's place in the list
    const held = kind === 'part',
      as = held || (cast && kind === 'small') ? 'tall' : kind === 'tree' ? 'trunk' : kind,
      list = [{ id, width, foot: held ? 0.2 : foot, kind: as }],
      frames = finishSheet(cell(from, cells, cells, i), 1, list, group);
    if (kind === 'tree') return [frames[0]];
    return held
      ? [{ ...frames[0], ax: frames[0].png.width / 2, ay: frames[0].png.height / 2 }]
      : frames;
  });
}

/** The picture with a soft shade round its foot alone: a crown up in the air touches nothing. */
function withContact(png, ay) {
  const low = new PNG({ width: png.width, height: png.height }),
    top = Math.max(0, Math.round(ay - CONTACT_HIGH * RESOLUTION));
  low.data.fill(0);
  png.data.copy(low.data, top * png.width * 4, top * png.width * 4);
  const out = grounded(low);
  // nothing of it above where the foot begins
  out.data.fill(0, 0, top * png.width * 4);
  lay(out, png, 0, 0);
  return out;
}
/** How high a piece may stand over its foot and count as low, world px, its clear rim of 3 with it. */
const LOW = 27;
/** The picture `f` laid over its shadow `shade`, as one, without a clear margin. */
function under(f, shade) {
  const left = Math.ceil(Math.max(f.ax, shade.ax)) + 1,
    top = Math.ceil(Math.max(f.ay, shade.ay)) + 1,
    png = new PNG({
      width: left + Math.ceil(Math.max(f.png.width - f.ax, shade.png.width - shade.ax)) + 1,
      height: top + Math.ceil(Math.max(f.png.height - f.ay, shade.png.height - shade.ay)) + 1,
    });
  png.data.fill(0);
  for (const q of [shade, f]) lay(png, q.png, Math.round(left - q.ax), Math.round(top - q.ay));
  return trimmed(capPng(png).png, left, top);
}

/** How far up a foot goes, world px. */
const CONTACT_HIGH = 5;

/** Puts `from` on `to` with its texel (0, 0) at (x, y), mirrored about its middle or not; `most` keeps the stronger. */
function lay(to, from, x, y, flip = false, most = false) {
  for (let v = 0; v < from.height; v++)
    for (let u = 0; u < from.width; u++) {
      const X = x + u,
        Y = y + v;
      if (X < 0 || Y < 0 || X >= to.width || Y >= to.height) continue;
      const i = (v * from.width + (flip ? from.width - 1 - u : u)) * 4,
        o = (Y * to.width + X) * 4,
        a = from.data[i + 3] / 255,
        b = to.data[o + 3] / 255;
      if (!a) continue;
      if (most) {
        if (a > b) from.data.copy(to.data, o, i, i + 4);
        continue;
      }
      const whole = a + b * (1 - a);
      for (let c = 0; c < 3; c++)
        to.data[o + c] = Math.round((from.data[i + c] * a + to.data[o + c] * b * (1 - a)) / whole);
      to.data[o + 3] = Math.round(255 * whole);
    }
}

/**
 * Pieces set together as one picture, a thicket that is drawn as one sprite: each by its id and
 * where its foot is from the middle (world px, down the screen is nearer), mirrored if it says so, and
 * a rank in the place of its nearness if that is not the order to lay them in.
 * Their thrown shadows are one as well.
 */
export function groupOf(items, group, id, of) {
  const side = 140 * RESOLUTION,
    mid = side / 2,
    blank = () => {
      const png = new PNG({ width: side, height: side });
      png.data.fill(0);
      return png;
    },
    body = blank(),
    shade = blank();
  for (const [name, x, y, flip] of [...of].sort((a, b) => (a[4] ?? a[2]) - (b[4] ?? b[2])))
    for (const [suffix, to] of [
      ['_shade', shade],
      ['', body],
    ]) {
      const f = items.find((q) => q.key === `${group}/${name}${suffix}`);
      if (!f) {
        if (suffix) continue;
        throw Error(`${id}: no piece '${name}'`);
      }
      const turned = flip && !suffix,
        ax = turned ? f.png.width - f.ax : f.ax;
      lay(
        to,
        f.png,
        Math.round(mid + x * RESOLUTION - ax),
        Math.round(mid + y * RESOLUTION - f.ay),
        turned,
        !!suffix,
      );
    }
  return [
    ['', body],
    ['_shade', shade],
  ].flatMap(([suffix, png]) => {
    let [x0, y0, x1, y1] = [side, side, -1, -1];
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++)
        if (png.data[(y * side + x) * 4 + 3]) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
    if (x1 < 0) return [];
    const cut = new PNG({ width: x1 - x0 + 3, height: y1 - y0 + 3 });
    cut.data.fill(0);
    PNG.bitblt(png, cut, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 1, 1);
    return [
      { key: `${group}/${id}${suffix}`, png: capPng(cut).png, ax: mid - x0 + 1, ay: mid - y0 + 1 },
    ];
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

/**
 * Another plant out of a painted one: `wide` and `high` times as large, its colours times `tone`,
 * and leaning by `lean` (a share of its height), so that a grove is not one stamp.
 */
export function variantOf(
  items,
  group,
  id,
  { of, wide = 1, high = 1, tone = [1, 1, 1], lean = 0, sunk = 0 },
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
          sum = [0, 0, 0, 0];
        for (const [i, j] of [
          [0.25, 0.25],
          [0.75, 0.25],
          [0.25, 0.75],
          [0.75, 0.75],
        ]) {
          const u = Math.floor(
              (x + i - (suffix ? 0 : shift + lean * up * up * height * high)) / wide,
            ),
            v = Math.floor((y + j) / high);
          if (u < 0 || v < 0 || u >= width || v >= height) continue;
          const k = (v * width + u) * 4,
            a = data[k + 3] / 4;
          for (let c = 0; c < 3; c++) sum[c] += data[k + c] * a;
          sum[3] += a;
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

/** Sets texel (x, y) over what is there, `a` 0 to 1. */
function dab(png, x, y, tone, a) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height || a <= 0) return;
  const k = (y * png.width + x) * 4,
    under = png.data[k + 3] / 255,
    whole = a + under * (1 - a);
  for (let c = 0; c < 3; c++)
    png.data[k + c] = Math.round(
      (Math.min(235, tone[c]) * a + png.data[k + c] * under * (1 - a)) / whole,
    );
  png.data[k + 3] = Math.round(255 * whole);
}

/**
 * Dry grass on the ground, `wide` x `high` world px: tufts of a dozen blades that fan out of one foot,
 * each on its own shade, close together in the middle and fewer to the rim. A tuft has one colour of
 * `tones`, its foot darker and its tips lighter.
 */
export function matOf(group, id, { wide, high, seed, tones, thick = 1 }) {
  const w = wide * RESOLUTION,
    h = high * RESOLUTION,
    png = new PNG({ width: w, height: h }),
    tufts = [];
  png.data.fill(0);
  for (let n = 0; n < (wide * high * thick) / 6; n++) {
    const u = lot(n, 1, seed) - 0.5,
      v = lot(n, 2, seed) - 0.5,
      rim = 1 - 5.4 * (u * u + v * v);
    if (rim <= 0 || lot(n, 3, seed) > rim * (0.55 + noise(u * w, v * h * 2, 40, seed))) continue;
    const x = w / 2 + u * w,
      y = h / 2 + v * h + 8,
      size = (4.4 + 4.6 * lot(n, 4, seed) * (0.5 + 0.5 * rim)) * RESOLUTION;
    // no foot stands in another's
    if (tufts.some((t) => Math.hypot(t.x - x, (t.y - y) * 2) < 11)) continue;
    tufts.push({ x, y, size, n });
  }
  tufts.sort((a, b) => a.y - b.y);
  for (const { x, y, size } of tufts)
    for (let dy = -7; dy <= 7; dy++)
      for (let dx = -16; dx <= 20; dx++) {
        const d = Math.hypot((dx - 2) / (size * 0.62), dy / (size * 0.24));
        if (d < 1)
          dab(png, Math.round(x + dx), Math.round(y + dy), [92, 50, 34], 0.42 * (1 - d * d));
      }
  for (const { x, y, size, n } of tufts) {
    const tone = tones[Math.floor(lot(n, 6, seed) * tones.length)],
      blades = 9 + Math.floor(6 * lot(n, 7, seed));
    for (let b = 0; b < blades; b++) {
      const side = (b + 0.5) / blades - 0.5 + (lot(n, b, seed + 7) - 0.5) * 0.16,
        long = size * (1 - 0.9 * Math.abs(side)) * (0.72 + 0.4 * lot(b, n, seed + 9));
      for (let q = 0; q < long; q++) {
        const t = q / long,
          px = x + side * size * (0.28 + 1.15 * t * t) + 0.12 * size * t * t,
          py = y - q * (1 - 0.35 * Math.abs(side) * t),
          light = 0.56 + 0.52 * t + 0.1 * (lot(b, 3, n) - 0.5) - 0.12 * Math.max(0, side),
          c = tone.map((v) => Math.round(v * light));
        dab(png, Math.round(px), Math.round(py), c, 0.95);
        if (t < 0.7) dab(png, Math.round(px) + 1, Math.round(py), c, 0.85);
      }
    }
  }
  return { key: `${group}/${id}`, png: capPng(png).png, ax: w / 2, ay: h / 2 };
}

/** Thin old snow or hoarfrost on the ground, `wide` x `high` world px: ragged, the ground shows through. */
export function frostOf(group, id, { wide, high, seed }) {
  const w = wide * RESOLUTION,
    h = high * RESOLUTION,
    png = new PNG({ width: w, height: h });
  png.data.fill(0);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w - 0.5,
        v = (y + 0.5) / h - 0.5,
        rim = 1 - 4.2 * (u * u + v * v),
        much =
          rim * 0.9 +
          (noise(x, y * 2, 44, seed) - 0.5) * 0.9 +
          (noise(x, y * 2, 13, seed + 1) - 0.5) * 1.1 +
          (noise(x, y * 2, 5, seed + 2) - 0.5) * 0.7 -
          0.42;
      if (rim <= 0 || much <= 0) continue;
      const a = Math.min(1, much / 0.3),
        light = 0.93 + 0.12 * (noise(x, y * 2, 9, seed + 3) - 0.5);
      png.data.set(
        [...[214, 222, 232].map((c) => Math.round(c * light)), Math.round(205 * a)],
        (y * w + x) * 4,
      );
    }
  return { key: `${group}/${id}`, png: capPng(png).png, ax: w / 2, ay: h / 2 };
}

/** A narrow track on the ground from (0, 0) toward +y (down to the left), `tiles` long, half sunk in dust. */
export function railsOf(group, id, { tiles, seed }) {
  const reach = tiles * 32 * RESOLUTION,
    w = reach + 40 * RESOLUTION,
    h = reach / 2 + 24 * RESOLUTION,
    ax = w - 20 * RESOLUTION,
    ay = 12 * RESOLUTION,
    png = new PNG({ width: w, height: h }),
    // from tiles along and across the track to texels
    at = (along, across) => [
      ax + (across - along) * 32 * RESOLUTION,
      ay + (across + along) * 16 * RESOLUTION,
    ],
    line = (a, b, thick, tone, cover) => {
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
      for (let q = 0; q <= steps; q++)
        for (let k = 0; k < thick; k++) {
          const x = Math.round(a[0] + ((b[0] - a[0]) * q) / steps),
            y = Math.round(a[1] + ((b[1] - a[1]) * q) / steps) + k,
            worn = noise(x, y * 2, 18, seed) > 0.68 ? 0.35 : 1,
            light = 0.86 + 0.3 * lot(x >> 1, y, seed);
          dab(
            png,
            x,
            y,
            tone.map((c) => Math.round(c * light)),
            cover * worn,
          );
        }
    };
  png.data.fill(0);
  const half = 0.13;
  for (let t = 0.05; t < tiles; t += 0.17) {
    const skew = (lot(Math.round(t * 100), 1, seed) - 0.5) * 0.04;
    line(at(t + 0.03, -half - 0.08), at(t + 0.03 + skew, half + 0.08), 10, [70, 42, 32], 0.5);
    line(at(t, -half - 0.08), at(t + skew, half + 0.08), 8, [122, 88, 62], 0.95);
  }
  for (const side of [-half, half]) {
    line(
      [at(0, side)[0], at(0, side)[1] + 3],
      [at(tiles, side)[0], at(tiles, side)[1] + 3],
      4,
      [58, 36, 32],
      0.75,
    );
    line(at(0, side), at(tiles, side), 4, [150, 116, 104], 1);
    line(at(0, side), at(tiles, side), 1, [206, 178, 160], 1);
  }
  return { key: `${group}/${id}`, png: capPng(png).png, ax, ay };
}

/** Piece `of` the other way round, with a shadow of its own that still falls to the right. */
export function mirrorOf(items, group, id, of) {
  const f = items.find((q) => q.key === `${group}/${of}`),
    { width, height } = f.png,
    png = new PNG({ width, height });
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const k = (y * width + width - 1 - x) * 4;
      f.png.data.copy(png.data, (y * width + x) * 4, k, k + 4);
    }
  const own = { key: `${group}/${id}`, png, ax: width - f.ax, ay: f.ay };
  if (!items.some((q) => q.key === `${f.key}_shade`)) return [own];
  const cast = castOf(png, own.ax, own.ay);
  return [own, { ...cast, key: `${own.key}_shade`, png: capPng(cast.png).png }];
}

/** A finished frame without its clear margin. */
const tight = (f) => ({ ...f, ...trimmed(f.png, f.ax, f.ay) });

/** A line between the tops of two poles: `from` and `to` in world px from the first one's foot, sagging. */
export function wireOf(group, id, { spans, sag, tone }) {
  const xs = spans.flat().filter((_, k) => k % 2 === 0),
    ys = spans.flat().filter((_, k) => k % 2 === 1),
    x0 = Math.min(...xs) - 2,
    y0 = Math.min(...ys) - 2,
    png = new PNG({
      width: Math.ceil((Math.max(...xs) + 2 - x0) * RESOLUTION),
      height: Math.ceil((Math.max(...ys) + sag + 4 - y0) * RESOLUTION),
    });
  png.data.fill(0);
  spans.forEach(([ax, ay, bx, by], n) => {
    const steps = Math.ceil(Math.abs(bx - ax) * RESOLUTION * 2);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps,
        x = Math.round((ax + (bx - ax) * t - x0) * RESOLUTION),
        y = Math.round((ay + (by - ay) * t + (sag + n) * 4 * t * (1 - t) - y0) * RESOLUTION);
      for (let j = 0; j < 3; j++)
        png.data.set([...tone, j === 1 ? 235 : 120], ((y + j) * png.width + x) * 4);
    }
  });
  return { key: `${group}/${id}`, png, ax: -x0 * RESOLUTION, ay: -y0 * RESOLUTION };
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

/**
 * Old snow, `wide` x `high` world px: a sunk crusted heap with a thick lower edge, dirt and needles on
 * it, thin and glassy where it melts, the ground wet round it.
 */
export function snowOf(group, id, [wide, high, seed]) {
  const w = wide * RESOLUTION,
    h = high * RESOLUTION,
    png = new PNG({ width: w, height: h }),
    thick = 6,
    // above 0 on the snow
    on = (x, y) => {
      const u = ((x + 0.5) / w - 0.5) * 3.1,
        v = ((y + 0.5) / h - 0.5) * 3.3;
      return (
        1 -
        Math.hypot(u, v) +
        (noise(x, y * 1.7, 30, seed) - 0.5) * 0.8 +
        (noise(x, y * 1.8, 9, seed + 1) - 0.5) * 0.42 +
        (noise(x, y * 1.8, 4, seed + 3) - 0.5) * 0.22
      );
    };
  png.data.fill(0);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4,
        f = on(x, y);
      if (f > 0) {
        // blue hollows, a lit back, a grey crust that breaks up toward the rim
        const slope = on(x + 5, y + 3) - on(x - 5, y - 3),
          crust = noise(x, y * 1.8, 7, seed + 2),
          dirt = Math.max(0, 0.4 - f) * 1.7 + (crust > 0.72 ? 0.2 : 0),
          light = 0.9 + 0.5 * Math.max(-0.3, Math.min(0.2, slope)) + 0.1 * (crust - 0.5);
        let c = [206, 213, 218];
        if (lot(x >> 1, y >> 1, seed) > 0.994 - 0.04 * dirt) c = [152, 142, 126];
        const grime = [142, 132, 116];
        c = c.map((q, i) => Math.min(220, (q + (grime[i] - q) * Math.min(0.75, dirt)) * light));
        // it melts thin at its rim: the wet ground shows through
        const melt = Math.max(0, Math.min(1, f / 0.09));
        c = c.map((q, i) => q * (0.45 + 0.55 * melt) + [40, 44, 40][i] * 0.55 * (1 - melt));
        png.data.set([...c.map(Math.round), 255], k);
        continue;
      }
      // the thickness of it, in shade, below its edge; then wet dark ground
      let deep = 0;
      for (let d = 1; d <= thick && !deep; d++) if (on(x, y - d) > 0) deep = d;
      if (deep) {
        const q = 1 - deep / (thick * 1.5);
        png.data.set([92 + 52 * q, 108 + 50 * q, 126 + 48 * q, 255].map(Math.round), k);
      } else if (f > -0.5)
        png.data.set([30, 32, 30, Math.round(150 * Math.min(1, (f + 0.5) * 2.2))], k);
    }
  return { key: `${group}/${id}`, png: capPng(png).png, ax: w / 2, ay: h / 2 };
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

/** Whether frame `key` is piece `id` or its shadow. */
const shows = (key, id) => key === id || key === `${id}_shade`;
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
      variants = {},
      trodden = {},
      mist = {},
      cast = false,
      tones = {},
      groups = {},
      mats = {},
      wires = {},
      mirrors = {},
      frost = {},
      parts = [],
      rails = {},
      snow = {},
      sun = {},
    } = JSON.parse(readFileSync(join(dir, 'pieces.json'), 'utf8'));
  const items = sheets.flatMap(({ file, cells, boxes, pieces }) => {
    if (!boxes) return framesOf(join(dir, file), cells, pieces, group, biome, cast);
    const painted = PNG.sync.read(readFileSync(join(dir, file)));
    return pieces.flatMap(([id, width, foot, kind]) => {
      if (!KINDS.includes(kind)) throw Error(`${biome}/${id}: no kind '${kind}'`);
      const [x0, y0, x1, y1] = boxes[id],
        own = new PNG({ width: x1 - x0, height: y1 - y0 });
      PNG.bitblt(painted, own, x0, y0, x1 - x0, y1 - y0, 0, 0);
      return finishSheet(own, 1, [{ id, width, foot, kind }], group);
    });
  });
  for (const [id, of] of Object.entries(legs))
    items.push(
      ...stepsOf(
        items.find((f) => f.key === `${group}/${id}`),
        of,
      ),
    );
  // a piece painted too dull or too bright for the ground it stands on
  for (const [id, tone] of Object.entries(tones)) {
    const { png } = items.find((f) => f.key === `${group}/${id}`);
    for (let k = 0; k < png.data.length; k += 4)
      for (let c = 0; c < 3; c++)
        png.data[k + c] = Math.min(255, Math.round(png.data[k + c] * tone[c]));
  }
  for (const [id, much] of Object.entries(sun)) {
    const f = items.find((q) => q.key === `${group}/${id}`);
    sunOn(f, much);
    f.png = capPng(f.png).png;
  }
  for (const [id, size] of Object.entries(snow)) items.push(snowOf(group, id, size));
  for (const [id, of] of Object.entries(variants)) items.push(...variantOf(items, group, id, of));
  for (const [id, of] of Object.entries(trodden)) items.push(troddenOf(group, id, of));
  for (const [id, size] of Object.entries(mist)) items.push(mistOf(group, id, size));
  for (const [id, of] of Object.entries(rails)) items.push(tight(railsOf(group, id, of)));
  for (const [id, of] of Object.entries(mirrors)) items.push(...mirrorOf(items, group, id, of));
  for (const [id, of] of Object.entries(frost)) items.push(tight(frostOf(group, id, of)));
  if (cast)
    for (const f of items) {
      const own = items.some((q) => q.key === `${f.key}_shade`);
      if (own) f.png = capPng(withContact(f.png, f.ay)).png;
    }
  for (const [id, of] of Object.entries(groups)) items.push(...groupOf(items, group, id, of));
  if (cast) {
    // what is low has its short shadow in its own picture: one sprite, and half the texels drawn
    const low = items.filter((f) => !f.key.endsWith('_shade') && f.ay <= LOW * RESOLUTION);
    for (const f of low) {
      const k = items.findIndex((q) => q.key === `${f.key}_shade`);
      if (k < 0) continue;
      Object.assign(f, under(f, items[k]));
      items.splice(k, 1);
    }
  }
  for (const [id, of] of Object.entries(mats)) items.push(tight(matOf(group, id, of)));
  for (const [id, of] of Object.entries(wires)) items.push(wireOf(group, id, of));
  const packed = items.filter((f) => !parts.some((id) => shows(f.key, `${group}/${id}`))).map(snug),
    { sheet, frames } = packFrames(packed, 2048);
  for (const { key, png } of packed) {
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
