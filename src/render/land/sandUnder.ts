/**
 * What ties a plant, a rock or a post to the sand it stands in: a low heap the wind has blown against
 * its foot, with litter and a few small stones in it, drawn on the ground under the picture. Its
 * shadow is its picture's own (`_shade`). under.ts asks for it on the sand desert's tiles.
 */
import { hash2 } from '../../engine/rng';
import type { Season } from '../../sim/weather';
import type { GameMap } from '../../world/tiles';
import type { UnderPiece } from './under';

/** Which pictures have one, how wide it is against the picture, and world px below the foot it lies. */
const HEAPS: readonly (readonly [RegExp, number, number])[] = [
  [/date_palms/, 0.62, 1],
  [/date_palm|acacia/, 0.5, 1],
  [/young_palm|tamarisk|oasis_reeds/, 0.95, 0.5],
  [/thornbush|desert_grass|desert_flowers/, 1.12, 0.5],
  [/carved_rock|dark_boulders|dark_stones/, 1.18, 0],
  [/waymark|bones|branch|goods|well/, 1.2, 0],
];
/** World px the heap's picture is wide (assets/source/land-desert/pieces.json). */
const WIDE = 58;
const TINT: Readonly<Record<Season, number>> = {
  spring: 0xffffff,
  summer: 0xffffff,
  autumn: 0xfff4e6,
  winter: 0xe4e6ec,
};

export function sandUnder(
  map: GameMap,
  season: Season,
  key: string,
  x: number,
  y: number,
  width: number,
): UnderPiece[] {
  if (!key.startsWith('land_desert/')) return [];
  const heap = HEAPS.find((h) => h[0].test(key));
  if (!heap) return [];
  const a = Math.round((x + map.originX) * 16),
    b = Math.round((y + map.originY) * 16),
    roll = (k: number) => hash2(a + k, b - 3 * k, map.seed + 4501),
    k = (Math.max(13, Math.min(58, width * heap[1])) / WIDE) * (0.92 + 0.2 * roll(1));
  return [
    {
      ...{ key: `land_desert/heap_${Math.floor(roll(2) * 3)}`, dx: width * 0.02, dy: heap[2] },
      ...{ sx: k, sy: k * 0.92, tint: TINT[season], alpha: 1, flat: true },
    },
  ];
}
