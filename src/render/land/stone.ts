/**
 * The high country's ground: short alpine turf in the lee, pale mats of dry grass, bare slabs of
 * the same grey-cream rock as the walls, and grit that takes over the higher it lies.
 */
import { Material } from '../landscapeModel';
import type { LandBook, Spot } from './ground';
import { defineStroke, type Ramp, type RGB } from './strokes';

const TURF: Ramp = [
    [70, 88, 48],
    [118, 130, 68],
    [170, 170, 98],
  ],
  DEEP: Ramp = [
    [50, 76, 50],
    [88, 114, 62],
    [138, 152, 82],
  ],
  STRAW: Ramp = [
    [120, 112, 66],
    [176, 162, 98],
    [218, 202, 138],
  ],
  // the crags' own grey
  SCREE: Ramp = [
    [84, 78, 72],
    [150, 143, 128],
    [204, 196, 178],
  ],
  // of a bare plate and the ground round it: near the turf in light, so that no patch looks like a step
  PLATE: Ramp = [
    [92, 88, 74],
    [140, 136, 112],
    [172, 168, 144],
  ],
  LICHEN: Ramp = [
    [116, 118, 92],
    [168, 168, 128],
    [206, 200, 152],
  ];
const heads = (bloom: RGB): Ramp => [[52, 74, 44], [100, 118, 60], [156, 160, 88], bloom];

/** Rock that lies bare in the turf: a low broken back of it, its lit faces a shade apart. */
defineStroke('bedrock', [15, 8, 15, 6], (pen, roll, s) => {
  const parts = 2 + Math.floor(roll() * 3),
    way = roll() < 0.5 ? -1 : 1;
  for (let n = 0; n < parts; n++) {
    const w = (3 + 4.5 * roll()) * s,
      h = (1.6 + 1.7 * roll()) * s,
      cx = (n - (parts - 1) / 2) * 5.6 * s + (roll() - 0.5) * 2 * s,
      cy = cx * 0.5 * way * 0.7 + (roll() - 0.5) * 1.6 * s,
      at = (u: number, v: number): [number, number] => [
        cx + w * (u + (roll() - 0.5) * 0.3),
        cy + h * (v + (roll() - 0.5) * 0.4),
      ],
      a = at(-1, 0.1),
      b = at(-0.5, -0.9),
      c = at(0.35, -1),
      d = at(0.95, -0.1),
      e = at(0.45, 0.75),
      f = at(-0.45, 0.85),
      m = at(0, 0.1);
    pen.poly([a, f, [f[0] + 0.3, f[1] + 0.8 * s], [e[0] + 0.4, e[1] + 0.9 * s], d, m], 0.2);
    pen.poly([a, b, c, d, e, f], 0.6);
    pen.poly([a, b, m, f], 0.72);
    pen.poly([b, c, m], 0.88);
    pen.poly([m, d, e], 0.42);
  }
});

/** A bare plate of the hill's rock, level with the turf: broad, cracked, its far rim lit. */
defineStroke('plate', [24, 11, 24, 10], (pen, roll, s) => {
  const n = 9,
    turn = roll() * 6.283,
    rim = Array.from({ length: n }, (_, i): [number, number] => {
      const a = turn + ((i + 0.5 * (roll() - 0.5)) / n) * 6.283,
        r = 0.72 + 0.36 * roll();
      return [Math.cos(a) * 21 * r * s, Math.sin(a) * 8.6 * r * s];
    }),
    lower = rim.map(([x, y]): [number, number] => [x + 0.5 * s, y + 1.1 * s]);
  pen.poly(lower, 0.16);
  pen.poly(rim, 0.7);
  // the slabs it is broken into, each a tone apart, with the crack between them
  const m: [number, number] = [(roll() - 0.5) * 9 * s, (roll() - 0.5) * 3 * s];
  for (let i = 0; i < n; i += 3) {
    const part = [m, rim[i], rim[(i + 1) % n], rim[(i + 2) % n], rim[(i + 3) % n]],
      cx = part.reduce((t, q) => t + q[0], 0) / 5,
      cy = part.reduce((t, q) => t + q[1], 0) / 5;
    pen.poly(part, 0.3);
    pen.poly(
      part.map(([x, y]): [number, number] => [cx + (x - cx) * 0.95, cy + (y - cy) * 0.9 - 0.2 * s]),
      0.76 + 0.2 * roll(),
    );
  }
});

/** How much of a hill's own top a point is, 0 to 1: the grass there is short and pale, the stone near. */
const crown = (s: Spot) =>
  Math.max(0, Math.min(1, (s.high - 1.45 + 0.9 * s.small + 0.6 * s.mid) / 1.5));
/** How far rock and grit have taken the ground over from the turf: none low down, most by level 11. */
const bare = (s: Spot) => Math.max(0, Math.min(1, (s.high - 3) / 8));

export const stone: LandBook = (season) => {
  const spring = season === 'spring',
    autumn = season === 'autumn',
    flowers = spring ? 0.26 : season === 'summer' ? 0.2 : 0;
  return {
    light: 0.7,
    edge: 'grit',
    layers: [
      {
        surface: Material.Grass,
        tone: autumn ? [142, 138, 66] : [128, 136, 66],
        grain: 0.8,
        blades: 0.35,
        body: [
          { shape: 'sward', share: 0.4, ramp: TURF, size: [0.65, 1], cover: 0.85 },
          {
            shape: 'sward',
            share: autumn ? 0.24 : 0.12,
            ramp: STRAW,
            size: [0.6, 0.9],
            gather: 1.4,
            cover: 0.8,
          },
          { shape: 'pebbles', share: 0.03, ramp: SCREE, size: [0.5, 0.8], gather: 2 },
        ],
        finds: [
          {
            shape: 'blossom',
            share: (s) => flowers * (1 - 0.8 * bare(s)),
            ramp: heads([112, 128, 214]),
            size: [0.6, 0.9],
            gather: 2.6,
          },
          {
            shape: 'blossom',
            share: (s) => flowers * (1 - 0.8 * bare(s)),
            ramp: heads([238, 150, 180]),
            size: [0.6, 0.9],
            gather: 3,
          },
          {
            shape: 'blossom',
            share: (s) => flowers * (1 - 0.8 * bare(s)),
            ramp: heads([244, 240, 222]),
            size: [0.6, 0.9],
            gather: 2.3,
          },
          { shape: 'bedrock', share: 0.05, ramp: SCREE, size: [0.5, 0.9], gather: 2.8 },
        ],
      },
      {
        // deeper green in the hollows and beside water
        surface: Material.Grass,
        tone: autumn ? [106, 118, 56] : [92, 118, 56],
        grain: 0.85,
        blades: 0.6,
        lies: (s) => -s.form * 1.8 + s.small * 0.35 + s.water * 0.7 + s.cold * 0.4 - 0.7 - bare(s),
        body: [
          { shape: 'sward', share: 0.34, ramp: DEEP, size: [0.8, 1.1] },
          { shape: 'sward', share: 0.2, ramp: TURF, size: [0.7, 1] },
          { shape: 'moss', share: 0.06, ramp: DEEP, size: [0.6, 0.9], gather: 1.5 },
        ],
        finds: [
          { shape: 'tuft', share: 0.24, ramp: TURF, size: [0.6, 1], gather: 1.6 },
          { shape: 'tuft', share: 0.12, ramp: STRAW, size: [0.6, 0.9], gather: 2 },
        ],
      },
      {
        // pale mats of dry grass on the rises
        surface: Material.Grass,
        tone: [168, 156, 98],
        grain: 0.45,
        blades: 0.2,
        rim: 0.4,
        lies: (s) =>
          s.form * 1.5 + s.small * 0.45 - s.water - 0.66 + 1.9 * crown(s) * (1 - bare(s)),
        body: [
          { shape: 'sward', share: 0.42, ramp: STRAW, size: [0.6, 0.95], cover: 0.85 },
          { shape: 'moss', share: 0.08, ramp: LICHEN, size: [0.5, 0.8], gather: 1.6 },
          { shape: 'pebbles', share: 0.06, ramp: SCREE, size: [0.5, 0.8], gather: 1.8 },
        ],
        finds: [{ shape: 'bedrock', share: 0.06, ramp: SCREE, size: [0.5, 1], gather: 2.4 }],
      },
      {
        // bare rock and grit: in patches low down, most of the ground up high
        surface: Material.HighRock,
        tone: [146, 142, 120],
        grain: 0.6,
        rim: 0.7,
        // (small and broken low down, where a broad bare patch is a stain on a green hill)
        fray: 2.2,
        lies: (s) =>
          s.small * 1.1 +
          s.mid * 0.35 +
          bare(s) * 0.9 +
          s.cold * 0.4 -
          1.32 +
          0.95 * crown(s) * (1 - bare(s)),
        body: [
          { shape: 'pebbles', share: 0.1, ramp: SCREE, size: [0.5, 1.1], gather: 1.6 },
          { shape: 'moss', share: 0.05, ramp: LICHEN, size: [0.4, 0.7], gather: 1.4 },
          {
            shape: 'sward',
            // (its banks are turf however bare the treads are)
            share: (s) => 0.4 * (1 - 0.4 * bare(s)),
            ramp: TURF,
            size: [0.6, 0.95],
          },
          {
            shape: 'sward',
            share: 0.14,
            ramp: STRAW,
            size: [0.6, 0.9],
            gather: 1.3,
          },
        ],
        finds: [
          { shape: 'plate', share: 0.34, ramp: PLATE, flat: true, size: [0.55, 1.1], gather: 1.9 },
          { shape: 'bedrock', share: 0.2, ramp: SCREE, size: [0.6, 1.15], gather: 1.7 },
          { shape: 'stone', share: 0.14, ramp: SCREE, size: [0.6, 1.1], gather: 2 },
        ],
      },
    ],
  };
};
