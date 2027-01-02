#!/usr/bin/env node
/**
 * Packs the moving pantographs into the atlas group `pantograph`
 * (`public/assets/pantograph.{png,json}`), which src/render/pantograph.ts sets on the engines.
 *
 *   node tools/pantograph-sprites.mjs --from <folder>   # sheets of the pictures of a new render
 *   node tools/pantograph-sprites.mjs                   # writes the atlas from the sheets
 *   node tools/pantograph-sprites.mjs --check           # builds in memory, exits 1 if the shipped atlas differs
 *
 * The pictures are drawn by tools/asset-pipeline/electric/pantograph.py from a model made in code.
 * A frame is `pantograph/<arm|diamond>_<heading>_<step>` or `pantograph/base_<heading>`, anchored on
 * the middle of its feet; PANTOGRAPH in src/art/electric.ts says what headings and steps are. The
 * diamond and the base look the same from both ends: their second half turn is the first again.
 *
 * On the way each picture gets its edges (`edged`): a dark contour below and to the right, a light rim
 * towards the upper-left light, so that thin bars read against grass and roofs alike.
 *
 * pngjs only.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { capPng } from './atlas-cap.mjs';
import { packFrames } from './illustrated-sprites.mjs';
import { isMain } from './is-main.mjs';
import { readSheet } from './sheet.mjs';

export const SOURCE_DIR = 'assets/source/pantograph-2026-12-24';
const ATLAS = 'public/assets/pantograph';
/** Texels to a world pixel. */
export const RESOLUTION = 4;
export const HEADINGS = 48;
const KINDS = ['arm', 'diamond', 'base'];

/** The loose pictures of a render, laid into one sheet to a kind with a table beside it. */
export function gather(from, to = SOURCE_DIR) {
  mkdirSync(to, { recursive: true });
  for (const kind of KINDS) {
    const items = readdirSync(join(from, kind))
      .filter((f) => f.endsWith('.png'))
      .sort()
      .map((f) => ({
        key: f.slice(0, -4),
        png: PNG.sync.read(readFileSync(join(from, kind, f))),
        ...JSON.parse(readFileSync(join(from, kind, f.replace('.png', '.json')), 'utf8')),
      }));
    const { sheet, frames } = packFrames(items, 2048);
    writeFileSync(join(to, `${kind}.png`), PNG.sync.write(sheet));
    writeFileSync(join(to, `${kind}.json`), JSON.stringify(frames) + '\n');
  }
}

/** The contour's dark and the rim's light, and how much of each an edge texel takes. */
const CONTOUR = [30, 34, 40],
  RIM = [206, 216, 222],
  CONTOUR_SHARE = 0.85,
  RIM_SHARE = 0.6;

/** `png` with a dark lower and right contour and a light upper and left rim on its metal. */
export function edged(png) {
  const { width, height, data } = png,
    out = new PNG({ width, height }),
    solid = (x, y) =>
      x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] > 110;
  data.copy(out.data);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!solid(x, y)) continue;
      if (solid(x, y + 1) && solid(x, y - 1) && solid(x + 1, y) && solid(x - 1, y)) continue;
      // which way the edge faces, off a patch round it: a slanted bar's steps then agree
      let nx = 0,
        ny = 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++)
          if (!solid(x + dx, y + dy)) {
            nx += dx;
            ny += dy;
          }
      const light = -(nx * 0.5 + ny * 0.87),
        i = (y * width + x) * 4;
      // the red insulators keep their own upper edge
      if (light > 0 && data[i] - data[i + 2] >= 24) continue;
      const [paint, share] = light > 0 ? [RIM, RIM_SHARE] : [CONTOUR, CONTOUR_SHARE];
      for (let c = 0; c < 3; c++)
        out.data[i + c] = Math.round(data[i + c] * (1 - share) + paint[c] * share);
    }
  return out;
}

/** Every frame of the atlas, { key, png, ax, ay }. */
export function pantographFrames(source = SOURCE_DIR) {
  const items = [];
  for (const kind of KINDS) {
    const sheet = PNG.sync.read(readFileSync(join(source, `${kind}.png`)));
    const frames = JSON.parse(readFileSync(join(source, `${kind}.json`), 'utf8'));
    for (const [name, { x, y, w, h, ax, ay }] of Object.entries(frames)) {
      const cut = new PNG({ width: w, height: h });
      PNG.bitblt(sheet, cut, x, y, w, h, 0, 0);
      const { png } = capPng(edged(cut));
      const [heading, step] = name.split('-').map(Number);
      const turns = kind === 'arm' ? [heading] : [heading, heading + HEADINGS / 2];
      for (const k of turns)
        items.push({
          key: `pantograph/${kind}_${k}${step === undefined ? '' : `_${step}`}`,
          png,
          ax,
          ay,
        });
    }
  }
  return items;
}

/** Builds the atlas; writes it unless `check` is set. */
export function run({ source = SOURCE_DIR, atlas = ATLAS, check = false } = {}) {
  const { sheet, frames } = packFrames(pantographFrames(source), 2048);
  const text = JSON.stringify({ resolution: RESOLUTION, frames }) + '\n';
  if (check) {
    const shipped = readSheet(`${atlas}.png`);
    const same =
      readFileSync(`${atlas}.json`, 'utf8') === text &&
      shipped.width === sheet.width &&
      Buffer.compare(shipped.data, sheet.data) === 0;
    return { same, sheet };
  }
  writeFileSync(`${atlas}.png`, PNG.sync.write(sheet));
  writeFileSync(`${atlas}.json`, text);
  return { same: false, sheet };
}

if (isMain(import.meta.url)) {
  const from = process.argv.indexOf('--from');
  if (from > 0) gather(process.argv[from + 1]);
  const check = process.argv.includes('--check');
  const { same, sheet } = run({ check });
  if (check) {
    console.log(same ? 'pantograph is up to date' : 'pantograph differs from its sheets');
    process.exit(same ? 0 : 1);
  }
  console.log(`pantograph: ${sheet.width}x${sheet.height}`);
}
