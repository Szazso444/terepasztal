/**
 * Where one line passes over another, is there room? The one table of heights, and the one rule,
 * for the build checks, the drawing and the tests. Heights are tiles of height above a line's own
 * bed; a bed is in terrain levels.
 */
import { ELEV_PX } from '../engine/iso';
import { UP_TILE_PX } from '../sim/body';
import type { TrackClass } from './track';

/** One terrain level, in tiles of height. */
export const LEVEL_TILES = ELEV_PX / UP_TILE_PX;

/** The highest thing that runs or hangs over each lower line's bed. */
export const LOWER_TOPS = {
  /** the contact wire: every rail line can have one, so it is always counted (a train roof: 0.7) */
  rail: 0.98,
  /** the roof of a maglev riding its beam */
  maglev: 1.03,
  /** a walker or a cart on a road */
  road: 0.45,
} as const;

/** The lines that pass over others: their underside and their highest point over their own bed. */
export const UPPER = {
  /** the underside of the beam; `top` is a maglev's roof on it */
  maglev: { under: 0.21, top: 1.03 },
  /** the glass tube on its pylons, at the height its Terminal is built for */
  hyperloop: { under: 1.07, top: 1.51 },
} as const;
export type UpperLine = keyof typeof UPPER;

/** The highest point of what runs on a lower line. */
export function lowerTop(line: TrackClass): number {
  return line === 'maglev' ? LOWER_TOPS.maglev : LOWER_TOPS.rail;
}

/**
 * The room, in tiles of height, between the underside of the upper line with its bed at level
 * `upperBed` and the top of the lower line with its bed at `lowerBed`. It must be above 0.
 */
export function clearance(
  upper: UpperLine,
  upperBed: number,
  lower: TrackClass,
  lowerBed: number,
): number {
  return (upperBed - lowerBed) * LEVEL_TILES + UPPER[upper].under - lowerTop(lower);
}

/** How many levels a guideway stands over the rail line it crosses: the least that clears it. */
export const OVERPASS_LEVELS = Math.floor((LOWER_TOPS.rail - UPPER.maglev.under) / LEVEL_TILES) + 1;

/**
 * The guideway's ramps: plain straight tiles each side of a crossing, and how far from the
 * crossing's middle the foot of one lies. Long, as the rigid cars of a maglev would sink into a
 * shorter one.
 */
export const RAMP_TILES = 6;
export const RAMP_REACH = RAMP_TILES + 0.5;
/**
 * The share of the full rise the bed stands at, `d` tiles from the middle of the crossing: one
 * smooth S from the foot to the middle, a half parabola up and a half parabola over.
 */
export function rampShare(d: number): number {
  const u = Math.abs(d) / RAMP_REACH;
  if (u >= 1) return 0;
  return u <= 0.5 ? 1 - 2 * u * u : 2 * (1 - u) * (1 - u);
}
/** Crossings with fewer tiles than this between their middles share a hump. */
export const SHARED_HUMP = 2 * RAMP_TILES + 1;

/**
 * Power wires over a raised guideway. A support beside it stands up to `POLE_STRETCH` as tall; the
 * tall pole's arm is 10.6 m, and a wire keeps `WIRE_ROOM` over the maglev's roof.
 */
export const TALL_ARM = 1.7;
export const POLE_STRETCH = 1.3;
export const WIRE_ROOM = 0.05;

/**
 * The room between a wire hung from two stretched poles standing on levels `a` and `b`, at share
 * `t` of the way from the first, and the roof of a maglev on a bed at level `bed` there. It must
 * not be below 0.
 */
export function wireClearance(a: number, b: number, t: number, bed: number): number {
  const wire = (a + (b - a) * t - bed) * LEVEL_TILES + TALL_ARM * POLE_STRETCH;
  return wire - UPPER.maglev.top - WIRE_ROOM;
}
