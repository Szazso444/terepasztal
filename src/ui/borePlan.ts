/**
 * What a drag plans with "Bridge" or "Tunnel" in hand: one stretch of the line, ramps at both ends
 * and the line over or under the ground between them. Pure: it asks the builder and changes
 * nothing. The build controller keeps the plan it shows as `borePreview`, which the ghost is drawn
 * from.
 */
import type { Cost } from '../data/content';
import { STR } from '../strings';
import type { Builder } from '../sim/build';
import { lineEnd } from '../sim/groundPlan';
import type { BorePiece } from '../world/below';
import { minRise, rampLength, STANDARD_RISE } from '../world/clearance';
import { CLASS_N, type TrackClass, type TrackItem } from '../world/track';
import { planLine } from '../world/trackPlanner';

type Tile = { x: number; y: number };

export interface BorePlan {
  cls: TrackClass;
  way: 'over' | 'under';
  /** the pieces of the stretch from the drag's start on: [x, y, rot, kind] on the map */
  path: BorePiece[];
  /** may it be built as it is? */
  ok: boolean;
  /** why not, and the tile that says so where one does */
  reason?: string;
  at?: Tile;
  cost: Cost;
  /** per piece of `path`, whether it goes under water */
  wet: boolean[];
  /** tiles of each ramp */
  ramp: number;
  /** tiles along the way it takes, and how many of those are off the ground (`wayTiles`) */
  tiles: number;
  off: number;
  /** a bridge's levels over its feet, once it may be built */
  rise?: number;
}

/** The pieces in hand that go three ways, on the ground, over it and under it: every straight. */
export function hasWays(item: TrackItem): boolean {
  return item.kind === 'straight';
}

/** Tiles of each ramp of the shortest stretch of `cls` going `way`. */
export function leastRamp(cls: TrackClass, way: 'over' | 'under'): number {
  return rampLength(cls, way === 'over' ? minRise(cls) : STANDARD_RISE);
}

/**
 * The tiles a line takes along its way, which is what a stretch is counted in: one a straight, and
 * of a curve's block the two legs that meet at its corner, not the whole footprint.
 */
export function wayTiles(cls: TrackClass, path: readonly BorePiece[]): number {
  return path.reduce((n, [, , , kind]) => n + (kind === 'curve' ? 2 * CLASS_N[cls] - 1 : 1), 0);
}

/**
 * The stretch a drag along `trail` (tiles that touch by their sides, `extendTrail`) plans. A drag
 * that starts or ends on the end of a standing line of the same kind joins it: the stretch begins
 * on the next tile.
 */
export function planBore(
  builder: Builder,
  trail: readonly Tile[],
  cls: TrackClass,
  dir: 'over' | 'under' = 'under',
): BorePlan {
  let way = [...trail];
  if (way.length > 1 && lineEnd(builder, way[0], way[1], cls)) way = way.slice(1);
  const last = way.length - 1;
  if (way.length > 1 && lineEnd(builder, way[last], way[last - 1], cls)) way = way.slice(0, -1);
  const plan = planLine(way, cls);
  const nothing = {
    cls,
    way: dir,
    ramp: leastRamp(cls, dir),
    cost: {},
    tiles: way.length,
    off: 0,
  };
  if (!plan.ok)
    return {
      ...nothing,
      path: [],
      wet: [],
      ok: false,
      reason: STR.build.lineRefused[plan.reason],
      at: way[plan.at],
    };
  const path = plan.pieces.map((p): BorePiece => [p.x, p.y, p.rot, p.kind]);
  const c = builder.checkBore(path, cls, dir),
    ramp = c.rise !== undefined && dir === 'over' ? rampLength(cls, c.rise) : leastRamp(cls, dir);
  return {
    cls,
    way: dir,
    path,
    ok: c.ok,
    reason: c.reason,
    at: c.at,
    cost: c.cost,
    wet: c.wet,
    rise: c.rise,
    tiles: way.length,
    // a stretch too short for its ramps has nothing off the ground
    off: Math.max(0, wayTiles(cls, path) - 2 * ramp),
    ramp,
  };
}
