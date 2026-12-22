import { hash2 } from '../engine/rng';
import { surfaceNoise } from './terrainMaterials';

/**
 * Draw-time grouping of small scenery. The renderer decides tile by tile what to scatter (grass
 * tufts and pebbles baked into the landscape image, `scatterFor`'s reeds, bushes, flowers, boulders
 * and young trees); this module gives each of those families a slow, seeded density field so they
 * come in clumps with quiet ground between, instead of an even sprinkle. It is the one place that
 * holds the scale and contrast: nothing here reaches the map, the simulation or the save, and the
 * map's own props (forest trees, deposits, the generator's bushes and flowers) are not touched.
 *
 * The field is a function of the world seed and world tile coordinates alone, so it is the same
 * after a reload, across chunk and region borders, when the world grows, and in whichever order
 * tiles are drawn. Its mean is 1 (see `FLOOR`), so a family's total stays what it was.
 */

/** Dev-only switch for before/after pictures: `VITE_CLUSTERS_OFF=1 npm run dev` draws an even spread. */
let on = !(import.meta.env.DEV && import.meta.env.VITE_CLUSTERS_OFF === '1');
export const clustersOn = () => on;
/** Tests only: compare with the even spread. */
export const setClustersOn = (value: boolean) => {
  on = value;
};

export type ClusterFamily =
  'tuft' | 'pebble' | 'reeds' | 'rocks' | 'bushes' | 'drift' | 'thicket' | 'lily';

/** Cluster size per family, in tiles across one clump (the lowest octave's wavelength). */
export const CLUSTER_SIZE: Record<ClusterFamily, number> = {
  tuft: 9, // grass tufts: broad swards and thin patches
  pebble: 7,
  reeds: 5, // reeds follow a shore in beds, not in a line of single stems
  rocks: 6,
  bushes: 6,
  drift: 8, // flowers in a drift across open grass
  thicket: 9, // a copse in a clearing
  lily: 5, // lily pads in one corner of a lake
};

/**
 * How hard the field is cut into clumps and gaps: the noise (0.5 at its middle, rarely beyond
 * 0.5 +- 0.25) is stretched over this window, so the density sits near its floor over a third of
 * the land and near its peak over another third, with a short ramp between.
 */
const WINDOW = 0.14;
/** Density in the quietest ground, as a share of the average: near nothing, never exactly bare. */
export const FLOOR = 0.08;
/** The densest ground, as a multiple of the average. Mean stays 1 because the ramp is symmetric. */
export const PEAK = 2 - FLOOR;

/** Second octave: wavelength ratio and weight, so a clump has a ragged edge, not a round one. */
const OCTAVE = 2.7;
const OCTAVE_WEIGHT = 0.3;

/** A different seed offset per family, so the families are not clumped in the same places. */
const FAMILY_SEED: Record<ClusterFamily, number> = {
  tuft: 4101,
  pebble: 4111,
  reeds: 4127,
  rocks: 4133,
  bushes: 4139,
  drift: 4153,
  thicket: 4157,
  lily: 4159,
};

/** Value noise in 0..1 at world tile (wx, wy); smooth, with mean 0.5. */
export function clusterNoise(family: ClusterFamily, wx: number, wy: number, seed: number) {
  const f = 1 / CLUSTER_SIZE[family],
    s = FAMILY_SEED[family] + seed;
  // the lattice is shifted per family and seed so no family's clumps line up on the origin
  const ox = hash2(s, 1, 77) * 64,
    oy = hash2(s, 2, 77) * 64;
  const a = surfaceNoise(wx * f + ox, wy * f + oy, s),
    b = surfaceNoise(wx * f * OCTAVE + oy, wy * f * OCTAVE + ox, s + 1);
  return (a * (1 - OCTAVE_WEIGHT) + b * OCTAVE_WEIGHT - 0.5) * 1.15 + 0.5;
}

/**
 * The density of a family at world tile (wx, wy), as a multiple of its even-spread amount: between
 * `FLOOR` and `PEAK`, 1 on average. Always 1 with the dev switch off.
 */
export function clusterDensity(family: ClusterFamily, wx: number, wy: number, seed: number) {
  if (!on) return 1;
  const t = Math.max(
    0,
    Math.min(1, (clusterNoise(family, wx, wy, seed) - 0.5) / (2 * WINDOW) + 0.5),
  );
  return FLOOR + (PEAK - FLOOR) * (t * t * (3 - 2 * t));
}
