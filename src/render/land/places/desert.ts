/**
 * What gathers in the sand desert: palms where there is water, an oasis, people who pass through and
 * what they left behind; thorn and grass in the wadis, dark stones on the bare ground. The dunes
 * themselves lie empty.
 */
import type { PlaceBook, PlaceSpot } from '../places';
import { desertAt, newSpot, onSlipFace, rillAt } from '../desertLand';
import { isOasis, kindOfOasis } from '../oases';

const spot = newSpot(),
  at = (s: PlaceSpot) => desertAt(s.wx, s.wy, s.oasis, spot);
const dry = (s: PlaceSpot) => s.near > 2,
  /** out of a wadi's bed */
  firm = (s: PlaceSpot) => dry(s) && Math.abs(at(s).wadi) > 0.9;
/** At the foot of a step, where there is shade and what rain there is runs together. */
const shaded = (s: PlaceSpot) => dry(s) && s.oasis > 3.4;
const wadi = (s: PlaceSpot) => {
  const d = at(s);
  return d.bed * Math.max(0, 1 - Math.abs(Math.abs(d.wadi) - 0.7) / 0.8);
};
/** The stories take turns by squares of the land, so that no two alike are seen side by side. */
const turn = (s: PlaceSpot, n: number) =>
  (((Math.floor(s.wx / 9) + 2 * Math.floor(s.wy / 9)) % 4) + 4) % 4 === n;
const D = (id: string) => `land_desert/${id}`;

export const DESERT_PLACES: PlaceBook = {
  apart: 4,
  empty: 0.08,
  set: (map, x, y) =>
    isOasis(map, x, y) ? (kindOfOasis(map, y) ? 'oasis' : 'halt at the water') : null,
  bars: onSlipFace,
  places: [
    {
      name: 'oasis',
      // only where its water is painted (oases.ts)
      weight: 0,
      fits: dry,
      whole: 3,
      pieces: [
        { id: D('date_palms'), x: -0.92, y: -0.3 },
        { id: D('date_palm'), x: -0.2, y: -0.98, scale: 1.08 },
        { id: D('date_palm'), x: 0.62, y: -0.86, scale: 0.86, flip: true },
        { id: D('date_palm'), x: -1.18, y: 0.42, scale: 0.8 },
        { id: D('young_palm'), x: -0.56, y: -0.72, scale: 0.9 },
        { id: D('oasis_reeds'), x: 0.74, y: -0.32, scale: 0.85 },
        { id: D('oasis_reeds'), x: -0.72, y: 0.5, scale: 0.8, flip: true },
        { id: D('oasis_reeds'), x: -0.56, y: -0.2, scale: 0.5 },
        { id: D('oasis_reeds'), x: 0.16, y: -0.62, scale: 0.55, flip: true },
        { id: D('oasis_reeds'), x: 0.62, y: 0.2, scale: 0.45 },
        { id: D('oasis_reeds'), x: -0.1, y: 0.68, scale: 0.42, flip: true },
        { id: D('desert_flowers'), x: 0.86, y: 0.28, scale: 0.8 },
        { id: D('young_palm'), x: 1.12, y: -0.12, scale: 0.75 },
        { id: D('trodden_small'), x: 0.62, y: 1.02, scale: 0.95, flat: true },
        { id: D('well'), x: 1.16, y: 0.86 },
        { id: D('camel_lying'), x: 0.22, y: 1.2 },
        { id: D('desert_grass'), x: -0.32, y: 0.98, scale: 0.8 },
      ],
    },
    {
      name: 'halt at the water',
      weight: 0,
      fits: dry,
      whole: 3,
      pieces: [
        { id: D('date_palms'), x: -0.1, y: -1, flip: true },
        { id: D('date_palm'), x: 0.86, y: -0.62, scale: 1.05 },
        { id: D('tent'), x: 1.12, y: 0.42, scale: 0.9 },
        { id: D('date_palm'), x: -0.86, y: -0.5, scale: 0.82, flip: true },
        { id: D('young_palm'), x: -0.98, y: 0.12, scale: 0.85 },
        { id: D('oasis_reeds'), x: -0.42, y: -0.72, scale: 0.9 },
        { id: D('oasis_reeds'), x: 0.7, y: -0.2, scale: 0.7, flip: true },
        { id: D('oasis_reeds'), x: -0.56, y: -0.2, scale: 0.5 },
        { id: D('oasis_reeds'), x: 0.16, y: -0.62, scale: 0.55, flip: true },
        { id: D('oasis_reeds'), x: 0.62, y: 0.2, scale: 0.45 },
        { id: D('oasis_reeds'), x: -0.1, y: 0.68, scale: 0.42, flip: true },
        { id: D('desert_flowers'), x: -0.72, y: 0.62, scale: 0.8 },
        { id: D('trodden_small'), x: 0.45, y: 0.98, scale: 1.05, flat: true },
        { id: D('camels'), x: -0.1, y: 1.12, scale: 0.95 },
        { id: D('goods'), x: 0.72, y: 1.1, scale: 0.9 },
      ],
    },
    {
      name: 'caravan camp',
      weight: 4,
      fits: (s) => turn(s, 1) && firm(s) && !s.stone,
      whole: 5,
      pieces: [
        { id: D('trodden'), x: 0.1, y: 0.4, scale: 1.55, flat: true },
        { id: D('tent'), x: 0, y: -0.25 },
        { id: D('camels'), x: -0.95, y: 0.35 },
        { id: 'isle/fire', x: 0.1, y: 0.72 },
        { id: D('goods'), x: 0.92, y: -0.05 },
        { id: D('camel_lying'), x: 0.8, y: 0.86 },
        { id: D('waymark'), x: -1.1, y: -0.85, odds: 0.5 },
      ],
    },
    {
      name: 'caravan',
      weight: 3.5,
      fits: (s) => turn(s, 3) && firm(s) && !s.stone,
      whole: 2,
      pieces: [
        { id: D('camels'), x: 0, y: -0.75 },
        { id: D('camels'), x: 0.02, y: 0.35 },
        { id: D('waymark'), x: -0.75, y: 0.95 },
        { id: D('dark_stones'), x: 0.75, y: 0.4, scale: 0.8 },
      ],
    },
    {
      name: 'gate in the sand',
      weight: 4,
      fits: (s) => turn(s, 0) && dry(s) && Math.abs(at(s).wadi) > 0.9,
      whole: 2,
      pieces: [
        { id: D('trodden_small'), x: 0.2, y: 0.2, scale: 1.2, flat: true },
        { id: D('arch'), x: 0, y: 0 },
        { id: D('desert_grass_small'), x: 0.75, y: 0.62 },
      ],
    },
    {
      name: 'columns',
      weight: 3.5,
      fits: (s) => turn(s, 2) && dry(s),
      whole: 2,
      pieces: [
        { id: D('trodden_small'), x: 0.1, y: 0.2, flat: true },
        { id: D('columns'), x: 0, y: 0 },
        { id: D('desert_grass'), x: 0.72, y: -0.3, scale: 0.8 },
        { id: D('thornbush'), x: -0.7, y: -0.2, odds: 0.6 },
      ],
    },
    {
      name: 'bones',
      weight: 1.2,
      fits: (s) => dry(s),
      pieces: [
        { id: D('bones'), x: 0, y: 0 },
        { id: D('desert_grass_small'), x: 0.42, y: -0.42 },
        { id: D('dark_stones'), x: -0.55, y: 0.5, scale: 0.7, odds: 0.6 },
      ],
    },
    {
      name: 'way mark',
      weight: 0.8,
      fits: dry,
      pieces: [
        { id: D('waymark'), x: 0, y: 0 },
        { id: D('dark_stones'), x: 0.42, y: 0.22, scale: 0.8 },
        { id: D('branch'), x: -0.4, y: 0.42, odds: 0.5 },
      ],
    },
    {
      name: 'carved rock',
      weight: 1.8,
      fits: (s) => dry(s),
      whole: 1,
      pieces: [
        { id: D('carved_rock'), x: 0, y: 0, scale: 1.1 },
        { id: D('carved_rock'), x: 0.75, y: -0.45, scale: 0.65, odds: 0.7 },
        { id: D('dark_boulders'), x: -0.5, y: 0.55, scale: 0.7 },
        { id: D('dark_stones'), x: 0.4, y: 0.62, scale: 0.9 },
        { id: D('thornbush'), x: 0.86, y: 0.2 },
        { id: D('desert_grass_small'), x: -0.72, y: 0.05 },
      ],
    },
    {
      // (what it drops lies under it, and the rest of the family in its shade)
      name: 'acacias',
      weight: 2,
      fits: firm,
      pieces: [
        { id: D('trodden_small'), x: 0.2, y: 0.12, scale: 0.72, flat: true },
        { id: D('acacia'), x: 0, y: 0, scale: 1.05 },
        { id: D('acacia'), x: 0.86, y: -0.62, scale: 0.72, flip: true, odds: 0.7 },
        { id: D('branch'), x: 0.3, y: 0.42, scale: 0.7 },
        { id: D('desert_grass'), x: -0.34, y: 0.3 },
        { id: D('desert_grass_small'), x: -0.12, y: 0.5 },
        { id: D('desert_grass_small'), x: 0.56, y: 0.3 },
        { id: D('thornbush'), x: 0.66, y: -0.06, scale: 0.8 },
        { id: D('fennec'), x: 0.24, y: 0.06, odds: 0.45 },
      ],
    },
    {
      name: 'thorns',
      weight: 2.2,
      fits: firm,
      pieces: [
        { id: D('trodden_small'), x: 0.1, y: 0.1, scale: 0.6, flat: true },
        { id: D('thornbush'), x: 0, y: 0, scale: 1.15 },
        { id: D('thornbush'), x: 0.46, y: -0.2, scale: 0.85, flip: true },
        { id: D('desert_grass'), x: -0.4, y: 0.16, scale: 1.05 },
        { id: D('desert_grass_small'), x: 0.16, y: 0.4 },
        { id: D('tamarisk'), x: -0.24, y: -0.46, scale: 0.8, odds: 0.5 },
        { id: D('dark_stones'), x: 0.6, y: 0.3, scale: 0.7 },
        { id: D('branch'), x: -0.1, y: 0.62, scale: 0.6, odds: 0.6 },
      ],
    },
    {
      name: 'dry grass',
      weight: 1.8,
      fits: dry,
      pieces: [
        { id: D('desert_grass'), x: 0, y: 0, scale: 1.15 },
        { id: D('desert_grass'), x: 0.42, y: 0.1, scale: 0.85, flip: true },
        { id: D('desert_grass_small'), x: -0.34, y: 0.14 },
        { id: D('desert_grass_small'), x: 0.16, y: 0.4 },
        { id: D('desert_grass_small'), x: 0.2, y: -0.34, flip: true },
      ],
    },
    {
      name: 'palm garden',
      weight: 3,
      fits: (s) => s.near <= 2 && !s.water,
      pieces: [
        { id: D('date_palms'), x: 0, y: 0 },
        { id: D('date_palm'), x: -0.72, y: -0.4, scale: 0.95 },
        { id: D('date_palm'), x: 0.7, y: -0.62, scale: 0.8, flip: true },
        { id: D('young_palm'), x: -0.42, y: 0.42 },
        { id: D('oasis_reeds'), x: 0.52, y: 0.2, scale: 0.85 },
        { id: D('desert_flowers'), x: 0.1, y: 0.62, scale: 0.75 },
        { id: D('camel_lying'), x: 0.95, y: 0.5, odds: 0.35 },
      ],
    },
  ],
  drifts: [
    {
      // palms along a river, in groups
      of: [D('date_palm'), D('date_palms'), D('young_palm'), D('date_palm')],
      mixed: true,
      across: 3,
      land: 0.34,
      thick: 2,
      size: [0.6, 1.15],
      where: (s) => (s.near <= 2 && s.oasis > 2.6 ? 1 : 0),
    },
    {
      of: [D('oasis_reeds'), D('young_palm'), D('tamarisk'), D('oasis_reeds')],
      mixed: true,
      across: 4,
      land: 0.4,
      thick: 2,
      size: [0.6, 0.95],
      where: (s) => (s.oasis < 2.6 ? 0 : s.near <= 1 ? 1 : s.near <= 2 ? 0.4 : 0),
    },
    {
      // a line of bushes along the foot of every step, close in some stretches and open in others
      of: [
        D('thornbush'),
        D('desert_grass'),
        D('tamarisk'),
        D('desert_grass'),
        D('thornbush'),
        D('young_palm'),
      ],
      mixed: true,
      across: 2.6,
      land: 0.62,
      thick: 5,
      size: [0.5, 1],
      where: (s) => (shaded(s) ? (s.foot === 1 ? 1 : s.foot === 2 ? 0.3 : 0) : 0),
    },
    {
      of: [D('acacia')],
      across: 2.2,
      land: 0.34,
      thick: 1,
      size: [0.68, 1.08],
      where: (s) => (shaded(s) && s.foot === 2 && !s.bank ? 1 : 0),
    },
    {
      // dry grass in the gaps of the rock and along the crests
      of: [D('desert_grass_small'), D('desert_grass'), D('desert_grass_small')],
      mixed: true,
      across: 2.4,
      land: 0.5,
      thick: 3,
      size: [0.6, 1],
      where: (s) => (shaded(s) && s.bank && s.foot !== 1 ? 0.8 : 0),
    },
    {
      // and the shrubs of a dry wash on both its banks
      of: [D('tamarisk'), D('desert_grass'), D('thornbush'), D('desert_flowers')],
      mixed: true,
      across: 2.8,
      land: 0.7,
      thick: 4,
      size: [0.55, 1.05],
      where: (s) => {
        const off = rillAt(s.wx, s.wy);
        return shaded(s) && off > 0.35 && off < 1.9 ? 1 : 0;
      },
    },
    {
      // the wadi's bushes stand along its banks
      of: [D('tamarisk'), D('thornbush'), D('desert_grass'), D('thornbush')],
      mixed: true,
      across: 4,
      land: 0.5,
      thick: 2,
      size: [0.65, 1],
      where: (s) => (shaded(s) ? wadi(s) : 0),
    },
    // (small stones and dry grass are painted into the ground: laid.ts)
    {
      of: [D('dark_boulders'), D('dark_stones'), D('dark_boulders')],
      mixed: true,
      across: 5,
      land: 0.1,
      thick: 0.7,
      size: [0.5, 1.05],
      where: (s) => (dry(s) && at(s).dunes < 0.3 && at(s).pan < 0 ? 1 : 0),
    },
  ],
};
