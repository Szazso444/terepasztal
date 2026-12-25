/**
 * Which tree a tree of the map's own is on open grassland. The map strews the same few over the whole
 * country, half of them poplars; here a stretch of country has its own kinds, mostly broad field trees
 * of many sizes, and a poplar is seldom. Only the picture is another: the prop, and what may be built
 * on its tile, stay as they are. A stone is one of the fields', half sunk in the grass.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex, type GameMap, type PropInstance } from '../../world/tiles';
import { TREE_SCALE } from '../assetScale';
import { surfaceNoise } from '../terrainMaterials';

export interface TreePicture {
  key: string;
  /** what the wind takes it for */
  kind: string;
  sx: number;
  sy: number;
}
/** The kinds of a stretch: the first is what stands there most, `apple` for an old orchard's rest. */
const STRETCHES = [
  ['oak_1', 'oak_2', 'beech_1', 'tree_0'],
  ['tree_2', 'tree_1', 'oak_2', 'apple_2'],
  ['beech_2', 'beech_1', 'oak_1', 'birch_1'],
  ['oak_2', 'apple_2', 'tree_1', 'maple_1'],
  ['tree_1', 'birch_2', 'birch_1', 'oak_1'],
] as const;
const SWAPPED = new Set(['poplar', 'oak', 'tree', 'beech', 'maple', 'birch']);

/** The picture of prop `p` on tile (x, y), or null where the map's own stays. */
export function fieldTree(map: GameMap, x: number, y: number, p: PropInstance): TreePicture | null {
  const stone = p.kind === 'rock' || p.kind === 'boulder';
  if (!stone && !SWAPPED.has(p.kind)) return null;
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
  let id: string = r < 0.42 ? own[0] : r < 0.68 ? own[1] : r < 0.88 ? own[2] : own[3];
  if (p.kind === 'poplar' && roll(2) < 0.12) id = `poplar_${p.variant}`;
  // a wide spread of ages, more young than old ones, and none quite the shape of the next
  const size = TREE_SCALE * (0.62 + 0.52 * roll(3) ** 0.8),
    wide = 0.92 + 0.17 * roll(4);
  return { key: `props/${id}`, kind: id.replace(/_\d+$/, ''), sx: size * wide, sy: size };
}
