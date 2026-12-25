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

/** Low moss: short stems close together in two near tones, crisp and without a contrast. */
defineStroke('mossy', [10, 6, 10, 5], (pen, roll, s) => {
  const stems = Array.from({ length: 34 }, () => {
    const a = roll() * 6.283,
      d = Math.sqrt(roll());
    return [Math.cos(a) * d * 8.4, Math.sin(a) * d * 3.7] as const;
  }).sort((p, q) => p[1] - q[1]);
  for (const [x, y] of stems) {
    const v = roll() < 0.45 ? 0.62 : 0.4;
    pen.blade(
      x * s,
      (y + 0.5) * s,
      (x + (roll() - 0.55) * 1.7) * s,
      (y - 0.9 - 1.3 * roll()) * s,
      1.25 * s,
      v - 0.22,
      v + 0.16,
    );
  }
});
/**
 * A cushion of moss: one rounded mass of short stems, lit on its upper left, shaded on its lower right,
 * with a dark line where it meets the ground.
 */
defineStroke('cushion', [16, 10, 17, 8], (pen, roll, s) => {
  const wide = 7 + 6 * roll(),
    deep = wide * (0.42 + 0.1 * roll()),
    high = 3.4 + 2.6 * roll(),
    side = (roll() - 0.5) * 0.5;
  pen.oval(0.9 * s, 1.1 * s, wide * 1.02 * s, deep * 1.04 * s, 0, 0, side * 0.2, 0, 0, 0.85);
  pen.oval(0, 0, wide * 0.94 * s, deep * 0.92 * s, 0.22, 0.2, side * 0.2);
  const stems = Array.from({ length: 95 }, (_, i) => {
    const a = roll() * 6.283,
      // the rim is drawn as thickly as the middle
      d = i % 3 ? Math.sqrt(roll()) : 0.86 + 0.18 * roll(),
      px = Math.cos(a) * d,
      py = Math.sin(a) * d;
    return { px, py, z: Math.sqrt(Math.max(0, 1 - d * d)) };
  }).sort((p, q) => p.py - q.py);
  for (const { px, py, z } of stems) {
    const x = px * wide,
      y = py * deep - z * high,
      v = Math.max(
        0.05,
        Math.min(0.9, 0.5 - 0.38 * px - 0.36 * py + 0.16 * z + (roll() - 0.5) * 0.18),
      );
    pen.blade(
      x * s,
      (y + 0.8) * s,
      (x + (px + roll() - 0.6) * 1.3) * s,
      (y - 0.5 - 0.7 * roll()) * s,
      1.45 * s,
      v - 0.14,
      v + 0.12,
    );
  }
});

const MOSS: Ramp = [
    [34, 46, 22],
    [88, 106, 40],
    [160, 168, 68],
  ],
  DEEP: Ramp = [
    [24, 42, 28],
    [58, 82, 42],
    [122, 142, 66],
  ],
  SEDGE: Ramp = [
    [60, 62, 26],
    [140, 138, 54],
    [212, 200, 98],
  ],
  RUST: Ramp = [
    [52, 42, 24],
    [112, 86, 40],
    [164, 130, 62],
  ],
  GOLD: Ramp = [
    [66, 56, 28],
    [140, 114, 50],
    [200, 170, 88],
  ],
  FELT: Ramp = [
    [68, 82, 34],
    [102, 114, 48],
    [146, 154, 66],
  ],
  FELT_RUST: Ramp = [
    [68, 68, 34],
    [98, 97, 46],
    [130, 122, 58],
  ],
  FELT_DIM: Ramp = [
    [50, 70, 34],
    [82, 102, 46],
    [118, 136, 60],
  ],
  STRAW: Ramp = [
    [76, 62, 36],
    [158, 128, 66],
    [214, 186, 112],
  ],
  WEED: Ramp = [
    [62, 82, 32],
    [92, 118, 46],
    [130, 154, 62],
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
  SNOW: Ramp = [
    [168, 182, 196],
    [212, 218, 222],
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
export function hummock(px: number, py: number) {
  // their rims bend and break: none is an oval
  const wx = px + (surfaceNoise(px / 0.62, py / 0.62, 2949) - 0.5) * 0.95,
    wy = py + (surfaceNoise(px / 0.62 + 5.3, py / 0.62 - 2.7, 2951) - 0.5) * 0.95;
  const gx = Math.floor(wx / HUMP),
    gy = Math.floor(wy / HUMP);
  let up = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const cx = gx + dx,
        cy = gy + dy;
      // where one is missing the water lies wider
      if (hash2(cx, cy, 2939) < 0.14) continue;
      const r = 0.36 + 0.3 * hash2(cx, cy, 2937),
        a = wx / HUMP - cx - 0.12 - 0.76 * hash2(cx, cy, 2931),
        b = wy / HUMP - cy - 0.12 - 0.76 * hash2(cx, cy, 2933);
      if (a * a + b * b >= r * r) continue;
      // longer one way than the other, each its own way
      const t = hash2(cx, cy, 2935) * 3.14,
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
export const low = (s: Lie) => Math.min(0.64, 0.72 - s.big * 0.22 - s.mid * 0.62 - s.small * 0.34);
/** How deep the water is at a point, tiles of land left out: above 0 it is open. */
export const depth = (s: Lie, wx: number, wy: number) => low(s) - hummock(wx, wy) * 1.3;

/** How deep the pool under a thing of the marsh is, `well` (0 to 1) of the way into it. */
export const wellDepth = (well: number, wx: number, wy: number) =>
  well <= 0 ? -1 : well * 1.2 - 0.45 + (surfaceNoise(wx / 0.5, wy / 0.5, 2953) - 0.5) * 0.45;

/** The most real water there may be near the marsh's own, and how unevenly its bank runs. */
const SHORE = 0.3,
  WANDER = 0.34;
/**
 * What the rules ask again and again of one point of the painter's lattice, worked out once: how far up a
 * hummock it lies, and the noise in its bank by a shore, in its border and in the broad light.
 */
const SIDE = 128,
  at = new Float64Array(SIDE * SIDE * 2).fill(NaN),
  facts = new Float64Array(SIDE * SIDE * 4);
function factsOf({ wx, wy }: Spot) {
  const k = (Math.round(wy * 6) & (SIDE - 1)) * SIDE + (Math.round(wx * 6) & (SIDE - 1)),
    f = k * 4;
  if (at[k * 2] === wx && at[k * 2 + 1] === wy) return f;
  at[k * 2] = wx;
  at[k * 2 + 1] = wy;
  facts[f] = hummock(wx, wy);
  facts[f + 1] = surfaceNoise(wx / 0.7, wy / 0.7, 2943);
  facts[f + 2] = surfaceNoise(wx / 0.8, wy / 0.8, 2945);
  facts[f + 3] = surfaceNoise(wx / 5, wy / 5, 2947);
  return f;
}
const hump = (s: Spot) => facts[factsOf(s)];

/**
 * The water in the ground's own rules: none by real water and none on the edge of a level. `strip`
 * is how much farther than the water its mud reaches toward those.
 */
const open = (s: Spot, more: number, strip = 0) => {
  const border = s.marsh + s.well * 0.5 - 0.42 + strip;
  // well outside the marsh nothing more is asked
  if (border < -0.6) return border * 4;
  const f = factsOf(s);
  return Math.min(
    (Math.max(low(s) - facts[f] * 1.3, wellDepth(s.well, s.wx, s.wy)) + more) * 2,
    // a tree of the wood stands on its own ground
    (0.42 - s.grove + strip) * 4,
    (s.calm - 0.72 + strip) * 5,
    (SHORE + s.well * 0.3 - s.shore - WANDER * facts[f + 1] + strip) * 4,
    (border + (facts[f + 2] - 0.5) * 0.3) * 4,
  );
};
/** Where a raft of duckweed floats. */
const raft = (s: Spot) => s.mid * 0.8 - s.small * 0.7;
/** The broad light: 1 in a wide stretch that lies to the sun, -1 in one of calm shade, some five tiles each. */
const sunny = (s: Spot) =>
  Math.max(-1, Math.min(1, (facts[factsOf(s) + 3] - 0.52) * 3.4 + s.mid * 0.3));
const inside = (t: number) => Math.max(0, Math.min(1, t));

/** What the bank between two levels wears: thick moss, so that the step shows. */
const bank: StrokeUse = {
  shape: 'cushion',
  share: (s) => 0.3 * s.slope,
  ramp: MOSS,
  size: [0.5, 0.8],
};

/** 1 along the edge of the water, 0 a little way off it: where the kinds of plants grow into each other. */
const margin = (s: Spot, more: number) => inside(1 - Math.abs(open(s, more)) * 1.6);

function bare(season: 'spring' | 'summer' | 'autumn'): readonly Layer[] {
  const autumn = season === 'autumn',
    spring = season === 'spring',
    more = FULL[season],
    grass = autumn ? GOLD : spring ? STRAW : SEDGE,
    /** what leans over the water from the bank: moss, and blades in it */
    fringe: readonly StrokeUse[] = [
      { shape: 'cushion', share: (s) => 0.2 * margin(s, more), ramp: DEEP, size: [0.45, 0.85] },
      { shape: 'sward', share: (s) => 0.3 * margin(s, more), ramp: MOSS, size: [0.8, 1.3] },
    ];
  return [
    {
      // bog moss, quiet: the plain ground between what shows
      surface: Material.Swamp,
      tone: autumn ? [94, 95, 46] : [84, 94, 43],
      grain: 0.45,
      body: [
        bank,
        ...fringe,
        { shape: 'sward', share: 0.1, ramp: autumn ? GOLD : MOSS, size: [0.8, 1.2], gather: 2.8 },
        { shape: 'mossy', share: 0.62, ramp: autumn ? FELT_RUST : FELT, size: [0.8, 1.2] },
      ],
      finds: [
        {
          shape: 'cushion',
          share: 0.26,
          ramp: autumn ? FELT_RUST : MOSS,
          size: [0.6, 1.5],
          gather: 2.7,
        },
        { shape: 'twig', share: 0.03, ramp: WOOD },
      ],
    },
    {
      // sedge where a wide rise lies to the sun: gold in its heart, green toward its rim
      surface: Material.Grass,
      tone: autumn ? [122, 102, 48] : spring ? [130, 122, 60] : [122, 128, 54],
      grain: 0.45,
      blades: 0.6,
      rim: 0.3,
      fray: 0.8,
      lies: (s) => sunny(s) * 1.6 + s.small * 0.3 - 0.36 - s.slope * 0.4,
      body: [
        bank,
        {
          shape: 'sward',
          share: (s) => 0.55 * inside(sunny(s) * 1.8 - 0.7 + s.small * 0.5),
          ramp: grass,
          size: [0.8, 1.4],
        },
        ...fringe,
        { shape: 'sward', share: 0.2, ramp: autumn ? GOLD : MOSS, size: [0.8, 1.2] },
        { shape: 'mossy', share: 0.32, ramp: autumn ? FELT_RUST : FELT, size: [0.8, 1.2] },
      ],
      finds: [
        {
          shape: 'tuft',
          share: (s) => 0.75 * inside(sunny(s) * 2.2 - 1.05 + s.small * 0.5),
          ramp: grass,
          size: [0.9, 1.5],
        },
        { shape: 'cushion', share: 0.26, ramp: MOSS, size: [0.7, 1.5], gather: 2.4 },
      ],
    },
    {
      // moss among the pools, grown into broad quiet masses, a little sedge in one place or another
      surface: Material.Swamp,
      tone: autumn ? [88, 92, 46] : [76, 94, 44],
      grain: 0.35,
      rim: 0.3,
      fray: 0.8,
      lies: (s) => 0.7 - Math.max(0, sunny(s) + 0.2) * 2.6,
      body: [
        ...fringe,
        { shape: 'mossy', share: 0.62, ramp: autumn ? FELT_RUST : FELT_DIM, size: [0.8, 1.2] },
      ],
      finds: [
        {
          shape: 'cushion',
          share: 0.34,
          ramp: autumn ? RUST : DEEP,
          size: [0.6, 1.6],
          gather: 2.4,
        },
        { shape: 'tuft', share: 0.2, ramp: autumn ? GOLD : MOSS, size: [0.8, 1.4], gather: 3.2 },
      ],
    },
    {
      // the wet foot of it all, wider toward a shore: peat under moss and tufts
      surface: Material.Bank,
      tone: [56, 62, 36],
      grain: 0.35,
      rim: -0.12,
      fray: 0.7,
      lies: (s) => open(s, more + 0.09, 0.16),
      body: [
        { shape: 'cushion', share: 0.22, ramp: DEEP, size: [0.4, 0.9] },
        { shape: 'sward', share: 0.34, ramp: DEEP, size: [0.8, 1.3] },
        { shape: 'mossy', share: 0.24, ramp: FELT_DIM, size: [0.8, 1.1] },
      ],
      finds: [
        { shape: 'tuft', share: 0.2, ramp: autumn ? GOLD : MOSS, size: [0.7, 1.2], gather: 1.9 },
        { shape: 'twig', share: 0.05, ramp: WOOD, size: [0.8, 1.2] },
      ],
    },
    {
      // the water
      surface: Material.River,
      tone: [34, 52, 46],
      deep: [17, 38, 42],
      mirror: autumn ? [104, 88, 46] : [78, 98, 50],
      grain: 0.2,
      rim: -0.5,
      fray: 0.45,
      lies: (s) => open(s, more),
      body: [
        { shape: 'sward', share: (s) => 0.16 * margin(s, more), ramp: DEEP, size: [0.8, 1.3] },
        { shape: 'sheen', share: 0.15, ramp: SKY, size: [0.5, 1.3], gather: 2.4 },
      ],
      finds: [
        { shape: 'pads', share: spring ? 0.06 : 0.16, ramp: PADS, size: [0.8, 1.2], gather: 2.4 },
      ],
    },
    {
      // duckweed closed over it: the leaves alone, so that it has no edge but theirs
      surface: Material.River,
      tone: autumn ? [46, 50, 34] : [40, 60, 38],
      grain: 0.2,
      rim: 0,
      fray: 0.8,
      lies: (s) =>
        Math.min(open(s, more) - 0.3, raft(s) * 1.5 - (spring ? 0.7 : autumn ? 0.66 : 0.58)) -
        s.well * 0.8,
      body: [{ shape: 'duckweed', share: 0.95, ramp: autumn ? WEED_OLD : WEED, size: [0.75, 1.3] }],
      finds: [{ shape: 'pads', share: 0.1, ramp: PADS, size: [0.8, 1.1], gather: 3 }],
    },
  ];
}

/** Under snow: white hummocks, straw standing out of them, and black ice between. */
const WHITE: readonly Layer[] = [
  {
    surface: Material.Snow,
    tone: [213, 218, 221],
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
    lies: (s) => hump(s) * 1.2 + s.small * 0.5 + s.form * 0.4 - 1.05,
    body: [
      { shape: 'sward', share: 0.32, ramp: STRAW, size: [0.8, 1.2] },
      { shape: 'moss', share: 0.2, ramp: SNOW, size: [0.7, 1.1], gather: 1.2 },
    ],
    finds: [{ shape: 'tuft', share: 0.4, ramp: STRAW, size: [0.9, 1.3], gather: 1.5 }],
  },
  {
    // the blue foot of a drift by the ice
    surface: Material.Snow,
    tone: [182, 194, 204],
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
const raise = (s: Spot) => hump(s) * 0.8 * s.calm;
/** The rises lie to the sun, the pools' country in one calm shade. */
const broad = (s: Spot) => sunny(s) * 1.05 * s.calm;

export const swamp: LandBook = (season) =>
  season === 'winter'
    ? { layers: WHITE, light: 0.5, raise, shade: 0.7, edge: 'drifts', snow: true }
    : { layers: bare(season), light: 1.5, raise, sun: broad, edge: 'crumbs', shade: 0.8 };
