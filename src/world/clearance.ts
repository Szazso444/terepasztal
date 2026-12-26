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
 * Power wires over a raised guideway, as they are drawn (`src/render/powerLines`), in metres. A
 * wooden pole that carries a line over track stands `TALL_ARM_M` to its arm, and is stretched up
 * to `HIGHEST_ARM_M` (1.65 times) to clear what is under its wires. A pylon is stretched up to
 * `PYLON_STRETCH` times, and past that its wires are drawn tauter. A wire keeps `WIRE_ROOM`, tiles,
 * over what passes overhead: a tube, or a maglev on a raised guideway.
 */
export const TALL_ARM_M = 10.6;
export const HIGHEST_ARM_M = 17.5;
/** the pylon's lowest crossarm */
export const PYLON_ARM_M = 11.0;
export const PYLON_STRETCH = 1.3;
/** how far a span hangs below the straight line between its ends, of its length */
export const WIRE_SAG = 0.04;
export const WIRE_ROOM = 0.05;
/** A metre of height in tiles, and the metres a tile is wide. */
export const M_TILES = 6.28 / UP_TILE_PX;
export const TILE_METRES = 6.24;

/**
 * The arm the wires leave a Power Plant or a Battery at, metres: the lowest of what is drawn there.
 */
export const BUILDING_ARM_M = 4.0;
/** What a wire hangs from, and how high its arm is drawn at most, metres. */
export const SUPPORT_ARM_M = {
  pole: HIGHEST_ARM_M,
  pylon: PYLON_ARM_M * PYLON_STRETCH,
  building: BUILDING_ARM_M,
} as const;
export interface WireEnd {
  /** the level the support stands on */
  level: number;
  support: keyof typeof SUPPORT_ARM_M;
}

/**
 * The room between a wire hung from `a` to `b`, `span` tiles apart, at share `t` of the way from
 * the first, and the top of what passes overhead there: a `line` on a bed at level `bed`. It must
 * not be below 0. A pylon's wires are drawn taut where they need it; the others sag.
 */
export function wireClearance(
  a: WireEnd,
  b: WireEnd,
  t: number,
  line: UpperLine,
  bed: number,
  span: number,
): number {
  const arm = (e: WireEnd) => e.level * LEVEL_TILES + SUPPORT_ARM_M[e.support] * M_TILES,
    taut = a.support === 'pylon' || b.support === 'pylon',
    sag = taut ? 0 : WIRE_SAG * span * TILE_METRES * 4 * t * (1 - t),
    wire = arm(a) + (arm(b) - arm(a)) * t - sag * M_TILES;
  return wire - (bed * LEVEL_TILES + UPPER[line].top) - WIRE_ROOM;
}
