import { reliefHeight, surfaceAlongRay, type TerrainRelief } from './terrainRelief';
import type { LandscapeMap } from './landscapeModel';

/** Tiles each side of a point over which `ledgeAt` looks for a bank that goes on past it. */
const LEDGE_REACH = 0.55;
/** Levels a bank must keep climbing (or falling) on both sides of a point for it to be a ledge. */
const LEDGE_FROM = 0.35;
const LEDGE_SPAN = 0.5;
/** Levels per tile above which a tuft would stand on a wall rather than on ground. */
const TUFT_SLOPE = 0.7;
/** World pixels the ground under a tuft may lie below the surface the camera sees there. */
export const TUFT_HIDDEN = 1.5;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * How much of a rock wall a point on the surface belongs to, though the surface is level there:
 * the tread at the centre of a tile in the middle of a stair of banks, where the bank before it
 * goes on in the same direction after it. A terrace is flat across the middle of its tile, so each
 * tile of a tall wall carries a small level tread that, painted as ground, floats on the rock like
 * a tile that is not part of it. The top of a cliff (ground levels out beyond the bank) and its
 * foot (ground levels out before it) are not ledges: one side of them is flat. 0 at a point with
 * no wall through it, 1 on a tread between two banks that keep climbing.
 */
export function ledgeAt(map: LandscapeMap, relief: TerrainRelief, x: number, y: number): number {
  const step = relief.style.step,
    z = reliefHeight(map, relief, x, y),
    d = LEDGE_REACH;
  let best = 0;
  for (let axis = 0; axis < 2; axis++) {
    const ahead = reliefHeight(map, relief, axis ? x : x + d, axis ? y + d : y) - z,
      behind = z - reliefHeight(map, relief, axis ? x : x - d, axis ? y - d : y),
      // both banks rise the same way: the smaller of the two is how far the wall goes on past here
      along = Math.min(Math.abs(ahead), Math.abs(behind)) * (ahead * behind > 0 ? 1 : 0);
    best = Math.max(best, along / step);
  }
  return unit((best - LEDGE_FROM) / LEDGE_SPAN);
}

/**
 * Does a grass tuft at tile coordinates (x, y) belong on the picture? Only where the ground it
 * stands on is gentle, is no ledge in a wall, and is the surface the camera sees there: ground
 * behind a taller bank is hidden by it, and a tuft drawn at the hidden ground's own screen spot
 * would stand on the bank's face.
 */
export function tuftShows(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const step = relief.style.step,
    z = reliefHeight(map, relief, x, y),
    d = 0.3,
    gx = (reliefHeight(map, relief, x + d, y) - reliefHeight(map, relief, x - d, y)) / (2 * d),
    gy = (reliefHeight(map, relief, x, y + d) - reliefHeight(map, relief, x, y - d)) / (2 * d);
  if (Math.hypot(gx, gy) / step > TUFT_SLOPE) return false;
  if (ledgeAt(map, relief, x, y) > 0.25) return false;
  // the ground point this surface point projects to, and the highest surface over it
  const seen = surfaceAlongRay(map, relief, x - z / 32, y - z / 32, 10);
  return seen - z <= TUFT_HIDDEN;
}

/**
 * Whether the ground at (x, y) is what the camera sees there, however steep it is: a stroke of the
 * painted ground lies on a bank too, but not one whose foot a taller bank hides.
 */
export function baseShows(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const z = reliefHeight(map, relief, x, y);
  return surfaceAlongRay(map, relief, x - z / 32, y - z / 32, 8) - z <= TUFT_HIDDEN;
}

/** World pixels a bank may stand in front of a thing's base before the base counts as hidden. */
export const BASE_HIDDEN = 6;

/**
 * How many world pixels the surface the camera sees over the ground point under tile coordinates
 * (x, y) stands above that point: 0 where it is in view, more where a nearer, taller bank covers it.
 * A tree drawn on such a point would stand its trunk on the bank's face, not on ground.
 */
export function hiddenBy(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const z = reliefHeight(map, relief, x, y);
  return Math.max(0, surfaceAlongRay(map, relief, x - z / 32, y - z / 32, 10) - z);
}
