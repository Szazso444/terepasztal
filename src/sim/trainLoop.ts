/**
 * The desk of the train loop: the one place the screens set the goal, build it and send it out
 * through, and hear of what happened. It holds no state of its own but the listeners and the trains
 * being followed for their first reward; the goal and the counters live on `Crafting`, so a rebuilt
 * interface (a language switch) finds everything as it was.
 */
import type { Cost } from '../data/content';
import type { Builder } from './build';
import { buildingDef, buildingRecipe, type Building } from './buildings';
import type { Fleet } from './fleet';
import { fittingLoop, layPassingLoop, type LoopPlan, type LoopReason } from './passingLoop';
import {
  DRY_SHARE,
  carrierFor,
  fuelTrouble,
  supplyAdvice,
  type Fix,
  type FuelTrouble,
  type SupplyAdvice,
  type SupplyDeps,
} from './supplyAdvice';
import {
  buildGoal,
  goalPlan,
  lineFor,
  replacedTrain,
  sendDepot,
  type GoalPlan,
  type LoopDeps,
  type TrainGoal,
  stationPrice,
} from './trainGoal';
import { goalStop, wantsStop } from './stopSpots';
import { rules } from './rules';
import { scaleCost } from './stores';
import { broughtPerDay, TrainRewards, type Replaced, type TrainReward } from './trainReward';
import { quickStops } from './autoStops';
import { gameMode } from './gameMode';
import { consistGauge } from './compat';
import { planGateLine, type GateLinePlan } from './gateLine';
import { itemDef } from '../gacha/items';
import { FIRST_COAL } from './suggestTrain';
import {
  cartShare,
  coalToFire,
  defaultStop,
  type RouteMode,
  type StopPlan,
  type Train,
} from './trains';

export { FIRST_ROUND_DWELL, quickStops } from './autoStops';

/** How a goal is sent out; the automatic route when nothing is said. */
export interface SendOptions {
  stops?: StopPlan[];
  mode?: RouteMode;
  name?: string;
  /** the player chose the depot on screen: it is not traded for a clearer one */
  keepDepot?: boolean;
}

export type SendResult =
  /**
   * It rolled out; `built` is what was made for it now, `replaced` the train whose place it took
   */
  | { kind: 'sent'; train: Train; built: string[]; replaced?: { id: number; name: string } }
  /** built, but some of it failed: what came out stands free in the shed and the goal stays */
  | { kind: 'failed'; built: string[]; failed: string[]; refund: Record<string, number> }
  /** nothing was built: the goal is not ready (`goalPlan` says why) */
  | { kind: 'notReady' }
  /** the game's own words for why it cannot roll out; `built` stands free in the shed */
  | { kind: 'refused'; reason: string; built: string[] };

/** What happens in the loop, for the screens; every field is optional and set by its owner. */
export interface LoopEvents {
  /** the goal was set, changed or cleared */
  goal?: (goal: TrainGoal | null) => void;
  /** vehicles were built for a goal, just before the train rolls out */
  built?: (models: string[]) => void;
  /** a train of the loop rolled out */
  sent?: (train: Train, built: string[]) => void;
  /** the first standard depot brought recipes with it */
  learned?: (models: string[]) => void;
  /** a train's first round brought something */
  reward?: (reward: TrainReward) => void;
}

type SendingFleet = LoopDeps['fleet'] &
  Pick<
    Fleet,
    | 'create'
    | 'previewModels'
    | 'dispatchCheck'
    | 'swap'
    | 'without'
    | 'jamsFrom'
    | 'depotClasses'
    | 'emergencyRefuel'
    | 'grid'
  >;
export type DeskDeps = Omit<LoopDeps, 'fleet' | 'builder'> &
  SupplyDeps & {
    fleet: SendingFleet & Pick<Fleet, 'consistLength' | 'reachableTiles' | 'occupied' | 'autoStop'>;
    builder: LoopDeps['builder'] &
      Pick<Builder, 'track' | 'checkLine' | 'placeLine' | 'buildingAt' | 'decorAt'>;
  };

/** The passing loop a goal's line would take, or why there is none. */
export type LoopOffer =
  { cost: Cost; at: { x: number; y: number }; affordable: boolean } | { reason: LoopReason };

/** The old train's name; one that is only its engine and a number names the new engine. */
function renamed(old: Train, loco: string): string {
  const was = `${old.locos[0]?.def.name} `;
  const rest = old.name.slice(was.length);
  return old.name.startsWith(was) && /^\d+$/.test(rest)
    ? `${itemDef(loco).name} ${rest}`
    : old.name;
}

export class TrainLoop {
  private readonly listeners = new Set<LoopEvents>();
  private readonly rewards: TrainRewards;

  constructor(
    readonly deps: DeskDeps,
    readonly now: () => number,
  ) {
    this.rewards = new TrainRewards(deps.fleet);
  }

  /** Hear of the loop's events; the answer takes the listener off again. */
  listen(events: LoopEvents): () => void {
    this.listeners.add(events);
    return () => this.listeners.delete(events);
  }

  get goal(): TrainGoal | null {
    return this.deps.crafting.goal;
  }
  setGoal(goal: TrainGoal | null) {
    const held = goal && goal.locos.length + goal.wagons.length > 0 ? goal : null;
    this.deps.crafting.goal = held;
    for (const l of this.listeners) l.goal?.(held);
  }
  plan(goal: TrainGoal) {
    return goalPlan(goal, this.deps);
  }
  advice(good: string, need: number): SupplyAdvice {
    return supplyAdvice(good, need, this.deps);
  }

  /** A train standing dry, or coal running out, and what helps; null when neither. */
  fuelTrouble(): FuelTrouble | null {
    return fuelTrouble(this.deps);
  }

  /** Fill the dry trains from store. The ids of those filled. */
  refuel(): number[] {
    return this.deps.fleet.trains
      .filter((t) => t.state === 'noFuel')
      .filter((t) => {
        const { fleet, stores } = this.deps;
        if (Object.keys(fleet.emergencyRefuel(t)).length > 0) return true;
        // the depot by it has none: carts come from the store the player builds from
        const store = stores.selected;
        if (!store) return false;
        // one that stands for water alone needs no coal to be there (`fuelTrouble` says which it is)
        const coal = t.coal < 1 ? 2 * t.coalCap * Math.min(cartShare(), DRY_SHARE) : 0;
        if (coalToFire(store, 2 * t.oilCap) < coal) return false;
        return Object.keys(t.fillUp(store, fleet.grid, { fuel: true, water: true }, 2)).length > 0;
      })
      .map((t) => t.id);
  }

  /**
   * Give a train already out the stop at `place`, for the goods that wait there. The train, or
   * null when none of them carries what waits or can get there.
   */
  serve(place: { id: number }): Train | null {
    const station = this.deps.builder.stationById(place.id);
    if (!station) return null;
    const goods = station
      .availableCargo()
      .filter((c) => station.stored(c) >= 1)
      .sort((a, b) => station.stored(b) - station.stored(a));
    for (const good of goods) {
      const train = carrierFor(station, good, this.deps);
      if (!train) continue;
      train.schedule = [...train.schedule, ...quickStops([this.deps.fleet.autoStop(station)])];
      return train;
    }
    return null;
  }

  private depotOf(goal: TrainGoal, how: SendOptions) {
    return how.keepDepot || how.stops?.length
      ? (this.deps.builder.stationById(goal.depotId ?? -1) ?? sendDepot(goal, this.deps))
      : sendDepot(goal, this.deps);
  }

  /**
   * Whether this goal, sent out now, would share its line with a train already out and no passing
   * place between them. False while it has no depot, gate or line to be sent on.
   */
  jams(goal: TrainGoal): boolean {
    // a replacement takes a place on the line: it holds as many trains as it did
    if (!this.deps.fleet.trains.length || replacedTrain(goal, this.deps)) return false;
    const gate = this.gateOf(goal);
    return (
      !!gate &&
      this.deps.fleet.jamsFrom(gate, this.deps.fleet.consistLength(goal.locos, goal.wagons))
    );
  }

  /** The gate the goal would roll out of, else that of the line it would take. */
  private gateOf(goal: TrainGoal) {
    const depot = sendDepot(goal, this.deps);
    if (!depot) return null;
    const out = this.deps.fleet.previewModels(goal.locos, goal.wagons, [], depot.id, 'schedule');
    return out.gate ?? lineFor(depot, [...goal.locos, ...goal.wagons], this.deps.fleet)?.gate;
  }

  /** A siding long enough for the goal's train and those out, on the line it would take. */
  private loopPlan(goal: TrainGoal): LoopPlan | { reason: LoopReason } {
    const { fleet } = this.deps;
    const depot = sendDepot(goal, this.deps);
    const gate = depot && this.gateOf(goal);
    // the trains of this line only: one of another line never has to fit
    const { w } = this.deps.builder.track;
    const reach = gate && fleet.reachableTiles([gate.y * w + gate.x]);
    const longest = Math.max(
      fleet.consistLength(goal.locos, goal.wagons),
      ...fleet.trains
        .filter((t) => !t.headTile || !reach || reach.has(t.headTile.y * w + t.headTile.x))
        .map((t) => t.length),
    );
    return fittingLoop(this.deps, gate ? { gate } : null, longest);
  }

  /** What laying a passing loop for this goal would take; asked when `jams(goal)` says so. */
  passingLoop(goal: TrainGoal): LoopOffer {
    const plan = this.loopPlan(goal);
    if ('reason' in plan) return plan;
    const affordable = this.deps.builder.checkLine(plan.pieces).ok;
    return { cost: plan.cost, at: plan.at, affordable };
  }

  /**
   * Lay it. The answer is the offer it was laid from; `affordable` false means nothing was laid.
   * Wrap the call in `Commands.act` for the player to be able to undo it.
   */
  layLoop(goal: TrainGoal): LoopOffer {
    const plan = this.loopPlan(goal);
    if ('reason' in plan) return plan;
    return { cost: plan.cost, at: plan.at, affordable: layPassingLoop(this.deps, plan) };
  }

  /** The replacement can roll out as soon as another train has cleared the gate. */
  waitsForGate(goal: TrainGoal): boolean {
    const old = replacedTrain(goal, this.deps);
    return !!old && this.deps.fleet.waitsForGate(old, goal.locos, goal.wagons);
  }

  /** The track out of a free gate this goal would run on; null where it needs none or none fits. */
  gateLine(goal: TrainGoal): GateLinePlan | null {
    const depot = sendDepot(goal, this.deps);
    if (!depot) return null;
    const models = [...goal.locos, ...goal.wagons].map(itemDef);
    const gauge = consistGauge(models);
    if (!gauge || gauge === 'mixed' || gauge === 'maglev') return null;
    const { fleet, builder } = this.deps;
    const length = fleet.consistLength(goal.locos, goal.wagons);
    const cls = gauge === 'narrow' ? 'narrow' : 'branch';
    // a longer train in an old one's place: the rails of its own gate run on
    const { blockers } = this.plan(goal);
    const room = blockers.find((b) => b.kind === 'room');
    // rails that pass good ground for the station it needs come before a plain straight
    if (!room && wantsStop(this, goal)) {
      const line = goalStop(this, goal).line;
      if (line) return line;
    }
    if (!room && blockers.some((b) => b.kind === 'yard')) return null;
    const gates =
      room?.kind === 'room'
        ? room.gate
          ? [room.gate]
          : depot.gateTiles()
        : fleet.freeGates(depot);
    return planGateLine(builder, depot, gates, cls, length);
  }

  /** Lay it, and pay for it; wrap the call in `Commands.act` for the player to be able to undo it. */
  layGateLine(goal: TrainGoal): GateLinePlan | null {
    const plan = this.gateLine(goal);
    return plan && this.deps.builder.placeLine(plan.pieces) ? plan : null;
  }

  /**
   * Build what the goal lacks and send it out. The gate is asked first, so a blocked gate or a line
   * with nowhere to go costs no material. The goal that was reached is cleared.
   */
  buildAndSend(goal: TrainGoal, how: SendOptions = {}): SendResult {
    const plan = this.plan(goal);
    if (!plan.ready || !goal.locos.length) return { kind: 'notReady' };
    const { fleet, crafting } = this.deps;
    const old = replacedTrain(goal, this.deps);
    if (old) return this.replace(goal, old, how);
    const depot = this.depotOf(goal, how);
    const stops = how.stops ?? [];
    const mode = how.mode ?? 'schedule';
    const gate = fleet.previewModels(
      goal.locos,
      goal.wagons,
      stops,
      depot?.id ?? goal.depotId,
      mode,
    );
    if (gate.reason !== null) return { kind: 'refused', reason: gate.reason, built: [] };
    const made = buildGoal(goal, this.deps, this.now());
    if (!made) return { kind: 'notReady' };
    if (made.failed.length)
      return { kind: 'failed', built: made.built, failed: made.failed, refund: made.refund };
    const train = fleet.create(
      made.locos,
      made.wagons,
      stops,
      how.name ?? goal.name,
      mode,
      depot?.id ?? goal.depotId,
    );
    if (typeof train === 'string') return { kind: 'refused', reason: train, built: made.built };
    if (made.built.length) for (const l of this.listeners) l.built?.(made.built);
    if (crafting.goal && sameGoal(crafting.goal, goal)) this.setGoal(null);
    this.firstTanks(train);
    this.sentOut(train, made.built, !how.stops?.length);
    return { kind: 'sent', train, built: made.built };
  }

  /**
   * A new train leaves with its tanks filled from the store it was built from, where its own depot
   * has nothing to fill them with: on Hard a further depot starts empty.
   */
  private firstTanks(train: Train) {
    const { stores, fleet } = this.deps;
    if (gameMode() !== 'hard' || !stores.selected) return;
    train.fillUp(stores.selected, fleet.grid, { fuel: true, water: true });
  }

  /**
   * Build what is new and put the goal's train in the old one's place: its stops, mode, name and
   * colour, from its depot. The old train is recalled only once the new one is sure to roll out, so
   * a refusal costs nothing and leaves it running; what the new one does not take stands free in the
   * shed, and the tanks go over.
   */
  private replace(goal: TrainGoal, old: Train, how: SendOptions): SendResult {
    const { fleet, crafting, builder } = this.deps;
    const home = builder.stationById(old.depotId ?? -1) ?? sendDepot(goal, this.deps);
    const depotId = home?.id ?? goal.depotId;
    let own = old.program.map((s) => ({ ...s }));
    const added = (how.stops ?? []).filter((s) => !own.some((o) => o.stationId === s.stationId));
    let stops = [...own, ...added];
    const mode = how.mode ?? old.mode;
    const reason = fleet.without(old, () => {
      const ask = (route: StopPlan[]) =>
        fleet.previewModels(goal.locos, goal.wagons, route, depotId, mode).reason;
      // nobody chose the stops of an automatic route: one out of reach is left out. Every stop the
      // player chose has to be within the new train's reach
      if (old.autoRoute && depotId !== null) {
        const within = own.filter(
          (s) =>
            s.stationId === depotId ||
            ask([defaultStop(s.stationId), defaultStop(depotId)]) === null,
        );
        if (within.some((s) => s.stationId !== depotId)) {
          own = within;
          stops = [...own, ...added];
          return ask(stops);
        }
      }
      for (const s of own) {
        if (s.stationId === depotId || depotId === null) continue;
        const why = ask([defaultStop(s.stationId), defaultStop(depotId)]);
        if (why !== null) return why;
      }
      return ask(stops);
    });
    if (reason !== null) return { kind: 'refused', reason, built: [] };
    const made = buildGoal(goal, this.deps, this.now());
    if (!made) return { kind: 'notReady' };
    if (made.failed.length)
      return { kind: 'failed', built: made.built, failed: made.failed, refund: made.refund };
    const check = fleet.without(old, () =>
      fleet.dispatchCheck(made.locos, made.wagons, stops, depotId, mode),
    );
    if (check.reason !== null) return { kind: 'refused', reason: check.reason, built: made.built };
    const name = how.name ?? renamed(old, goal.locos[0]);
    const gone = { id: old.id, name: old.name };
    const before: Replaced = { name: old.name, perDay: broughtPerDay(old, this.now()) };
    const { colour, autoRoute } = old;
    const train = fleet.swap(old, () =>
      fleet.create(made.locos, made.wagons, stops, name, mode, depotId),
    );
    if (typeof train === 'string') return { kind: 'refused', reason: train, built: made.built };
    train.colour = colour;
    train.autoRoute = autoRoute && mode === 'schedule';
    if (made.built.length) for (const l of this.listeners) l.built?.(made.built);
    if (crafting.goal && sameGoal(crafting.goal, goal)) this.setGoal(null);
    this.sentOut(train, made.built, false, before);
    return { kind: 'sent', train, built: made.built, replaced: gone };
  }

  /**
   * A train went out, also one the depot sent by itself: it is followed for its first reward.
   * `auto`: the game chose its route, so its stops get the short waits (`quickStops`).
   */
  sentOut(train: Train, built: string[] = [], auto = false, replaced?: Replaced) {
    if (auto && train.mode === 'schedule') train.schedule = quickStops(train.schedule);
    this.rewards.watch(train, this.now(), replaced);
    for (const l of this.listeners) l.sent?.(train, built);
  }

  /**
   * Whether a works leaves its input to the goal for now: it draws on the store the player builds
   * from, and what it would take the goal needs more than what it makes. Coal for the fleet counts
   * as needed too, so a kiln goes on while the trains have next to none.
   */
  keepsBack(b: Building, store: { key: string; get(id: string): number }): boolean {
    const goal = this.goal;
    if (store.key !== this.deps.stores.selected?.key) return false;
    const fuel = this.fuelCost();
    if (!goal && !fuel) return false;
    const cost: Record<string, number> = { ...(goal ? this.goalCost(goal).cost : {}) };
    for (const [id, n] of Object.entries(fuel ?? {})) cost[id] = Math.max(cost[id] ?? 0, n);
    const { in: inputs, out } = buildingRecipe(b);
    // the share that is there of what is needed, 1 when nothing of it is
    const there = (id: string, less = 0) => {
      const need = Math.max(cost[id] ?? 0, id === 'coal' ? FIRST_COAL : 0);
      return need > 0 ? Math.min(1, (store.get(id) - less) / need) : 1;
    };
    const made = Math.min(1, ...Object.keys(out).map((id) => there(id)));
    return Object.entries(inputs).some(([id, n]) => {
      const left = there(id, n);
      return (cost[id] ?? 0) > 0 && left < 1 && left <= made;
    });
  }

  private wayOf: { at: string; goal: TrainGoal; rows: GoalPlan['rows'] } | null = null;
  /**
   * The rows of the goal's material with what its way takes on top: the track out of its gate and
   * the station at the end, so that neither eats what was gathered for the train.
   */
  allRows(goal: TrainGoal): GoalPlan['rows'] {
    const plan = this.plan(goal);
    if (!plan.blockers.length) return plan.rows;
    const { track, stations } = this.deps.builder;
    // also while the clock stands: what is laid, built or bought shows at once
    const at = JSON.stringify([track.version, stations.length, plan.rows, plan.blockers]);
    if (this.wayOf?.at === at && this.wayOf.goal === goal) return this.wayOf.rows;
    const extra: Record<string, number> = {};
    const add = (cost: Record<string, number>) => {
      for (const [k, v] of Object.entries(cost)) extra[k] = (extra[k] ?? 0) + v;
    };
    const stop = plan.blockers.some((b) => b.kind === 'stop') ? goalStop(this, goal) : null;
    if (stop) add(stationPrice(stop.defId, this.deps.builder));
    const rails = plan.blockers.some((b) => b.kind === 'gate' || b.kind === 'room');
    if (rails || (stop && !stop.spots.length)) add(this.gateLine(goal)?.cost ?? {});
    const rows = plan.rows.map((r) => ({ ...r }));
    const store = this.deps.stores.selected;
    for (const [id, n] of Object.entries(extra)) {
      let row = rows.find((r) => r.id === id);
      if (!row) rows.push((row = { id, have: store?.get(id) ?? 0, need: 0, short: 0 }));
      row.need += n;
      row.short = Math.max(0, row.need - row.have);
    }
    rows.sort((a, b) => b.short / b.need - a.short / a.need || b.short - a.short);
    this.wayOf = { at, goal, rows };
    return rows;
  }

  private fuelOf: { at: number; cost: Cost | null } | null = null;
  /**
   * What the works costs that the fleet's fuel waits for, null while it waits for none: with the
   * trains dry nothing else may take that material. Looked up once a second.
   */
  private fuelCost(): Cost | null {
    const at = Math.floor(this.now());
    if (this.fuelOf?.at === at) return this.fuelOf.cost;
    let fix: Fix | undefined = this.fuelTrouble()?.fix;
    while (fix && fix.kind === 'fuel') fix = fix.next;
    const works = fix?.kind === 'build' && fix.maker === 'works' && fix.lacking ? fix.defId : null;
    const cost = works
      ? scaleCost(
          buildingDef(works).cost,
          rules.buildCostMul * (1 + rules.repeatCostStep * this.deps.builder.kindCount(works)),
        )
      : null;
    this.fuelOf = { at, cost };
    return cost;
  }

  private costOf: { at: number; goal: TrainGoal; cost: GoalPlan['cost'] } | null = null;
  /** What the goal takes, looked up once a second: every works asks on every step. */
  private goalCost(goal: TrainGoal) {
    const at = Math.floor(this.now());
    if (this.costOf?.at !== at || this.costOf.goal !== goal)
      this.costOf = { at, goal, cost: this.plan(goal).cost };
    return this.costOf;
  }

  /**
   * Once in a while (a few times a second at most, also while the clock stands): the first standard
   * depot brings the basic wagons' recipes, in a game that was going already too, and the rewards
   * that have come due are told.
   */
  tick() {
    // the train a goal was to replace has left: the goal stands as an ordinary one. Ids are handed
    // out again after a load, so a stale one is not kept
    const held = this.goal;
    if (held?.replaces !== undefined && !this.deps.fleet.byId(held.replaces)) {
      const rest = { ...held };
      delete rest.replaces;
      this.setGoal(rest);
    }
    if (this.deps.builder.depotsOf('regular').length) {
      const models = this.deps.crafting.learnBasics();
      if (models.length) for (const l of this.listeners) l.learned?.(models);
    }
    for (const r of this.rewards.update(this.now())) for (const l of this.listeners) l.reward?.(r);
  }
}

/** The same vehicles, to go out the same way: in the same train's place, or as a further one. */
function sameGoal(a: TrainGoal, b: TrainGoal): boolean {
  return sameConsist(a, b) && a.replaces === b.replaces;
}

/** The same vehicles in number, whatever their order. */
export function sameConsist(a: TrainGoal, b: TrainGoal): boolean {
  const key = (g: TrainGoal) => [...g.locos].sort().join() + '|' + [...g.wagons].sort().join();
  return key(a) === key(b);
}
