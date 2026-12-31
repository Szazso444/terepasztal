/**
 * Which tree a tree of the map's own is on open grassland. The map strews the same few over the whole
 * country, half of them poplars; here a stretch of country has its own kinds of the painted trees the woods have
 * (woods.ts), of many sizes, and a bush is one of the woods' shrubs. Only the picture is another: the prop, and what may be built
 * on its tile, stay as they are. A stone is one of the fields', half sunk in the grass.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex, type GameMap, type PropInstance } from '../../world/tiles';
import { TREE_SCALE } from '../assetScale';
import { surfaceNoise } from '../terrainMaterials';
import { dryEdge, hidesPlace } from './places';

export interface TreePicture {
  key: string;
  /** what the wind takes it for */
  kind: string;
  sx: number;
  sy: number;
}
/** The kinds of a stretch: the first is what stands there most. All are of one hand with the woods'. */
const STRETCHES = [
  ['oak_old', 'oak_c', 'maple_b', 'beech_c'],
  ['beech_c', 'maple_young', 'oak_b', 'birch_c'],
  ['oak_c', 'birch_b', 'oak_old', 'maple_young'],
  ['beech_tall', 'oak_b', 'beech_b', 'maple_b'],
  ['birch_group', 'maple_b', 'birch_c', 'oak_c'],
] as const;
const SWAPPED = new Set(['poplar', 'oak', 'tree', 'beech', 'maple', 'birch', 'apple']);
const isDry = (climate: number) => climate === Biome.Desert || climate === Biome.Mesa;
const DESERT_OWN = new Set(['cactus', 'acacia', 'deadtree']);
const SHRUBS = ['shrub_haw', 'shrub_hazel_b', 'shrub_hazel', 'shrub_bramble'] as const;

/** The picture of prop `p` on tile (x, y), or null where the map's own stays. */
export function fieldTree(map: GameMap, x: number, y: number, p: PropInstance): TreePicture | null {
  // where the desert meets green land only a dry bush stands: a cactus, an acacia or a dead tree
  // beside a wet meadow has no place there
  // (a dead tree of a marsh or a wood is that land's own)
  if (
    DESERT_OWN.has(p.kind) &&
    (p.kind !== 'deadtree' || isDry(climateAtIndex(map, y * map.w + x))) &&
    dryEdge(map, x, y)
  ) {
    const size = 0.8 + 0.4 * hash2(x + map.originX, y + map.originY, map.seed + 5721);
    return { key: 'props/dryshrub_1', kind: 'dryshrub', sx: size, sy: size };
  }
  // the map's small discs of flowers are tufts of the meadow's own
  if (p.kind === 'flowers' && climateAtIndex(map, y * map.w + x) === Biome.Plains) {
    const r = hash2(x + map.originX, y + map.originY, map.seed + 5723),
      size = 0.62 + 0.3 * ((r * 7) % 1);
    return {
      key: r < 0.5 ? 'land_plains/buttercups' : 'land_plains/yarrow',
      ...{ kind: 'flowers', sx: (r * 13) % 1 < 0.5 ? -size : size, sy: size },
    };
  }
  const stone = p.kind === 'rock' || p.kind === 'boulder';
  if (!stone && p.kind !== 'bush' && !SWAPPED.has(p.kind)) return null;
  const i = y * map.w + x;
  if (map.terrain[i] === Terrain.Forest || climateAtIndex(map, i) !== Biome.Plains) return null;
  const wx = x + map.originX,
    wy = y + map.originY,
    roll = (k: number) => hash2(wx * 3 + k, wy * 3 - k, map.seed + 5701 + k),
    // the noise keeps to its middle: stretched over all of them
    n = (surfaceNoise(wx / 11 + 2.3, wy / 11 - 7.1, map.seed + 5711) - 0.2) / 0.6,
    own = STRETCHES[Math.max(0, Math.min(STRETCHES.length - 1, Math.floor(n * STRETCHES.length)))],
    r = roll(1);
  if (stone) {
    const size = 0.6 + 0.6 * r;
    return { key: 'land_plains/fieldstones', kind: p.kind, sx: size, sy: size };
  }
  // before a hut or a fold only a bush stands: a crown there would hide it
  if (p.kind === 'bush' || hidesPlace(map, x, y)) {
    const size = (p.kind === 'bush' ? 0.55 : 0.5) + 0.4 * roll(3);
    return {
      key: `land_forest/${SHRUBS[Math.floor(r * SHRUBS.length)]}`,
      ...{ kind: 'bush', sx: roll(4) < 0.5 ? -size : size, sy: size },
    };
  }
  const id = r < 0.42 ? own[0] : r < 0.68 ? own[1] : r < 0.88 ? own[2] : own[3],
    kind = id.split('_')[0],
    // a wide spread of ages, more young than old ones, and none quite the shape of the next
    size = TREE_SCALE * (0.62 + 0.46 * roll(3) ** 0.85),
    wide = 0.92 + 0.17 * roll(4);
  // a birch's light is even: it may stand the other way about
  const turned = kind === 'birch' && roll(5) < 0.5 ? -1 : 1;
  return { key: `land_forest/${id}`, kind, sx: size * wide * turned, sy: size };
}
