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
  SCREE: Ramp = [
    [92, 84, 84],
    [164, 152, 138],
    [222, 210, 190],
  ],
  LICHEN: Ramp = [
    [116, 118, 92],
    [168, 168, 128],
    [206, 200, 152],
  ];
const heads = (bloom: RGB): Ramp => [[52, 74, 44], [100, 118, 60], [156, 160, 88], bloom];

/** A slab of rock that lies bare in the turf: a broad lit face, broken once, and a dark lower rim. */
defineStroke('bedrock', [15, 8, 15, 6], (pen, roll, s) => {
  const w = (8 + 6 * roll()) * s,
    h = (3.4 + 2 * roll()) * s,
    j = () => (roll() - 0.5) * 0.4,
    rim: [number, number][] = [
      [-w, j() * h],
      [-w * (0.45 + j() * 0.4), -h * (0.9 + j())],
      [w * (0.35 + j() * 0.5), -h * (1 + j() * 0.6)],
      [w, -h * (0.15 + j())],
      [w * (0.6 + j() * 0.5), h * (0.8 + j() * 0.5)],
      [-w * (0.4 + j()), h * (0.9 + j() * 0.5)],
    ];
  pen.poly(
    rim.map(([x, y]) => [x + 0.7, y + 1.1]),
    0.02,
  );
  pen.poly(rim, 0.62);
  const a = rim[1],
    b = rim[5],
    k = 0.2 + roll() * 0.5,
    m: [number, number] = [w * (k - 0.35), h * 0.1];
  pen.poly([rim[0], a, m, b], 0.78);
  pen.poly([a, rim[2], [m[0] + w * 0.3, m[1] - h * 0.2], m], 0.92);
  pen.poly(
    [
      [m[0] - 0.3, m[1]],
      [m[0] + 0.4, m[1]],
      [rim[4][0] * 0.6, rim[4][1] * 0.9],
    ],
    0.12,
  );
});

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
        tone: autumn ? [142, 128, 68] : [118, 130, 70],
        grain: 0.5,
        blades: 0.35,
        body: [
          { shape: 'sward', share: 0.4, ramp: autumn ? STRAW : TURF, size: [0.65, 1], cover: 0.85 },
          { shape: 'sward', share: 0.12, ramp: STRAW, size: [0.6, 0.9], gather: 1.4, cover: 0.8 },
          { shape: 'pebbles', share: 0.03, ramp: SCREE, size: [0.5, 0.8], gather: 2 },
        ],
        finds: [
          {
            shape: 'blossom',
            share: flowers,
            ramp: heads([112, 128, 214]),
            size: [0.6, 0.9],
            gather: 2.6,
          },
          {
            shape: 'blossom',
            share: flowers,
            ramp: heads([238, 150, 180]),
            size: [0.6, 0.9],
            gather: 3,
          },
          {
            shape: 'blossom',
            share: flowers,
            ramp: heads([244, 240, 222]),
            size: [0.6, 0.9],
            gather: 2.3,
          },
          { shape: 'bedrock', share: 0.07, ramp: SCREE, size: [0.5, 0.9], gather: 2.8 },
        ],
      },
      {
        // deeper green in the hollows and beside water
        surface: Material.Grass,
        tone: autumn ? [116, 114, 60] : [88, 114, 62],
        grain: 0.6,
        blades: 0.6,
        lies: (s) => -s.form * 1.8 + s.small * 0.35 + s.water * 1.2 + s.cold * 0.4 - 0.7 - bare(s),
        body: [
          { shape: 'sward', share: 0.4, ramp: DEEP, size: [0.8, 1.1] },
          { shape: 'moss', share: 0.12, ramp: DEEP, size: [0.6, 0.9], gather: 1.5 },
        ],
        finds: [{ shape: 'tuft', share: 0.2, ramp: DEEP, size: [0.6, 0.9], gather: 2 }],
      },
      {
        // pale mats of dry grass on the rises
        surface: Material.Grass,
        tone: [168, 156, 98],
        grain: 0.45,
        blades: 0.2,
        rim: 0.4,
        lies: (s) => s.form * 1.5 + s.small * 0.45 - s.water - 0.66,
        body: [
          { shape: 'sward', share: 0.42, ramp: STRAW, size: [0.6, 0.95], cover: 0.85 },
          { shape: 'moss', share: 0.08, ramp: LICHEN, size: [0.5, 0.8], gather: 1.6 },
          { shape: 'pebbles', share: 0.06, ramp: SCREE, size: [0.5, 0.8], gather: 1.8 },
        ],
        finds: [{ shape: 'bedrock', share: 0.16, ramp: SCREE, size: [0.5, 1], gather: 2.4 }],
      },
      {
        // bare rock and grit: in patches low down, most of the ground up high
        surface: Material.HighRock,
        tone: [168, 157, 143],
        grain: 0.42,
        rim: 0.7,
        lies: (s) => s.small * 0.8 + s.mid * 0.75 + bare(s) * 1.9 - 0.95,
        body: [
          { shape: 'pebbles', share: 0.16, ramp: SCREE, size: [0.5, 1] },
          { shape: 'moss', share: 0.05, ramp: LICHEN, size: [0.4, 0.7], gather: 1.4 },
          { shape: 'sward', share: (s) => 0.1 * (1 - bare(s)), ramp: TURF, size: [0.6, 0.8] },
        ],
        finds: [
          { shape: 'bedrock', share: 0.5, ramp: SCREE, size: [0.6, 1.15], gather: 1.7 },
          { shape: 'stone', share: 0.14, ramp: SCREE, size: [0.6, 1.1], gather: 2 },
        ],
      },
    ],
  };
};
