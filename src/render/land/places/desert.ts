/** What gathers in the desert: most of it lies bare. */
import type { PlaceBook } from '../places';

export const DESERT_PLACES: PlaceBook = {
  apart: 4,
  empty: 0.2,
  places: [
    {
      name: 'sandstone',
      weight: 3,
      fits: () => true,
      pieces: [
        { id: 'banks/sandstone', x: 0, y: 0, scale: 1.7 },
        { id: 'banks/sandstone', x: 0.62, y: -0.2, scale: 1.2 },
        { id: 'banks/sandstone', x: -0.4, y: 0.5, scale: 0.9 },
        { id: 'banks/thornbush', x: 0.4, y: 0.42 },
        { id: 'banks/agave', x: -0.62, y: -0.1, odds: 0.7 },
        { id: 'props/cactus_2', x: 0.12, y: -0.6, odds: 0.7 },
      ],
    },
    {
      name: 'cactus garden',
      weight: 2.4,
      fits: (s) => s.form < 0.45,
      pieces: [
        { id: 'props/cactus_2', x: 0, y: 0, scale: 1.35 },
        { id: 'props/cactus_1', x: 0.42, y: -0.32, scale: 1.2 },
        { id: 'props/cactus_0', x: -0.42, y: 0.12, scale: 1.2 },
        { id: 'banks/cactus_low', x: 0.3, y: 0.3 },
        { id: 'banks/cactus_low', x: -0.2, y: 0.5, scale: 0.8 },
        { id: 'banks/agave', x: -0.5, y: -0.4 },
        { id: 'banks/sandstone', x: 0.75, y: 0.1, scale: 0.7 },
      ],
    },
    {
      name: 'dead wood',
      weight: 1.6,
      fits: () => true,
      pieces: [
        { id: 'props/deadtree_1', x: 0, y: 0, scale: 1.3 },
        { id: 'isle/trunk', x: 0.45, y: 0.32 },
        { id: 'banks/thornbush', x: -0.4, y: 0.22 },
        { id: 'isle/sticks', x: 0.12, y: 0.62 },
        { id: 'banks/sandstone', x: 0.5, y: -0.4, scale: 0.7 },
      ],
    },
    {
      name: 'acacias',
      weight: 1.6,
      fits: (s) => s.form < 0.3,
      pieces: [
        { id: 'props/acacia_1', x: 0, y: 0, scale: 1.5 },
        { id: 'props/acacia_0', x: 0.85, y: -0.55, scale: 1.3 },
        { id: 'isle/dunegrass_wide', x: -0.35, y: 0.3 },
        { id: 'isle/dunegrass_tuft', x: 0.4, y: 0.32 },
        { id: 'banks/thornbush', x: 0.72, y: 0.06 },
        { id: 'isle/dunegrass_tuft', x: -0.55, y: -0.3 },
      ],
    },
    {
      name: 'old camp',
      weight: 0.7,
      fits: (s) => !s.stone,
      pieces: [
        { id: 'isle/shelter', x: 0, y: 0 },
        { id: 'isle/fire', x: 0.8, y: 0.3 },
        { id: 'dressing/crate_stack', x: -0.55, y: 0.4 },
        { id: 'dressing/barrels', x: 0.2, y: -0.75 },
        { id: 'props/cactus_2', x: -0.8, y: -0.5, scale: 1.3 },
      ],
    },
  ],
  drifts: [
    {
      of: ['banks/agave', 'banks/thornbush', 'banks/cactus_low', 'banks/thornbush'],
      across: 6,
      land: 0.07,
      thick: 3,
      where: (s) => 0.7 - s.form * 1.4,
    },
    {
      of: ['isle/dunegrass_tuft', 'isle/dunegrass_wide'],
      mixed: true,
      across: 6,
      land: 0.08,
      thick: 3.3,
      where: (s) => 0.3 + s.form,
    },
    {
      of: ['banks/sandstone'],
      across: 6,
      land: 0.07,
      thick: 2.8,
      size: [0.5, 1.2],
      where: (s) => (s.stone ? 1 : 0.4 - s.form * 1.4),
    },
  ],
};
