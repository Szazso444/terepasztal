/*
 * How deep a line and what runs on it can come to lie: a car is drawn over every piece of its line it
 * reaches onto, and the front of those over it, so a train raises them. What passes over the line
 * stands over all of that.
 */

/** The greatest depth a line and what runs on it are drawn at, and its lowest bed, world px. */
export interface Below {
  z: number;
  bed: number;
}
/** The longest rigid body that runs on a line, tiles, with a little to spare: the Heavy Flat's 5.24. */
export const LONGEST_BODY = 5.3;
/** How far from a car's middle it may still reach a tile, tiles: the longest car, and an edge. */
const CAR_REACH = LONGEST_BODY / 2 + 0.45;
/** The greatest depth of a car that reaches onto a tile, and of the front over it, over the tile's own. */
export const CAR_OVER = CAR_REACH * 100 + 18;
/** A car lies over every piece it reaches onto, so what shows on a tile may lie as deep as this far off. */
export const RIDE_REACH = 2 * CAR_REACH + 0.5;
/** A car over the deepest body it reaches, the front over that, and the light and snow on it. */
export const RIDE_OVER = 3.5;
/** `a` and `b` as one: the deepest of both, and the lowest. */
export const bothBelow = (a: Below | undefined, b: Below | undefined): Below | undefined =>
  a && b ? { z: Math.max(a.z, b.z), bed: Math.min(a.bed, b.bed) } : (a ?? b);
