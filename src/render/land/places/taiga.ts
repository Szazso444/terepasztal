/** What gathers in the cold country. */
import type { PlaceBook } from '../places';

export const TAIGA_PLACES: PlaceBook = {
  apart: 4,
  empty: 0.2,
  places: [
    {
      name: 'boulders left by the ice',
      weight: 3,
      fits: () => true,
      pieces: [
        { id: 'banks/heather_rock', x: 0, y: 0, scale: 1.45 },
        { id: 'banks/boulder_moss', x: 0.55, y: -0.25, scale: 1.1 },
        { id: 'banks/heather', x: 0.4, y: 0.35 },
        { id: 'banks/heather', x: -0.42, y: 0.32 },
        { id: 'banks/juniper', x: -0.45, y: -0.35 },
        { id: 'props/spruce_1', x: 0.05, y: -0.7, scale: 1.4, odds: 0.6 },
      ],
    },
    {
      name: 'dwarf pines',
      weight: 2.4,
      fits: () => true,
      pieces: [
        { id: 'banks/dwarf_pine', x: 0, y: 0, scale: 1.3 },
        { id: 'banks/dwarf_pine', x: 0.55, y: -0.25 },
        { id: 'banks/dwarf_pine', x: -0.42, y: 0.4, scale: 0.85 },
        { id: 'banks/bilberry', x: 0.32, y: 0.4 },
        { id: 'props/larch_1', x: -0.5, y: -0.45, scale: 1.4, odds: 0.7 },
        { id: 'banks/boulder_moss', x: 0.9, y: 0.25, scale: 0.8 },
      ],
    },
    {
      name: 'cairn',
      weight: 1.2,
      fits: (s) => s.form > 0.05,
      pieces: [
        { id: 'banks/cairn', x: 0, y: 0, scale: 1.5 },
        { id: 'banks/heather', x: 0.4, y: 0.2 },
        { id: 'banks/cotton', x: -0.35, y: 0.3 },
        { id: 'banks/edelweiss', x: 0.2, y: -0.45 },
      ],
    },
    {
      name: 'trappers',
      weight: 1,
      fits: (s) => s.wood < 7,
      pieces: [
        { id: 'isle/fire', x: 0, y: 0 },
        { id: 'dressing/log_sledge_A', x: -0.65, y: 0.2 },
        { id: 'dressing/woodpile', x: 0.15, y: -0.6 },
        { id: 'banks/juniper', x: 0.65, y: 0.42 },
        { id: 'props/spruce_0', x: -0.5, y: -0.7, scale: 1.5 },
        { id: 'props/spruce_2', x: 0.75, y: -0.6, scale: 1.5 },
      ],
    },
  ],
  drifts: [
    {
      of: ['banks/heather', 'banks/cotton', 'banks/heather', 'banks/lupins'],
      across: 9,
      land: 0.14,
      thick: 4.5,
    },
    {
      of: ['banks/juniper', 'banks/dwarf_pine', 'banks/heather_rock'],
      mixed: true,
      across: 6,
      land: 0.09,
      thick: 2.2,
      where: (s) => 0.5 + s.form * 1.4,
    },
    {
      of: ['banks/bilberry', 'banks/ferns'],
      across: 5,
      land: 0.16,
      thick: 3.5,
      where: (s) => (s.wood ? 0.9 : 0.4 - s.form * 1.6),
    },
    {
      of: ['banks/boulder_moss', 'banks/boulder', 'banks/rock_s'],
      mixed: true,
      across: 5,
      land: 0.1,
      thick: 2,
      where: (s) => (s.stone ? 1 : s.form * 1.4),
    },
    { of: ['banks/toadstools'], across: 5, land: 0.05, thick: 2, where: (s) => (s.wood ? 1 : 0) },
  ],
};
