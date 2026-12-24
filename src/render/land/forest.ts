/** The wood's ground: leaf litter, moss and low green under the trees, open glades of soft grass. */
import { Material } from '../landscapeModel';
import type { LandBook } from './ground';
import type { Ramp, RGB } from './strokes';

const LEAVES: Ramp = [
    [54, 34, 24],
    [128, 78, 40],
    [198, 134, 66],
  ],
  GREEN: Ramp = [
    [26, 46, 30],
    [62, 88, 44],
    [120, 138, 64],
  ],
  MOSS: Ramp = [
    [42, 58, 28],
    [96, 108, 44],
    [158, 156, 68],
  ],
  GLADE: Ramp = [
    [54, 80, 36],
    [110, 126, 50],
    [168, 166, 74],
  ],
  DEEP: Ramp = [
    [36, 66, 36],
    [80, 108, 46],
    [140, 154, 66],
  ],
  WOOD: Ramp = [
    [38, 28, 22],
    [106, 80, 56],
    [168, 138, 100],
  ],
  STONES: Ramp = [
    [62, 66, 56],
    [124, 126, 106],
    [184, 182, 150],
  ];
const heads = (bloom: RGB): Ramp => [[30, 54, 32], [70, 98, 46], [130, 146, 68], bloom];

export const forest: LandBook = (season) => {
  const autumn = season === 'autumn',
    spring = season === 'spring',
    fall: Ramp = autumn
      ? [
          [92, 40, 22],
          [188, 92, 34],
          [236, 164, 62],
        ]
      : LEAVES,
    // autumn's leaves lie thick, and out on the glades too
    thick = autumn ? 0.4 : 0.2;
  return {
    light: 0.9,
    layers: [
      {
        surface: Material.Forest,
        tone: autumn ? [112, 78, 42] : [88, 74, 44],
        grain: 0.8,
        blades: 0.1,
        body: [
          { shape: 'litter', share: thick, ramp: fall, size: [0.7, 1] },
          { shape: 'leaves', share: 0.13, ramp: GREEN, size: [0.6, 1], gather: 1.6 },
          { shape: 'moss', share: 0.06, ramp: MOSS, size: [0.6, 0.9], gather: 2 },
        ],
        finds: [
          { shape: 'twig', share: 0.16, ramp: WOOD, size: [0.8, 1.2] },
          { shape: 'moss', share: 0.16, ramp: MOSS, size: [0.9, 1.4], gather: 3 },
          { shape: 'stone', share: 0.05, ramp: STONES, size: [0.7, 1.2], gather: 3 },
          { shape: 'flowers', share: spring ? 0.4 : 0.05, ramp: heads([244, 240, 232]), gather: 3 },
        ],
      },
      {
        // moss and low green where it stays damp
        surface: Material.Forest,
        tone: [76, 92, 44],
        grain: 0.75,
        blades: 0.35,
        lies: (s) => -s.form * 1.5 + s.small * 0.5 + s.water * 1.2 - 0.42,
        rim: 0.7,
        body: [
          { shape: 'leaves', share: 0.24, ramp: GREEN, size: [0.6, 1.05] },
          { shape: 'moss', share: 0.2, ramp: MOSS, size: [0.7, 1.1], gather: 1.7 },
          { shape: 'litter', share: thick * 0.4, ramp: fall, size: [0.7, 1] },
        ],
        finds: [
          { shape: 'tuft', share: 0.26, ramp: GREEN, size: [0.8, 1.2], gather: 2 },
          { shape: 'stone', share: 0.06, ramp: STONES, size: [0.7, 1.3], gather: 3 },
          {
            shape: 'flowers',
            share: spring ? 0.35 : 0.05,
            ramp: heads([176, 160, 232]),
            gather: 3,
          },
        ],
      },
      {
        // the open land of a forest country: grass between the woods
        surface: Material.Grass,
        tone: autumn ? [140, 128, 52] : [116, 128, 50],
        grain: 0.65,
        blades: 0.8,
        lies: (s) => 1.3 - s.wood * 2.5 + s.small * 0.3 + s.form * 0.25 - s.stone * 0.3,
        body: [
          { shape: 'sward', share: 0.42, ramp: GLADE, size: [0.8, 1.2], cover: 0.9 },
          { shape: 'sward', share: 0.12, ramp: MOSS, size: [0.8, 1.1], gather: 1.2 },
          { shape: 'leaves', share: 0.06, ramp: GREEN, size: [0.6, 0.9], gather: 2.4 },
          { shape: 'litter', share: autumn ? 0.16 : 0.02, ramp: fall, size: [0.6, 0.9], gather: 2 },
        ],
        finds: [
          { shape: 'tuft', share: 0.22, ramp: GLADE, size: [0.7, 1.1], gather: 2.2 },
          {
            shape: 'flowers',
            share: spring ? 0.45 : 0.16,
            ramp: heads([240, 226, 150]),
            gather: 2.8,
          },
          { shape: 'moss', share: 0.08, ramp: MOSS, size: [0.8, 1.2], gather: 3 },
        ],
      },
      {
        // deep green in its hollows
        surface: Material.Grass,
        tone: autumn ? [104, 106, 46] : [78, 106, 46],
        grain: 0.7,
        blades: 0.9,
        lies: (s) => -s.form * 2 + s.small * 0.3 + s.water * 0.8 - s.wood * 1.5 - 0.35,
        body: [
          { shape: 'sward', share: 0.36, ramp: DEEP, size: [0.9, 1.3] },
          { shape: 'leaves', share: 0.13, ramp: GREEN, size: [0.7, 1], gather: 1.5 },
          { shape: 'litter', share: autumn ? 0.1 : 0.01, ramp: fall, size: [0.6, 0.9], gather: 2 },
        ],
        finds: [
          { shape: 'tuft', share: 0.3, ramp: DEEP, size: [0.8, 1.2], gather: 2.2 },
          {
            shape: 'flowers',
            share: spring ? 0.4 : 0.12,
            ramp: heads([188, 176, 236]),
            gather: 2.6,
          },
        ],
      },
      {
        // and its thin, light grass on the rises
        surface: Material.Grass,
        tone: [156, 150, 62],
        grain: 0.5,
        blades: 0.5,
        rim: 0.4,
        lies: (s) => s.form * 1.7 + s.small * 0.3 - s.wood * 2.6 - 0.36,
        body: [
          { shape: 'sward', share: 0.4, ramp: GLADE, size: [0.7, 1.1], cover: 0.8 },
          {
            shape: 'sward',
            share: 0.18,
            ramp: [
              [116, 112, 46],
              [182, 168, 72],
              [220, 202, 104],
            ],
            gather: 1.2,
          },
        ],
        finds: [{ shape: 'stone', share: 0.05, ramp: STONES, size: [0.6, 1.1], gather: 3 }],
      },
    ],
  };
};
