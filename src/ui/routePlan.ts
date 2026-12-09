/**
 * A route with two clicks (the author, 2026-12-08): the Track tool's straight, clicked on one tile
 * and then on another, lays the cheapest line between them: round what stands in the way, with
 * the line's curve at each turn and a bridge by itself where it meets water. `findRoute` picks the
 * tiles, `planLine` makes them pieces, and `Builder.checkLine` prices and judges the whole as it
 * does a dragged line, so a route is laid whole or not at all.
 */
import { Dir, DIR_DX, DIR_DY } from '../engine/iso';
import type { Builder, LineCheck, LinePiece } from '../sim/build';
import { findRoute } from '../world/routeFinder';
import { CLASS_N, LINES, footprintOf, isUnitKind, type TrackClass } from '../world/track';
import { planLine } from '../world/trackPlanner';

interface Tile {
  x: number;
  y: number;
}

export interface RoutePlan {
  /** the tiles the route passes, both ends included */
  path: Tile[];
  /** what it lays, in order: each water tile's platform before the rail on it */
  pieces: LinePiece[];
  check: LineCheck;
  /** platforms among the pieces */
  bridges: number;
}

/** How many routes are tried when the rules refuse a piece of one. */
const TRIES = 6;

/**
 * The sides of the track on (x, y) a route may join: where the piece has a rail end and no track
 * beyond it. Null when no track stands there (any heading goes); empty when the piece is closed
 * on every side.
 */
function openSides(builder: Builder, t: Tile): Set<number> | null {
  const p = builder.track.get(t.x, t.y);
  if (!p) return null;
  const open = new Set<number>();
  for (const link of p.links)
    for (const side of link as readonly Dir[]) {
      const nx = t.x + DIR_DX[side],
        ny = t.y + DIR_DY[side];
      if (nx < 0 || ny < 0 || nx >= builder.map.w || ny >= builder.map.h) continue;
      if (!builder.track.get(nx, ny)) open.add(side);
    }
  return open;
}

/**
 * The route of a `cls` line from `a` to `b`, or null when there is none. An end on track that
 * stands is where the route joins: it sets off from that piece's open rail end and lays nothing on
 * its tile. One tile clicked twice is one straight at the tool's turn `rot`. The plan's `check`
 * may still refuse it (the stock falls short, a rule the search does not know): the caller shows
 * why.
 */
export function planRoute(
  builder: Builder,
  a: Tile,
  b: Tile,
  cls: TrackClass,
  rot: number,
): RoutePlan | null {
  const { w, h } = builder.map;
  const at = (t: Tile, x: number, y: number) => t.x === x && t.y === y;
  const from = openSides(builder, a),
    to = openSides(builder, b);
  if (at(a, b.x, b.y) && from) return null;
  const blocked = new Set<number>(),
    noTurn = new Set<number>();
  let last: RoutePlan | null = null;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const path = findRoute(a, b, {
      w,
      h,
      n: CLASS_N[cls],
      curves: LINES[cls].curves,
      ground: (x, y, axis) => {
        if (blocked.has(y * w + x)) return null;
        if ((from && at(a, x, y)) || (to && at(b, x, y))) return 'land';
        return builder.routeGround(x, y, cls, axis);
      },
      noTurn: (x, y) => noTurn.has(y * w + x),
      leave: from ? (d) => from.has(d) : undefined,
      // reaching the end heading d comes in through its side opposite d
      arrive: to ? (d) => to.has((d + 2) % 4) : undefined,
    });
    if (!path) return last;
    const plan = planLine(path, cls);
    if (!plan.ok) {
      // a turn the planner cannot lay: the search goes round it
      const t = path[plan.at];
      if (noTurn.has(t.y * w + t.x)) return last;
      noTurn.add(t.y * w + t.x);
      continue;
    }
    const pieces: LinePiece[] = [];
    // the path tile each piece answers for when the rules refuse it
    const owner: Tile[] = [];
    let bridges = 0;
    for (const p of plan.pieces) {
      const joins = (from && at(a, p.x, p.y)) || (to && at(b, p.x, p.y));
      if (joins && p.kind === 'straight') continue;
      const item = { kind: p.kind, cls: p.cls };
      const defId = p.kind === 'straight' ? waterBridge(builder, p.x, p.y) : null;
      if (defId) {
        pieces.push({ kind: 'platform', x: p.x, y: p.y, defId });
        owner.push(p);
        bridges++;
      }
      pieces.push({ kind: 'track', x: p.x, y: p.y, item, rot: path.length === 1 ? rot : p.rot });
      owner.push(p);
    }
    const check = builder.checkLine(pieces);
    last = { path, pieces, check, bridges };
    // laid as it is, or refused only by the stock: no other route would be cheaper
    if (check.ok || check.at === undefined) return last;
    const bad = pieces[check.at],
      tile = owner[check.at];
    if (bad.kind === 'track' && isUnitKind(bad.item.kind, bad.item.cls)) {
      // a curve the ground refuses: no turn on the path tiles its block takes
      const block = footprintOf(bad.x, bad.y, bad.item.kind, bad.rot, bad.item.cls);
      let any = false;
      for (const t of path)
        if (block.some((f) => f.x === t.x && f.y === t.y) && !noTurn.has(t.y * w + t.x)) {
          noTurn.add(t.y * w + t.x);
          any = true;
        }
      if (!any) return last;
    } else {
      if (at(a, tile.x, tile.y) || at(b, tile.x, tile.y) || blocked.has(tile.y * w + tile.x))
        return last;
      blocked.add(tile.y * w + tile.x);
    }
  }
  return last;
}

/** The platform a route lays under its rail on (x, y): none on land or where a bridge stands. */
function waterBridge(builder: Builder, x: number, y: number): string | null {
  if (builder.bridgeAt(x, y)) return null;
  return builder.routeGround(x, y, 'branch', 0) === 'water' ? builder.routeBridge(x, y) : null;
}
