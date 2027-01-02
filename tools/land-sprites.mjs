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
 * lies (a share of the width), and its kind: `small` (its contact shadow is in the picture), `bush` (the
 * same, but none clings to the leaves that hang over the ground at its sides), `tall`
 * (it throws a shadow, `_shade`), `trunk` (tall, standing on the foot of its trunk), `tree` (the same without a
 * shadow: it has a pool of shade, src/render/land/under.ts), `crown` (a tree of a stand, that shades the crowns
 * behind it) or `part` (no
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

const KINDS = ['small', 'bush', 'tall', 'trunk', 'tree', 'crown', 'part', 'beast', 'post', 'sod'];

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

/** Texels round a crown over which its shade falls on the one behind it, and how dark that is beside it. */
const HALO = 9,
  HALO_DARK = 0.66,
  HALO_TONE = [14, 22, 24];
/** World px to a side of a cell of the shade, and of one the crown fills. */
const CELL = 8,
  FULL = 4;
/**
 * The shade tree `f` of a stand throws on the crowns behind it, as a picture of its own at half the size (one
 * texel to a pixel at the sharp scale): soft, deepest right at its edge, and none round the trunk, which stands on
 * the ground. It may fall on a crown alone and never on grass, snow or water, so the game lays it by cells (`cells`:
 * those that hold any, in steps from the foot) where another crown fills them (`solid` of that one: how far its
 * leaves close left and right, row over row from the foot up). See src/render/land/crownRim.ts.
 */
export function rimOf(f) {
  const { width: w, height: h, data } = f.png,
    side = CELL * RESOLUTION,
    up = (v) => Math.ceil(v / side) * side,
    L = up(f.ax + HALO),
    T = up(f.ay + HALO),
    W = L + up(w - f.ax + HALO),
    H = T + up(h - f.ay),
    dx = L - f.ax,
    dy = T - f.ay,
    opaque = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > 127;
  let top = h,
    low = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (opaque(x, y)) {
        top = Math.min(top, y);
        low = y;
      }
  // how far each texel is from the tree, by two sweeps
  const far = new Float32Array(W * H).fill(1e6);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (opaque(x, y)) far[(y + dy) * W + x + dx] = 0;
  const sweep = (way) => {
    for (let n = 0; n < W * H; n++) {
      const k = way > 0 ? n : W * H - 1 - n,
        x = k % W,
        y = Math.floor(k / W);
      for (const [dx, dy] of [
        [-way, 0],
        [0, -way],
        [-way, -way],
        [way, -way],
      ]) {
        const a = x + dx,
          b = y + dy;
        if (a >= 0 && b >= 0 && a < W && b < H)
          far[k] = Math.min(far[k], far[b * W + a] + Math.hypot(dx, dy));
      }
    }
  };
  sweep(1);
  sweep(-1);
  const png = new PNG({ width: W / 2, height: H / 2 }),
    cells = [];
  png.data.fill(0);
  for (let b = 0; b < H; b += side)
    for (let a = 0; a < W; a += side) {
      let any = false;
      for (let y = b; y < b + side; y += 2)
        for (let x = a; x < a + side; x += 2) {
          let sum = 0,
            out = false;
          for (const k of [y * W + x, y * W + x + 1, (y + 1) * W + x, (y + 1) * W + x + 1]) {
            if (far[k] >= HALO) continue;
            out ||= far[k] > 0;
            const high = (low + dy - Math.floor(k / W)) / (low - top);
            sum +=
              HALO_DARK *
              (1 - far[k] / HALO) ** 1.4 *
              Math.min(1, Math.max(0, (high - 0.34) / 0.16));
          }
          if (sum < 0.08) continue;
          any ||= out;
          png.data.set(
            [...HALO_TONE, Math.round((sum / 4) * 255)],
            ((y / 2) * (W / 2) + x / 2) * 4,
          );
        }
      if (any) cells.push((a - L) / side, (b - T) / side);
    }
  // rows of the crown that are closed, from the foot up
  const step = FULL * RESOLUTION,
    solid = [];
  for (let y = f.ay - step; y > -step; y -= step) {
    let best = [0, 0],
      from = null;
    for (let x = -up(f.ax); x <= w - f.ax + step; x += step) {
      let n = 0;
      for (let v = 0; v < step; v++)
        for (let u = 0; u < step; u++) if (opaque(x + u + f.ax, y + v)) n++;
      const full = n > 0.86 * step * step;
      if (full) from ??= x / step;
      else if (from !== null) {
        if (x / step - from > best[1] - best[0]) best = [from, x / step];
        from = null;
      }
    }
    solid.push(...best);
  }
  return { key: `${f.key}_rim`, png: capPng(png).png, ax: L / 2, ay: T / 2, cells, solid };
}
/**
 * The frame with its foot on a whole `step` of texels and a size in such steps, `high` of them or a multiple
 * of it from top to bottom. Packed so, a picture drawn at half its size (at a quarter for a step of 4) has
 * the same texels together on each pixel, and its leaves stay as sharp as they were painted.
 */
export function even(f, step = 2, high = 1) {
  const up = (v, n) => Math.ceil(v / n) * n,
    ax = Math.round(f.ax),
    ay = Math.round(f.ay),
    l = up(ax, step) - ax,
    below = up(f.png.height - ay, step),
    h = up(up(ay, step) + below, step * high),
    t = h - below - ay,
    png = new PNG({ width: up(f.png.width + l, step), height: h });
  png.data.fill(0);
  PNG.bitblt(f.png, png, 0, 0, f.png.width, f.png.height, l, t);
  return { ...f, png, ax: ax + l, ay: ay + t };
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
        : kind === 'tree' || kind === 'crown'
          ? 'trunk'
          : kind === 'beast' || kind === 'post'
            ? 'tall'
            : kind,
      own = cell(from, cells, cells, i),
      list = [{ id, width, foot: held ? 0.2 : foot, kind: as }],
      frames = finishSheet(/^birch/.test(id) ? withoutScraps(own) : own, 1, list, group);
    if (kind === 'tree') return [frames[0]];
    if (kind === 'crown') return [{ ...frames[0], stands: true }];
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

/** Bands a picture is cut out in, and the share of its frame that has to go for it to be worth it. */
const BANDS = 7,
  WORTH = 0.12;
/** How far the paint reaches left and right in each band, shares of the width; null for a full frame. They lie
 * on whole `step`s of texels, if one is given. */
export function cutOf({ width: w, height: h, data }, step = 0) {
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
    if (step) {
      const e = ends[j];
      e[0] = Math.floor(e[0] / step) * step;
      e[1] = Math.ceil(e[1] / step) * step;
    }
  }
  for (let j = 0; j < BANDS; j++) {
    const at = (k, q) =>
      Math[q ? 'max' : 'min'](ends[Math.max(0, k - 1)][q], ends[Math.min(BANDS - 1, k)][q]);
    area += (at(j, 1) - at(j, 0) + at(j + 1, 1) - at(j + 1, 0)) / 2 / w / BANDS;
  }
  if (1 - area < WORTH) return null;
  if (step) return ends.flat().map((x) => x / w);
  return ends
    .flat()
    .map((x, q) => (q % 2 ? Math.ceil((x / w) * 1e4) : Math.floor((x / w) * 1e4)) / 1e4);
}

/** The biomes that have a folder of their own. */
export const biomes = (source = 'assets/source') =>
  readdirSync(source)
    .filter((d) => d.startsWith('land-') && existsSync(join(source, d, 'pieces.json')))
    .map((d) => d.slice(5));

/** Texels of an `exact` picture that go together: a pixel of the screen at zoom 1. */
const STEP = 4;
/**
 * Builds one biome's atlas; writes it unless `check` is set. What its sheets call `exact` (trees drawn at the
 * size they are painted for) goes on a page of its own, which the game reads texel by texel
 * (`AtlasRegistry.sharpen`).
 */
export function run(
  biome,
  { source = 'assets/source', assets = 'public/assets', check = false } = {},
) {
  const dir = join(source, `land-${biome}`),
    group = `land_${biome}`,
    { sheets, even: paired } = JSON.parse(readFileSync(join(dir, 'pieces.json'), 'utf8'));
  const read = (exact) =>
      sheets
        .filter((s) => !!s.exact === exact)
        .flatMap(({ file, cells, pieces }) =>
          framesOf(join(dir, file), cells, pieces, group, biome)
            .map(snug)
            .map((f) => (exact ? even(f, STEP, BANDS) : paired ? even(f) : f))
            .flatMap((f) => (f.stands && exact ? [f, rimOf(f)] : [f])),
        ),
    own = read(true),
    pages = [[group, read(false), {}]];
  if (own.length) {
    pages[0][2] = { pages: 2 };
    pages.push([`${group}-2`, own, { exact: true }]);
  }
  let same = true;
  for (const [name, items, how] of pages) {
    const { sheet, frames } = packFrames(items, 2048);
    for (const { key, png, cells, solid } of items) {
      if (cells) {
        Object.assign(frames[key], { cells, solid });
        continue;
      }
      const cut = cutOf(png, how.exact ? STEP : 0);
      if (cut) frames[key].cut = cut;
    }
    const text = JSON.stringify({ resolution: RESOLUTION, ...how, frames }, null, 2) + '\n',
      png = join(assets, `${name}.png`),
      json = join(assets, `${name}.json`);
    if (check) {
      const shipped = existsSync(png) && PNG.sync.read(readFileSync(png));
      same &&=
        !!shipped &&
        shipped.width === sheet.width &&
        Buffer.compare(shipped.data, sheet.data) === 0 &&
        readFileSync(json, 'utf8').replaceAll('\r\n', '\n') === text;
      continue;
    }
    writeFileSync(png, PNG.sync.write(sheet));
    writeFileSync(json, text);
  }
  return { items: pages.flatMap((p) => p[1]), same: check && same };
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
