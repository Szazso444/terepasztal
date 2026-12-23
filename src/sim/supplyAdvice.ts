/**
 * Where a good the player is short of comes from, and the one thing that would help. Typed data
 * only; the screens word it.
 */
import { content, type Cost } from '../data/content';
import { itemDef, WAGONS } from '../gacha/items';
import { buildingDef, buildingRecipe, effectiveRate, type Building } from './buildings';
import { CARGO, cargoClass, cargoDef } from './cargo';
import { gameMode, offeredInMode } from './gameMode';
import { gaugeOf } from './compat';
import { STATION_DEFS, type Station } from './stations';
import { scaleCost } from './stores';
import { rules } from './rules';
import { inSupplyMode } from './supply';
import { isSite } from './upgrade';
import type { GoalPlan, LoopDeps } from './trainGoal';
import type { Train } from './trains';

export type SupplyDeps = Pick<
  LoopDeps,
  'builder' | 'fleet' | 'inventory' | 'economy' | 'stores' | 'trade'
>;

/** A good made longer than this from now is worth a further maker. */
const SLOW_DAYS = 3;
/** How many inputs down a standing works or an unaffordable maker is followed. */
const DEPTH = 2;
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
  /** goods wait here that no train serves */
  | { kind: 'haul'; at: Place }
  /**
   * The cheapest maker the game offers now. `lacking` is what the store is short of to build it
   * (absent when it can be paid), `next` the fix for the first of those.
   */
  | { kind: 'build'; maker: 'station' | 'works'; defId: string; lacking?: Cost; next?: Fix }
  /** it is made, but too slowly: one more of this */
  | { kind: 'more'; maker: 'station' | 'works'; defId: string }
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
    const perWeek = b.work ? 0 : effectiveRate(b, store);
    if (b.work) state = 'paused';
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

/**
 * Whether the depot could send a train for the good to this station now: its rails lead there, and
 * an engine and a wagon for the good stand free. Without that "send a train" is no advice.
 */
function canFetch(station: Station, good: string, deps: SupplyDeps): boolean {
  return deps.builder.stations.some((depot) => {
    if (!depot.def.depot) return false;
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
  });
}

/** The largest pile of the good outside the spending store that no train calls at. */
function waiting(good: string, deps: SupplyDeps): Station | null {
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
  let best: Station | null = null;
  let most = 1;
  for (const s of deps.builder.stations) {
    if (calls.has(s.id)) continue;
    const pile = s.dock ?? s.outlet;
    if (pile && (pile.key === spend || reached.has(pile.key))) continue;
    // an outlet counts only for the station that makes the good
    const n = s.dock || s.producedCargo().includes(good) ? s.stored(good) : 0;
    if (n >= most && canFetch(s, good, deps)) {
      best = s;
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

/** Units a day the running makers send on to the spending store, straight or by a train. */
function comingPerDay(found: Found[], deps: SupplyDeps): number {
  const spend = deps.stores.selected?.key;
  const calls = served(deps);
  return found
    .filter(
      (f) =>
        f.into === spend ||
        deps.builder.stations.some(
          (s) => calls.has(s.id) && (s === f.station || (s.dock && s.dock.key === f.into)),
        ),
    )
    .reduce((a, f) => a + f.maker.perDay, 0);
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

/** A sale that pays for some of `good`: the spare good worth the most. */
function sale(good: string, deps: SupplyDeps): Fix | null {
  const store = deps.stores.selected;
  if (!store || !traded(good)) return null;
  const { buy } = deps.trade.spotQuote(good);
  let best: { good: string; units: number; money: number; worth: number } | null = null;
  for (const [id, n] of store.held()) {
    if (id === good || !traded(id) || n < 1) continue;
    const { sell } = deps.trade.spotQuote(id);
    const worth = Math.floor(n) * sell;
    if (sell <= 0 || (best && worth <= best.worth)) continue;
    // enough to buy one unit and have money left, or all there is
    const units = Math.min(
      Math.floor(n),
      Math.floor(Math.max(0, buy - deps.economy.money) / sell) + 1,
    );
    best = { good: id, units, money: units * sell, worth };
  }
  return best && { kind: 'sell', good: best.good, units: best.units, money: best.money };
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
      if (f.into !== spend?.key) return { kind: 'standing', at: maker, why: 'full' };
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
      if (next?.kind === 'build' || next?.kind === 'haul') return next;
    }
  }

  const pile = waiting(good, deps);
  if (pile) return { kind: 'haul', at: { id: pile.id, x: pile.x, y: pile.y, name: pile.name } };

  const def = cheapestDef(good, deps);
  const affordable = !!def && !!spend?.canAfford(def.cost);
  const coming = perDay > 0 ? perDay : comingPerDay(found, deps);
  const days = coming > 0 ? short / coming : null;
  if (def && affordable) {
    if (!found.length) return { kind: 'build', maker: def.maker, defId: def.defId };
    if (days === null || days > SLOW_DAYS)
      return { kind: 'more', maker: def.maker, defId: def.defId };
  }
  const bought = buyable(good, short, deps);
  if (bought && bought.units >= short) return { kind: 'buy', ...bought };
  if (days !== null) return { kind: 'wait', days };
  if (bought) return { kind: 'buy', ...bought };
  if (def && spend && !affordable) {
    const lacking = spend.missing(def.cost);
    for (const [id, n] of Object.entries(lacking)) {
      const next = deeper(id, spend.get(id) + n);
      if (next) return { kind: 'build', maker: def.maker, defId: def.defId, lacking, next };
    }
  }
  return sale(good, deps);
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
        ? {
            kind: 'build',
            maker: def.maker,
            defId: def.defId,
            lacking: deps.stores.selected?.missing(def.cost) ?? def.cost,
          }
        : { kind: 'wait', days: null };
  }
  return {
    good,
    have,
    perDay,
    daysLeft: have >= need ? 0 : perDay > 0 ? (need - have) / perDay : null,
    makers: found.map((f) => f.maker),
    fix,
  };
}

/** The places to mark on the map for the goods a goal is short of. */
export function goalMakers(plan: GoalPlan, deps: SupplyDeps): (Maker & { good: string })[] {
  return plan.rows
    .filter((r) => r.short > 0)
    .flatMap((r) => findMakers(r.id, deps).map((f) => ({ ...f.maker, good: r.id })));
}
