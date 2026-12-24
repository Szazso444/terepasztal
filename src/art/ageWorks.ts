import { hash2 } from '../engine/rng';
import { PAL, mix, shade, type RGB } from './palette';
import { Scene, type Picture, type Rect, type Tex } from './solids';

/**
 * The works of the later ages: the Workshop, the Electronics Works, the Plastics Works and the
 * Luxury Works. Each fills its footprint, as the painted works do, stands on it with its own
 * picture at every rotation, and grows by a part of its own at levels 2, 3 and 4. A door is
 * `DOOR_H` px tall and stands on the front (south) wall of the tile its def names. The Laboratory
 * (laboratory.ts) is built of the same materials and fittings.
 */

/** A door's height: `DOOR_REFERENCE_PX` in render/assetScale.ts holds the same for these works. */
const DOOR_H = 13.2;
/** A door's width, px along the wall. */
const DOOR_W = 6;

// ------------------------------------------------------------------ materials

const BRICK: RGB[] = [
  [170, 92, 62],
  [182, 104, 72],
  [156, 82, 56],
];
export const TRIM: RGB = [212, 196, 164];
export const GREEN: RGB = [44, 78, 70];
const PALE: RGB[] = [
  [222, 217, 203],
  [228, 223, 208],
  [214, 209, 196],
];
const PANEL: RGB[] = [
  [186, 196, 198],
  [194, 204, 206],
  [178, 188, 190],
];
export const MARBLE: RGB[] = [
  [224, 206, 172],
  [230, 214, 182],
  [212, 193, 158],
];
export const SLATE: RGB[] = [PAL.roofSlate[0], [104, 113, 114], [92, 101, 102]];
const TANK: RGB[] = [
  [216, 214, 204],
  [222, 220, 211],
  [208, 206, 197],
];
const GLASS: RGB[] = [
  [58, 88, 100],
  [70, 104, 116],
  [48, 74, 86],
];
export const CLEAR: RGB[] = [
  [128, 172, 176],
  [146, 188, 190],
  [110, 154, 160],
];
const DECK: RGB[] = [
  [150, 152, 148],
  [158, 160, 156],
  [142, 144, 141],
];
export const YARD: RGB[] = [
  [168, 158, 138],
  [176, 166, 146],
  [158, 148, 129],
];
export const LAWN: RGB[] = [
  [104, 140, 68],
  [114, 150, 75],
  [95, 129, 62],
];
const TEAL: RGB = [62, 128, 132];
const PLUM: RGB = [132, 78, 116];
/** the three colours the plastic pellets come in */
const PELLETS: RGB[][] = [
  [
    [206, 92, 84],
    [220, 112, 100],
    [184, 76, 72],
  ],
  [
    [70, 152, 156],
    [92, 172, 174],
    [56, 130, 136],
  ],
  [
    [206, 172, 96],
    [216, 184, 112],
    [186, 152, 80],
  ],
];

// ------------------------------------------------------------------ textures

/** A quiet mix of a material's shades: broad patches, and hardly any grain in them. */
export function flat(shades: RGB[], seed: number): (u: number, v: number) => RGB {
  const tones = shades.map((c) => mix(shades[0], c, 0.7));
  return (u, v) => {
    const patch = hash2(Math.floor(u / 8), Math.floor(v / 7), seed);
    const grain = hash2(Math.floor(u), Math.floor(v), seed + 1);
    return tones[Math.floor((patch * 0.8 + grain * 0.2) * tones.length)];
  };
}

const darker = (shades: RGB[], f: number) => shades.map((c) => shade(c, f));

/** Brickwork: courses three px apart, seen as a slightly darker joint, on a stone plinth. */
export function brick(seed: number): Tex {
  const base = flat(BRICK, seed);
  const joint = flat(darker(BRICK, 0.9), seed);
  const plinth = shade(TRIM, 0.82);
  return (u, v) => (v < 2.5 ? plinth : v % 3 < 0.6 ? joint(u, v) : base(u, v));
}

/** Upright cladding with a seam every `step` px. */
function clad(shades: RGB[], step: number, seed: number): Tex {
  const base = flat(shades, seed);
  const seam = flat(darker(shades, 0.88), seed);
  const kerb: RGB = [122, 122, 116];
  return (u, v) => (v < 2 ? kerb : u % step < 0.7 ? seam(u, v) : base(u, v));
}

/** Slates or sheets laid in rows down a slope. */
export function rows(shades: RGB[], step: number, seed: number): Tex {
  const base = flat(shades, seed);
  const lap = flat(darker(shades, 0.87), seed);
  return (u, v) => (v % step < 0.7 ? lap(u, v) : base(u, v));
}

/** A flat roof with a pale parapet round it; `w` and `d` are its sides in tiles. */
export function deck(w: number, d: number, seed: number, rim: RGB = TRIM): Tex {
  const base = flat(DECK, seed);
  return (u, v) =>
    u < 1.8 || v < 1.8 || u > w * 32 - 1.8 || v > d * 32 - 1.8
      ? rim
      : u < 3.2 || v > d * 32 - 3.2
        ? shade(DECK[2], 0.8)
        : base(u, v);
}

/** Something on a wall: over (u, v) from its lower left corner it gives a colour, or null. */
interface Fitting {
  u: number;
  v: number;
  w: number;
  h: number;
  tex: Tex;
}

/** A wall with its fittings; the last one that covers a point is seen. */
export function wall(base: Tex, fittings: Fitting[]): Tex {
  return (u, v) => {
    for (let i = fittings.length - 1; i >= 0; i--) {
      const f = fittings[i];
      if (u < f.u || v < f.v || u >= f.u + f.w || v >= f.v + f.h) continue;
      const c = f.tex(u - f.u, v - f.v);
      if (c) return c;
    }
    return base(u, v);
  };
}

/** Panes with bars between them; `lamp` lights the panes: the renderer makes them shine at night. */
function panes(w: number, h: number, cols: number, tiers: number, lamp: boolean, bar: RGB): Tex {
  return (u, v) => {
    if (u < 0.8 || v < 0.8 || u > w - 0.8 || v > h - 0.8) return bar;
    const cu = (u / w) * cols;
    const cv = (v / h) * tiers;
    if ((cols > 1 && (cu % 1) * (w / cols) < 0.5) || (tiers > 1 && (cv % 1) * (h / tiers) < 0.5))
      return bar;
    // a lamp hangs high: the lower tier of a tall window is the dimmer one
    if (lamp) return tiers > 1 && cv < 1 ? PAL.amberDark : PAL.amber;
    return GLASS[u / w + v / h > 1.15 ? 1 : v < h * 0.35 ? 2 : 0];
  };
}

export function win(
  u: number,
  v: number,
  w: number,
  h: number,
  lamp = false,
  bar: RGB = TRIM,
): Fitting {
  const cols = Math.max(1, Math.round(w / 3.4));
  return { u, v, w, h, tex: panes(w, h, cols, h > 7 ? 2 : 1, lamp, bar) };
}

/** A window with a round head. */
export function arch(u: number, v: number, w: number, h: number, lamp: boolean, bar: RGB): Fitting {
  const inner = panes(w, h, Math.max(2, Math.round(w / 3.4)), 2, lamp, bar);
  const r = w / 2;
  return {
    u,
    v,
    w,
    h,
    tex: (x, y) => {
      const out = y > h - r ? Math.hypot(x - r, y - (h - r)) / r : 0;
      return out > 1 ? null : out > 0.78 ? bar : inner(x, y);
    },
  };
}

/** The street door: a dark leaf in a pale frame, `at` tiles along the wall from its left end. */
export function door(at: number, leaf: RGB, frame: RGB): Fitting {
  const w = DOOR_W;
  return {
    u: at * 32 - w / 2 - 1,
    v: 0,
    w: w + 2,
    h: DOOR_H + 1.2,
    tex: (u, v) => (u < 1 || u > w + 1 || v > DOOR_H ? frame : leaf),
  };
}

/** A gate wide enough for a lorry, in slats. */
export function gate(at: number, w: number, h: number, leaf: RGB, frame: RGB): Fitting {
  return {
    u: at * 32 - w / 2,
    v: 0,
    w,
    h,
    tex: (u, v) =>
      u < 1.2 || u > w - 1.2 || v > h - 1.4 ? frame : v % 2.6 < 0.7 ? shade(leaf, 0.78) : leaf,
  };
}

/** A band of colour across a wall. */
export function band(v: number, h: number, w: number, c: RGB): Fitting {
  return { u: 0, v, w, h, tex: () => c };
}

export const plain =
  (c: RGB): Tex =>
  () =>
    c;

export const ground = (shades: RGB[], seed: number) => (px: number, py: number) =>
  shades[
    Math.floor(
      (hash2(px >> 3, py >> 2, seed) * 0.6 + hash2(px >> 1, py >> 1, seed + 1) * 0.4) *
        shades.length,
    )
  ];

// ------------------------------------------------------------------ yard goods

/** A wooden crate with a lighter frame, `s` tiles wide. */
export function crate(sc: Scene, x: number, y: number, s = 0.17, z = 0, wood: RGB = PAL.timber[0]) {
  const w = s * 32;
  const side: Tex = (u, v) =>
    u < 0.9 || v < 0.9 || u > w - 0.9 || v > w * 0.9 - 0.9 ? shade(wood, 1.18) : wood;
  sc.box([x - s / 2, y - s / 2, x + s / 2, y + s / 2], z, w * 0.9, side, plain(shade(wood, 1.16)));
}

/** Sawn planks in a stack on two bearers, along x. */
function planks(sc: Scene, [x0, y0, x1, y1]: Rect, h: number) {
  const side: Tex = (u, v) =>
    v < 1 && u % 10 > 3 ? PAL.timber[2] : v % 2 < 0.6 ? PAL.timber[2] : PAL.timber[1];
  const end: Tex = (u, v) => (v % 2 < 0.6 || u % 3 < 0.6 ? PAL.timber[2] : PAL.sand[2]);
  const top: Tex = (_u, v) => (v % 3 < 0.6 ? PAL.timber[0] : PAL.timber[1]);
  sc.box([x0, y0, x1, y1], 0, h, { S: side, N: side, E: end, W: end }, top);
}

/** A stack with a stone cap, its foot at `z` sunk in a roof that reaches `roof`; its top is what building-life.mjs measures for the smoke. */
function stack(sc: Scene, x: number, y: number, z: number, h: number, seed: number, roof = z) {
  const base = flat(BRICK, seed);
  const side: Tex = (u, v) => (v % 3 < 0.6 ? shade(base(u, v), 0.88) : base(u, v));
  sc.box([x - 0.08, y - 0.08, x + 0.08, y + 0.08], z, h, side, plain(TRIM));
  sc.seat(roof);
  sc.box(
    [x - 0.1, y - 0.1, x + 0.1, y + 0.1],
    z + h,
    2,
    plain(TRIM),
    plain(shade(PAL.iron[2], 0.7)),
  );
}

/** A small tree with a round crown. */
function tree(sc: Scene, x: number, y: number, r: number, seed: number) {
  sc.rod([x, y, 0], [x, y, r], 1.2, PAL.trunk);
  sc.ball(x, y, r * 0.8, r, PAL.leaf.slice(0, 3), seed);
}

/** A clipped hedge. */
export function hedge(sc: Scene, r: Rect, h: number, seed: number) {
  const leaf = ground(PAL.leaf.slice(0, 3), seed);
  sc.box(
    r,
    0,
    h,
    (u, v) => shade(leaf(u * 2, v * 2), 0.92),
    (u, v) => leaf(u * 2, v * 2),
  );
}

// ------------------------------------------------------------------ the works

/** Workshop: a brick hall under a saw-tooth roof, its yard in front with crates and planks. */
function workshop(level: number): Scene {
  const sc = new Scene(2, 2);
  const [x0, y0, x1, y1] = [-0.94, -0.94, 0.94, 0.6];
  const h = 20;
  const len = (x1 - x0) * 32;
  const front = wall(brick(1), [
    win(1.4, 5, 6, 10),
    door(-0.5 - x0, PAL.trunkDark, TRIM),
    gate(1.02, 13, 15, GREEN, TRIM),
    win(41, 5, 7, 10, true),
    win(50.5, 5, 7, 10),
    band(h - 1.6, 1.6, len, TRIM),
  ]);
  const depth = (y1 - y0) * 32;
  const flank = wall(brick(2), [
    win(4, 5, 8, 10),
    win(16.5, 5, 8, 10, true),
    win(29, 5, 8, 10),
    band(h - 1.6, 1.6, depth, TRIM),
  ]);
  sc.cover([x0, y1, x1, 0.92], ground(YARD, 3), 4, 0.06);
  sc.box([x0, y0, x1, y1], 0, h, { S: front, E: flank, N: flank, W: flank }, plain(DECK[2]));
  // the saw-tooth roof: every tooth is glazed on its upright side
  const teeth = level >= 3 ? 3 : 4;
  const step = 0.47;
  const slate = rows(SLATE, 4, 5);
  const rise = 12;
  for (let i = 0; i < teeth; i++) {
    const a = x0 + i * step;
    const glass: Tex = (u, v) =>
      v < 1.6 || v > rise - 1.2 || u < 1.2 || u > depth - 1.2
        ? TRIM
        : u % 5 < 0.7
          ? GREEN
          : Math.floor(u / 5) % 4 === i % 4
            ? PAL.amber
            : CLEAR[v > 6 ? 1 : 0];
    const end: Tex = (u, v) => {
      const top = (u / (step * 32)) * rise;
      return top - v < 1.7 || top - v > 40 ? TRIM : brick(6)(u, v + 3);
    };
    // seen from behind the tooth leans the other way: its height is measured from its other end
    const rear: Tex = (u, v) => end(step * 32 - u, v);
    sc.solid([
      {
        pts: [
          [a + step, y1, h],
          [a + step, y0, h],
          [a + step, y0, h + rise],
          [a + step, y1, h + rise],
        ],
        tex: glass,
      },
      {
        pts: [
          [a, y0, h],
          [a, y1, h],
          [a + step, y1, h + rise],
          [a + step, y0, h + rise],
        ],
        tex: slate,
      },
      {
        pts: [
          [a, y1, h],
          [a + step, y1, h],
          [a + step, y1, h + rise],
        ],
        tex: end,
        up: [0, 0, 1],
      },
      {
        pts: [
          [a + step, y0, h],
          [a, y0, h],
          [a + step, y0, h + rise],
        ],
        tex: rear,
        up: [0, 0, 1],
      },
    ]);
  }
  if (level >= 3) {
    // the pattern shop: a two-storey bay in place of the last tooth
    const bay: Rect = [x0 + 3 * step + 0.02, y0, x1, y1];
    const w = (bay[2] - bay[0]) * 32;
    const up = wall(brick(7), [win(2.6, 5, w - 5, 9, true), band(0, 2.5, w, TRIM)]);
    const sideUp = wall(brick(8), [
      win(4, 5, 8, 9),
      win(16.5, 5, 8, 9, true),
      win(29, 5, 8, 9),
      band(0, 2.5, depth, TRIM),
    ]);
    sc.box(bay, h, 18, { S: up, N: up, E: sideUp, W: sideUp }, plain(DECK[2]));
    sc.gable(bay, h + 18, 8, slate, brick(9), 'y');
  }
  stack(sc, -0.84, -0.84, h + 2, level >= 4 ? 36 : 28, 10, h + 12);
  // the yard: planks and crates, more of them as the works grows, clear of the door in every view
  crate(sc, 0.2, 0.83, 0.15);
  planks(sc, [0.44, 0.7, 0.82, 0.9], level >= 2 ? 10 : 6);
  if (level >= 2) {
    // a travelling gantry over the plank stacks
    for (const x of [0.34, 0.9])
      sc.pipe(
        [
          [x, 0.66, 0],
          [x, 0.8, 25],
          [x, 0.94, 0],
        ],
        1.6,
        GREEN,
      );
    sc.box([0.28, 0.77, 0.96, 0.83], 25, 3.4, plain(PAL.brass), plain(shade(PAL.brass, 1.08)));
    sc.rod([0.62, 0.8, 11], [0.62, 0.8, 25], 0.6, PAL.iron[2]);
    crate(sc, 0.2, 0.83, 0.13, 4.3, PAL.timber[1]);
  }
  if (level >= 4) {
    // a second furnace flue, and a louvred cupola on the ridge of the pattern shop
    stack(sc, -0.84, -0.24, h + 2, 26, 11, h + 12);
    const louvre: Tex = (_u, v) => (v % 2 < 0.8 ? shade(TRIM, 0.8) : TRIM);
    const ridge = h + 26;
    sc.box([0.63, -0.42, 0.8, -0.2], ridge - 3, 9, louvre, plain(TRIM));
    sc.seat(ridge);
    sc.gable([0.61, -0.44, 0.82, -0.18], ridge + 6, 4, plain(PAL.copper[1]), louvre, 'y');
  }
  return sc;
}

/** Electronics Works: a clean pale hall with ribbon windows, plant and a dish on its roof. */
function electronicsWorks(level: number): Scene {
  const sc = new Scene(2, 2);
  const hall: Rect = [-0.94, -0.94, 0.94, 0.62];
  const [x0, y0, x1, y1] = hall;
  const h = 25;
  const len = (x1 - x0) * 32;
  const depth = (y1 - y0) * 32;
  const ribbon = (v: number, from: number, to: number, lampFrom: number): Fitting => ({
    u: from,
    v,
    w: to - from,
    h: 5.5,
    tex: (u, y) => {
      if (y < 0.7 || y > 4.8) return shade(PALE[2], 0.8);
      if (u % 6 < 0.6) return shade(GLASS[2], 0.85);
      const k = Math.floor(u / 6);
      return k === lampFrom || k === lampFrom + 1 ? PAL.amber : GLASS[y > 3 ? 1 : 0];
    },
  });
  const skin = clad(PALE, 12, 20);
  const line = band(h - 4.2, 1.4, 99, TEAL);
  const front = wall(skin, [
    ribbon(15, 26, len - 3, 3),
    ribbon(5, 26, len - 3, 0),
    line,
    // a tall light on each side of the entrance
    win(3, 3, 4, 11, false, PANEL[2]),
    win(21, 3, 4, 11, false, PANEL[2]),
    door(-0.5 - x0, GREEN, TEAL),
  ]);
  const flank = wall(skin, [ribbon(15, 3, depth - 3, 4), ribbon(5, 3, depth - 3, 1), line]);
  const back = wall(skin, [ribbon(15, 3, len - 3, 6), gate(1.4, 12, 13, PANEL[2], TEAL), line]);
  sc.cover([x0, y1, x1, 0.94], ground(LAWN, 21), 22, 0.03);
  sc.cover([-0.66, y1, -0.34, 0.97], ground(PAL.stone, 23), 24, 0.01);
  sc.box(
    hall,
    0,
    h,
    { S: front, E: flank, N: back, W: flank },
    deck(x1 - x0, y1 - y0, 25, PALE[1]),
  );
  // canopy over the door
  sc.box([-0.7, y1, -0.3, y1 + 0.13], 15.4, 1.4, plain(TEAL), plain(shade(TEAL, 1.15)));
  for (const x of [-0.12, 0.2, 0.52, 0.82]) sc.ball(x, 0.79, 0, 3.4, PAL.leaf.slice(0, 3), 26);

  const plant = (r: Rect, z: number, tall: number) => {
    const w = (r[2] - r[0]) * 32;
    const grille: Tex = (u, v) =>
      v < 1 || v > tall - 1 || u < 1 || u > w - 1 ? PANEL[1] : v % 2 < 0.9 ? PAL.iron[0] : PANEL[2];
    const fans: Tex = (u, v) => {
      const d = Math.hypot((u % 9) - 4.5, v - ((r[3] - r[1]) * 32) / 2);
      return d < 3 ? (d < 0.9 ? PANEL[1] : PAL.iron[2]) : PANEL[1];
    };
    sc.box(r, z, tall, grille, fans);
  };
  /** A small dish on a post, looking up to the south-east. */
  const dish = (x: number, y: number, z: number, r: number) => {
    sc.rod([x, y, z], [x, y, z + r + 2], 1.6, PAL.iron[0]);
    sc.dish(x, y, z + r + 3, r);
  };
  let top = h;
  if (level >= 2) {
    // a second storey over the back half
    const upper: Rect = [x0, y0, x1, -0.18];
    const w2 = (upper[3] - upper[1]) * 32;
    const lift = 14;
    const f = wall(skin, [ribbon(4.5, 3, len - 3, 5), band(lift - 3, 1.4, 99, TEAL)]);
    const s = wall(skin, [ribbon(4.5, 3, w2 - 3, 1), band(lift - 3, 1.4, 99, TEAL)]);
    sc.box(
      upper,
      h,
      lift,
      { S: f, N: f, E: s, W: s },
      deck(x1 - x0, upper[3] - upper[1], 28, PALE[1]),
    );
    top += lift;
  }
  plant([0.2, -0.04, 0.8, 0.3], h, 6);
  dish(-0.6, -0.62, top, level >= 3 ? 10 : 7.5);
  if (level === 1) plant([0.1, -0.7, 0.7, -0.4], top, 6);
  if (level >= 2) plant([-0.1, -0.72, 0.5, -0.42], top, 6);
  if (level >= 3) {
    plant([-0.78, 0.02, -0.18, 0.3], h, 5);
    if (level === 3) dish(0.74, -0.44, top, 6);
  }
  if (level >= 4) {
    // the aerial mast and the radome beside it
    const [mx, my] = [0.74, -0.76];
    sc.rod([mx, my, top], [mx, my, top + 34], 1.6, PALE[2]);
    for (const z of [10, 18, 26])
      sc.rod([mx - 0.09, my, top + z], [mx + 0.09, my, top + z], 1, PAL.iron[0]);
    sc.ball(mx, my, top + 33, 1.6, [PAL.red], 29, 0);
    sc.drum(mx, -0.42, 0.13, top, 3, () => PANEL[2], PANEL[0]);
    sc.ball(mx, -0.42, top + 2, 8, [PALE[0], PALE[1]], 30, 0);
  }
  return sc;
}

/** Plastics Works: reaction columns and a pipe rack, white silos, pellets in three colours. */
function plasticsWorks(level: number): Scene {
  const sc = new Scene(3, 2);
  const hall: Rect = [-0.62, -0.26, 0.8, 0.54];
  const x0 = hall[0];
  const h = 23;
  const skin = clad(PANEL, 4, 40);
  const stripe = band(h - 5, 3, 99, PLUM);
  const front = wall(skin, [
    win(3, 6, 9, 7, true, PALE[1]),
    door(0 - x0, GREEN, PALE[1]),
    gate(1.1, 14, 14, PLUM, PALE[1]),
    stripe,
  ]);
  const flank = wall(skin, [
    win(3, 6, 8, 7, false, PALE[1]),
    win(14, 6, 8, 7, true, PALE[1]),
    stripe,
  ]);
  sc.cover([-1.45, -0.92, 1.45, 0.92], ground(DECK, 41), 42, 0.05);
  sc.box(hall, 0, h, { S: front, N: front, E: flank, W: flank }, plain(DECK[1]));
  sc.gable(hall, h, 7, rows([PANEL[1], PANEL[0], PANEL[2]], 5, 43), skin, 'x');

  const steel = flat(TANK, 44);
  /** A column with rings, a railed gallery and a domed head. */
  const column = (x: number, y: number, r: number, tall: number, trim: RGB) => {
    const shell = (foot: boolean) => (t: number, v: number) =>
      foot && v < 3 ? DECK[2] : v % 13 < 1.1 ? PAL.iron[3] : steel(t * 14 + 20, v);
    const walk = tall * 0.62;
    sc.drum(x, y, r, 0, walk, shell(true), TANK[2]);
    sc.drum(x, y, r + 0.05, walk, 1.2, () => PAL.iron[1], PAL.iron[0]);
    sc.drum(
      x,
      y,
      r,
      walk + 1.2,
      tall - walk,
      (t, v) => (v > tall - walk - 7 && v < tall - walk - 3 ? trim : shell(false)(t, v)),
      TANK[1],
      4,
    );
  };
  column(-1.2, -0.62, 0.15, 64, PLUM);
  column(-0.72, -0.62, 0.12, 48, TEAL);
  /** A white silo on its skirt; the band tells what is in it. */
  const silo = (x: number, y: number, c: RGB) => {
    const tall = 36;
    sc.drum(
      x,
      y,
      0.18,
      0,
      tall,
      (t, v) =>
        v < 5
          ? Math.abs(t) < 0.3 && v < 4
            ? PAL.iron[2]
            : PAL.iron[1]
          : v > tall - 9 && v < tall - 5
            ? c
            : Math.abs(t - 0.45) < 0.05
              ? TANK[2]
              : steel(t * 14 + 40, v),
      TANK[1],
      6,
    );
  };
  silo(1.2, -0.66, PELLETS[0][0]);
  silo(1.2, -0.22, PELLETS[1][0]);
  silo(1.2, 0.22, PELLETS[2][0]);
  // the rack: two pipes on trestles from the columns, behind the hall, to the silos
  for (const x of [-0.9, -0.3, 0.3, 0.9]) sc.rod([x, -0.37, 0], [x, -0.37, 33], 1.6, PAL.iron[1]);
  sc.rod([-1.05, -0.37, 34], [0.98, -0.37, 34], 2, PAL.copper[1]);
  sc.rod([-1.05, -0.37, 38], [0.98, -0.37, 38], 2, TANK[1]);
  // the overhead line from the tall column to the short one
  sc.rod([-1.2, -0.62, 68], [-1.2, -0.62, 74], 2, PAL.copper[1]);
  sc.rod([-1.2, -0.62, 74], [-0.72, -0.62, 74], 2, PAL.copper[1]);
  sc.rod([-0.72, -0.62, 52], [-0.72, -0.62, 74], 2, PAL.copper[1]);
  // pellets in open bays, a wall between the colours, and big bags of them by the gate
  sc.heap(-1.24, 0.66, 0.16, 8, PELLETS[0], 45);
  sc.heap(-0.84, 0.66, 0.16, 8, PELLETS[1], 46);
  sc.heap(-1.24, 0.22, 0.16, 8, PELLETS[2], 47);
  const kerb = (r: Rect) => sc.box(r, 0, 5, plain(PALE[2]), plain(PALE[1]));
  kerb([-1.44, 0.42, -0.66, 0.46]);
  kerb([-1.06, 0.48, -1.02, 0.86]);
  kerb([-1.44, -0.02, -1.02, 0.02]);
  const bag = (x: number, y: number, c: RGB) =>
    sc.box(
      [x - 0.08, y - 0.08, x + 0.08, y + 0.08],
      0,
      5.5,
      (_u, v) => (v > 3.4 ? c : TANK[1]),
      plain(TANK[0]),
    );
  bag(0.2, 0.8, PELLETS[1][0]);
  bag(0.42, 0.8, PELLETS[0][0]);
  if (level >= 2) silo(1.2, 0.66, PLUM);
  if (level >= 3) {
    column(-0.26, -0.66, 0.12, 56, PLUM);
    bag(0.64, 0.8, PELLETS[2][0]);
  }
  if (level >= 4) {
    // the monomer tank: a broad drum under a dome
    sc.drum(
      0.42,
      -0.68,
      0.19,
      0,
      24,
      (t, v) => (v > 17 && v < 21 ? TEAL : steel(t * 14, v)),
      TANK[1],
      11,
    );
  }
  return sc;
}

/** Luxury Works: a glass and stone atelier, lamps lit inside, with a small garden. */
function luxuryWorks(level: number): Scene {
  const sc = new Scene(2, 2);
  const block: Rect = [-0.94, -0.94, 0.12, 0.72];
  const [x0, y0, x1, y1] = block;
  const h = 30;
  const bronze: RGB = PAL.copper[2];
  const ashlar = flat(MARBLE, 60);
  const stone: Tex = (u, v) =>
    v < 2.5
      ? shade(MARBLE[2], 0.86)
      : v < 14 && v % 5 < 0.6
        ? shade(ashlar(u, v), 0.92)
        : ashlar(u, v);
  const cornice = [band(h - 3, 3, 99, MARBLE[1]), band(h - 4, 1, 99, shade(MARBLE[2], 0.82))];
  const tall = (at: number, lamp: boolean) => arch(at, 4, 8, 19, lamp, bronze);
  const front = wall(stone, [
    door(-0.5 - x0, GREEN, bronze),
    arch(10.5, 18.4, 7, 7, true, bronze),
    tall(22.5, true),
    ...cornice,
  ]);
  const side = wall(stone, [
    tall(4, true),
    tall(16.5, false),
    tall(29, true),
    tall(41.5, false),
    ...cornice,
  ]);
  const back = wall(stone, [tall(4.5, false), tall(20.5, true), ...cornice]);
  sc.cover([-0.94, -0.94, 0.95, 0.95], ground(LAWN, 61), 62, 0.03);
  sc.cover([-0.62, y1, -0.38, 0.97], ground(PAL.stone, 63), 64, 0.01);
  sc.box(
    block,
    0,
    h,
    { S: front, E: side, N: back, W: side },
    deck(x1 - x0, y1 - y0, 65, MARBLE[1]),
  );

  /** Tall panes between slim ribs, `w` px wide; every third has a lamp behind. */
  const glazed = (seed: number, w: number, high: number): Tex => {
    const rib = shade(GREEN, 1.1);
    const n = Math.max(1, Math.round(w / 5));
    return (u, v) => {
      const k = (u / w) * n;
      if (v < 2) return MARBLE[2];
      if ((k % 1) * (w / n) < 0.8 || u > w - 0.8 || v > high - 1) return rib;
      const sill = high * 0.36;
      if (v > sill && v < sill + 0.8) return rib;
      if ((Math.floor(k) + seed) % 3 === 0) return v < sill ? PAL.amberDark : PAL.amber;
      return CLEAR[v > high * 0.55 ? 1 : 0];
    };
  };
  const roofGlass: Tex = (u, v) =>
    u % 5 < 0.7 || v < 1
      ? shade(GREEN, 1.25)
      : CLEAR[(Math.floor(u / 5) + Math.floor(v / 8)) % 3 ? 0 : 1];
  /** A glass room standing at `z`. */
  const glasshouse = (r: Rect, z: number, high: number, seed: number) => {
    const w = (r[2] - r[0]) * 32;
    const d = (r[3] - r[1]) * 32;
    const ends = glazed(seed, w, high);
    const sides = glazed(seed + 1, d, high);
    sc.box(r, z, high, { S: ends, N: ends, E: sides, W: sides }, plain(GREEN));
  };
  // the showroom: a glass hall against the stone one
  const wing: Rect = [0.14, -0.9, 0.92, 0.08];
  glasshouse(wing, 0, 18, 66);
  sc.gable(wing, 18, 10, roofGlass, (u, v) => (u % 5 < 0.7 ? GREEN : CLEAR[v > 5 ? 1 : 0]), 'y');
  // the garden in the corner: a hedge round a lawn, two clipped trees and a basin
  hedge(sc, [0.2, 0.86, 0.92, 0.93], 4, 71);
  hedge(sc, [0.86, 0.24, 0.93, 0.84], 4, 72);
  tree(sc, 0.7, 0.32, 5, 73);
  tree(sc, 0.32, 0.72, 5, 74);
  sc.drum(0.6, 0.62, 0.1, 0, 2.6, () => MARBLE[0], PAL.water[3]);

  // over the stone hall: a roof light, later a glass storey, at last a glass lantern on top of it
  const mx = (x0 + x1) / 2;
  if (level <= 2) {
    const light: Rect = [mx - 0.2, -0.7, mx + 0.2, 0.3];
    sc.box(light, h, 3, plain(MARBLE[2]), plain(GREEN));
    sc.gable(light, h + 3, 6, roofGlass, plain(CLEAR[0]), 'y');
  } else {
    const room: Rect = [mx - 0.34, -0.76, mx + 0.34, 0.3];
    glasshouse(room, h, 13, 77);
    sc.box(
      [room[0] - 0.05, room[1] - 0.05, room[2] + 0.05, room[3] + 0.05],
      h + 13,
      2,
      plain(MARBLE[1]),
      deck(0.78, 1.16, 78, MARBLE[1]),
    );
  }
  if (level >= 2)
    // the roof terrace: clipped bushes along the front parapet and the west one
    for (const [x, y] of [
      [-0.8, 0.56],
      [-0.41, 0.56],
      [-0.02, 0.56],
    ])
      sc.ball(x, y, h, 3.4, PAL.leaf.slice(0, 3), 75, 0);
  if (level >= 4) {
    const top = h + 15;
    const lantern: Rect = [mx - 0.2, -0.43, mx + 0.2, -0.03];
    glasshouse(lantern, top, 15, 80);
    sc.pyramid(lantern, top + 15, 16, roofGlass);
    sc.rod([mx, -0.23, top + 30], [mx, -0.23, top + 38], 1.2, PAL.brass);
  }
  return sc;
}

const WORKS: Record<string, (level: number) => Scene> = {
  workshop,
  electronics_works: electronicsWorks,
  plastics_works: plasticsWorks,
  luxury_works: luxuryWorks,
};

/** The works drawn here, by id. */
export const AGE_WORKS = Object.keys(WORKS);

/** The four rotations of a works at a level, 1 to 4. */
export function ageWorks(id: string, level: number): Picture[] {
  const scene = WORKS[id](level);
  return [0, 1, 2, 3].map((rot) => scene.render(rot));
}
