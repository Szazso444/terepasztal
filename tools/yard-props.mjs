#!/usr/bin/env node
/**
 * The town pieces of the dressing kit: shed, lamp posts, bench, planters, shrubs, hand crane,
 * stacked timber, fountain and street trees, cut from one painted sheet
 * (`assets/source/yards-2026-12-21/sheet.png`), the things of a town square and of the countryside
 * from two more (`assets/source/town-square-2026-12-22/`), and the picket fence, cobbles and doorstep, drawn
 * here. It writes the frames into the dressing kit's source folder and their anchors into its
 * `atlas.json`; the atlas is then packed as before:
 *
 *   node tools/yard-props.mjs
 *   node tools/pack-atlas.mjs dressing --src assets/source/terrain-dressing-2026-12-19 --max 2048
 *
 * `--check` writes nothing and fails when a frame or an anchor differs from what is committed.
 * Frames are at four texels per world pixel, as the rest of the kit.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { isMain } from './is-main.mjs';

export const SHEETS = {
  yard: 'assets/source/yards-2026-12-21/sheet.png',
  square: 'assets/source/town-square-2026-12-22/square.png',
  country: 'assets/source/town-square-2026-12-22/country.png',
  lineside: 'assets/source/lineside-2026-12-22/lineside-a1.png',
  works: 'assets/source/lineside-2026-12-22/works-a1.png',
  street: 'assets/source/waterlife-2026-12-22/street-a1.png',
};
const KIT = 'assets/source/terrain-dressing-2026-12-19';
const COLS = 4;
const ROWS = 4;
/** Alpha from which a sheet pixel belongs to an object (the backdrop's haze lies under it). */
const SOLID = 96;

/**
 * The painted pieces: the sheet (`yard` if not said), the cell, the width in texels, where the foot stands (`ax`, a share of the
 * width) and how far above the picture's lowest row (`lift`, a share of the width). `mirror` names
 * the picture flipped left to right, the one that lies along the other tile axis.
 */
export const PAINTED = [
  { name: 'shed', cell: [0, 0], w: 104, ax: 0.5, lift: 0.24 },
  { name: 'lamp_post', cell: [1, 0], w: 30, ax: 0.5, lift: 0.3 },
  { name: 'bench_B', mirror: 'bench_A', cell: [2, 0], w: 70, ax: 0.5, lift: 0.22 },
  { name: 'planter_B', mirror: 'planter_A', cell: [3, 0], w: 68, ax: 0.5, lift: 0.2 },
  { name: 'shrub_pink', cell: [0, 1], w: 54, ax: 0.5, lift: 0.2 },
  { name: 'shrub_white', cell: [1, 1], w: 52, ax: 0.5, lift: 0.2 },
  { name: 'topiary', cell: [2, 1], w: 40, ax: 0.5, lift: 0.26 },
  { name: 'tub_geranium', cell: [3, 1], w: 46, ax: 0.5, lift: 0.22 },
  { name: 'hand_crane', cell: [0, 2], w: 112, ax: 0.38, lift: 0.17 },
  { name: 'timber_logs_B', mirror: 'timber_logs_A', cell: [1, 2], w: 100, ax: 0.5, lift: 0.24 },
  { name: 'timber_planks_B', mirror: 'timber_planks_A', cell: [2, 2], w: 100, ax: 0.5, lift: 0.22 },
  { name: 'fountain', cell: [3, 2], w: 116, ax: 0.5, lift: 0.3 },
  { name: 'tree_green', cell: [0, 3], w: 100, ax: 0.5, lift: 0.04 },
  { name: 'tree_autumn', cell: [1, 3], w: 100, ax: 0.5, lift: 0.04 },
  { name: 'tree_birch', cell: [2, 3], w: 76, ax: 0.5, lift: 0.05 },
  { name: 'gate_lamp', cell: [3, 3], w: 38, ax: 0.5, lift: 0.25 },
  {
    sheet: 'square',
    name: 'stall_fruit_B',
    mirror: 'stall_fruit_A',
    cell: [0, 0],
    w: 104,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'square',
    name: 'stall_bread_B',
    mirror: 'stall_bread_A',
    cell: [1, 0],
    w: 104,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'square',
    name: 'stall_flowers_B',
    mirror: 'stall_flowers_A',
    cell: [2, 0],
    w: 104,
    ax: 0.5,
    lift: 0.24,
  },
  { sheet: 'square', name: 'kiosk', cell: [3, 0], w: 78, ax: 0.5, lift: 0.24 },
  { sheet: 'square', name: 'bandstand', cell: [0, 1], w: 140, ax: 0.5, lift: 0.26 },
  { sheet: 'square', name: 'statue', cell: [1, 1], w: 46, ax: 0.5, lift: 0.25 },
  { sheet: 'square', name: 'post_clock', cell: [2, 1], w: 29, ax: 0.5, lift: 0.22 },
  { sheet: 'square', name: 'poster_column', cell: [3, 1], w: 40, ax: 0.5, lift: 0.2 },
  { sheet: 'square', name: 'cafe_table', cell: [0, 2], w: 76, ax: 0.5, lift: 0.2 },
  { sheet: 'square', name: 'street_pump', cell: [1, 2], w: 56, ax: 0.5, lift: 0.2 },
  { sheet: 'square', name: 'flower_round', cell: [2, 2], w: 104, ax: 0.5, lift: 0.3 },
  {
    sheet: 'square',
    name: 'box_hedge_A',
    mirror: 'box_hedge_B',
    cell: [3, 2],
    w: 96,
    ax: 0.5,
    lift: 0.26,
  },
  {
    sheet: 'square',
    name: 'bike_rack_B',
    mirror: 'bike_rack_A',
    cell: [1, 3],
    w: 92,
    ax: 0.5,
    lift: 0.24,
  },
  { sheet: 'square', name: 'tree_guard', cell: [2, 3], w: 96, ax: 0.5, lift: 0.17 },
  { sheet: 'square', name: 'memorial', cell: [3, 3], w: 84, ax: 0.5, lift: 0.27 },
  {
    sheet: 'lineside',
    name: 'sleepers_B',
    mirror: 'sleepers_A',
    cell: [1, 0],
    w: 92,
    ax: 0.5,
    lift: 0.26,
  },
  {
    sheet: 'lineside',
    name: 'rail_pile_B',
    mirror: 'rail_pile_A',
    cell: [2, 0],
    w: 108,
    ax: 0.5,
    lift: 0.2,
  },
  {
    sheet: 'lineside',
    name: 'track_hut_B',
    mirror: 'track_hut_A',
    cell: [3, 0],
    w: 104,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'lineside',
    name: 'coal_bunker_B',
    mirror: 'coal_bunker_A',
    cell: [1, 1],
    w: 96,
    ax: 0.5,
    lift: 0.24,
  },
  { sheet: 'lineside', name: 'ballast_heap', cell: [3, 2], w: 84, ax: 0.5, lift: 0.2 },
  {
    sheet: 'lineside',
    name: 'tool_chests_B',
    mirror: 'tool_chests_A',
    cell: [3, 3],
    w: 62,
    ax: 0.5,
    lift: 0.22,
  },
  {
    sheet: 'lineside',
    name: 'telegraph_pole_B',
    mirror: 'telegraph_pole_A',
    cell: [0, 0],
    w: 100,
    ax: 0.5,
    lift: 0.06,
  },
  {
    sheet: 'lineside',
    name: 'water_crane_A',
    mirror: 'water_crane_B',
    cell: [0, 1],
    w: 106,
    ax: 0.28,
    lift: 0.14,
  },
  { sheet: 'lineside', name: 'water_tank', cell: [2, 1], w: 124, ax: 0.5, lift: 0.24 },
  { sheet: 'lineside', name: 'distance_stone', cell: [0, 2], w: 26, ax: 0.5, lift: 0.2 },
  {
    sheet: 'lineside',
    name: 'buffer_stop_B',
    mirror: 'buffer_stop_A',
    cell: [1, 2],
    w: 88,
    ax: 0.5,
    lift: 0.26,
  },
  {
    sheet: 'lineside',
    name: 'rail_trolley_B',
    mirror: 'rail_trolley_A',
    cell: [2, 2],
    w: 88,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'lineside',
    name: 'loading_ramp_B',
    mirror: 'loading_ramp_A',
    cell: [0, 3],
    w: 104,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'lineside',
    name: 'cabbage_bed_B',
    mirror: 'cabbage_bed_A',
    cell: [1, 3],
    w: 104,
    ax: 0.5,
    lift: 0.26,
  },
  {
    sheet: 'lineside',
    name: 'keepers_box_B',
    mirror: 'keepers_box_A',
    cell: [2, 3],
    w: 76,
    ax: 0.5,
    lift: 0.26,
  },
  {
    sheet: 'works',
    name: 'mine_tub_B',
    mirror: 'mine_tub_A',
    cell: [0, 0],
    w: 68,
    ax: 0.5,
    lift: 0.22,
  },
  { sheet: 'works', name: 'ore_heap', cell: [0, 1], w: 84, ax: 0.5, lift: 0.2 },
  {
    sheet: 'works',
    name: 'log_stack_B',
    mirror: 'log_stack_A',
    cell: [1, 0],
    w: 94,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'works',
    name: 'board_stack_B',
    mirror: 'board_stack_A',
    cell: [2, 0],
    w: 94,
    ax: 0.5,
    lift: 0.26,
  },
  { sheet: 'works', name: 'sawdust', cell: [3, 0], w: 84, ax: 0.5, lift: 0.2 },
  { sheet: 'works', name: 'stone_blocks', cell: [1, 1], w: 86, ax: 0.5, lift: 0.22 },
  { sheet: 'works', name: 'brick_pallet', cell: [2, 1], w: 68, ax: 0.5, lift: 0.26 },
  {
    sheet: 'works',
    name: 'barrel_heap_B',
    mirror: 'barrel_heap_A',
    cell: [3, 1],
    w: 70,
    ax: 0.5,
    lift: 0.2,
  },
  { sheet: 'works', name: 'oil_drums', cell: [0, 2], w: 62, ax: 0.5, lift: 0.2 },
  {
    sheet: 'works',
    name: 'derrick_B',
    mirror: 'derrick_A',
    cell: [1, 2],
    w: 84,
    ax: 0.5,
    lift: 0.2,
  },
  {
    sheet: 'works',
    name: 'girders_B',
    mirror: 'girders_A',
    cell: [2, 2],
    w: 96,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'works',
    name: 'flywheel_B',
    mirror: 'flywheel_A',
    cell: [3, 2],
    w: 64,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'works',
    name: 'grindstone_B',
    mirror: 'grindstone_A',
    cell: [0, 3],
    w: 62,
    ax: 0.5,
    lift: 0.22,
  },
  { sheet: 'works', name: 'sack_heap', cell: [1, 3], w: 76, ax: 0.5, lift: 0.22 },
  {
    sheet: 'works',
    name: 'workbench_B',
    mirror: 'workbench_A',
    cell: [2, 3],
    w: 96,
    ax: 0.5,
    lift: 0.2,
  },
  {
    sheet: 'works',
    name: 'log_sledge_B',
    mirror: 'log_sledge_A',
    cell: [3, 3],
    w: 88,
    ax: 0.5,
    lift: 0.2,
  },
  {
    sheet: 'street',
    name: 'car_black_A',
    mirror: 'car_black_B',
    cell: [0, 0],
    w: 100,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'street',
    name: 'car_green_B',
    mirror: 'car_green_A',
    cell: [1, 0],
    w: 108,
    ax: 0.5,
    lift: 0.24,
  },
  { sheet: 'street', name: 'van_A', mirror: 'van_B', cell: [2, 0], w: 106, ax: 0.5, lift: 0.24 },
  { sheet: 'street', name: 'cab_B', mirror: 'cab_A', cell: [3, 0], w: 116, ax: 0.5, lift: 0.2 },
  { sheet: 'street', name: 'phone_box', cell: [0, 1], w: 38, ax: 0.5, lift: 0.24 },
  { sheet: 'street', name: 'letter_box', cell: [1, 1], w: 26, ax: 0.5, lift: 0.2 },
  {
    sheet: 'street',
    name: 'news_stand_B',
    mirror: 'news_stand_A',
    cell: [2, 1],
    w: 76,
    ax: 0.5,
    lift: 0.24,
  },
  { sheet: 'street', name: 'hydrant', cell: [3, 1], w: 22, ax: 0.5, lift: 0.24 },
  {
    sheet: 'street',
    name: 'tram_shelter_B',
    mirror: 'tram_shelter_A',
    cell: [0, 2],
    w: 88,
    ax: 0.5,
    lift: 0.26,
  },
  { sheet: 'street', name: 'lamp_double', cell: [1, 2], w: 50, ax: 0.5, lift: 0.1 },
  {
    sheet: 'street',
    name: 'flower_cart_B',
    mirror: 'flower_cart_A',
    cell: [2, 2],
    w: 78,
    ax: 0.5,
    lift: 0.2,
  },
  { sheet: 'street', name: 'organ_B', mirror: 'organ_A', cell: [3, 2], w: 68, ax: 0.5, lift: 0.22 },
  {
    sheet: 'street',
    name: 'horse_trough_B',
    mirror: 'horse_trough_A',
    cell: [0, 3],
    w: 76,
    ax: 0.5,
    lift: 0.26,
  },
  {
    sheet: 'street',
    name: 'railing_A',
    mirror: 'railing_B',
    cell: [1, 3],
    w: 112,
    ax: 0.5,
    lift: 0.26,
  },
  {
    sheet: 'street',
    name: 'rose_bed_B',
    mirror: 'rose_bed_A',
    cell: [2, 3],
    w: 108,
    ax: 0.5,
    lift: 0.26,
  },
  { sheet: 'street', name: 'drinking_fountain', cell: [3, 3], w: 40, ax: 0.5, lift: 0.22 },
  { sheet: 'country', name: 'haystack_pole', cell: [0, 0], w: 88, ax: 0.5, lift: 0.18 },
  { sheet: 'country', name: 'sheaves_big', cell: [1, 0], w: 62, ax: 0.5, lift: 0.16 },
  {
    sheet: 'country',
    name: 'beehives_A',
    mirror: 'beehives_B',
    cell: [2, 0],
    w: 88,
    ax: 0.5,
    lift: 0.24,
  },
  { sheet: 'country', name: 'signpost', cell: [3, 0], w: 54, ax: 0.5, lift: 0.06 },
  { sheet: 'country', name: 'shrine', cell: [0, 1], w: 46, ax: 0.5, lift: 0.24 },
  {
    sheet: 'country',
    name: 'wall_gap_A',
    mirror: 'wall_gap_B',
    cell: [2, 1],
    w: 108,
    ax: 0.5,
    lift: 0.27,
  },
  {
    sheet: 'country',
    name: 'hay_cart_A',
    mirror: 'hay_cart_B',
    cell: [0, 2],
    w: 104,
    ax: 0.5,
    lift: 0.22,
  },
  {
    sheet: 'country',
    name: 'shepherd_hut_B',
    mirror: 'shepherd_hut_A',
    cell: [1, 2],
    w: 112,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'country',
    name: 'log_trough_B',
    mirror: 'log_trough_A',
    cell: [2, 2],
    w: 88,
    ax: 0.5,
    lift: 0.24,
  },
  { sheet: 'country', name: 'high_seat', cell: [3, 2], w: 74, ax: 0.5, lift: 0.22 },
  {
    sheet: 'country',
    name: 'fallen_tree_B',
    mirror: 'fallen_tree_A',
    cell: [0, 3],
    w: 96,
    ax: 0.5,
    lift: 0.24,
  },
  { sheet: 'country', name: 'campfire', cell: [1, 3], w: 80, ax: 0.5, lift: 0.2 },
  {
    sheet: 'country',
    name: 'rowing_boat_A',
    mirror: 'rowing_boat_B',
    cell: [2, 3],
    w: 96,
    ax: 0.5,
    lift: 0.24,
  },
  {
    sheet: 'country',
    name: 'jetty_A',
    mirror: 'jetty_B',
    cell: [3, 3],
    w: 120,
    ax: 0.5,
    lift: 0.26,
  },
];

const image = (w, h) => ({ w, h, data: new Float64Array(w * h * 4) });

/** Area-weighted resize of a premultiplied image. */
function resize(src, w, h) {
  const out = image(w, h),
    sx = src.w / w,
    sy = src.h / h;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sum = [0, 0, 0, 0];
      let area = 0;
      for (let v = Math.floor(y * sy); v < Math.min(src.h, Math.ceil((y + 1) * sy)); v++) {
        const wy = Math.min(v + 1, (y + 1) * sy) - Math.max(v, y * sy);
        for (let u = Math.floor(x * sx); u < Math.min(src.w, Math.ceil((x + 1) * sx)); u++) {
          const a = wy * (Math.min(u + 1, (x + 1) * sx) - Math.max(u, x * sx));
          for (let c = 0; c < 4; c++) sum[c] += a * src.data[(v * src.w + u) * 4 + c];
          area += a;
        }
      }
      for (let c = 0; c < 4; c++) out.data[(y * w + x) * 4 + c] = sum[c] / area;
    }
  return out;
}

function toPng(img) {
  const png = new PNG({ width: img.w, height: img.h });
  for (let i = 0; i < img.w * img.h; i++) {
    const a = img.data[i * 4 + 3];
    for (let c = 0; c < 3; c++)
      png.data[i * 4 + c] = a > 0 ? Math.min(255, Math.round(img.data[i * 4 + c] / a)) : 0;
    png.data[i * 4 + 3] = Math.round(a * 255);
  }
  return png;
}

/** The object of one cell of the sheet, trimmed, premultiplied. */
function cut(sheet, [col, row]) {
  const cw = sheet.width / COLS,
    ch = sheet.height / ROWS,
    x0 = Math.round(col * cw),
    y0 = Math.round(row * ch),
    x1 = Math.round((col + 1) * cw),
    y1 = Math.round((row + 1) * ch),
    alpha = (x, y) => sheet.data[(y * sheet.width + x) * 4 + 3];
  let l = x1,
    t = y1,
    r = x0,
    b = y0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (alpha(x, y) >= SOLID) {
        l = Math.min(l, x);
        r = Math.max(r, x + 1);
        t = Math.min(t, y);
        b = Math.max(b, y + 1);
      }
  const out = image(r - l, b - t);
  for (let y = t; y < b; y++)
    for (let x = l; x < r; x++) {
      // a soft rim, but none of the haze round it
      const i = (y * sheet.width + x) * 4,
        a = Math.max(0, Math.min(1, (sheet.data[i + 3] - 40) / 200)),
        o = ((y - t) * out.w + (x - l)) * 4;
      for (let c = 0; c < 3; c++) out.data[o + c] = sheet.data[i + c] * a;
      out.data[o + 3] = a;
    }
  return out;
}

function flip(img) {
  const out = image(img.w, img.h);
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++)
      for (let c = 0; c < 4; c++)
        out.data[(y * img.w + x) * 4 + c] = img.data[(y * img.w + img.w - 1 - x) * 4 + c];
  return out;
}

// ---- drawn pieces ----

const inPolygon = (p, x, y) => {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > y !== p[j][1] > y) {
      const at = p[i][0] + ((y - p[i][1]) / (p[j][1] - p[i][1])) * (p[j][0] - p[i][0]);
      if (x < at) inside = !inside;
    }
  return inside;
};

/** Paints flat polygons, back to front, with four samples a side for the edges. */
function paint(w, h, shapes) {
  const S = 4,
    big = image(w * S, h * S);
  for (const { points, colour } of shapes) {
    const p = points.map(([x, y]) => [x * S, y * S]),
      xs = p.map((q) => q[0]),
      ys = p.map((q) => q[1]);
    for (
      let y = Math.max(0, Math.floor(Math.min(...ys)));
      y < Math.min(big.h, Math.max(...ys));
      y++
    )
      for (
        let x = Math.max(0, Math.floor(Math.min(...xs)));
        x < Math.min(big.w, Math.max(...xs));
        x++
      )
        if (inPolygon(p, x + 0.5, y + 0.5)) {
          const o = (y * big.w + x) * 4;
          big.data[o] = colour[0];
          big.data[o + 1] = colour[1];
          big.data[o + 2] = colour[2];
          big.data[o + 3] = 1;
        }
  }
  return resize(big, w, h);
}

const OUTLINE = [84, 66, 46];
const WOOD_LIT = [220, 206, 172];
const WOOD = [190, 174, 138];
const WOOD_SHADE = [148, 130, 100];

/** A picket fence segment, 64 texels across and 32 down (along x), the ground line's middle. */
function picket() {
  const w = 72,
    h = 70,
    x0 = 4,
    y0 = 34,
    // the ground line: two across for one down
    at = (u, up) => [x0 + u, y0 + u / 2 - up],
    board = (u, width, height, colour) => ({
      points: [
        at(u, 0),
        at(u + width, 0),
        at(u + width, height - 3),
        at(u + width / 2, height + 2),
        at(u, height - 3),
      ],
      colour,
    }),
    rail = (up, colour) => ({
      points: [at(0, up), at(64, up), at(64, up + 4), at(0, up + 4)],
      colour,
    }),
    shapes = [rail(8, WOOD_SHADE), rail(21, WOOD_SHADE)];
  for (let k = 0; k < 5; k++) {
    const u = 6 + k * 11.5;
    shapes.push(board(u - 1.2, 8.4, 31.5, OUTLINE));
    shapes.push(board(u, 6, 30, k % 2 ? WOOD : WOOD_LIT));
  }
  for (const u of [-2.5, 61.5]) {
    shapes.push(board(u - 1.2, 7.4, 36, OUTLINE));
    shapes.push(board(u, 5, 34.5, WOOD));
  }
  return { img: paint(w, h, shapes), ax: x0 + 32, ay: y0 + 16 };
}

/** A small stable noise 0..1. */
const noise = (a, b) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/**
 * Flat stones laid in tile coordinates: `n` by `n` stones over the square `half` of a tile each way,
 * on a joint colour, the outermost dropped here and there so the edge breaks up.
 */
function stones(n, half, seed, ragged) {
  const w = Math.round(256 * half * 2) + 4,
    h = Math.round(128 * half * 2) + 4,
    iso = (u, v) => [w / 2 + (u - v) * 128, h / 2 + (u + v) * 64],
    size = (2 * half) / n,
    shapes = [];
  const tones = [
    [198, 178, 142],
    [186, 166, 132],
    [208, 190, 154],
    [176, 160, 132],
  ];
  const cells = [];
  for (let j = 0; j < n; j++) {
    const shift = j % 2 ? 0.5 : 0;
    for (let i = 0; i < n; i++) {
      const u = -half + (i + shift) * size,
        v = -half + j * size,
        edge = i === 0 || j === 0 || j === n - 1 || i === n - 1;
      if (edge && noise(i + seed, j * 3) < ragged) continue;
      cells.push([u, v, i, j]);
    }
  }
  const quad = (u0, v0, u1, v1) => [iso(u0, v0), iso(u1, v0), iso(u1, v1), iso(u0, v1)];
  for (const [u, v] of cells)
    shapes.push({
      points: quad(u - 0.008, v - 0.008, u + size + 0.008, v + size + 0.008),
      colour: [146, 126, 96],
    });
  for (const [u, v, i, j] of cells) {
    const k = () => size * (0.04 + 0.08 * noise(i * 5 + seed, j * 7 + shapes.length));
    shapes.push({
      points: quad(u + k(), v + k(), u + size - k(), v + size - k()),
      colour: tones[Math.floor(noise(i + seed * 2, j + 11) * tones.length)],
    });
  }
  return { img: paint(w, h, shapes), ax: w / 2, ay: h / 2 };
}

/** Every drawn piece by name. */
export function drawn() {
  const a = picket();
  return {
    picket_A: a,
    picket_B: { img: flip(a.img), ax: a.img.w - a.ax, ay: a.ay },
    yard_cobble: stones(7, 0.47, 3, 0.3),
    doorstep: stones(3, 0.21, 8, 0.25),
  };
}

/** The painted sheets by name. */
export const readSheets = () =>
  Object.fromEntries(
    Object.entries(SHEETS).map(([name, file]) => [name, PNG.sync.read(readFileSync(file))]),
  );

/** Every piece the script makes: `{ name: { img, ax, ay } }`. */
export function pieces(sheets) {
  const out = drawn();
  for (const p of PAINTED) {
    const full = cut(sheets[p.sheet ?? 'yard'], p.cell),
      img = resize(full, p.w, Math.round((full.h * p.w) / full.w)),
      ax = Math.round(p.w * p.ax * 2) / 2,
      ay = Math.round(img.h - p.w * p.lift);
    out[p.name] = { img, ax, ay };
    if (p.mirror) out[p.mirror] = { img: flip(img), ax: p.w - ax, ay };
  }
  return out;
}

function main() {
  const check = process.argv.includes('--check'),
    made = pieces(readSheets()),
    atlasPath = join(KIT, 'atlas.json'),
    atlas = JSON.parse(readFileSync(atlasPath, 'utf8')),
    stale = [];
  for (const [name, { img, ax, ay }] of Object.entries(made)) {
    const file = join(KIT, `${name}.png`),
      png = toPng(img),
      key = `dressing/${name}`;
    if (check) {
      let same = false;
      try {
        same = PNG.sync.read(readFileSync(file)).data.equals(png.data);
      } catch {
        same = false;
      }
      const a = atlas.frames[key];
      if (!same || !a || a.ax !== ax || a.ay !== ay) stale.push(name);
      continue;
    }
    writeFileSync(file, PNG.sync.write(png));
    atlas.frames[key] = { ax, ay };
  }
  if (check) {
    if (stale.length) {
      console.error(`yard-props: out of date: ${stale.join(', ')}`);
      process.exit(1);
    }
    console.log('yard-props: up to date');
    return;
  }
  writeFileSync(atlasPath, `${JSON.stringify(atlas, null, 2)}\n`);
  console.log(`yard-props: ${Object.keys(made).length} pieces written to ${KIT}`);
}

if (isMain(import.meta.url)) main();
