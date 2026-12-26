/**
 * The cold country's ground: deep moss and heath, silver reindeer lichen and frost-split granite on
 * the dry backs, stretches of berry leaves gone red, peat with dark pools in the hollows, needles
 * under the spruces. In winter it lies under snow of its own: blown into ridges, bared on the
 * backs, blue in the hollows, with ice on the pools and the tracks of animals across it.
 */
import { hash2 } from '../../engine/rng';
import { Material } from '../landscapeModel';
import { swells, type LandBook, type Layer, type Spot, type StrokeUse } from './ground';
import { surfaceNoise } from '../terrainMaterials';
import { defineStroke, type Pen, type Ramp } from './strokes';

/** What a growing mass is made of: its dabs' half width, height and count, how round they lie, and what stands up out of it. */
interface Growth {
  dab: readonly [number, number, number];
  turn: number;
  /** the share of its dabs that have the second hue, and how much of it */
  tips: readonly [number, number];
  sprigs: number;
  /** how much lighter or darker one dab is than the next */
  play: number;
  /** what one dab is: a leaf, a tuft of moss, a forked twig of lichen */
  as: 'leaf' | 'tuft' | 'fork';
}
const MOSSY: Growth = {
    dab: [1.35, 1, 1],
    turn: 0.8,
    tips: [0.3, 0.45],
    sprigs: 4,
    play: 0.24,
    as: 'tuft',
  },
  LEAFY: Growth = {
    dab: [1.5, 0.85, 0.9],
    turn: 2.6,
    tips: [0.13, 1],
    sprigs: 6,
    play: 0.36,
    as: 'leaf',
  },
  KNOBBY: Growth = {
    dab: [1.35, 1.1, 0.7],
    turn: 0,
    tips: [0.14, 0.4],
    sprigs: 0,
    play: 0.3,
    as: 'fork',
  };
/**
 * A mass that has grown together: a few domes run into one of an irregular outline, dense and raised
 * in its middle, lit from the upper left, deep at its lower right, with a dark line where it meets
 * the ground and a few crumbs of it lying outside. `wide` is its half width in world px.
 */
function grow(pen: Pen, roll: () => number, s: number, wide: number, domes: number, g: Growth) {
  const list = Array.from({ length: domes }, (_, k) => {
      const f = domes > 1 ? k / (domes - 1) - 0.5 : 0,
        r = wide * (0.62 - 0.4 * Math.abs(f)) * (0.72 + 0.5 * roll());
      return {
        x: (f * 1.25 + (roll() - 0.5) * 0.24) * wide * s,
        y: (roll() - 0.5) * 0.42 * wide * s,
        rx: r * s,
        ry: r * 0.52 * s,
        up: r * (0.26 + 0.18 * roll()) * s,
        // its outline is no circle
        lobes: [roll() * 6.3, roll() * 6.3],
      };
    }).sort((a, b) => a.y - b.y),
    dabs: { x: number; y: number; at: number; v: number; far: number }[] = [];
  for (const d of list)
    pen.oval(d.x + 0.12 * d.rx, d.y + 0.34 * d.ry, d.rx * 0.96, d.ry * 0.98, 0, 0, 0, 0, 0, 0.8);
  for (const d of list) pen.oval(d.x, d.y - d.up * 0.3, d.rx * 0.8, d.ry * 0.86 + d.up * 0.3, 0.16);
  const area = list.reduce((sum, d) => sum + (d.rx * d.ry) / s / s, 0),
    count = Math.round((area * 2.6 * g.dab[2]) / (g.dab[0] * g.dab[1]));
  for (let i = 0; i < count; i++) {
    let r = roll() * list.reduce((sum, d) => sum + d.rx * d.ry, 0);
    const d = list.find((q) => (r -= q.rx * q.ry) < 0) ?? list[0],
      a = roll() * 6.283,
      far = Math.sqrt(roll()),
      wide = 0.94 + 0.17 * Math.sin(3 * a + d.lobes[0]) + 0.12 * Math.sin(5 * a + d.lobes[1]),
      px = Math.cos(a) * far * wide,
      py = Math.sin(a) * far * wide,
      z = Math.sqrt(1 - far * far);
    dabs.push({
      x: d.x + px * d.rx,
      y: d.y + py * d.ry - z * d.up,
      at: d.y + py * d.ry,
      v: 0.4 - 0.3 * px - 0.36 * py + 0.22 * z + (roll() - 0.5) * g.play,
      far,
    });
  }
  // what lies outside: crumbs, each on its own little shadow
  for (let i = 0; i < domes * 3; i++) {
    const a = roll() * 6.283,
      k = 0.95 + 0.3 * roll(),
      x = Math.cos(a) * wide * k * s,
      y = Math.sin(a) * wide * 0.52 * k * s;
    pen.oval(x + 0.4 * s, y + 0.5 * s, g.dab[0] * 1.1 * s, g.dab[1] * 0.9 * s, 0, 0, 0, 0, 0, 0.6);
    if (g.as === 'leaf') pen.oval(x, y, g.dab[0] * s, g.dab[1] * 0.85 * s, 0.3 + 0.3 * roll(), 0.4);
    else
      for (let k = -1; k <= 1; k++)
        pen.blade(
          x,
          y + 0.4 * s,
          x + (k * 1.3 + roll() - 0.5) * s,
          y - (0.8 + roll()) * s,
          1.3 * s,
          0.15,
          0.6,
        );
  }
  dabs.sort((a, b) => a.at - b.at);
  dabs.forEach((d, i) => {
    const tip = roll() < g.tips[0],
      // a berry is smaller than the leaves round it
      size = (0.72 + 0.5 * roll()) * s * (tip && g.tips[1] === 1 ? 0.62 : 1),
      v = Math.max(0.04, Math.min(1, d.v));
    if (g.as !== 'leaf') {
      // short stems from one foot: a tuft fans out upward, lichen forks any way round
      const fork = g.as === 'fork',
        turn = fork ? roll() * 6.283 : -1.57 + (roll() - 0.5) * 0.7,
        long = (fork ? 1.9 : 2.1) * size,
        foot = d.y + (fork ? 0 : 0.8 * size);
      for (let k = -1; k <= 1; k++) {
        const a = turn + k * (0.55 + 0.4 * roll()),
          far = long * (0.7 + 0.5 * roll());
        pen.blade(
          d.x,
          foot,
          d.x + Math.cos(a) * far,
          foot + Math.sin(a) * far * (fork ? 0.7 : 1),
          (fork ? 1.15 : 1.75) * size,
          Math.max(0, v - 0.26),
          Math.min(1, v + 0.12),
        );
      }
      return;
    }
    pen.oval(
      d.x,
      d.y,
      g.dab[0] * size,
      g.dab[1] * size,
      v,
      0.36,
      (roll() - 0.5) * g.turn,
      tip ? g.tips[1] : 0,
      0.3,
    );
    // blades and twigs come up through it, most of them on its lit side
    if (g.sprigs && i % Math.ceil(count / (g.sprigs * domes * 0.4 + 1)) === 1)
      pen.blade(
        d.x,
        d.y,
        d.x + (roll() - 0.4) * 2.4 * s,
        d.y - (2 + 2.6 * roll()) * s,
        0.8 * s,
        0.3,
        0.95,
      );
  });
}
for (const [name, growth] of [
  ['moss', MOSSY],
  ['leaf', LEAFY],
  ['lichen', KNOBBY],
] as const) {
  // the same mass at two sizes: a mound three to five times the pad
  defineStroke(`${name} mound`, [31, 21, 31, 16], (pen, roll, s) =>
    grow(pen, roll, s, 21, 4 + Math.floor(roll() * 3), growth),
  );
  defineStroke(`${name} pad`, [10, 8, 10, 6], (pen, roll, s) =>
    grow(pen, roll, s, 5.6, 2 + Math.floor(roll() * 2), growth),
  );
}
/**
 * A quiet mat of moss: many small low cushions of nearly one light, close in the heart and single at
 * the rim, so that it has no outline and the ground shows between. It is what the eye rests on between
 * the masses.
 */
defineStroke('mat', [30, 13, 30, 13], (pen, roll, s) => {
  const tufts = Array.from({ length: 74 }, () => {
    const a = roll() * 6.283,
      d = roll() ** 0.62;
    return [Math.cos(a) * d * 27, Math.sin(a) * d * 11.5, (2.7 - 1.3 * d) * (0.7 + 0.6 * roll())];
  }).sort((p, q) => p[1] - q[1]);
  for (const [x, y, r] of tufts) {
    const v = 0.34 + 0.22 * roll();
    pen.oval(x * s, (y + 0.5) * s, r * 1.25 * s, r * 0.72 * s, v - 0.16, 0.05, 0);
    // short stems that stand up from it
    for (let i = 0; i < 6; i++) {
      const bx = x + (roll() - 0.5) * r * 2.1,
        by = y + (roll() - 0.5) * r * 0.8;
      pen.blade(
        bx * s,
        (by + 0.5) * s,
        (bx + (roll() - 0.45) * 1.8) * s,
        (by - 0.9 - 1.1 * roll()) * s,
        1.1 * s,
        v - 0.06,
        v + 0.2,
      );
    }
  }
});
/** What lies between: chips of bark and dead leaves, a rootlet, a crumb of stone, a small dark dip. */
defineStroke('duff', [10, 6, 10, 5], (pen, roll, s) => {
  if (roll() < 0.6) pen.shade((roll() - 0.5) * 6 * s, roll() * s, 5 * s, 1.9 * s, 0.55);
  if (roll() < 0.22) {
    const y = (roll() - 0.5) * 3 * s,
      up = (roll() - 0.5) * 4 * s;
    pen.blade(-8 * s, y + 0.6 * s, 6 * s, y + up + 0.6 * s, 1.1 * s, 0.02, 0.02);
    pen.blade(-8 * s, y, 6 * s, y + up, 1.1 * s, 0.5, 0.75);
  }
  for (let i = 0; i < 9; i++) {
    const x = (roll() - 0.5) * 16 * s,
      y = (roll() - 0.5) * 7 * s,
      a = roll() * 3.1;
    pen.oval(x + 0.3 * s, y + 0.4 * s, 1.2 * s, 0.7 * s, 0, 0, a, 0, 0, 0.6);
    pen.oval(x, y, (0.7 + 0.7 * roll()) * s, 0.55 * s, 0.35 + 0.6 * roll(), 0.4, a);
  }
});
/** A few stems of heath and crowberry with small leaves: the finest of what grows. */
defineStroke('sprig', [7, 7, 7, 3], (pen, roll, s) => {
  pen.shade(0.5 * s, 0.5 * s, 4 * s, 1.3 * s, 0.5);
  for (let i = 0; i < 6; i++) {
    const x = (roll() - 0.5) * 7 * s,
      y = (roll() - 0.5) * 2 * s,
      tx = x + (roll() - 0.45) * 3 * s,
      ty = y - (2.2 + 2.6 * roll()) * s;
    pen.blade(x, y, tx, ty, 0.9 * s, 0.15, 0.6);
    for (let k = 1; k < 4; k++)
      pen.oval(
        x + ((tx - x) * k) / 3 + (k % 2 ? 0.6 : -0.6) * s,
        y + ((ty - y) * k) / 3,
        0.8 * s,
        0.5 * s,
        0.35 + 0.2 * k * roll() + 0.1 * k,
        0.4,
        (roll() - 0.5) * 2,
        0,
        0.5,
      );
  }
});
/** A granite boulder sunk in the ground: broad facets, a rough grain, lichen, its foot in the dark. */
defineStroke('granite', [15, 12, 16, 6], (pen, roll, s) => {
  const one = (cx: number, cy: number, k: number) => {
    const at = (x: number, y: number): [number, number] => [
        cx + (x + (roll() - 0.5) * 2.2) * k,
        cy + (y + (roll() - 0.5) * 1.6) * k,
      ],
      l = at(-10, -2.5),
      tl = at(-6, -8),
      t = at(0.5, -10),
      tr = at(6.5, -7),
      r = at(10, -2),
      br = at(7, 2.4),
      b = at(0, 3.6),
      bl = at(-7, 2.2),
      m = at(-1, -3.6),
      n = at(4.6, -3.2);
    pen.shade(cx + 1.6 * k, cy + 1.8 * k, 12 * k, 4.2 * k, 0.85);
    pen.poly([l, tl, t, tr, r, br, b, bl], 0.3);
    pen.poly([l, tl, m, bl], 0.66 + 0.1 * roll());
    pen.poly([tl, t, tr, n, m], 0.9 + 0.08 * roll());
    pen.poly([m, n, b, bl], 0.46 + 0.1 * roll());
    pen.poly([n, tr, r, br, b], 0.2);
    for (let i = 0; i < 16; i++) {
      const x = cx + (roll() - 0.5) * 15 * k,
        y = cy + (-3.4 + (roll() - 0.5) * 9) * k,
        up = roll();
      pen.oval(x, y, (0.4 + 0.5 * roll()) * k, 0.4 * k, up < 0.5 ? 0.14 : 0.8, 0, 0, 0, 0.2, 0.75);
    }
    for (let i = 0; i < 4; i++)
      pen.oval(
        cx + (-3 + (roll() - 0.5) * 10) * k,
        cy + (-5 + (roll() - 0.5) * 5) * k,
        (0.7 + roll()) * k,
        0.7 * k,
        0.6 + 0.3 * roll(),
        0.2,
        roll(),
        0.85,
      );
  };
  if (roll() < 0.55) one(8.5 * s, 1.2 * s, 0.42 * s);
  one(-1 * s, 0, (0.6 + 0.4 * roll()) * s);
});
/** A little of the sky on still water, or a crack and blown snow on ice: flat thin streaks. */
defineStroke('glint', [12, 4, 12, 4], (pen, roll, s) => {
  for (let i = 0; i < 4; i++)
    pen.oval(
      (roll() - 0.5) * 12 * s,
      (roll() - 0.5) * 4 * s,
      (2 + roll() * 3.5) * s,
      0.5 * s,
      0.5 + 0.5 * roll(),
      0,
      0,
      0,
      0,
      0.75,
    );
});
/** Wet dark peat under the edge of a pool. */
defineStroke('dip', [9, 5, 9, 5], (pen, roll, s) =>
  pen.shade(0, 0, (6 + 2 * roll()) * s, (3 + roll()) * s, 0.4),
);
/** Thin snow with the ground showing through: small ragged flecks along the wind. */
defineStroke('thin snow', [10, 5, 10, 5], (pen, roll, s) => {
  for (let i = 0; i < 12; i++)
    pen.oval(
      (roll() - 0.5) * 15 * s,
      (roll() - 0.5) * 6 * s,
      (1 + 2.6 * roll()) * s,
      (0.5 + 0.5 * roll()) * s,
      0.55 + 0.45 * roll(),
      0.2,
      -0.2,
      0,
      0,
      0.9,
    );
});
/** A ridge of blown snow: a soft long back, lit on its upper left, blue in its lee. */
defineStroke('snowdrift', [26, 8, 26, 9], (pen, roll, s) => {
  const half = (11 + roll() * 11) * s,
    bow = (1 + roll() * 3) * s,
    steps = 34;
  for (const [low, v, wide, cover] of [
    [2.1, 0.12, 2.3, 0.2],
    [1.2, 0.05, 1.5, 0.42],
    [-0.5, 1, 1.5, 0.7],
  ])
    for (let i = 0; i < steps; i++) {
      const f = (i / (steps - 1)) * 2 - 1,
        w = (1 - f * f) * wide * s;
      if (w > 0.1)
        pen.oval(
          f * half,
          -0.2 * f * half - bow * (1 - f * f) + low * (1 - f * f) * s,
          half / steps + 0.8 * s,
          w,
          v,
          0,
          -0.2,
          0,
          0,
          cover,
        );
    }
});
/** The print of a hoof or a paw or two in the snow, or in a trodden path. */
defineStroke('prints', [5, 3, 5, 3], (pen, roll, s) => {
  const x = (roll() - 0.5) * 1.6 * s;
  for (const [dx, dy] of [
    [-1.5, -0.7],
    [1.6, 0.8],
  ]) {
    pen.oval(x + dx * s, dy * s, 1.25 * s, 0.8 * s, 0.02, 0, 0.3, 0, 0, 0.8);
    pen.oval(x + (dx + 0.5) * s, (dy + 0.75) * s, 1.05 * s, 0.35 * s, 0.95, 0, 0.3, 0, 0, 0.7);
  }
});

const MOSS: Ramp = [
    [18, 38, 36],
    [58, 88, 58],
    [142, 158, 92],
    [150, 148, 62],
  ],
  DEEP: Ramp = [
    [14, 34, 38],
    [44, 76, 62],
    [112, 140, 98],
    [84, 124, 84],
  ],
  // moss where the ground lies to the sun
  SUNNY: Ramp = [
    [34, 58, 36],
    [96, 120, 64],
    [190, 190, 104],
    [168, 160, 70],
  ],
  MAT: Ramp = [
    [60, 78, 62],
    [86, 105, 80],
    [114, 128, 94],
  ],
  MAT_LIT: Ramp = [
    [82, 98, 64],
    [118, 132, 86],
    [156, 162, 108],
  ],
  MAT_DIM: Ramp = [
    [46, 65, 58],
    [66, 89, 74],
    [92, 113, 88],
  ],
  MAT_RUST: Ramp = [
    [84, 70, 42],
    [122, 100, 56],
    [158, 134, 78],
  ],
  HEATH: Ramp = [
    [38, 56, 50],
    [92, 110, 80],
    [164, 174, 130],
  ],
  TWIGS: Ramp = [
    [34, 46, 38],
    [84, 92, 60],
    [160, 158, 102],
    [128, 84, 60],
  ],
  RUST: Ramp = [
    [50, 36, 28],
    [116, 82, 46],
    [186, 144, 82],
    [124, 116, 52],
  ],
  GOLD: Ramp = [
    [52, 44, 24],
    [130, 114, 48],
    [204, 184, 94],
    [160, 88, 46],
  ],
  LICHEN: Ramp = [
    [54, 70, 68],
    [136, 148, 134],
    [206, 210, 188],
    [178, 176, 126],
  ],
  RED: Ramp = [
    [52, 18, 26],
    [116, 40, 40],
    [184, 84, 60],
    [214, 72, 54],
  ],
  WINE: Ramp = [
    [40, 20, 32],
    [96, 40, 50],
    [168, 88, 80],
    [186, 62, 54],
  ],
  LEAF: Ramp = [
    [18, 38, 32],
    [54, 82, 48],
    [130, 148, 82],
    [186, 60, 50],
  ],
  NEEDLES: Ramp = [
    [38, 34, 30],
    [92, 78, 58],
    [148, 128, 94],
  ],
  DUFF: Ramp = [
    [34, 40, 34],
    [88, 82, 60],
    [148, 134, 100],
  ],
  STONES: Ramp = [
    [42, 46, 52],
    [112, 114, 114],
    [190, 188, 178],
    [176, 170, 116],
  ],
  SKY: Ramp = [
    [40, 54, 58],
    [92, 120, 126],
    [178, 200, 200],
  ],
  WET: Ramp = [
    [18, 24, 24],
    [26, 32, 30],
    [40, 46, 40],
  ],
  STRAW: Ramp = [
    [66, 58, 36],
    [150, 128, 70],
    [216, 192, 118],
  ],
  // between the moss and the meadow beside it
  VERGE: Ramp = [
    [48, 66, 34],
    [116, 128, 56],
    [186, 184, 88],
  ],
  SNOW: Ramp = [
    [138, 164, 200],
    [206, 215, 226],
    [226, 230, 232],
  ],
  PRINT: Ramp = [
    [128, 152, 188],
    [190, 203, 220],
    [228, 232, 234],
  ],
  ICE: Ramp = [
    [120, 150, 174],
    [176, 200, 214],
    [222, 230, 232],
  ];

const inside = (t: number) => Math.max(0, Math.min(1, t));
/** Where animals have gone through the snow: along a winding line of one height of the middle swell, here and there. */
const trail = (s: Spot, wide: number) =>
  Math.abs(s.mid - 0.12 + s.small * 0.1) < wide && s.big > -0.25 && s.calm > 0.6 ? 1 : 0;
/** What a pool asks of a point. */
type Point = Pick<Spot, 'wx' | 'wy' | 'form' | 'small' | 'water' | 'marsh' | 'wood' | 'calm'>;
/** The hollows: how deep in one the point lies, above 0 in the peat. */
const hollow = (s: Point) =>
  -s.form * 1.7 +
  s.small * 0.3 +
  s.water * 0.7 +
  s.marsh -
  s.wood * 0.6 -
  (1 - s.calm) * 0.6 -
  0.62;
/** Tiles to a square of the hollow that may hold one pool. */
const POOL = 2.7;
/**
 * The pools in them: at most one to a square, a tile or two across and ragged, so that none can be
 * taken for water one builds round. `more` widens them, tiles.
 */
const pool = (s: Point, more = 0) => {
  const cx = Math.floor(s.wx / POOL),
    cy = Math.floor(s.wy / POOL),
    r = 0.32 + 0.5 * hash2(cx, cy, 2917) + more,
    dx = s.wx / POOL - cx - 0.38 - 0.24 * hash2(cx, cy, 2919),
    dy = s.wy / POOL - cy - 0.38 - 0.24 * hash2(cx, cy, 2921),
    // longer along the screen than up it
    away = Math.hypot((dx - dy) * 0.6, (dx + dy) * 0.95) * POOL;
  return Math.min(
    (r -
      away +
      (surfaceNoise(s.wx / 0.7, s.wy / 0.7, 2923) - 0.5) * 1.3 +
      (surfaceNoise(s.wx / 0.28, s.wy / 0.28, 2925) - 0.5) * 0.4) *
      2.4,
    (hollow(s) - 0.12) * 4,
    (s.calm - 0.7) * 5,
    // none where the river's own water is near
    0.6 - s.water * 6,
  );
};
/** The same from the world's point alone, for what stands on the ground (places/taiga.ts): never too few. */
export function wetAt(wx: number, wy: number) {
  const s = { wx, wy, ...swells(wx, wy), water: 0, marsh: 0, wood: 0, calm: 1 };
  return pool(s, 0.35) > 0;
}

/** Above 0 where moss has grown together, about 1 in the heart of a mass. */
const mossy = (s: Spot) =>
  0.28 +
  s.mid * 0.7 +
  s.small * 0.75 +
  (surfaceNoise(s.wx / 1.3, s.wy / 1.3, 2927) - 0.5) * 1.6 -
  s.grass * 0.8;
const lichened = (s: Spot) =>
  s.form * 1.3 + s.small * 0.75 + s.mid * 0.3 + s.stone * 0.7 - s.wood * 1.4 - s.grass * 0.6 - 0.82;
const berried = (s: Spot, more: number) =>
  s.mid * 0.9 +
  s.small * 0.5 -
  s.big * 0.5 -
  Math.abs(s.form - 0.1) * 0.7 -
  s.slope * 0.4 -
  s.grass * 0.4 -
  0.36 +
  more;
/**
 * The broad light: 1 where a wide stretch lies to the sun, -1 where it lies away, over 8 to 25 tiles.
 * People built where the sun comes: it is light round a hut.
 */
const sunny = (s: Spot) =>
  Math.max(
    -1,
    Math.min(1, s.mid * 0.85 + s.big * 0.45 + s.small * 0.12 - s.wood * 0.3 + s.trod * 1.6),
  );
/** 0 in and at a pool, 1 well off it: what has no root there. */
const ashore = (s: Spot) => inside(-pool(s, 0.35) * 2);
/** Large mounds stand close in the heart of a mass that `grown` tells of, and none at its rim. */
const heart = (most: number, grown: (s: Spot) => number) => (s: Spot) =>
  most * inside(grown(s) * 2 - 0.2) * (1 - 0.7 * s.slope);
/** The pads of it: everywhere in it, thinning out over its edge. */
const edge = (most: number, grown: (s: Spot) => number) => (s: Spot) =>
  most * inside(grown(s) * 2 + 0.45);

/** Fingers of the meadow's grass that come in from beside it, and thin out over three tiles. */
const verge: StrokeUse = {
  shape: 'sward',
  share: (s) =>
    0.95 *
    inside(
      s.grass * 3.4 + s.small * 0.5 + (surfaceNoise(s.wx, s.wy * 1.7, 2939) - 0.5) * 1.6 - 0.5,
    ),
  ramp: VERGE,
  size: [0.75, 1.25],
};
/** The lip of a pool: moss that hangs over its edge, and sedge. */
const lip = (s: Spot, more: number) => {
  const p = pool(s, more);
  return p > -0.75 && p < 0.02 ? 1 : 0;
};

/** What spring has left of the winter: snow in the lee and under the trees. */
const OLD_SNOW: Layer = {
  surface: Material.Snow,
  tone: [204, 212, 220],
  grain: 0.7,
  rim: 1.2,
  fray: 1.1,
  lies: (s) => s.small * 1.1 - s.form * 0.6 + s.wood * 0.5 - s.water - 0.8,
  body: [
    { shape: 'needles', share: 0.06, ramp: NEEDLES, size: [0.6, 0.9], cover: 0.7 },
    { shape: 'sprig', share: 0.09, ramp: TWIGS, size: [0.7, 1.1] },
    { shape: 'moss pad', share: 0.05, ramp: DEEP, size: [0.6, 1] },
  ],
};
/** The ground without snow. */
function bare(season: 'spring' | 'summer' | 'autumn'): readonly Layer[] {
  const autumn = season === 'autumn',
    spring = season === 'spring',
    red = autumn ? RED : WINE,
    more = autumn ? 0.18 : 0,
    swell = spring ? 0.1 : 0,
    berries = (s: Spot) => berried(s, more),
    sward = spring || autumn ? STRAW : HEATH,
    litter: StrokeUse = { shape: 'duff', share: 0.05, ramp: DUFF, size: [0.8, 1.2], gather: 3 },
    /** moss grown together in masses, quiet mats and a little heath between them */
    moss = (tone: Layer['tone'], own: Ramp, other: Ramp, mat: Ramp): Layer => ({
      surface: Material.Grass,
      tone,
      grain: 0.6,
      body: [
        verge,
        { shape: 'moss pad', share: edge(0.24, mossy), ramp: own, size: [0.6, 1.35] },
        { shape: 'moss pad', share: edge(0.09, mossy), ramp: other, size: [0.7, 1.2] },
        { shape: 'sward', share: 0.13, ramp: sward, size: [0.6, 1.1], cover: 0.8, gather: 3.4 },
        { shape: 'sprig', share: 0.05, ramp: TWIGS, size: [0.7, 1.15], gather: 2.8 },
      ],
      finds: [
        { shape: 'moss mound', share: heart(0.56, mossy), ramp: own, size: [0.4, 1.15] },
        { shape: 'moss mound', share: heart(0.2, mossy), ramp: other, size: [0.4, 1] },
        {
          shape: 'granite',
          front: 8,
          share: (s) => 0.012 + 0.07 * s.slope,
          ramp: STONES,
          size: [0.45, 1],
        },
        {
          shape: 'mat',
          share: (s) => 0.55 * inside(0.75 - mossy(s)),
          ramp: mat,
          size: [0.6, 1.2],
        },
        { shape: 'leaf pad', share: 0.05, ramp: autumn ? RED : LEAF, size: [0.9, 1.5], gather: 4 },
      ],
    });
  /** the moss of a stretch in the sun */
  const lit = moss(
    autumn ? [118, 100, 60] : spring ? [116, 110, 68] : [126, 134, 86],
    SUNNY,
    MOSS,
    autumn ? MAT_RUST : MAT_LIT,
  );
  return [
    moss(
      autumn ? [92, 82, 54] : spring ? [94, 94, 64] : [80, 97, 75],
      MOSS,
      DEEP,
      autumn ? MAT_RUST : MAT,
    ),
    // wide stretches that lie to the sun, and others that lie away from it
    {
      ...lit,
      rim: 0,
      lies: (s) => sunny(s) * 1.1 - 0.42,
      finds: [
        { shape: 'moss mound', share: 0.13, ramp: SUNNY, size: [0.4, 1.1], gather: 1.9 },
        ...lit.finds!,
      ],
    },
    {
      ...moss(autumn ? [68, 66, 50] : [54, 75, 68], DEEP, MOSS, MAT_DIM),
      rim: 0,
      lies: (s) => -sunny(s) * 1.1 - 0.42,
    },
    {
      // lichen in cushions, and bare stone, on the dry backs
      surface: Material.Bank,
      tone: autumn ? [104, 98, 76] : [92, 96, 78],
      grain: 0.6,
      rim: 0,
      lies: lichened,
      body: [
        verge,
        { shape: 'lichen pad', share: edge(0.24, lichened), ramp: LICHEN, size: [0.5, 1.6] },
        { shape: 'moss pad', share: 0.14, ramp: MOSS, size: [0.6, 1.1], gather: 1.6 },
        { shape: 'sprig', share: 0.16, ramp: TWIGS, size: [0.7, 1.1] },
        litter,
      ],
      finds: [
        { shape: 'granite', front: 8, share: 0.13, ramp: STONES, size: [0.7, 1.25], gather: 2 },
        { shape: 'lichen mound', share: heart(0.4, lichened), ramp: LICHEN, size: [0.35, 1] },
        { shape: 'mat', share: 0.3, ramp: MAT, size: [0.7, 1.1], gather: 3 },
        { shape: 'leaf mound', share: 0.07, ramp: red, size: [0.4, 0.7], gather: 2.6 },
      ],
    },
    spring
      ? OLD_SNOW
      : {
          // berry leaves gone red, grown together along the slopes
          surface: Material.Forest,
          tone: autumn ? [92, 58, 42] : [80, 66, 48],
          grain: 0.75,
          rim: 0,
          lies: berries,
          body: [
            verge,
            {
              shape: 'leaf pad',
              share: edge(autumn ? 0.42 : 0.28, berries),
              ramp: RED,
              size: [0.7, 1.4],
            },
            { shape: 'leaf pad', share: edge(0.18, berries), ramp: WINE, size: [0.7, 1.2] },
            { shape: 'moss pad', share: 0.1, ramp: MOSS, size: [0.7, 1.2], gather: 1.4 },
            { shape: 'sprig', share: 0.12, ramp: TWIGS, size: [0.8, 1.2] },
            litter,
          ],
          finds: [
            {
              shape: 'leaf mound',
              share: heart(autumn ? 0.5 : 0.36, berries),
              ramp: RED,
              size: [0.4, 1.05],
            },
            { shape: 'leaf mound', share: heart(0.34, berries), ramp: WINE, size: [0.4, 1] },
            { shape: 'granite', front: 8, share: 0.05, ramp: STONES, size: [0.6, 1.1], gather: 2 },
          ],
        },
    {
      // peat, bog moss and pools in the hollows
      surface: Material.Forest,
      tone: autumn ? [90, 70, 42] : [74, 70, 44],
      grain: 0.7,
      rim: 0,
      lies: hollow,
      body: [
        { shape: 'moss pad', share: (s) => 0.55 * lip(s, swell), ramp: GOLD, size: [0.8, 1.3] },
        { shape: 'stalks', share: (s) => 0.4 * lip(s, swell), ramp: STRAW, size: [0.9, 1.4] },
        verge,
        { shape: 'moss pad', share: 0.17, ramp: RUST, size: [0.6, 1.4], gather: 2.4 },
        { shape: 'moss pad', share: 0.16, ramp: MOSS, size: [0.6, 1.2], gather: 2 },
        { shape: 'stalks', share: 0.16, ramp: STRAW, size: [0.7, 1.2], gather: 1.6 },
        { shape: 'sprig', share: 0.1, ramp: TWIGS, size: [0.7, 1.1] },
        litter,
      ],
      finds: [
        { shape: 'moss mound', share: 0.17, ramp: RUST, size: [0.4, 1.1], gather: 2.8 },
        { shape: 'moss mound', share: 0.1, ramp: GOLD, size: [0.4, 0.9], gather: 2.4 },
        { shape: 'tuft', share: 0.14, ramp: STRAW, size: [0.8, 1.2], gather: 2 },
        { shape: 'mat', share: 0.2, ramp: MAT_RUST, size: [0.6, 1.1], gather: 2.6 },
        {
          shape: 'leaf pad',
          share: (s) => 0.12 * ashore(s) * inside(s.small * 3),
          ramp: red,
          size: [0.9, 1.5],
        },
      ],
    },
    {
      // the pools: black still water in the peat, a wet dark margin, the sky further in
      surface: Material.River,
      tone: [54, 74, 78],
      grain: 0.4,
      rim: 0,
      fray: 0.8,
      lies: (s) => pool(s, swell),
      body: [
        {
          shape: 'glint',
          share: (s) => 0.75 * inside(pool(s, swell) * 1.6 - 0.35),
          ramp: SKY,
          size: [0.9, 1.5],
          cover: 0.6,
        },
        {
          shape: 'dip',
          share: (s) => (pool(s, swell) < 0.22 ? 0.6 : 0),
          ramp: WET,
          size: [0.8, 1.2],
        },
      ],
    },
    {
      // the needles under the spruces
      surface: Material.Forest,
      tone: [70, 66, 54],
      grain: 0.7,
      rim: 0,
      lies: (s) => s.wood * 2.6 + s.small * 0.5 - 0.95,
      body: [
        { shape: 'needles', share: 0.24, ramp: NEEDLES, size: [0.8, 1.1] },
        { shape: 'moss pad', share: 0.2, ramp: DEEP, size: [0.7, 1.3], gather: 2 },
        { shape: 'leaf pad', share: 0.09, ramp: autumn ? RED : LEAF, gather: 1.7 },
        { shape: 'sprig', share: 0.08, ramp: TWIGS, size: [0.7, 1.1] },
        litter,
      ],
      finds: [
        { shape: 'moss mound', share: 0.24, ramp: DEEP, size: [0.5, 1.05], gather: 2.6 },
        { shape: 'twig', share: 0.16, ramp: NEEDLES, size: [0.8, 1.2] },
      ],
    },
  ];
}

const blown = (s: Spot) => s.form * 1.2 + s.small * 0.9 + s.stone * 0.4 - s.wood - 1.25;
/** The ground under snow. */
const WHITE: readonly Layer[] = [
  {
    surface: Material.Snow,
    tone: [206, 215, 226],
    grain: 0.7,
    body: [
      { shape: 'prints', share: (s) => 0.95 * trail(s, 0.045), ramp: PRINT, size: 1.1 },
      // where the snow thins out toward a bared back the twigs stand through it
      { shape: 'sprig', share: (s) => 0.4 * inside(blown(s) * 2 + 1), ramp: TWIGS, size: [0.6, 1] },
      { shape: 'stalks', share: 0.022, ramp: STRAW, size: [0.6, 0.9], gather: 1.8 },
    ],
    finds: [
      { shape: 'granite', front: 8, share: (s) => 0.09 * s.slope, ramp: STONES, size: [0.5, 0.9] },
      {
        shape: 'snowdrift',
        share: (s) => 0.42 * inside(0.7 + s.small * 0.8),
        ramp: SNOW,
        size: [0.7, 1.35],
        gather: 5,
      },
    ],
  },
  {
    // deep and blue in the hollows
    surface: Material.Snow,
    tone: [188, 203, 222],
    grain: 0.5,
    rim: -0.6,
    lies: hollow,
    body: [
      { shape: 'prints', share: (s) => 0.95 * trail(s, 0.045), ramp: PRINT, size: 1.1 },
      { shape: 'stalks', share: (s) => 0.05 + 0.3 * lip(s, -0.01), ramp: STRAW, size: [0.7, 1.1] },
    ],
    finds: [{ shape: 'snowdrift', share: 0.2, ramp: SNOW, size: [0.8, 1.4], gather: 4 }],
  },
  {
    // the pools, under ice
    surface: Material.Ice,
    tone: [132, 164, 184],
    grain: 0.6,
    rim: -0.6,
    fray: 0.4,
    lies: (s) => pool(s, -0.01),
    body: [
      { shape: 'glint', share: 0.16, ramp: ICE, size: [0.8, 1.3], gather: 1.2 },
      // snow blown over its rim
      {
        shape: 'glint',
        share: (s) => (pool(s, -0.01) < 0.3 ? 0.7 : 0),
        ramp: SNOW,
        size: [0.9, 1.4],
      },
    ],
  },
  {
    // blown off the backs down to lichen and stone, thin snow still lying along the edge
    surface: Material.Bank,
    tone: [112, 106, 92],
    grain: 0.6,
    rim: -0.4,
    fray: 1.2,
    lies: blown,
    body: [
      {
        shape: 'thin snow',
        share: (s) => 1 - inside(blown(s) * 3.2 - 0.1),
        ramp: SNOW,
        size: [0.8, 1.3],
        cover: 0.85,
      },
      { shape: 'lichen pad', share: 0.26, ramp: LICHEN, size: [0.6, 1.2], gather: 1.4 },
      { shape: 'sprig', share: 0.26, ramp: TWIGS, size: [0.7, 1.1] },
      { shape: 'leaf pad', share: 0.1, ramp: WINE, size: [0.6, 1.1], gather: 1.5 },
      { shape: 'thin snow', share: 0.12, ramp: SNOW, size: [0.6, 1], cover: 0.8 },
    ],
    finds: [
      { shape: 'granite', front: 8, share: 0.16, ramp: STONES, size: [0.7, 1.1], gather: 2.4 },
      { shape: 'lichen mound', share: heart(0.3, blown), ramp: LICHEN, size: [0.4, 0.8] },
    ],
  },
  {
    // needles and twigs on the snow under the spruces
    surface: Material.Snow,
    tone: [186, 196, 206],
    grain: 0.6,
    rim: -0.3,
    lies: (s) => s.wood * 2.6 + s.small * 0.5 - 0.95,
    body: [
      { shape: 'needles', share: 0.07, ramp: NEEDLES, size: [0.7, 1], cover: 0.7, gather: 1.4 },
    ],
    finds: [{ shape: 'twig', share: 0.05, ramp: NEEDLES, size: [0.7, 1] }],
  },
];

export const taiga: LandBook = (season) =>
  season === 'winter'
    ? { layers: WHITE, light: 0.8, shade: 0.6, edge: 'drifts', snow: true }
    : { layers: bare(season), light: 1.7, shade: 0.9 };
