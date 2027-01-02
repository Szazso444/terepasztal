/**
 * What a drag plans with "Ground" in hand: the line on the ground, and, where it would meet on the
 * level a line it may not meet there, a bridge over it (or a tunnel under it, when asked), ramp,
 * crossing and ramp; crossings close together share one. Pure but for `layGround`: it asks the
 * builder and changes nothing.
 */
import type { Cost } from '../data/content';
import { DIRS, DIR_DX, DIR_DY } from '../engine/iso';
import { STR } from '../strings';
import type { BorePiece } from '../world/below';
import { minRise, MAX_RISE, rampLength, STANDARD_RISE } from '../world/clearance';
import {
  classesJoin,
  TrackGraph,
  type TrackClass,
  type TrackItem,
  type TrackKind,
} from '../world/track';
import { planLine } from '../world/trackPlanner';
import type { Builder, LinePiece } from './build';

type Tile = { x: number; y: number };

/** One bridge or tunnel of a plan. */
export interface PlannedStretch {
  way: 'over' | 'under';
  path: BorePiece[];
  cost: Cost;
  ramp: number;
  rise?: number;
  tier?: 1 | 2;
}

export interface GroundPlan {
  cls: TrackClass;
  /** what is laid as ordinary track */
  ground: LinePiece[];
  stretches: PlannedStretch[];
  ok: boolean;
  /** why not, and the tile that says so where one does */
  reason?: string;
  at?: Tile;
  /** tiles the drag is short of, where a ramp has no room in it */
  missing?: number;
  /** does the drag meet a line it may not meet on the level? */
  crosses: boolean;
  cost: Cost;
}

/** Is (x, y) the end of a standing line of `cls` that a line setting off towards `to` carries on? */
export function lineEnd(builder: Builder, at: Tile, to: Tile, cls: TrackClass): boolean {
  const p = builder.track.get(at.x, at.y);
  if (!p || (!classesJoin(cls, p.cls) && !classesJoin(cls, p.cls2 ?? p.cls))) return false;
  const d = DIRS.find((d) => at.x + DIR_DX[d] === to.x && at.y + DIR_DY[d] === to.y);
  return d !== undefined && builder.track.opensTo(at.x, at.y, d) && p.mouth !== d;
}

/** May a new piece of `cls` not meet on the level what lies on (x, y)? */
function meets(
  builder: Builder,
  cls: TrackClass,
  x: number,
  y: number,
  kind: TrackKind,
  rot: number,
): boolean {
  if (cls === 'maglev' && builder.roads.has(x, y)) return true;
  const p = builder.track.get(x, y);
  if (!p) return false;
  // the same line along the same way is no crossing: the drag runs on over it
  if (kind === 'straight' && p.kind === 'straight' && p.cls === cls && (p.rot & 1) === (rot & 1))
    return false;
  // nor is a crossing that carries the line along this way already
  if (
    kind === 'straight' &&
    p.kind === 'crossing' &&
    ((rot & 1) === (p.rot & 1) ? p.cls : p.cls2) === cls
  )
    return false;
  const lies = [p.cls, p.cls2 ?? p.cls];
  // the tube stands over a railway, a road and a guideway on the ground as it is
  if (cls === 'hyperloop') return lies.includes('hyperloop');
  if (cls === 'maglev') return lies.some((c) => c !== 'hyperloop');
  return lies.includes('maglev');
}

const add = (a: Cost, b: Cost): Cost => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + v;
  return out;
};

/**
 * The line a drag along `trail` (tiles that touch by their sides) plans for `cls`, with a stretch
 * of `cross` wherever it has to pass another line. `platforms` names the bridge platform to lay
 * under the ground track of a tile, by its key, where the drag's maker has one (a route over water).
 */
export function planGround(
  builder: Builder,
  trail: readonly Tile[],
  cls: TrackClass,
  cross: 'over' | 'under' = 'over',
  platforms?: ReadonlyMap<number, string>,
): GroundPlan {
  let crosses = false;
  const no = (reason: string, at?: Tile, missing?: number): GroundPlan => ({
    crosses,
    cls,
    ground: [],
    stretches: [],
    ok: false,
    reason,
    at,
    missing,
    cost: {},
  });
  let way = [...trail];
  if (way.length > 1 && lineEnd(builder, way[0], way[1], cls)) way = way.slice(1);
  const last = way.length - 1;
  if (way.length > 1 && lineEnd(builder, way[last], way[last - 1], cls)) way = way.slice(0, -1);
  const plan = planLine(way, cls);
  if (!plan.ok) return no(STR.build.lineRefused[plan.reason], way[plan.at]);
  const path = plan.pieces.map((p): BorePiece => [p.x, p.y, p.rot, p.kind]),
    n = path.length;

  // the pieces that meet a line, by their place in the path
  const probe = new TrackGraph(builder.map.w, builder.map.h),
    crossings = path.flatMap(([x, y, rot, kind], i) =>
      probe.place(x, y, kind, rot, cls).some((t) => meets(builder, cls, t.x, t.y, kind, rot))
        ? [i]
        : [],
    );

  crosses = crossings.length > 0;

  /** A run of the path one stretch takes: the crossings from `a` to `b`, the ramps at `rise`. */
  interface Run {
    a: number;
    b: number;
    from: number;
    to: number;
    stretch: PlannedStretch;
  }
  /** The least stretch over the crossings from `a` to `b`, or why there is none. */
  const run = (a: number, b: number): Run | GroundPlan => {
    const least = cross === 'over' ? minRise(cls) : STANDARD_RISE,
      most = cross === 'over' ? MAX_RISE : STANDARD_RISE;
    let refused: GroundPlan | undefined;
    for (let rise = least; rise <= most; rise++) {
      const ramp = rampLength(cls, rise),
        from = a - ramp,
        to = b + ramp,
        missing = Math.max(0, -from) + Math.max(0, to - (n - 1)),
        at = { x: path[a][0], y: path[a][1] };
      // a higher bridge wants longer ramps: what was short at a lower rise stays the answer
      if (missing) return refused ?? no(STR.build.rampRoom(missing), at, missing);
      const slice = path.slice(from, to + 1),
        c = builder.checkBore(slice, cls, cross);
      // short of goods alone, the plan still stands, with its price
      if (c.ok || c.missing)
        return {
          a,
          b,
          from,
          to,
          stretch: {
            way: cross,
            path: slice,
            cost: c.cost,
            ramp: rampLength(cls, cross === 'over' ? c.rise : undefined),
            rise: c.rise,
            tier: c.tier,
          },
        };
      refused = no(c.reason ?? STR.build.boreShape, c.at ?? at);
    }
    return refused!;
  };

  const reach = rampLength(cls, cross === 'over' ? minRise(cls) : undefined),
    runs: Run[] = [];
  for (let k = 0; k < crossings.length; k++) {
    let a = crossings[k],
      b = a;
    for (;;) {
      // the crossings ahead whose ramps would lie on these share the stretch
      while (k + 1 < crossings.length && crossings[k + 1] - reach <= b + reach) b = crossings[++k];
      const next = run(a, b);
      // a higher stretch has longer ramps: it may reach the one before it, or the one ahead
      const prev = runs[runs.length - 1];
      if (prev && 'from' in next && next.from <= prev.to) {
        runs.pop();
        a = prev.a;
        continue;
      }
      const to = 'from' in next ? next.to : b + reach;
      if (k + 1 < crossings.length && crossings[k + 1] <= to) {
        b = crossings[++k];
        continue;
      }
      if (!('from' in next)) return next;
      runs.push(next);
      break;
    }
  }

  const taken = (i: number) => runs.some((r) => i >= r.from && i <= r.to),
    /** what goes down on the ground: a straight that runs across one is their crossing */
    item = (x: number, y: number, rot: number, kind: TrackKind): TrackItem => {
      const p = builder.track.get(x, y);
      return kind === 'straight' && p?.kind === 'straight' && !p.bore && (p.rot & 1) !== (rot & 1)
        ? { kind: 'crossing', cls, cls2: p.cls }
        : { kind, cls };
    },
    ground: LinePiece[] = path.flatMap(([x, y, rot, kind], i): LinePiece[] => {
      if (taken(i)) return [];
      // a crossing that carries the line this way stands as it is
      const lies = builder.track.get(x, y);
      if (kind === 'straight' && lies?.kind === 'crossing')
        if (((rot & 1) === (lies.rot & 1) ? lies.cls : lies.cls2) === cls) return [];
      const put = item(x, y, rot, kind);
      // the crossing goes over the straight that lies there, which is given back
      const laid: LinePiece = {
          kind: 'track',
          x,
          y,
          item: put,
          rot,
          over: put.kind === 'crossing',
        },
        defId = platforms?.get(y * builder.map.w + x);
      return defId ? [{ kind: 'platform', x, y, defId }, laid] : [laid];
    }),
    line = builder.checkLine(ground);
  if (ground.length && !line.ok && !line.missing) {
    const p = line.at === undefined ? undefined : ground[line.at];
    return no(line.reason ?? STR.build.boreShape, p && { x: p.x, y: p.y });
  }
  // the straights the ground part goes over are off its price; what they give past it comes off
  // the stretches' (`Builder.netted`)
  const gross = runs.reduce((c, r) => add(c, r.stretch.cost), ground.length ? line.cost : {}),
    cost = ground.length && line.back ? builder.netted(gross, line.back).cost : gross,
    // with no stretch the line's own check has asked the stock
    pays = runs.length
      ? builder.affordable(cost, path[0][0], path[0][1])
      : { ok: !ground.length || line.ok, reason: line.reason };
  return {
    cls,
    ground,
    stretches: runs.map((r) => r.stretch),
    crosses,
    ok: pays.ok,
    reason: pays.reason,
    cost,
  };
}

/** Build a plan as it stands; false, with nothing done, when it is not to be built. */
export function layGround(builder: Builder, plan: GroundPlan): boolean {
  const first = plan.ground[0] ?? plan.stretches[0]?.path[0];
  if (!plan.ok || !first) return false;
  // nothing is started that any part of could not be paid for
  if (plan.stretches.some((r) => !builder.checkBore(r.path, plan.cls, r.way).ok)) return false;
  if (plan.ground.length && !builder.placeLine(plan.ground)) return false;
  for (const s of plan.stretches) builder.placeBore(s.path, plan.cls, s.way);
  return true;
}
