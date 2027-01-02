#!/usr/bin/env node
/**
 * Cuts the painted interface icons out of their three sheets and packs them into the atlas group
 * `signs` (`public/assets/signs.{png,json}`): the far map's signs, and the pictures on the menu bar,
 * the build bar and its buttons, the clock and the goal line.
 *
 *   node tools/interface-icons.mjs            # writes the signs atlas
 *   node tools/interface-icons.mjs --check    # builds in memory, exits 1 if the shipped atlas differs
 *
 * pngjs only. A sheet is a grid of cells, one icon to a cell (SHEETS names them, row by row), on
 * real transparency; its README says where it comes from. Unlike the resource icons, an icon may be
 * in several parts (the bars of the menu sign, a puff of smoke), so a cell is cut whole and not by
 * connected parts, and what shows through it (the hole of the cogwheel) stays clear. The rest is the resource icons' own way (tools/resource-icons.mjs): the edge
 * cleaned, scaled down by Lanczos 3 into a square frame, sharpened, and under the atlas's cap.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { capPng } from './atlas-cap.mjs';
import { packFrames } from './illustrated-sprites.mjs';
import { isMain } from './is-main.mjs';
import { EDGE, SOLID, cutIcon, easeGold, lanczos, sharpen, wholeIcon } from './resource-icons.mjs';
import { readSheet } from './sheet.mjs';

export const SOURCE_DIR = 'assets/source/interface-icons-2026-12-21';
const DEFAULT_ASSETS = 'public/assets';
/** Texels to a world pixel, as in the resource icons' atlas. */
export const RESOLUTION = 4;
/** Clear texels at each side of a frame: the outline stays off its edge. */
const MARGIN = 1;
/**
 * The sheets: how many cells a row has, how large a frame is in texels (the map's pictures are shown
 * larger than the interface's), and the icons row by row.
 */
export const SHEETS = [
  {
    file: 'map.png',
    columns: 3,
    frame: 96,
    icons: [
      ...['steam', 'diesel', 'electric'],
      ...['maglev', 'depot', 'warehouse'],
      ...['station', 'town', 'landmark'],
    ],
  },
  {
    file: 'menu.png',
    columns: 4,
    frame: 64,
    icons: [
      ...['menu', 'save', 'saves', 'gear'],
      ...['speaker', 'train', 'coins', 'view'],
      ...['bell', 'book', 'undo', 'track'],
      ...['buildings', 'tools', 'works', 'roads'],
    ],
  },
  {
    file: 'controls.png',
    columns: 3,
    frame: 64,
    icons: [
      ...['repair', 'demolish', 'play'],
      ...['pause', 'next', 'right'],
      ...['done', 'current', 'open'],
    ],
  },
];
/** Icons that are another one seen in a mirror. */
export const MIRRORED = { redo: 'undo', previous: 'next', left: 'right' };

/** The cell of a sheet as an image of its own. */
export function cell(sheet, columns, rows, i) {
  const x0 = Math.round(((i % columns) * sheet.width) / columns);
  const x1 = Math.round((((i % columns) + 1) * sheet.width) / columns);
  const row = Math.floor(i / columns);
  const y0 = Math.round((row * sheet.height) / rows);
  const y1 = Math.round(((row + 1) * sheet.height) / rows);
  const out = new PNG({ width: x1 - x0, height: y1 - y0 });
  PNG.bitblt(sheet, out, x0, y0, x1 - x0, y1 - y0, 0, 0);
  return out;
}

/** The cell's icon alone, its edge cleaned; `cutIcon` takes what lies inside the outline for solid. */
export function cutCell(img) {
  const icon = wholeIcon(img);
  const cut = cutIcon(img, icon);
  const [x0, y0] = icon.box;
  for (let y = 0; y < cut.height; y++)
    for (let x = 0; x < cut.width; x++) {
      const i = (y * cut.width + x) * 4;
      const alpha = img.data[((y + y0) * img.width + x + x0) * 4 + 3];
      if (cut.data[i + 3] < 255 || alpha >= SOLID) continue;
      cut.data[i + 3] = Math.round((255 * Math.max(0, alpha - EDGE)) / (SOLID - EDGE));
    }
  return cut;
}

/** The cut icon scaled down and centred in a clear square of `size` texels. */
export function place(cut, size) {
  const k = Math.min(1, (size - 2 * MARGIN) / Math.max(cut.width, cut.height));
  const w = Math.max(1, Math.round(cut.width * k));
  const h = Math.max(1, Math.round(cut.height * k));
  const out = new PNG({ width: size, height: size });
  out.data.fill(0);
  const small = lanczos(cut, w, h);
  PNG.bitblt(small, out, 0, 0, w, h, Math.floor((size - w) / 2), Math.floor((size - h) / 2));
  return out;
}

export function mirror(png) {
  const out = new PNG({ width: png.width, height: png.height });
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < png.width; x++) {
      const from = (y * png.width + (png.width - 1 - x)) * 4;
      png.data.copy(out.data, (y * png.width + x) * 4, from, from + 4);
    }
  return out;
}

/** The finished frames of a sheet, { key, png, ax, ay }. */
export function finishSheet(sheet, { columns, frame, icons }) {
  const rows = Math.ceil(icons.length / columns);
  return icons.map((id, i) => {
    const one = cutCell(cell(sheet, columns, rows, i));
    const eased = easeGold(sharpen(place(one, frame)));
    const { png } = capPng(eased, { compress: true });
    return { key: `signs/${id}`, png, ax: frame / 2, ay: frame / 2 };
  });
}

/** Builds the atlas from the sheets; writes it unless `check` is set. */
export function run({ source = SOURCE_DIR, assets = DEFAULT_ASSETS, check = false } = {}) {
  const items = SHEETS.flatMap((s) =>
    finishSheet(PNG.sync.read(readFileSync(join(source, s.file))), s),
  );
  for (const [id, of] of Object.entries(MIRRORED)) {
    const from = items.find((i) => i.key === `signs/${of}`);
    items.push({ ...from, key: `signs/${id}`, png: mirror(from.png) });
  }
  const { sheet, frames } = packFrames(items, 1024);
  const text = JSON.stringify({ resolution: RESOLUTION, frames }, null, 2) + '\n';
  const pngPath = join(assets, 'signs.png');
  const jsonPath = join(assets, 'signs.json');
  if (check) {
    const shipped = readSheet(pngPath);
    const same =
      readFileSync(jsonPath, 'utf8').replaceAll('\r\n', '\n') === text &&
      shipped.width === sheet.width &&
      Buffer.compare(shipped.data, sheet.data) === 0;
    return { same, items, sheet };
  }
  writeFileSync(pngPath, PNG.sync.write(sheet));
  writeFileSync(jsonPath, text);
  return { same: false, items, sheet };
}

if (isMain(import.meta.url)) {
  const check = process.argv.includes('--check');
  const { same, sheet } = run({ check });
  if (check) {
    console.log(same ? 'signs atlas is up to date' : 'signs atlas differs from its sheets');
    process.exit(same ? 0 : 1);
  }
  console.log(`signs: ${sheet.width}x${sheet.height}`);
}
