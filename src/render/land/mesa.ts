/** The red country's ground: red sand, orange dust on the rises, dark gravel, cracked washes. */
import { Material } from '../landscapeModel';
import type { LandBook } from './ground';
import type { Ramp } from './strokes';

const SAND: Ramp = [
    [142, 70, 42],
    [204, 118, 70],
    [238, 172, 116],
  ],
  GRAVEL: Ramp = [
    [96, 46, 34],
    [166, 94, 66],
    [226, 158, 114],
  ];

export const mesa: LandBook = () => ({
  light: 1.05,
  edge: 'patches',
  layers: [
    {
      surface: Material.Desert,
      tone: [202, 128, 86],
      grain: 0.55,
      body: [
        { shape: 'ripple', share: 0.012, ramp: SAND, size: [0.7, 1.6], cover: 0.4, gather: 5 },
      ],
      // tufts and loose blocks are things that stand there (places/mesa.ts)
    },
    {
      surface: Material.Sand,
      tone: [214, 143, 96],
      grain: 0.7,
      rim: 0.3,
      lies: (s) => s.form * 1.8 + s.small * 0.3 - 0.7,
      finds: [{ shape: 'ripple', share: 0.1, ramp: SAND, size: [1, 2.2], cover: 0.5, gather: 6 }],
    },
    {
      surface: Material.Desert,
      tone: [181, 102, 67],
      grain: 0.5,
      rim: -0.6,
      lies: (s) => -s.form * 1.8 + s.small * 0.45 + s.stone * 1.2 - 0.62,
      body: [{ shape: 'pebbles', share: 0.05, ramp: GRAVEL, size: [0.4, 1.1], gather: 4.5 }],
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
