import { FLOOR_LEVELS } from '../sim/underground';

/*
 * Which floor a car stands on, and which portals reach it. Pure, so it runs under Node. A car's
 * level is the rail level of the tile it stands on (a dug or cut tile); open ground has none.
 */

/** Alpha of a car off the Drill's chosen floor. */
export const OFF_FLOOR_ALPHA = 0.6;
/** A ramp tile this near a portal's level (or nearer) is masked by it. */
export const RAMP_REACH = 2;

/** The floor a rail level counts for: the one whose level is nearer, the upper at the midpoint. */
export function floorOfLevel(level: number): number {
  return Math.round(level / FLOOR_LEVELS);
}

/** A level that is not a multiple of FLOOR_LEVELS is a ramp tile. */
export function isRampLevel(level: number): boolean {
  return level % FLOOR_LEVELS !== 0;
}

/** Does a car at `level` (undefined: open ground, floor 0) stand off the Drill's `chosen` floor? */
export function offChosenFloor(level: number | undefined, chosen: number): boolean {
  return floorOfLevel(level ?? 0) !== chosen;
}

/**
 * Does a portal whose rail is at `portalLevel` mask a car at `level`? Cars on its own level, and
 * on a ramp tile within RAMP_REACH of it. A car on open ground (no level) is the portal's, as
 * before floors.
 */
export function portalReaches(level: number | undefined, portalLevel: number): boolean {
  if (level === undefined || level === portalLevel) return true;
  return isRampLevel(level) && Math.abs(level - portalLevel) <= RAMP_REACH;
}
