/** The cold country's ground: olive moss and heath, pale lichen on the rises, dark bilberry in the hollows. */
import { Material } from '../landscapeModel';
import type { LandBook } from './ground';
import type { Ramp } from './strokes';

const HEATH: Ramp = [
    [58, 72, 42],
    [116, 122, 64],
    [172, 168, 92],
  ],
  LICHEN: Ramp = [
    [106, 112, 86],
    [176, 178, 142],
    [226, 224, 190],
  ],
  BILBERRY: Ramp = [
    [26, 50, 40],
    [58, 90, 58],
    [112, 138, 82],
  ],
  NEEDLES: Ramp = [
    [58, 42, 30],
    [120, 88, 54],
    [172, 134, 86],
  ],
  STONES: Ramp = [
    [72, 78, 78],
    [138, 142, 134],
    [204, 204, 188],
  ];

export const taiga: LandBook = (season) => {
  const autumn = season === 'autumn',
    // bilberry and dwarf birch go red in autumn
    berry: Ramp = autumn
      ? [
          [74, 30, 26],
          [158, 66, 42],
          [214, 126, 66],
        ]
      : BILBERRY;
  return {
    layers: [
      {
        surface: Material.Swamp,
        tone: autumn ? [136, 116, 60] : [112, 120, 66],
        grain: 0.5,
        blades: 0.45,
        body: [
          { shape: 'sward', share: 0.3, ramp: HEATH, size: [0.7, 1.05], cover: 0.9 },
          { shape: 'moss', share: 0.14, ramp: HEATH, size: [0.6, 1], gather: 1.6 },
          { shape: 'leaves', share: 0.1, ramp: berry, size: [0.6, 0.9], gather: 1.8 },
        ],
        finds: [
          { shape: 'stone', share: 0.05, ramp: STONES, size: [0.7, 1.3], gather: 3 },
          {
            shape: 'blossom',
            share: season === 'spring' ? 0.05 : 0.2,
            ramp: [
              [52, 46, 44],
              [92, 96, 62],
              [136, 132, 84],
              [178, 112, 160],
            ],
            size: [0.8, 1.2],
            gather: 4,
          },
        ],
      },
      {
        // reindeer lichen and stone on the dry backs
        surface: Material.Moraine,
        tone: [164, 164, 122],
        grain: 0.28,
        rim: 0.5,
        lies: (s) => s.form * 1.8 + s.small * 0.45 + s.stone * 0.7 - s.wood * 1.2 - 0.74,
        body: [
          { shape: 'moss', share: 0.24, ramp: LICHEN, size: [0.6, 1], cover: 0.9 },
          { shape: 'sward', share: 0.16, ramp: HEATH, size: [0.6, 0.9] },
          { shape: 'pebbles', share: 0.05, ramp: STONES, size: [0.5, 0.8], gather: 2 },
        ],
        finds: [{ shape: 'stone', share: 0.24, ramp: STONES, size: [0.7, 1.4], gather: 2.4 }],
      },
      {
        // bilberry and deep moss in the hollows
        surface: Material.Forest,
        tone: autumn ? [106, 74, 48] : [70, 94, 58],
        grain: 0.6,
        blades: 0.3,
        lies: (s) => -s.form * 1.8 + s.small * 0.4 + s.water * 0.9 + s.marsh - 0.62,
        body: [
          { shape: 'leaves', share: 0.32, ramp: berry, size: [0.7, 1.1] },
          { shape: 'moss', share: 0.16, ramp: BILBERRY, size: [0.7, 1.1], gather: 1.5 },
        ],
        finds: [
          { shape: 'tuft', share: 0.2, ramp: HEATH, size: [0.8, 1.1], gather: 2 },
          { shape: 'moss', share: 0.2, ramp: BILBERRY, size: [1, 1.5], gather: 3 },
        ],
      },
      {
        // the needles under the trees
        surface: Material.Forest,
        tone: [104, 80, 52],
        grain: 0.4,
        rim: -0.4,
        lies: (s) => s.wood * 2.6 + s.small * 0.4 - 0.9,
        body: [
          { shape: 'needles', share: 0.3, ramp: NEEDLES, size: [0.8, 1.1] },
          { shape: 'leaves', share: 0.12, ramp: berry, size: [0.6, 0.9], gather: 1.7 },
          { shape: 'moss', share: 0.08, ramp: BILBERRY, size: [0.7, 1], gather: 2 },
        ],
        finds: [{ shape: 'twig', share: 0.2, ramp: NEEDLES, size: [0.8, 1.2] }],
      },
    ],
  };
};
