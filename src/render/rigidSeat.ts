import type { Ground } from './slope';

/** Where a floating car is held, as a share of half its length: what fits a crest and a foot best. */
const HELD = 0.65;
/** Places along the car at which its gap to the rail is looked at. */
const LOOKS = 12;
/** Under this many world px a rail counts as straight. */
const STRAIGHT = 0.02;

/**
 * How a rigid car `half` long either way of (x, y), heading `angle`, lies over a rail that bends
 * under it (`ground`): pitched along the chord between two points of it, and raised or lowered so
 * that it sinks at one place no further than it floats at another.
 */
export function seatRigid(
  ground: (x: number, y: number) => Ground,
  x: number,
  y: number,
  angle: number,
  half: number,
): Ground {
  const cos = Math.cos(angle),
    sin = Math.sin(angle),
    at = (d: number) => ground(x + cos * d, y + sin * d).dz,
    middle = ground(x, y),
    front = at(half),
    back = at(-half);
  if (
    Math.abs(front - middle.dz) < STRAIGHT &&
    Math.abs(back - middle.dz) < STRAIGHT &&
    !middle.sgx &&
    !middle.sgy
  )
    return middle;
  const held = half * HELD,
    a = at(-held),
    b = at(held),
    slope = (b - a) / (2 * held),
    level = (a + b) / 2;
  let least = Infinity,
    most = -Infinity;
  for (let i = 0; i <= LOOKS; i++) {
    const d = (i / LOOKS) * 2 * half - half,
      gap = at(d) - (level + slope * d);
    least = Math.min(least, gap);
    most = Math.max(most, gap);
  }
  return { dz: level + (least + most) / 2, sgx: slope * cos, sgy: slope * sin };
}
