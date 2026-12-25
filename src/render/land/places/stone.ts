/** What gathers on high ground, between the rocks and below the snow. */
import type { PlaceBook } from '../places';

const own = (id: string) => `land_stone/${id}`;

export const STONE_PLACES: PlaceBook = {
  apart: 4,
  empty: 0.15,
  places: [
    {
      name: 'summit cross',
      edge: true,
      weight: 5,
      fits: (s) => s.level >= 5,
      pieces: [
        { id: own('summit_cross'), x: 0, y: 0 },
        { id: own('stones'), x: 0.34, y: 0.3, scale: 0.7 },
        { id: own('gentian'), x: -0.36, y: 0.24 },
      ],
    },
    {
      name: 'alp',
      weight: 4,
      fits: (s) => s.level < 9,
      pieces: [
        { id: own('stone_hut'), x: 0, y: 0 },
        { id: own('fold'), x: 1.05, y: 0.25 },
        { id: own('alpine_rose'), x: -0.55, y: 0.45 },
        { id: 'dressing/log_trough_A', x: 0.2, y: 1.05 },
        { id: own('pale_grass'), x: 0.7, y: 0.95 },
        { id: own('stone_pine'), x: -0.95, y: -0.55, odds: 0.7 },
      ],
    },
    {
      name: 'spring',
      weight: 3,
      fits: (s) => s.level < 10,
      pieces: [
        { id: own('spring'), x: 0, y: 0 },
        { id: own('mossy'), x: -0.62, y: 0.35 },
        { id: own('alpine_rose'), x: 0.6, y: -0.25 },
        { id: own('moss_flowers'), x: 0.42, y: 0.55 },
        { id: own('dwarf_pine'), x: -0.5, y: -0.6 },
      ],
    },
    {
      name: 'mine',
      weight: 3,
      fits: (s) => s.stone > 2,
      pieces: [
        { id: own('adit'), x: 0, y: 0 },
        { id: 'dressing/mine_tub_B', x: -0.3, y: 0.95 },
        { id: own('scree'), x: 0.75, y: 0.4, scale: 0.8 },
        { id: 'dressing/timber_planks_A', x: -1.05, y: 0.2, odds: 0.7 },
      ],
    },
    {
      name: 'ibex',
      edge: true,
      weight: 4,
      fits: (s) => s.level >= 2,
      pieces: [
        { id: own('ibex'), x: 0, y: 0 },
        { id: own('slab'), x: -0.55, y: -0.3, scale: 0.85 },
        { id: own('pale_grass'), x: 0.42, y: 0.32 },
        { id: own('moss_flowers'), x: -0.2, y: 0.5 },
      ],
    },
    {
      name: 'marmots',
      edge: true,
      weight: 4,
      fits: () => true,
      pieces: [
        { id: own('marmots'), x: 0, y: 0 },
        { id: own('stones'), x: 0.36, y: -0.26, scale: 0.75 },
        { id: own('gentian'), x: -0.34, y: 0.28 },
        { id: own('moss_flowers'), x: 0.3, y: 0.4 },
      ],
    },
    {
      name: 'eyrie',
      edge: true,
      weight: 3,
      fits: (s) => s.level >= 4,
      pieces: [
        { id: own('eagle'), x: 0, y: 0.1 },
        { id: own('dead_pine'), x: -0.6, y: -0.25 },
        { id: own('blocks'), x: 0.45, y: -0.42, scale: 0.8 },
      ],
    },
    {
      name: 'trail',
      edge: true,
      weight: 3,
      fits: () => true,
      pieces: [
        { id: own('trail_mark'), x: 0, y: 0 },
        { id: own('alpine_rose'), x: 0.4, y: 0.25 },
        { id: own('pale_grass'), x: -0.34, y: 0.3 },
      ],
    },
    {
      name: 'wind-bent pines',
      edge: true,
      weight: 5,
      fits: (s) => s.level < 9,
      pieces: [
        { id: own('stone_pine'), x: 0, y: 0 },
        { id: own('dwarf_pine'), x: 0.5, y: 0.2 },
        { id: own('dwarf_pine'), x: -0.45, y: 0.35, scale: 0.85 },
        { id: own('dead_pine'), x: 0.45, y: -0.65, odds: 0.5 },
        { id: own('alpine_rose'), x: 0.05, y: 0.6 },
      ],
    },
    {
      name: 'old snow',
      edge: true,
      weight: 4,
      fits: (s) => s.level >= 6,
      pieces: [
        { id: own('old_snow'), x: 0, y: 0 },
        { id: own('blocks'), x: -0.6, y: -0.25, scale: 0.8 },
        { id: own('gentian'), x: 0.4, y: 0.4 },
      ],
    },
  ],
  drifts: [
    // dwarf pine in mats, as it creeps over a slope's shoulder
    {
      of: [own('dwarf_pine')],
      across: 6,
      land: 0.13,
      thick: 3.4,
      size: [0.75, 1.1],
      where: (s) => (s.level < 10 ? 1 : 0),
    },
    {
      of: [own('alpine_rose'), own('gentian'), own('moss_flowers')],
      across: 5,
      land: 0.13,
      thick: 3.2,
      where: (s) => (s.level < 11 ? 1 : 0.3),
    },
    {
      of: [own('pale_grass')],
      across: 5,
      land: 0.1,
      thick: 3,
      where: (s) => (s.form > 0 ? 1 : 0.4),
    },
    {
      of: [own('stones'), own('blocks'), own('slab'), own('scree'), own('crag')],
      mixed: true,
      across: 4.5,
      land: 0.14,
      thick: 1.7,
      size: [0.6, 1],
      where: (s) => (s.stone > 0 ? 1 : 0.5),
    },
  ],
};
