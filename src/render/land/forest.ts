/**
 * The wood's ground: fallen leaves, moss and roots under broken light. Each wood (woods.ts) has a
 * floor of its own: brown leaves and fern under oaks, thin gold grass under birches, bare copper
 * under beeches. Moss and fern fill the hollows, and toward open country, and on a sunny rise far
 * from any tree, all of it thins out into grass.
 */
import { Material } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import type { LandBook, Layer, Spot, StrokeUse } from './ground';
import { defineStroke, type Pen, type Ramp, type RGB } from './strokes';
import { flowersAt, woodsAt, richAt } from './woods';

/** A plant of fern: arched fronds with their leaflets, from above. */
defineStroke('fern', [13, 9, 13, 7], (pen, roll, s) => {
  pen.shade(1 * s, 1 * s, 9 * s, 4 * s, 0.6);
  const n = 7,
    turn = roll() * 6.3;
  for (let i = 0; i < n; i++) {
    const a = turn + ((i + roll() * 0.6) / n) * 6.3,
      long = (7.5 + roll() * 3.5) * s,
      cx = Math.cos(a),
      cy = Math.sin(a) * 0.5,
      lit = 0.52 - 0.2 * cx - 0.22 * Math.sin(a);
    for (let k = 1; k <= 7; k++) {
      const f = k / 7,
        x = cx * long * f,
        y = cy * long * f - Math.sin(f * 2.6) * 2 * s,
        wide = (1 - f) * 2.9 * s + 0.5 * s;
      for (const side of [-1, 1])
        pen.blade(
          x,
          y,
          x - cy * 2 * side * wide + cx * 1.1 * s,
          y + cx * 0.62 * side * wide + cy * s,
          1.25 * s,
          lit * 0.8,
          Math.min(1, lit + 0.3 + 0.2 * roll()),
        );
    }
  }
});
/** Roots that run over the ground, thick at one end. */
defineStroke('root', [15, 7, 15, 7], (pen, roll, s) => {
  for (let i = 0; i < 3; i++) {
    let x = (-9 + i * 2) * s,
      y = (i - 1) * 2.2 * s,
      a = (roll() - 0.5) * 0.7 + (i - 1) * 0.3;
    for (let k = 0; k < 6; k++) {
      const step = (3.2 + roll()) * s,
        nx = x + Math.cos(a) * step,
        ny = y + Math.sin(a) * step * 0.5,
        w = (2 - k * 0.27) * s;
      pen.blade(x + 0.3 * s, y + 0.9 * s, nx + 0.3 * s, ny + 0.9 * s, w, 0, 0);
      pen.oval(
        (x + nx) / 2,
        (y + ny) / 2,
        step * 0.62,
        w * 0.5,
        0.62,
        0.4,
        Math.atan2(ny - y, nx - x),
      );
      x = nx;
      y = ny;
      a += (roll() - 0.5) * 0.9;
    }
  }
});
/** Light that falls through leaves: a loose handful of soft spots. */
defineStroke('dapple', [14, 7, 14, 7], (pen, roll, s) => {
  for (let i = 0; i < 9; i++) {
    const r = (0.9 + roll() * 2.1) * s,
      x = (roll() - 0.5) * 21 * s,
      y = (roll() - 0.5) * 9 * s;
    pen.oval(x, y, r * 1.5, r * 0.7, 0.5, 0, 0.3, 0, 0, 0.16);
    pen.oval(x, y, r, r * 0.45, 0.8, 0, 0.3, 0, 0, 0.3);
  }
});
/** And the shade between it, wider and softer. */
defineStroke('shade', [18, 9, 18, 9], (pen, roll, s) => {
  for (let i = 0; i < 4; i++)
    pen.shade(
      (roll() - 0.5) * 16 * s,
      (roll() - 0.5) * 7 * s,
      (6 + roll() * 4) * s,
      (3 + roll() * 2) * s,
      0.55,
    );
});

/**
 * One fallen leaf at (x, y), `long` to each tip: a pointed shape with a lit and a dark half along its
 * rib, and its own small shade, which is the dark gap to the leaf below. `v` is how light it is.
 */
function leaf(pen: Pen, x: number, y: number, long: number, turn: number, v: number, gap = 1) {
  const dx = Math.cos(turn) * long,
    dy = Math.sin(turn) * long * 0.78,
    wide = long * 0.56,
    // across the rib, the side toward the light first
    nx = -Math.sin(turn) * wide * (Math.cos(turn) > 0 ? -1 : 1),
    ny = -Math.abs(Math.cos(turn)) * wide * 0.8,
    belly = 0.15;
  const half = (k: number, ox: number, oy: number): [number, number][] => [
    [x - dx + ox, y - dy + oy],
    [x - dx * belly + nx * k + ox, y - dy * belly + ny * k + oy],
    [x + dx + ox, y + dy + oy],
  ];
  const whole = (ox: number, oy: number) =>
    [...half(1.15, ox, oy), half(-1.15, ox, oy)[1]] as [number, number][];
  pen.poly(whole(0.35, 0.55), 0, gap);
  pen.poly(half(-1, 0, 0), v * 0.55);
  pen.poly(half(1, 0, 0), Math.min(1, v + 0.24));
}
/** A heap of fallen leaves, each to be told, in no order; loose at its rim. */
defineStroke('leafmat', [12, 7, 12, 7], (pen, roll, s) => {
  for (let i = 0; i < 26; i++) {
    const a = roll() * 6.3,
      d = Math.sqrt((i + 1) / 26) * (0.7 + 0.45 * roll()),
      // most are of the middle tone, some dark and wet, a few bright
      r = roll(),
      v = r < 0.3 ? 0.14 + 0.16 * roll() : r < 0.78 ? 0.4 + 0.2 * roll() : 0.72 + 0.2 * roll();
    leaf(
      pen,
      Math.cos(a) * d * 8.8 * s,
      Math.sin(a) * d * 4.4 * s,
      (1.15 + roll() * 0.75) * s,
      roll() * 6.3,
      v,
    );
  }
});
/** Low herbs of the wood: rosettes of pointed leaves close to the ground. */
defineStroke('herb', [10, 7, 10, 5], (pen, roll, s) => {
  pen.shade(0.6 * s, 0.8 * s, 7 * s, 3 * s, 0.55);
  for (let i = 0; i < 4; i++) {
    const cx = (i / 3 - 0.5) * 10 * s + (roll() - 0.5) * 2 * s,
      cy = (roll() - 0.6) * 4.4 * s,
      turn = roll() * 6.3;
    for (let k = 0; k < 6; k++) {
      const a = turn + (k / 6) * 6.3 + roll() * 0.4,
        long = (2.1 + roll() * 1.3) * s,
        v = 0.42 - 0.18 * Math.cos(a) - 0.2 * Math.sin(a);
      pen.blade(
        cx,
        cy,
        cx + Math.cos(a) * long,
        cy + (Math.sin(a) * 0.55 - 0.18) * long,
        1.7 * s,
        v * 0.5,
        Math.min(1, v + 0.4 * roll() + 0.12),
      );
    }
  }
});
/** Leaves that have blown a little further: each by itself, with the ground between them. */
defineStroke('strayleaves', [12, 7, 12, 7], (pen, roll, s) => {
  for (let i = 0; i < 6; i++)
    leaf(
      pen,
      (roll() - 0.5) * 21 * s,
      (roll() - 0.5) * 11 * s,
      (1.1 + roll() * 0.6) * s,
      roll() * 6.3,
      // (by themselves in the grass they are light: dark ones would be crumbs of soil)
      0.55 + 0.4 * roll(),
      0.3,
    );
});
/** Velvet of moss: a low swelling of fine grains, lit from the upper left. */
defineStroke('velvet', [11, 7, 11, 6], (pen, roll, s) => {
  pen.shade(0.6 * s, 0.9 * s, 8 * s, 3.6 * s, 0.55);
  const lobes = Array.from({ length: 4 }, (_, i) => [
    ((i / 3 - 0.5) * 10 + (roll() - 0.5) * 3) * s,
    (roll() - 0.6) * 3 * s,
    (2.2 + roll() * 1.7) * s,
  ]);
  for (const [x, y, r] of lobes) pen.oval(x, y, r, r * 0.56, 0.42, 0.34, 0, 0, 0.2, 0.9);
  for (let i = 0; i < 70; i++) {
    const [x, y, r] = lobes[i % 4],
      a = roll() * 6.3,
      d = Math.sqrt(roll()) * 1.1,
      u = Math.cos(a) * d,
      v = Math.sin(a) * d;
    pen.oval(
      x + u * r,
      y + v * r * 0.56,
      0.5 * s,
      0.36 * s,
      Math.max(0, Math.min(1, 0.46 - 0.24 * u - 0.3 * v + (roll() - 0.5) * 0.5)),
      0,
      0,
      0,
      0.3,
    );
  }
});

const RUSSET: Ramp = [
    [70, 56, 40],
    [124, 101, 67],
    [174, 146, 98],
  ],
  COPPER: Ramp = [
    [80, 59, 43],
    [132, 107, 72],
    [180, 150, 104],
  ],
  GOLD: Ramp = [
    [104, 82, 34],
    [184, 152, 58],
    [230, 204, 100],
  ],
  GREEN: Ramp = [
    [34, 58, 34],
    [76, 106, 48],
    [138, 158, 72],
  ],
  FERN: Ramp = [
    [30, 58, 30],
    [82, 122, 48],
    [156, 184, 80],
  ],
  MOSS: Ramp = [
    [62, 82, 36],
    [112, 130, 50],
    [164, 172, 72],
  ],
  GLADE: Ramp = [
    [66, 92, 38],
    [124, 138, 54],
    [182, 180, 80],
  ],
  STRAW: Ramp = [
    [102, 94, 44],
    [160, 148, 70],
    [206, 192, 108],
  ],
  HAY: Ramp = [
    [126, 112, 60],
    [190, 172, 96],
    [228, 214, 146],
  ],
  DULL: Ramp = [
    [66, 70, 36],
    [106, 112, 50],
    [152, 152, 76],
  ],
  BENT: Ramp = [
    [98, 80, 46],
    [152, 126, 68],
    [196, 168, 102],
  ],
  LIGHT: Ramp = [
    [94, 100, 44],
    [156, 154, 68],
    [206, 196, 104],
  ],
  DUSK: Ramp = [
    [50, 41, 32],
    [98, 78, 54],
    [150, 122, 82],
  ],
  DEEP: Ramp = [
    [26, 44, 32],
    [56, 82, 46],
    [100, 126, 66],
  ],
  SHADY: Ramp = [
    [26, 48, 32],
    [62, 98, 48],
    [118, 154, 74],
  ],
  WOOD: Ramp = [
    [46, 34, 26],
    [122, 94, 66],
    [186, 156, 114],
  ],
  SUN: Ramp = [
    [206, 176, 98],
    [224, 198, 118],
    [236, 212, 134],
  ],
  DARK: Ramp = [
    [38, 40, 32],
    [44, 48, 36],
    [50, 54, 40],
  ];
/** What each tree lets fall in autumn, by its colour (`hueOf` in seasonCoat.ts): gold, copper, rust, olive, and straw under one that is green yet. */
const FALLEN: readonly Ramp[] = [
  [
    [88, 56, 24],
    [204, 150, 48],
    [240, 196, 86],
  ],
  [
    [80, 46, 26],
    [176, 116, 54],
    [222, 164, 88],
  ],
  [
    [66, 36, 28],
    [146, 88, 52],
    [194, 130, 80],
  ],
  [
    [76, 58, 26],
    [168, 140, 52],
    [212, 186, 90],
  ],
  [
    [68, 56, 28],
    [158, 130, 56],
    [202, 174, 88],
  ],
];
/** The same a week later, brown and wet. */
const OLDER: readonly Ramp[] = FALLEN.map((ramp) => {
  const aged = (c: RGB, k: number): RGB => [
    (c[0] * 0.72 + 34) * k,
    (c[1] * 0.66 + 26) * k,
    (c[2] * 0.66 + 20) * k,
  ];
  return [aged(ramp[0], 0.72), aged(ramp[1], 0.88), aged(ramp[2], 0.96)];
});
const heads = (bloom: RGB): Ramp => [[34, 60, 34], [76, 106, 48], [136, 154, 70], bloom];
/** Smoothly from 0 to 1. */
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** How much open grass of another country is near: the wood gives way to it well before the border. */
const abroad = (s: Spot) => s.grass - s.glade;
/** A path the deer have trodden, 1 on it: along it moss and grass give way to leaves and earth. */
const trail = (s: Spot) => {
  const own = Math.max(0, Math.min(1, 1.3 - abroad(s) * 5));
  if (!own) return 0;
  const n = surfaceNoise(s.wx / 8.5 + 2.1, s.wy / 8.5 - 6.3, 3331);
  return own * Math.max(0, 1 - Math.abs(n - 0.5) / 0.032);
};
/** How far out in the open it lies, 0 at the foot of a wood to 1 three tiles from it. */
const out = (s: Spot) => Math.max(0, 1 - s.wood * 5);
/** In a wood all lies in the crowns' shade; a lone tree has its leaves round its foot, and not where its shade falls. */
const within = (s: Spot) => Math.min(1, s.wood * 4);
/** What the grass takes back of the leaves under a tree that stands alone, in tongues and holes of its own. */
const worn = (s: Spot) =>
  s.shed > 0
    ? (1 - unit((s.wood - 0.5) / 0.3)) *
      (0.25 +
        1.5 * Math.max(0, surfaceNoise(s.wx / 0.62 + 5, s.wy / 0.62 - 9, 3769) - 0.36) +
        0.7 * (surfaceNoise(s.wx / 0.2, s.wy / 0.2, 3771) - 0.5))
    : 0;
/**
 * How near a tree stands: 1 under it and at its foot, 0 a tile and a half out. Leaves lie there and
 * nowhere else; the open ground is grass.
 */
const near = (s: Spot) =>
  unit(
    Math.max(
      s.crown * 2.6 * within(s) - 0.85 + s.small * 0.4,
      // (ragged at its rim, and out in the open there is none to be ragged)
      (s.shed + s.small * 0.34 * (1 - s.shed) * Math.min(1, s.shed * 5)) * 1.7 - worn(s),
      (s.nest + s.small * 0.5) * 1.1 - 0.15,
    ),
  );
/** Where they lie thick enough to be a carpet: a single mat out on the grass looks like torn bark. */
const thick = (s: Spot) => unit(near(s) * 2 - 0.7);
/** 1 in the ring round a tree where its carpet of leaves breaks up into single ones, 0 under it and beyond. */
const ring = (s: Spot) => Math.max(0, 1 - Math.abs(near(s) - 0.42) / 0.4);
/** Where white flowers stand (woods.ts), and none under a tree. */
const drift = (s: Spot) => flowersAt(s.wx, s.wy) * (1 - near(s));
/** 1 in the broken half shade where the crowns end, 0 deep under them and out in the open. */
const drip = (s: Spot) => Math.max(0, 1 - Math.abs(s.crown - 0.3) / 0.26);

export const forest: LandBook = (season) => {
  const autumn = season === 'autumn',
    spring = season === 'spring',
    winter = season === 'winter',
    // autumn's leaves are fresh and lie thick, out on the glades too
    oak: Ramp = autumn
      ? [
          [94, 66, 38],
          [162, 118, 58],
          [206, 168, 90],
        ]
      : RUSSET,
    beech: Ramp = autumn
      ? [
          [104, 68, 36],
          [178, 122, 56],
          [220, 174, 90],
        ]
      : COPPER,
    birch: Ramp = autumn
      ? [
          [122, 102, 42],
          [196, 168, 66],
          [234, 212, 112],
        ]
      : GOLD,
    dusk: Ramp = autumn
      ? [
          [82, 68, 52],
          [134, 114, 84],
          [174, 152, 114],
        ]
      : DUSK,
    more = autumn ? 1.4 : 1.3,
    // the half shade at the edge of the crowns; no light falls through leaves where there are none
    sun: StrokeUse[] = winter
      ? []
      : [
          {
            shape: 'shade',
            share: (s) => 0.34 * drip(s),
            ramp: DARK,
            size: [0.7, 1.2],
            cover: 0.7,
          },
          { shape: 'dapple', share: (s) => 0.4 * drip(s), ramp: SUN, size: [0.7, 1.1] },
        ],
    early = spring ? 0.42 : 0,
    // what green is left between autumn's leaves
    herbs = autumn ? 0.45 : 1,
    // and moss, which autumn's rain wakes: it parts the brown of the floor from the crowns
    mossy = autumn ? 0.05 : 0.05,
    moss: Ramp = autumn ? DULL : MOSS,
    // the low green is dull by then, and the fern in the shade brown
    green: Ramp = autumn ? DULL : GREEN,
    deep: Ramp = autumn ? DULL : DEEP,
    shady: Ramp = autumn ? BENT : SHADY,
    frond: Ramp = autumn ? BENT : FERN,
    // the grass of the clearings goes to straw with the trees
    turf: Ramp = autumn ? STRAW : GLADE,
    pale: Ramp = autumn ? HAY : LIGHT;
  /** The leaves under a tree in its own colour: close at the trunk, then single ones, a few far out in the grass. */
  const own = (s: Spot) => FALLEN[s.fallen] ?? oak,
    // and what lay there before, browner: last week's
    old = (of: Ramp) => (autumn ? (s: Spot) => OLDER[s.fallen] ?? of : of),
    // (its rim runs out in tongues and single heaps, and is no line round the tree)
    heap = (s: Spot) => 0.92 * unit((s.drift + s.small * 0.34 - 0.5) / 0.4),
    blown = (s: Spot) => (s.drift > 0 ? 0.66 * unit((s.drift - 0.06) / 0.5) + 0.03 : 0),
    under = (layer: Layer): Layer => ({
      ...layer,
      body: [
        { shape: 'leafmat', share: heap, ramp: own, size: [0.6, 1] },
        { shape: 'strayleaves', share: (s) => 0.5 * blown(s), ramp: own, size: [0.75, 1.05] },
        ...(layer.body ?? []),
      ],
      finds: [
        { shape: 'strayleaves', share: blown, ramp: own, size: [0.9, 1.25] },
        ...(layer.finds ?? []),
      ],
    });
  const layers: Layer[] = [
    {
      // brown leaves under oaks, with green coming through
      surface: Material.Grass,
      tone: autumn ? [132, 118, 72] : spring ? [106, 112, 56] : [102, 106, 54],
      grain: 0.9,
      body: [
        {
          shape: 'leafmat',
          share: (q) => 0.4 * more * thick(q),
          ramp: old(oak),
          size: [0.7, 1.15],
          gather: 2.4,
        },
        { shape: 'sward', share: (q) => 0.42 * (1 - thick(q)), ramp: green, size: [0.7, 1.15] },
        { shape: 'strayleaves', share: (q) => 0.4 * ring(q), ramp: old(oak), size: [0.8, 1.1] },
        { shape: 'herb', share: 0.14 * herbs, ramp: green, size: [0.6, 1.1], gather: 1.3 },
        { shape: 'velvet', share: mossy, ramp: moss, size: [0.6, 1], gather: 1.9 },
      ],
      finds: [
        { shape: 'fern', share: 0.13, ramp: frond, size: [0.7, 1.05], gather: 2.6 },
        ...sun,
        { shape: 'flowers', share: early, ramp: heads([246, 242, 234]), gather: 2.4 },
        { shape: 'twig', share: 0.11, ramp: WOOD, size: [0.8, 1.2] },
      ],
    },
    {
      // thin gold grass and small leaves under birches
      surface: Material.Grass,
      tone: autumn ? [158, 140, 62] : [134, 128, 60],
      grain: 0.75,
      rim: 0.4,
      lies: (s) => woodsAt(s.wx, s.wy).birch * 1.6 + s.small * 0.25 - (1 - near(s)) * 0.4,
      body: [
        { shape: 'sward', share: 0.32, ramp: LIGHT, size: [0.7, 1.15], cover: 0.95, gather: 1.6 },
        {
          shape: 'leafmat',
          share: (q) => 0.16 * more * thick(q),
          ramp: old(birch),
          size: [0.5, 0.8],
          gather: 1.8,
        },
        { shape: 'herb', share: 0.09, ramp: green, size: [0.5, 0.9], gather: 1.7 },
      ],
      finds: [
        ...sun,
        { shape: 'tuft', share: 0.16, ramp: LIGHT, size: [0.7, 1.15], gather: 2 },
        { shape: 'flowers', share: 0.05 + early, ramp: heads([232, 214, 110]), gather: 2.6 },
        { shape: 'twig', share: 0.07, ramp: WOOD, size: [0.7, 1] },
      ],
    },
    {
      // copper under beeches: their shade lets nothing else grow
      surface: Material.Grass,
      tone: autumn ? [142, 110, 66] : [118, 104, 66],
      grain: 0.8,
      rim: 0.6,
      lies: (s) => woodsAt(s.wx, s.wy).beech * 1.6 + s.small * 0.25 - (1 - near(s)) * 1.8,
      body: [
        {
          shape: 'leafmat',
          share: (q) => 0.44 * Math.min(1.4, more) * thick(q),
          ramp: old(beech),
          size: [0.7, 1.1],
          gather: 2,
        },
        { shape: 'strayleaves', share: (q) => 0.45 * ring(q), ramp: old(beech), size: [0.8, 1.1] },
        { shape: 'sward', share: (q) => 0.3 * (1 - thick(q)), ramp: green, size: [0.7, 1.1] },
        { shape: 'velvet', share: mossy, ramp: moss, size: [0.6, 1], gather: 2.2 },
        { shape: 'herb', share: 0.07, ramp: green, size: [0.6, 0.9], gather: 1.7 },
      ],
      finds: [
        ...sun,
        { shape: 'twig', share: 0.12, ramp: WOOD, size: [0.8, 1.2] },
        { shape: 'fern', share: 0.05, ramp: frond, size: [0.6, 0.9], gather: 3 },
        { shape: 'flowers', share: early * 0.8, ramp: heads([246, 242, 234]), gather: 2.8 },
      ],
    },
    {
      // moss and fern where it stays damp
      surface: Material.Grass,
      tone: autumn ? [104, 102, 48] : [96, 112, 52],
      grain: 0.85,
      lies: (s) =>
        // (and under what grows close together in a glade)
        // (in autumn leaves lie over the moss, and between straw it would be a dull green patch)
        (autumn ? 0 : s.nest * 2.6) -
        s.form * 1.7 * (1 - s.nest) +
        s.small * (0.55 + 0.3 * s.nest) +
        s.water * 1.1 -
        0.52 +
        out(s) * 0.2 -
        trail(s) * 1.3 * near(s),
      rim: 0.6,
      fray: 1.7,
      body: [
        { shape: 'velvet', share: 0.17, ramp: moss, size: [0.6, 1.15], gather: 2.2 },
        { shape: 'sward', share: 0.16, ramp: green, size: [0.7, 1.1], gather: 1.4 },
        { shape: 'herb', share: 0.17, ramp: green, size: [0.6, 1.15], gather: 1.7 },
        {
          shape: 'leafmat',
          share: (q) => 0.2 * more * thick(q),
          ramp: old(oak),
          size: [0.7, 1],
          gather: 2.2,
        },
      ],
      finds: [
        { shape: 'fern', share: 0.28, ramp: frond, size: [0.7, 1.25], gather: 2 },
        ...sun,
        { shape: 'tuft', share: 0.12, ramp: green, size: [0.7, 1.1], gather: 2 },
        { shape: 'flowers', share: early * 0.9, ramp: heads([176, 160, 232]), gather: 2.6 },
      ],
    },
    {
      // grass: in the middle of a clearing, and toward open country
      surface: Material.Grass,
      tone: autumn ? [158, 145, 70] : [122, 144, 58],
      grain: 0.8,
      blades: 0.45,
      rim: 0.5,
      fray: 0.8,
      lies: (s) => {
        const open = 1 - s.glade * 1.05 - s.wood * 1.35 - s.stone * 0.5 - s.marsh - s.water,
          glade = (1 - near(s)) * 1.9 * (1 - 0.6 * s.nest) + s.form * 0.35 + s.mid * 0.25 - 0.9;
        return (
          Math.max(open * 2.2 - 0.46, abroad(s) * 3.2 - 0.4, glade) +
          // under a tree its edge is broken, out in the open it has no holes
          s.small * 0.35 * near(s) -
          trail(s) * 0.9
        );
      },
      body: [
        ...(autumn
          ? ([
              { shape: 'sward', share: 0.2, ramp: HAY, size: [0.8, 1.2], gather: 3.4 },
              { shape: 'sward', share: 0.1, ramp: BENT, size: [0.7, 1.1], gather: 2.6 },
            ] as const)
          : []),
        { shape: 'sward', share: 0.4, ramp: turf, size: [0.8, 1.25], cover: 0.95 },
        { shape: 'sward', share: 0.16, ramp: pale, size: [0.8, 1.15], gather: 1.2, cover: 0.9 },
        // (herbs and tufts stand in rich stretches, and between those lies calm grass)
        {
          shape: 'herb',
          share: (q) => 0.13 * herbs * richAt(q.wx, q.wy) + 0.008,
          ramp: green,
          size: [0.6, 1],
          gather: 1.8,
        },
      ],
      finds: [
        { shape: 'strayleaves', share: (q) => 0.55 * ring(q), ramp: old(oak), size: [0.8, 1.1] },
        // in autumn dry stalks stand in it, and drifts of pale hay and of rust lie over it
        ...(autumn
          ? ([
              { shape: 'stalks', share: 0.2, ramp: HAY, size: [0.8, 1.3], gather: 2.2 },
              { shape: 'tuft', share: 0.13, ramp: BENT, size: [0.7, 1.2], gather: 3 },
            ] as const)
          : []),
        {
          shape: 'tuft',
          share: (q) => 0.12 + 0.2 * richAt(q.wx, q.wy),
          ramp: turf,
          size: [0.7, 1.2],
          gather: 1.8,
        },
        {
          shape: 'flowers',
          share: (q) => (spring ? 0.7 : autumn || winter ? 0 : 0.5) * drift(q),
          ramp: heads([244, 236, 206]),
          size: [0.8, 1.2],
        },
      ],
    },
    {
      // dark cool litter right under the crowns, with fern and roots
      surface: Material.Grass,
      tone: autumn ? [112, 98, 72] : [88, 82, 56],
      grain: 0.9,
      rim: -0.4,
      fray: 1.6,
      lies: (s) =>
        Math.max(s.crown * 2.4 * within(s) - 1.3, s.shed * 1.9 - 1.1 - 1.3 * worn(s)) +
        s.small * 0.3,
      body: [
        { shape: 'leafmat', share: (q) => 0.74 * thick(q), ramp: old(dusk), size: [0.6, 0.95] },
        {
          shape: 'strayleaves',
          share: (q) => 0.4 * (1 - thick(q)),
          ramp: old(dusk),
          size: [0.8, 1.1],
        },
        { shape: 'herb', share: 0.13 * herbs, ramp: deep, size: [0.6, 1.1], gather: 1.5 },
        { shape: 'sward', share: 0.12 * herbs, ramp: deep, size: [0.7, 1.05], gather: 1.8 },
        { shape: 'velvet', share: mossy, ramp: autumn ? DULL : DEEP, size: [0.6, 1], gather: 2 },
      ],
      finds: [
        {
          shape: 'fern',
          share: autumn ? 0.16 : 0.3,
          ramp: shady,
          size: [0.7, 1.2],
          gather: 1.8,
        },
        { shape: 'root', share: 0.12, ramp: WOOD, size: [0.8, 1.1] },
        { shape: 'twig', share: 0.1, ramp: WOOD, size: [0.8, 1.2] },
        { shape: 'flowers', share: early * 0.5, ramp: heads([236, 234, 232]), gather: 2.4 },
      ],
    },
    {
      // bare earth: along the deer's paths, and worn wide where people work
      surface: Material.Grass,
      tone: autumn ? [136, 110, 72] : [134, 112, 78],
      grain: 0.7,
      rim: -0.7,
      fray: 1.8,
      lies: (s) =>
        Math.max(s.trod * 2.2 - 0.62, trail(s) * 0.75 * near(s) - 0.66 - s.crown) + s.small * 0.22,
      body: [
        {
          shape: 'leafmat',
          share: (q) => 0.26 * more * thick(q),
          ramp: old(oak),
          size: [0.5, 0.9],
          gather: 1.2,
        },
        { shape: 'sward', share: 0.14, ramp: GLADE, size: [0.6, 0.95], gather: 1.1 },
        { shape: 'herb', share: 0.05, ramp: green, size: [0.5, 0.8], gather: 1.6 },
      ],
      finds: [{ shape: 'twig', share: 0.16, ramp: WOOD, size: [0.6, 1] }],
    },
  ];
  return { light: 0.95, layers: autumn ? layers.map(under) : layers };
};
