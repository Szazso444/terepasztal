/** The desert's ground: blown sand, pale crests, red gravel in the hollows, cracked clay in the deepest. */
import { Material } from '../landscapeModel';
import type { LandBook } from './ground';
import type { Ramp } from './strokes';

const SAND: Ramp = [
    [192, 148, 98],
    [230, 196, 140],
    [252, 234, 190],
  ],
  GRAVEL: Ramp = [
    [128, 88, 62],
    [188, 142, 102],
    [246, 218, 176],
  ],
  CLAY: Ramp = [
    [156, 114, 78],
    [216, 178, 130],
    [244, 216, 170],
  ],
  STRAW: Ramp = [
    [138, 112, 56],
    [198, 168, 88],
    [236, 212, 132],
  ];

export const desert: LandBook = (season) => {
  const green = season === 'spring' ? 0.12 : 0.03;
  return {
    light: 1.3,
    edge: 'drifts',
    layers: [
      {
        surface: Material.Desert,
        tone: [230, 198, 144],
        grain: 0.7,
        body: [
          { shape: 'ripple', share: 0.035, ramp: SAND, size: [0.6, 1], cover: 0.5, gather: 3.4 },
        ],
        finds: [
          { shape: 'ripple', share: 0.3, ramp: SAND, size: [1, 1.5], cover: 0.6, gather: 5 },
          { shape: 'stalks', share: green, ramp: STRAW, size: [0.8, 1.1], gather: 3 },
        ],
      },
      {
        // the crests: pale, dry, swept clean
        surface: Material.Sand,
        tone: [246, 222, 174],
        grain: 1.1,
        rim: 0.55,
        lies: (s) => s.form * 1.8 + s.small * 0.25 - s.water * 1.5 - s.grass * 0.8 - 0.7,
        body: [
          { shape: 'ripple', share: 0.05, ramp: SAND, size: [0.7, 1.1], cover: 0.55, gather: 3 },
        ],
        finds: [{ shape: 'ripple', share: 0.4, ramp: SAND, size: [1, 1.5], cover: 0.7, gather: 4 }],
      },
      {
        // gravel where the wind has taken the sand
        surface: Material.Desert,
        tone: [208, 166, 120],
        grain: 1,
        rim: -0.6,
        lies: (s) => -s.form * 1.8 + s.small * 0.45 + s.stone * 1.2 - 0.66,
        body: [
          { shape: 'pebbles', share: 0.13, ramp: GRAVEL, size: [0.4, 0.8], gather: 1.7 },
          { shape: 'stalks', share: 0.03, ramp: STRAW, size: [0.6, 0.9], gather: 2 },
        ],
        finds: [
          { shape: 'stone', share: 0.1, ramp: GRAVEL, size: [0.6, 1.2], gather: 2.4 },
          { shape: 'stalks', share: 0.1 + green, ramp: STRAW, size: [0.8, 1.2], gather: 2 },
        ],
      },
      {
        // dry grass comes out over the sand from the green country beside it
        surface: Material.Grass,
        tone: season === 'winter' ? [186, 168, 112] : [190, 176, 92],
        grain: 0.5,
        fray: 1.3,
        lies: (s) => (s.grass + s.wood + s.marsh) * 1.9 + s.small * 0.6 - s.form * 0.3 - 0.78,
        body: [
          { shape: 'sward', share: 0.4, ramp: STRAW, size: [0.7, 1.1] },
          { shape: 'stalks', share: 0.1, ramp: STRAW, size: [0.7, 1] },
        ],
        finds: [{ shape: 'tuft', share: 0.3, ramp: STRAW, size: [0.7, 1], gather: 1.6 }],
      },
      {
        // a dried pan: clay in the heart of a wide hollow
        surface: Material.Sand,
        tone: [196, 154, 108],
        grain: 0.6,
        rim: -1.2,
        fray: 0.6,
        lies: (s) => -s.form * 1.5 - s.big * 0.5 - s.grass - 1.12 - (1 - s.calm),
        body: [{ shape: 'plates', share: 0.8, ramp: CLAY, size: [0.75, 1.1], cover: 0.9 }],
      },
    ],
  };
};
