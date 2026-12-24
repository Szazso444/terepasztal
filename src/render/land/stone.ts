/** The high country's ground between the rocks: short alpine turf, scree, flowers in the lee. */
import { Material } from '../landscapeModel';
import type { LandBook } from './ground';
import type { Ramp } from './strokes';

const TURF: Ramp = [
    [84, 84, 50],
    [146, 138, 78],
    [198, 184, 116],
  ],
  SCREE: Ramp = [
    [82, 78, 72],
    [148, 140, 124],
    [212, 202, 180],
  ];

export const stone: LandBook = (season) => ({
  light: 0.5,
  edge: 'grit',
  layers: [
    {
      surface: Material.Alpine,
      tone: [152, 142, 96],
      grain: 0.75,
      blades: 0.3,
      body: [
        { shape: 'sward', share: 0.24, ramp: TURF, size: [0.7, 1] },
        { shape: 'pebbles', share: 0.05, ramp: SCREE, size: [0.5, 0.8], gather: 2 },
      ],
      finds: [
        { shape: 'stone', share: 0.12, ramp: SCREE, size: [0.7, 1.2], gather: 2.4 },
        {
          shape: 'blossom',
          share: season === 'spring' || season === 'summer' ? 0.12 : 0,
          ramp: [
            [60, 70, 44],
            [106, 116, 60],
            [160, 158, 90],
            [226, 150, 176],
          ],
          size: [0.6, 0.9],
          gather: 3,
        },
      ],
    },
    {
      surface: Material.HighRock,
      tone: [150, 142, 124],
      grain: 0.6,
      rim: -0.5,
      lies: (s) => s.small * 0.9 + s.mid * 0.6 - 0.72,
      body: [{ shape: 'pebbles', share: 0.12, ramp: SCREE, size: [0.5, 0.9] }],
      finds: [{ shape: 'stone', share: 0.24, ramp: SCREE, size: [0.7, 1.3], gather: 2 }],
    },
  ],
});
