/**
 * Where a station would give the goal's train a line: free ground beside the rails that lead out of
 * a gate with no station yet. The card sends the player there and the map marks the places.
 */
import { DIRS, DIR_DX, DIR_DY, type Dir } from '../engine/iso';
import type { StationDef } from '../data/content';
import type { Builder } from './build';
import type { Fleet } from './fleet';
import { itemDef, wagonDef } from '../gacha/items';
import {
  outward,
  planGateLine,
  planGroundLine,
  type GateLinePlan,
  type LineStart,
} from './gateLine';
import { POOR_GROUND, hasGround } from './territory';
import { STATION_DEFS, stationDef, stationFootprint, stationGates, type Station } from './stations';
import { offeredInMode } from './gameMode';
import { consistGauge } from './compat';
import { inSupplyMode } from './supply';
import { sendDepot, type GoalDeps, type TrainGoal } from './trainGoal';
import type { TrainLoop } from './trainLoop';

export interface SpotDeps {
  builder: Pick<Builder, 'checkStation' | 'track'> & Partial<Pick<Builder, 'harvestFactor'>>;
  fleet: Pick<Fleet, 'freeGates' | 'reachableTiles'>;
}

/** Places named at most: enough to choose from, few enough to read on the map. */
const MOST = 6;
/** Tiles from the gate a station keeps, so that a train standing there leaves the gate clear. */
const CLEAR = 3;
/** Ground factor along the rails that is good enough not to look further, and what beats less. */
const FAIR_GROUND = 1.2;
const BETTER = 1.4;
/** Least ground factor a further yard on a train's own line is asked for at. */
const LEAN_YARD = 0.7;
/** Share of the best ground along the line that a marked place has at least. */
const GOOD_SHARE = 0.75;

/**
 * Places for a station of this kind on the depot's lines without one, those about `length` tiles
 * from the gate first; empty where there are no such rails, or no room beside them. With `gates` the
 * lines out of those.
 */
export function stopSpots(
  depot: Station,
  defId: string,
  deps: SpotDeps,
  length = CLEAR,
  gates: readonly { x: number; y: number }[] = deps.fleet.freeGates(depot),
): { x: number; y: number }[] {
  const { track } = deps.builder;
  const found = new Map<number, { x: number; y: number; far: number }>();
  for (const gate of gates) {
    if (!track.has(gate.x, gate.y)) continue;
    for (const k of deps.fleet.reachableTiles([gate.y * track.w + gate.x])) {
      const x = k % track.w;
      const y = Math.floor(k / track.w);
      const far = Math.abs(x - gate.x) + Math.abs(y - gate.y);
      if (far < CLEAR) continue;
      for (const d of DIRS) {
        const at = { x: x + DIR_DX[d], y: y + DIR_DY[d] };
        const key = at.y * track.w + at.x;
        const held = found.get(key);
        if (held && held.far <= far) continue;
        if ([0, 1, 2, 3].some((rot) => placeable(at, defId, rot, deps)))
          found.set(key, { ...at, far });
      }
    }
  }
  // a harvester goes where there is ground for it: near the best the line passes, never the poorest
  const ground = (p: { x: number; y: number }) =>
    stationDef(defId).terrain ? (deps.builder.harvestFactor?.(p.x, p.y, defId) ?? 1) : 1;
  const rated = [...found.values()].map((p) => ({ ...p, ground: ground(p) }));
  const best = Math.max(0, ...rated.map((p) => p.ground));
  // no ground worth it along these rails: they have to be run to some
  if (best < POOR_GROUND) return [];
  return (
    rated
      .filter((p) => p.ground >= best * GOOD_SHARE)
      // with the whole train clear of the shed where the rails are long enough
      .sort((a, b) => Math.abs(a.far - length) - Math.abs(b.far - length))
      .slice(0, MOST)
      .map(({ x, y }) => ({ x, y }))
  );
}

/** Ground for it, whatever the store holds: what is short is told by the card's own cells. */
function placeable(at: { x: number; y: number }, defId: string, rot: number, deps: SpotDeps) {
  const check = deps.builder.checkStation(at.x, at.y, defId, rot);
  return check.ok || Object.keys(check.cost).length > 0;
}

/**
 * The station to put on a line that has none: one that makes what the goal is short of and the
 * wagons carry, else a Farm Halt, else one that makes what they carry.
 */
export function stopFor(
  goal: TrainGoal,
  short: readonly string[],
  tier: number,
  ground: (defId: string) => boolean = () => true,
): string {
  const takes = new Set(goal.wagons.flatMap((id) => wagonDef(id).accepts ?? []));
  const open = STATION_DEFS.filter((d) => !d.depot && d.tier <= tier);
  const makes = (good: string) =>
    open.find((d) => d.produces.some((p) => p.cargo === good) && ground(d.id));
  for (const good of short) {
    const def = takes.has(good) && makes(good);
    if (def) return def.id;
  }
  const farm = open.find((d) => d.id === 'farm');
  if (farm && farm.produces.some((p) => takes.has(p.cargo))) return farm.id;
  const takesIt = (d: StationDef) => d.produces.some((p) => takes.has(p.cargo));
  const def = open.find((d) => takesIt(d) && ground(d.id)) ?? open.find(takesIt) ?? farm ?? open[0];
  return def.id;
}

/** What the goal is short of, then what trains are built of, the good the store has least of first. */
export function wantedGoods(loop: Pick<TrainLoop, 'plan' | 'deps'>, goal: TrainGoal): string[] {
  const store = loop.deps.stores.selected;
  const raw = ['wood', 'stone'].sort((a, b) => (store?.get(a) ?? 0) - (store?.get(b) ?? 0));
  return [...loop.plan(goal).rows.flatMap((r) => (r.short > 0 ? [r.id] : [])), ...raw];
}

export interface GoalStop {
  defId: string;
  /** where it would serve the goal; empty while there are no free rails for it */
  spots: { x: number; y: number }[];
  /** the gates such rails can start from, where there are none */
  gates: { x: number; y: number }[];
  /** rails to good ground for it, where the ones there are pass none */
  line?: (GateLinePlan & { at: { x: number; y: number } }) | null;
}

/** The further yard a goal waits for; a depot has a place of its own (`depotSpot`). */
function goalYard(loop: Pick<TrainLoop, 'plan'>, goal: TrainGoal): string | undefined {
  if (!goal.yard || stationDef(goal.yard.defId).depot) return undefined;
  return loop.plan(goal).blockers.some((b) => b.kind === 'yard') ? goal.yard.defId : undefined;
}

/** Whether a station is what the goal waits for, so that its places are to be shown. */
export function wantsStop(loop: Pick<TrainLoop, 'plan'>, goal: TrainGoal): boolean {
  return !!goalYard(loop, goal) || loop.plan(goal).blockers.some((b) => b.kind === 'stop');
}

const stops = new WeakMap<object, { land: string; of: Map<string, GoalStop> }>();
/**
 * Where a station of this kind would stand on the depot's free gates' lines (or on those out of
 * `own`), and, where they pass no ground for it, the rails that would run to some. Remembered until
 * stations, track or land change.
 */
export function stopAt(
  depot: Station,
  defId: string,
  deps: SpotDeps,
  length: number,
  own?: readonly { x: number; y: number }[],
): GoalStop {
  const land = deps.builder as unknown as Builder;
  const version = [land.track.version, land.territory?.version, land.regions?.ownedCount()].join();
  let known = stops.get(land);
  if (known?.land !== version) stops.set(land, (known = { land: version, of: new Map() }));
  const gates = own ?? deps.fleet.freeGates(depot);
  const key = [depot.id, defId, length, !!own, ...gates.map((g) => `${g.x},${g.y}`)].join();
  const was = known.of.get(key);
  if (was) return was;
  const spots = stopSpots(depot, defId, deps, length, gates);
  const gauge = depot.def.gauge ?? 'regular';
  const stop: GoalStop = { defId, spots, gates: own || spots.length ? [] : [...gates] };
  const rated = (p: { x: number; y: number }) => land.harvestFactor?.(p.x, p.y, defId) ?? 1;
  const best = Math.max(0, ...spots.map(rated));
  if ('openGround' in land && gauge !== 'maglev' && best < FAIR_GROUND) {
    const line = planGroundLine(
      land,
      gates.flatMap((g) => lineStarts(depot, g, deps, !!own)),
      gauge === 'narrow' ? 'narrow' : 'branch',
      // a train there already has its length of rails
      own ? 0 : length - 2,
      defId,
    );
    // lean ground beside the rails there are gives way to rich ground further on
    if (line && (!spots.length || rated(line.at) >= best * BETTER))
      Object.assign(stop, { spots: [], line });
    else if (!spots.length) stop.line = null;
  }
  // one more yard on a line that has its train is worth its price only on fair ground
  if (own && stop.spots.length && best < LEAN_YARD) stop.spots = [];
  known.of.set(key, stop);
  return stop;
}

const held = new WeakMap<object, { key: string; stop: GoalStop }>();

/** The station the goal's line wants next and the places for it, worked out again as rails change. */
export function goalStop(loop: Pick<TrainLoop, 'plan' | 'deps'>, goal: TrainGoal): GoalStop {
  const { builder, economy, fleet } = loop.deps;
  const yard = goalYard(loop, goal);
  const land = builder as unknown as Builder;
  const old = yard && goal.replaces !== undefined ? fleet.byId(goal.replaces) : undefined;
  const depot =
    (old && old.depotId !== null && builder.stationById(old.depotId)) || sendDepot(goal, loop.deps);
  // a yard belongs on the line of the train that is to be filled
  const side = old && fleet.gateOfOwn(old);
  const own = old && depot ? (side ? [side] : depot.gateTiles()) : undefined;
  const track = (builder as unknown as SpotDeps['builder']).track;
  // the good that comes first with ground for it on the player's land, before it is known whether
  // rails get there
  const wanted = wantedGoods(loop, goal);
  const first = yard ?? stopFor(goal, wanted, economy.tier, (id) => hasGround(land, id));
  const key = [
    first,
    depot?.id,
    track?.version,
    builder.stations.length,
    own?.map((g) => `${g.x},${g.y}`),
    land.regions?.ownedCount(),
  ].join();
  const was = held.get(loop);
  if (was?.key === key) return was.stop;
  const deps = { builder, fleet } as unknown as SpotDeps;
  const length = Math.ceil(fleet.consistLength(goal.locos, goal.wagons)) + 3;
  const canLay = !!depot && !!track && 'openGround' in builder && depot.def.gauge !== 'maglev';
  const at = (defId: string) =>
    depot && track ? stopAt(depot, defId, deps, length, own) : { defId, spots: [], gates: [] };
  let stop = at(first);
  // no way to its ground from here: the next good, and in the end the farm any grass will do for
  const out = new Set<string>();
  while (!yard && canLay && !stop.spots.length && !stop.line) {
    out.add(stop.defId);
    const next = stopFor(
      goal,
      wanted,
      economy.tier,
      (id) => !out.has(id) && worthLine(id, land) && hasGround(land, id),
    );
    if (out.has(next)) break;
    stop = at(next);
  }
  held.set(loop, { key, stop });
  return stop;
}

/** Where rails out of this gate can go on: the gate itself, or the open ends of what lies there. */
function lineStarts(
  depot: Station,
  gate: { x: number; y: number },
  deps: SpotDeps,
  branch = false,
): LineStart[] {
  const { track } = deps.builder;
  const out: LineStart[] = [];
  const add = (x: number, y: number, d: Dir) => {
    if (!track.has(x + DIR_DX[d], y + DIR_DY[d]) && !depot.covers(x + DIR_DX[d], y + DIR_DY[d]))
      out.push({ x, y, d, gate });
  };
  if (!track.has(gate.x, gate.y)) {
    const d = outward(depot, gate);
    if (d !== undefined) add(gate.x, gate.y, d);
    return out;
  }
  for (const k of deps.fleet.reachableTiles([gate.y * track.w + gate.x])) {
    const x = k % track.w;
    const y = Math.floor(k / track.w);
    for (const d of DIRS) if (track.opensTo(x, y, d)) add(x, y, d);
  }
  if (branch) out.push(...branches(gate, deps));
  return out;
}

/** Farms that feed the crews and houses of a young railway; a further line is for materials. */
const FARMS = 2;
/**
 * Whether a depot's gate, of which there are few, is well spent on a line to a station of this
 * kind: one that makes what everything is built of, or one of the first farms.
 */
function worthLine(defId: string, builder: Pick<Builder, 'kindCount'>): boolean {
  const def = stationDef(defId);
  if (def.produces.some((p) => p.cargo === 'wood' || p.cargo === 'stone')) return true;
  return defId === 'farm' && builder.kindCount('farm') < FARMS;
}

/** Whether a gate with no station yet has a place for one, or ground for the track to it. */
export function gateToUse(
  depot: Station,
  length: number,
  goal: Pick<TrainGoal, 'locos' | 'wagons'>,
  deps: Pick<GoalDeps, 'fleet' | 'builder' | 'economy'>,
): boolean {
  const gates = deps.fleet.freeGates(depot);
  if (!gates.length) return false;
  // a builder that cannot lay track (a screen's stand-in) answers for none
  if (!('checkLine' in deps.builder)) return true;
  const builder = deps.builder as unknown as Builder;
  const cls = consistGauge(goal.locos.map(itemDef)) === 'narrow' ? 'narrow' : 'branch';
  const land = deps.builder as unknown as Builder;
  // what its wagons take has to be made somewhere those rails can reach
  const takes = new Set(goal.wagons.flatMap((id) => wagonDef(id).accepts ?? []));
  const open = STATION_DEFS.filter(
    (d) => d.terrain && d.tier <= deps.economy.tier && inSupplyMode(d) && offeredInMode(d),
  );
  const yards = open.filter((d) => d.produces.some((p) => p.level === 1 && takes.has(p.cargo)));
  if ('openGround' in deps.builder && yards.length) {
    const at = { builder: deps.builder, fleet: deps.fleet } as unknown as SpotDeps;
    const reached = (d: StationDef) => {
      if (!hasGround(land, d.id)) return false;
      const stop = stopAt(depot, d.id, at, Math.ceil(length) + 3);
      return stop.spots.length > 0 || !!stop.line;
    };
    const worth = (d: StationDef) => worthLine(d.id, deps.builder);
    if (yards.some((d) => worth(d) && reached(d))) return true;
    // with no ground for materials in reach a further farm beats a gate that stands idle
    return !open.some((d) => worth(d) && reached(d)) && yards.some((d) => !worth(d) && reached(d));
  }
  if (planGateLine(builder, depot, gates, cls, length)) return true;
  const spots = { builder: deps.builder, fleet: deps.fleet } as unknown as SpotDeps;
  return stopSpots(depot, 'quarry', spots).length > 0;
}

/**
 * The rails that would reach a place marked for a harvester, out of a free gate, on from the open
 * end of a line or off narrow rails by a switch: the shortest of them. Null where none does.
 */
export function trackTo(
  deps: SpotDeps,
  defId: string,
  at: { x: number; y: number },
): GateLinePlan | null {
  const land = deps.builder as unknown as Builder;
  let best: GateLinePlan | null = null;
  for (const depot of land.depots()) {
    const gauge = depot.def.gauge ?? 'regular';
    if (gauge === 'maglev') continue;
    for (const gate of depot.gateTiles()) {
      const line = planGroundLine(
        land,
        lineStarts(depot, gate, deps, true),
        gauge === 'narrow' ? 'narrow' : 'branch',
        0,
        defId,
        at,
      );
      if (line && (!best || line.pieces.length < best.pieces.length)) best = line;
    }
  }
  return best;
}

/** Where narrow rails out of the gate can take a switch: every plain straight clear of gate and platforms. */
function branches(gate: { x: number; y: number }, deps: SpotDeps): LineStart[] {
  const { track } = deps.builder;
  const land = deps.builder as unknown as Builder;
  const out: LineStart[] = [];
  const held = new Set(
    land.stations.flatMap((s) => land.platformTiles(s).map((p) => p.y * track.w + p.x)),
  );
  // outward from the gate, so that the way each tile was reached is the way back to the depot
  const seen = new Set([gate.y * track.w + gate.x]);
  const queue: { x: number; y: number; back?: Dir; far: number }[] = [{ ...gate, far: 0 }];
  for (const { x, y, back, far } of queue) {
    const p = track.get(x, y);
    const plain = p?.kind === 'straight' && p.cls === 'narrow' && (p.cls2 ?? p.cls) === 'narrow';
    if (plain && back !== undefined && far >= CLEAR && !held.has(y * track.w + x))
      for (const d of [(back + 1) % 4, (back + 3) % 4] as Dir[])
        if (!track.has(x + DIR_DX[d], y + DIR_DY[d])) out.push({ x, y, d, gate, points: back });
    for (const d of DIRS) {
      const k = (y + DIR_DY[d]) * track.w + x + DIR_DX[d];
      if (seen.has(k) || !track.connected(x, y, d)) continue;
      seen.add(k);
      queue.push({ x: x + DIR_DX[d], y: y + DIR_DY[d], back: ((d + 2) % 4) as Dir, far: far + 1 });
    }
  }
  return out;
}

export interface DepotSpot {
  x: number;
  y: number;
  rot: number;
}

/** Tiles from the nearest depot a further one is looked for, and what it keeps from its rails. */
const DEPOT_FAR = 16;
const DEPOT_CLEAR = 2;
/** Free straight ground wanted before its gates: a train and the station it stands at. */
const DEPOT_RUN = 10;

const depotHeld = new WeakMap<object, { key: string; spot: DepotSpot | null }>();

/**
 * Where a further depot of this kind would stand well: near the first one, clear of its rails, with
 * straight free ground before a gate on both of its sides, else on one. Null where there is none.
 */
export function depotSpot(loop: Pick<TrainLoop, 'deps'>, defId: string): DepotSpot | null {
  const builder = loop.deps.builder as unknown as Builder;
  const { track } = builder;
  if (!track || !builder.depots) return null;
  const key = [defId, track.version, builder.stations.length, builder.buildings.size].join();
  const was = depotHeld.get(loop);
  if (was?.key === key) return was.spot;
  const from = builder.depots()[0];
  let one: DepotSpot | null = null;
  let both: DepotSpot | null = null;
  if (from) {
    const at: { x: number; y: number; d: number }[] = [];
    for (let y = from.y - DEPOT_FAR; y <= from.y + DEPOT_FAR; y++)
      for (let x = from.x - DEPOT_FAR; x <= from.x + DEPOT_FAR; x++) {
        const d = Math.max(Math.abs(x - from.x), Math.abs(y - from.y));
        if (d > DEPOT_CLEAR + 1) at.push({ x, y, d });
      }
    at.sort((a, b) => a.d - b.d);
    for (const { x, y } of at) {
      if (both) break;
      if (!clearOf(track, x, y)) continue;
      for (const rot of [0, 1]) {
        if (!placeable({ x, y }, defId, rot, { builder, fleet: loop.deps.fleet })) continue;
        const sides = openSides(builder, defId, x, y, rot);
        if (sides > 1) both ??= { x, y, rot };
        else if (sides) one ??= { x, y, rot };
      }
    }
  }
  const spot = both ?? one;
  depotHeld.set(loop, { key, spot });
  return spot;
}

function clearOf(track: Builder['track'], x: number, y: number) {
  for (let j = y - DEPOT_CLEAR; j <= y + 1 + DEPOT_CLEAR; j++)
    for (let i = x - DEPOT_CLEAR; i <= x + 1 + DEPOT_CLEAR; i++) if (track.has(i, j)) return false;
  return true;
}

/** The sides of a depot there with a gate that has a run of free ground before it. */
function openSides(builder: Builder, defId: string, x: number, y: number, rot: number): number {
  const foot = stationFootprint(defId, x, y, rot);
  const shed = { covers: (a: number, b: number) => foot.some((t) => t.x === a && t.y === b) };
  const cls = (stationDef(defId).gauge ?? 'regular') === 'narrow' ? 'narrow' : 'branch';
  const open = new Set<number>();
  for (const gate of stationGates(defId, x, y, rot)) {
    const d = outward(shed, gate);
    if (d === undefined || open.has(d)) continue;
    if (planGateLine(builder, shed, [gate], cls, DEPOT_RUN - 1)) open.add(d);
  }
  return open.size;
}
