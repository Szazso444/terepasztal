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
    [112, 62, 46],
    [172, 104, 74],
    [240, 184, 142],
  ],
  CLAY: Ramp = [
    [132, 74, 52],
    [200, 126, 86],
    [234, 170, 124],
  ],
  SAGE: Ramp = [
    [74, 82, 58],
    [136, 142, 100],
    [192, 192, 146],
  ];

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
        { shape: 'stone', share: 0.06, ramp: GRAVEL, size: [0.7, 1.3], gather: 3 },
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
      finds: [{ shape: 'stone', share: 0.2, ramp: GRAVEL, size: [0.7, 1.4], gather: 2.4 }],
    },
    {
      surface: Material.Sand,
      tone: [176, 104, 70],
      grain: 0.6,
      rim: -1.2,
      fray: 0.6,
      lies: (s) => -s.form * 1.6 - s.big * 0.5 - s.grass - 1.1 - (1 - s.calm),
      body: [{ shape: 'plates', share: 0.8, ramp: CLAY, size: [0.75, 1.1], cover: 0.9 }],
    },
  ],
});
