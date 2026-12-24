/** What gathers in the red country: a first state out of the pictures there are. */
import type { PlaceBook } from '../places';

export const MESA_PLACES: PlaceBook = {
  apart: 5,
  empty: 0.2,
  places: [
    {
      name: 'red rocks',
      weight: 3,
      fits: () => true,
      pieces: [
        { id: 'banks/sandstone', x: 0, y: 0, scale: 1.8 },
        { id: 'banks/sandstone', x: 0.6, y: -0.25, scale: 1.3 },
        { id: 'banks/sandstone', x: -0.4, y: 0.45 },
        { id: 'props/cactus_2', x: 0.45, y: 0.4, scale: 1.4 },
        { id: 'banks/thornbush', x: -0.55, y: -0.3 },
      ],
    },
    {
      name: 'saguaros',
      weight: 2,
      fits: () => true,
      pieces: [
        { id: 'props/cactus_2', x: 0, y: 0, scale: 1.6 },
        { id: 'props/cactus_1', x: 0.55, y: -0.3, scale: 1.4 },
        { id: 'banks/cactus_low', x: 0.35, y: 0.35 },
        { id: 'banks/agave', x: -0.4, y: 0.3 },
      ],
    },
    {
      name: 'dead wood',
      weight: 1.4,
      fits: () => true,
      pieces: [
        { id: 'props/deadtree_0', x: 0, y: 0, scale: 1.4 },
        { id: 'isle/trunk', x: 0.45, y: 0.35 },
        { id: 'isle/sticks', x: -0.35, y: 0.4 },
      ],
    },
  ],
  drifts: [
    { of: ['banks/thornbush', 'banks/agave'], across: 7, land: 0.1, thick: 2.8 },
    { of: ['banks/sandstone'], across: 6, land: 0.1, thick: 2.8, size: [0.5, 1.2] },
  ],
};
