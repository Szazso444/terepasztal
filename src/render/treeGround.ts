import { Material, type LandscapeMap } from './landscapeModel';
import { paintedWater, surfaceMaterial } from './terrainMaterials';

/**
 * Where a tree's trunk would stand on ground that is not for trees. The borders between materials
 * wander off the tiles' own edges at draw time (`surfaceLocation`), so a tree set on a forest tile
 * can end up over the painted water of a lake or river that wandered into its tile, or over bare
 * rock: it is not drawn there. Everything else, grass, sand, snow, a bank, is ground a tree grows
 * on, however far the forest floor has moved from it.
 */

/** Painted water share from which a point is a shore, not ground: a trunk there would be wet. */
export const WET = 0.3;

const BARE: ReadonlySet<number> = new Set([
  Material.Rock,
  Material.HighRock,
  Material.Mountain,
  Material.CliffLit,
  Material.CliffShade,
  Material.FallLit,
  Material.FallShade,
  Material.Ice,
  Material.Water,
  Material.River,
]);

/** Whether a tree whose base is the map point (x, y) stands on ground (see above). */
export function treeStands(map: LandscapeMap, x: number, y: number): boolean {
  if (paintedWater(map, x, y) >= WET) return false;
  return !BARE.has(surfaceMaterial(map, x, y));
}
