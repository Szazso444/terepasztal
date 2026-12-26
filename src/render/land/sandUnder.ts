/**
 * What ties a plant, a rock or a post to the sand it stands in: a low heap the wind has blown against
 * its foot, with litter and a few small stones in it, drawn on the ground under the picture. Its
 * shadow is its picture's own (`_shade`). under.ts asks for it on the sand desert's tiles.
 */
import { hash2 } from '../../engine/rng';
import type { Season } from '../../sim/weather';
import type { GameMap } from '../../world/tiles';
import { waterNear } from './desertProps';
import type { LaidId } from './laid';
import { desertAt, newSpot } from './desertLand';
import { oasesIn } from './oases';
import type { UnderPiece } from './under';

/** Which pictures have one, how wide it is against the picture, and world px below the foot it lies. */
const HEAPS: readonly (readonly [RegExp, number, number])[] = [
  [/crag_/, 0.92, -2],
  [/date_palms/, 0.62, 1],
  [/date_palm|acacia/, 0.5, 1],
  [/young_palm|tamarisk|oasis_reeds/, 0.95, 0.5],
  [/thornbush|desert_grass|desert_flowers/, 1.12, 0.5],
  [/carved_rock|dark_boulders|dark_stones/, 1.18, 0],
  [/waymark|bones|branch|goods|well/, 1.2, 0],
];
/** What stands by it, and how large against its picture. */
const TUFT: LaidId = 'desert_grass_small',
  GROUPS: readonly (readonly [RegExp, readonly (readonly [LaidId, number])[]])[] = [
    [
      /acacia/,
      [
        ['thornbush', 0.62],
        [TUFT, 0.85],
        [TUFT, 0.6],
        ['dark_stones', 0.36],
      ],
    ],
    [
      /tamarisk|thornbush/,
      [
        ['desert_grass', 0.5],
        ['thornbush', 0.45],
        [TUFT, 0.7],
        [TUFT, 0.5],
      ],
    ],
    [
      /carved_rock|dark_boulders/,
      [
        ['dark_boulders', 0.42],
        ['dark_stones', 0.5],
        [TUFT, 0.8],
        ['dark_stones', 0.32],
      ],
    ],
    [
      /desert_grass$/,
      [
        [TUFT, 0.85],
        [TUFT, 0.6],
      ],
    ],
  ];
/** World px the heap's picture is wide (assets/source/land-desert/pieces.json). */
const WIDE = 58;
const TINT: Readonly<Record<Season, number>> = {
  spring: 0xffffff,
  summer: 0xffffff,
  autumn: 0xfff4e6,
  winter: 0xe4e6ec,
};

const STONY: Readonly<Record<Season, number>> = {
  spring: 0xf2d2b0,
  summer: 0xf2d2ae,
  autumn: 0xeccba8,
  winter: 0xd8ccc0,
};
const spot = newSpot();

/** The grass by the water: in the shade, and the blades at a foot; and those further off. */
const GREEN: Readonly<Record<Season, readonly [number, number]>> = {
    spring: [0x587a36, 0x93b04a],
    summer: [0x5a6c32, 0x98a24a],
    autumn: [0x6a6a32, 0xa99a4c],
    winter: [0x6b7350, 0xb0a272],
  },
  STRAW = 0xd2b874;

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
    k =
      (Math.max(13, Math.min(key.includes('crag_') ? 66 : 58, width * heap[1])) / WIDE) *
      (0.92 + 0.2 * roll(1));
  const tx = Math.round(x),
    ty = Math.round(y),
    near = waterNear(map, tx, ty);
  // in the green by the water it stands in the shade of its own leaves, with grass at its foot
  if (near <= 2 || oasesIn(map, tx, ty, tx, ty, 1.5).length) {
    const wide = Math.max(12, Math.min(44, width * heap[1])),
      [pool, blades] = GREEN[season],
      side = roll(3) < 0.5 ? -1 : 1;
    return [
      {
        ...{ key: `land_under/pool_${Math.floor(roll(4) * 3)}`, dx: width * 0.12, dy: 0.5 },
        ...{ sx: (side * wide * 1.2) / 60, sy: (wide * 1.05) / 60 },
        ...{ tint: pool, alpha: near === 2 ? 0.34 : 0.55, flat: true },
        pool: [wide * 0.6, wide * 0.31],
      },
      // the blades at its foot, a few tufts painted into the ground
      ...[0, 1, 2].slice(roll(5) < 0.5 ? 1 : 0).map((n): UnderPiece => {
        const size = Math.max(0.6, Math.min(1.1, wide / 26)) * (0.8 + 0.4 * roll(60 + n));
        return {
          laid: TUFT,
          ...{ key: 'land_desert/tuft', dx: (n - 1) * wide * 0.3 + 3 * (roll(63 + n) - 0.5) },
          ...{ dy: 1.5 + 2.5 * roll(66 + n), sx: side * size, sy: size },
          ...{ tint: near === 2 ? STRAW : blades, alpha: 1, flat: true },
        };
      }),
    ];
  }
  // on stony ground the sand it gathers is that ground's, and under a tree there often is none
  const stony = Math.max(0, Math.min(1, desertAt(x + map.originX, y + map.originY, 9, spot).stony)),
    out: UnderPiece[] = [];
  if (!/acacia/.test(key) || roll(6) > 0.3 + 0.4 * stony)
    out.push({
      ...{ key: 'land_desert/heap', dx: width * 0.02, dy: heap[2] },
      laid: (['heap_0', 'heap_1', 'heap_2'] as const)[Math.floor(roll(2) * 3)],
      ...{ sx: roll(8) < 0.5 ? -k : k, sy: k * (0.7 + 0.3 * roll(9)), alpha: 1, flat: true },
      tint: stony > 0.4 ? STONY[season] : TINT[season],
    });
  // it is seldom alone: a middling one beside it and a few small ones, to its lee
  const group = GROUPS.find((g) => g[0].test(key));
  if (group && roll(7) < 0.55)
    group[1].forEach(([id, most], n) => {
      if (n > 1 && roll(20 + n) < 0.5) return;
      const turn = 0.25 + n * 1.35 + 1.1 * roll(30 + n),
        far = Math.min(26, width * (0.42 + 0.16 * n) * (0.85 + 0.4 * roll(40 + n)) + 4),
        size = most * (0.8 + 0.35 * roll(50 + n));
      out.push({
        laid: id,
        ...{ key: `land_desert/${id}`, dx: Math.cos(turn) * far, dy: Math.sin(turn) * far * 0.5 },
        ...{ sx: size, sy: size, tint: TINT[season], alpha: 1, flat: true },
      });
    });
  return out;
}
