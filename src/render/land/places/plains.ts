/** What gathers on the grassland. */
import {
  bloomAt,
  boundsOf,
  dryFar,
  hoovesAt,
  laneAt,
  parcelAt,
  pathAt,
  tileKey,
  type Bound,
} from '../meadows';
import type { PlaceBook, PlacePiece, PlaceSpot } from '../places';
import { WOOD_MANTLE } from './forest';

/** Off the parcels, the flower meadows and the paths, where a group has room. */
const roomy = (s: PlaceSpot) =>
  s.open &&
  !parcelAt(s.seed, s.wx, s.wy, 1.6) &&
  bloomAt(s.seed, s.wx, s.wy).deep < 0.1 &&
  pathAt(s.seed, s.wx, s.wy) > 1.1;
/** Neither in a parcel nor among flowers. */
const quiet = (s: PlaceSpot) =>
  !parcelAt(s.seed, s.wx, s.wy, 0.5) &&
  laneAt(s.seed, s.wx, s.wy) < -1 &&
  bloomAt(s.seed, s.wx, s.wy).deep < 0;
/** Beside a path, not on it. */
const wayside = (s: PlaceSpot) => {
  const d = pathAt(s.seed, s.wx, s.wy);
  return d > 0.75 && d < 2.6 && !parcelAt(s.seed, s.wx, s.wy, 1.6);
};

/** The pictures of a parcel's bounds and stacks. */
const BOUND: Readonly<Record<string, string>> = {
  hedge_x: 'land_plains/hedge_x',
  hedge_y: 'land_plains/hedge_y',
  hedge_x_green: 'land_plains/hedge_x_green',
  hedge_y_green: 'land_plains/hedge_y_green',
  rail_x: 'land_plains/rail_x',
  rail_y: 'land_plains/rail_y',
  stones: 'land_plains/fieldstones',
  ash: 'land_forest/maple_young',
  rose: 'land_plains/rose',
  broom: 'land_plains/broom',
  tree_young: 'land_plains/tree_young',
  stile: 'land_plains/stile',
  gate_x: 'land_plains/gate_x',
  gate_y: 'land_plains/gate_y',
  worn: 'land_plains/worn_spot',
  stack: 'dressing/haystack_round',
  corner: 'land_forest/shrub_haw',
  ring: 'land_plains/worn_ring',
  shade: 'land_forest/oak_c',
  trough: 'land_plains/log_trough',
  rick: 'dressing/hay_rick',
  stack_pole: 'dressing/haystack_pole',
  bales: 'dressing/hay_bales',
  post: 'land_plains/post',
  shrub_pink: 'banks/shrub_pink',
};
/** With the pictures' full names. */
const named = (b: Bound): PlacePiece => ({
  ...b,
  id: BOUND[b.id],
  ...(b.tied && { tied: BOUND[b.tied] }),
});
const planned = new WeakMap<readonly Bound[], readonly PlacePiece[]>();

export const PLAINS_PLACES: PlaceBook = {
  apart: 4,
  empty: 0.12,
  varied: true,
  clear: 2,
  planned: Object.values(BOUND),
  plan: (seed, wx, wy) => {
    const p = parcelAt(seed, wx, wy);
    const list = p && boundsOf(seed, p).get(tileKey(wx, wy));
    if (!list) return [];
    let out = planned.get(list);
    if (!out) planned.set(list, (out = list.map(named)));
    return out;
  },
  places: [
    {
      name: 'old lime',
      weight: 2.4,
      fits: (s) => !s.wood && !s.trees && s.form > -0.2 && (wayside(s) || roomy(s)),
      pieces: [
        { id: 'land_plains/worn_ring', x: 0.08, y: 0.08, scale: 1.15, flat: true },
        { id: 'land_plains/lime', x: 0, y: 0, scale: 1.12 },
        { id: 'land_plains/yarrow', x: 0.75, y: 0.1 },
        { id: 'land_plains/buttercups', x: -0.2, y: 0.85 },
        { id: 'banks/grass_tall', x: 0.72, y: 0.62, odds: 0.7 },
      ],
    },
    {
      name: 'sheepfold',
      weight: 1.6,
      fits: (s) => !s.wood && !s.trees && s.form < 0.5 && roomy(s),
      pieces: [
        { id: 'land_plains/worn_yard', x: 0.25, y: 0.35, scale: 1.2, flat: true },
        { id: 'land_plains/fold', x: 0, y: 0, scale: 1.12 },
        { id: 'land_plains/sheep_graze', x: -0.55, y: 1.15 },
        { id: 'land_plains/sheep_black', x: 0.2, y: 1.3, odds: 0.8 },
        { id: 'land_plains/log_trough', x: 1.25, y: 0.35 },
        { id: 'land_plains/thistle', x: 0.35, y: 1.3 },
        { id: 'land_plains/thistle', x: -1.15, y: 0.1, scale: 0.8 },
      ],
    },
    {
      name: 'shepherd',
      weight: 0.7,
      fits: (s) => s.wood < 3 && roomy(s),
      pieces: [
        { id: 'land_plains/worn_yard_b', x: 0.4, y: 0.2, flat: true },
        { id: 'dressing/shepherd_hut_A', x: 0, y: 0 },
        { id: 'isle/fire', x: 0.85, y: 0.35 },
        { id: 'dressing/woodpile', x: -0.55, y: -0.4 },
        { id: 'land_plains/rose', x: 0.35, y: -0.85 },
        { id: 'land_plains/grass_silver', x: -0.95, y: 0.15 },
        { id: 'land_plains/tree_young', x: -1, y: -0.75, scale: 1.3 },
      ],
    },
    {
      name: 'picnic',
      weight: 0.5,
      fits: (s) => !s.wood && s.form < 0.5 && (wayside(s) || roomy(s)),
      pieces: [
        { id: 'land_plains/worn_spot', x: -0.8, y: -0.5, flat: true },
        { id: 'land_forest/oak_c', x: -0.8, y: -0.5, scale: 1.5 },
        { id: 'land_plains/picnic', x: 0.05, y: 0.1 },
        { id: 'land_plains/buttercups', x: 0.85, y: -0.3 },
        { id: 'land_plains/yarrow', x: 0.5, y: 0.8 },
        { id: 'land_plains/rose', x: -0.3, y: -1.05 },
      ],
    },
    {
      name: 'old plough',
      weight: 1,
      fits: roomy,
      pieces: [
        { id: 'land_plains/worn_spot', x: 0.1, y: 0.1, scale: 1.1, flat: true },
        { id: 'land_plains/plough', x: 0, y: 0 },
        { id: 'land_plains/thistle', x: 0.7, y: -0.3 },
        { id: 'land_plains/grass_sorrel', x: -0.6, y: -0.35 },
        { id: 'banks/poppies', x: 0.15, y: 0.62 },
        { id: 'land_plains/thistle', x: 0.95, y: 0.1, scale: 0.8 },
      ],
    },
    {
      name: 'old wall',
      weight: 1.1,
      fits: roomy,
      pieces: [
        { id: 'land_plains/worn_spot', x: 0, y: 0.15, flat: true },
        { id: 'dressing/wall_A', x: -0.72, y: 0 },
        { id: 'dressing/wall_gap_A', x: 0, y: 0 },
        { id: 'dressing/wall_end', x: 0.68, y: 0.02 },
        { id: 'banks/foxgloves', x: -0.45, y: 0.4 },
        { id: 'banks/stones_flower', x: 0.42, y: 0.5 },
        { id: 'land_plains/rose', x: -1.1, y: -0.45 },
        { id: 'land_plains/willow', x: 0.3, y: -0.75, scale: 0.8 },
        { id: 'banks/cornflowers', x: 0.95, y: 0.6 },
      ],
    },
    {
      name: 'beehives',
      weight: 1.1,
      fits: (s) => s.open && s.wood < 5 && s.form < 0.4 && !parcelAt(s.seed, s.wx, s.wy, 1.6),
      pieces: [
        { id: 'land_plains/worn_spot', x: 0.1, y: 0.15, scale: 1.25, flat: true },
        { id: 'dressing/beehives_A', x: 0, y: 0 },
        { id: 'land_forest/maple_b', x: -0.7, y: -0.35, scale: 1.4 },
        { id: 'land_forest/shrub_hazel', x: 0.25, y: -0.95, scale: 1.4 },
        { id: 'banks/clover', x: 0.5, y: 0.35 },
        { id: 'land_plains/sage', x: 0.05, y: 0.62 },
        { id: 'land_plains/sage', x: 0.95, y: -0.1 },
        { id: 'land_plains/sage', x: -0.4, y: 0.5 },
      ],
    },
    {
      // a wet hollow: willows over rushes
      name: 'willow hollow',
      weight: 4,
      fits: (s) => s.form < -0.35 && s.wood < 4 && roomy(s),
      pieces: [
        { id: 'land_plains/willow', x: -0.35, y: -0.45, scale: 1.15 },
        { id: 'land_plains/willow', x: 0.55, y: -0.65, scale: 0.9, flip: true },
        { id: 'banks/reed_grass', x: 0.1, y: 0.05 },
        { id: 'banks/reed_cattail', x: 0.45, y: 0.15 },
        { id: 'banks/grass_tall', x: -0.35, y: 0.35 },
        { id: 'banks/reed_grass', x: 0.75, y: 0.5, odds: 0.7 },
        { id: 'land_plains/buttercups', x: 0.15, y: 0.8 },
      ],
    },
    {
      name: 'field stones',
      weight: 1.6,
      fits: (s) => s.form > 0.1 && roomy(s),
      pieces: [
        { id: 'land_plains/fieldstones', x: 0, y: 0, scale: 1.25 },
        { id: 'banks/boulder', x: 0.55, y: 0.12 },
        { id: 'land_plains/fieldstones', x: -0.3, y: 0.55, scale: 0.8, flip: true },
        { id: 'land_plains/grass_silver', x: 0.32, y: -0.5 },
        { id: 'land_plains/broom', x: -0.55, y: -0.3 },
        { id: 'banks/grass_tall', x: 0.42, y: 0.6, odds: 0.7 },
      ],
    },
    {
      name: 'thicket',
      weight: 2.6,
      fits: roomy,
      pieces: [
        { id: 'land_plains/rose', x: 0, y: 0, scale: 1.2 },
        { id: 'land_forest/shrub_haw', x: 0.42, y: -0.18, scale: 1.25 },
        { id: 'land_forest/oak_b', x: -0.25, y: -0.5, scale: 1.5, odds: 0.7 },
        { id: 'land_plains/tree_young', x: 0.45, y: -0.65, scale: 1.4 },
        { id: 'land_plains/broom', x: -0.45, y: 0.2 },
        { id: 'land_forest/shrub_bramble', x: 0.3, y: 0.4 },
        { id: 'banks/raspberry', x: 0.82, y: 0.2 },
        { id: 'banks/grass_tall', x: -0.12, y: 0.55 },
        { id: 'land_plains/tree_young', x: -0.85, y: -0.2, scale: 1.15, odds: 0.6 },
      ],
    },
  ],
  drifts: [
    WOOD_MANTLE,
    // what grows round a lone tree, in some stretches
    {
      of: [
        ...[
          'land_plains/tree_young',
          'banks/shrub_white',
          'land_forest/maple_b',
          'land_plains/rose',
        ],
        ...[
          'land_forest/shrub_hazel',
          'land_plains/broom',
          'land_forest/birch_b',
          'banks/shrub_pink',
        ],
      ],
      mixed: true,
      // few, and those close about their tree
      across: 9,
      land: 0.28,
      thick: 2.6,
      size: [1.05, 1.5],
      where: (s) => (s.trees && !parcelAt(s.seed, s.wx, s.wy) ? 0.9 : 0),
    },
    {
      of: ['banks/grass_feather'],
      across: 5,
      land: 0.05,
      thick: 6,
      size: [0.8, 1.3],
      where: (s) => (quiet(s) ? s.form * 2.4 : 0),
    },
    {
      of: ['land_plains/grass_sorrel'],
      across: 5,
      land: 0.03,
      thick: 6,
      size: [0.8, 1.2],
      where: (s) => (quiet(s) ? 1 - s.wood * 0.25 : 0),
    },
    // the last of the meadow toward dry country: thistle and pale grass, and thorn in clumps
    {
      of: ['land_plains/thistle', 'land_plains/grass_silver', 'banks/grass_feather'],
      mixed: true,
      across: 2.6,
      land: 0.3,
      thick: 2.6,
      size: [0.6, 1.15],
      where: (s) => {
        const d = dryFar(s.seed, s.wx, s.wy);
        return quiet(s) && d > 1.8 && d < 7 ? 1 - Math.abs(d - 4.2) * 0.22 : 0;
      },
    },
    {
      of: [
        'land_forest/shrub_haw',
        'banks/thornbush',
        'land_plains/broom',
        'land_forest/shrub_haw',
      ],
      mixed: true,
      across: 3.4,
      land: 0.22,
      thick: 1.5,
      size: [0.9, 1.55],
      where: (s) => {
        const d = dryFar(s.seed, s.wx, s.wy);
        return quiet(s) && d > 2.6 && d < 8 ? 1 : 0;
      },
    },
    // thistles and molehills on what is grazed
    {
      of: ['land_plains/thistle'],
      across: 3,
      land: 0.05,
      thick: 3,
      size: [0.6, 1.05],
      where: (s) => (parcelAt(s.seed, s.wx, s.wy, -0.6)?.use === 'pasture' ? 1 : 0),
    },
    // and clumps of them round a herd in the open, which leaves them standing
    {
      of: ['land_plains/thistle'],
      across: 1.6,
      land: 0.22,
      thick: 3.4,
      size: [0.6, 1.1],
      where: (s) => {
        if (parcelAt(s.seed, s.wx, s.wy)) return 0;
        const { cropped, bare } = hoovesAt(s.seed, s.wx, s.wy);
        return bare < 0 && cropped > -0.45 && cropped < 0.75 ? 1 : 0;
      },
    },
    {
      of: ['land_plains/molehills'],
      across: 5,
      land: 0.04,
      thick: 2,
      size: [0.6, 0.8],
      where: (s) => (parcelAt(s.seed, s.wx, s.wy, -0.6)?.use === 'pasture' ? 1 : 0),
    },
    // the edge of a wood: what grows in half shade
    {
      of: [
        'banks/ferns',
        'banks/bluebells',
        'banks/anemones',
        'banks/foxgloves',
        'banks/raspberry',
      ],
      across: 5,
      land: 0.4,
      thick: 2.4,
      where: (s) => (s.wood ? 0.8 : 0),
    },
    {
      of: [
        'land_forest/shrub_hazel_b',
        'land_plains/tree_young',
        'banks/shrub_white',
        'land_plains/broom',
      ],
      mixed: true,
      across: 6,
      land: 0.26,
      thick: 1.6,
      size: [0.9, 1.3],
      where: (s) => (s.wood ? 0.8 : 0),
    },
    // stones come down from rock, half sunk in the grass, a few heaps with none between
    {
      of: ['land_plains/fieldstones'],
      across: 3.2,
      land: 0.16,
      thick: 2.2,
      size: [0.55, 1.15],
      where: (s) => (s.stone ? 1 : 0),
    },
  ],
};
