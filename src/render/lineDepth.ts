/**
 * The depth of a line that stands over the ground (a guideway's beam, a raised bridge and the ramps
 * up to it) and of the trains on it, among all that stands on the map (`depthKey`).
 */
import { depthKey } from '../engine/iso';

/**
 * Such a line's layer in its tile: over all that stands on the tile behind (a pylon is at 20 there),
 * and under all that stands on its own tile and in front.
 */
const LINE_LAYER = -75;
/** What lies on what in one tile of the line, from its walls and deck up. */
export const ON_LINE = { walls: 0, track: 0.6, boards: 0.8, crossing: 0.95 };
/** How far over the line under it a vehicle sorts: its bogies and wheels lie one step lower. */
const OVER_LINE = 2;
/** The layer of a bridge's parapet before the trains, and how far under it the trains keep. */
export const PARAPET_LAYER = 35;
const UNDER_PARAPET = 2;
/** How far before the middle of its line a parapet's inner face stands (tiles). */
const PARAPET_AT = 0.42;
/** How far a tile's track shows past the tile's own ends: its width runs aslant on the screen. */
const PAST = 0.3;

/** The depth of the line on tile (x, y), where it stands over the ground. */
export const lineDepth = (x: number, y: number) => depthKey(x, y, LINE_LAYER);

/** What a vehicle rides on and behind, tile by tile. */
export interface Lines {
  /** does the line on tile (x, y) stand over the ground? */
  stands(x: number, y: number): boolean;
  /** has tile (x, y) a parapet before the trains? */
  fenced(x: number, y: number): boolean;
}

/**
 * The depth of a vehicle at (x, y), `half` long either way along `angle` and sorted at `own` by
 * itself: over every tile of a standing line it is on, and under the parapets before it.
 */
export function seatOnLine(
  x: number,
  y: number,
  angle: number,
  half: number,
  own: number,
  lines: Lines,
) {
  const cos = Math.cos(angle),
    sin = Math.sin(angle),
    reach = half + PAST;
  let z = own;
  for (const k of [-reach, 0, reach]) {
    const tx = Math.round(x + k * cos),
      ty = Math.round(y + k * sin);
    if (lines.stands(tx, ty)) z = Math.max(z, lineDepth(tx, ty) + OVER_LINE);
  }
  // a parapet stands `PARAPET_AT` before the line, so it is seen before what is as far back on it
  const back = PARAPET_AT - half,
    tx = Math.round(x + (Math.abs(cos) > Math.abs(sin) ? back : 0)),
    ty = Math.round(y + (Math.abs(cos) > Math.abs(sin) ? 0 : back));
  return lines.fenced(tx, ty) ? Math.min(z, depthKey(tx, ty, PARAPET_LAYER) - UNDER_PARAPET) : z;
}
