/**
 * The wild plants of open land: drifts of one flower on the meadow, tall grass where the sward is
 * thick, ferns and mossy stumps at the edge of a wood, heather and cotton grass in the cool country,
 * dune grass and driftwood on the shore, cactus and sandstone in the desert, alpine flowers high up.
 * The pictures are in the `banks` atlas group (tools/bank-sprites.mjs), and riverBankView.ts draws
 * them as it draws the stones of a bank.
 *
 * Seeded by world position, so it survives the map growing; picture only, so neither map generation
 * nor a save knows of it. A tile that is built on, paved or laid with something takes none.
 */
import { BIOME_DEFS } from '../sim/biomes';
import { hash2 } from '../engine/rng';
import { levelAt } from '../world/elevation';
import { Biome, climateAtIndex, Terrain, type GameMap } from '../world/tiles';
import { clusterDensity, clusterNoise } from './clusters';
import { surfaceNoise } from './terrainMaterials';
import { wetAt, type BankContext, type BankPiece } from './riverBank';
import { onWall } from './scatter';

/** Flowers that make a drift, one kind to a drift. */
const DRIFTS: Partial<Record<Biome, readonly string[]>> = {
  [Biome.Plains]: ['poppies', 'cornflowers', 'oxeyes', 'clover', 'lupins'],
  [Biome.Forest]: ['oxeyes', 'lupins', 'clover', 'foxgloves', 'cornflowers'],
  [Biome.Taiga]: ['heather', 'cotton', 'heather', 'lupins'],
  [Biome.Swamp]: ['cotton', 'grass_tall'],
};
/** What stands by itself where the sward is thick. */
const SWARD: Partial<Record<Biome, readonly string[]>> = {
  [Biome.Plains]: ['grass_feather', 'grass_tall', 'grass_tall'],
  [Biome.Forest]: ['grass_tall', 'grass_feather', 'ferns'],
  [Biome.Taiga]: ['juniper', 'heather_rock', 'grass_feather'],
  [Biome.Swamp]: ['grass_tall', 'ferns'],
};
/** What grows in the half shade beside a wood. */
const EDGE: Partial<Record<Biome, readonly string[]>> = {
  [Biome.Plains]: ['ferns', 'bluebells', 'foxgloves', 'grass_tall', 'anemones', 'raspberry'],
  [Biome.Forest]: [
    ...['ferns', 'ferns', 'bluebells', 'foxgloves', 'bilberry', 'toadstools'],
    ...['anemones', 'raspberry', 'stump_moss', 'boulder_moss'],
  ],
  [Biome.Taiga]: ['bilberry', 'ferns', 'heather', 'juniper', 'toadstools', 'boulder_moss'],
  [Biome.Swamp]: ['ferns', 'grass_tall', 'toadstools'],
};
/** On dry ground: patches of one kind, bare sand between them. */
const DRY = ['thornbush', 'cactus_low', 'sandstone', 'agave', 'thornbush'],
  /** on a beach, and on its tiles beside the water: most beaches are a tile wide */
  SHORE = ['dunegrass', 'dunegrass', 'seakale', 'driftwood'],
  TIDE = ['dunegrass', 'rocks_weed', 'driftwood', 'dunegrass', 'seakale'],
  /** on hills and other high ground below the snow */
  ALPINE = ['alpine_pink', 'edelweiss', 'dwarf_pine', 'alpine_pink', 'dwarf_pine'];
/** Every wild plant that some rule places. */
export const WILD_PLANTS = new Set([
  ...[DRIFTS, SWARD, EDGE].flatMap((table) => Object.values(table).flat()),
  ...DRY,
  ...SHORE,
  ...TIDE,
  ...ALPINE,
  'cairn',
]);

/** The drift field above this has flowers; a tile in its middle has two clumps now and then. */
const DRIFT = 0.56,
  /** share of a drift's tiles, of a wood's edge and of thick sward that take a plant */
  IN_DRIFT = 0.58,
  AT_EDGE = 0.26,
  IN_SWARD = 0.06,
  /** the same for a dry patch, a beach, its waterline and high ground; a cairn is a rare find */
  IN_DRY = 0.3,
  ON_SHORE = 0.24,
  AT_TIDE = 0.2,
  HIGH_UP = 0.16,
  CAIRN = 0.008,
  /** tiles across one patch of a single kind of flower */
  PATCH = 11,
  /** half the footing of a plant on the beach (tiles): it keeps this far off the painted water */
  FOOTING = 0.2;

const N4 = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;

/** The wild plants on tile (x, y). */
export function meadowFor(map: GameMap, x: number, y: number, ctx: BankContext): BankPiece[] {
  const { w, h } = map,
    i = y * w + x,
    inside = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < w && yy < h;
  if (!inside(x, y)) return [];
  const terrain = map.terrain[i] as Terrain;
  if (terrain !== Terrain.Grass && terrain !== Terrain.Hill && terrain !== Terrain.Sand) return [];
  const climate = climateAtIndex(map, i),
    biome = climate as Biome;
  const beach = map.biome[i] === Biome.Beach,
    dry = biome === Biome.Desert;
  if (!beach && !dry && (terrain === Terrain.Sand || !DRIFTS[biome])) return [];
  if (map.props.get(i)?.length || ctx.occupied(x, y) || ctx.paved(x, y) || ctx.deck(x, y))
    return [];
  // none in the snow, on a wall, or on a bank, which has plants of its own
  if (levelAt(map, x, y) >= (BIOME_DEFS[climate]?.snowLevel ?? Infinity) - 0.5) return [];
  if (onWall(map, x, y)) return [];
  let wood = false,
    wet = false;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!inside(x + dx, y + dy)) continue;
      const t = map.terrain[(y + dy) * w + x + dx] as Terrain;
      if (t === Terrain.Water || t === Terrain.Ice) wet = true;
    }
  if (wet && !beach) return [];
  for (const [dx, dy] of N4)
    if (inside(x + dx, y + dy) && map.terrain[(y + dy) * w + x + dx] === Terrain.Forest)
      wood = true;

  const wx = x + map.originX,
    wy = y + map.originY,
    roll = (k: number) => hash2(wx * 3 + k, wy * 3 - k, map.seed + 2203 + k),
    r = roll(0),
    pick = (list: readonly string[], v: number) =>
      list[Math.min(list.length - 1, Math.floor(v * list.length))],
    out: BankPiece[] = [],
    put = (id: string, k: number, spread = 0.7) =>
      out.push({
        id,
        x: x + (roll(k) - 0.5) * spread,
        y: y + (roll(k + 1) - 0.5) * spread,
        foam: false,
      });

  if (beach) {
    // near the middle of the tile: the painted shoreline wanders over its edges
    if (wet) {
      if (r < AT_TIDE) put(pick(TIDE, roll(1)), 2, 0.25);
    } else if (r < ON_SHORE) put(pick(SHORE, roll(1)), 2);
    // the sand of a beach is narrow: one with its foot in the water moves up from it, or is not there
    const dryAt = (px: number, py: number) =>
      [-FOOTING, 0, FOOTING].every((a) =>
        [-FOOTING, 0, FOOTING].every((b) => !wetAt(map, px + a, py + b, ctx)),
      );
    return out.flatMap((p) => {
      let up = 0,
        side = 0;
      for (const [dx, dy] of N4)
        if (inside(x + dx, y + dy) && map.terrain[(y + dy) * w + x + dx] === Terrain.Water) {
          side -= dx;
          up -= dy;
        }
      for (const k of [0, 0.12, 0.24])
        if (dryAt(p.x + side * k, p.y + up * k))
          return [{ ...p, x: p.x + side * k, y: p.y + up * k }];
      return [];
    });
  }
  if (dry) {
    const patch = surfaceNoise(wx / 7 + 11.3, wy / 7 + 5.9, map.seed + 2269);
    if (clusterNoise('drift', wx, wy, map.seed) > 0.5 && r < IN_DRY)
      put(pick(DRY, (patch * 3 + roll(1) * 0.4) % 1), 2);
    return out;
  }
  if (terrain === Terrain.Hill || levelAt(map, x, y) > 3) {
    if (r < CAIRN) put('cairn', 2, 0.4);
    else if (r < HIGH_UP) {
      put(pick(ALPINE, roll(1)), 2);
      return out;
    }
  }

  const drift = clusterNoise('drift', wx, wy, map.seed);
  if (wood) {
    if (r < AT_EDGE) put(pick(EDGE[biome]!, roll(1)), 2);
  } else if (drift > DRIFT) {
    // one kind to a patch, so a drift has a colour; a few strays of the next kind at its rim
    const kinds = DRIFTS[biome]!,
      patch = surfaceNoise(wx / PATCH + 31.7, wy / PATCH - 17.3, map.seed + 2251),
      kind = Math.floor(Math.max(0, Math.min(0.999, (patch - 0.2) / 0.6)) * kinds.length),
      stray = roll(5) < 0.12 ? 1 : 0;
    if (r < IN_DRIFT) put(kinds[(kind + stray) % kinds.length], 2);
    if (r < IN_DRIFT * 0.3 && drift > DRIFT + 0.08) put(kinds[kind], 7);
  } else if (r < IN_SWARD * clusterDensity('tuft', wx, wy, map.seed))
    put(pick(SWARD[biome]!, roll(1)), 2);
  return out;
}
