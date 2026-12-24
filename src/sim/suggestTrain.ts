/**
 * Trains the game proposes: one from what stands free in the shed (`suggestTrain`), and the next
 * goals to build towards (`nextGoals`).
 */
import type { LocoDef, WagonDef } from '../data/content';
import type { Train } from './trains';
import {
  isRetired,
  itemDef,
  itemKind,
  levelMul,
  locoDef,
  wagonDef,
  type Item,
} from '../gacha/items';
import { cargoDef } from './cargo';
import { daySeconds, rules } from './rules';
import { BASIC_WAGONS, craftPool, craftTier, CRAFT_TIERS, lineOpen } from '../gacha/crafting';
import { consistAccess, gaugeOf } from './compat';
import { gameMode, offeredInMode } from './gameMode';
import { MAX_WAGONS } from './fleet';
import { STATION_DEFS, weeklyOutput, type Station } from './stations';
import { inSupplyMode } from './supply';
import { fittingLoop, type LoopBuildDeps } from './passingLoop';
import { saleForMoney } from './supplyAdvice';
import type { Builder } from './build';
import { planGateLine } from './gateLine';
import { hasGround } from './territory';
import { gateToUse, stopAt, type SpotDeps } from './stopSpots';
import { coalToFire } from './trains';
import { goalDepot, goalOf, goalPlan, lineFor, sendDepot } from './trainGoal';
import type { Blocker, GoalDeps, GoalPlan, TrainGoal } from './trainGoal';

/** Days of fuel under which no further engine that burns it is wanted. */
export const FUEL_DAYS = 3;
/** Coal a new engine needs in store to set off with: a few days of running. */
export const FIRST_COAL = 30;
/** The share of the time an engine is taken to run, for what the fleet burns a day. */
const RUNNING_SHARE = 0.5;
/** A material in store under this is one the player is short of. */
const SHORT_UNDER = 40;

/** What the diesel engines burn a day: with Oil Firing the steam engines get what that leaves. */
export function dieselPerDay(fleet: GoalDeps['fleet']): number {
  return fleet.trains.reduce(
    (a, t) => a + t.oilRate * t.maxSpeed * daySeconds() * RUNNING_SHARE,
    0,
  );
}

/**
 * Days the fuel in store, and in the tanks unless told otherwise, lasts the engines out; Infinity
 * when none burn it.
 */
export function fuelDays(
  good: 'coal' | 'water',
  deps: Pick<GoalDeps, 'fleet' | 'stores'>,
  tanks = true,
) {
  let perDay = 0;
  const store = deps.stores.selected;
  let held = !store
    ? 0
    : good === 'coal'
      ? coalToFire(store, FUEL_DAYS * dieselPerDay(deps.fleet))
      : store.get(good);
  for (const t of deps.fleet.trains) {
    const rate = good === 'coal' ? t.coalRate : t.waterRate;
    perDay += rate * t.maxSpeed * daySeconds() * RUNNING_SHARE;
    if (tanks) held += good === 'coal' ? t.coal : t.water;
  }
  return perDay > 0 ? held / perDay : Infinity;
}

/** What a further train would do well to carry: materials short in store, goods left waiting. */
function wantedGoods(deps: GoalDeps): Set<string> {
  const out = new Set<string>();
  const store = deps.stores.selected;
  for (const id of ['coal', 'iron', 'wood', 'stone'])
    if (store && store.get(id) < SHORT_UNDER) out.add(id);
  const fetched = (id: number, good: string) =>
    deps.fleet.trains.some(
      (t) =>
        t.schedule?.some((v) => v.stationId === id) &&
        t.wagons.some((w) => w.def.accepts?.includes(good)),
    );
  for (const s of deps.builder.stations) {
    if (s.def.depot) continue;
    for (const good of s.availableCargo?.() ?? [])
      if (s.stored(good) >= 5 && !fetched(s.id, good)) out.add(good);
  }
  return out;
}

/** What every train is paid in and only a train brings, the one built with first. */
const RAW = ['wood', 'stone'];

/**
 * The raw materials no train fetches: the lines the production chain still needs. None on Easy,
 * where a yard's goods go straight to the stock.
 */
export function missingHauls(deps: GoalDeps): string[] {
  if (gameMode() === 'easy') return [];
  return RAW.filter(
    (good) =>
      !deps.fleet.trains.some(
        (t) =>
          t.wagons.some((w) => w.def.accepts?.includes(good)) &&
          t.schedule?.some((s) =>
            deps.builder.stationById(s.stationId)?.producedCargo().includes(good),
          ),
      ),
  );
}

/** Days of one stop's output a suggested train is filled to. */
const FILL_DAYS = 1.5;

/** A wagon that carries goods: no service cart, no maintenance wagon. */
function freight(d: WagonDef) {
  return !d.service && !d.maintenance && d.capacity > 0;
}
/** Tonnes of a wagon full of the heaviest thing it takes. */
function loadedWeight(d: WagonDef, level = 1) {
  const per = Math.max(0, ...(d.accepts ?? []).map((c) => cargoDef(c).weight));
  return d.weight + d.capacity * levelMul(level) * per;
}

/**
 * Units a day of each good the route's stops make and another of its stops takes, and what lies
 * in a warehouse of the route for a depot on it (a works' output waits there for a train).
 */
function routeGoods(stops: Station[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of stops) {
    const made = s.producedCargo();
    for (const good of made) {
      const taken = stops.some(
        (o) => o !== s && (o.accepts(good) || (o.isStore && cargoDef(good).class !== 'people')),
      );
      if (!taken) continue;
      // a week is seven days
      const perDay = (s.productionPerWeek * s.productionMul) / 7 / made.length;
      out.set(good, (out.get(good) ?? 0) + perDay);
    }
  }
  if (stops.some((s) => s.def.depot))
    for (const s of stops) {
      if (!s.uploadPile) continue;
      for (const good of s.availableCargo()) {
        const n = s.stored(good);
        if (n < 1 || cargoDef(good).class === 'people') continue;
        out.set(good, (out.get(good) ?? 0) + n / FILL_DAYS);
      }
    }
  return out;
}

export type SuggestDeps = GoalDeps;

/**
 * A train to send out of this depot from free stock: the strongest engine that runs from it, and
 * wagons for what its automatic route makes, up to about a day or two of output and never more
 * than the engine hauls fully loaded. Null when there is no engine, route or fitting wagon.
 */
export function suggestTrain(depot: Station, deps: SuggestDeps): TrainGoal | null {
  const { fleet, inventory, builder } = deps;
  const fits = (i: Item) =>
    gaugeOf(itemDef(i.defId)) === (depot.def.gauge ?? 'regular') &&
    !fleet.modelDeployReason(itemDef(i.defId), depot);
  const rating = (i: Item) => locoDef(i.defId).power * levelMul(i.level);
  // an engine with a mending skill is for maintenance trains: taken only when it is all there is
  const loco = inventory
    .free('loco')
    .filter(fits)
    .sort(
      (a, b) =>
        Number(!!locoDef(a.defId).mendSkill) - Number(!!locoDef(b.defId).mendSkill) ||
        rating(b) - rating(a),
    )[0];
  if (!loco) return null;
  const stops = fleet.autoSchedule(depot).flatMap((s) => builder.stationById(s.stationId) ?? []);
  if (stops.length < 2) return null;
  const goods = [...routeGoods(stops)].sort((a, b) => b[1] - a[1]);
  const free = inventory
    .free('wagon')
    .filter((i) => fits(i) && freight(wagonDef(i.defId)))
    .sort((a, b) => wagonDef(b.defId).capacity - wagonDef(a.defId).capacity);
  const wagons: string[] = [];
  const room = new Map<string, number>();
  let haul = rating(loco);
  // one wagon a good in turn, so every good on the route gets its share
  for (let added = true; added && wagons.length < MAX_WAGONS;) {
    added = false;
    for (const [good, perDay] of goods) {
      if ((room.get(good) ?? 0) >= Math.max(1, perDay * FILL_DAYS)) continue;
      const at = free.findIndex((i) => {
        const d = wagonDef(i.defId);
        return !!d.accepts?.includes(good) && loadedWeight(d, i.level) <= haul;
      });
      if (at < 0 || wagons.length >= MAX_WAGONS) continue;
      const [item] = free.splice(at, 1);
      haul -= loadedWeight(wagonDef(item.defId), item.level);
      room.set(good, (room.get(good) ?? 0) + wagonDef(item.defId).capacity * levelMul(item.level));
      wagons.push(item.defId);
      added = true;
    }
  }
  if (!wagons.length) return null;
  return { locos: [loco.defId], wagons, depotId: depot.id };
}

interface Candidate {
  goal: TrainGoal;
  /** what the goods to build are worth at their base price */
  price: number;
  /** wagon room times the slowest engine's speed: what the train can move */
  moves: number;
  /** its wagons take something wanted */
  serves: number;
  /** it takes a raw material no train fetches: 2 the first of them, 1 another */
  line: number;
  /** it asks for one more of the engine just built */
  again: number;
  /** its materials would take more than `FAR_DAYS` to come */
  far: number;
  /** it asks for an engine while the coal does not last */
  burns: number;
  /** it asks for a line of its own, and its wagons take nothing things are built of */
  idle: number;
}

/** Wagons a train offered or filled by itself starts with. */
const FIT_WAGONS = 2;

/** What tracks, stations and vehicles are made of, straight from the ground. */
const BUILT_OF = ['wood', 'stone'] as const;

/** Goods the stations standing now make. */
function madeGoods(deps: GoalDeps): Set<string> {
  return new Set(deps.builder.stations.flatMap((s) => s.producedCargo()));
}

/**
 * The wagons to go with an engine that has none: of its gauge, one that carries what the player's
 * stations make, from free stock first, then a known recipe, then a basic wagon, then a recipe still to be drawn. As
 * many as the engine hauls, at most `FIT_WAGONS`. Empty when no wagon of the gauge can be had.
 */
export function fitWagons(locoId: string, deps: GoalDeps): string[] {
  const { inventory, crafting, economy } = deps;
  const gauge = gaugeOf(itemDef(locoId));
  const made = madeGoods(deps);
  const open = (id: string) =>
    !isRetired(id) && lineOpen(id, economy.tier) && crafting.ageOpen(craftTier(id));
  const fits = (id: string) => gaugeOf(itemDef(id)) === gauge && freight(wagonDef(id));
  const free = inventory.free('wagon').map((i) => i.defId);
  const pools = [
    free,
    [...crafting.recipes].filter((id) => itemKind(id) === 'wagon' && open(id)),
    // these come with the first standard depot: no card to hunt for
    BASIC_WAGONS.filter(open),
    CRAFT_TIERS.flatMap((t) => craftPool('wagon', t)).filter(open),
  ];
  // what a station with free ground makes comes before what is made only where none is left
  const land = deps.builder as unknown as Builder;
  const grows = (good: string) =>
    STATION_DEFS.some(
      (d) => d.terrain && d.produces.some((p) => p.cargo === good) && hasGround(land, d.id),
    );
  const useful = (id: string) => (wagonDef(id).accepts ?? []).some((c) => made.has(c));
  const lasting = (id: string) => (wagonDef(id).accepts ?? []).some((c) => made.has(c) && grows(c));
  // a line of its own is for what everything is built of; food needs few lines
  const raw = (id: string) => BUILT_OF.some((c) => wagonDef(id).accepts?.includes(c) && grows(c));
  // the player's own wagon that carries nothing made yet still beats one to be drawn
  const id =
    pools
      .map((p) => p.filter(fits).find((w) => raw(w) && (useful(w) || !made.size)))
      .find((x) => x) ??
    pools.map((p) => p.filter(fits).find(raw)).find((x) => x) ??
    pools.map((p) => p.filter(fits).find(lasting)).find((x) => x) ??
    pools.map((p) => p.filter(fits).find(useful)).find((x) => x) ??
    pools.map((p) => p.filter(fits)[0]).find((x) => x);
  if (!id) return [];
  const n = Math.floor(locoDef(locoId).power / loadedWeight(wagonDef(id)));
  return Array<string>(Math.max(1, Math.min(FIT_WAGONS, n))).fill(id);
}

/**
 * The engine to go with wagons that have none: of their gauge, the strongest free one, else the
 * strongest with a known recipe. Null when the player has neither.
 */
export function fitEngine(wagonId: string, deps: GoalDeps): string | null {
  const { inventory, crafting, economy } = deps;
  const gauge = gaugeOf(itemDef(wagonId));
  const fits = (id: string) => gaugeOf(itemDef(id)) === gauge && !locoDef(id).mendSkill;
  const best = (ids: string[]) =>
    ids.filter(fits).sort((a, b) => locoDef(b).power - locoDef(a).power)[0];
  return (
    best(inventory.free('loco').map((i) => i.defId)) ??
    best(
      [...crafting.recipes].filter(
        (id) =>
          itemKind(id) === 'loco' &&
          !isRetired(id) &&
          lineOpen(id, economy.tier) &&
          crafting.ageOpen(craftTier(id)),
      ),
    ) ??
    null
  );
}

/** What the goods to build are worth at their base price. */
function worth(cost: Record<string, number>): number {
  return Object.entries(cost).reduce((a, [k, v]) => a + v * cargoDef(k).price, 0);
}

/**
 * A train to set one's heart on: an engine without a recipe that could run in this age, with
 * wagons. While every engine of the player's is narrow gauge, one of a wider gauge; else one that
 * hauls more than the player's best. Of those, one no slower than the player's fastest first, then
 * the cheapest. Null when no engine of that kind can be drawn.
 */
export function wishGoal(deps: GoalDeps): TrainGoal | null {
  const { inventory, crafting, economy } = deps;
  const mine = [...inventory.items.filter((i) => i.kind === 'loco').map((i) => i.defId)];
  const best = Math.max(0, ...mine.map((id) => locoDef(id).power));
  const fastest = Math.max(0, ...mine.map((id) => locoDef(id).speed));
  const slower = (id: string) => Number(locoDef(id).speed < fastest);
  const better = (id: string) =>
    locoDef(id).power > best || (locoDef(id).power >= best && locoDef(id).speed > fastest);
  const narrowOnly = mine.every((id) => gaugeOf(itemDef(id)) === 'narrow');
  const engines = CRAFT_TIERS.filter((t) => crafting.ageOpen(t))
    .flatMap((t) => craftPool('loco', t))
    .filter((id) => !crafting.knows(id) && lineOpen(id, economy.tier) && !locoDef(id).mendSkill)
    .filter((id) => (narrowOnly ? gaugeOf(itemDef(id)) === 'regular' : better(id)))
    .sort(
      (a, b) =>
        // one that is no slower than the player's own is the thing to want
        slower(a) - slower(b) ||
        worth(crafting.instanceCost(a)) - worth(crafting.instanceCost(b)) ||
        locoDef(a).power - locoDef(b).power,
    );
  for (const id of engines) {
    const wagons = fitWagons(id, deps);
    if (wagons.length) return { locos: [id], wagons, depotId: null };
  }
  return null;
}

/** Where a further train of this consist would set off from: its depot and the gate it would take. */
function setOff(goal: TrainGoal, deps: GoalDeps) {
  const depot = sendDepot(goal, deps);
  if (!depot) return null;
  const models = [...goal.locos, ...goal.wagons];
  const out = deps.fleet.previewModels(goal.locos, goal.wagons, [], depot.id, 'schedule');
  return { depot, gate: out.gate ?? lineFor(depot, models, deps.fleet)?.gate, out: !!out.gate };
}

/** Trains one single line is offered at most: a further one takes an old one's place. */
const MOST_ON_LINE = 2;

/**
 * How a further train of this consist could run: `free` its depot is still to be built, has a gate
 * that leads nowhere yet while every line is taken, or a line no train would be jammed on; `loop`
 * only once a passing loop is laid (never where the builder cannot lay track); null not at all.
 */
function roomFor(goal: TrainGoal, deps: GoalDeps, seen: Map<string, 'free' | 'loop' | null>) {
  const { fleet } = deps;
  if (!fleet.trains.length) return 'free';
  // what decides the gate and the siding: the goods carried, the engines and the length
  const length = Math.ceil(fleet.consistLength(goal.locos, goal.wagons));
  const key = [goal.depotId, goal.locos.join(), [...new Set(goal.wagons)].join(), length].join('|');
  let room = seen.get(key);
  if (room !== undefined) return room;
  room = null;
  const at = setOff(goal, deps);
  const lines = at ? fleet.lines(at.depot) : [];
  if (!at || !lines.length) room = 'free';
  else if (lines.every((l) => l.jams) && gateToUse(at.depot, length, goal, deps)) room = 'free';
  // no gate would let it out: too short a run, or a train standing in the way
  else if (!at.out) room = null;
  else if (!fleet.jamsFrom(at.gate!, length)) room = 'free';
  // two trains pass at a siding; a third waits for the others most of its time
  else if (fleet.trainsFrom(at.gate!) >= MOST_ON_LINE) room = null;
  else if ('checkLine' in deps.builder) {
    const longest = Math.max(length, ...fleet.trains.map((t) => t.length));
    const loop = fittingLoop(deps as unknown as LoopBuildDeps, { gate: at.gate! }, longest);
    if (!('reason' in loop)) room = 'loop';
  }
  seen.set(key, room);
  return room;
}

function drawPayable(goal: TrainGoal, deps: GoalDeps): boolean {
  const id = goal.locos[0];
  if (deps.crafting.drawOff('loco', craftTier(id)) !== 'funds') return true;
  // goods the store holds too much of can pay for the card
  const price = deps.crafting.unlockPrice('loco', craftTier(id));
  return !!saleForMoney(price, deps, goalPlan(goal, deps).cost);
}

/** Money left after a card, under which a new engine's recipe is not put forward. */
const MONEY_AFTER_DRAW = 1000;

function drawSpare(goal: TrainGoal, deps: GoalDeps): boolean {
  const price = deps.crafting.unlockPrice('loco', craftTier(goal.locos[0]));
  return (
    deps.crafting.freeDraws > 0 ||
    deps.economy.money >= price + MONEY_AFTER_DRAW ||
    // goods to spare are as good as money
    !!saleForMoney(price + MONEY_AFTER_DRAW, deps, goalPlan(goal, deps).cost)
  );
}

/** Days a goal may take at the pace of the last days before it counts as far off. */
const FAR_DAYS = 4;
/** What a good nothing brings in counts as. */
const NEVER_DAYS = 30;

/**
 * Days until the materials of a plan are there at the pace of the last days: the slowest of them.
 * A window younger than a day counts as a day, as in `supplyAdvice`.
 */
export function reachDays(plan: GoalPlan, deps: Pick<GoalDeps, 'stores'>): number {
  const store = deps.stores.selected;
  return Math.max(
    0,
    ...plan.rows
      .filter((r) => r.short > 0)
      .map((r) => {
        const f = store?.windowFlow(r.id);
        const net = f
          ? (f.produced + f.trainsIn - f.consumed - f.trainsOut) / Math.max(1, f.days)
          : 0;
        return net > 0 ? Math.min(NEVER_DAYS, r.short / net) : NEVER_DAYS;
      }),
  );
}

/** A line of its own is part of the way to a goal, not a reason to leave it out. */
const ownLine = (b: Blocker) => b.kind === 'stop' && !!b.own;

/**
 * Whether the train would stand dry where it starts, with nothing to be done about it: on Hard each
 * depot keeps its own stock, and one without fuel gets none from the market.
 */
function standsDry(goal: TrainGoal, deps: GoalDeps): boolean {
  if (gameMode() !== 'hard') return false;
  const depot = sendDepot(goal, deps);
  // one still to be built is no dry store
  if (!depot) return false;
  const store = deps.stores.dockOf(depot);
  // the store the train is built from fills its first tanks, and carts bring more
  const spend = deps.stores.selected;
  const coal = Math.max(store ? coalToFire(store) : 0, spend ? coalToFire(spend) : 0);
  return store?.key !== spend?.key && deps.fleet.tankCoal(goal.locos) > 0 && coal < 20;
}

/**
 * Up to two different goals that can run in this age, built from known recipes, free stock and the
 * trains in service: first the cheapest that still needs something built, then the one that moves
 * the most (given only when it moves more than the first). The second is instead a train to wish
 * for (`wishGoal`, its recipe still to be drawn) while the player has only narrow gauge engines,
 * or when nothing known moves more.
 *
 * With no room for a further train (every line taken, no loop to be had) both are replacements
 * (`TrainGoal.replaces`): the cheapest real step up of a running train and the best one in reach.
 * A replacement also stands beside a further train when a model just learned beats a running one,
 * and comes first while the further train's materials are far off.
 */
export function nextGoals(deps: GoalDeps): TrainGoal[] {
  const { crafting, inventory, fleet } = deps;
  const available = (kind: 'loco' | 'wagon') => {
    const ids = new Set(inventory.free(kind).map((i) => i.defId));
    for (const id of crafting.recipes) if (!isRetired(id) && itemKind(id) === kind) ids.add(id);
    // only what a goal of that vehicle alone is not blocked on
    return [...ids].filter((id) => {
      const alone =
        kind === 'loco'
          ? { locos: [id], wagons: [], depotId: null }
          : { locos: [], wagons: [id], depotId: null };
      return goalPlan(alone, deps).blockers.every(ownLine);
    });
  };
  const locos = available('loco');
  // only wagons with something to fetch: room for goods nobody makes is no better train, a raw
  // material apart that no train fetches yet
  const missing = missingHauls(deps);
  const made = madeGoods(deps);
  if (made.size) for (const good of missing) made.add(good);
  const wagons = available('wagon').filter((id) => {
    const d = wagonDef(id);
    return freight(d) && (!made.size || (d.accepts ?? []).some((c) => made.has(c)));
  });
  const longest = Math.max(0, ...fleet.trains.map((t) => t.wagons.length));
  const cap = Math.min(MAX_WAGONS, Math.max(4, longest + 2));

  const goals: TrainGoal[] = [];
  for (const l of locos)
    for (const w of wagons) {
      if (gaugeOf(itemDef(l)) !== gaugeOf(itemDef(w))) continue;
      for (let n = 1; n <= cap; n++)
        goals.push({ locos: [l], wagons: Array<string>(n).fill(w), depotId: null });
    }
  for (const t of fleet.trains) {
    const like = goalOf(t);
    const same: TrainGoal = { locos: like.locos, wagons: like.wagons, depotId: like.depotId };
    for (const l of locos) goals.push({ ...same, locos: [l] });
    if (same.wagons.length < MAX_WAGONS)
      for (const w of wagons) goals.push({ ...same, wagons: [...same.wagons, w] });
  }

  const narrowOnly = inventory.items
    .filter((i) => i.kind === 'loco')
    .every((i) => gaugeOf(itemDef(i.defId)) === 'narrow');
  const candidates: Candidate[] = [];
  // those with nowhere to pass yet: a passing loop would take them
  const crowded: Candidate[] = [];
  const rooms = new Map<string, 'free' | 'loop' | null>();
  const wanted = wantedGoods(deps);
  const newest = crafting.lastEngine;
  const coalShort = fuelDays('coal', deps) < FUEL_DAYS;
  const spend = deps.stores.selected;
  const coal = spend ? coalToFire(spend, FUEL_DAYS * dieselPerDay(fleet)) : 0;
  for (const goal of goals) {
    const engines: LocoDef[] = goal.locos.map(locoDef);
    const cars = goal.wagons.map(wagonDef);
    const haul = engines.reduce((a, d) => a + d.power, 0);
    const load = cars.reduce((a, d) => a + loadedWeight(d), 0);
    const room = cars.reduce((a, d) => a + d.capacity, 0);
    if (!engines.length || !room || load > haul) continue;
    const plan = goalPlan(goal, deps);
    if (!plan.toBuild.length || plan.unlearned.length || !plan.blockers.every(ownLine)) continue;
    if (!goalDepot(goal, deps)) continue;
    if (standsDry(goal, deps)) continue;
    // a train with nowhere to pass would only block the one out there
    const room1 = roomFor(goal, deps, rooms);
    if (!room1) continue;
    const list = room1 === 'free' ? candidates : crowded;
    const price = Object.entries(plan.cost).reduce((a, [k, v]) => a + v * cargoDef(k).price, 0);
    list.push({
      goal,
      price,
      moves: room * Math.min(...engines.map((d) => d.speed)),
      serves: Number(cars.some((d) => d.accepts?.some((c) => wanted.has(c)))),
      line: missing.reduce(
        (a, good, i) =>
          Math.max(a, cars.some((d) => d.accepts?.includes(good)) ? missing.length - i : 0),
        0,
      ),
      far: Number(reachDays(plan, deps) > FAR_DAYS),
      idle: Number(
        plan.blockers.some(ownLine) &&
          !BUILT_OF.some((good) => cars.some((d) => d.accepts?.includes(good))),
      ),
      again: Number(!!newest && plan.toBuild.includes(newest)),
      // no engine the store has no coal for, and none while the fleet's coal runs out
      burns: Number(
        goal.locos.some((id) => plan.toBuild.includes(id)) &&
          fleet.tankCoal(goal.locos) > 0 &&
          (coalShort || coal < Math.min(FIRST_COAL, fleet.tankCoal(goal.locos))),
      ),
    });
  }

  // a crowded line is still a way on where the other is a card that empties the purse
  const found = !candidates.length || narrowOnly ? wishGoal(deps) : null;
  const pool = candidates.length || (found && drawSpare(found, deps)) ? candidates : crowded;
  const near = [...pool].sort(
    (a, b) =>
      a.burns - b.burns ||
      a.far - b.far ||
      a.idle - b.idle ||
      b.line - a.line ||
      a.again - b.again ||
      b.serves - a.serves ||
      a.price - b.price ||
      b.moves - a.moves,
  )[0];
  const big =
    near &&
    pool
      .filter(
        (c) =>
          c.moves > near.moves &&
          c.again <= near.again &&
          c.burns <= near.burns &&
          c.far <= near.far,
      )
      .sort((a, b) => b.serves - a.serves || b.moves - a.moves || a.price - b.price)[0];
  const wish0 = found ?? (!big ? wishGoal(deps) : null);
  // a dream that takes a week is no goal while something nearer can be had
  const near0 = !!near && !near.far;
  const dream = wish0 && near0 && reachDays(goalPlan(wish0, deps), deps) > 2 * FAR_DAYS;
  const wished =
    wish0 && !dream && (drawSpare(wish0, deps) || !near) && roomFor(wish0, deps, rooms)
      ? wish0
      : null;
  // alone it is the only thing to do: not offered while its card cannot be paid, as the card then
  // has no next step to give
  const wish =
    wished && (standsDry(wished, deps) || (!near && !drawPayable(wished, deps))) ? null : wished;
  // the running trains made better: the way on once the lines are full
  let swaps = replacements(deps, locos, wagons);
  // the trains take all there is: the way on is a longer one with one more yard to fill it
  for (const y of yards(deps)) {
    if (swaps.some((s) => !s.far)) break;
    swaps = [...swaps, ...replacements(deps, locos, wagons, { yard: y })];
  }
  // no further train fits and nothing better can be built yet: an engine still to be learned, in
  // an old one's place
  const engine = !near && !wished ? (wish0 ?? wishGoal(deps)) : null;
  const learned = () => {
    const id = engine!.locos[0];
    const dreams = (yard?: Yard) =>
      replacements(deps, [id], wagons, { dream: true, yard }).filter((s) =>
        s.goal.locos.includes(id),
      );
    let found = dreams();
    for (const y of yards(deps)) if (!found.length) found = dreams(y);
    return found;
  };
  if (engine && drawPayable(engine, deps) && !swaps.some((s) => !s.far && !s.goal.yard))
    swaps = [...swaps.map((s) => ({ ...s, far: 1 })), ...learned()];
  let swap = bestSwaps(swaps, deps);
  if (!near && !wished && !swap.length) {
    const more = [undefined, ...yards(deps)];
    for (const yard of more)
      if (!swap.length)
        swap = bestSwaps(replacements(deps, locos, wagons, { yard, small: true }), deps);
    // nothing at all in reach: that engine all the same, its recipe is what to save up for
    if (!swap.length && engine) swap = bestSwaps(learned(), deps);
  }
  if (!near && !wish) {
    // every line has its trains: a further depot begins a new one
    const line = swap.length < 2 ? newLine(deps, locos, wagons) : null;
    return [...swap.map((s) => s.goal), ...(line ? [line] : [])];
  }
  // one of a model just learned that beats a running train is shown beside the further train
  const fresh = swaps.find(
    (s) => !s.far && s.goal.locos.concat(s.goal.wagons).some((id) => isNew(id, deps)),
  );
  // one more of the engine just built is no thing to want while there is anything else
  const further =
    near?.again && wish && reachDays(goalPlan(wish, deps), deps) <= FAR_DAYS
      ? [wish]
      : [near?.goal, fresh?.goal ?? wish ?? big?.goal].filter((g): g is TrainGoal => !!g);
  if (further.length < 2 && swap[0]) further.push(swap[0].goal);
  // a further train far off gives way to a step in reach
  const first = further[0];
  if (swap[0] && !swap[0].far && first && reachDays(goalPlan(first, deps), deps) > FAR_DAYS)
    return [swap[0].goal, first];
  return further;
}

/** A train for a line of its own out of a further depot: the best known engine and what it pulls. */
function newLine(deps: GoalDeps, locos: string[], wagons: string[]): TrainGoal | null {
  const engine = [...locos]
    .filter((id) => !locoDef(id).mendSkill && gaugeOf(itemDef(id)) === 'regular')
    .sort((a, b) => locoDef(b).speed - locoDef(a).speed || locoDef(b).power - locoDef(a).power)[0];
  const def = STATION_DEFS.find((d) => d.depot && (d.gauge ?? 'regular') === 'regular');
  if (!engine || !def) return null;
  // a further depot comes with land (`Builder.depotsAllowed`)
  if (deps.builder.depotsOf('regular').length >= deps.builder.depotsAllowed()) return null;
  const fits = fitWagons(engine, deps).filter((id) => wagons.includes(id));
  if (!fits.length) return null;
  return {
    locos: [engine],
    wagons: fits,
    depotId: null,
    yard: { defId: def.id, count: deps.builder.kindCount(def.id) + 1 },
  };
}

/** A model with a recipe and no copy yet. */
function isNew(id: string, deps: GoalDeps): boolean {
  return deps.crafting.knows(id) && !deps.inventory.items.some((i) => i.defId === id);
}

/** A running train made better: `goal.replaces` names it. */
interface Swap {
  goal: TrainGoal;
  price: number;
  /** what it moves more than the train it replaces: room filled by its line's goods, times speed */
  gain: number;
  far: number;
  /** it asks for another engine while the coal does not last */
  burns: number;
}

/** One more yard on a line, for a train that has outgrown it. */
interface Yard {
  defId: string;
  good: string;
  /** how many of it there will be then */
  count: number;
  perDay: number;
}

/** The yards that would help most: the raw material the store holds least of first. */
function yards(deps: GoalDeps): Yard[] {
  const store = deps.stores.selected;
  return STATION_DEFS.filter(
    (d) =>
      !!d.terrain &&
      !d.staple &&
      !d.depot &&
      d.tier <= deps.economy.tier &&
      inSupplyMode(d) &&
      offeredInMode(d) &&
      hasGround(deps.builder as unknown as Builder, d.id),
  )
    .flatMap((d) => d.produces.filter((p) => p.level === 1).map((p) => ({ d, good: p.cargo })))
    .filter((y) => y.good === 'wood' || y.good === 'stone')
    .sort((a, b) => (store?.get(a.good) ?? 0) - (store?.get(b.good) ?? 0))
    .map(({ d, good }) => ({
      defId: d.id,
      good,
      count: deps.builder.kindCount(d.id) + 1,
      perDay: weeklyOutput(1, 1, rules, d.id) / 7,
    }));
}

/** What a replacement has to move more than the old train to be a step. */
const STEP = 1.2;
/** What does where nothing makes such a step any more. */
const SMALL_STEP = 1.05;

interface Vehicle<D> {
  def: D;
  level: number;
}

const speedOf = (e: Vehicle<LocoDef>[]) =>
  Math.min(...e.map((v) => v.def.speed * levelMul(v.level)));
const powerOf = (e: Vehicle<LocoDef>[]) =>
  e.reduce((a, v) => a + v.def.power * levelMul(v.level), 0);

/** Units of the line's goods the wagons take along: what waits there or is made in a round. */
function filled(wagons: Vehicle<WagonDef>[], demand: Map<string, number>): number {
  const left = new Map(demand);
  let total = 0;
  // the choosy wagons first, so the ones that take anything get what is left
  const order = [...wagons].sort(
    (a, b) => (a.def.accepts?.length ?? 0) - (b.def.accepts?.length ?? 0),
  );
  for (const v of order) {
    let room = v.def.capacity * levelMul(v.level);
    for (const good of v.def.accepts ?? []) {
      const n = Math.min(room, left.get(good) ?? 0);
      if (n <= 0) continue;
      left.set(good, left.get(good)! - n);
      room -= n;
      total += n;
    }
  }
  return total;
}

/** What the stops of a train have for it in a round: what waits and what is made meanwhile. */
function lineDemand(stops: Station[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const [good, perDay] of routeGoods(stops)) out.set(good, perDay * FILL_DAYS);
  for (const s of stops) {
    if (s.def.depot || s.uploadPile) continue;
    for (const good of s.availableCargo())
      if (out.has(good)) out.set(good, out.get(good)! + s.stored(good));
  }
  return out;
}

/** Whether this train's line passes free ground for a yard of the kind, or its rails can run on to some. */
function yardFits(t: Train, home: Station, defId: string, deps: GoalDeps): boolean {
  if (!('openGround' in deps.builder)) return true;
  const gate = deps.fleet.gateOfOwn(t);
  const at = { builder: deps.builder, fleet: deps.fleet } as unknown as SpotDeps;
  const stop = stopAt(home, defId, at, Math.ceil(t.length) + 3, gate ? [gate] : home.gateTiles());
  return stop.spots.length > 0 || !!stop.line;
}

/**
 * The steps up for the running trains, never down: a stronger engine for the weakest train or a
 * faster one for the slowest (no weaker and no slower than the one it has, so none comes back), more
 * or roomier wagons where goods on the line fill them, or both. Per train, engine and wagon the smallest step
 * that moves a fifth more and the one that moves the most. Maintenance trains and trains on a
 * contract are left alone.
 */
function replacements(
  deps: GoalDeps,
  locos: string[],
  wagons: string[],
  { yard, dream, small }: { yard?: Yard; dream?: boolean; small?: boolean } = {},
): Swap[] {
  const { fleet, builder } = deps;
  const running = fleet.trains
    .filter(
      (t) =>
        t.mode !== 'maintenance' &&
        !t.job &&
        t.locos.length > 0 &&
        t.wagons.length > 0 &&
        !t.wagons.some((w) => w.def.maintenance),
    )
    .map((t) => ({ t, engines: t.locos.map((l) => ({ def: l.def, level: l.level })) }));
  // the least of its own gauge: no narrow engine stands in for one on the wide line
  const least = (of: (e: Vehicle<LocoDef>[]) => number, gauge: string) =>
    Math.min(
      ...running.filter((r) => gaugeOf(r.engines[0].def) === gauge).map((r) => of(r.engines)),
    );
  const level = (id: string) =>
    Math.max(
      1,
      ...deps.inventory.items
        .filter((i) => i.defId === id && i.assigned === null)
        .map((i) => i.level),
    );
  const coalShort = fuelDays('coal', deps) < FUEL_DAYS;
  const out: Swap[] = [];
  for (const { t, engines } of running) {
    const home = t.depotId === null ? undefined : builder.stationById(t.depotId);
    if (!home?.def.depot) continue;
    const demand = lineDemand(t.program.flatMap((s) => builder.stationById(s.stationId) ?? []));
    if (yard && !yardFits(t, home, yard.defId, deps)) continue;
    if (yard) demand.set(yard.good, (demand.get(yard.good) ?? 0) + yard.perDay * FILL_DAYS);
    const cars = t.wagons.map((w) => ({ def: w.def, level: w.level }));
    const was = filled(cars, demand) * speedOf(engines);
    const gauge = gaugeOf(engines[0].def);
    const weak = powerOf(engines) <= least(powerOf, gauge);
    const slow = speedOf(engines) <= least(speedOf, gauge);
    const options = [engines];
    for (const id of weak || slow || small ? locos : []) {
      const def = locoDef(id);
      const next = { def, level: level(id) };
      const old = engines[0];
      if (def.mendSkill || id === old.def.id || gaugeOf(def) !== gauge) continue;
      const power = powerOf([next]) - powerOf([old]);
      const speed = speedOf([next]) - speedOf([old]);
      if (
        power < 0 ||
        speed < 0 ||
        !(((weak || small) && power > 0) || ((slow || small) && speed > 0))
      )
        continue;
      options.push([next, ...engines.slice(1)]);
      // one strong enough for a train that takes two now
      if (
        engines.length > 1 &&
        powerOf([next]) >= powerOf(engines) &&
        next.def.speed > old.def.speed
      )
        options.push([next]);
    }
    // a second engine, where the train is as long as one can pull
    const helper = locos
      .filter((id) => gaugeOf(itemDef(id)) === gauge && !locoDef(id).mendSkill)
      .sort((a, b) => locoDef(b).power - locoDef(a).power)[0];
    if (helper && engines.length < 2)
      options.push([...engines, { def: locoDef(helper), level: level(helper) }]);
    // a longer train than the others on a shared line may not pass them
    const others = fleet.lineMates(t);
    // nor may two that no longer fit the sidings
    const siding = Math.min(
      Infinity,
      ...t.program
        .flatMap((s) => builder.stationById(s.stationId) ?? [])
        .filter((s) => !s.def.depot)
        .flatMap((s) => builder.platformTiles(s).slice(0, 1))
        .slice(0, 1)
        .map((p) => fleet.passingLength(p) + 1),
    );
    const shared = others.length
      ? Math.max(t.length, siding < Infinity ? siding : Math.max(...others.map((o) => o.length)))
      : Infinity;
    // nor may it hang out of the shed over the gate of another line
    const limit = Math.min(shared, Math.max(t.length, fleet.tailRoom(t)));
    const kinds = wagons.filter(
      (id) => gaugeOf(itemDef(id)) === gauge && wagonDef(id).accepts?.some((g) => demand.has(g)),
    );
    // too long for the rails before its gate: a step where they can be laid on
    const runsOn = (b: Extract<Blocker, { kind: 'room' }>) => {
      if (!b.gate || !('checkLine' in builder) || !home) return false;
      const lay = builder as unknown as LoopBuildDeps['builder'];
      const cls = gauge === 'narrow' ? 'narrow' : 'branch';
      return !!planGateLine(lay, home, [b.gate], cls, b.tiles - 1);
    };
    for (const engine of options) {
      const haul = powerOf(engine);
      const speed = speedOf(engine);
      const locoIds = engine.map((e) => e.def.id);
      const changed = engine !== engines;
      const take = (next: Vehicle<WagonDef>[], moved: number) => {
        const goal: TrainGoal = {
          locos: locoIds,
          wagons: next.map((v) => v.def.id),
          depotId: home.id,
          name: t.name,
          replaces: t.id,
          ...(yard ? { yard: { defId: yard.defId, count: yard.count } } : {}),
        };
        if (fleet.consistLength(goal.locos, goal.wagons) > limit + 1e-6) return;
        const { classes } = consistAccess([...goal.locos, ...goal.wagons].map(itemDef));
        if (![...t.access.classes].every((c) => classes.has(c))) return;
        const plan = goalPlan(goal, deps);
        if (plan.unlearned.length > Number(!!dream)) return;
        const fits = (b: Blocker) =>
          b.kind === 'yard' || (!!dream && b.kind === 'recipe') || (b.kind === 'room' && runsOn(b));
        if (!plan.blockers.every(fits)) return;
        out.push({
          goal,
          price: worth(plan.cost),
          gain: moved - was,
          far: Number(reachDays(plan, deps) > FAR_DAYS),
          burns: Number(changed && coalShort),
        });
      };
      const step = (next: Vehicle<WagonDef>[]) => {
        if (next.reduce((a, v) => a + loadedWeight(v.def, v.level), 0) > haul) return null;
        const moved = filled(next, demand) * speed;
        return moved > 0 && moved >= was * (small ? SMALL_STEP : STEP) ? moved : 0;
      };
      if (changed) {
        const moved = step(cars);
        if (moved) take(cars, moved);
      }
      for (const id of kinds) {
        const car = { def: wagonDef(id), level: level(id) };
        // coupled on behind, or in the place of smaller ones where the train cannot grow: room only
        // ever goes up, so no train is offered back what it had
        const smaller = cars.flatMap((v, i) => (v.def.capacity < car.def.capacity ? [i] : []));
        for (const make of [
          (k: number) => (cars.length + k > MAX_WAGONS ? null : [...cars, ...Array(k).fill(car)]),
          (k: number) =>
            k > smaller.length
              ? null
              : cars.map((v, i) => (smaller.slice(0, k).includes(i) ? car : v)),
        ]) {
          let first = false;
          let best: { next: Vehicle<WagonDef>[]; moved: number } | null = null;
          for (let k = 1; ; k++) {
            const next = make(k);
            const moved = next && step(next);
            if (moved === null) break;
            if (!moved) continue;
            if (!first) {
              take(next!, moved);
              first = true;
            } else if (moved > (best?.moved ?? 0)) best = { next: next!, moved };
          }
          if (best) take(best.next, best.moved);
        }
      }
    }
  }
  return out;
}

/** The cheapest real step and the best one in reach, each one the game would let roll out. */
function bestSwaps(swaps: Swap[], deps: GoalDeps): Swap[] {
  const rolls = (s: Swap) => {
    const old = deps.fleet.byId(s.goal.replaces!)!;
    // it needs more rails first: laying them is its step
    if (goalPlan(s.goal, deps).blockers.some((b) => b.kind === 'room')) return true;
    if (deps.fleet.waitsForGate(old, s.goal.locos, s.goal.wagons)) return !standsDry(s.goal, deps);
    const stops = old.program.map((v) => ({ ...v }));
    return deps.fleet.without(
      old,
      () =>
        deps.fleet.previewModels(s.goal.locos, s.goal.wagons, stops, s.goal.depotId, old.mode)
          .reason === null && !standsDry(s.goal, deps),
    );
  };
  const near = [...swaps]
    .sort((a, b) => a.burns - b.burns || a.far - b.far || a.price - b.price || b.gain - a.gain)
    .find(rolls);
  if (!near) return [];
  const big = swaps
    .filter((s) => s.gain > near.gain && s.burns <= near.burns && s.far <= near.far)
    .sort((a, b) => b.gain - a.gain || a.price - b.price)
    .find(rolls);
  return big ? [near, big] : [near];
}
