/**
 * What stands in the red country: cactus and sage gathered in stands with bare ground between them,
 * red rock in towers and falls, and what people left there: a water stop with its windpump, a
 * wagon that went no further, a mine, a camp, a telegraph line that carries nothing.
 */
import type { Drift, Place, PlaceBook, PlacePiece } from '../places';

const m = (
  id: string,
  x: number,
  y: number,
  more: Partial<Omit<PlacePiece, 'id' | 'x' | 'y'>> = {},
): PlacePiece => ({ id: `land_mesa/${id}`, x, y, ...more });

/** What people left: each tells of who was here. */
const LEFT: readonly Place[] = [
  {
    name: 'water stop',
    weight: 1.5,
    fits: (s) => !s.stone,
    whole: 2,
    pieces: [
      m('water_tower', -0.35, -0.3),
      m('windpump', 0.75, -0.55),
      { id: 'dressing/barrels', x: 0.45, y: 0.45 },
      m('bunchgrass', -0.75, 0.35),
      m('sagebrush_small', -0.45, 0.72),
      m('prickly_pear', 1.25, 0.2, { odds: 0.7 }),
      m('sagebrush', -1.15, -0.5, { odds: 0.7 }),
    ],
  },
  {
    name: 'the wagon that stayed',
    weight: 1.3,
    fits: () => true,
    whole: 1,
    pieces: [
      m('wagon_wreck', 0, 0),
      m('skull', 0.45, 1.05),
      m('ocotillo', -0.95, -0.35),
      m('bunchgrass', 0.75, -0.35),
      m('bunchgrass_small', -0.55, 0.65),
      m('tumbleweed_rest', 1.05, 0.35, { odds: 0.8 }),
    ],
  },
  {
    name: 'mine',
    weight: 2.2,
    fits: () => true,
    whole: 2,
    pieces: [
      m('mine', 0.1, -0.55),
      m('ore_cart', -0.05, 0.42),
      m('red_boulders', 1.0, -0.85, { scale: 0.8 }),
      m('rockfall_x', -0.75, -1.05, { scale: 0.62 }),
      m('red_stones', 0.7, 0.35),
      { id: 'dressing/barrels', x: 0.95, y: -0.05, scale: 0.9, odds: 0.7 },
      m('sagebrush_small', -0.8, 0.2),
    ],
  },
  {
    name: 'camp',
    weight: 1.6,
    fits: () => true,
    whole: 1,
    pieces: [
      m('camp', 0.1, 0.1),
      m('red_boulders', -0.85, -0.55, { scale: 0.9 }),
      m('saguaro_old', 0.55, -0.85),
      m('bunchgrass', -0.75, 0.45),
      m('sagebrush', 1.05, 0.1, { odds: 0.8 }),
      m('barrel_cacti', 0.3, 0.95, { odds: 0.7 }),
    ],
  },
  {
    name: 'dead line',
    weight: 1.1,
    fits: (s) => !s.stone,
    whole: 2,
    pieces: [
      m('telegraph', -1.2, 0.1),
      m('telegraph', 1.2, 0.1, { flip: true, scale: 0.95 }),
      m('bunchgrass_small', -1.0, 0.35),
      m('sagebrush', 0.1, 0.05),
      m('tumbleweed_rest', 1.1, 0.42),
      m('red_stones', -0.4, -0.4, { odds: 0.6 }),
    ],
  },
  {
    name: 'faded sign',
    weight: 0.9,
    fits: () => true,
    whole: 1,
    pieces: [
      m('faded_sign', 0, 0),
      m('skull', 0.35, 0.62),
      m('prickly_pear', 0.65, -0.35),
      m('bunchgrass', -0.55, 0.15),
    ],
  },
  {
    name: 'bones',
    weight: 1.1,
    fits: () => true,
    whole: 2,
    pieces: [
      m('bleached_juniper', -0.25, -0.3),
      m('skull', 0.4, 0.35, { scale: 1.1 }),
      m('red_stones', -0.55, 0.45, { scale: 0.9 }),
      m('bunchgrass_small', 0.45, -0.35),
    ],
  },
];

/** What grew and what the rock left standing. */
const WILD: readonly Place[] = [
  {
    name: 'saguaros',
    weight: 3,
    fits: (s) => s.form < 0.6,
    whole: 2,
    pieces: [
      m('saguaro_old', 0, -0.1),
      m('saguaro', 0.75, -0.5),
      m('saguaro_stand', -0.75, 0.15, { scale: 0.92, odds: 0.75 }),
      m('saguaro_young', 0.4, 0.35),
      m('saguaro_young', 0.95, 0.1, { scale: 0.8, odds: 0.7 }),
      m('prickly_pear', 0.1, 0.68),
      m('barrel_cacti', -0.35, 0.7, { odds: 0.7 }),
      m('bunchgrass', 0.25, -0.72),
      m('sagebrush_small', 0.75, 0.6),
    ],
  },
  {
    name: 'junipers',
    weight: 2,
    fits: (s) => s.form < 0.4,
    whole: 1,
    pieces: [
      m('twisted_juniper', 0, 0),
      m('twisted_juniper', 1.05, -0.6, { flip: true, scale: 0.82, odds: 0.8 }),
      m('sagebrush', -0.6, 0.4),
      m('sagebrush_small', 0.35, 0.55),
      m('red_boulders', -0.9, -0.55, { scale: 0.7 }),
      m('bunchgrass', 0.6, 0.1),
    ],
  },
  {
    name: 'garden',
    weight: 2,
    fits: (s) => s.form < 0.5,
    pieces: [
      m('ocotillo', -0.15, -0.35),
      m('yucca', 0.5, 0),
      m('yucca', -0.65, 0.2, { scale: 0.85, flip: true }),
      m('prickly_pear', 0.05, 0.45),
      m('barrel_cacti', 0.85, -0.45),
      m('red_stones', 0.65, 0.6, { scale: 0.85 }),
    ],
  },
  {
    name: 'stone towers',
    weight: 1.7,
    fits: (s) => !s.wood,
    whole: 1,
    pieces: [
      m('hoodoos', 0, 0),
      m('hoodoo', 1.15, -0.8, { scale: 0.8, odds: 0.5 }),
      m('red_stones', 0.35, 0.95),
      m('red_boulders', -1.05, 0.35, { scale: 0.7 }),
      m('sagebrush', 0.95, 0.35),
      m('bunchgrass', -0.45, 0.85),
    ],
  },
  {
    name: 'balanced rock',
    weight: 1.5,
    fits: (s) => !s.wood,
    whole: 1,
    pieces: [
      m('hoodoo', 0, 0),
      m('red_boulders', 0.8, -0.05, { scale: 0.75 }),
      m('red_stones', -0.1, 0.72),
      m('bunchgrass', -0.6, 0.15),
      m('yucca', 0.55, 0.6, { odds: 0.7 }),
    ],
  },
  {
    name: 'arch',
    weight: 0.9,
    fits: (s) => !s.wood && !s.stone,
    whole: 1,
    pieces: [
      m('rock_arch', 0, 0),
      m('red_stones', 0.95, 0.35),
      m('red_boulders', -0.35, 1.05, { scale: 0.65 }),
      m('sagebrush', -0.95, -0.35),
      m('bunchgrass', 0.55, 0.85),
    ],
  },
  {
    name: 'fallen blocks',
    weight: 1.6,
    fits: () => true,
    whole: 1,
    pieces: [
      m('tilted_block', 0, 0),
      m('red_boulders', 0.8, -0.4, { scale: 0.85 }),
      m('red_stones', 0.45, 0.55),
      m('bunchgrass', -0.55, 0.35),
      m('sagebrush_small', 0.1, 0.8),
    ],
  },
  {
    name: 'ledge',
    weight: 1.5,
    fits: () => true,
    whole: 1,
    pieces: [
      m('red_ledge', 0, 0),
      m('prickly_pear', 0.75, 0.35),
      m('red_stones', -0.35, 0.8, { scale: 0.9 }),
      m('saguaro', -0.6, -0.55, { odds: 0.7 }),
      m('bunchgrass_small', 0.8, -0.35),
    ],
  },
];

/** Nothing grows in the bed of a wash. */
const drift = (names: readonly string[], more: Omit<Drift, 'of'>): Drift => ({
  of: names.map((n) => `land_mesa/${n}`),
  ...more,
  where: (s) => (s.wash ? 0 : (more.where?.(s) ?? 1)),
});

export const MESA_PLACES: PlaceBook = {
  apart: 3,
  empty: 0.05,
  places: [...LEFT, ...WILD],
  drifts: [
    // what fell off a wall lies along its foot
    drift(['rockfall_x'], {
      across: 5,
      land: 0.5,
      thick: 0.7,
      size: [0.5, 0.85],
      where: (s) => (s.wallY ? 1 : 0),
    }),
    drift(['rockfall_y'], {
      across: 5,
      land: 0.5,
      thick: 0.7,
      size: [0.5, 0.85],
      where: (s) => (s.wallX ? 1 : 0),
    }),
    drift(['red_stones', 'red_boulders'], {
      across: 4,
      land: 0.5,
      thick: 1.6,
      size: [0.5, 0.8],
      where: (s) => (s.wallX || s.wallY ? 1 : 0),
    }),
    drift(['sagebrush', 'sagebrush_small', 'sagebrush'], {
      mixed: true,
      across: 7,
      land: 0.15,
      thick: 3.2,
      size: [0.75, 1.1],
      where: (s) => 0.9 - s.form,
    }),
    drift(['bunchgrass', 'bunchgrass_small'], {
      mixed: true,
      across: 6,
      land: 0.22,
      thick: 3.2,
      size: [0.75, 1.15],
      where: (s) => 0.8 - s.form * 0.8,
    }),
    drift(['saguaro', 'saguaro_old', 'saguaro_young'], {
      mixed: true,
      across: 7,
      land: 0.2,
      thick: 1.2,
      size: [0.75, 1.1],
      where: (s) => 0.95 - s.form,
    }),
    drift(['prickly_pear', 'yucca', 'barrel_cacti'], {
      across: 5,
      land: 0.14,
      thick: 1.8,
      size: [0.75, 1.05],
    }),
    // loose tufts between the stands, in twos and threes
    drift(['bunchgrass', 'bunchgrass_small', 'sagebrush_small', 'bunchgrass_small'], {
      mixed: true,
      across: 3.5,
      land: 0.34,
      thick: 1.3,
      size: [0.6, 1],
    }),
    drift(['red_stones'], { across: 6, land: 0.05, thick: 2, size: [0.55, 1] }),
  ],
};
