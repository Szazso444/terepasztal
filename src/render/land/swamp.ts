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
defineStroke('marsh sheen', [13, 4, 13, 4], (pen, roll, s) => {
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
defineStroke('marsh hassock', [12, 13, 12, 6], (pen, roll, s) => {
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
defineStroke('marsh cushion', [16, 15, 17, 8], (pen, roll, s) => {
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
      Math.max(0, v - 0.14),
      Math.min(1, v + 0.12),
    );
  }
});

/** What hangs over the water from a bank: a dark wet foot, and blades that bend down across it. */
defineStroke('overhang', [11, 7, 12, 8], (pen, roll, s) => {
  pen.shade(0.6 * s, 2.6 * s, 9.5 * s, 3.4 * s, 0.85);
  for (let i = 0; i < 22; i++) {
    const f = roll() - 0.5,
      x = f * 13,
      y = (roll() - 0.5) * 2,
      down = i % 3 > 0,
      // the middle of a blade that bends over, and its tip
      mx = x + f * 4 + (roll() - 0.5) * 2,
      my = y - 1.6 - 1.8 * roll(),
      v = 0.2 + 0.4 * roll();
    pen.blade(x * s, y * s, mx * s, my * s, 1.5 * s, v * 0.6, v);
    if (down)
      pen.blade(
        mx * s,
        my * s,
        (mx + f * 5 + (roll() - 0.5) * 2) * s,
        (y + 1.6 + 3 * roll()) * s,
        1.3 * s,
        v,
        v * 0.5,
      );
  }
});
/** A great tussock of sedge: a fan of long blades, its left lit and its right in its own shade. */
defineStroke('plume', [14, 17, 14, 4], (pen, roll, s) => {
  pen.shade(1.5 * s, 0.6 * s, 9 * s, 2.8 * s, 0.8);
  for (let i = 0; i < 40; i++) {
    const back = i / 40,
      f = roll() - 0.5,
      high = (13.5 - 6.5 * back) * (0.7 + 0.35 * roll()) * (1 - Math.abs(f) * 0.8),
      y = -1.6 + 2.6 * back,
      v = Math.max(0.12, Math.min(1, 0.62 - 0.75 * f + 0.2 * (roll() - 0.5)));
    pen.blade(f * 8 * s, y * s, f * 25 * s, (y - high) * s, 1.6 * s, v * 0.25, v);
  }
});

/** Tall sedge standing close: slender blades from one foot, none of them alone, the left ones lighter. */
defineStroke('sedges', [9, 9, 9, 3], (pen, roll, s) => {
  pen.shade(0.6 * s, 0.7 * s, 6.4 * s, 2 * s, 0.5);
  for (let i = 0; i < 15; i++) {
    const back = i / 15,
      f = (roll() + roll() - 1) * 0.9,
      x = f * 5.5,
      y = (back - 0.5) * 2.6,
      high = (3.4 + 2.6 * roll()) * (1 - Math.abs(f) * 0.45);
    pen.blade(
      x * s,
      y * s,
      (x * 1.35 + (roll() - 0.55) * 1.8) * s,
      (y - high) * s,
      1.35 * s,
      0.16 + 0.16 * roll(),
      Math.min(1, 0.76 - 0.22 * f + 0.22 * roll()),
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
  /** the marsh's shade in autumn: olive going brown */
  DUN: Ramp = [
    [44, 50, 28],
    [84, 88, 44],
    [136, 130, 64],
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
  /** a calm floor of moss in the sun */
  SUNNY: Ramp = [
    [100, 108, 42],
    [142, 144, 58],
    [186, 184, 84],
  ],
  /** sedge turned to the light, its crest, and the side away from it */
  CREST: Ramp = [
    [92, 98, 38],
    [156, 156, 60],
    [216, 208, 104],
  ],
  FLANK: Ramp = [
    [74, 88, 34],
    [120, 132, 50],
    [172, 174, 74],
  ],
  LEE: Ramp = [
    [30, 50, 28],
    [62, 86, 40],
    [102, 124, 56],
  ],
  /** what hangs over the water: sedge with the wet dark of a bank under it */
  HANG: Ramp = [
    [26, 36, 24],
    [124, 136, 50],
    [180, 182, 78],
  ],
  HANG_DRY: Ramp = [
    [36, 34, 22],
    [132, 110, 48],
    [196, 168, 88],
  ],
  /** grass tops in the shade, cool as the sky over them */
  COOL: Ramp = [
    [30, 50, 38],
    [66, 94, 56],
    [128, 154, 102],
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
/** Tiles to a square of the marsh that holds one great mass of sedge. */
const MASS = 2.7;
const mass = { up: 0, side: 0 };
/**
 * How far up a mass of sedge world point (wx, wy) lies, 0 to 1, and which side of it that is: 1 the side
 * toward the light, on the upper left of the screen, -1 the one away from it.
 */
function massAt(px: number, py: number) {
  const wx = px + (surfaceNoise(px / 0.9, py / 0.9, 2957) - 0.5) * 1.1,
    wy = py + (surfaceNoise(px / 0.9 + 3.3, py / 0.9 - 6.1, 2959) - 0.5) * 1.1,
    gx = Math.floor(wx / MASS),
    gy = Math.floor(wy / MASS);
  mass.up = mass.side = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const cx = gx + dx,
        cy = gy + dy;
      if (hash2(cx, cy, 2961) < 0.32) continue;
      const r = MASS * (0.34 + 0.2 * hash2(cx, cy, 2967)),
        a = (wx - (cx + 0.25 + 0.5 * hash2(cx, cy, 2965)) * MASS) / r,
        b = (wy - (cy + 0.25 + 0.5 * hash2(cx, cy, 2969)) * MASS) / r,
        // longer across the screen than up it
        u = a - b,
        v = a + b,
        d = u * u * 0.32 + v * v * 0.62;
      if (d >= 1 || 1 - d <= mass.up) continue;
      mass.up = 1 - d;
      mass.side = Math.max(-1, Math.min(1, -0.75 * v - 0.4 * u));
    }
  return mass;
}
/**
 * What the rules ask again and again of one point of the painter's lattice, worked out once: how far up a
 * hummock it lies, and the noise in its bank by a shore, in its border and in the broad light.
 */
const SIDE = 128,
  FACTS = 6,
  at = new Float64Array(SIDE * SIDE * 2).fill(NaN),
  facts = new Float64Array(SIDE * SIDE * FACTS);
function factsOf({ wx, wy }: Spot) {
  const k = (Math.round(wy * 6) & (SIDE - 1)) * SIDE + (Math.round(wx * 6) & (SIDE - 1)),
    f = k * FACTS;
  if (at[k * 2] === wx && at[k * 2 + 1] === wy) return f;
  at[k * 2] = wx;
  at[k * 2 + 1] = wy;
  facts[f] = hummock(wx, wy);
  facts[f + 1] = surfaceNoise(wx / 0.7, wy / 0.7, 2943);
  facts[f + 2] = surfaceNoise(wx / 0.8, wy / 0.8, 2945);
  facts[f + 3] = surfaceNoise(wx / 5, wy / 5, 2947);
  const { up, side } = massAt(wx, wy);
  facts[f + 4] = up;
  facts[f + 5] = side;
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
    // a tree of the wood stands on its own ground, and a pool beside a beach would be a stain on it
    (0.24 - s.sand + strip) * 5,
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
  Math.max(-1, Math.min(1, (facts[factsOf(s) + 3] - 0.52) * 4.6 + s.mid * 0.3)) *
  // even light where the next country begins
  Math.max(0, Math.min(1, s.marsh * 2.6 - 0.4));
/** A mass of sedge: how far up it, and how much that side is turned to the light, -1 to 1. */
const heap = (s: Spot) => facts[factsOf(s) + 4],
  facing = (s: Spot) => facts[factsOf(s) + 5];
/** Whether world tile (wx, wy) lies in one of the wide sunlit stretches: above 0. */
export const sunlit = (s: { wx: number; wy: number; mid: number }) =>
  (surfaceNoise(s.wx / 5, s.wy / 5, 2947) - 0.52) * 4.6 + s.mid * 0.3;
const inside = (t: number) => Math.max(0, Math.min(1, t));

/** What the bank between two levels wears: thick moss, so that the step shows. */
const bank: StrokeUse = {
  shape: 'marsh cushion',
  share: (s) => 0.3 * s.slope,
  ramp: MOSS,
  size: [0.5, 0.8],
};

/** 1 along the edge of the water, 0 a little way off it: where the kinds of plants grow into each other. */
const margin = (s: Spot, more: number) => inside(1 - Math.abs(open(s, more)) * 1.6);

/** 1 along the line where the land ends on its wet foot, 0 a little way off it. */
const skirt = (s: Spot, more: number) => inside(1 - Math.abs(open(s, more + 0.4)) * 1.1);
/** 1 in the calm shade, 0 in the sun. */
const dim = (s: Spot) => inside(-sunny(s) * 2);

function bare(season: 'spring' | 'summer' | 'autumn'): readonly Layer[] {
  const autumn = season === 'autumn',
    spring = season === 'spring',
    more = FULL[season],
    grass = autumn ? GOLD : spring ? STRAW : SEDGE,
    /** what leans over the water from the bank: moss, and blades in it */
    fringe: readonly StrokeUse[] = [
      {
        shape: 'marsh cushion',
        share: (s) => 0.2 * margin(s, more),
        ramp: DEEP,
        size: [0.45, 0.85],
      },
      { shape: 'sward', share: (s) => 0.3 * margin(s, more), ramp: MOSS, size: [0.8, 1.3] },
      {
        shape: 'overhang',
        share: (s) => 0.55 * skirt(s, more) * inside(sunny(s) * 2 + 0.4),
        ramp: autumn ? HANG_DRY : HANG,
        size: [0.6, 1],
      },
    ];
  /** where a mass of sedge stands: on dry ground, off the edge of a level */
  const stands = (s: Spot) =>
    Math.min(heap(s) * 2.2 - 0.6, -open(s, more) * 1.2 - 0.1, s.calm * 2 - 1, (0.2 - s.sand) * 5);
  return [
    {
      // bog moss, quiet: the plain ground between what shows
      surface: Material.Swamp,
      tone: autumn ? [96, 94, 44] : [80, 94, 42],
      grain: 0.35,
      body: [
        bank,
        ...fringe,
        { shape: 'mossy', share: 0.4, ramp: autumn ? FELT_RUST : FELT, size: [0.8, 1.2] },
      ],
      finds: [
        {
          shape: 'marsh cushion',
          share: 0.16,
          ramp: autumn ? DUN : MOSS,
          size: [0.7, 1.4],
          gather: 2.7,
        },
        { shape: 'twig', share: 0.03, ramp: WOOD },
      ],
    },
    {
      // the same in the sun: a calm bright floor
      surface: Material.Grass,
      tone: autumn ? [144, 120, 56] : spring ? [144, 138, 68] : [138, 142, 58],
      grain: 0.35,
      blades: 0.35,
      rim: 0,
      fray: 1.2,
      lies: (s) => sunny(s) * 1.5 - 0.15 - s.slope * 0.4,
      body: [
        bank,
        ...fringe,
        { shape: 'mossy', share: 0.45, ramp: autumn ? GOLD : SUNNY, size: [0.8, 1.2] },
      ],
      finds: [
        {
          shape: 'marsh cushion',
          share: 0.07,
          ramp: autumn ? GOLD : FLANK,
          size: [0.7, 1.2],
          gather: 2.6,
        },
      ],
    },
    {
      // moss among the pools, one broad shade
      surface: Material.Swamp,
      tone: autumn ? [74, 80, 40] : [54, 74, 38],
      grain: 0.3,
      rim: 0,
      fray: 1.2,
      lies: (s) => -sunny(s) * 1.5 - 0.1,
      body: [
        ...fringe,
        { shape: 'mossy', share: 0.36, ramp: autumn ? DUN : DEEP, size: [0.8, 1.2] },
        // rises of taller grass in it, their tops cool
        { shape: 'sedges', share: 0.2, ramp: autumn ? DUN : COOL, size: [0.8, 1.3], gather: 1.9 },
      ],
      finds: [
        {
          shape: 'marsh cushion',
          share: 0.24,
          ramp: autumn ? DUN : DEEP,
          size: [0.6, 1.6],
          gather: 2.4,
        },
        { shape: 'plume', share: 0.16, ramp: autumn ? DUN : COOL, size: [0.5, 0.95], gather: 2.1 },
      ],
    },
    {
      // a great mass of sedge, dark on the side away from the light
      surface: Material.Swamp,
      tone: autumn ? [72, 76, 38] : [62, 82, 38],
      grain: 0.3,
      rim: 0.3,
      fray: 1.1,
      lies: stands,
      body: [{ shape: 'sedges', share: 0.8, ramp: autumn ? DUN : LEE, size: [1, 1.6] }],
      finds: [
        { shape: 'plume', share: 0.3, ramp: autumn ? DUN : LEE, size: [0.7, 1] },
        { shape: 'tuft', share: 0.28, ramp: autumn ? DUN : COOL, size: [0.7, 1.6] },
      ],
    },
    {
      // and bright on the side toward it, brightest along its crest
      surface: Material.Grass,
      tone: autumn ? [140, 112, 50] : spring ? [142, 134, 66] : [128, 130, 50],
      grain: 0.35,
      blades: 0.7,
      rim: 0,
      fray: 1.1,
      lies: (s) => Math.min(stands(s), facing(s) * 1.4 + 0.22),
      body: [
        {
          shape: 'sedges',
          share: (s) => 0.75 * inside(sunny(s) * 1.4 + 0.1) * inside(facing(s) * 2.6 - 0.9),
          ramp: autumn ? GOLD : spring ? STRAW : CREST,
          size: [1, 1.6],
        },
        { shape: 'sedges', share: 0.9, ramp: autumn ? GOLD : FLANK, size: [0.9, 1.5] },
      ],
      finds: [
        {
          shape: 'plume',
          share: (s) => 0.6 * inside(sunny(s) * 1.6) * inside(facing(s) * 2.6 - 0.9),
          ramp: grass === SEDGE ? CREST : grass,
          size: [0.7, 1.15],
        },
        { shape: 'tuft', share: 0.24, ramp: autumn ? GOLD : FLANK, size: [0.7, 1.7] },
      ],
    },
    {
      // the wet foot of it all, wider toward a shore: peat under moss and tufts
      surface: Material.Bank,
      tone: [40, 43, 27],
      grain: 0.5,
      rim: -0.2,
      fray: 1.4,
      // none by a beach, where it would only dirty the sand
      lies: (s) => Math.min(open(s, more + 0.4, 0.16), (0.2 - s.sand) * 5),
      body: [
        {
          shape: 'overhang',
          share: (s) => 0.48 * inside(sunny(s) * 2),
          ramp: autumn ? HANG_DRY : HANG,
          size: [0.7, 1.2],
        },
        {
          shape: 'overhang',
          share: (s) => 0.26 * dim(s),
          ramp: autumn ? DUN : COOL,
          size: [0.6, 1.1],
        },
        { shape: 'overhang', share: 0.24, ramp: autumn ? DUN : MOSS, size: [0.7, 1.2] },
        { shape: 'marsh cushion', share: 0.1, ramp: DEEP, size: [0.4, 0.8] },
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
      fray: 2.4,
      lies: (s) => open(s, more),
      body: [
        { shape: 'sward', share: (s) => 0.16 * margin(s, more), ramp: DEEP, size: [0.8, 1.3] },
        { shape: 'marsh sheen', share: 0.15, ramp: SKY, size: [0.5, 1.3], gather: 2.4 },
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

/** Where the ice shows, `more` of its bank with it: snow has blown over its edge in tongues, so none is straight. */
const frozen = (s: Spot, more: number) =>
  open(s, FULL.winter + more) -
  1.5 * Math.max(0, surfaceNoise(s.wx / 0.55, s.wy / 0.4, 2971) - 0.45);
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
    finds: [{ shape: 'tuft', share: 0.2, ramp: STRAW, size: [0.4, 1.6], gather: 3.1 }],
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
    finds: [{ shape: 'tuft', share: 0.36, ramp: STRAW, size: [0.5, 1.7], gather: 2.3 }],
  },
  {
    // the blue foot of a drift by the ice
    surface: Material.Snow,
    tone: [182, 194, 204],
    grain: 0.5,
    rim: -0.4,
    lies: (s) => frozen(s, 0.16),
    body: [{ shape: 'stalks', share: 0.12, ramp: STRAW, size: [0.7, 1], gather: 1.3 }],
  },
  {
    surface: Material.Ice,
    tone: [104, 128, 138],
    deep: [58, 80, 90],
    grain: 0.5,
    rim: -0.7,
    fray: 1.6,
    lies: (s) => frozen(s, 0),
    body: [
      { shape: 'marsh sheen', share: 0.24, ramp: ICE, size: [0.7, 1.3], gather: 1.2 },
      { shape: 'duckweed', share: 0.05, ramp: SNOW, size: [0.7, 1.1], gather: 1.7 },
    ],
    finds: [{ shape: 'marsh hassock', share: 0.18, ramp: STRAW, size: [0.6, 1] }],
  },
];

/** The hummocks in the light. */
const raise = (s: Spot) =>
  (hump(s) * 0.25 + heap(s) * 0.8) *
  s.calm *
  // down to nothing where another country begins, which has no such rise: a cliff of light would show
  inside(1.6 - s.sand * 8) *
  inside(s.marsh * 3 - 0.8);
/** The rises lie to the sun, the pools' country in one calm shade. */
const broad = (s: Spot) => sunny(s) * 0.8 * s.calm * inside(1.6 - s.sand * 5);

export const swamp: LandBook = (season) =>
  season === 'winter'
    ? { layers: WHITE, light: 0.5, raise, shade: 0.7, edge: 'drifts', snow: true }
    : { layers: bare(season), light: 1.7, raise, sun: broad, edge: 'crumbs', shade: 0.8 };
