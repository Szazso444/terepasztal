/**
 * Keeping the next step's target in sight when a build tool opens. The dock (the toolbar and its
 * card) stands over the bottom left of the field, and at small windows it covers the very track end
 * the player is told to build beside. These are plain numbers in and out, so they run under Node.
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far a point stands off the panels' edges, and off the screen's, once it is framed (px). */
export const FRAME_MARGIN = 56;

const inside = (x: number, y: number, b: Box, m: number) =>
  x > b.left - m && x < b.right + m && y > b.top - m && y < b.bottom + m;

/**
 * How far the picture must move so the point at (x, y) is clear of every box and inside the
 * screen's free field: `[dx, dy]` to add to the point, (0, 0) when it already is. The smallest move
 * that works wins, tried up, then left and right, then down (a panel is most often under it).
 */
export function frameShift(
  x: number,
  y: number,
  view: { w: number; h: number; top: number },
  boxes: readonly Box[],
  margin = FRAME_MARGIN,
): [number, number] {
  const free = (px: number, py: number) =>
    px >= margin &&
    px <= view.w - margin &&
    py >= view.top + margin &&
    py <= view.h - margin &&
    !boxes.some((b) => inside(px, py, b, margin));
  if (free(x, y)) return [0, 0];
  const cand: [number, number][] = [];
  for (const b of boxes) {
    cand.push([0, b.top - margin - y], [b.left - margin - x, 0], [b.right + margin - x, 0]);
  }
  cand.push(
    [0, view.top + margin - y],
    [0, view.h - margin - y],
    [margin - x, 0],
    [view.w - margin - x, 0],
  );
  const ok = cand
    .filter(([dx, dy]) => free(x + dx, y + dy))
    .sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - (Math.abs(b[0]) + Math.abs(b[1])));
  return ok[0] ?? [0, 0];
}
