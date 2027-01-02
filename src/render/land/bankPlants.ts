/**
 * Shrubs and tall plants along the banks: a few at the foot, more on the crest of a bank that falls away
 * from the camera, whose line is all that is seen of it. They stand in stretches with bare turf
 * between, so that no bank runs on as a ruled line. Which ones goes by the land; the season comes over
 * them as over any plant (seasonCoat.ts). Picture only, a function of seed, position and levels.
 */
import { hash2 } from '../../engine/rng';
import { levelAt } from '../../world/elevation';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../../world/tiles';
import type { IslePiece } from '../isle';
import { surfaceNoise } from '../terrainMaterials';
import { SOFT_BANKS } from './bank';

/** The plants of a land's banks, the commonest first. */
const PLANTS: Readonly<Record<number, readonly (string | null)[]>> = {
  [Biome.Plains]: [
    // (tall grass: the painted blades of the bank are that, and a picture more would only cost)
    null,
    'banks/thornbush',
    'props/bush_2',
    'banks/ferns',
    'banks/shrub_white',
  ],
  [Biome.Forest]: [
    'land_forest/bracken',
    'banks/ferns',
    'land_forest/shrub_bramble',
    'land_forest/bracken_b',
    'land_forest/shrub_hazel_b',
  ],
  [Biome.Taiga]: ['banks/juniper', 'props/fern_1', 'banks/heather', 'banks/grass_tall'],
  [Biome.Swamp]: ['banks/grass_tall', 'banks/ferns', 'props/bush_2'],
};
/**
 * What lies in groups on the edge above a soft bank (land/bank.ts), of uneven width: between them only
 * the broad shade tells the level.
 */
const EDGE = [
  'banks/heather',
  'land_taiga/lichen',
  'land_taiga/heather_low',
  'land_taiga/birch_dwarf',
  'land_taiga/boulders_sunk',
];
/** Those of the high country. */
const HIGH = [
  'land_stone/dwarf_pine',
  'land_stone/alpine_rose',
  'land_stone/pale_grass',
  'land_stone/stones',
  'land_stone/mossy',
];
/** The level from which it is high, and from which nothing of the kind grows. */
const FROM = 4,
  TILL = 11;
const TURF: ReadonlySet<number> = new Set([
  Terrain.Grass,
  Terrain.Hill,
  Terrain.Rock,
  Terrain.Mountain,
]);

/** What grows on tile (x, y) along the banks at its sides. */
export function bankPlants(map: GameMap, x: number, y: number): IslePiece[] {
  const out: IslePiece[] = [],
    i = y * map.w + x;
  if (!TURF.has(map.terrain[i]) || map.biome[i] === Biome.Beach) return out;
  const level = levelAt(map, x, y),
    list = PLANTS[climateAtIndex(map, i)] && level >= FROM ? HIGH : PLANTS[climateAtIndex(map, i)];
  if (!list || level >= TILL) return out;
  const wx = x + map.originX,
    wy = y + map.originY,
    thick = surfaceNoise(wx / 2.3 + 7, wy / 2.3 - 3, map.seed + 5441) - 0.44;
  if (SOFT_BANKS.has(climateAtIndex(map, i)))
    for (const [k, [dx, dy]] of [
      [1, 0],
      [0, 1],
    ].entries()) {
      const nx = x + dx,
        ny = y + dy;
      if (nx >= map.w || ny >= map.h || levelAt(map, nx, ny) >= level) continue;
      if (!TURF.has(map.terrain[ny * map.w + nx])) continue;
      const roll = (n: number) => hash2(wx * 5 + k + n * 11, wy * 5 - k - n * 17, map.seed + 5449),
        group = surfaceNoise(wx / 1.9 - 13, wy / 1.9 + 5, map.seed + 5451) - 0.5;
      for (let n = 0; n < 3; n++) {
        if (roll(n) > group * 3.4) continue;
        const t = (n - 1) * 0.3 + (roll(3 + n) - 0.5) * 0.3,
          o = 0.12 + 0.3 * roll(6 + n);
        out.push({
          id: EDGE[Math.floor(roll(9 + n) * EDGE.length)],
          x: x + (dx ? o : t),
          y: y + (dy ? o : t),
          foam: false,
          scale: 0.5 + 0.55 * roll(12 + n),
          ...(roll(15 + n) < 0.5 && { flip: true }),
        });
      }
    }
  // fewer and fewer the higher it is
  const thin = Math.max(0.25, 1 - (level - FROM) / 7);
  if (thick <= 0) return out;
  // the sides of the tile: [step in x, step in y, whether what is seen there is the foot of the bank]
  for (const [k, [dx, dy, foot]] of SIDES.entries()) {
    const nx = x + dx,
      ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) continue;
    if (!TURF.has(map.terrain[ny * map.w + nx])) continue;
    // at a foot the other tile is the higher, on a far crest the lower
    const rise = levelAt(map, nx, ny) - level;
    if (foot ? rise <= 0 : rise >= 0) continue;
    const roll = (n: number) => hash2(wx * 4 + k + n * 13, wy * 4 - k - n * 7, map.seed + 5443);
    for (let n = 0; n < 2; n++) {
      // high up every tile is a bank: few of them have any at the foot, but the far crests, straight
      // lines one behind the other, are broken by clumps
      // on stony land a far crest shows nothing but its line, which more of them break
      const bare =
        !foot && (map.terrain[i] === Terrain.Rock || map.terrain[i] === Terrain.Mountain);
      if (
        roll(n) >
        (thick + (bare ? 0.05 : 0)) *
          (list === HIGH ? (foot ? 1.3 : 3.4) * thin : foot ? 3 : bare ? 6 : 4)
      )
        continue;
      const id = list[Math.floor(roll(6 + n) ** 1.5 * list.length)];
      if (!id) continue;
      const t = (n - 0.5) * 0.5 + (roll(2 + n) - 0.5) * 0.5,
        o = foot ? 0.1 + 0.14 * roll(4 + n) : 0.2 + 0.14 * roll(4 + n);
      out.push({
        id,
        x: x + dx * o + (dx ? 0 : t),
        y: y + dy * o + (dy ? 0 : t),
        foam: false,
        scale: 0.65 + 0.4 * roll(8 + n),
        ...(roll(10 + n) < 0.5 && { flip: true }),
      });
    }
  }
  return out;
}
const SIDES: readonly (readonly [number, number, boolean])[] = [
  [-1, 0, true],
  [0, -1, true],
  [-1, 0, false],
  [0, -1, false],
];
