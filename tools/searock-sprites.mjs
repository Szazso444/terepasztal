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
  foamOf,
  lowerOutline,
  SOURCE_DIR as BANKS,
  SHEET,
  STONES,
  PIECES,
  STONE_PIECES,
} from './bank-sprites.mjs';
import { packFrames } from './illustrated-sprites.mjs';
import { cell, cutCell } from './interface-icons.mjs';
import { isMain } from './is-main.mjs';
import { lanczos, sharpen } from './resource-icons.mjs';
import { readSheet } from './sheet.mjs';

export const SOURCE = 'assets/source/searocks-2026-12-22/searocks-a1.png';
export const FEET = 'src/render/water/stoneFeet.json';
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

/** Clear texels round every picture: what goes on under water reaches past the stone. */
const PAD = 14;
/** Texels up from its lower outline a stone is wet, and texels down it shows under the water. */
const WET = 22,
  UNDER = 30;
/** What water does to the colour of a stone in it, close under the surface and deeper. */
const SHALLOW = [38, 92, 94],
  DEEP = [30, 104, 112];

const blank = (width, height) => {
  const png = new PNG({ width, height });
  png.data.fill(0);
  return png;
};

/** The picture scaled to `width` world px in a padded frame. */
function set(cut, width) {
  const w = width * RESOLUTION,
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

/** The stone with a dark wet foot and a rim of weed. */
export function wetFoot(png, reach = WET) {
  const up = heights(png);
  return repaint(png, (r, g, b, a, x, y) => {
    const n = up[y * png.width + x],
      // the wet edge is uneven
      top = reach * (0.75 + 0.35 * Math.sin(x * 0.21) * Math.sin(x * 0.083 + 1.3)),
      t = Math.max(0, Math.min(1, (top - n) / 7)),
      weed = n < top * 0.5 ? 0.62 : 0;
    const wet = [r * 0.5, g * 0.6 + 4, b * 0.6 + 4].map(
      (v, k) => v * (1 - weed) + weed * [52, 72, 36][k] * (0.6 + (r + g + b) / 380),
    );
    return [r, g, b].map((v, k) => Math.round(v * (1 - t) + wet[k] * t)).concat(a);
  });
}

/** The stone below the water: its own faces drawn on downward, ever more of the water's colour. */
export function underOf(png, depth = UNDER) {
  const low = lowerOutline(png),
    out = blank(png.width, png.height),
    { width: w, height: h, data } = png;
  for (let x = 0; x < w; x++) {
    if (low[x] < 0) continue;
    // a neighbour that reaches lower stands before this column
    let foot = low[x];
    for (let k = -2; k <= 2; k++) foot = Math.max(foot, (low[x + k] ?? -1) - Math.abs(k) * 2);
    for (let n = -3; n < depth; n++) {
      // the ripples bend what lies below, more the deeper it is
      const y = foot + n;
      if (y < 0 || y >= h) continue;
      const bend = Math.round(Math.sin(y * 0.55) * Math.max(0, n) * 0.08),
        fx = Math.max(0, Math.min(w - 1, x + bend)),
        from = low[fx] < 0 ? -1 : low[fx] - 3 - Math.abs(n);
      if (from < 0 || data[(from * w + fx) * 4 + 3] < 128) continue;
      const i = (from * w + fx) * 4,
        t = Math.max(0, n) / depth,
        lit = (data[i] + data[i + 1] + data[i + 2]) / 3 / 110,
        c = SHALLOW.map((v, k) => (v * (1 - t) + DEEP[k] * t) * (0.55 + 0.45 * lit));
      out.data.set(
        [...c.map((v) => Math.min(255, Math.round(v))), Math.round(225 * (1 - t) ** 1.2)],
        (y * w + x) * 4,
      );
    }
  }
  return out;
}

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

/** The frames of the sheet and of the banks' stones, and the feet. */
export function build(sheet, banks, stones) {
  const items = [],
    feet = {};
  const add = (key, png, ax, ay) =>
    items.push({ key: `searocks/${key}`, png: capPng(png).png, ax, ay });
  const stone = (id, png, foot, reach, depth) => {
    const ax = png.width / 2,
      ay = png.height - PAD - Math.round(foot * RESOLUTION);
    add(id, wetFoot(png, reach), ax, ay);
    // the frame of what lies below is as much longer
    const low = blank(png.width, png.height + depth);
    PNG.bitblt(png, low, 0, 0, png.width, png.height, 0, 0);
    add(`${id}_under`, underOf(low, depth), ax, ay);
    // for the rocks past the map's edge, and where the water has no shader
    if (!id.startsWith('wet_')) add(`${id}_foam`, foamOf(png), ax, ay);
    feet[id] = feetOf(png, ax, ay);
  };
  CELLS.forEach((p, i) => {
    const png = set(cutCell(cell(sheet, COLUMNS, ROWS, i)), p.width),
      ax = png.width / 2,
      ay = png.height - PAD - Math.round(p.foot * p.width * RESOLUTION);
    if (p.kind === 'stone') {
      // a shade warmer and lighter than painted: the sun of the game's ground is on the tops
      const lit = repaint(png, (r, g, b, a) => {
        const l = Math.min(1, (r + g + b) / 420);
        return [r * (1.04 + 0.16 * l), g * (1.03 + 0.11 * l), b * (1 + 0.02 * l), a].map((v) =>
          Math.min(255, Math.round(v)),
        );
      });
      return stone(p.id, lit, p.foot * p.width, WET, UNDER);
    }
    if (p.kind === 'sunken')
      // below the surface: seen through the water, the lower parts more so
      return add(
        p.id,
        repaint(png, (r, g, b, a) =>
          [r * 0.7 + 14, g * 0.72 + 38, b * 0.72 + 40, a * 0.74].map(Math.round),
        ),
        ax,
        ay,
      );
    if (p.kind === 'spray')
      return add(
        p.id,
        repaint(png, (r, g, b, a) => {
          const l = (r + g + b) / 765;
          return [178 + 57 * l ** 0.7, 208 + 34 * l ** 0.7, 212 + 28 * l ** 0.7, a].map(Math.round);
        }),
        ax,
        ay,
      );
    // reeds: the painted fringe of water at their foot goes, the water's own drawing is there
    add(
      p.id,
      repaint(png, (r, g, b, a) => (b > g * 0.98 && b > r * 1.25 ? [r, g, b, 0] : [r, g, b, a])),
      ax,
      ay,
    );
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
      stone(`wet_${p.id}`, png, p.foot * p.width, 13, 18);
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
    { items, feet } = build(read(SOURCE), read(join(BANKS, SHEET)), read(join(BANKS, STONES))),
    { sheet, frames } = packFrames(items, 2048),
    text = JSON.stringify({ resolution: RESOLUTION, frames }, null, 2) + '\n',
    feetText = feetJson(feet),
    png = 'public/assets/searocks.png',
    json = 'public/assets/searocks.json';
  if (check) {
    const same = (path, t) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n') === t,
      was = readSheet(png);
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
