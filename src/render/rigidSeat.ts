import type { Ground } from './slope';

/** Where a floating car is held, as a share of half its length: what fits a crest and a foot best. */
const HELD = 0.65;
/** Places along the car at which its gap to the rail is looked at. */
const LOOKS = 12;
/** The steps in which the end of the rail is looked for, tiles. */
const REACH = 0.05;
/** Under this many world px a rail counts as straight. */
const STRAIGHT = 0.02;

/**
 * How a rigid car `half` long either way of (x, y), heading `angle`, lies over a rail that bends
 * under it (`ground`): pitched along the chord between two points of it, and raised or lowered so
 * that it sinks at one place no further than it floats at another. What reaches out past the end of
 * the rail (`on` is false there) lies as if the rail ran straight on.
 */
export function seatRigid(
  ground: (x: number, y: number) => Ground,
  x: number,
  y: number,
  angle: number,
  half: number,
  on: (x: number, y: number) => boolean = () => true,
): Ground {
  const cos = Math.cos(angle),
    sin = Math.sin(angle),
    rail = (d: number) => ground(x + cos * d, y + sin * d).dz,
    under = (d: number) => on(x + cos * d, y + sin * d),
    /** how far out from the middle there is rail, towards the front (1) or the back (-1) */
    last = (way: 1 | -1) => {
      if (under(way * half)) return half;
      let d = 0;
      while (d + REACH < half && under(way * (d + REACH))) d += REACH;
      return d;
    },
    ahead = last(1),
    behind = last(-1),
    at = (d: number) => {
      const end = Math.min(ahead, Math.max(-behind, d));
      if (end === d) return rail(d);
      const back = Math.sign(end || d) * REACH;
      return rail(end) + ((rail(end) - rail(end - back)) / back) * (d - end);
    },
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
