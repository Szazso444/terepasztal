import { HALF_W } from '../engine/iso';

/**
 * The terrain dressing kit: painted fences, hedges, stone walls, dirt paths, crop patches, hay and
 * small goods (`public/assets/dressing.png` + `.json`, packed from `assets/source/terrain-dressing-*`
 * at four texels per world pixel). It is decoration only: it is placed at draw time from data that
 * already exists (dressingRules.ts) and never takes part in what a player can do.
 *
 * Without the files the group is empty (`src/art/index.ts`), the frames are missing and nothing is
 * drawn.
 */
export const DRESSING_GROUP = 'dressing';

/** The frame key of a kit piece. */
export const dressingKey = (name: string) => `${DRESSING_GROUP}/${name}`;

export type Family = 'fence' | 'hedge' | 'wall';

/**
 * Horizontal world px between the end posts of one segment of each family, as measured on the
 * pictures (docs in the pictures' report): a segment covers half a tile edge for the fence, a little
 * less for the two others. One tile step along an axis moves 32 world px across the screen
 * (`HALF_W`), so this is also the step along the run, in tiles, times 32.
 */
export const SEGMENT_PX: Record<Family, number> = { fence: 16, hedge: 14, wall: 13.5 };

/** The step of a run of `family` along its axis, in tiles. */
export const segmentStep = (family: Family) => SEGMENT_PX[family] / HALF_W;

/** Pieces whose picture exists in one direction only (the light would flip if it were mirrored). */
export const DIRECTION_A_ONLY: ReadonlySet<string> = new Set([
  'fence_gate',
  'hedge_end',
  'wall_end',
  'path_end',
  'path_T',
]);

export const CROPS = [
  'crop_wheat',
  'crop_seedlings',
  'crop_plough',
  'crop_cabbage',
  'crop_stubble',
] as const;
export const HAY = ['haystack_round', 'hay_rick', 'hay_bales', 'wheat_sheaves'] as const;
export const GOODS = ['crate', 'crate_stack', 'sacks', 'barrels'] as const;
export const GARDEN_CROPS = ['crop_cabbage', 'crop_seedlings', 'crop_plough'] as const;

/** Every picture the placement rules can emit (the test reads the packed atlas against it). */
export const EMITTABLE = [
  'fence_A',
  'fence_B',
  'fence_gate',
  'hedge_A',
  'hedge_B',
  'wall_A',
  'wall_B',
  'wall_pillar',
  'path_A',
  'path_B',
  'path_bend_high',
  'path_bend_low',
  ...CROPS,
  ...HAY,
  ...GOODS,
  'rocks_small',
  'rocks_large',
  'trough',
  'woodpile',
] as const;

/** The soft contact shadow under a standing piece; one picture, scaled. */
export const SHADOW_FRAME = 'shadow_soft';

/** Width in world px of the contact shadow each standing piece throws. */
export const SHADOW_WIDTH: Readonly<Record<string, number>> = {
  haystack_round: 20,
  hay_rick: 17,
  hay_bales: 12,
  wheat_sheaves: 11,
  crate: 8,
  crate_stack: 13,
  sacks: 11,
  barrels: 11,
  rocks_small: 8,
  rocks_large: 14,
  trough: 11,
  woodpile: 12,
  wall_pillar: 6,
};
