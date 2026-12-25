/**
 * What stands in the red country: thickets of sage, cactus and straw where a little water stays
 * (mesaLush.ts) and bare ground elsewhere, red rock in towers and falls, and what people left there: a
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
const barrels = (x: number, y: number): SitePiece => ({ id: 'dressing/barrels', x, y });

/** The order is the order they choose their ground in. */
export const MESA_SITES: readonly Site[] = [
  {
    name: 'mine',
    odds: 0.9,
    lush: [0, 1],
    whole: 1,
    wall: true,
    pieces: [
      m('mine', 0, -0.38, { scale: 0.9 }),
      m('ore_cart', -0.04, 0.56, { scale: 0.9 }),
      m('red_stones', 0.85, 0.72, { scale: 0.9 }),
      m('red_boulders', -0.95, 0.42, { scale: 0.62 }),
      barrels(0.72, 0.36),
    ],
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
      barrels(0.45, 0.45),
      m('straw_b', -0.85, 0.35),
      m('sage_tall', -0.3, 0.72),
      m('scrub_d', 1.2, 0.45, { odds: 0.7 }),
      m('sagebrush', -1.15, -0.6),
    ],
  },
  {
    name: 'the wagon that stayed',
    low: true,
    odds: 1,
    lush: [0, 0.6],
    whole: 1,
    pieces: [
      m('wagon_wreck', 0, 0),
      m('skull', 0.45, 1.05),
      m('cacti_b', -1.05, -0.5),
      m('straw_d', 0.95, -0.45),
      m('grass_tall', -0.7, 0.55),
      m('bunchgrass_small', 0.62, 0.42),
      m('tumbleweed_rest', 1.15, 0.45, { odds: 0.8 }),
    ],
  },
  {
    name: 'stone towers',
    odds: 0.95,
    lush: [0, 0.75],
    whole: 1,
    pieces: [m('hoodoos', 0, 0), m('red_stones', 0.35, 0.95), m('straw_a', -1.0, 0.5)],
    or: [
      [m('towers_a', 0, 0), m('straw_c', -0.9, 0.75), m('sage_wide', 1.05, 0.35)],
      [m('towers_b', 0, 0), m('scrub_c', 1.1, 0.5), m('grass_wide', -1.0, 0.45)],
      [m('hoodoo_tall', 0, 0), m('straw_d', 0.75, 0.3), m('red_stones', -0.15, 0.7)],
    ],
  },
  {
    name: 'camp',
    odds: 1,
    lush: [0.1, 0.9],
    whole: 1,
    pieces: [
      m('camp', 0.1, 0.1),
      m('red_boulders', -0.85, -0.55, { scale: 0.9 }),
      m('saguaro_old', 0.55, -0.85),
      m('straw_a', -0.95, 0.55),
      m('scrub_b', 1.15, -0.15),
    ],
  },
  {
    name: 'bones',
    odds: 1,
    lush: [0, 0.35],
    whole: 2,
    pieces: [
      m('bleached_juniper', -0.25, -0.3),
      m('skull', 0.4, 0.35, { scale: 1.1 }),
      m('red_stones', -0.55, 0.45, { scale: 0.9 }),
    ],
    or: [
      [
        m('bleached_low', 0.2, -0.3),
        m('skull', -0.35, 0.45, { scale: 1.1 }),
        m('grass_wide', 0.75, 0.2),
      ],
    ],
  },
  {
    name: 'faded sign',
    low: true,
    odds: 0.7,
    lush: [0, 0.5],
    whole: 1,
    pieces: [m('faded_sign', 0, 0), m('pear_small', 0.6, -0.3), m('grass_tall', -0.5, 0.15)],
  },
  {
    name: 'arch',
    odds: 0.6,
    lush: [0, 0.6],
    whole: 1,
    pieces: [
      m('rock_arch', 0, 0),
      m('red_stones', 0.95, 0.35),
      m('straw_c', 0.35, 1.05),
      m('scrub_a', -1.1, -0.25),
    ],
  },
  {
    name: 'saguaros',
    odds: 0.95,
    lush: [0.2, 1],
    whole: 1,
    pieces: [
      m('saguaro_old', 0, -0.1),
      m('saguaro_tall', 0.75, -0.5),
      m('saguaro_stand', -0.85, 0.05, { scale: 0.92 }),
      m('saguaro_thick', 0.4, 0.35),
      m('saguaro_young', 0.95, 0.1, { scale: 0.8 }),
      m('cacti_a', -0.1, 0.85),
      m('straw_b', 0.9, 0.75),
    ],
  },
  {
    name: 'junipers',
    odds: 0.85,
    lush: [0.25, 1],
    whole: 1,
    pieces: [
      m('juniper_tall', 0, -0.1),
      m('juniper_low', 0.95, -0.35),
      m('scrub_c', -0.75, 0.4),
      m('straw_d', 0.45, 0.65),
    ],
    or: [
      [
        m('twisted_juniper', 0, 0),
        m('juniper_tall', -0.95, -0.4, { flip: true, scale: 0.85 }),
        m('scrub_e', 0.75, 0.45),
        m('red_boulders', 0.85, -0.6, { scale: 0.7 }),
      ],
    ],
  },
  {
    name: 'fallen blocks',
    odds: 0.9,
    lush: [0, 0.7],
    whole: 1,
    pieces: [
      m('tilted_block', 0, 0),
      m('red_boulders', 0.8, -0.4, { scale: 0.85 }),
      m('straw_d', -0.7, 0.4),
      m('red_stones', 0.45, 0.6),
    ],
  },
  {
    name: 'ledge',
    odds: 0.9,
    lush: [0, 0.8],
    whole: 1,
    pieces: [m('red_ledge', 0, 0), m('cacti_c', 0.85, 0.35), m('straw_b', -0.7, 0.55)],
  },
];

const unit = (t: number) => Math.max(0, Math.min(1, t));
/** Every thicket is there both ways round. */
const mirrored = (...names: string[]) => [...names, ...names.map((n) => `${n}_m`)];
const drift = (names: readonly string[], more: Omit<Drift, 'of'>): Drift => ({
  of: names.map((n) => `land_mesa/${n}`),
  ...more,
});

export const MESA_PLACES: PlaceBook = {
  apart: 3,
  empty: 0,
  places: [],
  sites: MESA_SITES,
  drifts: [
    // dry grass flat on the ground ties a thicket together
    drift(['mat_a', 'mat_b', 'mat_c'], {
      apart: true,
      across: 5,
      land: 1,
      thick: 1.2,
      size: [0.9, 1.15],
      where: (s) => unit((s.lush - 0.18) / 0.3),
    }),
    // what fell off a wall lies along its foot
    drift(['rockfall_x', 'red_boulders'], {
      across: 5,
      land: 0.5,
      thick: 0.35,
      size: [0.45, 0.75],
      where: (s) => (s.wallY ? 1 : 0),
    }),
    drift(['rockfall_y', 'red_boulders'], {
      across: 5,
      land: 0.5,
      thick: 0.35,
      size: [0.45, 0.75],
      where: (s) => (s.wallX ? 1 : 0),
    }),
    drift(['juniper_low', 'twisted_juniper', 'bleached_low', 'juniper_tall', 'twisted_juniper'], {
      apart: true,
      across: 7,
      land: 0.4,
      thick: 0.3,
      size: [0.75, 1.05],
      where: (s) => (s.rim ? 0 : unit((s.lush - 0.45) / 0.3)),
    }),
    drift(
      ['saguaro', 'saguaro_bent', 'saguaro_tall', 'saguaro_young', 'saguaro_old', 'saguaro_thick'],
      {
        apart: true,
        across: 5,
        land: 0.6,
        thick: 0.85,
        size: [0.75, 1.1],
        where: (s) => (s.rim ? 0 : unit((s.lush - 0.2) / 0.25)),
      },
    ),
    drift([...mirrored('scrub_a', 'scrub_b', 'scrub_c', 'scrub_d', 'scrub_e')], {
      apart: true,
      // sage in one stretch of a thicket, straw and cactus in the next
      across: 4,
      land: 0.5,
      thick: 0.95,
      size: [0.72, 1.05],
      where: (s) => unit((s.lush - 0.42) / 0.25),
    }),
    drift(
      [...mirrored('straw_a', 'straw_b', 'cacti_a', 'straw_c', 'cacti_c', 'straw_d', 'cacti_b')],
      {
        apart: true,
        across: 6,
        land: 1,
        thick: 0.8,
        size: [0.72, 1.08],
        where: (s) => unit((s.lush - 0.24) / 0.25),
      },
    ),
    // the bed of a wash: what the last flood left, and a little that dares to grow
    {
      of: [
        'isle/trunk',
        'land_mesa/bunchgrass_small',
        'isle/sticks',
        'land_mesa/sage_dry',
        'land_mesa/grass_wide',
      ],
      apart: true,
      across: 5,
      land: 0.6,
      thick: 0.45,
      size: [0.6, 0.85],
      where: (s) => (s.wash ? 1 : 0),
    },
    // a thicket thins out in single tufts
    drift(
      ['bunchgrass_small', 'sage_dry', 'grass_wide', 'sagebrush_small', 'grass_tall', 'pear_small'],
      {
        apart: true,
        across: 5,
        land: 1,
        thick: 1.6,
        size: [0.65, 1.05],
        where: (s) => (s.lush < 0.05 ? 0 : unit(1.1 - s.lush)),
      },
    ),
  ],
};
