/**
 * The cold country's ground: deep moss and heath, silver reindeer lichen and frost-split granite on
 * the dry backs, stretches of berry leaves gone red, peat with dark pools in the hollows, needles
 * under the spruces. In winter it lies under snow of its own: blown into ridges, bared on the
 * backs, blue in the hollows, with ice on the pools and the tracks of animals across it.
 */
import { hash2 } from '../../engine/rng';
import { Material } from '../landscapeModel';
import type { LandBook, Layer, Spot, StrokeUse } from './ground';
import { surfaceNoise } from '../terrainMaterials';
import { defineStroke, type Ramp } from './strokes';

/** A cushion of reindeer lichen: a dome of small pale knobs with dark gaps between them. */
defineStroke('lichen', [9, 7, 9, 5], (pen, roll, s) => {
  pen.shade(0.9 * s, 1.2 * s, 7 * s, 3.4 * s, 0.75);
  pen.oval(0, 0, 5.6 * s, 2.9 * s, 0.12);
  for (let i = 0; i < 30; i++) {
    const a = roll() * 6.3,
      d = Math.sqrt(1 - i / 30),
      x = Math.cos(a) * d * 5.4,
      y = Math.sin(a) * d * 2.5 - (1 - d) * 2.1,
      r = 0.85 + roll() * 0.55;
    pen.oval(
      x * s,
      y * s,
      r * s,
      r * 0.78 * s,
      0.56 - 0.035 * x + 0.16 * (1 - d) + 0.22 * roll(),
      0.55,
      0,
      0,
      0.3,
    );
  }
});
/** A flat slab of granite that the frost has split: plates with black cracks, a side in shade below. */
defineStroke('slab', [16, 9, 16, 8], (pen, roll, s) => {
  const jag = () => (roll() - 0.5) * 1.6,
    // the slab's middle, where its cracks meet, and its rim from the left round over the back
    m: [number, number] = [jag() * 1.8, jag() * 0.7 - 1],
    rim = [
      [-12, 0],
      [-6.5, -4.6],
      [1, -6],
      [8, -4],
      [12.5, 0.4],
      [6, 3.8],
      [-1, 5],
      [-7.5, 3.2],
    ].map(([x, y]): [number, number] => [x + jag(), y + jag() * 0.6 - 1]),
    scale = (p: readonly [number, number], dy = 0): [number, number] => [p[0] * s, (p[1] + dy) * s];
  pen.shade(1.6 * s, 2.4 * s, 14 * s, 6 * s, 0.7);
  pen.poly(
    rim.map((p) => scale(p, 2.4)),
    0.16,
  );
  const cuts = [0, 2, 4, 6].map((k) => (k + (roll() < 0.5 ? 0 : 1)) % 8).sort((a, b) => a - b);
  cuts.forEach((from, q) => {
    const to = cuts[(q + 1) % cuts.length],
      plate: [number, number][] = [m];
    for (let k = from; ; k = (k + 1) % 8) {
      plate.push(rim[k]);
      if (k === to) break;
    }
    const cx = plate.reduce((a, p) => a + p[0], 0) / plate.length,
      cy = plate.reduce((a, p) => a + p[1], 0) / plate.length,
      at = (k: number, dx = 0, dy = 0) =>
        plate.map(([x, y]) => scale([cx + (x - cx) * k + dx, cy + (y - cy) * k + dy])),
      v = 0.6 + 0.24 * roll();
    pen.poly(at(0.9), Math.min(1, v + 0.24));
    pen.poly(at(0.82, 0.35, 0.3), v);
  });
  // lichen on it
  for (let i = 0; i < 3; i++)
    if (roll() < 0.7)
      pen.oval(
        (roll() - 0.5) * 15 * s,
        ((roll() - 0.5) * 5 - 1) * s,
        (0.9 + roll()) * s,
        0.7 * s,
        0.7,
        0.2,
        0,
        1,
      );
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
/** Leaves with berries among them. */
defineStroke('berries', [8, 6, 8, 4], (pen, roll, s) => {
  pen.shade(0.6 * s, 0.9 * s, 6 * s, 2.7 * s, 0.6);
  for (let i = 0; i < 15; i++) {
    const a = roll() * 6.3,
      d = Math.sqrt(1 - i / 15),
      x = Math.cos(a) * d * 5.4 * s,
      y = (Math.sin(a) * d * 2.4 - 1.2) * s;
    pen.oval(x, y, 1.45 * s, 0.9 * s, 0.3 + 0.36 * (1 - d) + 0.24 * roll(), 0.45, roll() - 0.5);
    if (i % 3 === 2) pen.oval(x + 0.8 * s, y - 0.5 * s, 0.75 * s, 0.7 * s, 0.75, 0.4, 0, 1, 0.4);
  }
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
    [22, 48, 50],
    [62, 92, 68],
    [130, 150, 98],
  ],
  HEATH: Ramp = [
    [50, 66, 62],
    [104, 120, 92],
    [172, 176, 134],
  ],
  RUST: Ramp = [
    [56, 44, 30],
    [124, 88, 44],
    [180, 138, 72],
  ],
  LICHEN: Ramp = [
    [62, 82, 78],
    [128, 144, 126],
    [188, 196, 172],
  ],
  RED: Ramp = [
    [62, 22, 32],
    [120, 42, 44],
    [184, 84, 60],
    [190, 62, 52],
  ],
  WINE: Ramp = [
    [54, 28, 40],
    [106, 48, 56],
    [160, 88, 80],
  ],
  LEAF: Ramp = [
    [24, 46, 38],
    [58, 88, 56],
    [118, 140, 82],
    [190, 62, 52],
  ],
  NEEDLES: Ramp = [
    [52, 38, 30],
    [112, 82, 52],
    [166, 128, 82],
  ],
  STONES: Ramp = [
    [44, 54, 66],
    [98, 108, 118],
    [156, 164, 168],
    [190, 142, 78],
  ],
  SKY: Ramp = [
    [58, 78, 82],
    [96, 122, 126],
    [164, 188, 190],
  ],
  STRAW: Ramp = [
    [74, 66, 40],
    [152, 128, 68],
    [208, 182, 108],
  ],
  SNOW: Ramp = [
    [146, 170, 202],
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
/** Where animals have trodden: along a winding line of one height of the middle swell, here and there. */
const trail = (s: Spot, wide: number) =>
  Math.abs(s.mid - 0.12 + s.small * 0.1) < wide && s.big > -0.25 && s.calm > 0.6 ? 1 : 0;
/** The hollows: how deep in one the point lies, above 0 in the peat. */
const hollow = (s: Spot) =>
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
const pool = (s: Spot, more = 0) => {
  const cx = Math.floor(s.wx / POOL),
    cy = Math.floor(s.wy / POOL),
    r = 0.3 + 0.55 * hash2(cx, cy, 2917) + more,
    dx = s.wx / POOL - cx - 0.38 - 0.24 * hash2(cx, cy, 2919),
    dy = s.wy / POOL - cy - 0.38 - 0.24 * hash2(cx, cy, 2921),
    // longer along the screen than up it
    away = Math.hypot((dx - dy) * 0.6, (dx + dy) * 0.95) * POOL;
  return Math.min(
    (r - away + (surfaceNoise(s.wx / 0.6, s.wy / 0.6, 2923) - 0.5) * 0.9) * 2.4,
    (hollow(s) - 0.12) * 4,
    (s.calm - 0.7) * 5,
    // none where the river's own water is near
    0.6 - s.water * 6,
  );
};
/** What the bank between two levels wears: stones that came down, moss over its edge. */
const bank: readonly StrokeUse[] = [
  { shape: 'stone', share: (s) => 0.045 * s.slope, ramp: STONES, size: [0.6, 1.2] },
  { shape: 'moss', share: (s) => 0.3 * s.slope, ramp: MOSS, size: [0.8, 1.2] },
];

/** What spring has left of the winter: snow in the lee and under the trees. */
const OLD_SNOW: Layer = {
  surface: Material.Snow,
  tone: [204, 212, 220],
  grain: 0.7,
  rim: 1.2,
  fray: 1.3,
  lies: (s) => s.small * 1.1 - s.form * 0.6 + s.wood * 0.5 - s.water - 0.92,
  body: [
    { shape: 'needles', share: 0.06, ramp: NEEDLES, size: [0.6, 0.9], cover: 0.7 },
    { shape: 'stalks', share: 0.05, ramp: STRAW, size: [0.6, 0.9] },
  ],
};
/** The ground without snow. */
function bare(season: 'spring' | 'summer' | 'autumn'): readonly Layer[] {
  const autumn = season === 'autumn',
    spring = season === 'spring',
    red = autumn ? RED : WINE;
  return [
    {
      // moss and heath
      surface: Material.Swamp,
      tone: autumn ? [104, 92, 58] : spring ? [96, 96, 66] : [76, 97, 74],
      grain: 0.5,
      blades: 0.12,
      body: [
        ...bank,
        {
          shape: 'prints',
          share: (s) => 0.7 * trail(s, 0.05),
          ramp: [NEEDLES[0], NEEDLES[1], NEEDLES[2]],
        },
        // deep moss on one side of the middle swell, pale heath and straw on the other
        {
          shape: 'moss',
          share: (s) => 0.42 * inside(0.5 + s.mid * 1.6 + s.small * 0.5),
          ramp: MOSS,
          size: [0.7, 1.2],
        },
        {
          shape: 'moss',
          share: (s) => 0.4 * inside(s.small * 1.4 - s.mid * 1.2 - 0.75),
          ramp: RUST,
          size: [0.7, 1.1],
        },
        {
          shape: 'sward',
          share: 0.3,
          ramp: spring || autumn ? STRAW : HEATH,
          size: [0.7, 1.05],
          cover: 0.85,
        },
        { shape: 'lichen', share: 0.008, ramp: LICHEN, size: [0.5, 0.8], gather: 3.5 },
      ],
      finds: [
        { shape: 'stone', share: 0.025, ramp: STONES, size: [0.7, 1.3], gather: 4 },
        { shape: 'berries', share: spring ? 0.03 : 0.14, ramp: autumn ? RED : LEAF, gather: 3 },
      ],
    },
    {
      // lichen in cushions, and bare stone, on the dry backs
      surface: Material.Moraine,
      tone: autumn ? [130, 126, 100] : [116, 128, 106],
      grain: 0.4,
      rim: 0.4,
      fray: 1.4,
      lies: (s) =>
        s.form * 1.3 + s.small * 0.75 + s.mid * 0.3 + s.stone * 0.7 - s.wood * 1.4 - 0.82,
      body: [
        ...bank,
        { shape: 'lichen', share: 0.3, ramp: LICHEN, size: [0.6, 1.2], gather: 1.1 },
        { shape: 'moss', share: 0.16, ramp: MOSS, size: [0.6, 1], gather: 1.6 },
        { shape: 'sward', share: 0.12, ramp: HEATH, size: [0.6, 0.9] },
        { shape: 'pebbles', share: 0.05, ramp: STONES, size: [0.5, 0.8], gather: 2 },
        { shape: 'berries', share: 0.05, ramp: red, size: [0.6, 0.9], gather: 1.5 },
      ],
      finds: [
        { shape: 'slab', share: 0.2, ramp: STONES, size: [0.7, 1.15], gather: 2.6 },
        { shape: 'stone', share: 0.12, ramp: STONES, size: [0.8, 1.5], gather: 2 },
      ],
    },
    spring
      ? OLD_SNOW
      : {
          // berry leaves gone red, in stretches along the slopes
          surface: Material.Forest,
          tone: autumn ? [116, 56, 44] : [96, 68, 54],
          grain: 0.5,
          blades: 0.15,
          fray: 1.3,
          lies: (s) =>
            s.mid * 0.9 +
            s.small * 0.5 -
            s.big * 0.5 -
            Math.abs(s.form - 0.1) * 0.7 -
            s.slope * 0.4 -
            (autumn ? 0.18 : 0.36),
          body: [
            ...bank,
            {
              shape: 'berries',
              share: autumn ? 0.34 : 0.2,
              ramp: RED,
              size: [0.7, 1.1],
              gather: 1.6,
            },
            {
              shape: 'berries',
              share: autumn ? 0 : 0.16,
              ramp: LEAF,
              size: [0.7, 1.1],
              gather: 1.2,
            },
            { shape: 'leaves', share: 0.22, ramp: red, size: [0.7, 1.1] },
            { shape: 'moss', share: 0.1, ramp: MOSS, size: [0.7, 1.1], gather: 1.4 },
          ],
          finds: [{ shape: 'stone', share: 0.06, ramp: STONES, size: [0.8, 1.3], gather: 2 }],
        },
    {
      // peat, bog moss and pools in the hollows
      surface: Material.Swamp,
      tone: autumn ? [112, 82, 44] : [82, 84, 48],
      grain: 0.7,
      rim: -0.5,
      blades: 0.5,
      lies: hollow,
      body: [
        { shape: 'moss', share: 0.2, ramp: RUST, size: [0.7, 1.2], gather: 2.1 },
        { shape: 'moss', share: 0.22, ramp: MOSS, size: [0.7, 1.2], gather: 2.8 },
        { shape: 'stalks', share: 0.16, ramp: STRAW, size: [0.7, 1.1], gather: 1.6 },
        { shape: 'leaves', share: 0.08, ramp: LEAF, size: [0.7, 1] },
      ],
      finds: [
        { shape: 'tuft', share: 0.16, ramp: STRAW, size: [0.7, 1], gather: 2 },
        { shape: 'berries', share: 0.1, ramp: red, gather: 2.4 },
      ],
    },
    {
      // the pools: black still water in the peat
      surface: Material.River,
      tone: [54, 72, 74],
      grain: 0.5,
      rim: -1.5,
      fray: 0.7,
      lies: (s) => pool(s, spring ? 0.1 : 0),
      body: [{ shape: 'glint', share: 0.12, ramp: SKY, size: [0.7, 1.2], gather: 1.2 }],
    },
    {
      // the needles under the spruces
      surface: Material.Forest,
      tone: [92, 76, 54],
      grain: 0.45,
      rim: -0.3,
      lies: (s) => s.wood * 2.6 + s.small * 0.5 - 0.95,
      body: [
        { shape: 'needles', share: 0.28, ramp: NEEDLES, size: [0.8, 1.1] },
        { shape: 'moss', share: 0.22, ramp: MOSS, size: [0.8, 1.2], gather: 2 },
        { shape: 'berries', share: 0.08, ramp: autumn ? RED : LEAF, gather: 1.7 },
      ],
      finds: [{ shape: 'twig', share: 0.16, ramp: NEEDLES, size: [0.8, 1.2] }],
    },
  ];
}

/** The ground under snow. */
const WHITE: readonly Layer[] = [
  {
    surface: Material.Snow,
    tone: [206, 215, 226],
    grain: 0.7,
    body: [
      { shape: 'prints', share: (s) => 0.95 * trail(s, 0.045), ramp: PRINT, size: 1.1 },
      { shape: 'stone', share: (s) => 0.06 * s.slope, ramp: STONES, size: [0.6, 1] },
      { shape: 'stalks', share: 0.022, ramp: STRAW, size: [0.6, 0.9], gather: 1.8 },
    ],
    finds: [
      {
        shape: 'snowdrift',
        share: (s) => 0.34 * inside(0.7 + s.small * 0.8),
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
      { shape: 'stalks', share: 0.05, ramp: STRAW, size: [0.7, 1], gather: 1.5 },
    ],
    finds: [{ shape: 'snowdrift', share: 0.2, ramp: SNOW, size: [0.8, 1.4], gather: 4 }],
  },
  {
    // the pools, under ice
    surface: Material.Ice,
    tone: [132, 164, 184],
    grain: 0.6,
    rim: -1.4,
    fray: 0.8,
    lies: (s) => pool(s, -0.01),
    body: [{ shape: 'glint', share: 0.16, ramp: ICE, size: [0.8, 1.3], gather: 1.2 }],
  },
  {
    // blown off the backs down to lichen and stone
    surface: Material.Moraine,
    tone: [128, 122, 106],
    grain: 0.4,
    rim: -1,
    fray: 1.6,
    lies: (s) => s.form * 1.2 + s.small * 0.9 + s.stone * 0.4 - s.wood - 1.25,
    body: [
      { shape: 'lichen', share: 0.24, ramp: LICHEN, size: [0.6, 1], gather: 1.4 },
      { shape: 'sward', share: 0.2, ramp: STRAW, size: [0.6, 0.9] },
      { shape: 'berries', share: 0.1, ramp: WINE, size: [0.6, 0.9], gather: 1.5 },
    ],
    finds: [{ shape: 'slab', share: 0.24, ramp: STONES, size: [0.7, 1.1], gather: 2.4 }],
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
    : { layers: bare(season), light: 1.2, shade: 0.6 };
