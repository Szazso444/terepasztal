/** What gathers on the marsh. */
import type { PlaceBook } from '../places';

export const SWAMP_PLACES: PlaceBook = {
  apart: 3,
  empty: 0.2,
  places: [
    {
      name: 'drowned tree',
      weight: 3,
      fits: () => true,
      pieces: [
        { id: 'props/deadtree_1', x: 0, y: 0, scale: 1.5 },
        { id: 'banks/reed_cattail', x: 0.36, y: 0.2 },
        { id: 'banks/reed_grass', x: -0.32, y: 0.26 },
        { id: 'isle/trunk', x: 0.3, y: 0.6 },
        { id: 'banks/reed_cattail', x: 0.55, y: -0.12, scale: 0.85 },
      ],
    },
    {
      name: 'reed bed',
      weight: 3,
      fits: (s) => s.form < 0.3,
      pieces: [
        { id: 'banks/reed_cattail', x: 0, y: 0, scale: 1.1 },
        { id: 'banks/reed_cattail', x: 0.26, y: -0.2 },
        { id: 'banks/reed_grass', x: 0.3, y: 0.18 },
        { id: 'banks/reed_cattail', x: -0.28, y: 0.1, scale: 0.9 },
        { id: 'banks/reed_grass', x: -0.1, y: 0.4, scale: 0.9 },
        { id: 'banks/stones_reed', x: 0.62, y: 0.3 },
      ],
    },
    {
      name: 'lost boat',
      weight: 0.8,
      fits: (s) => s.form < 0.2,
      pieces: [
        { id: 'isle/wreck', x: 0, y: 0, scale: 0.8 },
        { id: 'banks/reed_cattail', x: -0.42, y: -0.1 },
        { id: 'banks/reed_grass', x: 0.45, y: 0.12 },
        { id: 'banks/reed_cattail', x: 0.12, y: -0.45 },
      ],
    },
    {
      name: 'alder stumps',
      weight: 1.6,
      fits: () => true,
      pieces: [
        { id: 'banks/stump_moss', x: 0, y: 0, scale: 1.2 },
        { id: 'banks/stump_moss', x: 0.5, y: 0.25, scale: 0.8 },
        { id: 'banks/ferns', x: -0.35, y: 0.25 },
        { id: 'banks/toadstools', x: 0.12, y: 0.42 },
        { id: 'props/mangrove_1', x: -0.35, y: -0.5, scale: 1.4, odds: 0.6 },
      ],
    },
  ],
  drifts: [
    {
      of: ['banks/reed_grass', 'banks/reed_cattail'],
      across: 5,
      land: 0.2,
      thick: 4.4,
      where: (s) => 0.6 - s.form * 1.4,
    },
    { of: ['banks/cotton'], across: 6, land: 0.16, thick: 4.8, where: (s) => 0.4 + s.form },
    { of: ['banks/ferns', 'banks/grass_tall'], across: 5, land: 0.14, thick: 2.9 },
  ],
};
