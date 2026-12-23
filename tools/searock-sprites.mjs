#!/usr/bin/env node
/**
 * Cuts the painted sea rocks, sunken stones, reed beds and bursts of spray out of their sheet and
 * packs them into the atlas group `searocks` (`public/assets/searocks.{png,json}`), which
 * src/render/seaRocks.ts places in the sea and in lakes.
 *
 *   node tools/searock-sprites.mjs            # writes the atlas and the footings
 *   node tools/searock-sprites.mjs --check    # builds in memory, exits 1 if the shipped files differ
 *
 * A stone that stands in water has its picture `searocks/<id>`, wet and dark at the foot, and
 * `searocks/<id>_under`, how it goes on below the water, which lies on the water under it. The loose
 * stones of the river banks (tools/bank-sprites.mjs) are here a second time as `searocks/wet_<id>`,
 * with the same two pictures, for those that stand in water.
 *
 * `src/render/water/stoneFeet.json` holds for each stone the points where it meets the water, in
 * tiles from its footing: the water's shader draws the foam round those (shoreFoam.ts).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { capPng } from './atlas-cap.mjs';
import {
  lowerOutline,
  SOURCE_DIR as BANKS,
  SHEET,
  STONES,
  PIECES,
  STONE_PIECES,
} from './bank-sprites.mjs';
import { packFrames } from './illustrated-sprites.mjs';
import { cell, cutCell } from './interface-icons.mjs';
import { SHEETS, SOURCE_DIR as ISLES } from './isle-sprites.mjs';
import { isMain } from './is-main.mjs';
import { lanczos, sharpen } from './resource-icons.mjs';

export const SOURCE = 'assets/source/searocks-2026-12-22/searocks-a1.png';
export const FEET = 'src/render/water/stoneFeet.json';
/** The sheet of the islands' rocks (tools/isle-sprites.mjs). */
const ISLE_ROCKS = 'rocks-a1.png';
/** Texels to a world pixel. */
export const RESOLUTION = 4;
const COLUMNS = 4,
  ROWS = 5;
/**
 * The sheet's cells, row by row: id, kind, width in world px, and how far above the picture's lowest
 * point its footing's middle lies, as a share of the width. A piece named `_x` runs down to the right
 * (along the x axis), `_y` down to the left.
 */
export const CELLS = [
  ['crag', 'stone', 44, 0.2],
  ['ridge_x', 'stone', 42, 0.26],
  ['ridge_y', 'stone', 42, 0.24],
  ['stack', 'stone', 33, 0.22],
  ['knot', 'stone', 32, 0.22],
  ['lean', 'stone', 28, 0.22],
  ['block', 'stone', 23, 0.24],
  ['stub', 'stone', 14, 0.26],
  ['sunk_wide', 'sunken', 44, 0.27],
  ['sunk_loose', 'sunken', 36, 0.28],
  ['sunk_slab', 'sunken', 30, 0.32],
  ['sunk_x', 'sunken', 42, 0.32],
  ['reeds_x', 'reeds', 34, 0.3],
  ['reeds_y', 'reeds', 34, 0.3],
  ['reeds_round', 'reeds', 27, 0.2],
  ['rushes', 'reeds', 22, 0.26],
  ['spray_0', 'spray', 26, 0.12],
  ['spray_1', 'spray', 30, 0.1],
  ['spray_2', 'spray', 27, 0.1],
  ['spray_3', 'spray', 24, 0.14],
].map(([id, kind, width, foot]) => ({ id, kind, width, foot }));

/** The second sheet: great and low rocks, mixed plants and banks, spray that leans, white water. */
export const REEF_SOURCE = 'assets/source/searocks-2026-12-22/reef-a1.png';
export const REEF_CELLS = [
  ['massif', 'stone', 45, 0.24],
  ['slabs_x', 'stone', 44, 0.26],
  ['fallen_y', 'stone', 42, 0.26],
  ['table', 'low', 38, 0.3],
  ['ledges', 'low', 34, 0.3],
  ['wedge', 'low', 28, 0.3],
  ['cobbles', 'low', 34, 0.3],
  ['weedy', 'low', 34, 0.3],
  ['marsh_tall', 'reeds', 34, 0.16],
  ['marsh_low', 'reeds', 29, 0.2],
  ['bank_y', 'bank', 38, 0.34],
  ['bank_x', 'bank', 38, 0.34],
  // the climbing tongue and the curling crest are no use on a rock
  null,
  null,
  ['burst_2', 'spray', 31, 0.12],
  ['burst_3', 'spray', 28, 0.2],
  null,
  null,
  ['burst_0', 'spray', 24, 0.1],
  ['mist', 'mist', 30, 0.3],
].map((c) => c && { id: c[0], kind: c[1], width: c[2], foot: c[3] });

/** Clear texels round every picture: what goes on under water reaches past the stone. */
const PAD = 14;
/** Texels up from its foot a stone is wet, and texels down it shows under the water. */
const WET = 30,
  UNDER = 44;

const blank = (width, height) => {
  const png = new PNG({ width, height });
  png.data.fill(0);
  return png;
};
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (v) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
/** Soft repeatable noise of whole texels, about 0.5. */
function grain(x, y, size, seed) {
  const at = (i, j) => {
      let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 2147483647);
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
    },
    fx = x / size,
    fy = y / size,
    i = Math.floor(fx),
    j = Math.floor(fy),
    u = smooth(fx - i),
    v = smooth(fy - j);
  return (
    (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) +
    (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
  );
}

/** The picture scaled to `width` world px in a padded frame. */
function set(cut, width) {
  const w = Math.round(width * RESOLUTION),
    h = Math.round((cut.height * w) / cut.width),
    out = blank(w + 2 * PAD, h + 2 * PAD);
  PNG.bitblt(lanczos(cut, w, h), out, 0, 0, w, h, PAD, PAD);
  return sharpen(out);
}

/** Every texel of `png` through `paint(r, g, b, a, x, y)`, which gives the new four. */
function repaint(png, paint) {
  const out = blank(png.width, png.height);
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4,
        d = png.data;
      if (d[i + 3]) out.data.set(paint(d[i], d[i + 1], d[i + 2], d[i + 3], x, y), i);
    }
  return out;
}

/** For each texel of a stone, how many texels of it lie below in its column before clear water. */
function heights(png) {
  const { width: w, height: h, data } = png,
    out = new Uint16Array(w * h);
  for (let x = 0; x < w; x++)
    for (let y = h - 1, n = 0; y >= 0; y--) {
      n = data[(y * w + x) * 4 + 3] > 127 ? n + 1 : 0;
      out[y * w + x] = n;
    }
  return out;
}

/**
 * The picture without its painted outline: a texel darker than `below` within `reach` texels of
 * the clear takes the colour of the lighter stone about it.
 */
function unlined(png, below = 46, reach = 5) {
  const { width: w, height: h, data } = png,
    out = blank(w, h),
    luma = (i) => (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) | 0;
  data.copy(out.data);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!data[i + 3]) continue;
      let edge = data[i + 3] < 250;
      for (let k = 1; k <= reach && !edge; k++)
        for (const [dx, dy] of [
          [k, 0],
          [-k, 0],
          [0, k],
          [0, -k],
        ]) {
          const u = x + dx,
            v = y + dy;
          if (u < 0 || v < 0 || u >= w || v >= h || data[(v * w + u) * 4 + 3] < 128) edge = true;
        }
      if (!edge || luma(i) > below) continue;
      const sum = [0, 0, 0];
      let n = 0;
      for (let dy = -9; dy <= 6; dy++)
        for (let dx = -8; dx <= 8; dx++) {
          const u = x + dx,
            v = y + dy;
          if (u < 0 || v < 0 || u >= w || v >= h) continue;
          const j = (v * w + u) * 4;
          if (data[j + 3] < 250 || luma(j) <= below) continue;
          const near = 1 / (1 + dx * dx + dy * dy);
          for (let c = 0; c < 3; c++) sum[c] += data[j + c] * near;
          n += near;
        }
      if (n) for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(sum[c] / n);
    }
  return out;
}

/** The lowest solid row over each column, and whether the stone stands on the ground there. */
function footOf(png) {
  const low = lowerOutline(png);
  return low.map((y, x) => {
    let deepest = y;
    for (let n = -16; n <= 16; n++) deepest = Math.max(deepest, low[x + n] ?? -1);
    // the outline rises at the sides of a boulder: only what is near the lowest close by is a foot
    return { y, stands: y < 0 ? 0 : smooth((26 - (deepest - y)) / 14) };
  });
}

/**
 * The stone as it stands in water: dry above, then dark and wet, then green with weed, and at the
 * very foot blue-green and gone, with no outline, where `underOf` goes on.
 */
export function wetFoot(png, reach = WET) {
  const up = heights(png),
    bare = unlined(png),
    foot = footOf(png);
  return repaint(png, (r0, g0, b0, a, x, y) => {
    const n = up[y * png.width + x],
      at = (y * png.width + x) * 4,
      { stands } = foot[x],
      // each line of the wet wanders on its own
      wander = 0.62 + 0.75 * grain(x, y * 0.5, 15, 3),
      top = reach * wander,
      free = stands * smooth((reach * 0.5 - n) / 5);
    const rgb = [r0, g0, b0].map((v, k) => v * (1 - free) + bare.data[at + k] * free),
      wet = stands * smooth((top - n) / 9),
      weed = stands * smooth((top * 0.52 - n) / 5) * (0.45 + 0.5 * grain(x, y, 6, 5)),
      sunk = stands * smooth((9 - n) / 9),
      light = (rgb[0] + rgb[1] + rgb[2]) / 3;
    let c = rgb.map((v, k) => v * (1 - wet * (0.5 - 0.06 * k)));
    c = c.map((v, k) => v * (1 - weed) + weed * [0.4, 0.62, 0.26][k] * (34 + light * 0.72));
    c = c.map(
      (v, k) => v * (1 - sunk * 0.8) + sunk * 0.8 * [0.3, 0.82, 0.76][k] * (30 + light * 0.75),
    );
    // the foot itself thins out unevenly over what goes on below
    const gone = stands * smooth((2.5 + 7 * grain(x, y, 5, 9) - n) / 5);
    return [...c.map((v) => Math.min(255, Math.round(v))), Math.round(a * (1 - gone))];
  });
}

/**
 * The stone below the water: the same stone again, broader and lower a step at a time, so its own
 * faces go on down, ever softer and more of the water's colour until it is gone. `depth` texels.
 */
export function underOf(png, ax, ay, depth = UNDER) {
  const bare = unlined(png, 52, 7),
    { width: w, height: h } = png,
    out = blank(w, h),
    foot = footOf(png),
    steps = 5;
  // how far below the foot of the stone each texel lies
  const below = new Float32Array(w * h).fill(1e9);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let d = 1e9;
      for (let u = Math.max(0, x - depth); u <= Math.min(w - 1, x + depth); u++) {
        if (!foot[u].stands || foot[u].y < 0) continue;
        const dx = (u - x) * 1.15,
          dy = y - foot[u].y;
        d = Math.min(d, Math.hypot(dx, dy < 0 ? dy * 1.1 : dy));
      }
      below[y * w + x] = d;
    }
  for (let s = steps; s >= 0; s--) {
    const grow = 1 + (0.34 * s) / steps,
      down = (depth * 0.8 * s) / steps,
      soft = Math.round((2.4 * s) / steps);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const sx = Math.round(ax + (x - ax) / grow),
          sy = Math.round(ay + (y - down - ay) / grow);
        const sum = [0, 0, 0, 0];
        let n = 0;
        for (let dy = -soft; dy <= soft; dy++)
          for (let dx = -soft; dx <= soft; dx++) {
            const u = sx + dx,
              v = sy + dy;
            n++;
            if (u < 0 || v < 0 || u >= w || v >= h) continue;
            const j = (v * w + u) * 4,
              a = bare.data[j + 3] / 255;
            for (let c = 0; c < 3; c++) sum[c] += bare.data[j + c] * a;
            sum[3] += a;
          }
        if (sum[3] < 0.02) continue;
        const a = sum[3] / n,
          i = (y * w + x) * 4,
          was = out.data[i + 3] / 255,
          whole = a + was * (1 - a);
        for (let c = 0; c < 3; c++)
          out.data[i + c] = Math.round(
            ((sum[c] / sum[3]) * a + out.data[i + c] * was * (1 - a)) / whole,
          );
        out.data[i + 3] = Math.round(whole * 255);
      }
  }
  // its share that shows, and the light the water takes from it, by how deep it lies
  return repaint(out, (r, g, b, a, x, y) => {
    const d = below[y * w + x] / depth + (grain(x, y, 9, 11) - 0.5) * 0.22,
      t = clamp01(d);
    return [
      Math.round(r * 0.74 * Math.exp(-2.1 * t)),
      Math.round(Math.min(255, g * 0.98 * Math.exp(-0.35 * t) + 10 * t)),
      Math.round(Math.min(255, b * 1.06 * Math.exp(-0.3 * t) + 14 * t)),
      Math.round(a * 0.97 * (1 - smooth(t)) ** 1.15),
    ];
  });
}

/** White water running down the cracks of a stone after a wave has gone over it. */
export function runOf(png) {
  const { width: w, height: h, data } = png,
    up = heights(png),
    out = blank(w, h),
    luma = (x, y) => {
      const i = (y * w + x) * 4;
      return data[i + 3] < 200 ? -1 : data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    };
  const high = Math.max(...up);
  for (let y = 4; y < h - 4; y++)
    for (let x = 6; x < w - 6; x++) {
      const own = luma(x, y),
        n = up[y * w + x];
      if (own < 0 || n < 3 || n > high * 0.72) continue;
      let sum = 0,
        k = 0,
        inside = true;
      for (let dy = -4; dy <= 4; dy += 2)
        for (let dx = -6; dx <= 6; dx += 2) {
          const v = luma(x + dx, y + dy);
          if (v < 0) inside = false;
          else {
            sum += v;
            k++;
          }
        }
      if (!inside) continue;
      // a joint is darker than the faces by it
      const joint = smooth((sum / k - own - 9) / 12),
        a =
          joint *
          smooth((grain(x, y * 0.3, 11, 17) - 0.36) / 0.14) *
          smooth((high * 0.72 - n) / 12);
      if (a > 0.05) out.data.set([228, 240, 240, Math.round(a * 235)], (y * w + x) * 4);
    }
  return out;
}

/** The foam at the foot of a stone where no shader draws it: a broken line and a few flecks. */
export function footFoam(png) {
  const { width: w, height: h } = png,
    foot = footOf(png),
    out = blank(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let d = 1e9;
      for (let u = Math.max(0, x - 14); u <= Math.min(w - 1, x + 14); u++)
        if (foot[u].stands > 0.4) d = Math.min(d, Math.hypot(u - x, (y - foot[u].y) * 1.5));
      const n = grain(x, y * 1.6, 9, 21),
        line = smooth((2.5 + 5 * (n - 0.3) - d) / 2) * smooth((n - 0.3) / 0.15),
        fleck = smooth((grain(x, y * 2, 5, 23) - 0.66) / 0.1) * smooth((13 - d) / 6),
        a = Math.max(line * 0.9, fleck * 0.55);
      if (a > 0.05) out.data.set([222, 236, 233, Math.round(a * 235)], (y * w + x) * 4);
    }
  return out;
}

/** The single stones of a picture of several, each cut out, largest first. */
export function singles(png, least = 60) {
  const { width: w, height: h, data } = png,
    seen = new Uint8Array(w * h),
    out = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || data[s * 4 + 3] < 128) continue;
    const list = [s];
    seen[s] = 1;
    let x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0;
    for (let k = 0; k < list.length; k++) {
      const x = list[k] % w,
        y = (list[k] / w) | 0;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const u = x + dx,
          v = y + dy,
          i = v * w + u;
        if (u < 0 || v < 0 || u >= w || v >= h || seen[i] || data[i * 4 + 3] < 128) continue;
        seen[i] = 1;
        list.push(i);
      }
    }
    if (list.length < least) continue;
    const cut = blank(x1 - x0 + 1, y1 - y0 + 1);
    for (const i of list) {
      const x = (i % w) - x0,
        y = ((i / w) | 0) - y0;
      data.copy(cut.data, (y * cut.width + x) * 4, i * 4, i * 4 + 4);
    }
    out.push({ cut, size: list.length });
  }
  return out.sort((a, b) => b.size - a.size).map((o) => o.cut);
}
/** How many single stones lie on the bottom, `bit_0` the largest. */
export const BITS = 16;

/** Where a stone meets the water: points of its lower outline, in tiles from its footing. */
export function feetOf(png, ax, ay) {
  const low = lowerOutline(png),
    solid = low.map((y, x) => [x, y]).filter(([, y]) => y >= 0),
    out = [];
  // the outline rises at the sides of a boulder: only what is near the lowest close by is a foot
  const every = 9;
  for (let k = 0; k < solid.length; k += every) {
    const [x, y] = solid[k];
    let deepest = y;
    for (let n = -14; n <= 14; n++) deepest = Math.max(deepest, low[x + n] ?? -1);
    if (deepest - y > 9) continue;
    const px = (x + 0.5 - ax) / RESOLUTION,
      py = (y - 1 - ay) / RESOLUTION;
    out.push(px / 64 + py / 32, py / 32 - px / 64);
  }
  return out.map((v) => Math.round(v * 1000) / 1000);
}

/** Stone in the colours of the rocks, whatever it was painted in. */
const greyed = (png) =>
  repaint(png, (r, g, b, a) => {
    const l = clamp01(((r + g + b) / 3 - 30) / 105);
    return [16 + 126 * l ** 1.25, 22 + 124 * l ** 1.25, 24 + 110 * l ** 1.25, a].map(Math.round);
  });
/** From the shade to the lit top: the cream and brown of the islands' rocks. */
const CREAM = [
  [34, 33, 34],
  [92, 84, 72],
  [158, 142, 112],
  [226, 207, 166],
];
/** The dark rock of the sheets in the sun of the beaches, with some moss and lichen on its tops. */
const sunned = (png) =>
  repaint(png, (r, g, b, a, x, y) => {
    const l = clamp01(((r + g + b) / 3 - 22) / 112) ** 1.22 * 3,
      k = Math.min(2, Math.floor(l)),
      t = l - k,
      ramp = CREAM[k].map((v, c) => v * (1 - t) + CREAM[k + 1][c] * t),
      // what was painted greener or more ochre than the stone stays so
      own = [r, g, b].map((v) => v - (r + g + b) / 3 + (ramp[0] + ramp[1] + ramp[2]) / 3),
      green = clamp01((Math.min(g, r + 12) - b - 22) / 22),
      stone = ramp.map((v, c) => v * (0.8 - 0.5 * green) + own[c] * (0.2 + 0.5 * green)),
      top = smooth((l - 1.5) / 0.7),
      moss =
        top *
        smooth((grain(x, y * 1.4, 13, 51) - 0.6) / 0.12) *
        smooth((grain(x, y, 4, 53) - 0.3) / 0.3),
      gold = top * smooth((grain(x, y * 1.3, 8, 57) - 0.7) / 0.1) * 0.5;
    return [
      ...stone.map((v, c) => {
        const m = v * (1 - 0.6 * moss) + 0.6 * moss * [0.62, 0.68, 0.3][c] * v * 1.05;
        return Math.min(
          255,
          Math.round(m * (1 - gold) + gold * [208, 164, 92][c] * (0.4 + 0.2 * l)),
        );
      }),
      a,
    ];
  });
/** White water in the greys the atlas may have; `flat` texels of its foot are torn away. */
const whitened = (png, flat = 0) => {
  const up = heights(png);
  return repaint(png, (r, g, b, a, x, y) => {
    const l = (r + g + b) / 765,
      n = up[y * png.width + x],
      torn = flat ? smooth((n - flat * (0.2 + 1.3 * grain(x, y, 7, 31))) / 5) : 1;
    return [178 + 57 * l ** 0.7, 208 + 34 * l ** 0.7, 212 + 28 * l ** 0.7, a * torn].map(
      Math.round,
    );
  });
};

/** The frames of the sheets and of the banks' stones, and the feet. */
export function build(sheet, reef, banks, stones, isle) {
  const items = [],
    feet = {};
  const add = (key, png, ax, ay) =>
    items.push({ key: `searocks/${key}`, png: capPng(png).png, ax, ay });
  const stone = (id, png, foot, reach, depth, own) => {
    const ax = png.width / 2 + depth * 0.5,
      ay = png.height - PAD - Math.round(foot * RESOLUTION);
    // room below and at the sides for what goes on under water
    const wide = blank(png.width + depth, png.height + depth);
    PNG.bitblt(png, wide, 0, 0, png.width, png.height, depth / 2, 0);
    add(id, wetFoot(png, reach), png.width / 2, ay);
    add(`${id}_under`, underOf(wide, ax, ay, depth), ax, ay);
    if (own) {
      add(`${id}_foam`, footFoam(wide), ax, ay);
      add(`${id}_run`, runOf(png), png.width / 2, ay);
    }
    feet[id] = feetOf(png, png.width / 2, ay);
  };
  const bits = [];
  const piece = (from, p, i) => {
    if (!p) return;
    const cut = cutCell(cell(from, COLUMNS, ROWS, i));
    if (p.kind === 'sunken') {
      bits.push(...singles(greyed(set(cut, p.width))));
      return;
    }
    const png = set(cut, p.width),
      ax = png.width / 2,
      ay = png.height - PAD - Math.round(p.foot * p.width * RESOLUTION);
    if (p.kind === 'stone') return stone(p.id, sunned(png), p.foot * p.width, WET, UNDER, true);
    if (p.kind === 'low') return stone(p.id, sunned(png), p.foot * p.width, 14, 30, false);
    if (p.kind === 'spray')
      return add(p.id, whitened(png, p.id.startsWith('spray') ? 26 : 12), ax, ay);
    if (p.kind === 'mist')
      return add(
        p.id,
        repaint(png, (r, g, b, a, x, y) => {
          const d = Math.hypot(
            (x - ax) / (png.width / 2 - PAD),
            (y - png.height / 2) / (png.height / 2 - PAD),
          );
          return [
            226,
            238,
            238,
            Math.round(150 * smooth((1 - d) / 0.9) * (0.5 + 0.9 * grain(x, y, 17, 41))),
          ];
        }),
        ax,
        ay,
      );
    if (p.kind === 'bank') return add(p.id, png, ax, ay);
    // reeds: the painted fringe of water at their foot goes, the water's own drawing is there
    add(
      p.id,
      repaint(png, (r, g, b, a) => (b > g * 0.98 && b > r * 1.25 ? [r, g, b, 0] : [r, g, b, a])),
      ax,
      ay,
    );
  };
  CELLS.forEach((p, i) => piece(sheet, p, i));
  REEF_CELLS.forEach((p, i) => piece(reef, p, i));
  bits
    .sort((a, b) => b.width * b.height - a.width * a.height)
    // evenly through the sizes
    .filter(
      (_, k) => Math.floor((k * BITS) / bits.length) !== Math.floor(((k - 1) * BITS) / bits.length),
    )
    .forEach((cut, k) => {
      const out = blank(cut.width + 2 * PAD, cut.height + 2 * PAD);
      PNG.bitblt(cut, out, 0, 0, cut.width, cut.height, PAD, PAD);
      add(`bit_${k}`, unlined(out, 62, 3), out.width / 2, out.height / 2);
    });
  for (const [from, list] of [
    [banks, PIECES],
    [stones, STONE_PIECES],
  ])
    list.forEach((p, i) => {
      if (!p.stone) return;
      const tone = p.plain ? 0.92 : 0.84,
        png = repaint(set(cutCell(cell(from, 4, 4, i)), p.width), (r, g, b, a) =>
          [r * tone, g * tone, b * tone * 1.02, a].map(Math.round),
        );
      stone(`wet_${p.id}`, png, p.foot * p.width, 16, 24, false);
    });
  // the islands' own rocks where they stand in water: the same foot and the same way down
  const own = SHEETS.find((o) => o.file === ISLE_ROCKS);
  own.pieces.forEach((p, i) => {
    const png = repaint(
      set(cutCell(cell(isle, own.cells, own.cells, i)), p.width),
      (r, g, b, a) => [
        Math.min(255, Math.round(r * 1.13)),
        Math.min(255, Math.round(g * 1.08)),
        b,
        a,
      ],
    );
    stone(`wet_isle_${p.id}`, png, p.foot * p.width, 22, UNDER, false);
    const at = items.length;
    add(`wet_isle_${p.id}_run`, runOf(png), png.width / 2, items[at - 2].ay);
  });
  return { items, feet };
}

/** The feet as the repository formats a file: numbers filled into lines of at most 100. */
export function feetJson(feet) {
  const rows = Object.entries(feet).map(([id, at], k, all) => {
    const comma = k < all.length - 1 ? ',' : '',
      short = `  "${id}": [${at.join(', ')}]${comma}`;
    if (short.length <= 100) return short;
    const lines = [''];
    at.forEach((v, n) => {
      const word = `${v}${n < at.length - 1 ? ',' : ''}`,
        line = lines[lines.length - 1];
      if (!line) lines[lines.length - 1] = `    ${word}`;
      else if (line.length + 1 + word.length <= 100) lines[lines.length - 1] = `${line} ${word}`;
      else lines.push(`    ${word}`);
    });
    return `  "${id}": [\n${lines.join('\n')}\n  ]${comma}`;
  });
  return `{\n${rows.join('\n')}\n}\n`;
}

export function run({ check = false } = {}) {
  const read = (path) => PNG.sync.read(readFileSync(path)),
    { items, feet } = build(
      read(SOURCE),
      read(REEF_SOURCE),
      read(join(BANKS, SHEET)),
      read(join(BANKS, STONES)),
      read(join(ISLES, ISLE_ROCKS)),
    ),
    { sheet, frames } = packFrames(items, 2048),
    text = JSON.stringify({ resolution: RESOLUTION, frames }, null, 2) + '\n',
    feetText = feetJson(feet),
    png = 'public/assets/searocks.png',
    json = 'public/assets/searocks.json';
  if (check) {
    const same = (path, t) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n') === t,
      was = read(png);
    return {
      sheet,
      same:
        same(json, text) &&
        same(FEET, feetText) &&
        was.width === sheet.width &&
        Buffer.compare(was.data, sheet.data) === 0,
    };
  }
  writeFileSync(png, PNG.sync.write(sheet));
  writeFileSync(json, text);
  writeFileSync(FEET, feetText);
  return { same: false, sheet };
}

if (isMain(import.meta.url)) {
  const check = process.argv.includes('--check'),
    { same, sheet } = run({ check });
  if (check) {
    console.log(same ? 'searocks are up to date' : 'searocks differ from the sheet');
    process.exit(same ? 0 : 1);
  }
  console.log(`searocks: ${sheet.width}x${sheet.height}`);
}
