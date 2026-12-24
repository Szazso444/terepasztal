/**
 * Which wood grows where: stretches of some fifteen tiles of oak, birch, beech or a mixed wood. The
 * ground (forest.ts), what grows on it (places/forest.ts) and the pictures of the map's own trees
 * (`woodland`) all ask here, so a birch wood has its light grass and a beech wood its copper leaves.
 * A function of the world's position alone, and picture only: the map's trees stay what they are.
 */
import { hash2 } from '../../engine/rng';
import type { PropInstance, PropKind } from '../../world/tiles';
import { surfaceNoise } from '../terrainMaterials';

export type Wood = 'oak' | 'birch' | 'beech' | 'mixed';

/** Tiles across a stretch of birch and of beech. */
const BIRCH = 15,
  BEECH = 18;
const spread = (n: number) => Math.max(-1, Math.min(1, (n - 0.5) * 3.4));

/** How far into a birch and into a beech wood a point of the world lies: above 0 it is in one, to 1. */
export function woodsAt(wx: number, wy: number) {
  const bend = (surfaceNoise(wx / 5, wy / 5, 3319) - 0.5) * 0.3,
    birch = spread(surfaceNoise(wx / BIRCH + bend, wy / BIRCH - bend, 3301)) - 0.24,
    beech = spread(surfaceNoise(wx / BEECH - bend, wy / BEECH + bend, 3307)) - 0.22;
  // where both would grow the birch has the ground
  return { birch, beech: Math.min(beech, -birch * 1.5) };
}
export function woodAt(wx: number, wy: number): Wood {
  const { birch, beech } = woodsAt(wx, wy);
  if (birch > 0) return 'birch';
  if (beech > 0) return 'beech';
  return surfaceNoise(wx / 12 + 3.7, wy / 12 + 8.1, 3313) > 0.47 ? 'oak' : 'mixed';
}

/** What each wood grows, by its share. A name with a slash is a painted tree of the wood's own. */
const GROWS: Record<Wood, readonly [number, string][]> = {
  oak: [
    [0.44, 'oak'],
    [0.62, 'land_forest/oak_old'],
    [0.86, 'tree'],
    [0.95, 'beech'],
    [1, 'maple'],
  ],
  birch: [
    [0.42, 'birch'],
    [0.76, 'land_forest/birch_group'],
    [0.92, 'tree'],
    [1, 'land_forest/maple_young'],
  ],
  beech: [
    [0.4, 'beech'],
    [0.74, 'land_forest/beech_tall'],
    [0.92, 'tree'],
    [1, 'oak'],
  ],
  // the map's own trees, thinner in red and blue
  mixed: [
    [0.5, ''],
    [0.64, 'land_forest/beech_tall'],
    [0.78, 'land_forest/oak_old'],
    [0.9, 'tree'],
    [1, 'land_forest/birch_group'],
  ],
};
const TREES: ReadonlySet<PropKind> = new Set<PropKind>([
  ...(['oak', 'tree', 'birch', 'pine', 'beech', 'maple'] as const),
]);
/** Every painted tree of its own a wood has. */
export const WOOD_TREES = [
  ...new Set(Object.values(GROWS).flatMap((l) => l.map(([, name]) => name))),
].filter((name) => name.includes('/'));
/**
 * The kind and the picture of tree `p` on world tile (wx, wy) of a forest country: the trees of its
 * wood. Anything but a tree keeps its own.
 */
export function woodland(wx: number, wy: number, p: PropInstance): { kind: string; key: string } {
  const own = { kind: p.kind, key: `props/${p.kind}_${p.variant}` };
  if (!TREES.has(p.kind)) return own;
  const r = hash2(Math.round(wx * 7 + p.ox * 50), Math.round(wy * 7 + p.oy * 50), 3323),
    name = GROWS[woodAt(wx, wy)].find(([share]) => r < share)![1];
  if (!name) return own;
  if (name.includes('/')) return { kind: name.slice(12).split('_')[0], key: name };
  return { kind: name, key: `props/${name}_${p.variant}` };
}
