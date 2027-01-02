#!/usr/bin/env node
/**
 * Cuts the painted river bank pieces (rock groups, reeds, ferns, flowering shrubs) and the wild
 * plants of open land out of their sheets and packs them into the atlas group `banks`
 * (`public/assets/banks.{png,json}`), which src/render/riverBank.ts places along rivers and lake
 * shores and src/render/meadow.ts on meadows, at the edge of woods and on the moor.
 *
 *   node tools/bank-sprites.mjs            # writes the banks atlas
 *   node tools/bank-sprites.mjs --check    # builds in memory, exits 1 if the shipped atlas differs
 *
 * pngjs only. A piece has its picture `banks/<id>` and a contact shadow `banks/<id>_shade` (a wild
 * plant has the shadow in its picture, since there are thousands of them). A
 * stone also has `banks/<id>_foam`, the broken light ring where it stands in water, drawn from the
 * stone's own lower outline.
 *
 * It also repaints the small plants and stones of the `props` atlas (PROPS below) in the same style,
 * keeping each frame's key, size and anchor: the reeds, bushes, flowers, rocks, boulders and the
 * cactus. Run it after `tools/illustrated-sprites.mjs` and before `tools/finish-fields.mjs`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { capPng } from './atlas-cap.mjs';
import { packFrames } from './illustrated-sprites.mjs';
import { cell, cutCell } from './interface-icons.mjs';
import { isMain } from './is-main.mjs';
import { lanczos, sharpen } from './resource-icons.mjs';
import { readSheet } from './sheet.mjs';

export const SOURCE_DIR = 'assets/source/banks-2026-12-21';
export const SHEET = 'sheet-a1.png';
const DEFAULT_ASSETS = 'public/assets';
/** Texels to a world pixel. */
export const RESOLUTION = 4;
const COLUMNS = 4,
  ROWS = 4;
/**
 * The sheet's cells, row by row: id, width in world px, and how far above the picture's lowest
 * point its footing's middle lies, as a share of the width (a plant stands on its lowest point).
 * A run named `_x` goes down to the right (along the x axis), `_y` down to the left.
 */
export const PIECES = [
  ['rock_s', 11, 0.22],
  ['rock_m', 15, 0.22],
  ['rock_l', 20, 0.22],
  ['shrub_pink', 19, 0.2],
  ['run_y3', 23, 0.27],
  ['run_x5', 30, 0.27],
  ['run_x3', 23, 0.27],
  ['run_y5', 30, 0.27],
  ['outcrop', 23, 0.24],
  ['pair', 20, 0.24],
  ['trio', 21, 0.24],
  ['cluster', 22, 0.24],
  ['reed_cattail', 17, 0.08],
  ['reed_grass', 19, 0.08],
  ['fern', 18, 0.2],
  ['shrub_white', 19, 0.2],
].map(([id, width, foot]) => ({ id, width, foot, stone: !/^(shrub|reed|fern)/.test(id) }));

/**
 * The second sheet of stones, cut and listed like the first: loose ones, then overgrown ones. Its
 * last row, stones with snow, is not packed: no river or lake lies as high as the snow.
 */
export const STONES = 'stones-a1.png';
export const STONE_PIECES = [
  ['slab', 19, 0.24],
  ['boulder', 14, 0.22],
  ['split', 21, 0.2],
  ['pebbles', 20, 0.2],
  ['run_x4', 24, 0.28],
  ['run_x6', 29, 0.28],
  ['run_y4', 24, 0.28],
  ['run_y6', 29, 0.28],
  ['ledge', 24, 0.27],
  ['stones_flower', 20, 0.2],
  ['stones_reed', 19, 0.2],
  ['stones_fern', 21, 0.2],
].map(([id, width, foot]) => ({ id, width, foot, stone: true, plain: true }));

/** The wild plants of open land, a sheet of its own (`../meadow-2026-12-22/`), cut like the first. */
export const MEADOW = '../meadow-2026-12-22/meadow-a1.png';
export const MEADOW_PIECES = [
  ['poppies', 21, 0.22],
  ['cornflowers', 21, 0.22],
  ['oxeyes', 21, 0.22],
  ['lupins', 16, 0.2],
  ['grass_tall', 20, 0.2],
  ['grass_feather', 21, 0.2],
  ['clover', 23, 0.28],
  ['foxgloves', 14, 0.2],
  ['ferns', 21, 0.24],
  ['toadstools', 12, 0.24],
  ['bilberry', 15, 0.16],
  ['bluebells', 17, 0.2],
  ['heather', 21, 0.24],
  ['cotton', 16, 0.18],
  ['juniper', 22, 0.24],
  ['heather_rock', 21, 0.24],
].map(([id, width, foot]) => ({ id, width, foot, stone: false, grounded: true }));

/** What lies wild on the shore, in the desert, at the edge of deep woods and high up; cut the same way. */
export const WILDS = '../lineside-2026-12-22/shore-a1.png';
export const WILD_PIECES = [
  ['dunegrass', 21, 0.2],
  ['driftwood', 22, 0.24],
  ['seakale', 19, 0.24],
  ['rocks_weed', 20, 0.24],
  ['cactus_low', 17, 0.24],
  ['agave', 17, 0.24],
  ['thornbush', 19, 0.2],
  ['sandstone', 23, 0.24],
  ['stump_moss', 20, 0.24],
  ['anemones', 20, 0.26],
  ['boulder_moss', 21, 0.22],
  ['raspberry', 19, 0.2],
  ['alpine_pink', 20, 0.24],
  ['edelweiss', 17, 0.2],
  ['dwarf_pine', 24, 0.22],
  ['cairn', 12, 0.24],
].map(([id, width, foot]) => ({ id, width, foot, stone: false, grounded: true }));

/**
 * What floats or stands in still water; the foam ring is where the hull or the foot meets it. The
 * sheet's five boats show one side only: those in the game sail and turn, from models of their own
 * (tools/boat-sprites.mjs), so their cells are left out.
 */
export const WATERLIFE = '../waterlife-2026-12-22/waterlife-a1.png';
const BOATS = ['fishing_brown', 'fishing_blue', 'tug', 'dinghy', 'barge'];
export const WATER_PIECES = [
  ['fishing_brown', 27, 0.2],
  ['fishing_blue', 27, 0.2],
  ['tug', 38, 0.22],
  ['dinghy', 25, 0.2],
  ['barge', 46, 0.28],
  ['raft', 38, 0.26],
  ['buoy', 8, 0.3],
  ['mooring', 11, 0.24],
  ['swan', 11, 0.24],
  ['swan_family', 17, 0.16],
  ['ducks', 16, 0.3],
  ['heron', 10, 0.24],
  ['lilies_white', 27, 0.26],
  ['lilies_yellow', 29, 0.26],
  ['fish_weir', 26, 0.26],
  ['lighthouse', 24, 0.24],
].map(([id, width, foot]) => ({
  id,
  width,
  foot,
  stone: false,
  afloat: !/lilies/.test(id),
  out: BOATS.includes(id),
}));

export const PLANTS = 'plants-a1.png';
/** The plants sheet: 4 cells by 2. */
const PLANT_CELLS = [
  ...['bush_round', 'bush_wide', 'bush_berry', 'cactus'],
  ...['daisies', 'buttercups', 'pinks', 'violets'],
];
/** Frames of the `props` atlas repainted, and the cut picture each takes. */
export const PROPS = {
  reeds_0: 'reed_cattail',
  reeds_1: 'reed_grass',
  bush_0: 'bush_round',
  bush_1: 'bush_wide',
  bush_2: 'bush_berry',
  flowers_0: 'daisies',
  flowers_1: 'buttercups',
  flowers_2: 'pinks',
  flowers_3: 'violets',
  rock_0: 'rock_s',
  rock_1: 'rock_m',
  rock_2: 'pair',
  boulder_0: 'cluster',
  boulder_1: 'rock_l',
  boulder_2: 'trio',
  cactus_0: 'cactus',
  cactus_1: 'cactus',
  cactus_2: 'cactus',
};
/** The row of the props sheet with room after its pictures (above the wheat fields). */
const PROP_ROW = 203;
const GAP = 8;

/** The picture, as large as fits a `w` x `h` frame, standing on its bottom under `ax`. */
export function fitFrame(cut, { w, h, ax }) {
  const k = Math.min(w / cut.width, h / cut.height);
  const sw = Math.max(1, Math.floor(cut.width * k));
  const sh = Math.max(1, Math.floor(cut.height * k));
  const out = blank(w, h);
  const x = Math.max(0, Math.min(w - sw, Math.round(ax - sw / 2)));
  PNG.bitblt(lanczos(cut, sw, sh), out, 0, 0, sw, sh, x, h - sh);
  return capPng(sharpen(out)).png;
}

/**
 * The props sheet with the frames repainted. A frame stays where it is; one that shared its picture
 * with an earlier one gets a place of its own after the last picture of the row, at the same size.
 * Running it again changes nothing.
 */
export function repaintProps(sheet, json, cuts) {
  const frames = { ...json.frames };
  const out = blank(sheet.width, sheet.height);
  sheet.data.copy(out.data);
  let end =
    Math.max(
      ...Object.values(frames)
        .filter((f) => f.y === PROP_ROW)
        .map((f) => f.x + f.w),
    ) + GAP;
  const taken = new Set();
  for (const [id, from] of Object.entries(PROPS)) {
    let f = frames[`props/${id}`];
    if (taken.has(`${f.x},${f.y}`)) {
      if (end + f.w > out.width) throw new Error('No room left in the props row');
      f = frames[`props/${id}`] = { ...f, x: end, y: PROP_ROW };
      end += f.w + GAP;
    }
    taken.add(`${f.x},${f.y}`);
    fitFrame(cuts[from], f).data.forEach((v, i) => {
      const row = Math.floor(i / 4 / f.w),
        col = (i >> 2) % f.w;
      out.data[((f.y + row) * out.width + f.x + col) * 4 + (i % 4)] = v;
    });
  }
  return { sheet: out, json: { ...json, frames } };
}

/** Every cut picture of the two sheets by name. */
export function cutSheets(banks, plants) {
  return Object.fromEntries([
    ...PIECES.map((p, i) => [p.id, cutCell(cell(banks, COLUMNS, ROWS, i))]),
    ...PLANT_CELLS.map((id, i) => [id, cutCell(cell(plants, 4, 2, i))]),
  ]);
}

/** Clear texels round every picture: the foam and the shadow reach past the stone. */
const PAD = 12;

const blank = (width, height) => {
  const png = new PNG({ width, height });
  png.data.fill(0);
  return png;
};

/** The lowest solid row of each column, or -1. */
export function lowerOutline(png) {
  return Array.from({ length: png.width }, (_, x) => {
    for (let y = png.height - 1; y >= 0; y--)
      if (png.data[(y * png.width + x) * 4 + 3] > 127) return y;
    return -1;
  });
}

/** A repeatable 0..1 value of a whole-number point. */
const dice = (x, y) => (((Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 0) % 997) / 997;

/**
 * A layer drawn round the lower outline of `png`: `paint(distance, x, y)` gives [r, g, b, a] of a
 * clear texel that far from the outline, or null. Nothing is laid behind the stone.
 */
function skirt(png, paint) {
  const low = lowerOutline(png);
  const points = [];
  low.forEach((y, x) => {
    if (y < 0) return;
    points.push([x, y]);
    // a steep step of the outline is part of it too
    const next = low[x + 1] ?? -1;
    if (next >= 0)
      for (let v = Math.min(y, next) + 1; v < Math.max(y, next); v++) points.push([x, v]);
  });
  const out = blank(png.width, png.height);
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < png.width; x++) {
      let d = Infinity,
        by = 0;
      for (const [px, py] of points) {
        const e = (px - x) ** 2 + (py - y) ** 2;
        if (e < d) {
          d = e;
          by = py;
        }
      }
      if (y < by - 3) continue;
      const rgba = paint(Math.sqrt(d), x, y);
      if (!rgba) continue;
      out.data.set(rgba, (y * png.width + x) * 4);
    }
  return out;
}

/** The broken light ring on the water: a bright line at the stone and a faint one farther out. */
export const foamOf = (png) =>
  skirt(png, (d, x, y) => {
    const clear = png.data[(y * png.width + x) * 4 + 3] < 200;
    if (!clear) return null;
    const n = dice(x >> 3, y >> 2);
    if (d >= 0.5 && d < 3.6) return n < 0.18 ? null : [214, 232, 230, 215];
    if (d >= 6.5 && d < 8.6) return n < 0.55 ? null : [184, 218, 224, 140];
    return null;
  });

/** The soft contact shadow: darkest at the foot, gone a few texels out. */
export const shadeOf = (png) =>
  skirt(png, (d) => (d < 9 ? [14, 30, 26, Math.round(110 * (1 - d / 9))] : null));

/** The picture with its soft shade under it, for a piece that is one sprite. */
function grounded(png) {
  const out = shadeOf(png);
  for (let i = 0; i < png.data.length; i += 4) {
    const a = png.data[i + 3] / 255,
      under = (out.data[i + 3] / 255) * 0.75 * (1 - a),
      whole = a + under;
    for (let c = 0; c < 3; c++)
      out.data[i + c] = whole
        ? Math.round((png.data[i + c] * a + out.data[i + c] * under) / whole)
        : 0;
    out.data[i + 3] = Math.round(whole * 255);
  }
  return out;
}

/** The piece cut, scaled to its width and set into a padded frame. */
function finish(cut, piece) {
  const w = piece.width * RESOLUTION;
  const h = Math.round((cut.height * w) / cut.width);
  const out = blank(w + 2 * PAD, h + 2 * PAD);
  PNG.bitblt(lanczos(cut, w, h), out, 0, 0, w, h, PAD, PAD);
  // the second sheet's stone has the ground's light already
  return capPng(sharpen(piece.stone && !piece.plain ? toned(out) : out)).png;
}

/** Stone a shade under the sheet's cream, so it sits in the game's dimmer ground. */
function toned(png) {
  for (let i = 0; i < png.data.length; i += 4)
    [0.9, 0.9, 0.91].forEach((k, n) => {
      png.data[i + n] = Math.round(png.data[i + n] * k);
    });
  return png;
}

/** The finished frames of a sheet of `pieces`, { key, png, ax, ay }. */
export function finishSheet(sheet, pieces = PIECES) {
  return pieces.flatMap((piece, i) => {
    if (piece.out) return [];
    const png = finish(cutCell(cell(sheet, COLUMNS, ROWS, i)), piece);
    const ax = png.width / 2;
    const ay = png.height - PAD - Math.round(piece.foot * piece.width * RESOLUTION);
    const frame = (suffix, picture) => ({
      key: `banks/${piece.id}${suffix}`,
      png: picture,
      ax,
      ay,
    });
    if (piece.grounded) return [frame('', capPng(grounded(png)).png)];
    if ('afloat' in piece)
      return [frame('', png), ...(piece.afloat ? [frame('_foam', capPng(foamOf(png)).png)] : [])];
    return [
      frame('', png),
      frame('_shade', capPng(shadeOf(png)).png),
      ...(piece.stone ? [frame('_foam', capPng(foamOf(png)).png)] : []),
    ];
  });
}

const samePng = (path, png) => {
  const shipped = readSheet(path);
  return shipped.width === png.width && Buffer.compare(shipped.data, png.data) === 0;
};
const sameText = (path, text) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n') === text;

/** Builds the two atlases from the sheets; writes them unless `check` is set. */
export function run({ source = SOURCE_DIR, assets = DEFAULT_ASSETS, check = false } = {}) {
  const read = (name) => PNG.sync.read(readFileSync(join(source, name)));
  const banks = read(SHEET);
  const items = [
    ...finishSheet(banks),
    ...finishSheet(read(STONES), STONE_PIECES),
    ...finishSheet(read(MEADOW), MEADOW_PIECES),
    ...finishSheet(read(WILDS), WILD_PIECES),
    ...finishSheet(read(WATERLIFE), WATER_PIECES),
  ];
  const { sheet, frames } = packFrames(items, 2048);
  const text = JSON.stringify({ resolution: RESOLUTION, frames }, null, 2) + '\n';
  const pngPath = join(assets, 'banks.png');
  const jsonPath = join(assets, 'banks.json');
  const propsPng = join(assets, 'props.png');
  const propsJson = join(assets, 'props.json');
  const props = repaintProps(
    readSheet(propsPng),
    JSON.parse(readFileSync(propsJson, 'utf8')),
    cutSheets(banks, read(PLANTS)),
  );
  const propsText = JSON.stringify(props.json, null, 2) + '\n';
  if (check) {
    const same =
      sameText(jsonPath, text) &&
      samePng(pngPath, sheet) &&
      sameText(propsJson, propsText) &&
      samePng(propsPng, props.sheet);
    return { same, items, sheet };
  }
  writeFileSync(pngPath, PNG.sync.write(sheet));
  writeFileSync(jsonPath, text);
  writeFileSync(propsPng, PNG.sync.write(props.sheet));
  writeFileSync(propsJson, propsText);
  return { same: false, items, sheet };
}

if (isMain(import.meta.url)) {
  const check = process.argv.includes('--check');
  const { same, sheet } = run({ check });
  if (check) {
    console.log(same ? 'banks and props are up to date' : 'banks or props differ from the sheets');
    process.exit(same ? 0 : 1);
  }
  console.log(`banks: ${sheet.width}x${sheet.height}`);
}
