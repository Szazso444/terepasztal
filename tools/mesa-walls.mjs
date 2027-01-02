#!/usr/bin/env node
/**
 * Cuts the red country's cliffs out of their painted sheet into single buttresses, so that a wall of
 * any length and bend can be set together from them (src/render/land/mesaWalls.ts), and packs them
 * with some fallen boulders into the atlas group `land_mesawall`
 * (`public/assets/land_mesawall.{png,json}`).
 *
 *   node tools/mesa-walls.mjs            # writes the atlas
 *   node tools/mesa-walls.mjs --check    # exits 1 if the shipped atlas differs
 *
 * A buttress is what lies between two lines down the sheet, from its rim to its skirt. Of the flat
 * top only a strip along the rim stays, fading out: the ground of the table land goes on there. Its
 * anchor is the middle of its rim. The first letter of a name says where it looks: `l` to the lower
 * left, in the light; `s` to the lower right, in shade; `f` to the front.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { capPng } from './atlas-cap.mjs';
import { packFrames } from './illustrated-sprites.mjs';
import { isMain } from './is-main.mjs';
import { trimmed } from './isle-sprites.mjs';

export const SHEET = 'assets/source/land-mesa/walls-a1.png';
export const GROUP = 'land_mesawall';
/** Texels to a world pixel of a piece at size 1. */
export const RESOLUTION = 3;

/** Id: the rim from left to right, then the left and the right side from top to bottom; none: the piece's own outline. */
const WALLS = {
  l_a: [
    [
      [72, 411],
      [97, 427],
      [113, 424],
    ],
    null,
    [
      [116, 424],
      [116, 470],
      [110, 490],
      [106, 515],
      [97, 530],
      [95, 558],
      [104, 575],
      [104, 640],
    ],
  ],
  l_b: [
    [
      [119, 441],
      [146, 454],
      [165, 446],
    ],
    [
      [118, 436],
      [116, 470],
      [110, 490],
      [106, 515],
      [97, 530],
      [95, 556],
      [106, 562],
      [106, 640],
    ],
    [
      [167, 446],
      [162, 485],
      [155, 520],
      [149, 548],
      [154, 562],
      [150, 590],
      [152, 640],
    ],
  ],
  l_c: [
    [
      [181, 479],
      [198, 488],
      [221, 499],
      [242, 490],
    ],
    [
      [179, 474],
      [176, 510],
      [168, 520],
      [164, 552],
      [156, 565],
      [150, 588],
      [148, 640],
    ],
    [
      [245, 490],
      [243, 527],
      [233, 560],
      [227, 585],
      [222, 600],
      [233, 610],
      [233, 640],
    ],
  ],
  l_d: [
    [
      [249, 491],
      [267, 504],
      [281, 496],
      [288, 494],
      [305, 481],
    ],
    [
      [248, 488],
      [243, 530],
      [234, 560],
      [226, 588],
      [221, 610],
      [216, 616],
      [214, 640],
    ],
    null,
  ],
  l_e: [
    [
      [425, 418],
      [445, 431],
      [460, 428],
    ],
    null,
    [
      [455, 436],
      [452, 470],
      [447, 500],
      [445, 515],
      [437, 528],
      [435, 550],
      [446, 562],
      [446, 640],
    ],
  ],
  l_f: [
    [
      [456, 441],
      [479, 453],
      [500, 446],
    ],
    [
      [454, 440],
      [451, 480],
      [446, 515],
      [437, 528],
      [434, 552],
      [428, 560],
      [428, 640],
    ],
    [
      [505, 445],
      [497, 470],
      [495, 490],
      [489, 520],
      [486, 548],
      [481, 558],
      [475, 580],
      [475, 640],
    ],
  ],
  l_g: [
    [
      [511, 474],
      [526, 483],
      [544, 491],
      [563, 484],
    ],
    [
      [510, 468],
      [506, 500],
      [500, 510],
      [494, 545],
      [484, 555],
      [475, 587],
      [474, 640],
    ],
    [
      [567, 482],
      [567, 520],
      [558, 555],
      [553, 577],
      [545, 600],
      [556, 612],
      [558, 640],
    ],
  ],
  l_h: [
    [
      [808, 459],
      [826, 470],
      [849, 478],
      [869, 469],
    ],
    [
      [806, 452],
      [803, 490],
      [795, 500],
      [791, 532],
      [782, 542],
      [775, 570],
      [772, 585],
      [770, 640],
    ],
    [
      [872, 466],
      [873, 505],
      [866, 540],
      [862, 575],
      [868, 592],
      [876, 605],
      [876, 640],
    ],
  ],
  s_a: [
    [
      [36, 141],
      [52, 153],
      [72, 163],
      [93, 150],
    ],
    null,
    [
      [95, 147],
      [97, 185],
      [107, 235],
      [118, 255],
      [127, 262],
      [127, 300],
    ],
  ],
  s_b: [
    [
      [100, 148],
      [120, 158],
      [142, 148],
      [162, 137],
    ],
    [
      [96, 146],
      [98, 175],
      [108, 235],
      [118, 255],
      [118, 270],
      [105, 300],
    ],
    [
      [163, 135],
      [166, 168],
      [174, 180],
      [180, 212],
      [188, 225],
      [194, 250],
      [194, 300],
    ],
  ],
  s_c: [
    [
      [178, 108],
      [196, 112],
      [224, 98],
    ],
    [
      [176, 104],
      [181, 145],
      [187, 165],
      [190, 190],
      [192, 215],
      [188, 235],
      [187, 300],
    ],
    [
      [226, 95],
      [227, 125],
      [234, 165],
      [238, 178],
      [246, 187],
      [250, 200],
      [250, 214],
      [266, 218],
      [266, 300],
    ],
  ],
  s_d: [
    [
      [231, 83],
      [247, 86],
      [272, 71],
    ],
    [
      [228, 80],
      [228, 130],
      [235, 165],
      [246, 188],
      [251, 205],
      [238, 225],
      [236, 300],
    ],
    null,
  ],
  s_e: [
    [
      [461, 142],
      [480, 149],
      [500, 141],
      [515, 132],
    ],
    [
      [456, 140],
      [457, 180],
      [468, 225],
      [479, 255],
      [466, 268],
      [466, 300],
    ],
    [
      [516, 130],
      [520, 165],
      [529, 180],
      [533, 205],
      [540, 215],
      [549, 240],
      [550, 250],
      [552, 300],
    ],
  ],
  s_f: [
    [
      [522, 102],
      [543, 111],
      [569, 97],
    ],
    [
      [525, 100],
      [528, 140],
      [535, 165],
      [537, 195],
      [533, 210],
      [538, 230],
      [540, 300],
    ],
    [
      [570, 96],
      [572, 130],
      [579, 175],
      [588, 190],
      [590, 212],
      [597, 216],
      [597, 300],
    ],
  ],
  s_g: [
    [
      [838, 129],
      [857, 137],
      [880, 127],
      [897, 116],
    ],
    [
      [832, 126],
      [834, 165],
      [840, 210],
      [846, 240],
      [832, 262],
      [830, 300],
    ],
    [
      [898, 113],
      [903, 150],
      [910, 155],
      [914, 185],
      [922, 197],
      [931, 225],
      [932, 300],
    ],
  ],
  s_h: [
    [
      [757, 127],
      [773, 136],
      [794, 146],
      [828, 131],
    ],
    null,
    [
      [831, 126],
      [834, 165],
      [838, 180],
      [840, 210],
      [846, 240],
      [832, 250],
      [830, 300],
    ],
  ],
  // two and more buttresses that belong together, for long straight walls, and the whole front corner
  l_wide_a: [
    [
      [181, 479],
      [198, 488],
      [221, 499],
      [242, 490],
      [267, 504],
      [288, 494],
      [305, 481],
    ],
    [
      [179, 474],
      [176, 510],
      [168, 520],
      [164, 552],
      [156, 565],
      [150, 588],
      [148, 640],
    ],
    null,
  ],
  l_wide_b: [
    [
      [511, 474],
      [526, 483],
      [544, 491],
      [563, 484],
      [595, 498],
      [616, 488],
      [633, 477],
    ],
    [
      [510, 468],
      [506, 500],
      [500, 510],
      [494, 545],
      [484, 555],
      [475, 587],
      [474, 640],
    ],
    null,
  ],
  l_wide_c: [
    [
      [808, 459],
      [826, 470],
      [849, 478],
      [869, 469],
      [911, 488],
      [932, 477],
      [949, 466],
    ],
    [
      [806, 452],
      [803, 490],
      [795, 500],
      [791, 532],
      [782, 542],
      [775, 570],
      [772, 585],
      [770, 640],
    ],
    null,
  ],
  s_wide_a: [
    [
      [36, 141],
      [52, 153],
      [72, 163],
      [93, 150],
      [120, 158],
      [142, 148],
      [162, 137],
    ],
    null,
    [
      [163, 135],
      [166, 168],
      [174, 180],
      [180, 212],
      [188, 225],
      [194, 250],
      [194, 300],
    ],
  ],
  s_wide_b: [
    [
      [392, 135],
      [408, 147],
      [429, 157],
      [450, 147],
      [480, 149],
      [500, 141],
      [515, 132],
    ],
    null,
    [
      [516, 130],
      [520, 165],
      [529, 180],
      [533, 205],
      [540, 215],
      [549, 240],
      [550, 250],
      [552, 300],
    ],
  ],
  s_wide_c: [
    [
      [757, 127],
      [773, 136],
      [794, 146],
      [828, 131],
      [857, 137],
      [880, 127],
      [897, 116],
    ],
    null,
    [
      [898, 113],
      [903, 150],
      [910, 155],
      [914, 185],
      [922, 197],
      [931, 225],
      [932, 300],
    ],
  ],
  f_a: [
    [
      [75, 774],
      [82, 782],
      [99, 791],
      [118, 787],
    ],
    null,
    [
      [113, 795],
      [109, 830],
      [105, 855],
      [101, 875],
      [92, 885],
      [88, 900],
      [115, 915],
      [115, 940],
      [99, 945],
      [99, 1000],
    ],
  ],
  f_c: [
    [
      [151, 813],
      [175, 820],
      [200, 809],
    ],
    [
      [149, 806],
      [146, 848],
      [139, 860],
      [136, 885],
      [127, 900],
      [120, 925],
      [128, 930],
      [134, 950],
      [134, 1000],
    ],
    [
      [202, 806],
      [206, 840],
      [210, 865],
      [218, 895],
      [224, 915],
      [218, 1000],
    ],
  ],
  f_e: [
    [
      [233, 790],
      [240, 792],
      [250, 788],
      [270, 773],
    ],
    [
      [230, 788],
      [232, 830],
      [240, 840],
      [243, 870],
      [254, 886],
      [260, 915],
      [266, 935],
      [280, 1000],
    ],
    null,
  ],
};
/** The cell each wall is in, by its rim: a third of the sheet. */
const CELL = 1024 / 3;
/** How much darker the walls that look away from the sun are than they were painted. */
const SHADED = 0.9;

/** Fallen stones by their outlines. */
const STONES = {
  boulder_a: [
    [757, 893],
    [762, 873],
    [778, 868],
    [791, 863],
    [806, 869],
    [818, 871],
    [828, 896],
    [812, 909],
    [792, 914],
    [776, 904],
    [762, 901],
  ],
  boulder_b: [
    [51, 550],
    [64, 536],
    [85, 530],
    [94, 541],
    [95, 557],
    [83, 563],
    [73, 565],
    [54, 560],
  ],
  boulder_c: [
    [150, 611],
    [155, 601],
    [176, 590],
    [187, 596],
    [193, 617],
    [181, 621],
    [169, 626],
    [152, 617],
  ],
  boulder_d: [
    [741, 874],
    [747, 858],
    [765, 849],
    [778, 854],
    [783, 866],
    [764, 872],
    [760, 879],
    [744, 877],
  ],
  stone_a: [
    [820, 909],
    [831, 899],
    [843, 901],
    [849, 912],
    [836, 918],
    [823, 914],
  ],
  stone_b: [
    [802, 926],
    [813, 916],
    [823, 918],
    [830, 928],
    [818, 934],
    [805, 931],
  ],
  stone_c: [
    [882, 929],
    [889, 920],
    [900, 919],
    [908, 929],
    [897, 934],
    [884, 931],
  ],
};
/** Texels from a rim down to the ground before the foot. */
const FOOT = 118;
/** Where a line of points lies at `at` along axis `n`, held at its ends. */
function along(line, at, n) {
  const m = 1 - n;
  if (at <= line[0][n]) return line[0][m];
  for (let k = 1; k < line.length; k++)
    if (at <= line[k][n]) {
      const [a, b] = [line[k - 1], line[k]];
      return a[m] + ((b[m] - a[m]) * (at - a[n])) / (b[n] - a[n] || 1);
    }
  return line[line.length - 1][m];
}
/** How much of a texel `d` inside an edge is covered. */
const soft = (d) => Math.max(0, Math.min(1, d + 0.5));

function take(sheet, [x0, y0, x1, y1], cover, light = 1) {
  const out = new PNG({ width: x1 - x0, height: y1 - y0 });
  out.data.fill(0);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const k = (y * sheet.width + x) * 4,
        o = ((y - y0) * out.width + x - x0) * 4,
        a = sheet.data[k + 3] * cover(x + 0.5, y + 0.5);
      // the haze round the paint is no part of it
      if (a < 40) continue;
      for (let c = 0; c < 3; c++) out.data[o + c] = Math.round(sheet.data[k + c] * light);
      out.data[o + 3] = Math.round(a > 235 ? 255 : a);
    }
  return out;
}

/** Rows from the rim to the middle of the lower pale band in every finished piece, and to its foot. */
export const BAND = 72;
/**
 * A buttress straightened: every column of it moved up or down until its rim is one level row, the first of
 * the picture, and stretched so that the pale bands of all of them lie at one height. What stood above the rim is gone: the
 * ledge over the wall is drawn by who sets them.
 */
function wall(sheet, id, [rim, left, right]) {
  const column = Math.floor(rim[0][0] / CELL),
    row = Math.floor(rim[0][1] / CELL),
    box = [column, row, column + 1, row + 1].map((n) => Math.round(n * CELL)),
    raw = take(
      sheet,
      box,
      (x, y) => {
        // what lies on the ground before the foot ends softly beside the cut
        const wide = along(rim, x, 0) - y < -FOOT ? 10 : 1,
          a = left ? soft((x - along(left, y, 1)) / wide) : 1,
          b = right ? soft((along(right, y, 1) - x) / wide) : 1;
        return a * b;
      },
      id[0] === 's' ? SHADED : 1,
    ),
    // beside the rim its line goes on as steep as the wall runs
    first = rim[0],
    last = rim[rim.length - 1],
    run =
      id[0] === 'f'
        ? 0
        : Math.max(-0.5, Math.min(0.5, (last[1] - first[1]) / (last[0] - first[0]))),
    top = (x) =>
      (x < first[0]
        ? first[1] + (x - first[0]) * (id[0] === 'f' ? -0.45 : run)
        : x > last[0]
          ? last[1] + (x - last[0]) * (id[0] === 'f' ? -0.45 : run)
          : along(rim, x, 0)) - box[1],
    at = (x, y) => {
      const j = Math.floor(y),
        v = y - j,
        out = [0, 0, 0, 0];
      for (const [q, w] of [
        [j, 1 - v],
        [j + 1, v],
      ]) {
        if (q < 0 || q >= raw.height) continue;
        const k = (q * raw.width + x) * 4,
          a = raw.data[k + 3] * w;
        for (let c = 0; c < 3; c++) out[c] += raw.data[k + c] * a;
        out[3] += a;
      }
      for (let c = 0; c < 3; c++) out[c] /= out[3] || 1;
      return out;
    };
  // where its lower band is, on the whole
  let sum = 0,
    many = 0;
  for (let x = first[0]; x <= last[0]; x++)
    for (let d = 52; d < 100; d++) {
      const [r, g, b, a] = at(x - box[0], top(x) + d);
      if (a > 200 && b / r > 0.6 && r > 120 && g / r > 0.76) {
        sum += d;
        many++;
      }
    }
  const band = many > 40 ? sum / many : BAND,
    out = new PNG({ width: raw.width, height: 190 });
  out.data.fill(0);
  for (let x = 0; x < raw.width; x++)
    for (let y = 0; y < out.height; y++) {
      const d = y < BAND ? (y * band) / BAND : y - BAND + band,
        // the painted ledge's own line is left out
        [r, g, b, a] = at(x, top(x + box[0]) + 3 + d);
      out.data.set([r, g, b, a], (y * out.width + x) * 4);
    }
  sweep(out);
  const cut = trimmed(out, (first[0] + last[0]) / 2 - box[0], 0);
  return cut;
}
/** The row the foot of the rock lies at; sand and blocks are painted below it. */
const SAND = 118;
/**
 * Takes away the sand that was painted before the foot: all below it that can be reached from under the
 * picture without crossing a drawn line. The blocks stay, and the ground they come to lie on is its own.
 */
function sweep(png) {
  const { width, height, data } = png,
    at = (x, y) => (y * width + x) * 4,
    drawn = (k) => data[k + 3] > 60 && data[k] + data[k + 1] + data[k + 2] < 265,
    seen = new Uint8Array(width * height),
    todo = [],
    look = (x, y) => {
      if (x < 0 || y < SAND || x >= width || y >= height || seen[y * width + x]) return;
      seen[y * width + x] = 1;
      if (!drawn(at(x, y))) todo.push([x, y]);
    };
  for (let y = SAND; y < height; y++)
    for (let x = 0; x < width; x++) if (y === height - 1 || data[at(x, y) + 3] < 60) look(x, y);
  while (todo.length) {
    const [x, y] = todo.pop();
    data[at(x, y) + 3] = 0;
    look(x - 1, y);
    look(x + 1, y);
    look(x, y - 1);
    look(x, y + 1);
  }
}
function stone(sheet, outline) {
  const xs = outline.map((p) => p[0]),
    ys = outline.map((p) => p[1]),
    box = [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 3, Math.max(...ys) + 3],
    inside = (x, y) => {
      let hit = false;
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const [ax, ay] = outline[i],
          [bx, by] = outline[j];
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
      }
      return hit;
    },
    png = take(sheet, box, (x, y) => {
      let n = 0;
      for (const [dx, dy] of [
        [-0.3, -0.3],
        [0.3, -0.3],
        [-0.3, 0.3],
        [0.3, 0.3],
      ])
        if (inside(x + dx, y + dy)) n += 0.25;
      return n;
    });
  return trimmed(png, png.width / 2, png.height * 0.72);
}

/** Every frame, { key, png, ax, ay }. */
export function frames(sheet) {
  const list = [];
  for (const [id, cut] of Object.entries(WALLS)) list.push([id, wall(sheet, id, cut)]);
  for (const [id, line] of Object.entries(STONES)) list.push([id, stone(sheet, line)]);
  return list.map(([id, f]) => ({ key: `${GROUP}/${id}`, ...f, png: capPng(f.png).png }));
}

export function run({ assets = 'public/assets', check = false } = {}) {
  const items = frames(PNG.sync.read(readFileSync(SHEET))),
    { sheet, frames: table } = packFrames(items, 2048),
    text = JSON.stringify({ resolution: RESOLUTION, frames: table }, null, 2) + '\n',
    png = join(assets, `${GROUP}.png`),
    json = join(assets, `${GROUP}.json`);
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
  const check = process.argv.includes('--check'),
    { items, same } = run({ check });
  console.log(
    `${GROUP}: ${items.length} frames${check ? (same ? ', up to date' : ', differs') : ''}`,
  );
  process.exit(check && !same ? 1 : 0);
}
