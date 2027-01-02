#!/usr/bin/env node
/**
 * Packs the boats that sail into the atlas group `boats` (`public/assets/boats.{png,json}`), which
 * src/render/riverBankView.ts draws on the courses of src/render/sailing.ts.
 *
 *   node tools/boat-sprites.mjs            # writes the boats atlas
 *   node tools/boat-sprites.mjs --check    # builds in memory, exits 1 if the shipped atlas differs
 *
 * The pictures are drawn by tools/asset-pipeline/boats/render.py from models made in code: a sheet
 * of HEADINGS frames to a boat, heading 0 along the map's +x, going on toward +y. A frame is
 * `boats/<boat>_<heading>`, with the light ring on the water as `boats/<boat>_<heading>_foam`;
 * `boats/wake` is one short stroke of the wake. The harbour's jetty lies here too, beside its boats:
 * `boats/jetty_r<turn>_<piece>` from the quay outward, and `boats/jetty_water_r<turn>`, the shade and
 * the light rim on the water under it and the quay (tools/asset-pipeline/harbour/render.py);
 * `<boat>_<heading>_lit` and `boats/lit_r<turn>_<piece>` are the light on them at night, to be added;
 * `boats/load_r<turn>` hangs on the crane; `boats/yard_<piece>_r<turn>` is what lies on the shore beside it (harbour/yard.py), `boats/rope` a
 * rope that hangs between a boat and its post.
 *
 * pngjs only.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { capPng } from './atlas-cap.mjs';
import { foamOf } from './bank-sprites.mjs';
import { packFrames } from './illustrated-sprites.mjs';
import { isMain } from './is-main.mjs';
import { readSheet } from './sheet.mjs';

export const SOURCE_DIR = 'assets/source/boats-2026-12-22';
export const HARBOUR_DIR = 'assets/source/harbour-2026-12-22';
const ATLAS = 'public/assets/boats';
/** Texels to a world pixel. */
export const RESOLUTION = 4;
/** Headings a boat is drawn at, and frames in a row of its sheet. */
export const HEADINGS = 24;
const COLUMNS = 6;
/** Clear texels kept round a frame. */
const PAD = 2;

const blank = (width, height) => {
  const png = new PNG({ width, height });
  png.data.fill(0);
  return png;
};

/** Frame `i` of a sheet of `w` x `h` frames. */
function frameOf(sheet, w, h, i) {
  const out = blank(w, h);
  PNG.bitblt(sheet, out, (i % COLUMNS) * w, Math.floor(i / COLUMNS) * h, w, h, 0, 0);
  return out;
}

/** The picture without its clear margin, and how much came off at the left and the top. */
export function trim(png) {
  let x0 = png.width,
    y0 = png.height,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < png.width; x++)
      if (png.data[(y * png.width + x) * 4 + 3]) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (x1 < 0) throw new Error('An empty frame');
  x0 = Math.max(0, x0 - PAD);
  y0 = Math.max(0, y0 - PAD);
  const w = Math.min(png.width, x1 + PAD + 1) - x0,
    h = Math.min(png.height, y1 + PAD + 1) - y0,
    out = blank(w, h);
  PNG.bitblt(png, out, x0, y0, w, h, 0, 0);
  return { png: out, x: x0, y: y0 };
}

/** One stroke of the wake: a short bright line with a faint tail. */
export function wake() {
  const out = blank(30, 9);
  for (let y = 0; y < 9; y++)
    for (let x = 0; x < 30; x++) {
      const t = x / 29,
        d = Math.abs(y - 4) / (0.8 + 2.6 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)));
      if (d < 1) out.data.set([206, 229, 230, d < 0.55 ? 205 : 110], (y * 30 + x) * 4);
    }
  return out;
}

/** A rope that hangs between two points a picture's width apart, anchored on its left end. */
export function rope() {
  const w = 24 * RESOLUTION,
    h = 30,
    out = blank(w + 2, h);
  for (let x = 0; x < w; x++) {
    const t = x / (w - 1),
      y = 4 + 80 * t * (1 - t);
    for (let v = 0; v < h; v++) {
      const d = Math.abs(v - y) / Math.hypot(1, (80 * (1 - 2 * t)) / w);
      if (d > 3.2) continue;
      const strand = d < 1.9,
        turn = (x + v) % 6 < 3,
        tone = !strand ? [58, 42, 28] : turn ? [214, 186, 128] : [176, 146, 94];
      out.data.set([...tone, d < 2.6 ? 255 : 120], (v * out.width + x + 1) * 4);
    }
  }
  return out;
}

/** What lies on the shore beside a harbour, anchored on its middle on the ground. */
export function yardFrames(source = join(HARBOUR_DIR, 'yard')) {
  const pictures = JSON.parse(readFileSync(join(source, 'yard.json'), 'utf8'));
  return Object.entries(pictures).map(([id, { ax, ay }]) => ({
    key: `boats/yard_${id.replace('-', '_')}`,
    png: capPng(PNG.sync.read(readFileSync(join(source, `${id}.png`)))).png,
    ax,
    ay,
  }));
}

/** Every frame of the atlas, { key, png, ax, ay }. */
export function boatFrames(source = SOURCE_DIR) {
  const boats = JSON.parse(readFileSync(join(source, 'boats.json'), 'utf8'));
  const stroke = wake();
  const items = [
    { key: 'boats/wake', png: stroke, ax: stroke.width / 2, ay: stroke.height / 2 },
    { key: 'boats/rope', png: capPng(rope()).png, ax: 1, ay: 4 },
  ];
  for (const [id, { w, h, ax, ay }] of Object.entries(boats)) {
    const sheet = PNG.sync.read(readFileSync(join(source, `${id}.png`)));
    const lit = existsSync(join(source, `${id}_lit.png`))
      ? PNG.sync.read(readFileSync(join(source, `${id}_lit.png`)))
      : null;
    for (let k = 0; k < HEADINGS; k++) {
      const whole = capPng(frameOf(sheet, w, h, k)).png;
      for (const [suffix, picture] of [
        ['', whole],
        ['_foam', capPng(foamOf(whole)).png],
        ...(lit ? [['_lit', capPng(frameOf(lit, w, h, k)).png]] : []),
      ]) {
        const cut = trim(picture);
        items.push({
          key: `boats/${id}_${k}${suffix}`,
          png: cut.png,
          ax: ax - cut.x,
          ay: ay - cut.y,
        });
      }
    }
  }
  return items;
}

/** The jetty's frames, anchored like the harbour's own picture on the middle of its footprint. */
export function jettyFrames(source = HARBOUR_DIR) {
  const pictures = JSON.parse(readFileSync(join(source, 'harbour.json'), 'utf8')),
    items = [];
  for (const [id, { ax, ay }] of Object.entries(pictures)) {
    const [kind, turn, piece] = id.split('-');
    if (!['jetty', 'water', 'load', 'lit'].includes(kind)) continue;
    const png = PNG.sync.read(readFileSync(join(source, `${id}.png`)));
    const key =
      kind === 'water'
        ? `jetty_water_${turn}`
        : kind === 'load'
          ? `load_${turn}`
          : `${kind}_${turn}_${piece}`;
    items.push({ key: `boats/${key}`, png: capPng(png).png, ax, ay });
  }
  return items;
}

/** Builds the atlas; writes it unless `check` is set. */
export function run({ source = SOURCE_DIR, atlas = ATLAS, check = false } = {}) {
  const { sheet, frames } = packFrames(
    [...boatFrames(source), ...jettyFrames(), ...yardFrames()],
    4096,
  );
  const text = JSON.stringify({ resolution: RESOLUTION, frames }, null, 2) + '\n';
  if (check) {
    const shipped = readSheet(`${atlas}.png`);
    const same =
      readFileSync(`${atlas}.json`, 'utf8').replaceAll('\r\n', '\n') === text &&
      shipped.width === sheet.width &&
      Buffer.compare(shipped.data, sheet.data) === 0;
    return { same, sheet };
  }
  writeFileSync(`${atlas}.png`, PNG.sync.write(sheet));
  writeFileSync(`${atlas}.json`, text);
  return { same: false, sheet };
}

if (isMain(import.meta.url)) {
  const check = process.argv.includes('--check');
  const { same, sheet } = run({ check });
  if (check) {
    console.log(same ? 'boats is up to date' : 'boats differs from its sheets');
    process.exit(same ? 0 : 1);
  }
  console.log(`boats: ${sheet.width}x${sheet.height}`);
}
