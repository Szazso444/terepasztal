/**
 * What the map itself strews over the sand desert (its trees, cacti, shrubs, boulders and dead
 * trees, src/world/mapgen.ts) in the desert's own pictures: date palms where water is near, wide
 * acacias where it is not, thorn and grass in the place of a cactus, dark polished stones. The prop
 * stays what it is; only its picture is another. The red country has its own (mesaProps.ts).
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex, type GameMap, type PropInstance } from '../../world/tiles';
import { surfaceNoise } from '../terrainMaterials';
import { oasesIn } from './oases';
import { mesaPicture, redStone, stoneTint, type OwnPicture } from './mesaProps';

type Choice = readonly [id: string, share: number, flips: boolean, low: number, high: number];
type Kind = PropInstance['kind'];

const DRY: Readonly<Partial<Record<Kind, readonly Choice[]>>> = {
  acacia: [['acacia', 1, true, 0.75, 1.05]],
  cactus: [
    ['thornbush', 0.4, true, 0.8, 1.15],
    ['desert_grass', 0.75, false, 0.8, 1.1],
    ['tamarisk', 1, true, 0.6, 0.8],
  ],
  deadtree: [
    ['branch', 0.45, true, 0.8, 1.1],
    ['thornbush', 0.75, true, 0.9, 1.25],
    ['acacia', 1, true, 0.55, 0.8],
  ],
  boulder: [
    ['dark_boulders', 0.7, false, 0.6, 0.95],
    ['carved_rock', 1, false, 0.55, 0.8],
  ],
  rock: [['dark_stones', 1, false, 0.8, 1.1]],
  dryshrub: [
    ['thornbush', 0.4, true, 0.65, 0.95],
    ['desert_grass_small', 1, false, 0.9, 1.2],
  ],
  bush: [['tamarisk', 1, true, 0.7, 0.95]],
};
/** Within `REACH` tiles of water. */
const WET: Readonly<Partial<Record<Kind, readonly Choice[]>>> = {
  ...DRY,
  acacia: [
    ['date_palm', 0.4, true, 0.7, 1.2],
    ['date_palms', 0.8, true, 0.75, 1.15],
    ['young_palm', 1, true, 0.8, 1.15],
  ],
  cactus: [
    ['young_palm', 0.6, true, 0.8, 1.1],
    ['oasis_reeds', 1, true, 0.8, 1.05],
  ],
  deadtree: [
    ['date_palm', 0.7, true, 0.75, 1],
    ['young_palm', 1, true, 0.8, 1.1],
  ],
};
/** The same between two groves: palms stand in groups, and low green between them. */
const GAP: Readonly<Partial<Record<Kind, readonly Choice[]>>> = {
  ...WET,
  acacia: [
    ['tamarisk', 0.4, true, 0.6, 1],
    ['oasis_reeds', 0.7, true, 0.6, 0.95],
    ['young_palm', 1, true, 0.55, 0.85],
  ],
  deadtree: [
    ['tamarisk', 0.6, true, 0.6, 0.9],
    ['oasis_reeds', 1, true, 0.6, 0.9],
  ],
};
// where a wood of another land ends at the desert's edge its trees stay what they are
const REACH = 2;

/** Tiles to the nearest water within three, 9 when there is none. */
export function waterNear(map: GameMap, x: number, y: number) {
  let best = 9;
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      const tx = x + dx,
        ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) continue;
      // the sea is no water to drink
      const i = ty * map.w + tx;
      if (map.terrain[i] === Terrain.Water && map.biome[i] !== Biome.Ocean)
        best = Math.min(best, Math.max(Math.abs(dx), Math.abs(dy)));
    }
  return best;
}

/** The picture prop `p` of tile (x, y) has in the sand desert, or null: the one it has anywhere. */
export function desertPicture(
  map: GameMap,
  x: number,
  y: number,
  p: PropInstance,
): OwnPicture | null {
  if (climateAtIndex(map, y * map.w + x) !== Biome.Desert || !DRY[p.kind]) return null;
  const wet = waterNear(map, x, y) <= REACH || oasesIn(map, x, y, x, y, 2).length > 0,
    grove = wet && surfaceNoise((x + map.originX) / 2.4, (y + map.originY) / 2.4, 4305) > 0.5,
    list = (wet ? (grove ? WET : GAP) : DRY)[p.kind]!,
    a = Math.round((x + map.originX + p.ox) * 16),
    b = Math.round((y + map.originY + p.oy) * 16),
    r = hash2(a, b, map.seed + 4301),
    [id, , flips, low, high] = list.find((c) => r < c[1]) ?? list[list.length - 1];
  return {
    key: `land_desert/${id}`,
    scale: low + (high - low) * hash2(b, a, map.seed + 4303),
    flip: flips && hash2(a, b, map.seed + 4307) < 0.5,
  };
}

/** The picture of its own that the land of tile (x, y) has for prop `p`, or null. */
export const ownPicture = (map: GameMap, x: number, y: number, p: PropInstance) =>
  mesaPicture(map, x, y, p) ?? desertPicture(map, x, y, p);

/** The bank's grey stones are the desert's pale sandstone here: warm, as if the sun had them long. */
const SANDSTONE = 0xffdfae;
const GREY = /^(rock_|boulder|cluster|trio|pair|split|slab|outcrop|ledge|run_|pebbles|stones_)/;
/** The tint of the wild piece `id` on tile (x, y). */
export function ownTint(map: GameMap, x: number, y: number, id: string) {
  const red = stoneTint(map, x, y, id);
  if (red !== 0xffffff || !GREY.test(id)) return red;
  const tx = Math.max(0, Math.min(map.w - 1, Math.round(x))),
    ty = Math.max(0, Math.min(map.h - 1, Math.round(y)));
  return climateAtIndex(map, ty * map.w + tx) === Biome.Desert ? SANDSTONE : 0xffffff;
}
/** A stone of the bank as the land there has it. */
export const ownStone = redStone;
