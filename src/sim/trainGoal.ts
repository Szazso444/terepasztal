/**
 * The train the player is putting together. It may hold vehicles not owned yet, and is then the
 * player's goal: `goalPlan` says what is owned, what has to be built, what that costs and what
 * stands in the way, and `buildGoal` builds it. Everything here is typed data, no text; the goal
 * itself is kept on `Crafting` (`goal`, `saved`) and travels in the save's `crafting` block.
 */
import { gateToUse } from './stopSpots';
import type { Cost, Gauge } from '../data/content';
import { BASIC_WAGONS, craftTier, lineOpen, type Crafting } from '../gacha/crafting';
import type { Inventory } from '../gacha/inventory';
import { itemDef, itemKind, locoDef, wagonDef, type Item } from '../gacha/items';
import { lineAge } from '../world/track';
import { CLASS_LINE, classOf, consistAccess, consistGauge } from './compat';
import type { Builder } from './build';
import type { Economy } from './economy';
import { Fleet, MAX_LOCOS, MAX_WAGONS } from './fleet';
import { stationDef, type Station } from './stations';
import { rules } from './rules';
import { scaleCost, type StoreRegistry } from './stores';
import type { TradeDesk } from './trade';
import { consistPhysics, defaultLocoMode, type Train } from './trains';

export interface TrainGoal {
  /** model ids, one entry per vehicle, in consist order */
  locos: string[];
  wagons: string[];
  /** the depot it is meant to roll out of; null picks by gauge (`Fleet.depotFor`) */
  depotId: number | null;
  name?: string;
  /**
   * The id of a running train this one takes the place of: its vehicles count as available, only
   * what is new is built, and it goes out on that train's stops. Ignored once that train is gone.
   */
  replaces?: number;
  /**
   * Stations of this kind the player has to have first, so that the train finds its load; a depot,
   * where every line there is has its trains: the train goes out from the newest one.
   */
  yard?: { defId: string; count: number };
}

/**
 * What the train loop reads of a game; `Game` and `simWorld` both satisfy it. Each function of the
 * loop names the part it needs.
 */
export interface LoopDeps {
  builder: Pick<
    Builder,
    | 'stations'
    | 'buildings'
    | 'depotsOf'
    | 'stationById'
    | 'platformTiles'
    | 'kindCount'
    | 'depotsAllowed'
  >;
  fleet: Pick<
    Fleet,
    | 'trains'
    | 'byId'
    | 'depotFor'
    | 'depotClasses'
    | 'modelDeployReason'
    | 'autoSchedule'
    | 'stationsServedBy'
    | 'lines'
    | 'freeGates'
    | 'runShort'
    | 'tankCoal'
    | 'consistLength'
    | 'previewModels'
    | 'without'
    | 'jamsFrom'
    | 'passingLength'
    | 'crowds'
    | 'lineMates'
    | 'trainsFrom'
    | 'gateOfOwn'
    | 'waitsForGate'
    | 'tailRoom'
  >;
  inventory: Inventory;
  crafting: Crafting;
  economy: Pick<Economy, 'tier' | 'money' | 'canAfford'>;
  stores: Pick<StoreRegistry, 'selected' | 'worksStore' | 'dockOf'>;
  trade: Pick<TradeDesk, 'spotQuote'>;
}

export type GoalDeps = Pick<
  LoopDeps,
  'trade' | 'builder' | 'fleet' | 'inventory' | 'crafting' | 'economy' | 'stores'
>;

export type Blocker =
  /** the model has no recipe (or is retired): it cannot be built */
  | { kind: 'recipe'; defId: string }
  /** age `tier` has to begin first: the recipe's, or that of the line the model runs on */
  | { kind: 'age'; defId: string; tier: number }
  /** no depot of the consist's gauge */
  | { kind: 'depot'; gauge: Gauge }
  /** the depot has no gate track the whole consist may use */
  | { kind: 'gate'; depotId: number }
  /** no gate of the depot has the run this consist needs, in tiles */
  | { kind: 'room'; depotId: number; tiles: number; gate?: { x: number; y: number } }
  /** no station on the rails out of the depot: a train would have nowhere to go */
  /** `own`: the depot's lines are all taken and the next train needs one of its own */
  | { kind: 'stop'; depotId: number; own?: boolean }
  /** the longer train needs one more of this station on its line to be filled */
  | { kind: 'yard'; depotId: number; defId: string }
  /** vehicles of two gauges */
  | { kind: 'mixed' }
  /** the wagons alone weigh more than the engines haul, tonnes */
  | { kind: 'heavy'; weight: number; haul: number };

export interface GoalRow {
  /** resource id */
  id: string;
  have: number;
  need: number;
  short: number;
}

export interface GoalPlan {
  /** free copies the goal takes, highest level first */
  useUids: { locos: number[]; wagons: number[] };
  /** model ids still to be built, one entry per vehicle */
  toBuild: string[];
  /** the sum of what `toBuild` costs */
  cost: Cost;
  /** what is short first, the biggest relative gap first */
  rows: GoalRow[];
  /** models to build that have no recipe, each once */
  unlearned: string[];
  blockers: Blocker[];
  /** the goal holds a vehicle, nothing is unlearned or blocked, and the materials are there */
  ready: boolean;
  /** the train it takes the place of; absent when the goal names none that still runs */
  replaces?: number;
}

export interface BuildResult {
  /** uids for `Fleet.create`; a failed vehicle is missing from them */
  locos: number[];
  wagons: number[];
  /** model ids built now */
  built: string[];
  /** model ids whose build failed */
  failed: string[];
  /** what the failed builds gave back */
  refund: Cost;
}

export function emptyGoal(depotId: number | null = null): TrainGoal {
  return { locos: [], wagons: [], depotId };
}

/** A goal like an existing train. */
export function goalOf(train: Pick<Train, 'locos' | 'wagons' | 'depotId' | 'name'>): TrainGoal {
  return {
    locos: train.locos.map((l) => l.def.id),
    wagons: train.wagons.map((w) => w.def.id),
    depotId: train.depotId,
    name: train.name,
  };
}

/** The goal with one more of a model; the same goal when the consist has no room for it. */
export function addToGoal(goal: TrainGoal, defId: string): TrainGoal {
  const key = itemKind(defId) === 'loco' ? 'locos' : 'wagons';
  const max = key === 'locos' ? MAX_LOCOS : MAX_WAGONS;
  if (goal[key].length >= max) return goal;
  return { ...goal, [key]: [...goal[key], defId] };
}

/** The goal with the last of a model taken out; the same goal when it holds none. */
export function removeFromGoal(goal: TrainGoal, defId: string): TrainGoal {
  const key = itemKind(defId) === 'loco' ? 'locos' : 'wagons';
  const at = goal[key].lastIndexOf(defId);
  if (at < 0) return goal;
  return { ...goal, [key]: goal[key].filter((_, i) => i !== at) };
}

/**
 * The running train a goal takes the place of: undefined when it names none, that train is gone, or
 * the goal is of another gauge (it is then an ordinary goal).
 */
export function replacedTrain(goal: TrainGoal, deps: Pick<GoalDeps, 'fleet'>): Train | undefined {
  if (goal.replaces === undefined) return undefined;
  const old = deps.fleet.byId(goal.replaces);
  if (!old) return undefined;
  const models = [...goal.locos, ...goal.wagons].map(itemDef);
  const gauge = consistGauge(models);
  if (gauge && gauge !== consistGauge(old.locos.map((l) => l.def))) return undefined;
  return old;
}

/** Whether a depot's gate track takes every vehicle of the consist. */
function usable(depot: Station, models: readonly string[], fleet: GoalDeps['fleet']) {
  const { classes } = consistAccess(models.map(itemDef));
  return [...fleet.depotClasses(depot)].some((c) => classes.has(c));
}

/** The best line out of a depot that the whole consist may use; undefined with none. */
export function lineFor(depot: Station, models: readonly string[], fleet: GoalDeps['fleet']) {
  return fleet.lines(depot, consistAccess(models.map(itemDef)).classes)[0];
}

/**
 * How good a depot's best line is for one more train: 0 nowhere to go, 1 a train there would be
 * jammed on it, 2 clear but its gate is taken, 3 free, 4 free with goods waiting.
 */
function depotRank(depot: Station, models: readonly string[], fleet: GoalDeps['fleet']): number {
  const line = lineFor(depot, models, fleet);
  if (!line) return 0;
  if (line.jams) return 1;
  if (!line.free) return 2;
  return line.waiting >= 1 ? 4 : 3;
}

/** The usable depot of the list whose line is best; the first of equals. Null with none. */
function bestDepot(
  depots: readonly Station[],
  models: readonly string[],
  fleet: GoalDeps['fleet'],
): { depot: Station; rank: number } | null {
  let best: { depot: Station; rank: number } | null = null;
  const open = depots.filter((d) => usable(d, models, fleet));
  for (const depot of open) {
    // with one to choose from there is nothing to rank
    const rank = open.length > 1 ? depotRank(depot, models, fleet) : 0;
    if (!best || rank > best.rank) best = { depot, rank };
  }
  return best;
}

/**
 * The depot a goal rolls out of: the one it names when that is of its gauge, else the one of the
 * gauge with usable track whose line suits a new train best (`depotRank`), else the first of the
 * gauge. Null with none, or with two gauges.
 */
export function goalDepot(goal: TrainGoal, deps: Pick<GoalDeps, 'fleet' | 'builder'>) {
  // a replacement leaves from the shed of the train it replaces
  const home = replacedTrain(goal, deps)?.depotId;
  const shed = home === undefined || home === null ? undefined : deps.builder.stationById(home);
  if (shed?.def.depot) return shed;
  const models = [...goal.locos, ...goal.wagons];
  const gauge = consistGauge(models.map(itemDef));
  if (gauge === 'mixed') return null;
  if (goal.yard && stationDef(goal.yard.defId).depot) {
    const kind = deps.builder.stations.filter((s) => s.def.id === goal.yard!.defId);
    return kind.length < goal.yard.count
      ? null
      : (kind.reduce((a, s) => (s.id > a.id ? s : a)) ?? null);
  }
  const found = deps.fleet.depotFor(gauge, goal.depotId);
  if (typeof found === 'string') return null;
  if (found.id === goal.depotId) return found;
  const depots = deps.builder.depotsOf(found.def.gauge ?? 'regular');
  return bestDepot(depots, models, deps.fleet)?.depot ?? found;
}

/**
 * Whether every line out of the depot already has its train, with no passing place, while a gate of
 * the depot leads nowhere yet: the next train needs a station out of that gate, and a train sent
 * without it would only block the others. With no gate left the game warns at Dispatch instead.
 */
function needsOwnLine(depot: Station, deps: Pick<GoalDeps, 'fleet' | 'builder'>): boolean {
  const lines = deps.fleet.lines(depot);
  if (!lines.length || !lines.every((l) => l.jams)) return false;
  // another depot of the gauge may be clear: the train is sent from there
  const other = sendDepot({ locos: [], wagons: [], depotId: depot.id }, deps);
  if (other && other !== depot) return false;
  return deps.fleet.freeGates(depot).length > 0;
}

/**
 * Where a goal is really sent from: `goalDepot`, unless the train would have nowhere to go there
 * or be jammed on the line and another depot of the gauge is clear of both.
 */
export function sendDepot(goal: TrainGoal, deps: Pick<GoalDeps, 'fleet' | 'builder'>) {
  const depot = goalDepot(goal, deps);
  const models = [...goal.locos, ...goal.wagons];
  if (replacedTrain(goal, deps) || (goal.yard && !goal.replaces)) return depot;
  if (!depot || depotRank(depot, models, deps.fleet) > 1) return depot;
  const others = deps.builder.depotsOf(depot.def.gauge ?? 'regular').filter((d) => d !== depot);
  const clear = bestDepot(others, models, deps.fleet);
  return clear && depotRank(clear.depot, models, deps.fleet) > 1 ? clear.depot : depot;
}

/**
 * A basic wagon while no standard depot stands: its recipe comes with the first one
 * (`Crafting.learnBasics`), so it is not one to draw.
 */
export function comesWithDepot(defId: string, deps: Pick<GoalDeps, 'builder'>): boolean {
  return (
    (BASIC_WAGONS as readonly string[]).includes(defId) && !deps.builder.depotsOf('regular').length
  );
}

/** What one more station of a kind costs on plain ground. */
export function stationPrice(defId: string, builder: Pick<Builder, 'kindCount'>): Cost {
  const mul = rules.buildCostMul * (1 + rules.repeatCostStep * builder.kindCount(defId));
  return scaleCost(stationDef(defId).cost, mul);
}

export function goalPlan(goal: TrainGoal, deps: GoalDeps): GoalPlan {
  const { inventory, crafting, stores, economy } = deps;
  const taken = new Set<number>();
  const toBuild: string[] = [];
  const old = replacedTrain(goal, deps);
  const take = (defId: string): number | null => {
    let best: Item | null = null;
    for (const i of inventory.items)
      if (i.defId === defId && !taken.has(i.uid) && (i.assigned === null || i.assigned === old?.id))
        // of equal levels the one already in the train
        if (!best || i.level > best.level || (i.level === best.level && i.assigned !== null))
          best = i;
    if (!best) {
      toBuild.push(defId);
      return null;
    }
    taken.add(best.uid);
    return best.uid;
  };
  const uids = (list: string[]) => list.map(take).filter((u): u is number => u !== null);
  const useUids = { locos: uids(goal.locos), wagons: uids(goal.wagons) };

  const cost: Cost = {};
  for (const id of toBuild)
    for (const [k, v] of Object.entries(crafting.instanceCost(id))) cost[k] = (cost[k] ?? 0) + v;
  // the yard it asks for is part of its price until it stands
  const yard = goal.yard && deps.builder.kindCount(goal.yard.defId) < goal.yard.count;
  const yardCost = yard ? stationPrice(goal.yard!.defId, deps.builder) : {};
  for (const [k, v] of Object.entries(yardCost)) cost[k] = (cost[k] ?? 0) + v;
  const store = stores.selected;
  const rows: GoalRow[] = Object.entries(cost)
    .map(([id, need]) => {
      const have = store?.get(id) ?? 0;
      return { id, have, need, short: Math.max(0, need - have) };
    })
    .sort((a, b) => b.short / b.need - a.short / a.need || b.short - a.short);

  const models = [...goal.locos, ...goal.wagons];
  const unique = [...new Set(models)];
  const unlearned = [...new Set(toBuild)].filter(
    (id) => (!crafting.knows(id) && !comesWithDepot(id, deps)) || !!itemDef(id).retired,
  );
  const blockers: Blocker[] = [];
  const gauge = consistGauge(models.map(itemDef));
  let runs = false;
  if (gauge === 'mixed') blockers.push({ kind: 'mixed' });
  else if (gauge) {
    const depot = goalDepot(goal, deps);
    if (!depot) blockers.push({ kind: 'depot', gauge });
    else if (!usable(depot, models, deps.fleet)) blockers.push({ kind: 'gate', depotId: depot.id });
    else {
      runs = true;
      const tiles = deps.fleet.runShort(goal.locos, goal.wagons, depot, old);
      if (tiles !== null) {
        const side = old && deps.fleet.gateOfOwn(old);
        const gate = side ? { gate: { x: side.x, y: side.y } } : {};
        blockers.push({ kind: 'room', depotId: depot.id, tiles, ...gate });
      }
      // its material is gathered first, like the train's own
      if (yard && Object.entries(yardCost).every(([k, v]) => (store?.get(k) ?? 0) >= v))
        blockers.push({ kind: 'yard', depotId: depot.id, defId: goal.yard!.defId });
      // a replacement has the old train's place on its line
      if (old) runs = true;
      else if (!lineFor(depot, models, deps.fleet))
        blockers.push({ kind: 'stop', depotId: depot.id });
      else if (
        needsOwnLine(depot, deps) &&
        // with no ground such a line could reach, a passing loop is the way (`TrainLoop.passingLoop`)
        (!goal.locos.length ||
          gateToUse(
            depot,
            Math.ceil(deps.fleet.consistLength(goal.locos, goal.wagons)),
            goal,
            deps,
          ))
      )
        blockers.push({ kind: 'stop', depotId: depot.id, own: true });
    }
  }
  for (const defId of unlearned) blockers.push({ kind: 'recipe', defId });
  for (const defId of unique) {
    let tier = 0;
    if (toBuild.includes(defId) && !crafting.ageOpen(craftTier(defId))) tier = craftTier(defId);
    // a line still locked matters only while no track takes the consist
    if (!runs && !lineOpen(defId, economy.tier))
      tier = Math.max(tier, lineAge(CLASS_LINE[classOf(itemDef(defId))]));
    if (tier > economy.tier) blockers.push({ kind: 'age', defId, tier });
  }
  // the empty weight alone, as `Fleet.create` asks it; vehicles still to be built are level 1
  if (goal.locos.length && goal.wagons.length) {
    const owned = useUids.locos.map((u) => inventory.byUid(u)!);
    const engines = goal.locos.map((id) => {
      const at = owned.findIndex((i) => i.defId === id);
      const item = at >= 0 ? owned.splice(at, 1)[0] : null;
      return { def: locoDef(id), level: item?.level ?? 1 };
    });
    const { haul } = consistPhysics(
      engines.map((e, i) => ({
        ...e,
        mode: defaultLocoMode(i, e.def, engines[0].def),
        engaged: true,
      })),
      [],
    );
    const weight = goal.wagons.reduce((a, id) => a + wagonDef(id).weight, 0);
    if (weight > haul) blockers.push({ kind: 'heavy', weight, haul });
  }
  const paid = (!toBuild.length && !yard) || !!store?.canAfford(cost);
  return {
    useUids,
    toBuild,
    cost,
    rows,
    unlearned,
    blockers,
    ready: models.length > 0 && !unlearned.length && !blockers.length && !yard && paid,
    ...(old ? { replaces: old.id } : {}),
  };
}

/**
 * Build everything the goal lacks, from the selected store: null, taking nothing, unless the plan
 * is `ready` (so the materials are paid all or nothing). Each build keeps its chance of failing,
 * and a failed one's share comes back to the store (`Crafting.craft`).
 */
export function buildGoal(goal: TrainGoal, deps: GoalDeps, now: number): BuildResult | null {
  const plan = goalPlan(goal, deps);
  if (!plan.ready) return null;
  const out: BuildResult = {
    locos: [...plan.useUids.locos],
    wagons: [...plan.useUids.wagons],
    built: [],
    failed: [],
    refund: {},
  };
  for (const defId of plan.toBuild) {
    const res = deps.crafting.craft(defId, deps.stores.selected!, now);
    if (!res) continue;
    if (res.ok) {
      (res.item.kind === 'loco' ? out.locos : out.wagons).push(res.item.uid);
      out.built.push(defId);
    } else {
      out.failed.push(defId);
      for (const [k, v] of Object.entries(res.refund)) out.refund[k] = (out.refund[k] ?? 0) + v;
    }
  }
  return out;
}
