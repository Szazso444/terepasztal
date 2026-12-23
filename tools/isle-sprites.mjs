#!/usr/bin/env node
/**
 * Cuts what stands and lies on islands and beaches (palms, shrubs, dune grass, wrack, sea rocks,
 * boats pulled up, a fisherman's hut) out of its painted sheets and packs it into the atlas
 * group `isle` (`public/assets/isle.{png,json}`). src/render/isle.ts says where each piece stands.
 *
 *   node tools/isle-sprites.mjs            # writes the isle atlas
 *   node tools/isle-sprites.mjs --check    # builds in memory, exits 1 if the shipped atlas differs
 *
 * pngjs only. A piece has its picture `isle/<id>`, and by its kind:
 *   tall    `_shade`, the shadow it throws on the ground away from the sun (upper left), and what
 *           lies up against its foot: `_sand` where it stands on sand, `_turf` where on grass
 *   rock    `_shade` as above, `_under`, its foot going on down under the water, and `_foam`, the
 *           broken light ring where it stands in water
 *           `src/render/water/isleFeet.json` holds where it meets the water (feetOf,
 *           tools/searock-sprites.mjs), for the water's shader, which draws the foam where it can
 *   small   nothing more: a soft contact shadow is in the picture
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { capPng } from './atlas-cap.mjs';
import { foamOf, shadeOf } from './bank-sprites.mjs';
import { packFrames } from './illustrated-sprites.mjs';
import { cell, cutCell } from './interface-icons.mjs';
import { isMain } from './is-main.mjs';
import { lanczos, sharpen } from './resource-icons.mjs';
import { feetJson, feetOf } from './searock-sprites.mjs';

export const SOURCE_DIR = 'assets/source/islands-2026-12-22';
export const FEET = 'src/render/water/isleFeet.json';
const DEFAULT_ASSETS = 'public/assets';
/** Texels to a world pixel. */
export const RESOLUTION = 4;

/**
 * The sheets: cells to a row (and rows, where they are not as many), and the pieces row by row as id, width in world px, how far above the
 * picture's lowest point the middle of its footing lies (a share of the width), and its kind.
 * `trunk` stands on its trunk's foot, wherever that is in the picture.
 */
export const SHEETS = [
  {
    file: 'palms-a1.png',
    cells: 3,
    pieces: [
      ['palm_right', 41, 0.03, 'trunk'],
      ['palm_left', 41, 0.03, 'trunk'],
      ['palm_tall', 43, 0.03, 'trunk'],
      ['palm_pair', 52, 0.06, 'tall'],
      ['palm_grove', 56, 0.09, 'tall'],
      ['palm_low', 48, 0.03, 'trunk'],
      ['palm_young', 27, 0.08, 'tall'],
      ['almond', 45, 0.05, 'trunk'],
      ['banana', 29, 0.1, 'tall'],
    ],
  },
  {
    file: 'strand-a1.png',
    cells: 4,
    pieces: [
      ['hibiscus', 20, 0.18, 'small'],
      ['bougainvillea', 24, 0.2, 'small'],
      ['seagrape', 22, 0.2, 'small'],
      ['thicket', 27, 0.2, 'small'],
      ['dunegrass_wide', 24, 0.2, 'small'],
      ['dunegrass_tuft', 14, 0.14, 'small'],
      ['morning_glory', 22, 0.28, 'small'],
      ['sunflowers', 19, 0.22, 'small'],
      ['trunk', 25, 0.24, 'small'],
      ['sticks', 16, 0.24, 'small'],
      ['seaweed', 15, 0.26, 'small'],
      ['coconuts', 13, 0.24, 'small'],
      ['shells', 11, 0.3, 'small'],
      ['pebbles', 13, 0.3, 'small'],
      ['crab', 6, 0.24, 'small'],
      ['terns', 13, 0.24, 'small'],
    ],
  },
  {
    file: 'rocks-a1.png',
    cells: 3,
    pieces: [
      ['reef_x', 41, 0.26, 'rock'],
      ['reef_y', 41, 0.28, 'rock'],
      ['crag', 38, 0.24, 'rock'],
      ['shelf', 40, 0.27, 'rock'],
      ['boulders', 30, 0.27, 'rock'],
      ['leaning', 26, 0.25, 'rock'],
      ['skerry', 34, 0.28, 'rock'],
      ['twins', 26, 0.24, 'rock'],
      ['mossy', 34, 0.25, 'rock'],
    ],
  },
  {
    file: 'places-a1.png',
    cells: 3,
    pieces: [
      ['hut', 45, 0.3, 'tall'],
      ['shelter', 42, 0.26, 'tall'],
      ['nets', 24, 0.24, 'tall'],
      ['boat', 29, 0.24, 'tall'],
      ['boat_over', 27, 0.24, 'tall'],
      ['wreck', 38, 0.24, 'tall'],
      ['fire', 24, 0.24, 'small'],
      ['pots', 21, 0.24, 'tall'],
      ['signpost', 12, 0.05, 'trunk'],
    ],
  },
  {
    file: 'knolls-a1.png',
    cells: 2,
    pieces: [
      ['knoll_round', 80, 0.26, 'tall'],
      ['knoll_x', 76, 0.26, 'tall'],
      ['knoll_y', 76, 0.26, 'tall'],
      ['knoll_cave', 80, 0.27, 'tall'],
    ],
  },
  {
    file: 'wonders-a1.png',
    cells: 3,
    pieces: [
      ['whale', 50, 0.24, 'tall'],
      ['anchor', 27, 0.14, 'tall'],
      ['tower', 40, 0.22, 'tall'],
      ['cannons', 33, 0.24, 'tall'],
      ['bell', 32, 0.12, 'tall'],
      ['tidepool', 38, 0.3, 'tall'],
      ['mast', 36, 0.06, 'tall'],
      ['standing_stones', 40, 0.3, 'tall'],
      ['tent', 40, 0.24, 'tall'],
    ],
  },
  {
    file: 'palms2-a1.png',
    cells: 3,
    pieces: [
      ['palm_old', 33, 0.04, 'trunk'],
      ['palm_reach', 53, 0.05, 'trunk'],
      ['palm_half', 38, 0.06, 'trunk'],
      ['palm_brood', 42, 0.1, 'tall'],
      ['seedlings', 20, 0.14, 'small'],
      ['pandanus', 40, 0.08, 'tall'],
      ['fallen_palm', 46, 0.26, 'tall'],
      ['stump_palm', 26, 0.14, 'tall'],
      ['palm_cross', 50, 0.08, 'tall'],
    ],
  },
  {
    file: 'turf-a1.png',
    cells: 4,
    rows: 3,
    pieces: [
      ['tussocks', 24, 0.2, 'small'],
      ['tussocks_x', 29, 0.3, 'small'],
      ['tussocks_y', 29, 0.3, 'small'],
      ['grass_tuft', 17, 0.24, 'small'],
      ['silver_mat', 23, 0.24, 'small'],
      ['sea_holly', 18, 0.2, 'small'],
      ['pebble_drift', 21, 0.24, 'small'],
      ['wrack_x', 25, 0.28, 'small'],
      ['wrack_y', 25, 0.28, 'small'],
      ['ferns_low', 21, 0.22, 'small'],
      ['roots', 19, 0.26, 'small'],
      ['branch', 21, 0.26, 'small'],
    ],
  },
].map(({ pieces, ...sheet }) => ({
  ...sheet,
  pieces: pieces.map(([id, width, foot, kind]) => ({ id, width, foot, kind })),
}));

/** Clear texels round every picture: the shadow, the foam and the foot under water reach past it. */
const PAD = 12;
const SOLID = 127;

const blank = (width, height) => {
  const png = new PNG({ width, height });
  png.data.fill(0);
  return png;
};
/** How much of texel (x, y) is covered, 0 to 1; nothing outside. */
const cover = (png, x, y) =>
  x < 0 || y < 0 || x >= png.width || y >= png.height
    ? 0
    : png.data[(y * png.width + x) * 4 + 3] / 255;

/** A plane of numbers averaged over (2r + 1) texels along both axes, twice over: a soft edge. */
function soften(plane, w, h, r) {
  let from = plane;
  for (const step of [1, w, 1, w]) {
    const out = new Float32Array(w * h),
      line = step === 1 ? w : h;
    for (let k = 0; k < w * h; k++) {
      const at = step === 1 ? k % w : Math.floor(k / w);
      let sum = 0;
      for (let d = -r; d <= r; d++) if (at + d >= 0 && at + d < line) sum += from[k + d * step];
      out[k] = sum / (2 * r + 1);
    }
    from = out;
  }
  return from;
}

/** The shadow's colour, and the most it covers. */
const SHADE = [26, 38, 58],
  SHADE_COVER = 0.36;
/** Where a point one texel up throws its shadow: right and down along the ground's own axis. */
const CAST_X = 0.38,
  CAST_Y = 0.19;

/** The shadow `png` throws from its footing at (ax, ay), away from the upper left: { png, ax, ay }. */
export function castOf(png, ax, ay) {
  const reach = Math.ceil(ay * CAST_X) + PAD,
    w = png.width + reach + PAD,
    h = png.height + Math.ceil(ay * CAST_Y) + PAD,
    plane = new Float32Array(w * h);
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < png.width; x++) {
      const a = cover(png, x, y);
      if (a < 0.5) continue;
      const up = Math.max(0, ay - y),
        px = Math.round(x + up * CAST_X) + PAD,
        py = Math.round(Math.max(y, ay) + up * CAST_Y);
      // a little wider than it is, so that a thin trunk's shadow holds on to its foot
      for (let v = -1; v < 3; v++)
        for (let u = -2; u < 3; u++)
          if (px + u >= 0 && px + u < w && py + v >= 0 && py + v < h)
            plane[(py + v) * w + px + u] = 1;
    }
  const soft = soften(plane, w, h, 2),
    out = blank(w, h);
  for (let k = 0; k < w * h; k++) {
    // fainter the farther it falls
    const far = Math.min(1, Math.max(0, ((k % w) - ax - PAD) / (reach + png.width / 2))),
      a = Math.round(255 * SHADE_COVER * Math.min(1, soft[k] * 1.2) * (1 - 0.5 * far));
    if (a > 1) out.data.set([...SHADE, a], k * 4);
  }
  return trimmed(out, ax + PAD, ay);
}

/** The picture without its clear margin, its anchor moved along. */
function trimmed(png, ax, ay) {
  let x0 = png.width,
    y0 = png.height,
    x1 = 0,
    y1 = 0;
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < png.width; x++)
      if (png.data[(y * png.width + x) * 4 + 3]) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  const out = blank(x1 - x0 + 3, y1 - y0 + 3);
  PNG.bitblt(png, out, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 1, 1);
  return { png: out, ax: ax - x0 + 1, ay: ay - y0 + 1 };
}

/**
 * A rock goes on under the water as rock: its own picture again and again, lower and smaller each
 * time, fainter and more of the water's colour. [wider, texels lower, cover, share of the water]
 */
const LAYERS = [
  [0.62, 44, 0.3, 0.86],
  [0.86, 30, 0.5, 0.72],
  [1.04, 14, 0.78, 0.5],
];
/** The water's colour over a rock. */
const AQUA = [18, 78, 100];
/** The foot of a rock under water, drawn on the water under the rock itself. */
export function underOf(png, ax, ay) {
  const side = Math.ceil(png.width * 0.22) + 4,
    w = png.width + 2 * side,
    h = png.height + 60,
    alpha = new Float32Array(w * h),
    out = blank(w, h);
  for (let k = 0; k < w * h; k++) out.data.set(AQUA, k * 4);
  for (const [wide, lower, most, sea] of LAYERS)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const sx = Math.round((x - side - ax) / wide + ax),
          sy = Math.round((y - ay - lower) / wide + ay);
        if (cover(png, sx, sy) < 0.5) continue;
        const i = (sy * png.width + sx) * 4,
          o = y * w + x;
        for (let c = 0; c < 3; c++)
          out.data[o * 4 + c] = Math.round(png.data[i + c] * 0.8 * (1 - sea) + AQUA[c] * sea);
        // the deepest of it is lost in the water
        alpha[o] = most * (1 - 0.45 * Math.min(1, Math.max(0, (y - ay) / 60)));
      }
  const soft = soften(alpha, w, h, 2);
  for (let k = 0; k < w * h; k++) {
    // nothing behind the rock: its back stands in water no one sees into
    const back = Math.min(1, Math.max(0, (Math.floor(k / w) - ay + png.width * 0.22) / 16)),
      a = Math.round(255 * soft[k] * back);
    out.data[k * 4 + 3] = a > 3 ? a : 0;
  }
  return trimmed(out, ax + side, ay);
}

/** The foam ring, its texels run together. */
function softFoam(png) {
  const out = foamOf(png),
    { width: w, height: h } = out,
    alpha = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) alpha[k] = out.data[k * 4 + 3] / 255;
  const soft = soften(alpha, w, h, 1);
  for (let k = 0; k < w * h; k++)
    out.data.set([222, 238, 236, Math.round(Math.min(1, soft[k] * 1.15) * 225)], k * 4);
  return capPng(out).png;
}

/** The contact shadow's colour on sand. */
const CONTACT = [62, 50, 48];
/** A repeatable 0..1 value of a whole-number point. */
const dice = (x, y) => (((Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 0) % 997) / 997;
/** Sand drifted against a foot, and the grass that grows round one: dark, middle, light. */
const DRIFT = [
    [176, 143, 96],
    [214, 184, 132],
    [234, 208, 160],
  ],
  BLADES = [
    [52, 72, 30],
    [92, 114, 42],
    [140, 152, 62],
  ];
/**
 * What lies up against the foot of `png`, drawn over it, so that it stands in the ground and not on
 * it: a low drift of sand (`DRIFT`), or blades of grass (`BLADES`, `grass`).
 */
export function footingOf(png, ay, grass) {
  const out = blank(png.width, png.height),
    low = Array.from({ length: png.width }, (_, x) => {
      for (let y = png.height - 1; y >= 0; y--) if (cover(png, x, y) * 255 > SOLID) return y;
      return -1;
    }),
    tones = grass ? BLADES : DRIFT;
  for (let x = 3; x < png.width - 3; x++) {
    let foot = Math.max(...low.slice(x - 3, x + 4));
    // the outline of a roof's eave or a crown is no foot: only what is near the lowest close by
    const lowest = Math.max(...low.slice(Math.max(0, x - 26), x + 27));
    if (foot < 0 || lowest - foot > 16 || foot < ay - (png.height - ay)) continue;
    foot = Math.round(foot);
    const wave = Math.sin(x * 0.19 + 1) * 0.5 + Math.sin(x * 0.083) * 0.5,
      tall = grass ? 2 + 8 * dice(x, 3) ** 1.8 + 1.6 * wave : 5 + 3 * wave,
      tone = grass ? dice(x, 5) : 0;
    for (let y = Math.round(foot - tall); y <= foot + 3; y++) {
      if (y < 0 || y >= png.height) continue;
      const up = (foot + 3 - y) / (tall + 3),
        t = grass ? Math.min(1.99, tone * 0.9 + up * 1.05) : Math.min(1.99, up * 2),
        k = Math.floor(t),
        c = tones[k].map((v, n) => Math.round(v + (tones[k + 1][n] - v) * (t - k))),
        a = grass ? (up > 0.12 ? 1 : 0.6) : Math.min(1, (1 - up) * 2.4) * Math.min(1, up * 4);
      out.data.set([...c, Math.round(255 * a * (grass ? 0.95 : 0.9))], (y * png.width + x) * 4);
    }
  }
  return out;
}

/** World pixels a trail runs from its start, down to the left (`y`) or to the right (`x`). */
const TRAIL = 44;
/**
 * A trail in the sand along a tile's axis from (0, 0): the two grooves of a keel and its bilge where
 * a boat was dragged up (`feet` false), or footprints. Sunk: dark on the side of the light, a lit rim
 * on the other; it runs out at its far end.
 */
function trailOf(axis, feet) {
  const w = TRAIL * RESOLUTION + 40,
    h = (TRAIL * RESOLUTION) / 2 + 40,
    out = blank(w, h),
    ax = axis === 'x' ? 20 : w - 20,
    to = axis === 'x' ? 1 : -1,
    dot = (x, y, r, c, a) => {
      for (let v = Math.floor(y - r); v <= y + r; v++)
        for (let u = Math.floor(x - r * 1.4); u <= x + r * 1.4; u++) {
          const d = Math.hypot((u - x) / 1.4, v - y) / r;
          if (d >= 1 || u < 0 || v < 0 || u >= w || v >= h) continue;
          const o = (v * w + u) * 4,
            n = Math.round(255 * a * Math.min(1, (1 - d) * 2));
          if (n > out.data[o + 3]) out.data.set([...c, n], o);
        }
    };
  const length = TRAIL * RESOLUTION;
  for (let s = 0; s < length; s += feet ? 15 : 1) {
    const fade = Math.min(1, (length - s) / (length * 0.5)),
      n = Math.round(s / 15),
      wave = Math.sin(s * 0.03) * 3;
    for (const side of feet ? [n % 2 ? 1 : -1] : [-1, 0, 1]) {
      const off = (feet ? 5 : 9) * side,
        x = ax + to * s + off * 0.6 + wave * 0.4,
        y = 20 + s / 2 - to * off * -0.5 + wave * 0.4;
      dot(x + 1.6, y + 1.6, feet ? 3.4 : 3, [246, 226, 184], 0.55 * fade);
      dot(x, y, feet ? 3 : side ? 2.2 : 3, [128, 98, 66], 0.6 * fade);
    }
  }
  return { png: out, ax, ay: 20 };
}

/** The picture with its soft shade under it, for a piece that is one sprite. */
function grounded(png) {
  const out = shadeOf(png);
  for (let i = 0; i < png.data.length; i += 4) {
    out.data.set(CONTACT, i);
    const a = png.data[i + 3] / 255,
      under = (out.data[i + 3] / 255) * 0.85 * (1 - a),
      whole = a + under;
    for (let c = 0; c < 3; c++)
      out.data[i + c] = whole
        ? Math.round((png.data[i + c] * a + out.data[i + c] * under) / whole)
        : 0;
    out.data[i + 3] = Math.round(whole * 255);
  }
  return out;
}

/** The middle of what is solid in the lowest rows: the foot of a trunk. */
function footOf(png) {
  let last = png.height - 1;
  const solid = (y) =>
    Array.from({ length: png.width }, (_, x) => x).filter((x) => cover(png, x, y) * 255 > SOLID);
  while (last > 0 && !solid(last).length) last--;
  const xs = [0, 1, 2, 3, 4].flatMap((d) => solid(Math.max(0, last - d)));
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** The sheet's stone a shade warmer and lighter, as the sand about it throws the sun back. */
function sunned(png) {
  for (let i = 0; i < png.data.length; i += 4)
    [1.13, 1.08, 1].forEach((k, c) => {
      png.data[i + c] = Math.min(255, Math.round(png.data[i + c] * k));
    });
  return png;
}

/** The finished frames of one sheet, { key, png, ax, ay }. */
export function finishSheet(sheet, cells, pieces, rows = cells) {
  return pieces.flatMap((piece, i) => {
    const cut = cutCell(cell(sheet, cells, rows, i)),
      w = piece.width * RESOLUTION,
      h = Math.round((cut.height * w) / cut.width),
      out = blank(w + 2 * PAD, h + 2 * PAD);
    PNG.bitblt(lanczos(cut, w, h), out, 0, 0, w, h, PAD, PAD);
    const png = capPng(sharpen(piece.kind === 'rock' ? sunned(out) : out)).png,
      ax = piece.kind === 'trunk' ? footOf(png) : png.width / 2,
      ay = png.height - PAD - Math.round(piece.foot * w),
      frame = (suffix, f) => ({ key: `isle/${piece.id}${suffix}`, ...f, png: capPng(f.png).png });
    if (piece.kind === 'small') return [frame('', { png: capPng(grounded(png)).png, ax, ay })];
    const cast = frame('_shade', castOf(png, ax, ay));
    if (piece.kind !== 'rock')
      return [
        frame('', { png, ax, ay }),
        cast,
        frame('_sand', trimmed(capPng(footingOf(png, ay, false)).png, ax, ay)),
        frame('_turf', trimmed(capPng(footingOf(png, ay, true)).png, ax, ay)),
      ];
    return [
      frame('', { png, ax, ay }),
      cast,
      frame('_under', underOf(png, ax, ay)),
      frame('_foam', { png: softFoam(png), ax, ay }),
    ];
  });
}

const samePng = (path, png) => {
  const shipped = PNG.sync.read(readFileSync(path));
  return shipped.width === png.width && Buffer.compare(shipped.data, png.data) === 0;
};

const sameText = (path, text) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n') === text;

/** Builds the atlas from the sheets; writes it unless `check` is set. */
export function run({ source = SOURCE_DIR, assets = DEFAULT_ASSETS, check = false } = {}) {
  const items = [
      ...SHEETS.flatMap(({ file, cells, rows, pieces }) =>
        finishSheet(PNG.sync.read(readFileSync(join(source, file))), cells, pieces, rows),
      ),
      ...['x', 'y'].flatMap((axis) => [
        { key: `isle/drag_${axis}`, ...trailOf(axis, false) },
        { key: `isle/prints_${axis}`, ...trailOf(axis, true) },
      ]),
    ],
    feet = feetJson(
      Object.fromEntries(
        items
          .filter((f) => items.some((o) => o.key === `${f.key}_under`))
          .map((f) => [f.key, feetOf(f.png, f.ax, f.ay)]),
      ),
    ),
    { sheet, frames } = packFrames(items, 4096),
    text = JSON.stringify({ resolution: RESOLUTION, frames }, null, 2) + '\n',
    pngPath = join(assets, 'isle.png'),
    jsonPath = join(assets, 'isle.json');
  if (check)
    return {
      same: sameText(jsonPath, text) && sameText(FEET, feet) && samePng(pngPath, sheet),
      items,
      sheet,
    };
  writeFileSync(pngPath, PNG.sync.write(sheet));
  writeFileSync(jsonPath, text);
  writeFileSync(FEET, feet);
  return { same: false, items, sheet };
}

if (isMain(import.meta.url)) {
  const check = process.argv.includes('--check'),
    { same, sheet } = run({ check });
  if (check) {
    console.log(same ? 'isle is up to date' : 'isle differs from the sheets');
    process.exit(same ? 0 : 1);
  }
  console.log(`isle: ${sheet.width}x${sheet.height}`);
}
