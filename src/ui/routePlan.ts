/**
 * A route with two clicks (the author, 2026-12-08): the Track tool's straight, clicked on one tile
 * and then on another, lays the cheapest line between them: round what stands in the way, with
 * the line's curve at each turn and a bridge by itself where it meets water. `findRoute` picks the
 * tiles, `planLine` makes them pieces, and `Builder.checkLine` prices and judges the whole as it
 * does a dragged line, so a route is laid whole or not at all.
 */
import { Dir, DIR_DX, DIR_DY } from '../engine/iso';
import type { Cost } from '../data/content';
import type { Builder, LineCheck, LinePiece } from '../sim/build';
import { layGround, type GroundPlan } from '../sim/groundPlan';
import { STR } from '../strings';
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
  /**
   * The tunnels the route digs by itself, each a straight run through ground the rail cannot
   * climb, with the rail that goes on its tiles once they are dug. They are not among `pieces`:
   * the Drill's dig is a work of its own, done before the rail (`layRoute`).
   */
  tunnels: { tiles: Tile[]; rail: Extract<LinePiece, { kind: 'track' }>[] }[];
  /** where the line may not cross another on the level: what `planGround` lays in its place */
  auto?: GroundPlan;
}

/**
 * Lay a route `planRoute` let through: its tunnels are dug first, then the line on open ground
 * goes down whole, then the rail inside. 'none' when nothing was done; 'noRail' when a tunnel was
 * dug and its rail refused after all, which leaves the tunnel standing for the Track tool.
 */
export function layRoute(builder: Builder, route: RoutePlan): 'laid' | 'none' | 'noRail' {
  if (!route.check.ok) return 'none';
  if (route.auto) return layGround(builder, route.auto) ? 'laid' : 'none';
  let dug = false;
  for (const t of route.tunnels) {
    if (!builder.dig(t.tiles, 0)) return dug ? 'noRail' : 'none';
    dug = true;
  }
  if (route.pieces.length && !builder.placeLine(route.pieces)) return dug ? 'noRail' : 'none';
  const was = builder.insideMode;
  let whole = true;
  try {
    for (const t of route.tunnels)
      for (const p of t.rail) {
        // under cover the rail is the Drill's; in the cutting at the foot it is open-air rail
        builder.insideMode = builder.underground.isDug(p.x, p.y);
        if (!builder.placeLine([p])) whole = false;
      }
  } finally {
    builder.insideMode = was;
  }
  return whole ? 'laid' : 'noRail';
}

type TunnelCheck = ReturnType<Builder['checkRouteTunnel']>;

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
      // a station's tile is no way on: the rail end that faces a depot's shed is closed, or a route
      // set off from the depot gate would run back into the shed
      if (!builder.track.get(nx, ny) && !builder.stationAt(nx, ny)) open.add(side);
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
    noTurn = new Set<number>(),
    noTunnel = new Set<number>();
  const groundOf = (x: number, y: number, axis: 0 | 1) => {
    const g = builder.routeGround(x, y, cls, axis);
    return g === 'tunnel' && noTunnel.has(y * w + x) ? null : g;
  };
  let last: RoutePlan | null = null;
  search: for (let attempt = 0; attempt < TRIES; attempt++) {
    const path = findRoute(a, b, {
      w,
      h,
      n: CLASS_N[cls],
      curves: LINES[cls].curves,
      ground: (x, y, axis) => {
        if (blocked.has(y * w + x)) return null;
        if ((from && at(a, x, y)) || (to && at(b, x, y))) return 'land';
        return groundOf(x, y, axis);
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
    // the runs of the path through ground the rail cannot climb: each is one tunnel
    const tunnels: RoutePlan['tunnels'] = [];
    const inTunnel = new Map<number, RoutePlan['tunnels'][number]>();
    let run: Tile[] = [];
    const close = () => {
      if (!run.length) return true;
      const tiles = run;
      run = [];
      const t = builder.checkRouteTunnel(tiles, cls);
      // a tunnel the purse cannot pay is still the route: it is shown, with its price, and refused
      if (!t.ok && t.reason !== STR.build.funds) {
        for (const q of tiles) noTunnel.add(q.y * w + q.x);
        return false;
      }
      const tunnel = { tiles, rail: [], dig: t };
      tunnels.push(tunnel);
      for (const q of tiles) inTunnel.set(q.y * w + q.x, tunnel);
      return true;
    };
    for (let i = 1; i + 1 < path.length; i++) {
      const t = path[i],
        axis = path[i - 1].x !== t.x ? 1 : 0;
      if (groundOf(t.x, t.y, axis) === 'tunnel') run.push(t);
      else if (!close()) continue search;
    }
    if (!close()) continue search;
    const pieces: LinePiece[] = [];
    // the path tile each piece answers for when the rules refuse it
    const owner: Tile[] = [];
    let bridges = 0;
    for (const p of plan.pieces) {
      const joins = (from && at(a, p.x, p.y)) || (to && at(b, p.x, p.y));
      if (joins && p.kind === 'straight') continue;
      const item = { kind: p.kind, cls: p.cls };
      const tunnel = p.kind === 'straight' ? inTunnel.get(p.y * w + p.x) : undefined;
      if (tunnel) {
        tunnel.rail.push({ kind: 'track', x: p.x, y: p.y, item, rot: p.rot });
        continue;
      }
      const defId = p.kind === 'straight' ? waterBridge(builder, p.x, p.y) : null;
      if (defId) {
        pieces.push({ kind: 'platform', x: p.x, y: p.y, defId });
        owner.push(p);
        bridges++;
      }
      pieces.push({ kind: 'track', x: p.x, y: p.y, item, rot: path.length === 1 ? rot : p.rot });
      owner.push(p);
    }
    const open = builder.checkLine(pieces);
    // the whole route's price: the line on open ground, the digs (money) and the rail inside
    const cost: Cost = { ...open.cost };
    let refusal: string | undefined;
    for (const t of tunnels as (RoutePlan['tunnels'][number] & { dig: TunnelCheck })[]) {
      for (const c of [t.dig.dig.cost, t.dig.rail])
        for (const [k, v] of Object.entries(c)) cost[k] = (cost[k] ?? 0) + v;
      if (!t.dig.ok) refusal ??= t.dig.reason;
    }
    let check: LineCheck = { ...open, cost };
    if (open.ok && tunnels.length) {
      // what the stores pay is the rail, inside and out; the purse pays the digs
      const goods = Object.fromEntries(Object.entries(cost).filter(([k]) => k !== 'money'));
      const pay = builder.affordable(goods, path[0].x, path[0].y);
      // the purse pays every dig of the route at once: one dug and the next refused would leave
      // the player charged for a route that is not laid
      const money = cost.money ?? 0;
      const purse = money > 0 && !builder.free && !builder.economy.canAfford(money);
      if (refusal || !pay.ok || purse)
        check = { ...check, ok: false, reason: refusal ?? (pay.ok ? STR.build.funds : pay.reason) };
    }
    last = {
      path,
      pieces,
      check,
      bridges,
      tunnels: tunnels.map(({ tiles, rail }) => ({ tiles, rail })),
    };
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
