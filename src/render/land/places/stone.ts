/** What gathers on high ground, between the rocks and below the snow. */
import type { PlaceBook } from '../places';

export const STONE_PLACES: PlaceBook = {
  apart: 4,
  empty: 0.25,
  places: [
    {
      name: 'cairn',
      weight: 2,
      fits: () => true,
      pieces: [
        { id: 'banks/cairn', x: 0, y: 0, scale: 1.4 },
        { id: 'banks/edelweiss', x: 0.34, y: 0.2 },
        { id: 'banks/alpine_pink', x: -0.3, y: 0.3 },
      ],
    },
    {
      name: 'dwarf pines',
      weight: 3,
      fits: () => true,
      pieces: [
        { id: 'banks/dwarf_pine', x: 0, y: 0, scale: 1.2 },
        { id: 'banks/dwarf_pine', x: 0.36, y: -0.22 },
        { id: 'banks/boulder', x: -0.3, y: 0.26 },
        { id: 'banks/alpine_pink', x: 0.25, y: 0.36 },
      ],
    },
    {
      name: 'old digging',
      weight: 1,
      fits: (s) => s.stone > 0,
      pieces: [
        { id: 'dressing/mine_tub_A', x: 0, y: 0 },
        { id: 'dressing/stone_blocks', x: -0.36, y: -0.1 },
        { id: 'banks/pebbles', x: 0.1, y: 0.38 },
      ],
    },
  ],
  drifts: [
    { of: ['banks/alpine_pink', 'banks/edelweiss'], across: 6, land: 0.14, thick: 3.8 },
    { of: ['banks/dwarf_pine'], across: 6, land: 0.12, thick: 2.4 },
    {
      of: ['banks/boulder', 'banks/rock_s', 'banks/pebbles', 'banks/pair'],
      mixed: true,
      across: 5,
      land: 0.16,
      thick: 2.4,
    },
  ],
};
