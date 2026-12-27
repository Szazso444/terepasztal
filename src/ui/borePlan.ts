/**
 * What a drag plans with "Below" on: one stretch of the tube or the guideway, ramps at both ends
 * and the line under the ground between them. Pure: it asks the builder and changes nothing. The
 * build controller keeps the plan it shows as `borePreview`, which the ghost is drawn from.
 */
import { DIRS, DIR_DX, DIR_DY } from '../engine/iso';
import type { Cost } from '../data/content';
import { STR } from '../strings';
import type { Builder } from '../sim/build';
import { onRampOf, type BorePiece } from '../world/below';
import { boreColumns, type TrackClass, type TrackItem } from '../world/track';
import { planLine } from '../world/trackPlanner';

type Tile = { x: number; y: number };

export interface BorePlan {
  cls: TrackClass;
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
  /** tiles it takes, and how many of them lie below */
  tiles: number;
  below: number;
}

/** The pieces in hand that "Below" goes with: the straights of the tube and the guideway. */
export function goesBelow(item: TrackItem): boolean {
  return item.kind === 'straight' && (item.cls === 'maglev' || item.cls === 'hyperloop');
}

/** Is (x, y) the end of a standing line of `cls` that a stretch setting off towards `to` carries on? */
function lineEnd(builder: Builder, at: Tile, to: Tile, cls: TrackClass): boolean {
  const p = builder.track.get(at.x, at.y);
  if (!p || (p.cls !== cls && p.cls2 !== cls)) return false;
  const d = DIRS.find((d) => at.x + DIR_DX[d] === to.x && at.y + DIR_DY[d] === to.y);
  return d !== undefined && builder.track.opensTo(at.x, at.y, d) && p.down !== d;
}

/**
 * The stretch a drag along `trail` (tiles that touch by their sides, `extendTrail`) plans. A drag
 * that starts or ends on the end of a standing line of the same kind joins it: the stretch begins
 * on the next tile.
 */
export function planBore(builder: Builder, trail: readonly Tile[], cls: TrackClass): BorePlan {
  let way = [...trail];
  if (way.length > 1 && lineEnd(builder, way[0], way[1], cls)) way = way.slice(1);
  const last = way.length - 1;
  if (way.length > 1 && lineEnd(builder, way[last], way[last - 1], cls)) way = way.slice(0, -1);
  const plan = planLine(way, cls);
  const nothing = { cls, cost: {}, tiles: way.length, below: 0 };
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
  const c = builder.checkBore(path, cls);
  const columns = boreColumns({ cls, path, wet: [] });
  return {
    cls,
    path,
    ok: c.ok,
    reason: c.reason,
    at: c.at,
    cost: c.cost,
    wet: c.wet,
    tiles: way.length,
    below: columns.reduce((n, tiles, i) => n + (onRampOf(i, path.length) ? 0 : tiles.length), 0),
  };
}
