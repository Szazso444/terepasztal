/**
 * The money counter in the bar counts to its new value instead of jumping, so a gain is seen as it
 * lands. Pure, so a Node test states what it must do: arrive, never overshoot, never take long.
 */

/** The longest a change that is not a jump takes to show, seconds. */
export const COUNT_MAX_S = 1.5;
/** The slowest it moves, money a second, so a small change still arrives. */
const MIN_RATE = 80;
/** The share of what is left it covers each second: it eases out. */
const EASE = 6;

/**
 * One frame of the counter: from `shown` towards `target` over `dt` seconds. It eases (a share of
 * the rest a second, never under `MIN_RATE`) and never passes `target`. A change that is not a
 * jump (`isJump`) arrives within `COUNT_MAX_S`.
 */
export function countStep(shown: number, target: number, dt: number): number {
  const rest = target - shown;
  if (rest === 0 || !(dt > 0)) return rest === 0 ? target : shown;
  const rate = Math.max(MIN_RATE, Math.abs(rest) * EASE);
  const move = Math.min(Math.abs(rest), rate * dt);
  return Math.abs(rest) - move < 0.5 ? target : shown + Math.sign(rest) * move;
}

/**
 * Whether a change is too big to count (a game loaded, a new one begun): more than a quarter of
 * the money and more than 5,000. A payout, a sale and a purchase are all under it.
 */
export function isJump(shown: number, target: number): boolean {
  const d = Math.abs(target - shown);
  return d > 5000 && d > 0.25 * Math.max(Math.abs(shown), Math.abs(target));
}
