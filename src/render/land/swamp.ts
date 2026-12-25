/**
 * The marsh's ground: black still water between hummocks of moss and sedge, green with duckweed,
 * with a dark foot of peat where the two meet. It lies on land that can be built on, so it must not
 * be taken for a lake: no stretch of it is wider than a tile or so without a hummock in it, it keeps
 * off real water and off the edge of a level, and it is the brown black of peat, never blue. In
 * winter it is dark ice between white hummocks.
 */
import { hash2 } from '../../engine/rng';
import { Material } from '../landscapeModel';
import type { LandBook, Layer, Spot, StrokeUse } from './ground';
import { defineStroke, type Ramp } from './strokes';

/** Duckweed: a raft of tiny leaves lying flat, thick in the middle and scattered at its rim. */
defineStroke('duckweed', [11, 5, 11, 5], (pen, roll, s) => {
  for (let i = 0; i < 46; i++) {
    const a = roll() * 6.3,
      d = Math.pow(roll(), 0.6),
      x = Math.cos(a) * d * 9.4 * s,
      y = Math.sin(a) * d * 3.9 * s;
    pen.oval(x + 0.2 * s, y + 0.35 * s, 0.9 * s, 0.55 * s, 0, 0, 0, 0, 0, 0.7);
    pen.oval(x, y, 0.85 * s, 0.5 * s, 0.35 + 0.6 * roll(), 0.2, 0, 0, 0);
  }
});
/** Lily leaves: a few round pads with a notch, now and then a white flower among them. */
defineStroke('pads', [11, 6, 11, 5], (pen, roll, s) => {
  const n = 4 + Math.floor(roll() * 3);
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - 0.5) * 17 * s,
      y = (roll() - 0.5) * 6 * s,
      r = (1.6 + roll() * 1.3) * s,
      v = 0.45 + 0.35 * roll();
    pen.oval(x + 0.3 * s, y + 0.5 * s, r, r * 0.52, 0, 0, 0, 0, 0, 0.75);
    pen.oval(x, y, r, r * 0.5, v, 0.35, 0, 0, 0);
    const turn = roll() * 6.3;
    pen.blade(x + Math.cos(turn) * r, y + Math.sin(turn) * r * 0.5, x, y, 1 * s, 0, 0);
  }
  if (roll() < 0.4) {
    const x = (roll() - 0.5) * 10 * s;
    pen.oval(x, -0.7 * s, 1.25 * s, 0.95 * s, 0.6, 0.3, 0, 1, 0);
  }
});
/** The sky on black water, or blown snow and cracks on its ice: thin flat streaks. */
defineStroke('sheen', [13, 4, 13, 4], (pen, roll, s) => {
  for (let i = 0; i < 4; i++)
    pen.oval(
      (roll() - 0.5) * 12 * s,
      (roll() - 0.5) * 4.6 * s,
      (2.2 + roll() * 4.2) * s,
      (0.35 + 0.2 * roll()) * s,
      0.4 + 0.6 * roll(),
      0,
      0,
      0,
      0,
      0.7,
    );
});
/** A small hummock in the water: a dark wet foot, a mossy flank and blades that hang over it. */
defineStroke('hassock', [12, 13, 12, 6], (pen, roll, s) => {
  pen.oval(0.5 * s, 1.5 * s, 9 * s, 3.7 * s, 0, 0, 0, 0, 0, 0.72);
  pen.oval(0, 0.3 * s, 7.4 * s, 3.4 * s, 0.1, 0.1);
  for (let i = 0; i < 26; i++) {
    const a = roll() * 6.3,
      d = Math.sqrt(1 - i / 26),
      x = Math.cos(a) * d * 6.6,
      y = Math.sin(a) * d * 2.6 - (1 - d) * 4.2;
    pen.oval(
      x * s,
      y * s,
      1.5 * s,
      1.05 * s,
      0.4 - 0.035 * x + 0.24 * (1 - d) + 0.12 * roll(),
      0.4,
    );
  }
  for (let i = 0; i < 17; i++) {
    const f = (i % 9) / 8 - 0.5 + (roll() - 0.5) * 0.1,
      back = i < 9,
      high = (back ? 7.5 : 4.4) * (0.75 + 0.4 * roll()) * (1 - Math.abs(f) * 0.9);
    pen.blade(
      f * 5 * s,
      (back ? -3.4 : -1.8) * s,
      f * 17 * s,
      (-2.6 - high) * s,
      1.35 * s,
      0.12,
      back ? 0.66 : 0.74 + 0.26 * roll(),
    );
  }
});

const MOSS: Ramp = [
    [34, 46, 22],
    [84, 98, 38],
    [146, 152, 62],
  ],
  DEEP: Ramp = [
    [22, 38, 26],
    [52, 74, 40],
    [104, 124, 60],
  ],
  SEDGE: Ramp = [
    [60, 62, 26],
    [138, 128, 52],
    [206, 186, 92],
  ],
  RUST: Ramp = [
    [58, 34, 22],
    [128, 78, 34],
    [192, 130, 58],
  ],
  GOLD: Ramp = [
    [66, 56, 28],
    [140, 114, 50],
    [200, 170, 88],
  ],
  STRAW: Ramp = [
    [76, 62, 36],
    [158, 128, 66],
    [214, 186, 112],
  ],
  WEED: Ramp = [
    [48, 66, 22],
    [116, 142, 44],
    [172, 190, 72],
  ],
  WEED_OLD: Ramp = [
    [58, 52, 24],
    [134, 118, 46],
    [184, 156, 68],
  ],
  PADS: Ramp = [
    [20, 38, 28],
    [70, 104, 48],
    [128, 156, 76],
    [232, 224, 206],
  ],
  SKY: Ramp = [
    [52, 74, 76],
    [92, 120, 120],
    [170, 192, 182],
  ],
  WOOD: Ramp = [
    [24, 20, 18],
    [78, 62, 46],
    [142, 120, 90],
  ],
  PEAT: Ramp = [
    [20, 18, 14],
    [54, 46, 30],
    [98, 84, 54],
  ],
  SNOW: Ramp = [
    [138, 160, 190],
    [204, 212, 222],
    [226, 230, 232],
  ],
  ICE: Ramp = [
    [70, 92, 104],
    [138, 162, 172],
    [214, 224, 228],
  ];

type Mood = 'spring' | 'summer' | 'autumn' | 'winter';
/** How much higher the water stands than in summer. */
const FULL: Readonly<Record<Mood, number>> = {
  spring: 0.14,
  summer: 0,
  autumn: 0.06,
  winter: 0.06,
};

/** Tiles to a square of the marsh that holds one hummock. */
const HUMP = 1.12;
/** How far up a hummock world point (wx, wy) lies: 0 between them, 1 on top of one. */
export function hummock(wx: number, wy: number) {
  const gx = Math.floor(wx / HUMP),
    gy = Math.floor(wy / HUMP);
  let up = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const cx = gx + dx,
        cy = gy + dy,
        r = 0.36 + 0.3 * hash2(cx, cy, 2937),
        a = wx / HUMP - cx - 0.12 - 0.76 * hash2(cx, cy, 2931),
        b = wy / HUMP - cy - 0.12 - 0.76 * hash2(cx, cy, 2933),
        // longer one way than the other, each its own way
        t = hash2(cx, cy, 2935) * 3.14,
        c = Math.cos(t),
        s = Math.sin(t),
        d = Math.hypot(a * c + b * s, (b * c - a * s) * 1.4) / r;
      if (d < 1) up = Math.max(up, 1 - d * d);
    }
  return up;
}
/** What the marsh's rules need of a point of the form (`swells`, ground.ts). */
export interface Lie {
  big: number;
  mid: number;
  small: number;
}
/** How low the ground lies, its hummocks left out: above 0 water stands between them. */
export const low = (s: Lie) => Math.min(0.6, 0.62 - s.big * 0.22 - s.mid * 0.62 - s.small * 0.34);
/** How deep the water is at a point, tiles of land left out: above 0 it is open. */
export const depth = (s: Lie, wx: number, wy: number) => low(s) - hummock(wx, wy) * 1.3;

/** The water in the ground's own rules: none by real water and none on the edge of a level. */
const open = (s: Spot, more: number) =>
  Math.min(
    (depth(s, s.wx, s.wy) + more) * 2,
    (s.calm - 0.72) * 5,
    (0.4 - s.water) * 6,
    (s.marsh - 0.42) * 5,
  );
/** Where a raft of duckweed floats. */
const raft = (s: Spot) => s.mid * 0.8 - s.small * 0.7;

/** What the bank between two levels wears: thick moss, so that the step shows. */
const bank: readonly StrokeUse[] = [
  { shape: 'moss', share: (s) => 0.36 * s.slope, ramp: MOSS, size: [0.8, 1.2] },
];

function bare(season: 'spring' | 'summer' | 'autumn'): readonly Layer[] {
  const autumn = season === 'autumn',
    spring = season === 'spring',
    more = FULL[season],
    grass = autumn ? GOLD : spring ? STRAW : SEDGE;
  return [
    {
      // bog moss
      surface: Material.Swamp,
      tone: autumn ? [88, 84, 40] : [82, 92, 40],
      grain: 0.6,
      blades: 0.4,
      body: [
        ...bank,
        { shape: 'moss', share: 0.34, ramp: MOSS, size: [0.6, 1.3], gather: 1.7 },
        { shape: 'moss', share: 0.16, ramp: DEEP, size: [0.7, 1.2], gather: 2.4 },
        {
          shape: 'moss',
          share: autumn ? 0.18 : 0.1,
          ramp: RUST,
          size: [0.5, 0.9],
          gather: 1.1,
        },
        { shape: 'sward', share: 0.24, ramp: autumn ? GOLD : MOSS, size: [0.8, 1.2] },
      ],
      finds: [
        { shape: 'tuft', share: 0.24, ramp: grass, size: [0.8, 1.2], gather: 2 },
        { shape: 'twig', share: 0.05, ramp: WOOD },
      ],
    },
    {
      // sedge on the rises and on the tops of the hummocks
      surface: Material.Grass,
      tone: autumn ? [122, 104, 48] : spring ? [138, 122, 60] : [130, 124, 50],
      grain: 0.5,
      blades: 0.9,
      rim: 0.8,
      fray: 1.3,
      lies: (s) =>
        Math.max(-low(s) * 1.5 + s.small * 0.5, hummock(s.wx, s.wy) * 1.5 + s.small * 0.2 - 0.95) -
        s.slope * 0.4,
      body: [
        ...bank,
        { shape: 'sward', share: 0.5, ramp: grass, size: [0.8, 1.3] },
        { shape: 'sward', share: 0.2, ramp: MOSS, size: [0.8, 1.2], gather: 1.1 },
        { shape: 'moss', share: 0.12, ramp: MOSS, size: [0.6, 1], gather: 0.9 },
        { shape: 'stalks', share: 0.1, ramp: STRAW, size: [0.7, 1.1], gather: 1.4 },
      ],
      finds: [{ shape: 'tuft', share: 0.5, ramp: grass, size: [0.9, 1.4], gather: 1.6 }],
    },
    {
      // the wet foot of the hummocks: black peat
      surface: Material.Bank,
      tone: [58, 56, 34],
      grain: 0.35,
      rim: -0.4,
      lies: (s) => open(s, more + 0.11),
      body: [
        { shape: 'moss', share: 0.2, ramp: DEEP, size: [0.6, 1] },
        { shape: 'sward', share: 0.2, ramp: DEEP, size: [0.8, 1.1] },
        { shape: 'leaves', share: 0.06, ramp: PEAT, size: [0.6, 0.9] },
      ],
      finds: [{ shape: 'twig', share: 0.08, ramp: WOOD, size: [0.8, 1.2] }],
    },
    {
      // the water
      surface: Material.River,
      tone: [48, 58, 44],
      deep: [17, 36, 40],
      grain: 0.2,
      rim: -0.9,
      fray: 0.6,
      lies: (s) => open(s, more),
      body: [{ shape: 'sheen', share: 0.17, ramp: SKY, size: [0.7, 1.3], gather: 1.5 }],
      finds: [
        { shape: 'hassock', share: 0.27, ramp: autumn ? GOLD : SEDGE, size: [0.6, 1.05] },
        { shape: 'pads', share: spring ? 0.08 : 0.2, ramp: PADS, size: [0.8, 1.1], gather: 2.2 },
      ],
    },
    {
      // duckweed closed over it
      surface: Material.Swamp,
      tone: autumn ? [82, 76, 34] : [70, 92, 34],
      grain: 0.3,
      rim: 0.2,
      fray: 0.9,
      lies: (s) =>
        Math.min(open(s, more) - 0.25, raft(s) * 1.5 - (spring ? 0.7 : autumn ? 0.66 : 0.54)),
      body: [
        {
          shape: 'duckweed',
          share: 0.8,
          ramp: autumn ? WEED_OLD : WEED,
          size: [0.7, 1.1],
        },
      ],
      finds: [
        { shape: 'hassock', share: 0.14, ramp: autumn ? GOLD : SEDGE, size: [0.6, 1] },
        { shape: 'pads', share: 0.1, ramp: PADS, size: [0.8, 1.1] },
      ],
    },
  ];
}

/** Under snow: white hummocks, straw standing out of them, and black ice between. */
const WHITE: readonly Layer[] = [
  {
    surface: Material.Snow,
    tone: [204, 212, 222],
    grain: 0.7,
    body: [
      { shape: 'moss', share: (s) => 0.1 + 0.2 * s.slope, ramp: SNOW, size: [0.8, 1.3] },
      { shape: 'stalks', share: 0.08, ramp: STRAW, size: [0.6, 1], gather: 1.6 },
    ],
    finds: [{ shape: 'tuft', share: 0.22, ramp: STRAW, size: [0.8, 1.2], gather: 1.8 }],
  },
  {
    // the tops of the hummocks, blown half bare
    surface: Material.Grass,
    tone: [156, 146, 116],
    grain: 0.4,
    fray: 1.7,
    rim: -0.5,
    lies: (s) => hummock(s.wx, s.wy) * 1.2 + s.small * 0.5 + s.form * 0.4 - 1.05,
    body: [
      { shape: 'sward', share: 0.32, ramp: STRAW, size: [0.8, 1.2] },
      { shape: 'moss', share: 0.2, ramp: SNOW, size: [0.7, 1.1], gather: 1.2 },
    ],
    finds: [{ shape: 'tuft', share: 0.4, ramp: STRAW, size: [0.9, 1.3], gather: 1.5 }],
  },
  {
    // the blue foot of a drift by the ice
    surface: Material.Snow,
    tone: [160, 180, 200],
    grain: 0.5,
    rim: -0.4,
    lies: (s) => open(s, FULL.winter + 0.16),
    body: [{ shape: 'stalks', share: 0.12, ramp: STRAW, size: [0.7, 1], gather: 1.3 }],
  },
  {
    surface: Material.Ice,
    tone: [104, 128, 138],
    deep: [58, 80, 90],
    grain: 0.5,
    rim: -0.7,
    fray: 0.7,
    lies: (s) => open(s, FULL.winter),
    body: [
      { shape: 'sheen', share: 0.24, ramp: ICE, size: [0.7, 1.3], gather: 1.2 },
      { shape: 'duckweed', share: 0.05, ramp: SNOW, size: [0.7, 1.1], gather: 1.7 },
    ],
    finds: [{ shape: 'hassock', share: 0.18, ramp: STRAW, size: [0.6, 1] }],
  },
];

/** The hummocks in the light. */
const raise = (s: Spot) => hummock(s.wx, s.wy) * 0.6 * s.calm;

export const swamp: LandBook = (season) =>
  season === 'winter'
    ? { layers: WHITE, light: 1, raise, shade: 0.7, snow: true }
    : { layers: bare(season), light: 1.5, raise, shade: 0.8 };
