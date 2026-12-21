/**
 * Two buildings whose front tiles lie on one diagonal get the same depth key, and the one placed
 * later was drawn over the other: a warehouse placed behind a depot stood in front of its end
 * wherever the pictures overlap. Their footprints tell which is nearer the camera, so the ones that
 * share a key are drawn in that order.
 */

/** The tiles a building stands on: x0..x1 along x, y0..y1 along y, the far edge not included. */
export interface Footprint {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The step between two buildings of one depth key: wider than any light or yard drawn with one. */
export const TIE_STEP = 0.03;
/** The most a building is raised in its key: it stays under the next layer. */
const TIE_MAX = 0.9;

/**
 * `a` stands in front of `b` when all of it lies on the camera's side of `b` along y or along x:
 * the camera looks from +x and +y, so the one with the greater tiles is nearer.
 */
export function inFront(a: Footprint, b: Footprint): boolean {
  return a.y0 >= b.y1 || a.x0 >= b.x1;
}

/**
 * How far each of a group that shares a depth key is raised in it: the one in front of most of the
 * others the most, none by less than a step. Two that only touch at a corner (each in front along
 * one axis) are side by side and keep the order they have.
 */
export function tieOffsets(feet: readonly Footprint[]): number[] {
  const score = feet.map((a, i) => {
    let s = 0;
    for (let j = 0; j < feet.length; j++) {
      if (j === i) continue;
      const over = inFront(a, feet[j]);
      const under = inFront(feet[j], a);
      if (over && !under) s++;
      else if (under && !over) s--;
    }
    return s;
  });
  const lowest = Math.min(...score);
  return score.map((s) => Math.min(TIE_MAX, (s - lowest) * TIE_STEP));
}
