/** The marsh's ground: moss, sedge on the humps, black mud and standing water in the hollows. */
import { Material } from '../landscapeModel';
import type { LandBook } from './ground';
import type { Ramp } from './strokes';

const MOSS: Ramp = [
    [50, 62, 30],
    [108, 112, 48],
    [168, 162, 76],
  ],
  SEDGE: Ramp = [
    [64, 74, 34],
    [134, 136, 60],
    [196, 186, 98],
  ],
  DARK: Ramp = [
    [24, 40, 34],
    [58, 80, 48],
    [112, 126, 66],
  ],
  WATER: Ramp = [
    [30, 34, 28],
    [44, 78, 76],
    [134, 172, 160],
  ];

export const swamp: LandBook = (season) => {
  const autumn = season === 'autumn',
    // the marsh dries a little in summer, and stands full in spring
    wet = season === 'spring' ? 0.14 : season === 'summer' ? 0 : 0.07;
  return {
    light: 0.9,
    layers: [
      {
        surface: Material.Swamp,
        tone: autumn ? [122, 104, 50] : [100, 106, 50],
        grain: 0.7,
        blades: 0.5,
        body: [
          { shape: 'moss', share: 0.2, ramp: MOSS, size: [0.7, 1.1], gather: 1.5 },
          { shape: 'sward', share: 0.28, ramp: MOSS, size: [0.8, 1.2] },
          { shape: 'leaves', share: 0.1, ramp: DARK, size: [0.6, 1], gather: 1.7 },
        ],
        finds: [
          { shape: 'puddle', share: 0.3 + wet, ramp: WATER, size: [0.8, 1.4], gather: 2.4 },
          { shape: 'tuft', share: 0.3, ramp: SEDGE, size: [0.8, 1.2], gather: 2 },
        ],
      },
      {
        // sedge and cotton grass on the humps
        surface: Material.Grass,
        tone: [134, 134, 60],
        grain: 0.6,
        blades: 0.9,
        rim: 0.8,
        lies: (s) => s.form * 1.7 + s.small * 0.5 - s.water * 0.6 - 0.8,
        body: [
          { shape: 'sward', share: 0.36, ramp: SEDGE, size: [0.8, 1.2] },
          { shape: 'stalks', share: 0.12, ramp: SEDGE, size: [0.7, 1.1], gather: 1.4 },
        ],
        finds: [{ shape: 'tuft', share: 0.4, ramp: SEDGE, size: [0.9, 1.3], gather: 2 }],
      },
      {
        // black mud
        surface: Material.Bank,
        tone: [72, 74, 48],
        grain: 0.3,
        rim: -0.8,
        lies: (s) => -s.mid * 0.9 - s.small * 0.9 + s.water * 0.3 + wet - 0.36,
        body: [
          { shape: 'leaves', share: 0.13, ramp: DARK, size: [0.6, 1], gather: 1.4 },
          { shape: 'moss', share: 0.12, ramp: MOSS, size: [0.7, 1], gather: 1.5 },
          { shape: 'sward', share: 0.1, ramp: DARK, size: [0.8, 1.1] },
        ],
        finds: [
          { shape: 'puddle', share: 0.3 + wet, ramp: WATER, size: [0.8, 1.3], gather: 2 },
          { shape: 'tuft', share: 0.24, ramp: SEDGE, size: [0.8, 1.2], gather: 1.8 },
          {
            shape: 'twig',
            share: 0.08,
            ramp: [
              [28, 24, 20],
              [84, 70, 52],
              [146, 128, 98],
            ],
          },
        ],
      },
      {
        // still water, ankle deep: it can be built on like all the rest
        surface: Material.Swamp,
        tone: [48, 80, 76],
        grain: 0.12,
        rim: -1.6,
        fray: 0.7,
        lies: (s) => -s.mid * 0.8 - s.small * 1.2 - s.big * 0.3 + wet - 0.8 - (1 - s.calm),
        body: [{ shape: 'puddle', share: 0.02, ramp: WATER, size: [0.6, 0.9], cover: 0.5 }],
        finds: [
          { shape: 'moss', share: 0.16, ramp: MOSS, size: [0.9, 1.4] },
          { shape: 'tuft', share: 0.24, ramp: SEDGE, size: [0.8, 1.3], gather: 1.6 },
        ],
      },
    ],
  };
};
