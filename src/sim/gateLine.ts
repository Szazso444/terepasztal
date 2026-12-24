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
import { POOR_GROUND } from './territory';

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

/** Where a line may start: a gate or an open end of rails, and the way it goes on from there. */
export interface LineStart {
  x: number;
  y: number;
  d: Dir;
  /** the gate that line belongs to */
  gate: { x: number; y: number };
}

/** Farthest ground a line is run to, tiles, and what a tile of way costs against the ground's factor. */
const GROUND_FAR = 34;
const WAY = 0.025;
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
  builder: Pick<Builder, 'checkLine' | 'track' | 'map' | 'openGround' | 'harvestFactor'>,
  starts: readonly LineStart[],
  cls: TrackClass,
  length: number,
  defId: string,
): (GateLinePlan & { at: { x: number; y: number } }) | null {
  const { map } = builder;
  const n = CLASS_N[cls];
  const least = Math.max(4, Math.ceil(length) + 1);
  const def = stationDef(defId);
  if (!def.terrain || def.needsWater || def.jetty) return null;
  const sites: { x: number; y: number; from: LineStart; score: number }[] = [];
  for (const from of starts) {
    const open = flood(builder, from);
    for (let y = from.y - GROUND_FAR; y <= from.y + GROUND_FAR; y++)
      for (let x = from.x - GROUND_FAR; x <= from.x + GROUND_FAR; x++) {
        const far = Math.abs(x - from.x) + Math.abs(y - from.y);
        if (far < 4 || far > GROUND_FAR || !builder.openGround(x, y)) continue;
        // walled off by water, rock or other rails: no line gets there
        if (!DIRS.some((d) => open.has((y + DIR_DY[d]) * map.w + x + DIR_DX[d]))) continue;
        const ground = builder.harvestFactor(x, y, defId);
        if (ground >= POOR_GROUND) sites.push({ x, y, from, score: ground - WAY * far });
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
    let best: { tiles: PlanTile[] } | null = null;
    for (const side of DIRS)
      for (const way of [(side + 1) % 4, (side + 3) % 4] as Dir[]) {
        const stop = { x: s.x + DIR_DX[side], y: s.y + DIR_DY[side] };
        const past = Math.max(1, n);
        const end = { x: stop.x + DIR_DX[way] * past, y: stop.y + DIR_DY[way] * past };
        const first = { x: s.from.x + DIR_DX[s.from.d], y: s.from.y + DIR_DY[s.from.d] };
        const near = (x: number, y: number) => Math.abs(x - stop.x) + Math.abs(y - stop.y) <= past;
        const tiles = findRoute(first, end, {
          w: map.w,
          h: map.h,
          n,
          curves: LINES[cls].curves,
          ground: (x, y) => ((x !== s.x || y !== s.y) && builder.openGround(x, y) ? 'land' : null),
          noTurn: near,
          leave: (d) => d === s.from.d,
          arrive: (d) => d === way,
        });
        if (!tiles || !tiles.some((t) => t.x === stop.x && t.y === stop.y)) continue;
        if (!best || tiles.length < best.tiles.length) best = { tiles };
      }
    if (!best || best.tiles.length < least || best.tiles.length > GROUND_FAR + least) continue;
    const plan = planLine(best.tiles, cls);
    if (!plan.ok) continue;
    const pieces: LinePiece[] = plan.pieces.map((p) => ({
      kind: 'track',
      x: p.x,
      y: p.y,
      item: { kind: p.kind, cls: p.cls, cls2: p.cls },
      rot: p.rot,
    }));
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
