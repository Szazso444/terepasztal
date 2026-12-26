/** The depth of a guideway's beam and of the trains on it, among the things that stand (`depthKey`). */
import { depthKey } from '../engine/iso';

/**
 * A beam's layer in its tile: over all that stands on the tile behind (a pylon is at 20 there), and
 * under all that stands on its own tile and in front.
 */
const BEAM_LAYER = -75;
/** How far over the beam under it a vehicle sorts: its bogies and wheels lie one step lower. */
const OVER_BEAM = 2;
/** How far a tile's beam shows past the tile's own ends: its width runs aslant on the screen. */
const PAST = 0.3;

/** The depth of the beam on tile (x, y). */
export const beamDepth = (x: number, y: number) => depthKey(x, y, BEAM_LAYER);

/**
 * The depth of a vehicle at (x, y) on a beam, `half` long either way along `angle` and sorted at
 * `own` by itself: over every tile of beam it stands on.
 */
export function rideBeam(x: number, y: number, angle: number, half: number, own: number) {
  const dx = Math.cos(angle) * (half + PAST),
    dy = Math.sin(angle) * (half + PAST);
  let z = own;
  for (const k of [-1, 0, 1])
    z = Math.max(z, beamDepth(Math.round(x + k * dx), Math.round(y + k * dy)) + OVER_BEAM);
  return z;
}
