/**
 * Where a station would give the goal's train a line: free ground beside the rails that lead out of
 * a gate with no station yet. The card sends the player there and the map marks the places.
 */
import { DIRS, DIR_DX, DIR_DY } from '../engine/iso';
import type { Builder } from './build';
import type { Fleet } from './fleet';
import { wagonDef } from '../gacha/items';
import { STATION_DEFS, type Station } from './stations';
import { sendDepot, type TrainGoal } from './trainGoal';
import type { TrainLoop } from './trainLoop';

export interface SpotDeps {
  builder: Pick<Builder, 'checkStation' | 'track'>;
  fleet: Pick<Fleet, 'freeGates' | 'reachableTiles'>;
}

/** Places named at most: enough to choose from, few enough to read on the map. */
const MOST = 6;
/** Tiles from the gate a station keeps, so that a train standing there leaves the gate clear. */
const CLEAR = 3;

/**
 * Places for a station of this kind on the depot's lines without one, those about `length` tiles
 * from the gate first; empty where there are no such rails, or no room beside them.
 */
export function stopSpots(
  depot: Station,
  defId: string,
  deps: SpotDeps,
  length = CLEAR,
): { x: number; y: number }[] {
  const { track } = deps.builder;
  const found = new Map<number, { x: number; y: number; far: number }>();
  for (const gate of deps.fleet.freeGates(depot)) {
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
  return (
    [...found.values()]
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

const held = new WeakMap<object, { key: string; stop: GoalStop }>();

/** The station the goal's line wants next and the places for it, worked out again as rails change. */
export function goalStop(loop: Pick<TrainLoop, 'plan' | 'deps'>, goal: TrainGoal): GoalStop {
  const { builder, economy, fleet } = loop.deps;
  const defId = stopFor(goal, wantedGoods(loop, goal), economy.tier);
  const depot = sendDepot(goal, loop.deps);
  const track = (builder as unknown as SpotDeps['builder']).track;
  const key = [defId, depot?.id, track?.version, builder.stations.length].join();
  const was = held.get(loop);
  if (was?.key === key) return was.stop;
  const deps = { builder, fleet } as unknown as SpotDeps;
  const length = Math.ceil(fleet.consistLength(goal.locos, goal.wagons)) + 3;
  const spots = depot && track ? stopSpots(depot, defId, deps, length) : [];
  const gates = depot && !spots.length ? fleet.freeGates(depot) : [];
  const stop = { defId, spots, gates };
  held.set(loop, { key, stop });
  return stop;
}
