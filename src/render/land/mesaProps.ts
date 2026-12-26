/**
 * What the map itself strews over the red country (its trees, cacti, shrubs and boulders,
 * src/world/mapgen.ts) in that country's own pictures: a dead tree is a juniper, alive or bleached,
 * a boulder is red. The prop stays what it is; only its picture is another. And the tint that turns
 * the grey stones of a river's bank into red ones.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex, type GameMap, type PropInstance } from '../../world/tiles';

export interface OwnPicture {
  key: string;
  scale: number;
  /** its light and its lean allow it the other way round */
  flip: boolean;
}
type Choice = readonly [id: string, share: number, flips: boolean, low: number, high: number];

const OPEN: Readonly<Partial<Record<PropInstance['kind'], readonly Choice[]>>> = {
  cactus: [
    ['saguaro_arm', 0.16, false, 0.7, 1.15],
    ['saguaro_old', 0.28, true, 0.7, 1.1],
    ['saguaro_giant', 0.36, true, 0.85, 1.1],
    ['saguaro_bent', 0.5, true, 0.65, 1.1],
    ['saguaro_young', 0.62, false, 0.8, 1.3],
    ['saguaro_grey', 0.76, true, 0.75, 1.1],
    ['prickly_pear', 0.88, false, 0.85, 1.1],
    ['barrel_cacti', 1, false, 0.85, 1.1],
  ],
  boulder: [
    ['blocks_b', 0.35, false, 0.7, 1],
    ['blocks_a', 0.65, false, 0.7, 1],
    ['blocks_c', 1, false, 0.7, 1],
  ],
  rock: [['red_stones', 1, false, 0.8, 1.15]],
  deadtree: [
    ['bleached_juniper', 0.25, true, 0.8, 1.05],
    ['bleached_low', 0.45, true, 0.85, 1.05],
    ['juniper_low', 0.68, true, 0.8, 1.05],
    ['juniper_tall', 0.86, true, 0.8, 1.05],
    ['twisted_juniper', 1, true, 0.8, 1.05],
  ],
  // where a wood of another land ends at its edge
  birch: [['juniper_low', 1, true, 0.6, 0.85]],
  oak: [['juniper_tall', 1, true, 0.55, 0.8]],
  bush: [['sage_wide', 1, true, 0.8, 1.1]],
  dryshrub: [
    ['sagebrush', 0.35, false, 0.8, 1.05],
    ['tuft_c', 0.7, false, 0.9, 1.15],
    ['tuft_a', 1, false, 0.9, 1.15],
  ],
};
/**
 * What may be drawn the other way round: what throws a shadow that is a picture of its own. The low
 * things have theirs in the picture, and it falls to the right.
 */
export const TURNS = /^land_mesa\/(saguaro(?!_young)|twisted|juniper_tall|bleached_juniper)/;
/** Its woods are junipers, a dead one here and there. */
const WOOD: readonly Choice[] = [
  ['twisted_juniper', 0.28, true, 0.75, 1.1],
  ['juniper_tall', 0.56, true, 0.75, 1.1],
  ['juniper_low', 0.84, true, 0.75, 1.1],
  ['bleached_juniper', 1, true, 0.75, 1],
];

/** The picture prop `p` of tile (x, y) has in the red country, or null: the one it has anywhere. */
export function mesaPicture(
  map: GameMap,
  x: number,
  y: number,
  p: PropInstance,
): OwnPicture | null {
  const i = y * map.w + x;
  if (climateAtIndex(map, i) !== Biome.Mesa) return null;
  const list =
    p.kind === 'deadtree' && map.terrain[i] === Terrain.Forest ? WOOD : (OPEN[p.kind] ?? null);
  if (!list) return null;
  const a = Math.round((x + map.originX + p.ox) * 16),
    b = Math.round((y + map.originY + p.oy) * 16),
    r = hash2(a, b, map.seed + 3083),
    [id, , flips, low, high] = list.find((c) => r < c[1]) ?? list[list.length - 1];
  return {
    key: `land_mesa/${id}`,
    scale: low + (high - low) * hash2(b, a, map.seed + 3089),
    flip: flips && TURNS.test(`land_mesa/${id}`) && hash2(a, b, map.seed + 3091) < 0.5,
  };
}

/** The bank's stones, which are painted grey, are of the red rock here. */
const RUST = 0xf0a075;
const GREY = /^(rock_|boulder|cluster|trio|pair|split|slab|outcrop|ledge|run_|pebbles)/;
/** The tint of the wild piece `id` on tile (x, y): white, but for a grey stone in the red country. */
export function stoneTint(map: GameMap, x: number, y: number, id: string) {
  const tx = Math.max(0, Math.min(map.w - 1, Math.round(x))),
    ty = Math.max(0, Math.min(map.h - 1, Math.round(y)));
  return GREY.test(id) && climateAtIndex(map, ty * map.w + tx) === Biome.Mesa ? RUST : 0xffffff;
}
/**
 * A stone of the bank in the red country: one on dry land is one of its own, one in the water keeps
 * its picture (and its foot and foam) and takes the tint.
 */
export function redStone<P extends { id: string; x: number; y: number; foam: boolean }>(
  map: GameMap,
  piece: P,
): P {
  if (piece.foam || stoneTint(map, piece.x, piece.y, piece.id) === 0xffffff) return piece;
  const loose = /^(run_|pebbles|rock_s)/.test(piece.id),
    big = /^(rock_l|cluster|outcrop|ledge)/.test(piece.id);
  return {
    ...piece,
    id: `land_mesa/${loose ? 'red_stones' : 'red_boulders'}`,
    scale: loose ? 0.8 : big ? 0.75 : 0.55,
  };
}
/** One tint over another. */
export function mixTint(a: number, b: number) {
  if (a === 0xffffff) return b;
  if (b === 0xffffff) return a;
  let out = 0;
  for (const s of [16, 8, 0]) out |= Math.round((((a >> s) & 255) * ((b >> s) & 255)) / 255) << s;
  return out;
}
