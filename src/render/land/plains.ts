/** The grassland's ground: meadow, lush grass in the hollows, straw on the rises, worn earth. */
import { Material } from '../landscapeModel';
import type { LandBook } from './ground';
import type { Ramp, RGB } from './strokes';

const MEADOW: Ramp = [
    [84, 106, 42],
    [142, 150, 56],
    [194, 186, 78],
  ],
  LUSH: Ramp = [
    [38, 70, 38],
    [80, 110, 46],
    [138, 154, 66],
  ],
  STRAW: Ramp = [
    [122, 120, 48],
    [186, 174, 78],
    [226, 210, 118],
  ],
  DOCK: Ramp = [
    [34, 62, 38],
    [70, 104, 50],
    [128, 148, 70],
  ],
  STONES: Ramp = [
    [86, 80, 66],
    [156, 146, 120],
    [214, 200, 168],
  ];
const heads = (bloom: RGB): Ramp => [[58, 84, 40], [116, 130, 52], [176, 172, 78], bloom];

export const plains: LandBook = (season) => {
  const spring = season === 'spring',
    autumn = season === 'autumn',
    // what is in flower: gathered in the hollows in spring, thinner later in the year
    flowers = spring ? 0.5 : season === 'summer' ? 0.3 : autumn ? 0.08 : 0;
  return {
    layers: [
      {
        surface: Material.Grass,
        tone: [136, 144, 56],
        grain: 0.55,
        blades: 0.55,
        body: [
          { shape: 'sward', share: 0.42, ramp: MEADOW, size: [0.8, 1.2], cover: 0.85 },
          { shape: 'sward', share: 0.2, ramp: LUSH, size: [0.8, 1.1], gather: 1.3, cover: 0.75 },
          { shape: 'sward', share: 0.12, ramp: STRAW, size: [0.8, 1], gather: 1.1, cover: 0.8 },
        ],
        finds: [
          { shape: 'flowers', share: flowers, ramp: heads([246, 240, 218]), gather: 3.2 },
          { shape: 'tuft', share: 0.16, ramp: LUSH, size: [0.7, 1], gather: 2.4 },
          { shape: 'stone', share: 0.015, ramp: STONES, size: [0.6, 1] },
        ],
      },
      {
        // straw and thin grass on the rises, and toward dry country
        surface: Material.Grass,
        tone: autumn ? [184, 162, 74] : [174, 166, 70],
        grain: 0.5,
        blades: 0.2,
        lies: (s) =>
          s.form * 1.7 + s.small * 0.35 + s.sand * 1.5 - s.wood * 1.4 - s.cold * 1.6 - 0.78,
        rim: 0.4,
        body: [
          { shape: 'sward', share: 0.44, ramp: STRAW, size: [0.7, 1.05], cover: 0.85 },
          { shape: 'stalks', share: 0.1, ramp: STRAW, size: [0.6, 0.9], gather: 1.6 },
          { shape: 'sward', share: 0.1, ramp: MEADOW, size: [0.7, 1], gather: 1.2 },
        ],
        finds: [
          { shape: 'stalks', share: 0.2, ramp: STRAW, size: [0.9, 1.2], gather: 2 },
          { shape: 'stone', share: 0.05, ramp: STONES, size: [0.6, 1.1], gather: 3 },
          { shape: 'flowers', share: flowers * 0.5, ramp: heads([236, 196, 70]), gather: 3 },
        ],
      },
      {
        // deep grass where the wet gathers, beside water and under the edge of a wood
        surface: Material.Grass,
        tone: autumn ? [104, 112, 46] : [80, 110, 46],
        grain: 0.7,
        blades: 0.9,
        lies: (s) =>
          -s.form * 1.9 +
          s.small * 0.3 +
          s.water * 1.1 +
          s.marsh * 1.2 +
          s.wood * 1.3 +
          s.cold * 1.3 -
          s.sand * 2 -
          0.55,
        body: [
          { shape: 'sward', share: 0.4, ramp: LUSH, size: [0.9, 1.3] },
          { shape: 'leaves', share: 0.12, ramp: DOCK, size: [0.6, 0.9], gather: 1.4 },
          { shape: 'tuft', share: 0.09, ramp: LUSH, size: [0.6, 0.85], gather: 1.7 },
        ],
        finds: [
          { shape: 'tuft', share: 0.28, ramp: LUSH, size: [0.8, 1.15], gather: 2.2 },
          { shape: 'flowers', share: flowers, ramp: heads([238, 214, 92]), gather: 2.6 },
          { shape: 'leaves', share: 0.16, ramp: DOCK, size: [0.9, 1.2], gather: 2 },
        ],
      },
      {
        // bare earth, small and seldom: on a dry rise and where the desert begins
        surface: Material.Bank,
        tone: [186, 152, 96],
        grain: 0.34,
        rim: -0.8,
        lies: (s) =>
          s.small + s.form * 0.9 + s.sand * 2.1 - s.wood * 2 - s.water - 1.34 - (1 - s.calm),
        body: [
          { shape: 'pebbles', share: 0.05, ramp: STONES, size: [0.5, 0.8] },
          { shape: 'sward', share: 0.12, ramp: STRAW, size: [0.6, 0.9] },
        ],
        finds: [{ shape: 'stone', share: 0.1, ramp: STONES, size: [0.6, 1] }],
      },
    ],
  };
};
