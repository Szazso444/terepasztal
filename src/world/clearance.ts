/**
 * Where one line passes over another, is there room? The one table of heights, and the one rule,
 * for the build checks, the drawing and the tests. Heights are tiles of height above a line's own
 * bed; a bed is in terrain levels.
 */
import { ELEV_PX } from '../engine/iso';
import { UP_TILE_PX } from '../sim/body';
import { CLASS_N, type TrackClass } from './track';

/** One terrain level, in tiles of height. */
export const LEVEL_TILES = ELEV_PX / UP_TILE_PX;

/** The highest thing that runs or hangs over the bed of what can pass underneath. */
export const LOWER_TOPS = {
  /** the contact wire: every rail line can have one, so it is always counted (a train roof: 0.7) */
  rail: 0.98,
  /** the roof of a maglev riding its beam */
  maglev: 1.03,
  /** the glass tube itself, under another tube */
  hyperloop: 1.51,
  /** a walker or a cart on a road */
  road: 0.45,
} as const;

/** How far the underside of a rail bridge's slab lies below its bed, as it is drawn, tiles. */
export const RAIL_DECK_DEPTH = 0.1;
/** The height a contact wire comes down to under a rail bridge or a guideway bridge, tiles. */
export const WIRE_UNDER_DECK = 0.82;

/** The lines that pass over others: their underside and their highest point over their own bed. */
export const UPPER = {
  /** the underside of the beam; `top` is a maglev's roof on it */
  maglev: { under: 0.21, top: 1.03 },
  /** the glass tube on its pylons, at the height its Terminal is built for */
  hyperloop: { under: 1.07, top: 1.51 },
} as const;
export type UpperLine = keyof typeof UPPER;
/** What can run underneath: a line of rails or a road. */
export type Lower = TrackClass | 'road';

/** The highest point of what runs on `line`. */
export function lowerTop(line: Lower): number {
  return line === 'maglev' || line === 'hyperloop' || line === 'road'
    ? LOWER_TOPS[line]
    : LOWER_TOPS.rail;
}

/**
 * The room, in tiles of height, between the underside of the upper line with its bed at level
 * `upperBed` and the top of what runs on the lower one, its bed at `lowerBed`. It must be above 0.
 */
export function clearance(
  upper: UpperLine,
  upperBed: number,
  lower: Lower,
  lowerBed: number,
): number {
  return (upperBed - lowerBed) * LEVEL_TILES + UPPER[upper].under - lowerTop(lower);
}

/**
 * How far the underside of a bridge of `cls` lies over its bed, tiles: the tube rides high on its
 * piers and a beam a little over its bed, a viaduct's slab reaches down below it.
 */
export function deckUnder(cls: TrackClass): number {
  if (cls === 'hyperloop') return UPPER.hyperloop.under;
  return cls === 'maglev' ? UPPER.maglev.under : -RAIL_DECK_DEPTH;
}
/**
 * The highest point of what runs on `line` where a bridge of `over` passes above it: under all but
 * a tube the contact wire of a railway comes down to `WIRE_UNDER_DECK`.
 */
export function topUnderDeck(over: TrackClass, line: Lower): number {
  const top = lowerTop(line);
  return top === LOWER_TOPS.rail && over !== 'hyperloop' ? WIRE_UNDER_DECK : top;
}
/**
 * Is there room under a bridge of `cls` whose bed stands at level `deck` for something `top` tiles
 * high that stands on level `base`?
 */
export function fitsUnder(cls: TrackClass, deck: number, top: number, base: number): boolean {
  return deck > base && (deck - base) * LEVEL_TILES + deckUnder(cls) - top > 0;
}
/**
 * The least a bridge of `cls` rises, over empty ground too: what clears a train, so that a line can
 * be laid under it afterwards. The tube stands over a train already, and rises what clears a tube.
 */
export function minRise(cls: TrackClass): number {
  return cls === 'hyperloop' ? 2 : STANDARD_RISE;
}

/**
 * How high each kind of thing that stands on a tile reaches, in pixels over the middle of its
 * footprint: the highest painted pixel of the pictures the game shows of it (`structureFrame`), at
 * any level and turn, a windmill's sails too.
 */
const STRUCTURE_PX: Record<string, number> = {
  signal: 44,
  water_tower: 86,
  fuel_stop: 69,
  fuel_pump: 55,
  windmill: 78,
  kiln: 41,
  grinder: 42,
  refinery: 79,
  power_plant: 83,
  substation: 38,
  hydro_plant: 43,
  laboratory: 91,
  workshop: 81,
  electronics_works: 76,
  fuel_works: 68,
  reactor: 90,
  plastics_works: 100,
  luxury_works: 61,
  colliery: 46,
  ironworks: 34,
  oil_derrick: 54,
  diesel_refinery: 89,
  wire_mill: 83,
};
/** The same of a house, by its level: it grows. */
const HOUSE_PX = [50, 51, 54, 62, 65, 72];
/** A thing no table names is taken for this high. */
const STRUCTURE_PX_ELSE = 100;
/**
 * The top of a thing of kind `id` over its ground, tiles, a house at `level`. The highest pixel of a
 * picture is the far corner of its roof, half a tile back, not what stands over the middle.
 */
export function structureTop(id: string, level = 1): number {
  const px =
    id === 'townhouse'
      ? HOUSE_PX[Math.min(HOUSE_PX.length, Math.max(1, level)) - 1]
      : (STRUCTURE_PX[id] ?? STRUCTURE_PX_ELSE);
  return (px - ELEV_PX * 1.6) / UP_TILE_PX;
}

/** The most levels a line rises over its own ground to pass over another. */
export const MAX_RISE = 8;

/**
 * The one rule: the least whole number of levels, from 0, that `upper` must rise over its own bed
 * at `upperBed` to clear `lower` at `lowerBed`; null where more than `MAX_RISE` would be needed.
 */
export function riseOver(
  upper: UpperLine,
  upperBed: number,
  lower: Lower,
  lowerBed: number,
): number | null {
  for (let rise = 0; rise <= MAX_RISE; rise++)
    if (clearance(upper, upperBed + rise, lower, lowerBed) > 0) return rise;
  return null;
}

/** The levels a stretch of bridge or tunnel takes where nothing asks more: what clears a train. */
export const STANDARD_RISE = 4;
/** Tiles of a tube's ramp at the standard rise: it has no curve to take its measure from. */
const TUBE_RAMP = 6;
/** The straight tiles a ramp of the standard rise takes over the tiles of its line's curve. */
export const RAMP_BEYOND_CURVE = 3;
/**
 * The one law of a stretch's ramps: how many tiles a ramp of line `cls` takes to rise `rise`
 * levels. At the standard rise `RAMP_BEYOND_CURVE` more than the tiles of its curve (`CLASS_N`); any other rise is
 * as sharply bent, its ramp longer by the square root.
 */
export function rampLength(cls: TrackClass, rise = STANDARD_RISE): number {
  const standard = cls === 'hyperloop' ? TUBE_RAMP : CLASS_N[cls] + RAMP_BEYOND_CURVE;
  return rise > 0 ? Math.ceil(standard * Math.sqrt(rise / STANDARD_RISE) - 1e-9) : 0;
}

/**
 * The share of its rise the bed of a stretch stands at, `outside` tiles from the high part's end of
 * a ramp of `ramp` tiles towards its foot (negative inside the high part): the S of `rampShare`,
 * begun half a tile inside the high part, which seats long cars better.
 */
export function stretchShare(outside: number, ramp: number): number {
  return rampShare(Math.max(0, outside + 0.5), ramp + 0.5);
}

/** What a guideway rises over a railway on level ground. */
export const OVERPASS_LEVELS = riseOver('maglev', 0, 'branch', 0)!;

/**
 * The ramps of a rise of `OVERPASS_LEVELS`: plain straight tiles each side of a crossing, and how
 * far from the crossing's middle the foot of one lies. Long, as the rigid cars of a maglev would
 * sink into a shorter one.
 */
export const RAMP_TILES = 6;
export const RAMP_REACH = RAMP_TILES + 0.5;
/**
 * The plain straight tiles each side that a rise of `rise` levels takes: as many as keep the ramp
 * no more sharply bent than the one of `OVERPASS_LEVELS`.
 */
export function rampTiles(rise: number): number {
  return rise > 0 ? Math.ceil(RAMP_REACH * Math.sqrt(rise / OVERPASS_LEVELS) - 0.5 - 1e-9) : 0;
}
/**
 * The share of the full rise the bed stands at, `d` tiles from the middle of the crossing, the
 * foot lying `reach` from it: one smooth S, a half parabola up and a half parabola over.
 */
export function rampShare(d: number, reach = RAMP_REACH): number {
  const u = Math.abs(d) / reach;
  if (u >= 1) return 0;
  return u <= 0.5 ? 1 - 2 * u * u : 2 * (1 - u) * (1 - u);
}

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
/** The screen pixels a metre is drawn over, a metre of height in tiles, and a tile's width. */
export const M_PX = 6.28;
export const M_TILES = M_PX / UP_TILE_PX;
export const TILE_METRES = 6.24;

/** Where on its tile a wooden pole stands, and the arm it and a pylon are drawn at most. */
export const POLE_AT = { x: 0.3, y: -0.3 };
/**
 * What a wire hangs from: the arm it is drawn at most, metres, and how far to either side of the
 * support's middle its outer wires run, metres.
 */
export const SUPPORTS = {
  pole: { arm: HIGHEST_ARM_M, half: 1.0 },
  pylon: { arm: PYLON_ARM_M * PYLON_STRETCH, half: 3.2 },
} as const;
export interface WireEnd {
  /** the level the support stands on */
  level: number;
  support: keyof typeof SUPPORTS;
}

/**
 * The room between a wire hung from `a` to `b`, `length` metres as drawn, at share `t` of the way
 * from the first, and the top of what passes overhead there: a `line` on a bed at level `bed`. It
 * must not be below 0. A pylon's wires are drawn taut where they need it; the others sag. Works
 * hang their wires lower than any line overhead, so no span of theirs passes one at all.
 */
export function wireClearance(
  a: WireEnd,
  b: WireEnd,
  t: number,
  line: TrackClass,
  bed: number,
  length: number,
): number {
  const arm = (e: WireEnd) => e.level * LEVEL_TILES + SUPPORTS[e.support].arm * M_TILES,
    taut = a.support === 'pylon' || b.support === 'pylon',
    sag = taut ? 0 : WIRE_SAG * length * 4 * t * (1 - t),
    wire = arm(a) + (arm(b) - arm(a)) * t - sag * M_TILES;
  return wire - (bed * LEVEL_TILES + lowerTop(line)) - WIRE_ROOM;
}
