/**
 * Where a station would give the goal's train a line: free ground beside the rails that lead out of
 * a gate with no station yet. The card sends the player there and the map marks the places.
 */
import { DIRS, DIR_DX, DIR_DY } from '../engine/iso';
import type { Builder } from './build';
import type { Fleet } from './fleet';
import { wagonDef } from '../gacha/items';
import { outward, planGateLine } from './gateLine';
import { STATION_DEFS, stationDef, stationFootprint, stationGates, type Station } from './stations';
import { sendDepot, type TrainGoal } from './trainGoal';
import type { TrainLoop } from './trainLoop';

export interface SpotDeps {
  builder: Pick<Builder, 'checkStation' | 'track'> & Partial<Pick<Builder, 'harvestFactor'>>;
  fleet: Pick<Fleet, 'freeGates' | 'reachableTiles'>;
}

/** Places named at most: enough to choose from, few enough to read on the map. */
const MOST = 6;
/** Tiles from the gate a station keeps, so that a train standing there leaves the gate clear. */
const CLEAR = 3;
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
export function stopFor(goal: TrainGoal, short: readonly string[], tier: number): string {
  const takes = new Set(goal.wagons.flatMap((id) => wagonDef(id).accepts ?? []));
  const open = STATION_DEFS.filter((d) => !d.depot && d.tier <= tier);
  const makes = (good: string) => open.find((d) => d.produces.some((p) => p.cargo === good));
  for (const good of short) {
    const def = takes.has(good) && makes(good);
    if (def) return def.id;
  }
  const farm = open.find((d) => d.id === 'farm');
  if (farm && farm.produces.some((p) => takes.has(p.cargo))) return farm.id;
  return (open.find((d) => d.produces.some((p) => takes.has(p.cargo))) ?? farm ?? open[0]).id;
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

const held = new WeakMap<object, { key: string; stop: GoalStop }>();

/** The station the goal's line wants next and the places for it, worked out again as rails change. */
export function goalStop(loop: Pick<TrainLoop, 'plan' | 'deps'>, goal: TrainGoal): GoalStop {
  const { builder, economy, fleet } = loop.deps;
  const yard = goalYard(loop, goal);
  const defId = yard ?? stopFor(goal, wantedGoods(loop, goal), economy.tier);
  const old = yard && goal.replaces !== undefined ? fleet.byId(goal.replaces) : undefined;
  const depot =
    (old && old.depotId !== null && builder.stationById(old.depotId)) || sendDepot(goal, loop.deps);
  // a yard belongs on the line of the train that is to be filled
  const side = old && fleet.gateOfOwn(old);
  const own = old && depot ? (side ? [side] : depot.gateTiles()) : undefined;
  const track = (builder as unknown as SpotDeps['builder']).track;
  const key = [
    defId,
    depot?.id,
    track?.version,
    builder.stations.length,
    own?.map((g) => `${g.x},${g.y}`),
  ].join();
  const was = held.get(loop);
  if (was?.key === key) return was.stop;
  const deps = { builder, fleet } as unknown as SpotDeps;
  const length = Math.ceil(fleet.consistLength(goal.locos, goal.wagons)) + 3;
  const spots = depot && track ? stopSpots(depot, defId, deps, length, own) : [];
  const gates = depot && !own && !spots.length ? fleet.freeGates(depot) : [];
  const stop = { defId, spots, gates };
  held.set(loop, { key, stop });
  return stop;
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
