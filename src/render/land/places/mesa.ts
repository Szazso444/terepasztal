/**
 * What stands in the red country: cactus, agave, sage and juniper, each by itself, where a little
 * water stays (mesaLush.ts) and bare ground elsewhere, red rock in towers and falls, and what people left there: a
 * water stop with its windpump, a wagon that went no further, a mine in a cliff, a camp, a telegraph
 * line that carries nothing. Where the places stand is mesaSites.ts's.
 */
import type { Drift, PlaceBook } from '../places';
import type { Site, SitePiece } from '../mesaSites';

const m = (
  id: string,
  x: number,
  y: number,
  more: Partial<Omit<SitePiece, 'id' | 'x' | 'y'>> = {},
): SitePiece => ({ id: `land_mesa/${id}`, x, y, ...more });

/** The order is the order they choose their ground in. */
export const MESA_SITES: readonly Site[] = [
  {
    name: 'mine',
    odds: 0.95,
    lush: [0, 1],
    whole: 1,
    wall: true,
    pieces: [m('adit_x', 0, -0.12), m('ore_cart', -0.125, 0.66, { scale: 0.86 })],
  },
  {
    name: 'water stop',
    low: true,
    odds: 1,
    lush: [0, 0.8],
    whole: 2,
    pieces: [
      m('water_tower', -0.35, -0.3),
      m('windpump', 0.75, -0.55),
      m('trodden_stop', 0.2, -0.42, {
        over: [
          [-1, 0],
          [1, -1],
          [0, -1],
          [0, 1],
          [1, 0],
        ],
      }),
      m('tuft_e', -0.78, -0.28, { scale: 0.7 }),
      m('stones_few', 0.05, 0.02, { scale: 0.75 }),
      m('tuft_d', 1.12, -0.42, { scale: 0.7 }),
      m('yucca_low', -1.05, 0.5),
      m('tuft_c', -0.35, 0.75),
      m('prickly_pear', 1.25, 0.35),
      m('tuft_b', 0.55, 0.45),
    ],
  },
  {
    name: 'stone towers',
    odds: 0.95,
    lush: [0, 0.75],
    whole: 1,
    pieces: [m('hoodoos', 0, 0), m('red_stones', 0.35, 0.95), m('tuft_c', -1.0, 0.5)],
    or: [
      [m('towers_a', 0, 0), m('yucca_low', -1.1, 0.6), m('tuft_a', 1.05, 0.35)],
      [m('towers_b', 0, 0), m('sage_wide', 1.2, 0.5), m('tuft_f', -1.0, 0.45)],
      [m('rock_tower', 0, 0), m('juniper_low', 1.3, 0.2), m('tuft_c', -1.1, 0.75)],
      [m('hoodoo_tall', 0, 0), m('agave_small', 0.75, 0.3), m('red_stones', -0.15, 0.7)],
    ],
  },
  // alone on the open floor, with room round it
  {
    name: 'the wagon that stayed',
    low: true,
    odds: 1,
    lush: [0, 0.05],
    whole: 1,
    open: true,
    by: 'water stop',
    pieces: [
      m('wagon_wreck', 0, 0),
      m('trodden_wagon', 0, 0, {
        over: [
          [0, -1],
          [0, -2],
        ],
      }),
      m('tuft_e', 0.42, 0.1, { scale: 0.75 }),
      m('stones_few', -0.35, 0.5, { scale: 0.8 }),
      m('skull', 0.35, 1.2),
      m('tuft_b', -0.85, -0.1),
      m('tumbleweed_rest', 1.2, -0.1),
    ],
  },
  {
    name: 'camp',
    odds: 1,
    lush: [0.1, 0.9],
    whole: 1,
    pieces: [
      m('camp', 0.1, 0.1),
      m('blocks_a', -0.85, -0.55),
      m('saguaro_old', 0.55, -0.85),
      m('tuft_a', -0.95, 0.55),
      m('sagebrush', 1.15, -0.05),
    ],
  },
  {
    name: 'bones',
    odds: 1,
    lush: [0, 0.35],
    whole: 2,
    pieces: [
      m('bleached_juniper', -0.25, -0.3),
      m('skull', 0.4, 0.45),
      m('tuft_a', -0.65, 0.55),
      m('blocks_b', 1.3, -1.25),
      m('yucca_low', -1.35, -1.0),
    ],
    or: [
      [
        m('bleached_low', 0.2, -0.3),
        m('skull', -0.35, 0.5),
        m('prickly_pear', -1.2, -1.2),
        m('tuft_b', -0.75, -1.3),
        m('blocks_c', 1.35, 1.2),
      ],
    ],
  },
  {
    name: 'faded sign',
    low: true,
    odds: 0.7,
    lush: [0, 0.5],
    whole: 1,
    pieces: [m('faded_sign', 0, 0), m('barrel_cacti', 0.65, -0.3), m('tuft_b', -0.55, 0.2)],
  },
  {
    name: 'arch',
    odds: 0.6,
    lush: [0, 0.6],
    whole: 1,
    pieces: [
      m('rock_arch', 0, 0),
      m('red_stones', 0.95, 0.35),
      m('yucca_low', 0.3, 1.15),
      m('tuft_c', -1.1, -0.1),
    ],
  },
  {
    name: 'saguaros',
    odds: 0.95,
    lush: [0.2, 1],
    whole: 1,
    pieces: [
      m('saguaro_giant', 0, -0.1),
      m('saguaro_lean', 0.95, -0.6),
      m('saguaro_clump', 0.6, 0.3),
      m('prickly_pear', -0.85, 0.35),
      m('tuft_c', 0.2, 0.95),
      m('tuft_b', 1.3, 0.3),
    ],
  },
  {
    name: 'junipers',
    odds: 0.85,
    lush: [0.25, 1],
    whole: 1,
    pieces: [
      m('juniper_tall', 0, -0.1),
      m('yucca_low', -0.75, 0.6),
      m('tuft_a', 0.5, 0.75),
      m('agave_small', 1.0, 0.1),
    ],
    or: [
      [m('twisted_juniper', 0, 0), m('sagebrush', 0.95, 0.45), m('blocks_c', 0.95, -0.7)],
      [m('juniper_low', 0, 0), m('prickly_pear', -1.0, 0.5), m('tuft_f', 0.45, 0.8)],
    ],
  },
  {
    name: 'fallen blocks',
    odds: 0.9,
    lush: [0, 0.7],
    whole: 1,
    pieces: [
      m('tilted_block', 0, 0),
      m('blocks_c', 0.95, -0.5),
      m('tuft_b', -0.75, 0.4),
      m('red_stones', 0.45, 0.6),
    ],
  },
  {
    name: 'ledge',
    odds: 0.9,
    lush: [0, 0.8],
    whole: 1,
    pieces: [m('red_ledge', 0, 0), m('barrel_cacti', 0.95, 0.35), m('tuft_a', -0.7, 0.6)],
  },
  // low company for the wagon and the water stop, on the bare floor between them
  ...(['the wagon that stayed', 'water stop'] as const).map((by, k): Site => ({
    name: `grass by ${by}`,
    low: true,
    odds: 1,
    lush: [0, 0.12],
    whole: 1,
    by,
    toward: k ? 'the wagon that stayed' : 'water stop',
    many: k ? 1 : 2,
    pieces: [
      m('tuft_c', 0, 0, { scale: 1.1 }),
      m('red_stones', 0.6, -0.25),
      m('tuft_d', -0.45, 0.5),
      m('tuft_e', 0.55, 0.45, { scale: 0.8 }),
      m('stones_few', -0.75, -0.2, { scale: 0.85 }),
    ],
    or: [
      [
        m('blocks_c', 0, 0),
        m('tuft_a', 0.65, 0.35),
        m('tuft_f', -0.55, 0.45),
        m('stones_few', 0.15, 0.85, { scale: 0.8 }),
      ],
      [
        m('sage_dry', 0, 0),
        m('tuft_b', 0.6, -0.2),
        m('tuft_c', 0.15, 0.7),
        m('stones_few', -0.7, 0.3),
      ],
    ],
  })),
  // the tables have life of their own, a few things each, bare rock between
  {
    name: 'on the table',
    odds: 0.9,
    lush: [0, 0.3],
    whole: 1,
    high: true,
    many: 4,
    pieces: [m('juniper_low', 0, 0), m('agave_small', 0.95, 0.4), m('tuft_a', -0.65, 0.6)],
    or: [
      [m('blocks_a', 0, 0), m('tuft_b', -0.9, 0.4)],
      [m('yucca_low', 0, 0), m('ocotillo', 0.75, -0.55), m('tuft_a', -0.75, -0.1)],
      [m('tuft_c', 0, 0), m('prickly_pear', 0.75, -0.45)],
      [m('sagebrush', 0, 0), m('blocks_c', 1.0, -0.4), m('tuft_e', -0.6, 0.35)],
    ],
  },
  // and so has the plain: a tree with its company, a single plant, and nothing at all for a long way
  {
    name: 'on the plain',
    odds: 0.8,
    lush: [0, 0.12],
    whole: 1,
    low: true,
    many: 3,
    pieces: [
      m('saguaro_dead', 0, 0),
      m('saguaro_young', 0.85, -0.05),
      m('yucca_low', -0.35, 0.8),
      m('tuft_c', 0.65, 0.8),
    ],
    or: [
      [m('yucca_low', 0, 0), m('tuft_b', 0.6, 0.25)],
      [m('twisted_juniper', 0, 0), m('sagebrush', -0.95, 0.45), m('tuft_a', 0.35, 0.8)],
      [m('prickly_pear', 0, 0), m('tuft_a', -0.65, 0.35), m('blocks_c', 0.9, -0.5)],
    ],
  },
];

const unit = (t: number) => Math.max(0, Math.min(1, t));
const drift = (names: readonly string[], more: Omit<Drift, 'of'>): Drift => ({
  of: names.map((n) => `land_mesa/${n}`),
  apart: true,
  ...more,
});

/** Few plants, each large and clear, with ground between them; grass in tufts about their feet. */
export const MESA_PLACES: PlaceBook = {
  apart: 3,
  empty: 0,
  places: [],
  sites: MESA_SITES,
  drifts: [
    drift(['twisted_juniper', 'juniper_low', 'bleached_low', 'juniper_tall', 'juniper_low'], {
      across: 7,
      land: 0.4,
      thick: 0.3,
      size: [0.8, 1.1],
      // trees and cacti each have their own stretches
      where: (s) => (s.rim || s.water || s.big < 0.08 ? 0 : unit((s.lush - 0.4) / 0.3)),
    }),
    // cacti of every age: tall ones over everything, the young close by, and stretches without any
    drift(
      [
        'saguaro_giant',
        'saguaro_lean',
        'saguaro_clump',
        'saguaro_dead',
        'saguaro_arm_m',
        'saguaro_young',
        'saguaro_bent',
      ],
      {
        across: 6,
        land: 0.45,
        thick: 0.36,
        size: [0.85, 1.15],
        where: (s) => (s.rim || s.water || s.big > -0.02 ? 0 : unit((s.lush - 0.2) / 0.25)),
      },
    ),
    drift(['saguaro_young', 'saguaro_arm', 'saguaro_clump', 'saguaro_grey'], {
      clumped: true,
      across: 5,
      land: 0.35,
      thick: 0.4,
      size: [0.7, 1.05],
      where: (s) => (s.rim || s.water || s.big > -0.02 ? 0 : unit((s.lush - 0.15) / 0.25)),
    }),
    drift(
      [
        ...['yucca_low', 'prickly_pear', 'sagebrush', 'agave_pale', 'barrel_cacti', 'sage_wide'],
        ...['agave_small', 'ocotillo', 'pear_small', 'sage_tall'],
      ],
      {
        across: 5,
        land: 1,
        thick: 0.72,
        size: [0.82, 1.12],
        where: (s) => unit((s.lush - 0.18) / 0.35),
      },
    ),
    drift(['tuft_c', 'tuft_b', 'tuft_a', 'tuft_f', 'tuft_d', 'tuft_e'], {
      clumped: true,
      // few clumps, each of many, from a seedling to a great tussock
      clump: 0.6,
      across: 4,
      land: 0.85,
      thick: 3.6,
      size: [0.5, 1.45],
      where: (s) => unit((s.lush - 0.05) / 0.3),
    }),
    // the empty stretches: here and there a little dry grass or a stone or two, and long nothing; on a
    // table a little in its hollows, where the sand gathers
    drift(['tuft_b', 'stones_few', 'tuft_e', 'tuft_d', 'stones_few', 'tuft_a'], {
      clumped: true,
      clump: 0.66,
      across: 6,
      land: 0.5,
      thick: 3,
      size: [0.45, 1.25],
      where: (s) =>
        s.wash || s.bank ? 0 : unit((0.3 - s.lush) / 0.2) * (s.level ? 2.5 * s.hollow : 1),
    }),
    // on the tables small shrubs in loose company, out by the rims: their middle is open ground
    drift(['sagebrush', 'tuft_c', 'agave_small', 'sage_dry', 'tuft_f', 'pear_small', 'yucca_low'], {
      clumped: true,
      clump: 0.54,
      across: 5,
      land: 0.4,
      thick: 1.2,
      size: [0.55, 0.9],
      where: (s) => (s.level > 0 && (s.bank || s.wallX || s.wallY) && !s.water ? 1 : 0),
    }),
    // the bed of a wash: what the last flood left, and a little that dares to grow
    {
      of: ['isle/trunk', 'land_mesa/tuft_b', 'isle/sticks', 'land_mesa/tuft_e', 'land_mesa/tuft_a'],
      apart: true,
      across: 5,
      land: 0.6,
      thick: 0.4,
      size: [0.7, 0.95],
      where: (s) => (s.wash ? 1 : 0),
    },
  ],
};
