/**
 * What stands in the marsh: alders on stilt roots and cypresses in groups by the water, reeds in
 * belts along its edge, rotting trunks, and here and there what people and animals left: a hut on
 * stilts with its plank walk, a boat gone under, eel traps, a heron's nest, an otter at its fish.
 */
import { hash2 } from '../../../engine/rng';
import { Biome, climateAtIndex, type GameMap, type PropInstance } from '../../../world/tiles';
import { depth, low } from '../swamp';
import type { PlaceBook, PlaceSpot } from '../places';

const at = (id: string) => `land_swamp/${id}`;
/** Whether the middle of the tile is under water, and how far the ground round it is from dry. */
const water = (s: PlaceSpot) => depth(s, s.wx, s.wy) > 0.05;
const wet = (s: PlaceSpot) => low(s) > 0.15;
/** 1 along the edge of the water, 0 out on it and on dry ground. */
const edge = (s: PlaceSpot) => Math.max(0, 1 - Math.abs(low(s) - 0.18) / 0.4);
/** 1 in the water and along it, 0 on dry ground. */
const drowned = (s: PlaceSpot) => Math.max(0, Math.min(1, low(s) * 2.5 + 0.4));
const shore = (s: PlaceSpot) => s.water > 0;

export const SWAMP_PLACES: PlaceBook = {
  apart: 2,
  empty: 0.04,
  places: [
    {
      name: 'hut on stilts',
      weight: 2.2,
      fits: (s) => wet(s) && !shore(s),
      pieces: [
        { id: at('hut'), x: 0, y: 0 },
        { id: at('walk_y'), x: -0.12, y: 0.76 },
        { id: at('walk_y'), x: -0.12, y: 1.46 },
        { id: at('lantern'), x: 0.32, y: 1.3 },
        { id: at('traps'), x: 0.75, y: 0.5 },
        { id: at('cattail_wide'), x: 0.6, y: -0.35 },
        { id: at('cattail'), x: -0.6, y: 0.3 },
        { id: at('alder'), x: -0.75, y: -0.6, odds: 0.7 },
      ],
    },
    {
      name: 'plank walk',
      weight: 2.6,
      fits: (s) => wet(s),
      pieces: [
        { id: at('walk_x'), x: -1.4, y: 0 },
        { id: at('walk_x'), x: -0.7, y: 0 },
        { id: at('walk_x'), x: 0, y: 0 },
        { id: at('walk_x'), x: 0.7, y: 0 },
        { id: at('walk_x'), x: 1.4, y: 0, odds: 0.6 },
        { id: at('lantern'), x: 0.35, y: -0.36 },
        { id: at('cattail'), x: -0.9, y: 0.42 },
        { id: at('iris'), x: 0.8, y: 0.45 },
        { id: at('cattail_wide'), x: -0.3, y: -0.5 },
      ],
    },
    {
      name: 'sunken boat',
      weight: 2.8,
      fits: (s) => water(s),
      pieces: [
        { id: at('boat'), x: 0, y: 0 },
        { id: at('cattail_wide'), x: -0.5, y: 0.05 },
        { id: at('cattail'), x: 0.12, y: -0.55 },
        { id: at('duckweed'), x: 0.4, y: 0.5, scale: 0.8 },
        { id: at('traps'), x: 0.62, y: -0.3, odds: 0.5 },
        { id: at('frog'), x: -0.1, y: 0.55, odds: 0.7 },
      ],
    },
    {
      name: "heron's nest",
      weight: 2.2,
      fits: (s) => wet(s) && !s.wood,
      pieces: [
        { id: at('nest'), x: 0, y: 0 },
        { id: at('sedge'), x: 0.34, y: 0.1 },
        { id: at('sedge_small'), x: -0.2, y: 0.34 },
        { id: at('reeds_belt'), x: 0.1, y: -0.65 },
        { id: at('log_rotten'), x: 0.75, y: 0.6 },
      ],
    },
    {
      name: 'otter at its fish',
      weight: 1.9,
      fits: (s) => wet(s) && !shore(s),
      pieces: [
        { id: at('otter'), x: 0, y: 0 },
        { id: at('sedge'), x: -0.42, y: -0.2 },
        { id: at('marigold'), x: 0.3, y: 0.34 },
        { id: at('sedge_small'), x: 0.4, y: -0.34 },
      ],
    },
    {
      name: 'alder carr',
      weight: 5,
      fits: () => true,
      pieces: [
        { id: at('alder'), x: 0, y: 0, scale: 1.1 },
        { id: at('alder'), x: 0.75, y: -0.45, scale: 0.92, flip: true },
        { id: at('cypress'), x: -0.5, y: 0.7, scale: 0.9, odds: 0.7 },
        { id: at('roots'), x: 0.5, y: 0.42 },
        { id: at('marigold'), x: -0.42, y: 0.1 },
        { id: at('stump_fungi'), x: 0.2, y: 0.85, odds: 0.6 },
        { id: at('willow_grey'), x: -0.8, y: -0.4, odds: 0.6 },
      ],
    },
    {
      name: 'cypresses',
      weight: 3.4,
      fits: (s) => wet(s),
      pieces: [
        { id: at('cypress'), x: 0, y: 0, scale: 1.2 },
        { id: at('cypress'), x: 0.62, y: 0.1, scale: 0.95, flip: true },
        { id: at('cypress'), x: 0.1, y: -0.7, scale: 1.05 },
        { id: at('duckweed'), x: -0.4, y: 0.5, scale: 0.9 },
        { id: at('sedge_small'), x: 0.35, y: 0.55 },
      ],
    },
    {
      name: 'drowned trees',
      weight: 3,
      fits: (s) => wet(s),
      pieces: [
        { id: at('deadtree_moss'), x: 0, y: 0 },
        { id: at('deadtree_moss'), x: 0.7, y: -0.5, scale: 0.78, flip: true, odds: 0.7 },
        { id: at('log_rotten'), x: 0.15, y: 0.6 },
        { id: at('cattail'), x: -0.42, y: 0.15 },
        { id: at('frog'), x: -0.2, y: 0.75, odds: 0.6 },
      ],
    },
    {
      name: 'fallen giant',
      weight: 2,
      fits: (s) => !shore(s),
      pieces: [
        { id: at('log_rotten'), x: 0, y: 0, scale: 1.2 },
        { id: at('stump_fungi'), x: -0.62, y: -0.42 },
        { id: at('marigold'), x: 0.2, y: 0.4 },
        { id: at('sedge'), x: 0.7, y: -0.1 },
        { id: at('iris'), x: -0.3, y: 0.42 },
      ],
    },
  ],
  drifts: [
    // belts of reed along the water, all of a belt one way
    {
      of: [at('reeds_belt'), at('reeds_long')],
      across: 4,
      land: 0.44,
      thick: 3.4,
      size: [0.8, 1.1],
      where: drowned,
    },
    {
      of: [at('cattail_wide'), at('cattail')],
      across: 4,
      land: 0.32,
      thick: 4,
      where: (s) => edge(s) * 1.3,
    },
    {
      of: [at('sedge'), at('sedge_small')],
      across: 4,
      land: 0.4,
      thick: 3.2,
      size: [0.7, 1.15],
      mixed: true,
      where: (s) => 0.9 - low(s) * 0.6,
    },
    {
      of: [at('iris'), at('marigold')],
      across: 5,
      land: 0.26,
      thick: 5,
      where: (s) => edge(s) * 1.4,
    },
    { of: [at('alder'), at('willow_grey')], across: 5, land: 0.26, thick: 1.5, size: [0.75, 1.1] },
  ],
};

/** What the map's own reeds and dead trees are in the marsh, by the draw of their place. */
const REEDS = [at('cattail_wide'), at('sedge'), at('cattail'), at('iris')],
  SNAGS = [at('deadtree_moss'), at('deadtree_moss'), at('stump_fungi')];
/** The picture of what the map set on tile (x, y), where that is in the marsh, or null. */
export function marshPicture(map: GameMap, x: number, y: number, p: PropInstance) {
  const list = p.kind === 'reeds' ? REEDS : p.kind === 'deadtree' ? SNAGS : null;
  if (!list || climateAtIndex(map, y * map.w + x) !== Biome.Swamp) return null;
  const r = hash2(
    Math.round((x + map.originX + p.ox) * 16),
    Math.round((y + map.originY + p.oy) * 16),
    map.seed + 3137,
  );
  return { key: list[Math.floor(r * list.length)], scale: 0.8 + 0.35 * ((r * 11) % 1) };
}
