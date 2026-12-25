/** The red country's ground: red sand, orange dust on the rises, dark gravel, cracked washes. */
import { Material } from '../landscapeModel';
import type { LandBook } from './ground';
import { defineStroke, type Ramp } from './strokes';

const SAND: Ramp = [
    [142, 70, 42],
    [204, 118, 70],
    [238, 172, 116],
  ],
  GRAVEL: Ramp = [
    [96, 46, 34],
    [166, 94, 66],
    [226, 158, 114],
  ],
  SAGE: Ramp = [
    [74, 82, 58],
    [136, 142, 100],
    [192, 192, 146],
  ];

/** A stone of the red country: a lit top, one side in half light, one in deep shade, its shadow beside it. */
defineStroke('redstone', [9, 7, 11, 5], (pen, roll, s) => {
  const one = (cx: number, cy: number, w: number, h: number) => {
    const at = (x: number, y: number): [number, number] => [
        cx + w * x * (0.84 + 0.32 * roll()),
        cy + h * y * (0.86 + 0.28 * roll()),
      ],
      l = at(-0.5, -0.3),
      tl = at(-0.26, -0.78),
      tr = at(0.24, -0.84),
      r = at(0.5, -0.4),
      br = at(0.44, 0.08),
      b = at(0.02, 0.28),
      bl = at(-0.44, 0.1),
      m = at(0.1, -0.2),
      wide = (p: readonly [number, number]): [number, number] => [
        cx + (p[0] - cx) * 1.07,
        cy + (p[1] - cy + h * 0.2) * 1.09 - h * 0.2,
      ];
    pen.shade(cx + w * 0.3, cy + h * 0.16, w * 0.72, h * 0.42, 0.75);
    pen.poly([l, tl, tr, r, br, b, bl].map(wide), 0.0);
    pen.poly([l, tl, tr, r, br, b, bl], 0.16);
    pen.poly([l, tl, tr, r, m], 0.92);
    pen.poly([l, m, b, bl], 0.56);
  };
  if (roll() < 0.55) one(-6 * s, 1.4 * s, 3.4 * s, 2.4 * s);
  if (roll() < 0.4) one(5.6 * s, 2 * s, 2.6 * s, 1.9 * s);
  one(0, 0, (6.4 + roll() * 4) * s, (4.6 + roll() * 2.4) * s);
});

export const mesa: LandBook = () => ({
  light: 1.3,
  edge: 'drifts',
  layers: [
    {
      surface: Material.Desert,
      tone: [202, 128, 86],
      grain: 0.8,
      body: [{ shape: 'ripple', share: 0.03, ramp: SAND, size: [0.6, 1], cover: 0.5, gather: 3 }],
      finds: [
        { shape: 'stalks', share: 0.1, ramp: SAGE, size: [0.8, 1.2], gather: 3 },
        { shape: 'redstone', share: 0.045, ramp: GRAVEL, size: [0.7, 1.3], gather: 3 },
      ],
    },
    {
      surface: Material.Sand,
      tone: [228, 162, 110],
      grain: 1.1,
      rim: 0.5,
      lies: (s) => s.form * 1.8 + s.small * 0.3 - 0.7,
      finds: [{ shape: 'ripple', share: 0.3, ramp: SAND, size: [1, 1.5], cover: 0.6, gather: 4 }],
    },
    {
      surface: Material.Desert,
      tone: [170, 92, 60],
      grain: 1,
      rim: -0.6,
      lies: (s) => -s.form * 1.8 + s.small * 0.45 + s.stone * 1.2 - 0.62,
      body: [{ shape: 'pebbles', share: 0.12, ramp: GRAVEL, size: [0.4, 0.8], gather: 1.7 }],
      finds: [{ shape: 'redstone', share: 0.11, ramp: GRAVEL, size: [0.6, 1.4], gather: 2.4 }],
    },
    {
      surface: Material.Sand,
      tone: [184, 108, 72],
      grain: 0.5,
      rim: -0.3,
      lies: (s) => -s.form * 1.6 - s.big * 0.5 - s.grass - 1.42 - (1 - s.calm),
    },
  ],
});
