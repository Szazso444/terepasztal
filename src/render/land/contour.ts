/**
 * The steps of the land, from level to level, and how one goes on in the next: the line a bank runs
 * along, seen from the camera's side.
 */
/** The step between tile (x, y) and the lower one at its right (`axis` 0) or left (1) front side. */
export interface Step {
  x: number;
  y: number;
  axis: 0 | 1;
  lo: number;
  hi: number;
}

export type StepAt = (x: number, y: number, axis: 0 | 1) => Step | null;
/** The steps a line of steps could go on with at its far (-1) or near (1) end, the likeliest first. */
function onward(s: Step, way: -1 | 1, stepAt: StepAt): Step[] {
  const { x, y, axis } = s,
    list =
      way > 0
        ? [stepAt(x, y, axis ? 0 : 1), axis ? stepAt(x + 1, y, 1) : stepAt(x, y + 1, 0)]
        : axis
          ? [stepAt(x - 1, y + 1, 0), stepAt(x - 1, y, 1)]
          : [stepAt(x + 1, y - 1, 1), stepAt(x, y - 1, 0)];
  return list
    .filter((t): t is Step => !!t && Math.min(t.hi, s.hi) > Math.max(t.lo, s.lo))
    .sort((p, q) => Math.abs(p.hi - s.hi) - Math.abs(q.hi - s.hi));
}
/** The step that goes on from `s`, if both take each other for the next. */
export function neighbour(s: Step, way: -1 | 1, stepAt: StepAt): Step | null {
  const to = onward(s, way, stepAt)[0];
  if (!to) return null;
  for (const back of [-1, 1] as const) {
    const from = onward(to, back, stepAt)[0];
    if (from && from.x === s.x && from.y === s.y && from.axis === s.axis) return to;
  }
  return null;
}

/** The steps of a map `w` by `h` whose tile (x, y) lies at `level`. */
export const stepsOf =
  (w: number, h: number, level: (x: number, y: number) => number): StepAt =>
  (x, y, axis) => {
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return null;
    const hi = level(x, y),
      lo = level(x + 1 - axis, y + axis);
    return hi > lo ? { x, y, axis, lo, hi } : null;
  };
