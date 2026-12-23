/**
 * What lives and floats on still water: lily pads in the quiet bays of a lake, swans and ducks out
 * on it, a heron and a fish weir by the shore; on the sea fishing boats, a sail, a tug, a buoy, and
 * now and then a lighthouse on a rock off the coast. The pictures are in the `banks` atlas group
 * (tools/bank-sprites.mjs), the boats' in `boats`; riverBankView.ts and boatView.ts draw them. Where
 * a boat sails from the place it has here, sailing.ts says.
 *
 * Seeded by world position and picture only: neither map generation nor a save knows of it, no boat
 * carries anything, and a tile with a bridge, track or building on it takes none.
 */
import { hash2 } from '../engine/rng';
import { levelAt } from '../world/elevation';
import { Biome, Terrain, type GameMap } from '../world/tiles';
import { clusterNoise } from './clusters';
import type { BankContext, BankPiece } from './riverBank';
import { shoreOf } from './water/shore';
import { isRiver } from './waterPaint';

/** Each kind with its share of the tiles it may stand on. */
type Odds = readonly (readonly [string, number])[];
/** A lake's tiles beside land, those a few tiles off it, and the open water beyond. */
const LAKE_SHORE: Odds = [
    ['heron', 0.02],
    ['fish_weir', 0.012],
    ['mooring', 0.012],
  ],
  LAKE_NEAR: Odds = [
    ['swan', 0.022],
    ['swan_family', 0.014],
    ['ducks', 0.028],
    ['raft', 0.004],
  ],
  LAKE_OPEN: Odds = [
    ['dinghy', 0.006],
    ['barge', 0.004],
    ['ducks', 0.003],
  ],
  /** the sea within a few tiles of land, then further out */
  COAST: Odds = [
    ['fishing_brown', 0.012],
    ['fishing_blue', 0.012],
    ['dinghy', 0.006],
    ['buoy', 0.008],
    ['lighthouse', 0.003],
  ],
  OFFING: Odds = [
    ['tug', 0.0025],
    ['fishing_brown', 0.002],
    ['dinghy', 0.002],
  ];
const LILIES = ['lilies_white', 'lilies_yellow'] as const;
/** Everything some rule here places. */
export const WATER_LIFE: ReadonlySet<string> = new Set([
  ...LILIES,
  ...[LAKE_SHORE, LAKE_NEAR, LAKE_OPEN, COAST, OFFING].flatMap((odds) => odds.map(([id]) => id)),
]);
/** What rides the swell; the others stand on the bottom. */
export const AFLOAT: ReadonlySet<string> = new Set(
  [...WATER_LIFE].filter((id) => !/heron|weir|mooring|lighthouse|lilies/.test(id)),
);

/** The lily field above this grows pads; the share of its tiles that carry some. */
const LILY = 0.52,
  IN_LILIES = 0.42,
  /** how near land counts as the coast (tiles) */
  COAST_REACH = 4;

/** What floats or stands on water tile (x, y). */
export function waterLifeFor(map: GameMap, x: number, y: number, ctx: BankContext): BankPiece[] {
  const { w, h, terrain } = map,
    i = y * w + x;
  if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return [];
  if (terrain[i] !== Terrain.Water || isRiver(map, i)) return [];
  if (ctx.occupied(x, y) || ctx.deck(x, y)) return [];
  const sea = map.biome[i] === Biome.Ocean,
    level = levelAt(map, x, y);
  // a bay of the sea that is no ocean to the generator is too rough for pads and too tight for boats
  if (!sea && shoreOf(map).body[i] === 2) return [];
  let land = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const n = (y + dy) * w + x + dx;
      // no lily or boat above a fall, at the mouth of a river, or beside a bridge
      if (terrain[n] !== Terrain.Water) land++;
      else if (isRiver(map, n) || levelAt(map, x + dx, y + dy) !== level) return [];
      if (ctx.deck(x + dx, y + dy)) return [];
    }
  const wx = x + map.originX,
    wy = y + map.originY,
    roll = (k: number) => hash2(wx * 5 + k, wy * 5 - k, map.seed + 2309 + k),
    piece = (id: string, spread: number): BankPiece[] => [
      {
        id,
        x: x + (roll(2) - 0.5) * spread,
        y: y + (roll(3) - 0.5) * spread,
        foam: !/lilies/.test(id),
      },
    ],
    /** a patch of pads, and as often as not a smaller one by it */
    pads = (): BankPiece[] => {
      const id = LILIES[roll(5) < 0.65 ? 0 : 1],
        [first] = piece(id, 0.4),
        a = roll(6) * Math.PI * 2,
        out = [{ ...first, scale: 0.75 + 0.45 * roll(7) }];
      if (roll(8) < 0.55)
        out.push({
          id: LILIES[roll(9) < 0.65 ? 0 : 1],
          x: x + Math.cos(a) * 0.28,
          y: y + Math.sin(a) * 0.28,
          foam: false,
          scale: 0.45 + 0.25 * roll(10),
        });
      return out;
    },
    draw = (odds: Odds, spread: number) => {
      let r = roll(1);
      for (const [id, share] of odds) {
        if (r < share) return piece(id, spread);
        r -= share;
      }
      return [];
    };
  // the painted shore wanders over the edges of its tiles, so what is near land keeps to the middle
  if (land) {
    if (sea || land > 5) return [];
    if (clusterNoise('lily', wx, wy, map.seed) > LILY && roll(4) < IN_LILIES) return pads();
    return draw(LAKE_SHORE, 0.15);
  }
  let coast = false;
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ])
    for (let n = 2; n <= COAST_REACH && !coast; n++) {
      const xx = x + dx * n,
        yy = y + dy * n;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) break;
      coast = terrain[yy * w + xx] !== Terrain.Water;
    }
  if (sea) return draw(coast ? COAST : OFFING, 0.6);
  return draw(coast ? LAKE_NEAR : LAKE_OPEN, 0.6);
}
