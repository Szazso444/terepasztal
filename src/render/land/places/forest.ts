/**
 * What gathers on the open ground of a forest country. The undergrowth thins out from the woods:
 * shrubs under their edge, young trees and fern a little further, single ones beyond. Each wood
 * (woods.ts) has plants of its own.
 */
import type { Drift, PlaceBook, PlaceSpot } from '../places';
import { flowersAt, heartAt, richAt, thicketAt, woodAt, type Wood } from '../woods';

const own = (name: string) => `land_forest/${name}`;
const inWood = (s: PlaceSpot, ...of: Wood[]) => of.includes(woodAt(s.wx, s.wy));
/** 1 under the edge of a wood, to 0 some three tiles out. */
const edge = (s: PlaceSpot) => Math.min(1, s.grove * 3.4 + (s.wood ? 0.25 : 0));

const rich = (s: PlaceSpot) => richAt(s.wx, s.wy);

/** 1 on the open ground in the middle of a clearing, a tile and more from its trees. */
const clearing = (s: PlaceSpot) => (s.deep && !s.wood && s.grove < 0.3 ? 1 : 0);

/** The mantle of a wood out on the grass of another country: bushes and young trees, lower outward. */
export const WOOD_MANTLE: Drift = {
  of: [
    own('shrub_haw'),
    own('shrub_bramble_b'),
    own('shrub_hazel'),
    own('maple_b'),
    own('shrub_bramble'),
    own('shrub_hazel_b'),
  ],
  mixed: true,
  across: 3,
  land: 0.5,
  thick: 5,
  size: [0.5, 1.15],
  where: (s) => (s.wood ? 1 : Math.max(0, s.grove * 3 - 0.15)),
};

export const FOREST_PLACES: PlaceBook = {
  apart: 3,
  empty: 0.1,
  varied: true,
  room: (s) => s.open && s.deep && !s.bank && s.wood < 6,
  places: [
    {
      name: 'charcoal burners',
      weight: 1.5,
      fits: () => true,
      pieces: [
        { id: own('kiln'), x: 0, y: 0 },
        { id: 'dressing/log_stack_A', x: 0.2, y: -0.95 },
        { id: 'dressing/woodpile', x: -0.95, y: 0.05 },
        { id: own('stump_d'), x: 0.95, y: 0.2 },
        { id: own('stump_c'), x: 0.75, y: 0.75 },
        { id: 'dressing/yard_handcart_A', x: -0.1, y: 1, odds: 0.7 },
        { id: own('shrub_hazel'), x: -0.8, y: -0.95 },
      ],
    },
    {
      name: 'forester',
      weight: 1.2,
      fits: () => true,
      pieces: [
        { id: own('hut'), x: 0, y: 0 },
        { id: 'dressing/woodpile', x: 0.75, y: -0.3 },
        { id: own('woodcutter'), x: -0.15, y: 1.05 },
        { id: own('shrub_elder'), x: -0.85, y: -0.5 },
        { id: own('bracken'), x: 0.1, y: -0.8 },
        { id: own('stump_moss'), x: 0.95, y: 0.6, odds: 0.7 },
      ],
    },
    {
      name: 'woodcutters',
      weight: 1.6,
      fits: (s) => s.wood > 0,
      pieces: [
        { id: own('woodcutter'), x: 0, y: 0 },
        { id: 'dressing/log_stack_A', x: -0.15, y: -0.95 },
        { id: 'dressing/log_sledge_A', x: 0.85, y: 0.35 },
        { id: own('stump_b'), x: -0.75, y: 0.3 },
        { id: own('stump_a'), x: -0.35, y: 0.8 },
        { id: own('stump_d'), x: 0.95, y: -0.45 },
        { id: own('bracken'), x: -0.9, y: -0.5 },
      ],
    },
    {
      name: 'spring',
      weight: 1.6,
      fits: (s) => s.form < 0.15,
      pieces: [
        { id: own('spring'), x: 0, y: 0 },
        { id: own('garlic'), x: 0.15, y: 0.65 },
        { id: own('garlic'), x: 0.6, y: 0.4, scale: 0.85, flip: true },
        { id: own('bracken'), x: -0.7, y: 0.15 },
        { id: own('moss_stones'), x: 0.35, y: -0.7, scale: 0.85 },
        { id: own('shrub_hazel'), x: -0.5, y: -0.65 },
        { id: own('maple_y'), x: 0.95, y: -0.35, odds: 0.6 },
      ],
    },
    {
      name: 'fallen giant',
      weight: 2.4,
      fits: () => true,
      pieces: [
        { id: own('fallen_giant'), x: 0, y: 0 },
        { id: own('mushrooms'), x: 0.05, y: 0.65 },
        { id: own('bracken'), x: -0.75, y: 0.35 },
        { id: own('stump_moss'), x: -0.95, y: -0.55 },
        { id: own('bracken_rust'), x: 0.3, y: -0.7, scale: 0.9 },
        { id: own('shrub_hazel'), x: 0.62, y: -0.62, scale: 1.15 },
        { id: own('shrub_bramble_b'), x: 0.98, y: -0.35, scale: 0.8 },
        { id: own('shrub_haw_b'), x: 0.95, y: -0.85, scale: 0.75 },
        { id: own('maple_z'), x: 1.2, y: -0.75, scale: 0.95, odds: 0.7 },
        { id: own('bracken_b'), x: -0.35, y: 0.62, scale: 0.7 },
      ],
    },
    {
      name: 'hollow oak',
      weight: 1.8,
      fits: (s) => !inWood(s, 'birch'),
      pieces: [
        { id: own('hollow_oak'), x: 0, y: 0 },
        { id: own('roots'), x: 0.5, y: 0.5, scale: 0.85 },
        { id: 'banks/bluebells', x: -0.5, y: 0.35 },
        { id: 'banks/bluebells', x: -0.2, y: 0.7 },
        { id: own('bracken'), x: 0.6, y: -0.45 },
        { id: own('log_ivy'), x: -0.6, y: -0.6, odds: 0.8 },
      ],
    },
    {
      name: 'old oak',
      weight: 1.6,
      fits: (s) => s.wood < 3 && !inWood(s, 'birch'),
      pieces: [
        { id: own('oak_old'), x: 0, y: 0, scale: 1.6 },
        { id: 'dressing/bench_A', x: 0.1, y: 0.65, odds: 0.6 },
        { id: own('mushrooms'), x: -0.15, y: 0.55 },
        { id: own('shrub_haw'), x: -0.75, y: -0.35, scale: 0.9 },
        { id: own('shrub_hazel_b'), x: -0.95, y: 0, scale: 0.7 },
        { id: own('shrub_bramble'), x: -0.62, y: -0.75, scale: 0.8 },
      ],
    },
    {
      // one place with all a glade has: two birches and a dark young beech over mossy stones, bracken and
      // foxgloves between, on a floor of its own (`wornBy` in places.ts)
      name: 'birches',
      weight: 2.2,
      fits: (s) => inWood(s, 'birch', 'mixed'),
      pieces: [
        { id: own('birch_tall'), x: 0, y: 0 },
        { id: own('beech_glade'), x: -0.72, y: 0.2 },
        { id: own('birch_side'), x: -0.35, y: 0.66 },
        { id: own('moss_stones'), x: 0.5, y: 0.05, scale: 1.25 },
        { id: own('bracken'), x: -0.15, y: 0.6, scale: 1.1 },
        { id: own('bracken_rust'), x: 0.8, y: -0.4, scale: 1 },
        { id: own('moss_stones'), x: 0.86, y: 0.36, scale: 0.9, flip: true },
        { id: 'banks/foxgloves', x: 0.3, y: 0.42, scale: 1.15 },
        { id: 'banks/foxgloves', x: 0.62, y: 0.72, scale: 0.9 },
        { id: own('bracken_b'), x: 0.98, y: 0.02, scale: 1 },
        { id: own('bracken'), x: 0.42, y: 0.95, scale: 0.85 },
        { id: own('log_ivy'), x: -0.5, y: 0.95, scale: 0.95 },
      ],
    },
    {
      name: 'old felling',
      weight: 2,
      fits: (s) => s.wood < 3,
      pieces: [
        { id: own('stump_c'), x: 0, y: 0 },
        { id: own('stump_a'), x: 0.62, y: -0.3 },
        { id: own('stump_b'), x: -0.5, y: 0.55, flip: true },
        { id: own('maple_z'), x: 0.35, y: 0.35, scale: 0.8 },
        { id: own('maple_y'), x: -0.65, y: -0.35, scale: 0.85 },
        { id: own('bracken'), x: 0.05, y: -0.45, scale: 0.9 },
        { id: own('bracken_b'), x: -0.25, y: 0.3, scale: 0.75 },
        { id: 'banks/foxgloves', x: 0.8, y: 0.2 },
        { id: 'banks/foxgloves', x: 0.55, y: 0.75, scale: 0.8 },
        { id: own('shrub_bramble_b'), x: -0.1, y: 0.95, scale: 0.7, odds: 0.7 },
      ],
    },
    {
      name: 'mushroom ring',
      weight: 1.1,
      fits: () => true,
      pieces: [
        ...Array.from({ length: 8 }, (_, i) => ({
          id: own('mushrooms'),
          x: Math.cos(i * 0.785) * 0.62,
          y: Math.sin(i * 0.785) * 0.62,
          scale: i % 2 ? 0.75 : 0.95,
          flip: i % 3 === 0,
          odds: 0.92,
        })),
        { id: own('stump_moss'), x: 0, y: 0 },
      ],
    },
    {
      name: 'high seat',
      weight: 1.2,
      fits: (s) => s.wood > 0,
      pieces: [
        { id: 'dressing/high_seat', x: 0, y: 0 },
        { id: own('shrub_hazel'), x: -0.5, y: 0.1 },
        { id: own('bracken'), x: 0.36, y: 0.34 },
        { id: own('shrub_bramble'), x: 0.6, y: -0.35 },
      ],
    },
    {
      name: 'mossy boulders',
      weight: 1.8,
      fits: () => true,
      pieces: [
        { id: own('moss_stones'), x: 0, y: 0, scale: 1.3 },
        { id: own('moss_stones'), x: 0.6, y: -0.2, scale: 1.2 },
        { id: own('bracken'), x: -0.55, y: 0.35 },
        { id: own('garlic'), x: 0.3, y: 0.55 },
        { id: own('moss_stones'), x: -0.45, y: -0.55 },
        { id: own('shrub_hazel'), x: 0.1, y: -0.75 },
      ],
    },
  ],
  drifts: [
    {
      // thickets, close under a wood: few, uneven, of all sizes, grown into each other
      of: [
        own('shrub_hazel'),
        own('shrub_bramble'),
        own('shrub_haw'),
        own('shrub_elder'),
        own('shrub_hazel_b'),
        own('shrub_bramble_b'),
        own('shrub_haw_b'),
      ],
      mixed: true,
      across: 2.7,
      land: 0.16,
      thick: 4.6,
      size: [0.5, 1.2],
      where: (s) => (s.wood ? 1 : edge(s) * 0.6),
    },
    {
      // the mantle toward another country: bramble, bushes and young trees, higher inward
      of: [
        own('shrub_bramble_b'),
        own('shrub_haw'),
        own('shrub_hazel'),
        own('maple_z'),
        own('shrub_bramble'),
        own('shrub_haw_b'),
        own('shrub_elder'),
      ],
      mixed: true,
      across: 3,
      land: 0.3,
      thick: 3.2,
      size: [0.45, 1.05],
      where: (s) => (s.deep || s.water ? 0 : 0.85),
    },
    {
      of: ['banks/grass_tall'],
      across: 4,
      land: 0.5,
      thick: 3,
      size: [0.6, 1.1],
      where: (s) => (s.deep ? (inWood(s, 'birch') ? 0.35 : 0) : 0.8),
    },
    {
      // young trees where a wood seeds itself out
      of: [
        own('maple_y'),
        own('beech_y'),
        own('maple_z'),
        own('birch_y'),
        own('beech_y'),
        own('beech_z'),
      ],
      mixed: true,
      across: 4,
      land: 0.3,
      thick: 2,
      size: [0.6, 1.2],
      where: (s) => 0.07 + edge(s) * 0.8,
    },
    {
      // a bed of them: joined in its heart, of three sizes, single plants at its rim
      of: [own('bracken'), own('bracken_b'), own('bracken_rust'), 'banks/ferns'],
      across: 4,
      land: 0.17,
      thick: 6,
      size: [0.45, 1.2],
      where: (s) => (0.25 * rich(s) + edge(s)) * (inWood(s, 'beech') ? 0.4 : 1) - s.form * 0.3,
    },
    {
      of: [own('garlic'), own('garlic_b'), own('garlic_c')],
      mixed: true,
      across: 5,
      land: 0.07,
      thick: 8,
      size: [0.45, 1.2],
      where: (s) => 0.6 * rich(s) + edge(s) - s.form,
    },
    {
      of: ['banks/anemones', 'banks/bluebells', 'banks/foxgloves'],
      across: 5,
      land: 0.09,
      thick: 5,
      size: [0.6, 1.15],
      where: (s) => 0.9 * rich(s) + 0.3 * edge(s) - s.form,
    },
    {
      // the clearing's own, each large enough to be seen from the middle distance: a bed of bracken,
      of: [own('bracken'), own('bracken_b'), own('bracken_rust')],
      mixed: true,
      across: 4.5,
      land: 0.03,
      thick: 8,
      size: [0.95, 1.6],
      where: (s) => clearing(s),
    },
    {
      // a stand of young trees,
      of: [own('maple_y'), own('beech_y'), own('shrub_hazel'), own('maple_z'), own('shrub_elder')],
      mixed: true,
      across: 5,
      land: 0.02,
      thick: 6,
      size: [0.6, 1.2],
      where: (s) => clearing(s),
    },
    {
      // and what an old felling left, with foxgloves between
      of: [
        own('stump_moss'),
        'banks/foxgloves',
        own('stump_c'),
        own('log_ivy'),
        'banks/foxgloves',
        own('stump_a'),
      ],
      mixed: true,
      across: 4,
      land: 0.13,
      thick: 3,
      size: [1, 1.5],
      where: (s) => clearing(s),
    },
    {
      // behind a wood, where its crowns stand dark before the light: bushes and young trees, lower outward
      of: [
        own('shrub_hazel'),
        own('shrub_elder'),
        own('maple_y'),
        own('shrub_haw'),
        own('beech_y'),
        own('shrub_bramble'),
        own('shrub_haw_b'),
      ],
      mixed: true,
      across: 4.5,
      land: 0.17,
      thick: 6,
      size: [0.6, 1.25],
      where: (s) => (!s.open && !s.wood ? 1 : 0),
    },
    {
      // white flowers in the sun of a clearing: a few drifts, close in the middle, and grass between
      // (of three kinds, or the one picture is seen again and again)
      of: [
        'banks/oxeyes',
        'banks/anemones',
        'banks/oxeyes',
        'land_plains/yarrow',
        'banks/oxeyes',
        own('garlic_b'),
      ],
      mixed: true,
      across: 3,
      land: 1,
      thick: 11,
      size: [0.35, 1.5],
      where: (s) => clearing(s) * flowersAt(s.wx, s.wy) * (1 - s.grove * 3),
    },
    {
      of: ['banks/bilberry', 'banks/raspberry'],
      across: 6,
      land: 0.12,
      thick: 3.4,
      size: [0.55, 1.1],
      where: (s) => edge(s),
    },
    {
      // what an old wood leaves lying
      of: [
        own('moss_stones'),
        own('stump_moss'),
        own('log_ivy'),
        own('mushrooms'),
        own('bracken_b'),
        own('mushrooms'),
      ],
      mixed: true,
      across: 4,
      land: 0.32,
      thick: 1.1,
      size: [0.6, 1.1],
      where: (s) => (s.stone ? 1 : 0.1 + 0.8 * edge(s)),
    },
    // (each draws its places by its row in this table: a new one goes to the end)
    {
      // the hem of a wood: beds of fern and a sapling over the last of its leaves
      of: [own('bracken'), own('maple_z'), own('bracken_b'), 'banks/ferns', own('bracken_rust')],
      mixed: true,
      across: 3,
      land: 0.26,
      thick: 4,
      size: [0.5, 1],
      where: (s) => (!s.bank && s.wood && s.wood < 6 && s.open ? 0.8 : s.wood && s.bank ? 0.7 : 0),
    },
    {
      // over the steps of the ground a thicket here and there, with a fallen trunk, a root plate and a rock in
      // the face of it; between two of
      // them the step lies open
      of: [
        own('shrub_hazel'),
        own('bracken'),
        own('log_ivy'),
        own('maple_z'),
        own('moss_stones'),
        own('shrub_elder'),
        own('bracken_b'),
        own('roots'),
        own('shrub_bramble'),
      ],
      mixed: true,
      across: 3,
      land: 1,
      thick: 5,
      size: [0.7, 1.35],
      where: (s) => (s.bank && !s.wood ? thicketAt(s.wx, s.wy) : 0),
    },
    {
      // in the middle of a clearing what is scattered elsewhere stands together: a fallen stem or two,
      // fern over it, a sapling that had the light
      of: [
        own('log_ivy'),
        own('bracken'),
        own('maple_z'),
        own('bracken_rust'),
        own('moss_stones'),
        own('bracken_b'),
        'banks/foxgloves',
      ],
      mixed: true,
      across: 3,
      land: 1,
      thick: 12,
      size: [0.7, 1.25],
      where: (s) => (s.bank || s.settled ? 0 : clearing(s) * heartAt(s.wx, s.wy)),
    },
    {
      // across a tread between two steps, or it would run on between them like a path: a fallen stem,
      // a bed of fern, a bush
      of: [own('log_ivy'), own('bracken'), own('shrub_hazel_b'), own('bracken_b')],
      mixed: true,
      across: 2.2,
      land: 0.5,
      thick: 2,
      size: [0.7, 1],
      where: (s) => (s.tread && !s.wood ? 0.8 : 0),
    },
  ],
};
