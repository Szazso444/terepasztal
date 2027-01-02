/**
 * The grassland's ground: lush grass in the hollows, straw on the rises, belts of tall seeding grass
 * that follow the form between them, flower meadows of one colour each, mown and grazed parcels, and
 * the paths of animals. Where the last four lie stands in meadows.ts.
 */
import { Material } from '../landscapeModel';
import type { LandBook, Spot, StrokeUse } from './ground';
import { surfaceNoise } from '../terrainMaterials';
import { bloomAt, dryFar, hedgedOf, hoovesAt, laneAt, parcelAt, pathAt, tallAt } from './meadows';
import { defineStroke, type Ramp, type RGB } from './strokes';

/** Tall grass gone to seed: a stand of long blades with pale heads, bent a little to the right. */
defineStroke('seeding', [9, 17, 12, 3], (pen, roll, s) => {
  pen.shade(0.6 * s, 0.4 * s, 7 * s, 2 * s, 0.75);
  for (let i = 0; i < 13; i++) {
    const back = i / 13,
      x = (roll() - 0.5) * 12 * s,
      y = (back - 0.55) * 4 * s,
      high = (8 + roll() * 6) * s,
      lean = (1.2 + roll() * 3) * s;
    pen.blade(x, y, x + lean, y - high, 1.35 * s, 0.05, 0.6 + 0.4 * roll());
    if (roll() < 0.62) pen.oval(x + lean, y - high, 0.75 * s, 1.8 * s, 0.8, 0.5, 0.35, 1, 1);
  }
});
/** A clump in flower: heads of two sizes on stems, a dark eye in each, over leaves and bare stalks. */
defineStroke('bloom', [9, 11, 9, 3], (pen, roll, s) => {
  pen.shade(0.4 * s, 0.6 * s, 6.4 * s, 2 * s, 0.55);
  for (let i = 0; i < 9; i++) {
    const x = (roll() - 0.5) * 12 * s,
      y = (roll() - 0.4) * 2.4 * s;
    pen.blade(x, y, x + (roll() - 0.5) * 3 * s, y - (2 + roll() * 2.6) * s, 1.4 * s, 0.05, 0.75);
  }
  for (let i = 0; i < 8; i++) {
    const x = (roll() - 0.5) * 12.5 * s,
      y = ((i / 7 - 0.7) * 4.2 + 1) * s,
      high = (2.6 + roll() * 3) * s,
      r = (0.95 + roll() * 0.65) * s,
      to = x + (roll() - 0.4) * 1.4 * s;
    pen.blade(x, y, to, y - high, 0.8 * s, 0.1, 0.45);
    pen.oval(to + 0.25 * s, y - high + 0.45 * s, r, r * 0.72, 0.1, 0, 0, 0, 0.8);
    pen.oval(to, y - high, r, r * 0.78, 0.62 + 0.3 * roll(), 0.6, 0, 1, 1);
    pen.oval(to + 0.1 * s, y - high + 0.05 * s, r * 0.34, r * 0.26, 0, 0, 0, 0.35, 1);
  }
});
/** A few daisies: leaves close to the ground, thin stems, pale heads. */
defineStroke('daisies', [9, 10, 9, 3], (pen, roll, s) => {
  pen.shade(0.4 * s, 0.6 * s, 5.4 * s, 1.7 * s, 0.5);
  for (let i = 0; i < 9; i++) {
    const x = (roll() - 0.5) * 10 * s;
    pen.blade(x, 0.8 * s, x + (roll() - 0.5) * 4 * s, -(1.4 + roll() * 2) * s, 1.5 * s, 0.1, 0.7);
  }
  for (let i = 0; i < 5; i++) {
    const x = (roll() - 0.5) * 10 * s,
      y = (i / 4 - 0.5) * 2.6 * s,
      high = (3.4 + roll() * 3) * s,
      to = x + (roll() - 0.4) * 1.8 * s,
      r = (0.7 + roll() * 0.4) * s;
    pen.blade(x, y, to, y - high, 0.85 * s, 0, 0.35);
    pen.oval(to, y - high, r, r * 0.7, 0.72, 0.5, 0, 1, 1);
    pen.oval(to, y - high, r * 0.3, r * 0.22, 0.1, 0, 0, 0.3, 1);
  }
});
/** Spires of flowers: sage, lupin. */
defineStroke('spires', [9, 11, 9, 3], (pen, roll, s) => {
  pen.shade(0.4 * s, 0.6 * s, 6.4 * s, 2 * s, 0.55);
  for (let i = 0; i < 9; i++) {
    const x = (roll() - 0.5) * 12 * s,
      y = (i / 8 - 0.6) * 4 * s,
      high = (4 + roll() * 3.6) * s;
    pen.blade(x, y, x + 0.3 * s, y - high, 1.2 * s, 0.1, 0.5);
    pen.oval(x + 0.3 * s, y - high * 0.8, 0.85 * s, high * 0.42, 0.6, 0.55, 0.06, 1, 1);
  }
});
/** A clump of the meadow's grass: narrow blades, dark at the foot and light at the tip, each to be seen. */
defineStroke('turf', [9, 7, 9, 3], (pen, roll, s) => {
  const n = 13;
  pen.shade(0.4 * s, 0.7 * s, 5.6 * s, 1.5 * s, 0.35);
  for (let i = 0; i < n; i++) {
    const x = (roll() - 0.5) * 12 * s,
      y = (i / n - 0.5) * 3.2 * s,
      lean = x * 0.18 + (roll() - 0.55) * 1.8 * s,
      high = (2.1 + roll() * 2.5) * s * (1 - Math.abs(x) / (14 * s));
    pen.blade(x, y, x + lean, y - high, 1.25 * s, 0.06 + 0.2 * roll(), 0.76 + 0.24 * roll());
  }
});
/** A tuft of short grass, each blade to be seen: a dark foot, light tips. */
defineStroke('nibbled', [7, 7, 7, 3], (pen, roll, s) => {
  const n = 5 + Math.floor(roll() * 5),
    wide = (4 + roll() * 5) * s;
  pen.shade(0.5 * s, 0.5 * s, wide * 0.55, 1.2 * s, 0.4);
  for (let i = 0; i < n; i++) {
    const x = (roll() - 0.5) * wide,
      y = (i / n - 0.5) * 2.6 * s,
      high = (1.6 + roll() * 3) * s;
    pen.blade(
      x,
      y,
      x + (x * 0.22 + (roll() - 0.5) * 2 * s),
      y - high,
      0.95 * s,
      0.05,
      0.75 + 0.25 * roll(),
    );
  }
});
/** Grass a herd keeps short: a close lawn of thin blades, each to be seen, that leaves no wash between. */
defineStroke('lawn', [8, 5, 8, 3], (pen, roll, s) => {
  for (let i = 0; i < 15; i++) {
    const x = (roll() - 0.5) * 12 * s,
      y = (i / 15 - 0.5) * 4.4 * s,
      high = (1.5 + roll() * 1.5) * s;
    pen.blade(
      x,
      y,
      x + (roll() - 0.45) * 1.8 * s,
      y - high,
      0.85 * s,
      0.12 * roll(),
      0.6 + 0.4 * roll(),
    );
  }
});
/** A clod or the print of a hoof in bare earth: a dark hollow with a lit lip. */
defineStroke('clod', [4, 3, 4, 3], (pen, roll, s) => {
  const r = (1 + roll() * 1.1) * s;
  pen.oval(0.2 * s, 0.3 * s, r * 1.25, r * 0.62, 0.05);
  pen.oval(-0.1 * s, -0.1 * s, r, r * 0.4, 0.75 + 0.25 * roll(), 0.5);
});
/** Mown grass lying in a row. */
defineStroke('hay', [9, 5, 9, 3], (pen, roll, s) => {
  pen.shade(0.5 * s, 0.9 * s, 7 * s, 1.8 * s, 0.5);
  for (let i = 0; i < 12; i++) {
    const x = (roll() - 0.5) * 12 * s,
      y = (roll() - 0.6) * 3.6 * s,
      a = (roll() - 0.5) * 1.5;
    pen.blade(
      ...([x, y, x + Math.cos(a) * 4.6 * s, y + Math.sin(a) * 2.2 * s] as const),
      ...([1 * s, 0.35 + 0.3 * roll(), 0.6 + 0.4 * roll()] as const),
    );
  }
});

const MEADOW: Ramp = [
    [86, 110, 42],
    [140, 152, 56],
    [190, 188, 80],
  ],
  LUSH: Ramp = [
    [36, 72, 40],
    [76, 112, 48],
    [132, 156, 68],
  ],
  STRAW: Ramp = [
    [110, 112, 42],
    [184, 174, 80],
    [226, 212, 122],
  ],
  SHORT: Ramp = [
    [96, 118, 46],
    [146, 160, 62],
    [188, 190, 86],
  ],
  /** its lawn, in two near tones */
  LAWN: Ramp = [
    [116, 126, 42],
    [152, 156, 58],
    [186, 184, 78],
  ],
  LAWN_DRY: Ramp = [
    [138, 136, 48],
    [174, 168, 66],
    [208, 198, 92],
  ],
  /** the tufts on it, in two tones */
  NIBBLED: Ramp = [
    [76, 104, 36],
    [134, 152, 54],
    [200, 202, 94],
  ],
  NIBBLED_DRY: Ramp = [
    [112, 112, 42],
    [170, 164, 70],
    [226, 216, 124],
  ],
  /** single tufts the beasts leave: a dark root, a lit tip, so that each is seen from afar */
  STANDING: Ramp = [
    [44, 74, 30],
    [118, 142, 48],
    [222, 218, 112],
  ],
  STANDING_DRY: Ramp = [
    [82, 90, 34],
    [164, 158, 62],
    [242, 230, 142],
  ],
  CLODS: Ramp = [
    [112, 84, 48],
    [150, 118, 72],
    [206, 176, 120],
  ],
  DOCK: Ramp = [
    [34, 64, 40],
    [68, 106, 52],
    [126, 150, 72],
  ],
  COOL: Ramp = [
    [44, 64, 42],
    [84, 104, 58],
    [126, 142, 82],
  ],
  PAD: Ramp = [
    [34, 52, 38],
    [74, 100, 60],
    [124, 148, 88],
  ],
  HEATH: Ramp = [
    [26, 42, 34],
    [54, 76, 52],
    [96, 116, 78],
  ],
  HEATH_RED: Ramp = [
    [50, 34, 30],
    [104, 66, 46],
    [150, 104, 66],
  ],
  HEATHER: Ramp = [
    [38, 50, 38],
    [74, 92, 56],
    [112, 126, 78],
    [156, 104, 142],
  ],
  STONES: Ramp = [
    [86, 80, 66],
    [156, 146, 120],
    [214, 200, 168],
  ];
const heads = (bloom: RGB, green: RGB = [112, 134, 54]): Ramp => [
  [48, 78, 40],
  green,
  [172, 176, 80],
  bloom,
];
/** The flowers of a meadow by `BLOOMS` (meadows.ts): their stroke, their colour and how thick they stand. */
const FLOWERS: readonly (readonly [string, RGB, number])[] = [
  ['bloom', [232, 198, 72], 1],
  ['bloom', [224, 222, 200], 0.7],
  ['spires', [142, 112, 188], 1],
  ['bloom', [204, 84, 58], 1],
  ['bloom', [122, 142, 200], 1],
];
const TALL_GREEN: Ramp = [
    [52, 76, 34],
    [132, 142, 58],
    [198, 188, 92],
    [226, 204, 132],
  ],
  TALL_RIPE: Ramp = [
    [96, 78, 32],
    [178, 150, 66],
    [220, 194, 104],
    [234, 212, 142],
  ],
  TALL_DRY: Ramp = [
    [96, 80, 48],
    [170, 146, 92],
    [212, 190, 134],
    [226, 208, 160],
  ];

const unit = (t: number) => Math.max(0, Math.min(1, t));
/** Below 0 round the trunk of a tree, wavering, and well above it away from one. */
const uncut = (s: Spot) =>
  s.shed ? (0.42 - s.shed) * 4 + (surfaceNoise(s.wx / 0.5, s.wy / 0.5, 5457) - 0.5) * 0.9 : 9;
/** How far inside a parcel mown or grazed short the point lies, below 0 elsewhere. */
function shortAt(s: Spot) {
  const p = parcelAt(s.seed, s.wx, s.wy);
  // a herd in the open has a lawn about it
  if (!p) return hoovesAt(s.seed, s.wx, s.wy).cropped * 1.5;
  if (p.use === 'flowers') return -1;
  // the scythe goes round a tree: what stands at its foot stays
  return p.use === 'hay' ? Math.min(hedgedOf(p, s.wx, s.wy), uncut(s)) : hedgedOf(p, s.wx, s.wy);
}
/** Above 0 on the rows of a hay parcel, where the hay lies, and where a herd has cropped its pasture. */
function rowAt(s: Spot) {
  const p = parcelAt(s.seed, s.wx, s.wy);
  if (p?.use === 'pasture') return hoovesAt(s.seed, s.wx, s.wy).cropped * 1.6;
  if (!p || p.use !== 'hay') return -1;
  const in1 = hedgedOf(p, s.wx, s.wy) - 0.35;
  // a row to a tile, a little out of line
  const v = (p.along ? s.wy : s.wx) + 0.06 * Math.sin((p.along ? s.wx : s.wy) * 1.3);
  return Math.min(
    Math.min(in1, uncut(s)) * 3,
    Math.cos(v * Math.PI * 2) * 0.7 - 0.12 + (surfaceNoise(s.wx * 0.9, s.wy * 0.9, 5449) - 0.5),
  );
}
const grazed = (s: Spot) => {
  const p = parcelAt(s.seed, s.wx, s.wy);
  return p ? p.use === 'pasture' : hoovesAt(s.seed, s.wx, s.wy).cropped > -0.4;
};
/**
 * How far the edge of a broad ground strays from the form's own lines, which run straight for tiles on
 * end: bays and headlands of two sizes.
 */
const wander = (s: Spot, own: number) =>
  (surfaceNoise(s.wx / 2.1 + own, s.wy / 2.1 - own, s.seed + 5461) - 0.5) * 1.15 +
  (surfaceNoise(s.wx / 0.8 - own, s.wy / 0.8 + own, s.seed + 5463) - 0.5) * 0.6 +
  // long tongues that lie across the view, so that no edge stands upright in it
  (surfaceNoise(
    (s.wx - s.wy) / 2.3 + own,
    (s.wx + s.wy) / 0.8 + (s.wx - s.wy) / 7 - own,
    s.seed + 5465,
  ) -
    0.5) *
    1.6;
/** What bends the long edge of a broad ground once more, in bays some four tiles across. */
const broad = (s: Spot) =>
  (surfaceNoise(s.wx / 4.3 + 3.1, s.wy / 4.3 - 8.7, s.seed + 5469) - 0.5) * 2.9;
/** `much` with the wander on it, which is left out where it could change nothing. */
const strayed = (s: Spot, own: number, much: number) =>
  much < -2.2 ? -1.4 : much > 2.4 ? 1.6 : much + wander(s, own);
/**
 * How near the cold country is, 0 to 1: its share of the land about falls off within a tile, its root
 * reaches over three.
 */
const chill = (s: Spot) => (s.cold < 0.004 ? 0 : Math.sqrt(s.cold));
/** The same of sand. */
const dry = (s: Spot) => (s.sand < 0.004 ? 0 : Math.sqrt(s.sand));
/** Where the cold country is near: `steep` times that less `from`, strayed; nowhere without it. */
const nearCold = (s: Spot, steep: number, from: number, strayed: number) => {
  const c = chill(s);
  return c
    ? c * steep -
        from +
        (strayed + (surfaceNoise(s.wx / 3.4, s.wy / 3.4, s.seed + 5467) - 0.5) * 4.6) *
          Math.min(1, c * 3)
    : -1.5;
};
/** What grows only on open, level grassland: how much of the point is that, below 0 where it is not. */
const open = (s: Spot) => Math.min(s.grass * 4 - 2.4, s.calm * 3 - 1.2, 1);

export const plains: LandBook = (season) => {
  const spring = season === 'spring',
    summer = season === 'summer',
    autumn = season === 'autumn',
    // how much of a flower meadow is in flower
    flower = spring ? 0.52 : summer ? 0.6 : autumn ? 0.12 : 0,
    stray = spring ? 0.2 : summer ? 0.12 : 0,
    tall = spring ? TALL_GREEN : summer ? TALL_GREEN : autumn ? TALL_RIPE : TALL_DRY,
    // drifts with green between, close in the heart; two tones and three sizes of each
    drift = (s: Spot) =>
      (surfaceNoise(s.wx / 2.1 + s.wy / 6, s.wy / 1.1, 5441) - 0.5) * 2.7 +
      (surfaceNoise(s.wx / 0.7, s.wy / 0.7, 5443) - 0.5) * 0.9,
    bloom = FLOWERS.flatMap(([shape, colour, thick], kind): StrokeUse[] =>
      [0.62, 0.38].map((part, tone) => ({
        shape,
        share: (s) => {
          const at = bloomAt(s.seed, s.wx, s.wy);
          // through the gaps of a crown flowers were specks on its leaves
          if (at.bloom !== kind || s.hid) return 0;
          return part * flower * thick * unit(0.02 + at.deep * 1.25 + drift(s));
        },
        ramp: heads(tone ? (colour.map((c) => c * 0.8) as unknown as RGB) : colour),
        size: tone ? [0.6, 0.9] : [0.75, 1.25],
      })),
    ),
    // single ones run out into the grass round a meadow
    strays = FLOWERS.map(([shape, colour, thick], kind): StrokeUse => ({
      shape,
      share: (s) => {
        const at = bloomAt(s.seed, s.wx, s.wy);
        return at.bloom !== kind || at.deep < -0.7 || s.hid
          ? 0
          : 0.3 * flower * thick * unit(0.8 + at.deep * 1.4 + drift(s) * 0.7);
      },
      ramp: heads(colour),
      size: [0.6, 0.95],
    }));
  return {
    light: 2,
    edge: 'blades',
    // the yellow dies down over the last tiles before the cold country
    sinks: 0.9,
    layers: [
      {
        surface: Material.Grass,
        tone: [134, 146, 56],
        grain: 0.55,
        body: [
          ...strays,
          { shape: 'turf', share: 0.425, ramp: MEADOW, size: [0.8, 1.2], cover: 0.85 },
          { shape: 'turf', share: 0.14, ramp: LUSH, size: [0.8, 1.1], gather: 1.3, cover: 0.7 },
          { shape: 'turf', share: 0.12, ramp: STRAW, size: [0.8, 1], gather: 1.1, cover: 0.75 },
        ],
        finds: [
          { shape: 'tuft', share: 0.12, ramp: LUSH, size: [0.7, 1], gather: 3.4 },
          { shape: 'nibbled', share: 0.11, ramp: STANDING, size: [1, 1.5], gather: 1.9 },
          { shape: 'daisies', share: stray, ramp: heads([240, 236, 216]), gather: 4.5 },
        ],
      },
      {
        // straw and thin grass on the rises, and toward dry country
        surface: Material.Grass,
        tone: autumn ? [172, 156, 76] : [172, 168, 74],
        grain: 0.5,
        lies: (s) =>
          strayed(
            s,
            3.7,
            broad(s) + s.form * 1.9 + dry(s) * 4.6 - s.wood * 1.4 - chill(s) * 6 - 0.95,
          ),
        // (with a rim its edge was that of a slab)
        rim: 0,
        fray: 1.1,
        body: [
          ...strays,
          { shape: 'turf', share: 0.42, ramp: STRAW, size: [0.7, 1.05], cover: 0.85 },
          { shape: 'stalks', share: 0.08, ramp: STRAW, size: [0.6, 0.9], gather: 1.6 },
          { shape: 'turf', share: 0.08, ramp: MEADOW, size: [0.7, 1], gather: 1.2 },
        ],
        finds: [
          { shape: 'stalks', share: 0.18, ramp: STRAW, size: [0.9, 1.2], gather: 2.4 },
          { shape: 'nibbled', share: 0.16, ramp: STANDING_DRY, size: [1, 1.5], gather: 2.1 },
          { shape: 'nibbled', share: 0.08, ramp: STANDING, size: [1, 1.4], gather: 2.7 },
          { shape: 'stone', share: 0.025, ramp: STONES, size: [0.6, 1.1], gather: 4 },
        ],
      },
      {
        // deep grass where the wet gathers, beside water and under the edge of a wood
        surface: Material.Grass,
        tone: autumn ? [100, 112, 48] : [74, 110, 48],
        grain: 0.7,
        fray: 0.45,
        long: 1.4,
        lies: (s) =>
          strayed(
            s,
            9.1,
            broad(s) * -0.9 -
              s.form * 2 +
              s.water * 1.1 +
              s.marsh * 1.2 +
              s.wood * 1.3 +
              s.cold * 0.3 -
              dry(s) * 4.2 -
              0.6,
          ),
        body: [
          { shape: 'turf', share: 0.42, ramp: LUSH, size: [0.9, 1.3] },
          { shape: 'leaves', share: 0.12, ramp: DOCK, size: [0.6, 0.9], gather: 1.4 },
          { shape: 'tuft', share: 0.09, ramp: LUSH, size: [0.6, 0.85], gather: 1.7 },
        ],
        finds: [
          { shape: 'tuft', share: 0.26, ramp: LUSH, size: [0.8, 1.15], gather: 2.6 },
          { shape: 'daisies', share: stray, ramp: heads([238, 214, 92]), gather: 3.4 },
          { shape: 'leaves', share: 0.16, ramp: DOCK, size: [0.9, 1.2], gather: 2.4 },
        ],
      },
      {
        // mown or grazed short: an even, brighter green
        surface: Material.Grass,
        tone: autumn ? [150, 152, 64] : [138, 150, 60],
        grain: 0.4,
        fray: 1.4,
        rim: 0,
        // its edge wavers: only where a hedge stands is it seen as a line
        lies: (s) =>
          Math.min(
            shortAt(s) * 1.6 - 0.2 + (surfaceNoise(s.wx / 1.7, s.wy / 1.7, 5453) - 0.5) * 1.5,
            open(s),
          ),
        body: [
          {
            ...{ shape: 'nibbled', ramp: NIBBLED, size: [0.7, 1], gather: 1.7 },
            share: (s) => (grazed(s) ? 0.26 : 0),
          },
          {
            ...{ shape: 'lawn', ramp: SHORT, size: [0.8, 1.15] },
            share: (s) => (grazed(s) ? 0.5 : 0),
          },
          {
            ...{ shape: 'turf', ramp: SHORT, size: [0.55, 0.8], cover: 0.9 },
            share: (s) => (grazed(s) ? 0 : 0.5),
          },
          { shape: 'turf', share: 0.16, ramp: MEADOW, size: [0.6, 0.9], gather: 1.2, cover: 0.8 },
          { shape: 'leaves', share: 0.07, ramp: DOCK, size: [0.4, 0.6], gather: 1.6, cover: 0.7 },
        ],
        finds: [
          { shape: 'tuft', share: 0.05, ramp: LUSH, size: [0.6, 0.85], gather: 4 },
          { shape: 'nibbled', share: 0.3, ramp: STANDING, size: [1.05, 1.6], gather: 1.7 },
          { shape: 'daisies', share: stray, ramp: heads([238, 232, 214]), gather: 4.5 },
        ],
      },
      {
        // the hay in its rows
        surface: Material.Grass,
        tone: summer ? [180, 176, 84] : autumn ? [170, 164, 76] : [122, 152, 58],
        grain: 0.5,
        fray: 1.2,
        rim: 0.4,
        lies: (s) => Math.min(rowAt(s), open(s)),
        body: summer
          ? [
              { shape: 'hay', share: (s) => (grazed(s) ? 0 : 0.8), ramp: STRAW, size: [0.7, 0.9] },
              // cropped to the ground: a lawn, and tufts on it with calm ground between
              {
                ...{ shape: 'nibbled', ramp: NIBBLED, size: [0.7, 1.15], gather: 1.9 },
                share: (s) => (grazed(s) ? 0.26 : 0),
              },
              {
                ...{ shape: 'nibbled', ramp: NIBBLED_DRY, size: [0.7, 1.1], gather: 0.9 },
                share: (s) => (grazed(s) ? 0.16 : 0),
              },
              {
                ...{ shape: 'lawn', ramp: LAWN, size: [0.8, 1.1] },
                share: (s) => (grazed(s) ? 0.24 : 0),
              },
              {
                ...{ shape: 'lawn', ramp: LAWN_DRY, size: [0.8, 1.1] },
                share: (s) => (grazed(s) ? 0.34 : 0),
              },
            ]
          : [{ shape: 'turf', share: 0.4, ramp: SHORT, size: [0.5, 0.7] }],
        finds: [
          {
            ...{ shape: 'nibbled', ramp: STANDING, size: [1.05, 1.6], gather: 1.7 },
            share: (s) => (grazed(s) ? 0.34 : 0),
          },
        ],
      },
      {
        // toward the cold country the green goes dull and dark, two tiles and more before it begins
        surface: Material.Grass,
        tone: autumn ? [122, 114, 62] : [106, 120, 58],
        grain: 0.6,
        fray: 1.5,
        rim: 0,
        lies: (s) => nearCold(s, 7.5, 0.1, wander(s, 5.3) * 1.5),
        body: [
          { shape: 'turf', share: 0.4, ramp: COOL, size: [0.8, 1.2] },
          { shape: 'turf', share: 0.16, ramp: MEADOW, size: [0.8, 1.1], gather: 1.2, cover: 0.8 },
          { shape: 'moss pad', share: 0.12, ramp: PAD, size: [0.5, 0.8], gather: 1.8 },
        ],
        finds: [{ shape: 'tuft', share: 0.2, ramp: COOL, size: [0.8, 1.1], gather: 2 }],
      },
      {
        // and its moss and heath come in, in pads that run together at the border
        surface: Material.Grass,
        tone: autumn ? [92, 76, 54] : [62, 82, 56],
        grain: 0.7,
        fray: 1.5,
        rim: 0.5,
        // close at the border, and in ever smaller islands four tiles out
        lies: (s) =>
          Math.max(
            nearCold(s, 4.2, 2, wander(s, 12.7) * 2),
            s.frost > 0.1
              ? s.frost * 2.3 -
                  2 +
                  (surfaceNoise(s.wx / 1.2, s.wy / 1.2, s.seed + 5471) - 0.5) * 2.6 +
                  (surfaceNoise(s.wx / 0.45, s.wy / 0.45, s.seed + 5473) - 0.5) * 1.1
              : -1.5,
          ),
        body: [
          { shape: 'moss pad', share: 0.3, ramp: PAD, size: [0.6, 1.2] },
          { shape: 'leaf pad', share: 0.26, ramp: autumn ? HEATH_RED : HEATH, size: [0.6, 0.95] },
          { shape: 'turf', share: 0.14, ramp: COOL, size: [0.7, 1] },
        ],
        finds: [
          { shape: 'moss mound', share: 0.24, ramp: PAD, size: [0.4, 1], gather: 1.6 },
          { shape: 'blossom', share: 0.05, ramp: HEATHER, size: [0.8, 1.1], gather: 2.2 },
        ],
      },
      {
        // a meadow in flower, one kind to a meadow
        surface: Material.Grass,
        tone: autumn ? [150, 142, 60] : [118, 139, 55],
        grain: 0.6,
        fray: 1.1,
        rim: 0,
        lies: (s) => Math.min(bloomAt(s.seed, s.wx, s.wy).deep * 3, open(s), 1 - s.cold * 7),
        body: [
          ...bloom,
          { shape: 'turf', share: 0.24, ramp: autumn ? STRAW : LUSH, size: [0.8, 1.1] },
          // where the flowers thin out the meadow's own grass closes the ground
          {
            ...{ shape: 'turf', ramp: autumn ? STRAW : MEADOW, size: [0.8, 1.2] },
            share: (s) => 0.5 * unit(0.75 - bloomAt(s.seed, s.wx, s.wy).deep * 1.6),
          },
        ],
      },
      {
        // tall grass gone to seed
        surface: Material.Grass,
        tone: tall[1] as RGB,
        grain: 0.6,
        // (elsewhere the ground's own strokes are the grass: single blades on it looked like stamps)
        blades: 1,
        long: 3.2,
        rim: 1.5,
        lies: (s) => Math.min(tallAt(s.seed, s.wx, s.wy, s.form), open(s), 1 - s.cold * 6),
        body: [
          { shape: 'seeding', share: 0.62, ramp: tall, size: [0.7, 1] },
          { shape: 'turf', share: 0.2, ramp: tall, size: [0.9, 1.2] },
        ],
      },
      {
        // trodden bare: the paths of animals, and where the desert begins
        surface: Material.Bank,
        tone: [186, 156, 98],
        grain: 0.45,
        // no rim: a way trodden through grass has no bank
        rim: 0,
        fray: 1.3,
        lies: (s) =>
          Math.max(
            Math.min(
              Math.max(
                (0.17 - pathAt(s.seed, s.wx, s.wy)) * 5,
                hoovesAt(s.seed, s.wx, s.wy).bare * 13,
                laneAt(s.seed, s.wx, s.wy) * 11,
              ),
              open(s),
            ),
            // sand shows through in tongues, closer and closer toward the desert
            dry(s) * 5.6 +
              (surfaceNoise(s.wx / 1.5 + 4.4, s.wy / 1.5 - 2.6, s.seed + 5471) - 0.5) * 3.4 +
              s.small * 0.3 -
              s.wood * 2 -
              s.water * 0.6 -
              2.7 -
              (1 - s.calm),
          ),
        body: [
          {
            ...{ shape: 'clod', ramp: CLODS, size: [0.45, 0.8] },
            share: (s) => (hoovesAt(s.seed, s.wx, s.wy).bare > 0 ? 0.3 : 0.04),
          },
          { shape: 'pebbles', share: 0.06, ramp: STONES, size: [0.4, 0.7] },
          // the meadow goes on in tufts, fewer and fewer over three tiles
          {
            ...{ shape: 'nibbled', ramp: STANDING_DRY, size: [1, 1.7], gather: 0.9 },
            share: (s) => (s.sand > 0.004 ? 0.12 * unit(dryFar(s.seed, s.wx, s.wy) - 0.6) : 0),
          },
          {
            ...{ shape: 'tuft', ramp: STRAW, size: [0.7, 1.1], gather: 1.3 },
            share: (s) => (s.sand > 0.004 ? 0.08 * unit(dryFar(s.seed, s.wx, s.wy) - 1) : 0),
          },
          { shape: 'turf', share: 0.16, ramp: MEADOW, size: [0.5, 0.8] },
        ],
      },
    ],
  };
};
