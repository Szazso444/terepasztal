/**
 * Track out of a depot's free gate laid in one step, as a passing loop is (`passingLoop.ts`): the
 * straight the next train needs, with room beside it for a station. Laid through the builder's own
 * `placeLine`, so it is judged, paid and undone like a dragged run.
 */
import type { Cost } from '../data/content';
import { DIRS, DIR_DX, DIR_DY, opposite, type Dir } from '../engine/iso';
import { CLASS_N, LINES, pieceLinks, rotationCount, type TrackClass } from '../world/track';
import { findRoute } from '../world/routeFinder';
import { planLine, type PlanTile } from '../world/trackPlanner';
import type { Builder, LinePiece } from './build';
import { stationDef, type Station } from './stations';
import { POOR_GROUND, Territory } from './territory';

export interface GateLinePlan {
  pieces: LinePiece[];
  cost: Cost;
  affordable: boolean;
  /** the gate it starts from */
  gate: { x: number; y: number };
}

/** Tiles laid past the train's own length, for a station the train stands at clear of the shed. */
const SPARE = 6;

function straight(d: Dir): number {
  for (let rot = 0; rot < rotationCount('straight'); rot++)
    if (pieceLinks('straight', rot).some((l) => l.includes(d) && l.includes(opposite(d))))
      return rot;
  return 0;
}

/** Which way a gate faces: off the shed. */
export function outward(
  depot: Pick<Station, 'covers'>,
  gate: { x: number; y: number },
): Dir | undefined {
  return DIRS.find((d) => depot.covers(gate.x - DIR_DX[d], gate.y - DIR_DY[d]));
}

/**
 * The line for a train `length` tiles long out of one of `gates`: the longest the ground gives, up
 * to what is wanted; null where no gate has ground enough.
 */
export function planGateLine(
  builder: Pick<Builder, 'checkLine' | 'track'>,
  depot: Pick<Station, 'covers'>,
  gates: readonly { x: number; y: number }[],
  cls: TrackClass,
  length: number,
): GateLinePlan | null {
  const least = Math.ceil(length) + 1;
  for (let n = least + SPARE - 1; n >= Math.max(least, 4); n--)
    for (const gate of gates) {
      const d = outward(depot, gate);
      if (d === undefined) continue;
      const pieces: LinePiece[] = [];
      let blocked = false;
      for (let i = 0; i < n; i++) {
        const x = gate.x + DIR_DX[d] * i;
        const y = gate.y + DIR_DY[d] * i;
        // the gate's own straight, or a stub laid before, is there already
        if (builder.track.has(x, y)) blocked ||= pieces.length > 0;
        else
          pieces.push({
            kind: 'track',
            x,
            y,
            item: { kind: 'straight', cls, cls2: cls },
            rot: straight(d),
          });
      }
      if (blocked || !pieces.length) continue;
      const check = builder.checkLine(pieces);
      // ground that takes it: only the price may stand in the way
      if (!check.ok && check.at !== undefined) continue;
      return { pieces, cost: check.cost, affordable: check.ok, gate };
    }
  return null;
}

/** The turn of a one-tile switch with its points toward `points` and its branch toward `side`. */
function switchRot(points: Dir, side: Dir): number {
  for (let rot = 0; rot < rotationCount('switch'); rot++) {
    const links = pieceLinks('switch', rot);
    if (
      [opposite(points), side].every((d) => links.some((l) => l.includes(points) && l.includes(d)))
    )
      return rot;
  }
  return -1;
}

/** Where a line may start: a gate or an open end of rails, and the way it goes on from there. */
export interface LineStart {
  x: number;
  y: number;
  d: Dir;
  /** the gate that line belongs to */
  gate: { x: number; y: number };
  /** set where the line leaves the middle of narrow rails: a switch goes there, its points toward this side */
  points?: Dir;
}

/** Farthest ground a line is run to, tiles, and what a tile of way costs against the ground's factor. */
const GROUND_FAR = 34;
const WAY = 0.06;
/** Ground beyond this factor makes more than one train of the first ages carries off: no reason to go far. */
const ENOUGH_GROUND = 1.5;
/** What a switch in rails that lie there counts for against so many tiles more. */
const SWITCH = 3;
/** The longest line laid in one step, tiles: round a lake it is a good deal more than the distance. */
const WAY_MOST = 42;
/** Places tried before the search gives up. */
const TRIES = 20;

/** The tiles track could reach from the way a line starts, with no thought of its curves. */
function flood(builder: Pick<Builder, 'map' | 'openGround'>, from: LineStart): Set<number> {
  const { w } = builder.map;
  const seen = new Set<number>();
  const queue = [{ x: from.x + DIR_DX[from.d], y: from.y + DIR_DY[from.d] }];
  for (const { x, y } of queue) {
    const k = y * w + x;
    if (seen.has(k) || Math.abs(x - from.x) + Math.abs(y - from.y) > GROUND_FAR + 4) continue;
    if (!builder.openGround(x, y)) continue;
    seen.add(k);
    for (const d of DIRS) queue.push({ x: x + DIR_DX[d], y: y + DIR_DY[d] });
  }
  return seen;
}

/**
 * The line that runs from one of `starts` to good free ground for a harvester, and on past its
 * platform, at least `length` tiles long; `at` is the place beside it for the station. Null where
 * no such ground can be reached.
 */
export function planGroundLine(
  builder: Pick<
    Builder,
    'checkLine' | 'track' | 'map' | 'openGround' | 'harvestFactor' | 'stations'
  >,
  starts: readonly LineStart[],
  cls: TrackClass,
  length: number,
  defId: string,
  /** the place asked for, whatever its ground; without it the best one that can be reached */
  only?: { x: number; y: number },
): (GateLinePlan & { at: { x: number; y: number } }) | null {
  const { map } = builder;
  const n = CLASS_N[cls];
  const least = Math.max(4, Math.ceil(length) + 1);
  const def = stationDef(defId);
  if (!def.terrain || def.jetty || (def.needsWater && !only)) return null;
  const sites: {
    x: number;
    y: number;
    from: LineStart;
    score: number;
    open: ReadonlySet<number>;
  }[] = [];
  // starts whose ground hangs together share one flood, and a place takes the nearest of them
  const lands: { open: Set<number>; from: LineStart[] }[] = [];
  const same = builder.stations.filter((s) => s.def.id === defId);
  for (const from of starts) {
    const first = (from.y + DIR_DY[from.d]) * map.w + from.x + DIR_DX[from.d];
    const land = lands.find((l) => l.open.has(first));
    if (land) land.from.push(from);
    else lands.push({ open: flood(builder, from), from: [from] });
  }
  for (const { open, from } of lands) {
    const seen = new Set<number>();
    for (const k of open)
      for (const d of DIRS) {
        const x = (k % map.w) + DIR_DX[d];
        const y = Math.floor(k / map.w) + DIR_DY[d];
        const at = y * map.w + x;
        if (seen.has(at)) continue;
        seen.add(at);
        if (only && (x !== only.x || y !== only.y)) continue;
        if (!builder.openGround(x, y)) continue;
        // a line to where the yard would be refused is track for nothing
        if (Territory.blocker(same, defId, [{ x, y }])) continue;
        const ground = only ? 1 : builder.harvestFactor(x, y, defId);
        if (ground < POOR_GROUND) continue;
        let best: { from: LineStart; far: number } | null = null;
        for (const f of from) {
          const far = Math.abs(x - f.x) + Math.abs(y - f.y) + (f.points === undefined ? 0 : SWITCH);
          if ((only || far >= 4) && far <= GROUND_FAR && (!best || far < best.far))
            best = { from: f, far };
        }
        if (best)
          sites.push({
            x,
            y,
            from: best.from,
            open,
            score: Math.min(ground, ENOUGH_GROUND) - WAY * best.far,
          });
      }
  }
  sites.sort((a, b) => b.score - a.score);
  // the best of each patch: one that cannot be reached does not stand for all
  const patches = new Set<string>();
  let tries = 0;
  for (const s of sites) {
    const patch = [Math.floor(s.x / 3), Math.floor(s.y / 3), s.from.x, s.from.y].join();
    if (patches.has(patch)) continue;
    patches.add(patch);
    if (tries++ >= TRIES) return null;
    const first = { x: s.from.x + DIR_DX[s.from.d], y: s.from.y + DIR_DY[s.from.d] };
    const past = Math.max(1, n);
    // the sides it can be passed on and the ways to pass it, the nearest end first
    const passes = DIRS.flatMap((side) =>
      ([(side + 1) % 4, (side + 3) % 4] as Dir[]).map((way) => {
        const stop = { x: s.x + DIR_DX[side], y: s.y + DIR_DY[side] };
        const end = { x: stop.x + DIR_DX[way] * past, y: stop.y + DIR_DY[way] * past };
        return { way, stop, end, far: Math.abs(end.x - first.x) + Math.abs(end.y - first.y) };
      }),
    )
      .filter(
        ({ stop, end }) => s.open.has(stop.y * map.w + stop.x) && s.open.has(end.y * map.w + end.x),
      )
      .sort((a, b) => a.far - b.far);
    let best: { tiles: PlanTile[] } | null = null;
    for (const { way, stop, end } of passes) {
      const tiles = findRoute(first, end, {
        w: map.w,
        h: map.h,
        n,
        curves: LINES[cls].curves,
        ground: (x, y) => ((x !== s.x || y !== s.y) && builder.openGround(x, y) ? 'land' : null),
        noTurn: (x, y) => Math.abs(x - stop.x) + Math.abs(y - stop.y) <= past,
        leave: (d) => d === s.from.d,
        arrive: (d) => d === way,
      });
      if (!tiles?.some((t) => t.x === stop.x && t.y === stop.y)) continue;
      best = { tiles };
      break;
    }
    if (!best || best.tiles.length < least || best.tiles.length > WAY_MOST) continue;
    const plan = planLine(best.tiles, cls);
    if (!plan.ok) continue;
    const pieces: LinePiece[] = plan.pieces.map((p) => ({
      kind: 'track',
      x: p.x,
      y: p.y,
      item: { kind: p.kind, cls: p.cls, cls2: p.cls },
      rot: p.rot,
    }));
    if (s.from.points !== undefined) {
      const rot = switchRot(s.from.points, s.from.d);
      if (rot < 0) continue;
      const item = { kind: 'switch', cls, cls2: cls } as const;
      pieces.unshift({ kind: 'track', x: s.from.x, y: s.from.y, item, rot, replaces: true });
    }
    // a gate with no rail on it yet gets its own straight first
    if (!builder.track.has(s.from.x, s.from.y))
      pieces.unshift({
        kind: 'track',
        x: s.from.x,
        y: s.from.y,
        item: { kind: 'straight', cls, cls2: cls },
        rot: straight(s.from.d),
      });
    const check = builder.checkLine(pieces);
    if (!check.ok && check.at !== undefined) continue;
    const at = { x: s.x, y: s.y };
    return { pieces, cost: check.cost, affordable: check.ok, gate: s.from.gate, at };
  }
  return null;
}
