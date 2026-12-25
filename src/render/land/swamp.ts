/**
 * The marsh's ground: black still water between hummocks of moss and sedge, green with duckweed,
 * with a dark foot of peat where the two meet. It lies on land that can be built on, so it must not
 * be taken for a lake: no stretch of it is wider than a tile or so without a hummock in it, it keeps
 * off real water and off the edge of a level, and it is the brown black of peat, never blue. In
 * winter it is dark ice between white hummocks.
 */
import { hash2 } from '../../engine/rng';
import { Material } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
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

/** A quiet felt of moss: broad, flat, close to one light. The eye rests on it between the masses. */
defineStroke('felt', [30, 13, 30, 13], (pen, roll, s) => {
  const parts = Array.from({ length: 7 }, () => {
    const a = roll() * 6.283,
      d = 0.55 * Math.sqrt(roll());
    return [
      Math.cos(a) * d * 24,
      Math.sin(a) * d * 11,
      8 + 8 * roll(),
      3.6 + 3.2 * roll(),
    ] as const;
  });
  for (const [x, y, w, h] of parts)
    pen.oval(x * s, y * s, w * 0.88 * s, h * 0.84 * s, 0.46, 0.12, (roll() - 0.5) * 0.3);
  for (let i = 0; i < 300; i++) {
    const [x, y, w, h] = parts[i % 7],
      a = roll() * 6.283,
      // the rim is made of crumbs of it and has no line
      k = i % 3 ? Math.sqrt(roll()) : 0.84 + 0.26 * roll(),
      px = x + Math.cos(a) * w * k,
      py = y + Math.sin(a) * h * k;
    pen.oval(
      px * s,
      py * s,
      (0.8 + 0.5 * roll()) * s,
      (0.5 + 0.3 * roll()) * s,
      0.34 + 0.3 * roll() - 0.005 * px - 0.01 * py,
    );
  }
});

const MOSS: Ramp = [
    [34, 46, 22],
    [84, 98, 38],
    [146, 152, 62],
  ],
  DEEP: Ramp = [
    [24, 42, 28],
    [58, 82, 42],
    [122, 142, 66],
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
  FELT: Ramp = [
    [62, 72, 34],
    [90, 98, 46],
    [118, 122, 58],
  ],
  FELT_RUST: Ramp = [
    [70, 62, 32],
    [102, 90, 44],
    [132, 114, 56],
  ],
  FELT_LIT: Ramp = [
    [98, 98, 42],
    [138, 134, 56],
    [172, 162, 74],
  ],
  FELT_DIM: Ramp = [
    [52, 70, 35],
    [82, 100, 47],
    [112, 126, 60],
  ],
  STRAW: Ramp = [
    [76, 62, 36],
    [158, 128, 66],
    [214, 186, 112],
  ],
  WEED: Ramp = [
    [62, 82, 32],
    [100, 124, 46],
    [142, 162, 62],
  ],
  WEED_OLD: Ramp = [
    [74, 66, 32],
    [118, 104, 46],
    [156, 134, 62],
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
export const low = (s: Lie) => Math.min(0.6, 0.67 - s.big * 0.22 - s.mid * 0.62 - s.small * 0.34);
/** How deep the water is at a point, tiles of land left out: above 0 it is open. */
export const depth = (s: Lie, wx: number, wy: number) => low(s) - hummock(wx, wy) * 1.3;

/** The most real water there may be near the marsh's own, and how unevenly its bank runs. */
const SHORE = 0.3,
  WANDER = 0.34;
/**
 * The water in the ground's own rules: none by real water and none on the edge of a level. `strip`
 * is how much farther than the water its mud reaches toward those.
 */
const open = (s: Spot, more: number, strip = 0) =>
  Math.min(
    (depth(s, s.wx, s.wy) + more) * 2,
    (s.calm - 0.72 + strip) * 5,
    (SHORE - s.shore - WANDER * surfaceNoise(s.wx / 0.7, s.wy / 0.7, 2943) + strip) * 4,
    (s.marsh - 0.42 + strip + (surfaceNoise(s.wx / 0.8, s.wy / 0.8, 2945) - 0.5) * 0.3) * 4,
  );
/** Where a raft of duckweed floats. */
const raft = (s: Spot) => s.mid * 0.8 - s.small * 0.7;
/** The broad light: 1 in a wide stretch that lies to the sun, -1 in one of calm shade, some five tiles each. */
const sunny = (s: Spot) =>
  Math.max(-1, Math.min(1, (surfaceNoise(s.wx / 5, s.wy / 5, 2957) - 0.5) * 3.4 + s.mid * 0.3));
const inside = (t: number) => Math.max(0, Math.min(1, t));

/** What the bank between two levels wears: thick moss, so that the step shows. */
const bank: StrokeUse = {
  shape: 'moss',
  share: (s) => 0.36 * s.slope,
  ramp: MOSS,
  size: [0.8, 1.2],
};

function bare(season: 'spring' | 'summer' | 'autumn'): readonly Layer[] {
  const autumn = season === 'autumn',
    spring = season === 'spring',
    more = FULL[season],
    grass = autumn ? GOLD : spring ? STRAW : SEDGE;
  return [
    {
      // bog moss, quiet: the plain ground between what shows
      surface: Material.Swamp,
      tone: autumn ? [94, 86, 42] : [84, 92, 42],
      grain: 0.5,
      blades: 0.15,
      body: [
        bank,
        { shape: 'moss', share: 0.2, ramp: DEEP, size: [0.7, 1.3], gather: 2.6 },
        { shape: 'moss', share: 0.12, ramp: MOSS, size: [0.6, 1.2], gather: 1.9 },
        { shape: 'sward', share: 0.1, ramp: autumn ? GOLD : MOSS, size: [0.8, 1.2], gather: 2.4 },
      ],
      finds: [
        { shape: 'felt', share: 0.55, ramp: autumn ? FELT_RUST : FELT, size: [0.6, 1.2] },
        { shape: 'tuft', share: 0.14, ramp: grass, size: [0.8, 1.2], gather: 3 },
        { shape: 'twig', share: 0.04, ramp: WOOD },
      ],
    },
    {
      // sedge where a wide rise lies to the sun
      surface: Material.Grass,
      tone: autumn ? [132, 106, 48] : spring ? [132, 120, 60] : [122, 120, 50],
      grain: 0.5,
      blades: 0.9,
      rim: 0.5,
      fray: 0.8,
      lies: (s) => sunny(s) * 1.6 + s.small * 0.3 - 0.36 - s.slope * 0.4,
      body: [
        bank,
        { shape: 'sward', share: 0.42, ramp: grass, size: [0.8, 1.35] },
        { shape: 'sward', share: 0.2, ramp: MOSS, size: [0.8, 1.2], gather: 1.5 },
        { shape: 'stalks', share: 0.1, ramp: STRAW, size: [0.7, 1.1], gather: 1.4 },
      ],
      finds: [
        {
          shape: 'tuft',
          share: (s) => 0.7 * inside(sunny(s) * 2 - 0.6),
          ramp: grass,
          size: [0.9, 1.4],
        },
        { shape: 'felt', share: 0.04, ramp: FELT_LIT, size: [0.4, 0.6] },
      ],
    },
    {
      // the hummocks among the pools: deep moss, a little sedge on their tops
      surface: Material.Swamp,
      tone: autumn ? [98, 84, 46] : [80, 98, 46],
      grain: 0.4,
      blades: 0.25,
      rim: 0.6,
      fray: 0.8,
      lies: (s) => 0.7 - Math.max(0, sunny(s) + 0.2) * 2.6,
      body: [
        { shape: 'moss', share: 0.2, ramp: autumn ? RUST : DEEP, size: [0.6, 1.4], gather: 1.7 },
        { shape: 'moss', share: 0.14, ramp: MOSS, size: [0.6, 1], gather: 1.3 },
        {
          shape: 'sward',
          share: (s) => 0.5 * inside(hummock(s.wx, s.wy) * 3 - 1.7),
          ramp: autumn ? GOLD : MOSS,
          size: [0.8, 1.2],
        },
      ],
      finds: [
        {
          shape: 'tuft',
          share: (s) => 0.65 * inside(hummock(s.wx, s.wy) * 4 - 2.4),
          ramp: grass,
          size: [0.8, 1.3],
        },
        { shape: 'felt', share: 0.5, ramp: FELT_DIM, size: [0.45, 0.9] },
      ],
    },
    {
      // the wet foot of it all, wider toward a shore: black peat, moss and tufts
      surface: Material.Bank,
      tone: [54, 54, 34],
      grain: 0.4,
      rim: -0.3,
      fray: 0.7,
      lies: (s) => open(s, more + 0.1, 0.16),
      body: [
        { shape: 'moss', share: 0.24, ramp: DEEP, size: [0.6, 1.1] },
        { shape: 'sward', share: 0.22, ramp: DEEP, size: [0.8, 1.2] },
        { shape: 'leaves', share: 0.06, ramp: PEAT, size: [0.6, 0.9] },
      ],
      finds: [
        { shape: 'tuft', share: 0.24, ramp: autumn ? GOLD : MOSS, size: [0.7, 1.1], gather: 1.4 },
        { shape: 'twig', share: 0.08, ramp: WOOD, size: [0.8, 1.2] },
      ],
    },
    {
      // the water
      surface: Material.River,
      tone: [36, 52, 45],
      deep: [17, 36, 40],
      mirror: autumn ? [104, 84, 44] : [84, 98, 48],
      grain: 0.2,
      rim: -0.9,
      fray: 0.5,
      lies: (s) => open(s, more),
      body: [{ shape: 'sheen', share: 0.16, ramp: SKY, size: [0.5, 1.3], gather: 2.1 }],
      finds: [
        {
          shape: 'hassock',
          share: 0.16,
          ramp: autumn ? GOLD : SEDGE,
          size: [0.5, 1.05],
          gather: 2,
        },
        { shape: 'pads', share: spring ? 0.06 : 0.16, ramp: PADS, size: [0.8, 1.1], gather: 2.4 },
      ],
    },
    {
      // duckweed closed over it: one smooth skin
      surface: Material.Swamp,
      tone: autumn ? [98, 88, 40] : [84, 106, 42],
      grain: 0.25,
      rim: 0.15,
      fray: 0.35,
      lies: (s) =>
        Math.min(open(s, more) - 0.3, raft(s) * 1.5 - (spring ? 0.7 : autumn ? 0.66 : 0.54)),
      body: [{ shape: 'duckweed', share: 0.7, ramp: autumn ? WEED_OLD : WEED, size: [0.7, 1.2] }],
      finds: [{ shape: 'pads', share: 0.08, ramp: PADS, size: [0.8, 1.1], gather: 3 }],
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
/** The rises lie to the sun, the pools' country in one calm shade. */
const broad = (s: Spot) => sunny(s) * 0.55 * s.calm;

export const swamp: LandBook = (season) =>
  season === 'winter'
    ? { layers: WHITE, light: 1, raise, sun: broad, shade: 0.7, snow: true }
    : { layers: bare(season), light: 1.5, raise, sun: broad, edge: 'grit', shade: 0.8 };
