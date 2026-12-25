/**
 * Where a good the player is short of comes from, and the one thing that would help. Typed data
 * only; the screens word it.
 */
import type { Builder } from './build';
import { hasGround, landWorth } from './territory';
import { content, type Cost } from '../data/content';
import { itemDef, WAGONS } from '../gacha/items';
import {
  buildingDef,
  buildingLevel,
  buildingRecipe,
  effectiveRate,
  type Building,
} from './buildings';
import { CARGO, cargoClass, cargoDef } from './cargo';
import { gameMode, offeredInMode } from './gameMode';
import { gaugeOf } from './compat';
import { STATION_DEFS, type Station } from './stations';
import { scaleCost } from './stores';
import { rules } from './rules';
import { dieselPerDay, FIRST_COAL, FUEL_DAYS, fuelDays, suggestTrain } from './suggestTrain';
import { inSupplyMode } from './supply';
import { isSite, shutByWork } from './upgrade';
import { goalPlan, type GoalDeps, type GoalPlan, type LoopDeps, type TrainGoal } from './trainGoal';
import { boilerGoods, cartShare, coalToFire, type Train } from './trains';

export type SupplyDeps = Pick<
  LoopDeps,
  'builder' | 'fleet' | 'inventory' | 'crafting' | 'economy' | 'stores' | 'trade'
>;

/** A good made longer than this from now is worth a further maker. */
const SLOW_DAYS = 3;
/** Units a day by which a good runs down before it counts as one that is not coming. */
const DRAINED = 5;
/** The share of what the works would take that has to come in for one more to be worth it. */
const FED = 0.75;
/** How many inputs down a standing works or an unaffordable maker is followed. */
const DEPTH = 2;
/** Makers of one good after which "one more" is not advised while the good is on its way. */
const MAKERS_ENOUGH = 3;
/** Batches of an input in store under which a works with no source of it is called to. */
const BATCHES_LEFT = 60;

/** `input` missing, output `full`, `paused` for an upgrade or as a site, `noStore` in reach. */
export type MakerState = 'running' | 'input' | 'full' | 'paused' | 'noStore';

export interface Maker {
  kind: 'station' | 'works';
  /** a station's id; a works' tile key, `y * map width + x` */
  id: number;
  x: number;
  y: number;
  name: string;
  state: MakerState;
  /** units a day it makes now; 0 while it stands */
  perDay: number;
}

export interface Place {
  id: number;
  x: number;
  y: number;
  name: string;
}

export type Fix =
  /** a maker stands still; `good` is the input it lacks, `next` that input's own fix */
  | {
      kind: 'standing';
      at: Maker;
      why: Exclude<MakerState, 'running'>;
      good?: string;
      next?: Fix;
    }
  /** goods wait here that no train serves; `send` is the train to send for them */
  | { kind: 'haul'; at: Place; send?: TrainGoal }
  /** goods wait here and a train already out can take them: add the stop (`TrainLoop.serve`) */
  | { kind: 'serve'; at: Place; train: number; name: string }
  /** fill the dry trains from store (`TrainLoop.refuel`) */
  | { kind: 'refuel'; trains: number[] }
  /** `trains` stand out of `good` (none when it only runs low); `next` is what helps */
  | { kind: 'fuel'; good: string; trains: number[]; next: Fix }
  /**
   * The cheapest maker the game offers now. `lacking` is what the store is short of to build it
   * (absent when it can be paid), `next` the fix for the first of those.
   */
  | {
      kind: 'build';
      maker: 'station' | 'works';
      defId: string;
      lacking?: Cost;
      next?: Fix;
      /**
       * A works not yet built: it has to stand within `reach` tiles of a store, and `byTrain` says
       * that a train has to fetch what it makes from there.
       */
      store?: { reach: number; byTrain: boolean; depot?: boolean };
    }
  /** it is made, but too slowly: one more of this */
  | { kind: 'more'; maker: 'station' | 'works'; defId: string }
  /** the player's land has no free ground left for its maker: this chunk has, and `at` is the place */
  | { kind: 'land'; good: string; chunk: number; at: { x: number; y: number }; money: number }
  /** buy at the trade desk; fewer than short when the money or the room covers no more */
  | { kind: 'buy'; good: string; units: number; money: number }
  /** comes by itself; null when no rate is known yet (goods on their way) */
  | { kind: 'wait'; days: number | null }
  /** no money for it: sell some of a spare good at the trade desk */
  | { kind: 'sell'; good: string; units: number; money: number };

export interface SupplyAdvice {
  good: string;
  /** in the store the player spends from */
  have: number;
  /**
   * Net units a day into that store over its flow window (`windowFlow`), construction left out; a
   * window younger than a day counts as a whole day, so it never overstates.
   */
  perDay: number;
  /** days until `need` is there at `perDay`; 0 when it is, null when it is not coming */
  daysLeft: number | null;
  makers: Maker[];
  fix: Fix;
  /** a second way beside `fix`: buying the last of what is short */
  alternative?: Fix;
}

/** Whether a good is dealt in at the trade desk (`Commands.spotBuy`). */
function traded(good: string) {
  return CARGO.some((c) => c.id === good && c.class !== 'people' && inSupplyMode(c));
}

interface Found {
  maker: Maker;
  /** the key of the store or pile its output lands in; null for a station's own pile */
  into: string | null;
  station?: Station;
  building?: Building;
  /** a works' missing input and how much a batch takes */
  missing?: { good: string; need: number };
}

function findMakers(good: string, deps: SupplyDeps): Found[] {
  const out: Found[] = [];
  for (const s of deps.builder.stations) {
    const made = s.producedCargo();
    if (!made.includes(good)) continue;
    const pile = s.outlet ?? s.dock;
    const full = s.outlet
      ? s.outlet.get(good) >= s.outlet.cap(good) - 1e-6
      : s.totalStored() >= s.capacity - 1e-6;
    const state: MakerState = s.closed ? 'paused' : full ? 'full' : 'running';
    const perDay =
      state === 'running' ? (s.productionPerWeek * s.productionMul) / 7 / made.length : 0;
    out.push({
      maker: { kind: 'station', id: s.id, x: s.x, y: s.y, name: s.name, state, perDay },
      into: pile?.key ?? null,
      station: s,
    });
  }
  for (const [key, b] of deps.builder.buildings) {
    const def = buildingDef(b.id);
    const recipe = buildingRecipe(b);
    if (!recipe.out[good]) continue;
    const store = deps.stores.worksStore(b);
    let state: MakerState = 'running';
    let missing: Found['missing'];
    const shut = shutByWork(b.work, buildingLevel(b));
    const perWeek = shut ? 0 : effectiveRate(b, store);
    if (shut) state = 'paused';
    else if (!store) state = 'noStore';
    else if (!perWeek) {
      const full = Object.entries(recipe.out).some(([k, v]) => store.get(k) + v > store.cap(k));
      state = full ? 'full' : 'input';
      const short = Object.entries(recipe.in).find(([k, v]) => store.get(k) < v);
      if (!full && short) missing = { good: short[0], need: short[1] };
    }
    out.push({
      maker: {
        kind: 'works',
        id: key,
        x: b.x,
        y: b.y,
        name: def.name,
        state,
        perDay: (perWeek * recipe.out[good]) / 7,
      },
      into: store?.key ?? null,
      building: b,
      missing,
    });
  }
  return out;
}

/** The stations a scheduled stop names; with a good, only by trains with a wagon for it. */
function served(deps: SupplyDeps, good?: string): Set<number> {
  const takes = (t: Train) =>
    !good || t.mode !== 'schedule' || t.wagons.some((w) => w.def.accepts?.includes(good));
  return new Set(
    deps.fleet.trains.filter(takes).flatMap((t) => t.schedule.map((s) => s.stationId)),
  );
}

const placeOf = (s: Station): Place => ({ id: s.id, x: s.x, y: s.y, name: s.name });

/** Whether a train is out and working: not standing dry or stuck. */
function working(t: Train) {
  return t.state !== 'noFuel' && t.state !== 'stranded' && t.state !== 'noRoute';
}

/**
 * A train already out whose wagons take the good and whose rails lead to the station: it can be
 * given the stop. Null with none.
 */
export function carrierFor(station: Station, good: string, deps: SupplyDeps): Train | null {
  return (
    deps.fleet.trains.find((t) => {
      if (t.mode !== 'schedule' || !working(t) || t.depotId === null) return false;
      if (!t.wagons.some((w) => w.def.accepts?.includes(good))) return false;
      if (t.schedule.some((s) => s.stationId === station.id)) return false;
      if (deps.fleet.crowds(t, station)) return false;
      const depot = deps.builder.stationById(t.depotId);
      if (!depot) return false;
      const named = new Set(t.schedule.map((s) => s.stationId));
      // the line the train runs, not the depot's other one
      return deps.fleet
        .lines(depot)
        .some(
          (l) => l.stops.includes(station) && l.stops.some((s) => s !== depot && named.has(s.id)),
        );
    }) ?? null
  );
}

/** What fetches the good from the station: a train out, else one to send; null when neither can. */
function fetch(station: Station, good: string, deps: SupplyDeps): Fix | null {
  const t = carrierFor(station, good, deps);
  if (t) return { kind: 'serve', at: placeOf(station), train: t.id, name: t.name };
  for (const depot of deps.builder.stations) {
    if (!depot.def.depot || !canFetch(depot, station, good, deps)) continue;
    const send = suggestTrain(depot, deps as Parameters<typeof suggestTrain>[1]);
    if (send) return { kind: 'haul', at: placeOf(station), send };
  }
  return null;
}

/**
 * Whether this depot could send a train for the good to the station now: its rails lead there, and
 * an engine and a wagon for the good stand free. Without that "send a train" is no advice.
 */
function canFetch(depot: Station, station: Station, good: string, deps: SupplyDeps): boolean {
  const gauge = depot.def.gauge ?? 'regular';
  const free = (kind: 'loco' | 'wagon') =>
    deps.inventory.free(kind).filter((i) => gaugeOf(itemDef(i.defId)) === gauge);
  return (
    free('loco').length > 0 &&
    free('wagon').some((i) => carries(i.defId, good)) &&
    // the train the depot would suggest has to go there (it takes the depot's best line), and
    // must not be one that line has no room for
    !deps.fleet.lines(depot)[0]?.jams &&
    deps.fleet.autoSchedule(depot).some((s) => s.stationId === station.id)
  );
}

/** The fix for the largest pile of the good outside the spending store that no train calls at. */
function waiting(good: string, deps: SupplyDeps): Fix | null {
  // on Easy every good goes straight to the one stock
  if (gameMode() === 'easy') return null;
  const spend = deps.stores.selected?.key;
  const calls = served(deps, good);
  // a town's store is shared by its stations: one of them served is enough
  const reached = new Set<string>();
  for (const s of deps.builder.stations) {
    const key = (s.dock ?? s.outlet)?.key;
    if (key && calls.has(s.id)) reached.add(key);
  }
  let best: Fix | null = null;
  let most = 1;
  for (const s of deps.builder.stations) {
    if (calls.has(s.id)) continue;
    const pile = s.dock ?? s.outlet;
    if (pile && (pile.key === spend || reached.has(pile.key))) continue;
    // an outlet counts only for the station that makes the good
    const n = s.dock || s.producedCargo().includes(good) ? s.stored(good) : 0;
    const fix = n >= most ? fetch(s, good, deps) : null;
    if (fix) {
      best = fix;
      most = n;
    }
  }
  return best;
}

function carries(wagonId: string, good: string) {
  return !!WAGONS.find((w) => w.id === wagonId)?.accepts?.includes(good);
}

interface MakerDef {
  maker: 'station' | 'works';
  defId: string;
  cost: Cost;
}

/** The cheapest maker of the good this mode, supply set and age offer; null when none does. */
function cheapestDef(good: string, deps: SupplyDeps): MakerDef | null {
  const open = (d: { id: string; tier: number; supply?: 'simple' | 'full' }) =>
    d.tier <= deps.economy.tier && inSupplyMode(d) && offeredInMode(d);
  const price = (cost: Cost) =>
    Object.entries(cost).reduce((a, [k, v]) => a + v * cargoDef(k).price, 0);
  // `Builder.kindMul`: each further one of a kind costs a step more
  const full = (defId: string, cost: Cost) =>
    scaleCost(
      cost,
      rules.buildCostMul * (1 + rules.repeatCostStep * deps.builder.kindCount(defId)),
    );
  const all: MakerDef[] = [
    ...STATION_DEFS.filter(
      (d) => open(d) && d.produces.some((p) => p.cargo === good && p.level === 1),
    ).map((d) => ({ maker: 'station' as const, defId: d.id, cost: full(d.id, d.cost) })),
    ...content.buildings
      .filter((d) => open(d) && !!d.recipe.out[good])
      .map((d) => ({ maker: 'works' as const, defId: d.id, cost: full(d.id, d.cost) })),
  ];
  return all.sort((a, b) => price(a.cost) - price(b.cost))[0] ?? null;
}

interface Read {
  have: number;
  perDay: number;
}

function read(good: string, deps: SupplyDeps): Read {
  const store = deps.stores.selected;
  if (!store) return { have: 0, perDay: 0 };
  const f = store.windowFlow(good);
  const net = f.produced + f.trainsIn - f.consumed - f.trainsOut;
  return { have: store.get(good), perDay: f.days > 0 ? net / Math.max(1, f.days) : 0 };
}

/**
 * Whether the good is really on its way with nothing of it measured yet: a wagon has it aboard, a
 * maker puts it straight into the spending store, or a working train calls where it is made.
 */
function onItsWay(good: string, found: Found[], deps: SupplyDeps): boolean {
  const spend = deps.stores.selected?.key;
  const trains = deps.fleet.trains.filter(working);
  if (trains.some((t) => t.wagons.some((w) => w.cargo === good && w.amount > 0))) return true;
  return found.some(
    (f) =>
      f.maker.state === 'running' &&
      (f.into === spend ||
        trains.some(
          (t) =>
            t.wagons.some((w) => w.def.accepts?.includes(good)) &&
            t.schedule.some((s) => {
              const st = deps.builder.stationById(s.stationId);
              return !!st && (st === f.station || (!!st.dock && st.dock.key === f.into));
            }),
        )),
  );
}

/** Units of a good the money and the room take at the trade desk, at most `want`. */
function buyable(good: string, want: number, deps: SupplyDeps) {
  const store = deps.stores.selected;
  if (!store || !traded(good)) return null;
  const { buy } = deps.trade.spotQuote(good);
  const room = Math.floor(store.cap(good) - store.get(good));
  let units = Math.min(Math.ceil(want), room);
  if (buy > 0) units = Math.min(units, Math.floor(deps.economy.money / buy));
  // `Commands.spotBuy` never takes the last of the money
  if (units >= 1 && units * buy >= deps.economy.money) units--;
  return units >= 1 && deps.economy.canAfford(units * buy)
    ? { good, units, money: units * buy }
    : null;
}

/** A purchase is for the last pieces: at most this share of the need, unless money is plenty. */
const BUY_SHARE = 0.25;
const PLENTY = 8000;

function lastPieces(short: number, need: number, deps: SupplyDeps) {
  return short <= need * BUY_SHARE || deps.economy.money > PLENTY;
}

/**
 * The input a further works of this kind would stand for: the first of its recipe made more slowly
 * than the works there are and the new one take it, with little of it in store. Null with none.
 */
function starved(defId: string, deps: SupplyDeps): { good: string; need: number } | null {
  const def = content.buildings.find((b) => b.id === defId)!;
  for (const [input, batch] of Object.entries(def.recipe.in)) {
    let demand = (batch * def.perWeek) / 7;
    for (const b of deps.builder.buildings.values())
      demand += ((buildingRecipe(b).in[input] ?? 0) * buildingDef(b.id).perWeek) / 7;
    const supply = findMakers(input, deps).reduce((a, f) => a + f.maker.perDay, 0);
    const have = deps.stores.selected?.get(input) ?? 0;
    // a stock that feeds it that long is feed enough: the works is what to name
    if (have >= demand * SLOW_DAYS) continue;
    if (supply < demand * FED) return { good: input, need: have + demand * SLOW_DAYS };
  }
  return null;
}

/** Days a material may be waited for before the market is the quicker way. */
const PATIENCE = 1.5;
/** Money a purchase should leave behind. */
const MONEY_KEPT = 500;
/** What is sold last: what is built with and what trains and crews live on. */
const KEPT = ['food', 'water', 'coal', 'iron', 'wood', 'stone'];

/**
 * A sale that pays for `short` of `good`: the spare good worth the most. `held` is what the maker of
 * the good is built of: sold, it would only have to be bought back.
 */
function sale(
  good: string,
  short: number,
  deps: SupplyDeps,
  kept: string[],
  held: Cost,
): Fix | null {
  const store = deps.stores.selected;
  if (!store || !traded(good)) return null;
  const { buy } = deps.trade.spotQuote(good);
  let best: { good: string; units: number; money: number; worth: number } | null = null;
  for (const [id, all] of store.held()) {
    const n = all - (held[id] ?? 0);
    if (id === good || kept.includes(id) || !traded(id) || n < 1) continue;
    const { sell } = deps.trade.spotQuote(id);
    const worth = Math.floor(n) * sell;
    if (sell <= 0 || (best && worth <= best.worth)) continue;
    // enough to buy what is short and have money left, or all there is
    const price = short * buy - deps.economy.money;
    const units = Math.min(Math.floor(n), Math.floor(Math.max(0, price) / sell) + 1);
    best = { good: id, units, money: units * sell, worth };
  }
  return best && { kind: 'sell', good: best.good, units: best.units, money: best.money };
}

/** What a sale for money leaves of the food, water and coal that trains and crews live on. */
const LIVING_KEPT = 100;
/** And what each train out uses of them in some three days. */
const LIVING_PER_TRAIN = 80;

/** What a sale for money leaves of wood and stone each: the next yard and the works beside it. */
const BUILDING_KEPT = 120;

/** The least a sale toward a sum brings that it does not reach: less is not worth a press. */
const PART_SALE = 200;

/**
 * A sale that brings the player to `money`, out of what the store holds too much of: one good, the
 * one worth the most. Null when the player has the money, or all the spare goods together fall
 * short of it. `cost`, what the goal itself takes, is kept.
 * With `part` also a lot that brings the sum only nearer.
 */
export function saleForMoney(
  money: number,
  deps: Pick<SupplyDeps, 'economy' | 'stores' | 'trade'> & Partial<Pick<SupplyDeps, 'fleet'>>,
  cost: Record<string, number> = {},
  part = false,
): Extract<Fix, { kind: 'sell' }> | null {
  const store = deps.stores.selected;
  const short = money - deps.economy.money;
  if (!store || short <= 0) return null;
  let all = 0;
  let best: { good: string; units: number; sell: number } | null = null;
  const lives = LIVING_KEPT + LIVING_PER_TRAIN * (deps.fleet?.trains.length ?? 0);
  for (const [id, n] of store.held()) {
    if (!traded(id)) continue;
    const living = id === 'food' || id === 'water' || id === 'coal' ? lives : 0;
    const building = id === 'wood' || id === 'stone' ? BUILDING_KEPT : 0;
    const kept = living + building + (cost[id] ?? 0);
    const units = Math.floor(n - kept);
    const { sell } = deps.trade.spotQuote(id);
    if (units < 1 || sell <= 0) continue;
    all += units * sell;
    if (!best || units * sell > best.units * best.sell) best = { good: id, units, sell };
  }
  if (!best || (all < short && !(part && best.units * best.sell >= PART_SALE))) return null;
  const units = Math.min(best.units, Math.ceil(short / best.sell));
  return { kind: 'sell', good: best.good, units, money: units * best.sell };
}

/** Put up a warehouse, the store a works out of every store's reach lacks. */
function warehouseFix(deps: SupplyDeps): Fix | null {
  const def = STATION_DEFS.find((d) => d.stockpile && !d.depot && d.id === 'warehouse');
  if (!def || !offeredInMode(def) || def.tier > deps.economy.tier) return null;
  const cost = scaleCost(
    def.cost,
    rules.buildCostMul * (1 + rules.repeatCostStep * deps.builder.kindCount(def.id)),
  );
  const lacking = deps.stores.selected?.missing(cost) ?? {};
  return {
    kind: 'build',
    maker: 'station',
    defId: def.id,
    ...(Object.keys(lacking).length ? { lacking } : {}),
  };
}

/**
 * The first fix that applies and can be acted on, or comes by itself; null when the game gives no
 * way to the good from here. `seen` keeps a chain of inputs from going round.
 */
function fixFor(good: string, need: number, deps: SupplyDeps, seen: Set<string>): Fix | null {
  const { have, perDay } = read(good, deps);
  const short = need - have;
  if (short <= 0) return { kind: 'wait', days: 0 };
  const chain = new Set(seen).add(good);
  const deeper = (id: string, n: number) =>
    chain.size <= DEPTH && !chain.has(id) ? fixFor(id, n, deps, chain) : null;
  const found = findMakers(good, deps);
  const spend = deps.stores.selected;

  for (const f of found) {
    const { maker } = f;
    if (maker.state === 'input' && f.missing) {
      const { good: input, need: batch } = f.missing;
      // the input is in the spending store already: it only has to reach the works
      if ((spend?.get(input) ?? 0) >= batch)
        return { kind: 'standing', at: maker, why: 'input', good: input };
      const next = deeper(input, batch);
      if (next) return { kind: 'standing', at: maker, why: 'input', good: input, next };
    } else if (maker.state === 'full') {
      if (f.into === spend?.key) continue;
      const to = f.station ?? deps.builder.stations.find((v) => v.dock?.key === f.into);
      const next = to && fetch(to, good, deps);
      // no train can be given the stop or sent there (or one calls already): naming the full yard
      // would be no advice, so the next thing that helps is looked for
      if (!next) continue;
      return { kind: 'standing', at: maker, why: 'full', next };
    } else if (maker.state === 'noStore') {
      const next = warehouseFix(deps);
      return { kind: 'standing', at: maker, why: 'noStore', ...(next ? { next } : {}) };
    } else if (maker.state === 'paused') {
      // an upgrade ends by itself; a site waits for material, so it is no answer
      const work = f.station?.work ?? f.building?.work;
      if (work && !isSite(work)) return { kind: 'standing', at: maker, why: 'paused' };
    }
  }

  // a works that will run dry: nothing here makes what it burns, and little of it is left
  for (const { building } of found) {
    if (!building) continue;
    for (const [input, batch] of Object.entries(buildingRecipe(building).in)) {
      if ((spend?.get(input) ?? 0) >= batch * BATCHES_LEFT || findMakers(input, deps).length)
        continue;
      const next = deeper(input, batch * BATCHES_LEFT);
      if (next?.kind === 'build' || next?.kind === 'haul' || next?.kind === 'serve') return next;
    }
  }

  const pile = waiting(good, deps);
  if (pile) return pile;

  const def = cheapestDef(good, deps);
  const affordable = !!def && !!spend?.canAfford(def.cost);
  // what the next maker takes is not sold from under it
  const held: Cost = def ? def.cost : {};
  // what has arrived, not what a works could make
  const days = perDay > 0 ? short / perDay : null;
  // what the player's own trains and works use up faster than it is made does not come by waiting
  const arriving = days === null && onItsWay(good, found, deps);
  const coming = arriving && perDay > -DRAINED;
  const builder = deps.builder as unknown as Builder;
  const barren = def?.maker === 'station' && !hasGround(builder, def.defId);
  // lean ground of one's own gives way to land for sale, when the money is there
  const land = () => (def?.maker === 'station' ? landFix(good, def.defId, deps) : null);
  if (def && (affordable || barren)) {
    if (!found.length) {
      const fix = land();
      if (fix) return fix;
      if (!barren) return build(def);
    }
    // one more helps only where the ones there are do: a standing one, or one no train empties,
    // is not helped by a second
    const busy = found.every((f) => f.maker.state === 'running');
    if (busy && (days === null ? arriving && found.length < MAKERS_ENOUGH : days > SLOW_DAYS)) {
      const lack = def.maker === 'works' ? starved(def.defId, deps) : null;
      const fix = land();
      if (fix) return fix;
      if (!lack && !barren) return { kind: 'more', maker: def.maker, defId: def.defId };
      // a further works would only stand: more of its input comes first, and from a maker, not
      // the desk
      const next = lack && deeper(lack.good, lack.need);
      if (next && next.kind !== 'wait' && next.kind !== 'buy' && next.kind !== 'sell') return next;
    }
  }
  const bought = buyable(good, short, deps);
  // a purchase that would leave next to nothing comes after a sale of what is spare
  const rich = !!bought && deps.economy.money - bought.money >= MONEY_KEPT;
  // the maker comes first: the desk is for what is nearly there
  const last = lastPieces(short, need, deps);
  const slow = days === null ? !coming : days > PATIENCE;
  if (bought && rich && (last || slow) && bought.units >= short) return { kind: 'buy', ...bought };
  // what piles up pays for what is missing
  if (slow && chain.size === 1 && traded(good)) {
    const goal = deps.crafting.goal;
    const cost = goal ? goalPlan(goal, deps as unknown as GoalDeps).cost : {};
    const price = short * deps.trade.spotQuote(good).buy;
    const both = { ...cost };
    for (const [id, n] of Object.entries(held)) both[id] = (both[id] ?? 0) + n;
    const spare = saleForMoney(price + MONEY_KEPT, deps, { ...both, [good]: Infinity });
    if (spare) return spare;
  }
  if (days !== null || coming) return { kind: 'wait', days };
  if (def && spend && !affordable) {
    const lacking = spend.missing(def.cost);
    for (const [id, n] of Object.entries(lacking)) {
      const next = deeper(id, spend.get(id) + n);
      if (next) return { ...build(def), lacking, next };
    }
  }
  if (bought && rich && last && bought.units >= short / 2) return { kind: 'buy', ...bought };
  // spare goods first; what is built with and lived on only when there is nothing else to do
  return (
    sale(good, short, deps, KEPT, held) ??
    (bought ? { kind: 'buy', ...bought } : null) ??
    sale(good, short, deps, [], held) ??
    sale(good, short, deps, [], {})
  );
}

/** The chunk for sale with the best ground for this harvester, when its price leaves money to live on. */
function landFix(good: string, defId: string, deps: SupplyDeps): Fix | null {
  const builder = deps.builder as unknown as Builder;
  const at = landWorth(builder, defId);
  if (!at) return null;
  const chunk = builder.regions.regionIndex(at.x, at.y);
  const money = builder.regions.price(chunk);
  if (deps.economy.money - money < MONEY_KEPT) return null;
  return { kind: 'land', good, chunk, at: { x: at.x, y: at.y }, money };
}

/** Where a new works goes: beside the depot where `rules.depotWorksReach` says it may. */
function worksSite() {
  if (gameMode() === 'normal' && rules.depotWorksReach > 0)
    return { reach: rules.depotWorksReach, byTrain: false, depot: true };
  return { reach: rules.buildReach, byTrain: gameMode() !== 'easy' };
}

/** The fix that puts up a maker, with what a works needs beside it. */
function build(def: MakerDef): Extract<Fix, { kind: 'build' }> {
  return {
    kind: 'build',
    maker: def.maker,
    defId: def.defId,
    ...(def.maker === 'works' ? { store: worksSite() } : {}),
  };
}

export interface FuelTrouble {
  good: 'coal' | 'water';
  /** the trains that stand dry of it; none while it only runs low */
  trains: number[];
  fix: Extract<Fix, { kind: 'fuel' }>;
}

/**
 * What is wrong with the fleet's fuel: a train standing dry, or coal that lasts fewer than
 * `FUEL_DAYS` with none measured coming in. Null when nothing is, or nothing here helps. The fix:
 * fill the trains from store, else buy, else what brings the fuel.
 */
export function fuelTrouble(deps: SupplyDeps): FuelTrouble | null {
  const dry = deps.fleet.trains.filter((t) => t.state === 'noFuel');
  // a dry train's engines are off, so its rates read 0: the tanks say what it burns
  if (dry.length) {
    const good = dry.some((t) => t.coalCap > 0 && t.coal < 1)
      ? 'coal'
      : dry.some((t) => t.waterCap > 0 && t.water < 1)
        ? 'water'
        : null;
    return good && dryTrouble(good, dry, deps);
  }
  return lowTrouble('coal', deps) ?? lowTrouble('water', deps);
}

/**
 * What the player's store holds for the tanks: water, or whatever fires a boiler, as coal.
 * `liquid` is what the diesel engines take of their fuel first.
 */
function burnable(good: 'coal' | 'water', deps: SupplyDeps, liquid: number): number {
  const store = deps.stores.selected;
  if (!store) return 0;
  return good === 'coal' ? coalToFire(store, liquid) : store.get(good);
}

/** Trains that stand: fill them from store, else buy, else sell to buy, else what brings the fuel. */
function dryTrouble(good: 'coal' | 'water', dry: Train[], deps: SupplyDeps): FuelTrouble | null {
  const trains = dry.map((t) => t.id);
  const have = burnable(
    good,
    deps,
    dry.reduce((a, t) => a + 2 * t.oilCap, 0),
  );
  // carts fill every tank at twice the materials
  const want = dry.reduce((a, t) => a + 2 * (good === 'coal' ? t.coalCap : t.waterCap), 0);
  let next: Fix | null = null;
  if (have >= want) next = { kind: 'refuel', trains };
  else {
    const bought = buyable(good, want - have, deps);
    if (bought && bought.units >= want - have) next = { kind: 'buy', ...bought };
    else if (traded(good))
      next = saleForMoney((want - have) * deps.trade.spotQuote(good).buy, deps, {
        [good]: Infinity,
        // what fires the boilers itself is not sold to buy coal with
        ...Object.fromEntries(boilerGoods().map((id) => [id, Infinity])),
      });
  }
  // no money for the rest: what is there runs the trains part of the way
  if (!next && good === 'coal' && have > 0 && have >= want * cartShare())
    next = { kind: 'refuel', trains };
  next ??= fixFor(good, want, deps, new Set());
  if (!next || next.kind === 'wait') return null;
  return { good, trains, fix: { kind: 'fuel', good, trains, next } };
}

/** Days of fuel at which its first works is put up: some three to build it, the rest to spare. */
const EARLY_FUEL_DAYS = 8;
/** Fuel that lasts fewer than `FUEL_DAYS` with none measured coming in: its source is the step. */
function lowTrouble(good: 'coal' | 'water', deps: SupplyDeps): FuelTrouble | null {
  const have = deps.stores.selected?.get(good) ?? 0;
  // the goal's engine needs coal to set off with, or it stands before it has earned anything
  const goal = deps.crafting.goal;
  const tanks = goal && good === 'coal' ? Math.min(FIRST_COAL, deps.fleet.tankCoal(goal.locos)) : 0;
  // what fires in coal's place, in units of coal
  const other = burnable(good, deps, FUEL_DAYS * dieselPerDay(deps.fleet)) - have;
  const unfilled = tanks > 0 && have + other < tanks;
  // a pump is cheap and water has no other source: it is wanted while the store still has some
  const days = fuelDays(good, deps, good === 'coal');
  // with nothing here that makes it, its works is wanted while there is still time to put it up
  const least = findMakers(good, deps).length ? FUEL_DAYS : EARLY_FUEL_DAYS;
  if (!unfilled && (days >= least || read(good, deps).perDay > 0)) return null;
  const next = fixFor(good, unfilled ? tanks - other : have + 100, deps, new Set());
  if (!next || next.kind === 'wait') return null;
  // the market is for a train that stands, or for one that is built and cannot set off
  if (!unfilled && (next.kind === 'buy' || next.kind === 'sell')) return null;
  // nothing to press now: it does not stand before the goal, whose trains bring the material
  let last: Fix = next;
  while ('next' in last && last.next) last = last.next;
  if (last.kind === 'wait') return null;
  // nor does a handful of goods to sell: the goal's own step does more
  if (last.kind === 'sell' && last.money < PART_SALE) return null;
  return { good, trains: [], fix: { kind: 'fuel', good, trains: [], next } };
}

export function supplyAdvice(good: string, need: number, deps: SupplyDeps): SupplyAdvice {
  const { have, perDay } = read(good, deps);
  const found = findMakers(good, deps);
  let fix = fixFor(good, need, deps, new Set());
  if (!fix) {
    // nothing can be done from here but what would build it, once there is something to pay with
    const def = cheapestDef(good, deps);
    fix =
      def && cargoClass(good) !== 'people'
        ? { ...build(def), lacking: deps.stores.selected?.missing(def.cost) ?? def.cost }
        : { kind: 'wait', days: null };
  }
  // a train that stands dry comes before anything else
  const dry = fuelTrouble(deps);
  if (dry?.trains.length) fix = dry.fix;
  const short = need - have;
  const bought =
    !dry?.trains.length && lastPieces(short, need, deps) ? buyable(good, short, deps) : null;
  return {
    good,
    have,
    perDay,
    daysLeft: have >= need ? 0 : perDay > 0 ? (need - have) / perDay : null,
    makers: found.map((f) => f.maker),
    fix,
    ...(bought && bought.units >= short
      ? { alternative: { kind: 'buy' as const, ...bought } }
      : {}),
  };
}

/** The places to mark on the map for the goods a goal is short of. */
export function goalMakers(plan: GoalPlan, deps: SupplyDeps): (Maker & { good: string })[] {
  return plan.rows
    .filter((r) => r.short > 0)
    .flatMap((r) => findMakers(r.id, deps).map((f) => ({ ...f.maker, good: r.id })));
}
