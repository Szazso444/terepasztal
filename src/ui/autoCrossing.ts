import { Dir } from '../engine/iso';
import type { Cost } from '../data/content';
import type { Builder, LineCheck, LinePiece, PlacementCheck } from '../sim/build';
import { STR } from '../strings';
import { foldCheck, withBridges } from './bridgeDrag';
import type { RunTile } from './dragPath';
import type { RoutePlan } from './routePlan';
import {
  TRACK_ITEMS,
  classesJoin,
  footprintOf,
  isSwitch,
  portClass,
  type TrackClass,
  type TrackItem,
  type TrackPiece,
} from '../world/track';

/**
 * The crossing a straight run lays where it meets a line: the piece and its turn, or why the two
 * lines may not cross there.
 */
export type CrossingPick =
  | { ok: true; item: TrackItem; rot: number }
  | { ok: false; why: 'angle' | 'apart' | 'bridge'; other: TrackClass };

/** The class a piece presents along the axis a straight at `rot` runs (0: N–S, 1: E–W). */
function axisClass(p: TrackPiece, rot: number): TrackClass {
  return portClass(p, rot % 2 === 0 ? Dir.N : Dir.E);
}

/**
 * What a straight run of class `cls`, laid at `rot`, has to put on a tile that holds `existing`,
 * or null when no crossing comes into it: an empty tile, a straight along the run (a junction, not
 * a crossing), or a piece the ordinary rules judge.
 *
 * A straight or crossing across the run gets the crossing for the pair, from `items` (the game's
 * `TRACK_ITEMS`), turned so the run's class lies on the run's axis; a crossing at rotation 0 has its
 * first class on N–S, like a straight at rotation 0. A pair with no crossing piece is a pair of
 * separate worlds, and a curve or a switch meets the run at an angle: both are refused, and so is
 * a bridge across the run, which no crossing piece can stand in for.
 */
export function crossingFor(
  cls: TrackClass,
  rot: number,
  existing: TrackPiece | undefined,
  items: readonly TrackItem[] = TRACK_ITEMS,
): CrossingPick | null {
  if (!existing) return null;
  if (existing.kind === 'curve' || isSwitch(existing))
    return { ok: false, why: 'angle', other: existing.cls };
  const across = (rot + 1) % 2;
  if (existing.kind === 'bridge')
    return existing.rot % 2 === across ? { ok: false, why: 'bridge', other: existing.cls } : null;
  if (existing.kind !== 'straight' && existing.kind !== 'crossing') return null;
  if (existing.kind === 'straight' && existing.rot % 2 !== across) return null;
  const other = axisClass(existing, across);
  const item = items.find(
    (i) =>
      i.kind === 'crossing' &&
      ((i.cls === cls && (i.cls2 ?? i.cls) === other) ||
        (i.cls === other && (i.cls2 ?? i.cls) === cls)),
  );
  if (!item) return { ok: false, why: 'apart', other };
  // a crossing that stands already keeps its turn, so the run passes through it untouched
  if (existing.kind === 'crossing' && axisClass(existing, rot) === cls)
    return {
      ok: true,
      item: { kind: 'crossing', cls: existing.cls, cls2: existing.cls2 ?? existing.cls },
      rot: existing.rot,
    };
  return { ok: true, item, rot: item.cls === cls ? rot % 2 : across };
}

/**
 * What a bridge run at `rot` meets on a tile that holds `existing`: no crossing stands on a bridge,
 * so any line across the run is refused, and a curve or switch meets it at an angle. Null for a
 * piece along the run or an empty tile, which the ordinary rules judge.
 */
export function bridgeCrossing(rot: number, existing: TrackPiece | undefined): CrossingPick | null {
  if (!existing) return null;
  if (existing.kind === 'curve' || isSwitch(existing))
    return { ok: false, why: 'angle', other: existing.cls };
  const across = (rot + 1) % 2;
  if (existing.kind === 'crossing' || existing.rot % 2 === across)
    return { ok: false, why: 'bridge', other: axisClass(existing, across) };
  return null;
}

/** The build status's reason for a refused crossing. */
export function crossingRefusal(cls: TrackClass, pick: Extract<CrossingPick, { ok: false }>) {
  const name = (c: TrackClass) => STR.toolbar.trackClass[c] ?? c;
  if (pick.why === 'angle') return STR.build.crossAngle;
  if (pick.why === 'bridge') return STR.build.crossBridge;
  if (cls === 'hyperloop' && pick.other === cls) return STR.build.tubeAcross;
  return STR.build.crossApart(name(cls), name(pick.other).toLowerCase());
}

type LineTrack = Extract<LinePiece, { kind: 'track' }>;

/** A line with its crossings put in. `refused` and `crossing` go by the piece's index. */
export interface CrossedLine<P extends LinePiece = LineTrack> {
  pieces: P[];
  /** pieces that meet another network's line where no crossing may go, and why */
  refused: Map<number, string>;
  /** pieces that are crossings the line runs over or through */
  crossing: Set<number>;
}

/**
 * A planned line with the crossing put in wherever one of its straights runs across a straight;
 * over a standing crossing of the same two lines it runs on through. A curve or a switch of its own
 * network is left to the ordinary rules, which refuse it.
 */
export function crossLine<P extends LinePiece>(
  track: RunWorld['track'],
  line: readonly P[],
  items: readonly TrackItem[] = TRACK_ITEMS,
): CrossedLine<P> {
  const pieces = [...line],
    refused = new Map<number, string>(),
    crossing = new Set<number>();
  for (const [i, p] of line.entries()) {
    if (p.kind !== 'track') continue;
    const { cls, kind } = p.item;
    if (kind === 'curve') {
      const other = footprintOf(p.x, p.y, kind, p.rot, cls).some((t) => {
        const q = track.get(t.x, t.y);
        return !!q && !classesJoin(cls, q.cls) && !classesJoin(cls, q.cls2 ?? q.cls);
      });
      if (other) refused.set(i, STR.build.crossCurve);
      continue;
    }
    if (kind !== 'straight') continue;
    const existing = track.get(p.x, p.y);
    const pick = crossingFor(cls, p.rot, existing, items);
    if (!existing || !pick) continue;
    const other = pick.ok ? axisClass(existing, (p.rot + 1) % 2) : pick.other;
    const across = existing.kind === 'straight' && existing.rot % 2 !== p.rot % 2;
    // two railways lie across one another on the level; a guideway or a tube does not cross its own
    const rail = cls !== 'maglev' && cls !== 'hyperloop';
    if (classesJoin(cls, other) && !(rail && pick.ok && across)) continue;
    if (!pick.ok) {
      refused.set(i, crossingRefusal(cls, pick));
      continue;
    }
    // a standing crossing is run through along its own line only, never exchanged for another
    if (existing.kind === 'crossing' && axisClass(existing, p.rot) !== cls) continue;
    pieces[i] = { ...p, item: pick.item, rot: pick.rot, over: true };
    crossing.add(i);
  }
  return { pieces, refused, crossing };
}

/** `check` with each refusal at a crossing, or where one may not go, told with its tile. */
function named(
  check: LineCheck,
  pieces: readonly LinePiece[],
  refused: (i: number) => string | undefined,
  crossing: (i: number) => boolean,
): LineCheck {
  const steps = check.steps.map((s, i) => {
    const p = pieces[i];
    if (p.kind !== 'track') return s;
    const why = refused(i) ?? (crossing(i) && !s.ok ? s.reason : undefined);
    if (!why) return s;
    // a pole in the way is named with its own tile already
    const reason = why.startsWith(STR.build.poleInWay) ? why : STR.build.atTile(why, p.x, p.y);
    return { ...s, ok: false, cost: {}, reason };
  });
  return {
    ...check,
    steps,
    reason: check.at === undefined ? check.reason : steps[check.at].reason,
  };
}

/** `crossLine` with the bridges it needs over water, judged piece by piece as `checkLine` does. */
function judgeCrossed(builder: Builder, line: readonly LineTrack[]) {
  const crossed = crossLine(builder.track, line),
    laid = withBridges(builder, crossed.pieces),
    check = named(
      builder.checkLine(laid.pieces),
      laid.pieces,
      (i) => crossed.refused.get(laid.owner[i]),
      (i) => crossed.crossing.has(laid.owner[i]),
    );
  return { ...crossed, laid, check };
}
/**
 * `crossLine` judged as a whole by the builder. A refusal at a crossing, or where one may not go,
 * says which tile it is on. `laid` is what goes down: the line with its bridges.
 */
export function checkCrossed(builder: Builder, line: readonly LineTrack[]) {
  const { check, ...crossed } = judgeCrossed(builder, line);
  return { ...crossed, check: foldCheck(check, crossed.laid.owner, crossed.pieces.length) };
}
/**
 * The same for a drag of the Bridge tool, whose platforms are among its pieces already: over
 * another network's line its rail goes in as the crossing piece, as a rail drag lays it.
 */
export function checkBridgeDrag(builder: Builder, line: readonly LinePiece[]) {
  const crossed = crossLine(builder.track, line);
  return {
    ...crossed,
    check: named(
      builder.checkLine(crossed.pieces),
      crossed.pieces,
      (i) => crossed.refused.get(i),
      (i) => crossed.crossing.has(i),
    ),
  };
}

/**
 * Two clicks in one row or column with another network's line between them: the straight line
 * that crosses it, with a bridge platform on each water tile, or null when no crossing comes into
 * it and the route search is the one to ask. An end on track of the line's own network is where the
 * line joins, so nothing is laid on it.
 */
export function crossingRoute(
  builder: Builder,
  a: { x: number; y: number },
  b: { x: number; y: number },
  cls: TrackClass,
): RoutePlan | null {
  if ((a.x !== b.x) === (a.y !== b.y)) return null;
  const dx = Math.sign(b.x - a.x),
    dy = Math.sign(b.y - a.y),
    n = Math.abs(b.x - a.x + (b.y - a.y)),
    rot = dx ? 1 : 0,
    ahead = dx ? (dx > 0 ? Dir.E : Dir.W) : dy > 0 ? Dir.S : Dir.N,
    back = ((ahead + 2) % 4) as Dir;
  const path = Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + dx * i, y: a.y + dy * i }));
  const line: LineTrack[] = [];
  for (const [i, t] of path.entries()) {
    const q = i === 0 || i === n ? builder.track.get(t.x, t.y) : undefined;
    if (q && (classesJoin(cls, q.cls) || classesJoin(cls, q.cls2 ?? q.cls))) {
      // an end that does not open along the line cannot be joined by it
      if (builder.track.opensTo(t.x, t.y, i === 0 ? ahead : back)) continue;
      return null;
    }
    line.push({ kind: 'track', ...t, item: { kind: 'straight', cls }, rot });
  }
  const { laid, check, crossing, refused } = judgeCrossed(builder, line);
  if (!crossing.size && !refused.size) return null;
  return { path, pieces: laid.pieces, check, decks: laid.decks, tunnels: [] };
}

/** One tile of a dragged run as its release would lay it. */
export interface RunStep extends PlacementCheck {
  x: number;
  y: number;
  item: TrackItem;
  rot: number;
  /** the crossing laid here by itself, or the crossing refused here */
  crossing?: boolean;
  /** the piece stands already: nothing to lay or pay */
  stands?: boolean;
  /** a curve or switch at an end of the run: the run joins it and leaves it as it is */
  joins?: boolean;
}

/** A run judged tile by tile. Tiles from `end` on are not laid: a crossing the run may not make. */
export interface RunPlan {
  steps: RunStep[];
  end: number;
  cost: Cost;
  /** crossings the run lays by itself */
  crossings: number;
  /** curves the run lays at its turns */
  curves: number;
  /** straights (or bridges) the run lays, its crossings and curves not counted */
  straights: number;
  /** why the run stops at `end`, when it does */
  reason?: string;
}

/** What a run is judged against: the track and the builder's rule for one piece. */
export interface RunWorld {
  track: { get(x: number, y: number): TrackPiece | undefined };
  checkTrack(x: number, y: number, item: TrackItem, rot: number): PlacementCheck;
  /** a copy of the world to judge the run on in order, laying each piece there unpaid (`Builder.runProbe`) */
  runProbe?(): Omit<RunWorld, 'runProbe'> & {
    lay(x: number, y: number, item: TrackItem, rot: number): void;
  };
}

/**
 * The run of `item` along `line`. Where it meets a line at right angles the crossing for the pair
 * goes down instead of the straight, and is priced as one. A crossing that is refused, by the pair
 * or by the rules of its tile, stops the run there: the line it meets is never cut. A curve at a
 * turn that cannot go down stops it too (the leg after it would lead nowhere), and so does track in
 * its way, which a curve never replaces, and so does a tile too steep for rails: past a cliff edge
 * the run would go on with a gap and be paid for. A curve or switch where the run starts or ends is
 * where it joins: left as it is. Any other refused tile is skipped, as before; a piece that stands already
 * costs nothing. Each piece is judged with the run's pieces before it down (on the world's
 * `runProbe`, when it has one), so a line climbs a mountain from its foot as it is laid.
 */
export function planRun(world: RunWorld, line: readonly RunTile[], item: TrackItem): RunPlan {
  const steps: RunStep[] = [];
  const cost: Cost = {};
  let end = line.length,
    crossings = 0,
    curves = 0,
    straights = 0,
    reason: string | undefined;
  const probe = line.length > 1 ? world.runProbe?.() : undefined;
  const judge = probe ?? world;
  for (const [i, l] of line.entries()) {
    const existing = judge.track.get(l.x, l.y);
    const own = l.item ?? item,
      curve = own.kind === 'curve';
    let pick =
      own.kind === 'straight'
        ? crossingFor(own.cls, l.rot, existing)
        : own.kind === 'bridge'
          ? bridgeCrossing(l.rot, existing)
          : null;
    // one piece clicked over a curve is the ordinary rules' (a one-tile piece may replace another)
    if (pick && !pick.ok && pick.why === 'angle' && line.length === 1) pick = null;
    let step: RunStep;
    if (pick && !pick.ok && pick.why === 'angle' && (i === 0 || i === line.length - 1)) {
      step = { x: l.x, y: l.y, item: own, rot: l.rot, ok: true, cost: {}, stands: true };
      step.joins = true;
      steps.push(step);
      continue;
    }
    if (pick && !pick.ok) {
      step = {
        x: l.x,
        y: l.y,
        item: own,
        rot: l.rot,
        ok: false,
        cost: {},
        reason: crossingRefusal(own.cls, pick),
      };
    } else {
      const it = pick ? pick.item : own,
        rot = pick ? pick.rot : l.rot;
      step = { x: l.x, y: l.y, item: it, rot, ...judge.checkTrack(l.x, l.y, it, rot) };
      step.stands =
        !!existing &&
        existing.kind === it.kind &&
        existing.cls === it.cls &&
        (existing.cls2 ?? existing.cls) === (it.cls2 ?? it.cls) &&
        existing.rot === rot &&
        (!existing.unit || (existing.unit.ax === l.x && existing.unit.ay === l.y));
      const inWay = () =>
        footprintOf(l.x, l.y, it.kind, rot, it.cls).some((f) => judge.track.get(f.x, f.y));
      if (curve && step.ok && !step.stands && inWay())
        step = { ...step, ok: false, cost: {}, reason: STR.build.trackInWay };
    }
    if (pick) step.crossing = true;
    const stops = pick || curve || step.reason === STR.build.tooSteep;
    if (end === line.length && stops && !step.ok) {
      end = steps.length;
      reason = step.reason;
    }
    if (probe && end === line.length && step.ok && !step.stands)
      probe.lay(step.x, step.y, step.item, step.rot);
    steps.push(step);
  }
  for (const [i, s] of steps.entries()) {
    if (i >= end || !s.ok || s.stands) continue;
    if (s.crossing) crossings++;
    else if (s.item.kind === 'curve') curves++;
    else straights++;
    for (const [k, v] of Object.entries(s.cost)) cost[k] = (cost[k] ?? 0) + v;
  }
  return { steps, end, cost, crossings, curves, straights, reason };
}

/**
 * Lay what `plan` lets through, in order: the tiles before its end, skipping refused and standing
 * ones. A piece that fails to go down after all (the stock ran out on the way) stops the run there,
 * so no track is laid beyond a gap. Returns the index the run stopped at.
 */
export function layRun(
  builder: { placeTrack(x: number, y: number, item: TrackItem, rot: number): boolean },
  plan: RunPlan,
): number {
  for (const [i, s] of plan.steps.entries()) {
    if (i >= plan.end) return plan.end;
    if (s.ok && !s.stands && !builder.placeTrack(s.x, s.y, s.item, s.rot)) return i;
  }
  return plan.end;
}
