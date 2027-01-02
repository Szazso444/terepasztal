import type { Cost } from '../data/content';
import type { Builder } from './build';
import { daySeconds, rules, weekSeconds } from './rules';
import { gameMode, hasGlobalStock } from './gameMode';
import { needsStore, type Building } from './buildings';
import type { Station } from './stations';
import type { Town, TownRegistry } from './towns';
import { CARGO, cargoWord } from './cargo';
import { STR } from '../strings';
import { chipToken } from './chipToken';

/** Resource ids that can be kept: every cargo plus stored power. */
export const RESOURCE_IDS: string[] = [
  ...CARGO.filter((c) => c.class !== 'people').map((c) => c.id),
  'power',
];

/** "30 wood, 10 stone" */
export function fmtCost(cost: Cost, mul = 1): string {
  const parts = Object.entries(cost)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${Math.ceil(v * mul)} ${cargoWord(k)}`);
  return parts.length ? parts.join(', ') : STR.build.free;
}
/**
 * A cost as amount-and-icon chips in one string (`src/sim/chipToken.ts`), for a message of the
 * simulation that the UI draws with icons. `fmtCost` is the same in words.
 */
export function fmtCostRich(cost: Cost, mul = 1): string {
  const parts = Object.entries(cost)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => chipToken({ id: k, amount: String(Math.ceil(v * mul)), short: false }));
  return parts.length ? parts.join(', ') : STR.build.free;
}
export function scaleCost(cost: Cost, mul: number): Cost {
  const out: Cost = {};
  for (const [k, v] of Object.entries(cost)) {
    const x = v * mul;
    out[k] = Math.ceil(x - Math.abs(x) * 1e-12);
  }
  return out;
}

/**
 * Where goods are kept. Replaces the one global stockpile: every town, every depot, every
 * warehouse outside a town and the power grid holds its own goods, and building, upkeep and trains
 * work on the store nearest to them. On Easy and Normal the depots keep none of their own: all of
 * them dock at the one global stock (`hasGlobalStock`), which towns, works and trains draw on for
 * what their own store lacks (`StoreRegistry.drawsFrom`). The callers (works, houses, trains, the
 * Builder) move goods in and out; the registry itself only settles the food of crews and residents
 * (`tickUpkeep`).
 */

/** What a caller needs of a place that keeps goods: a store, or one that draws on the stock too. */
export interface ResourceStore {
  /** the store's key */
  readonly key: string;
  readonly anchor: { x: number; y: number };
  readonly famine: boolean;
  get(id: string): number;
  cap(id: string): number;
  /** Every good held and how much of it. */
  held(): Iterable<[string, number]>;
  /**
   * Add up to the cap; returns the amount actually stored. `haul` marks goods a train brings in
   * (see `weeklyFlow`); `build` marks goods that come back from construction (a refund, the stone
   * of a dig), which the flows keep apart from production (see `windowFlow`).
   */
  add(id: string, amount: number, haul?: boolean, build?: boolean): number;
  /**
   * Take up to `amount`; `haul` marks goods a train carries off, `build` goods that go into
   * construction (a price paid, a site's delivery).
   */
  take(id: string, amount: number, haul?: boolean, build?: boolean): number;
  /**
   * Actual units received and spent in the last seven days; the goods a game began with are not.
   * Goods a train hauls (`haul`) count as received or spent only by their net: what is hauled in
   * shows as received, what is hauled out as spent, and a haul both ways cancels.
   */
  weeklyFlow(id: string): Flow;
  /**
   * The same book as `weeklyFlow`, kept for the top bar: over the last seven game days or, in a
   * game younger than that, the days there have been (`days`), with what went into construction
   * (`built`) apart from what was used, so a build never reads as consumption.
   */
  windowFlow(id: string): WindowFlow;
  canAfford(cost: Cost, mul?: number): boolean;
  /** What is missing to pay `cost` (empty when affordable). */
  missing(cost: Cost, mul?: number): Cost;
  /**
   * Pay all of `cost` or nothing; what it lacks of a good it buys counts as paid. `build` books
   * it as construction.
   */
  spend(cost: Cost, mul?: number, build?: boolean): boolean;
  /** Give back floor(v * mul) of each good, capped; what does not fit is lost. */
  refund(cost: Cost, mul?: number, build?: boolean): void;
  /** Does `take` buy what it lacks of this good (`StoreMarket`)? Only a drawing store can. */
  buys?(id: string): boolean;
}

/** Where what ran out is bought: the game's is the trade desk. */
export interface StoreMarket {
  /** whether this good is bought when it runs out */
  buys(id: string): boolean;
  /** buy `units`, paying for them; returns how many */
  buy(id: string, units: number): number;
}

/** What every store holds, store by store: `StoreRegistry.holdings`. */
export type Holdings = Map<string, Map<string, number>>;

/** Goods that moved into (`n` above zero) or out of one store, by its key. */
export interface GoodsMove {
  key: string;
  id: string;
  n: number;
}

/** Units received and spent over the last seven days. */
export interface Flow {
  produced: number;
  consumed: number;
}

/**
 * A good's book over the window the top bar reads: units received and used, what trains brought
 * and took away (by their net), what construction took and gave back, and the game days the
 * figures cover.
 */
export interface WindowFlow {
  produced: number;
  consumed: number;
  /** delivered by train, net of what the same trains took away */
  trainsIn: number;
  /** taken away by train, net of what they brought */
  trainsOut: number;
  /** went into construction, net of what came back from it; never below 0 */
  built: number;
  /** the part of `built` that went in since the game day began (net of what came back) */
  builtToday: number;
  /** game days the figures cover: 0 before anything is tracked, at most 7 */
  days: number;
}

/** What a store's log holds for a good: made and used up there, and hauled in and out by train. */
interface RawFlow extends Flow {
  hauledIn: number;
  hauledOut: number;
  /** taken for construction, and handed back from it (kept out of produced and consumed) */
  built: number;
  unbuilt: number;
}

/** The days of a week a window covers, and the most it ever does. */
const WINDOW_DAYS = 7;

/** The flow a reader sees: hauls count by their net, so a haul in and out again cancels. */
function netFlow(raw: RawFlow): Flow {
  const haul = raw.hauledIn - raw.hauledOut;
  return {
    produced: raw.produced + Math.max(0, haul),
    consumed: raw.consumed + Math.max(0, -haul),
  };
}

/** The game time the stores' flows are told by; the registry owns it and moves it on every step. */
interface FlowClock {
  time: number;
  /** off until the start goods are in or a save is loaded, so those do not count as received */
  tracking: boolean;
}

/** Quarter-day buckets keep the rolling history bounded even for continuous upkeep. */
const BUCKETS_PER_WEEK = 28;

/** What one store received and spent, in quarter-day buckets over the last week. */
class FlowLog {
  private flows = new Map<string, ({ at: number } & RawFlow)[]>();

  constructor(private clock: FlowClock | null) {}

  record(id: string, amount: number, kind: keyof RawFlow) {
    if (!this.clock?.tracking || amount <= 0) return;
    const buckets = this.flows.get(id) ?? [];
    const at = Math.floor(this.clock.time / (weekSeconds() / BUCKETS_PER_WEEK));
    let bucket = buckets[buckets.length - 1];
    if (!bucket || bucket.at !== at) {
      bucket = { at, produced: 0, consumed: 0, hauledIn: 0, hauledOut: 0, built: 0, unbuilt: 0 };
      buckets.push(bucket);
    }
    bucket[kind] += amount;
    while (buckets.length && buckets[0].at <= at - BUCKETS_PER_WEEK) buckets.shift();
    this.flows.set(id, buckets);
  }
  weekly(id: string): RawFlow {
    const total = { produced: 0, consumed: 0, hauledIn: 0, hauledOut: 0, built: 0, unbuilt: 0 };
    if (!this.clock) return total;
    const now = Math.floor(this.clock.time / (weekSeconds() / BUCKETS_PER_WEEK));
    for (const b of this.flows.get(id) ?? [])
      if (b.at > now - BUCKETS_PER_WEEK) {
        total.produced += b.produced;
        total.consumed += b.consumed;
        total.hauledIn += b.hauledIn;
        total.hauledOut += b.hauledOut;
        total.built += b.built;
        total.unbuilt += b.unbuilt;
      }
    return total;
  }
  /** What went into construction, net, in the calendar day the clock is in. */
  builtToday(id: string): number {
    if (!this.clock) return 0;
    const per = BUCKETS_PER_WEEK / WINDOW_DAYS;
    const today = Math.floor(
      Math.floor(this.clock.time / (weekSeconds() / BUCKETS_PER_WEEK)) / per,
    );
    let n = 0;
    for (const b of this.flows.get(id) ?? [])
      if (Math.floor(b.at / per) === today) n += b.built - b.unbuilt;
    return Math.max(0, n);
  }
  /** Game days the log has been kept for, at most the window; 0 while nothing is tracked. */
  days(): number {
    if (!this.clock?.tracking) return 0;
    return Math.min(WINDOW_DAYS, this.clock.time / daySeconds());
  }
  clear() {
    this.flows.clear();
  }
}

export type StoreKind = 'town' | 'depot' | 'warehouse' | 'grid' | 'global';

export interface StoreJSON {
  key: string;
  amounts: Record<string, number>;
  famine: boolean;
}

/** The arithmetic every store shares, over whatever `get`, `cap`, `add` and `take` hold. */
abstract class Ledger {
  abstract get(id: string): number;
  abstract add(id: string, amount: number, haul?: boolean, build?: boolean): number;
  abstract take(id: string, amount: number, haul?: boolean, build?: boolean): number;
  buys?(id: string): boolean;

  canAfford(cost: Cost, mul = 1) {
    return Object.entries(cost).every(([k, v]) => this.get(k) >= v * mul);
  }
  missing(cost: Cost, mul = 1): Cost {
    const out: Cost = {};
    for (const [k, v] of Object.entries(cost))
      if (this.get(k) < v * mul) out[k] = Math.ceil(v * mul - this.get(k));
    return out;
  }
  spend(cost: Cost, mul = 1, build = false) {
    const goods = Object.entries(cost);
    if (!goods.every(([k, v]) => this.get(k) >= v * mul || this.buys?.(k))) return false;
    for (const [k, v] of goods) this.take(k, v * mul, false, build);
    return true;
  }
  refund(cost: Cost, mul = 1, build = false) {
    for (const [k, v] of Object.entries(cost)) this.add(k, Math.floor(v * mul), false, build);
  }
}

/**
 * One place that keeps goods: a town, a depot, a warehouse outside every town, the grid, or the
 * global stock.
 */
export class Store extends Ledger implements ResourceStore {
  amounts = new Map<string, number>();
  famine = false;
  private log: FlowLog;

  constructor(
    public key: string,
    public kind: StoreKind,
    public anchor: { x: number; y: number },
    /** the cap per resource, read live so a level-up or a new warehouse counts at once */
    public capOf: (id: string) => number,
    /** the registry's clock; a store built on its own (a try-out copy) keeps no flows */
    clock: FlowClock | null = null,
  ) {
    super();
    this.log = new FlowLog(clock);
  }

  get(id: string) {
    return this.amounts.get(id) ?? 0;
  }
  cap(id: string) {
    return this.capOf(id);
  }
  weeklyFlow(id: string) {
    return netFlow(this.log.weekly(id));
  }
  windowFlow(id: string): WindowFlow {
    const raw = this.log.weekly(id);
    const haul = raw.hauledIn - raw.hauledOut;
    return {
      produced: raw.produced,
      consumed: raw.consumed,
      trainsIn: Math.max(0, haul),
      trainsOut: Math.max(0, -haul),
      built: Math.max(0, raw.built - raw.unbuilt),
      builtToday: this.log.builtToday(id),
      days: this.log.days(),
    };
  }
  /** the log as it is, hauls apart */
  rawFlow(id: string) {
    return this.log.weekly(id);
  }
  clearFlows() {
    this.log.clear();
  }
  held() {
    return this.amounts.entries();
  }
  add(id: string, amount: number, haul = false, build = false) {
    const cur = this.get(id);
    const n = Math.max(0, Math.min(amount, this.cap(id) - cur));
    this.amounts.set(id, cur + n);
    this.log.record(id, n, build ? 'unbuilt' : haul ? 'hauledIn' : 'produced');
    return n;
  }
  take(id: string, amount: number, haul = false, build = false) {
    const cur = this.get(id);
    const n = Math.max(0, Math.min(cur, amount));
    this.amounts.set(id, cur - n);
    this.log.record(id, n, build ? 'built' : haul ? 'hauledOut' : 'consumed');
    return n;
  }
}

/**
 * What a works runs from: its supplier for every good but power, which comes from and goes to the
 * grid. With no supplier it holds power alone (a hydro plant, a bridge, a substation). Its famine
 * is its supplier's.
 */
class WorksStore extends Ledger implements ResourceStore {
  constructor(
    readonly base: ResourceStore | null,
    readonly grid: ResourceStore,
  ) {
    super();
  }
  private of(id: string) {
    return id === 'power' ? this.grid : this.base;
  }
  get key() {
    return (this.base ?? this.grid).key;
  }
  get anchor() {
    return (this.base ?? this.grid).anchor;
  }
  get famine() {
    return this.base?.famine ?? false;
  }
  get(id: string) {
    return this.of(id)?.get(id) ?? 0;
  }
  cap(id: string) {
    return this.of(id)?.cap(id) ?? 0;
  }
  weeklyFlow(id: string) {
    return this.of(id)?.weeklyFlow(id) ?? { produced: 0, consumed: 0 };
  }
  windowFlow(id: string): WindowFlow {
    return (
      this.of(id)?.windowFlow(id) ?? {
        produced: 0,
        consumed: 0,
        trainsIn: 0,
        trainsOut: 0,
        built: 0,
        builtToday: 0,
        days: 0,
      }
    );
  }
  held() {
    const out = new Map<string, number>(this.base ? [...this.base.held()] : []);
    out.set('power', this.grid.get('power'));
    return out.entries();
  }
  add(id: string, amount: number, haul = false, build = false) {
    return this.of(id)?.add(id, amount, haul, build) ?? 0;
  }
  take(id: string, amount: number, haul = false, build = false) {
    return this.of(id)?.take(id, amount, haul, build) ?? 0;
  }
  buys(id: string) {
    return !!this.of(id)?.buys?.(id);
  }
}

/** A shortfall this small is the arithmetic's: nothing is bought for it. */
const MARKET_DUST = 1e-9;

/**
 * What a town, a works or a train draws on: its own store, behind it the stock while the mode has
 * one, and behind that the market once the game has one (`StoreRegistry.drawsFrom`). Goods come out
 * of the own store first and go in to it alone; its name, place, famine and flow are the own
 * store's. What it holds and its room count no goods the market could sell: only `take` and `spend`
 * buy, and only what `StoreMarket.buys` says yes to. Of any other good it takes what is there.
 */
export class DrawingStore extends Ledger implements ResourceStore {
  constructor(
    readonly own: ResourceStore,
    /** the stock; none for the stock itself, nor on Hard */
    readonly backing: ResourceStore | null,
    /** none for a try-out copy or an emergency delivery, which buy nothing */
    private readonly market: StoreMarket | null = null,
  ) {
    super();
  }
  get key() {
    return this.own.key;
  }
  get anchor() {
    return this.own.anchor;
  }
  get famine() {
    return this.own.famine;
  }
  get(id: string) {
    return this.own.get(id) + (this.backing?.get(id) ?? 0);
  }
  /**
   * The own store's cap, with what the backing holds on top as `get` counts it: `cap - get` stays
   * the own store's room, however much the stock holds, which is how `tickBuildings` reads room.
   */
  cap(id: string) {
    return this.own.cap(id) + (this.backing?.get(id) ?? 0);
  }
  weeklyFlow(id: string) {
    return this.own.weeklyFlow(id);
  }
  windowFlow(id: string) {
    return this.own.windowFlow(id);
  }
  held() {
    const out = new Map(this.own.held());
    for (const [id, n] of this.backing?.held() ?? []) out.set(id, (out.get(id) ?? 0) + n);
    return out.entries();
  }
  add(id: string, amount: number, haul = false, build = false) {
    return this.own.add(id, amount, haul, build);
  }
  take(id: string, amount: number, haul = false, build = false) {
    let got = this.own.take(id, amount, haul, build);
    if (this.backing && got < amount) got += this.backing.take(id, amount - got, haul, build);
    const short = amount - got;
    if (short > MARKET_DUST && this.market?.buys(id)) got += this.market.buy(id, short);
    return got;
  }
  buys(id: string) {
    return !!this.market?.buys(id);
  }
}

/** The store a store stands for: itself, or what a drawing store draws on first. */
function ownStore(r: ResourceStore): Store | undefined {
  if (r instanceof DrawingStore) return ownStore(r.own);
  return r instanceof Store ? r : undefined;
}

/**
 * A detached copy of what a store holds, with its caps read live from it: takes and adds on the
 * copy are tried out without touching the store (`Fleet.refuelAll` previews on one).
 */
export function previewOf(r: ResourceStore): Store {
  const copy = new Store(r.key, ownStore(r)?.kind ?? 'depot', r.anchor, (id) => r.cap(id));
  for (const [id, n] of r.held()) copy.amounts.set(id, n);
  return copy;
}

/** So little of a good that a store counts as holding what is asked (`shortOf`). */
const GOODS_DUST = 1e-6;

/** Game seconds the eaters at a store may go short before its famine is declared. */
const FAMINE_AFTER = 10;

/** What a registry reads: the placed stations and the towns they belong to. */
interface StoreDeps {
  builder: Builder;
  towns: TownRegistry;
}

/** A store the stations and towns call for. */
interface StoreSpec {
  key: string;
  kind: StoreKind;
  anchor: { x: number; y: number };
  capOf: (id: string) => number;
}

/**
 * Every store of a game, derived from the stations and towns by `refresh`. Keys: `town:<townId>`,
 * `st:<stationId>` (a depot, or a warehouse outside every town), `grid` and `global`.
 */
export class StoreRegistry {
  /** power only: the battery cap rises with every plant */
  readonly grid: Store;
  /**
   * The one stock of Easy and Normal, in the depots' place: their room added up, no power. It stands
   * nowhere; with no depot left it keeps its goods and takes no more. On Hard it is on no list.
   */
  readonly global: Store;
  /** a store's famine begins or ends (`tickUpkeep`) */
  onMessage: ((msg: string, kind: 'info' | 'warn' | 'good') => void) | null = null;
  private deps: StoreDeps | null = null;
  private clock: FlowClock = { time: 0, tracking: false };
  private stores = new Map<string, Store>();
  /** towns that have no store to put goods in (Normal), found by the last refresh */
  private unfounded = new Set<number>();
  /** the stores a load is about to fill, so that the refresh before it keeps their places */
  private arriving = new Set<string>();
  /** power plants at work, counted by the last refresh */
  private plants = 0;
  /** the levels of all depots added up, counted by the last refresh */
  private depotLevels = 0;
  /**
   * What the last refresh makes of a tile, worked out once and kept until the next (`townStore`,
   * `supplierFor`, `fuelSupplierFor`), and what each supplier's works run from (`worksStore`): the step asks them
   * for every house, crew and works.
   */
  private townAtTile = new Map<number, Store | null>();
  private townIdAtTile = new Map<number, number | null>();
  private depotAtTile = new Map<number, number>();
  private supplierAtTile = new Map<number, Store | null>();
  private fuelAtTile = new Map<number, Store | null>();
  private worksOf = new Map<ResourceStore, WorksStore>();
  /** what each own store draws on (`drawsFrom`), kept as `worksOf` is */
  private drawing = new Map<ResourceStore, DrawingStore>();
  private readonly gridWorks: WorksStore;
  /** game seconds the eaters at each store have gone short, by the store's key; not saved */
  private short = new Map<string, number>();
  /** the part of the last step's food each eating store took from stock, not bought */
  private fromStock = new Map<string, number>();
  /** the key of the store the player picked (`selected`); null for the start depot's */
  private selectedKey: string | null = null;
  private buyingAt: StoreMarket | null = null;

  constructor() {
    this.grid = new Store(
      'grid',
      'grid',
      { x: 0, y: 0 },
      (id) => (id === 'power' ? rules.powerCap + 100 * this.plants : 0),
      this.clock,
    );
    this.global = new Store(
      'global',
      'global',
      { x: 0, y: 0 },
      (id) =>
        id === 'power'
          ? 0
          : gameMode() === 'easy'
            ? rules.easyStockCap
            : rules.depotCap * this.depotLevels,
      this.clock,
    );
    this.stores.set(this.grid.key, this.grid);
    this.gridWorks = new WorksStore(null, this.grid);
  }

  private get d(): StoreDeps {
    if (!this.deps) throw new Error('StoreRegistry: attach() the builder and towns first');
    return this.deps;
  }

  attach(d: StoreDeps) {
    this.deps = d;
  }

  /**
   * Where what runs out is bought (`DrawingStore`). While it is null, as it stays unless the game or
   * a test sets one, nothing is. Setting it drops the drawing stores made for the one before.
   */
  get market(): StoreMarket | null {
    return this.buyingAt;
  }
  set market(m: StoreMarket | null) {
    this.buyingAt = m;
    this.drawing.clear();
    this.worksOf.clear();
  }

  /**
   * Re-derive the stores from the stations and towns, caps included. A store that survives keeps
   * its goods; the goods of one that is gone (its anchor removed, or a warehouse that joined a
   * town) go whole to its heir (`heirAt`), past the heir's cap too. They are lost only with no
   * store left but the grid. The global stock is on the list while the mode has one, and a depot's
   * own store is then not.
   */
  refresh() {
    const { builder, towns } = this.d;
    const want: StoreSpec[] = [];
    // what the caps derive from the stations is counted here once; a level-up or a new warehouse
    // takes effect at the next refresh
    this.plants = builder.plantCount();
    this.depotLevels = 0;
    const levels = this.townWarehouseLevels();
    // Easy keeps no town or warehouse store: the one stock is every place's
    const easy = gameMode() === 'easy';
    const waited = new Set(this.unfounded);
    this.unfounded.clear();
    for (const t of easy ? [] : towns.towns) {
      const hall = towns.station(t);
      if (!hall) continue;
      const key = `town:${t.id}`;
      // with a common stock to fall back on, a Townhouse alone is no store: that comes with the
      // Warehouse and the House that found the town. Goods a town held before it lost them stay,
      // for trains to take away, and no more join them
      const open = !hasGlobalStock() || towns.founded(t);
      if (!open) {
        this.unfounded.add(t.id);
        if (!this.holdsGoods(key)) continue;
      } else if (waited.has(t.id)) this.onMessage?.(STR.stores.townOpens(t.name), 'good');
      const townCap = !open ? 0 : rules.townStoreCap + rules.warehouseCap * (levels.get(t.id) ?? 0);
      want.push({
        key,
        kind: 'town',
        anchor: { x: hall.x, y: hall.y },
        capOf: (id) => (id === 'power' ? 0 : townCap),
      });
    }
    for (const s of builder.stations) {
      const anchor = { x: s.x, y: s.y };
      if (s.def.depot) {
        this.depotLevels += s.level;
        if (hasGlobalStock()) continue;
        want.push({
          key: stationKey(s),
          kind: 'depot',
          anchor,
          capOf: (id) => (id === 'power' ? 0 : rules.depotCap),
        });
      } else if (!easy && s.def.stockpile && !this.openTownAt(s.x, s.y)) {
        const level = s.level;
        want.push({
          key: stationKey(s),
          kind: 'warehouse',
          anchor,
          capOf: (id) => (id === 'power' ? 0 : rules.warehouseCap * level),
        });
      }
    }

    const old = this.stores;
    const next = new Map<string, Store>([[this.grid.key, this.grid]]);
    if (hasGlobalStock()) next.set(this.global.key, this.global);
    for (const w of want) {
      const have = old.get(w.key);
      if (have) {
        have.kind = w.kind;
        have.anchor = w.anchor;
        have.capOf = w.capOf;
        next.set(w.key, have);
      } else next.set(w.key, new Store(w.key, w.kind, w.anchor, w.capOf, this.clock));
    }
    this.stores = next;
    for (const key of [...this.short.keys()]) if (!next.has(key)) this.short.delete(key);
    this.forgetTiles();

    // goods handed to an heir are put in as they are, not received: no flow counts them
    for (const [key, gone] of old) {
      if (next.has(key)) continue;
      const heir = this.heirAt(key, gone.anchor);
      if (heir)
        for (const [id, n] of gone.amounts) if (n > 0) heir.amounts.set(id, heir.get(id) + n);
    }
    this.bindStations();
  }

  /** Drop what was kept of the old stores: the tiles' answers, the works' and the drawing stores. */
  private forgetTiles() {
    this.townAtTile.clear();
    this.townIdAtTile.clear();
    this.supplierAtTile.clear();
    this.fuelAtTile.clear();
    this.depotAtTile.clear();
    this.worksOf.clear();
    this.drawing.clear();
  }
  /** The stations learn where they dock, and a harvester in a town where its workers carry to. */
  private bindStations() {
    for (const s of this.d.builder.stations) {
      s.dock = this.dockOf(s);
      s.outlet = this.outletOf(s);
    }
  }

  /** Where a harvester's workers carry its goods: its town's store; on Easy all production goes to the stock. */
  private outletOf(s: Station): Store | null {
    if (gameMode() === 'easy') return s.def.produces.length ? this.global : null;
    return s.def.terrain ? this.townStore(s.x, s.y) : null;
  }

  /**
   * The store the player looks at, which the top bar shows and crafting, the market and the trade
   * desk use: the store the player picked last (a click on a town, a depot or a warehouse, or a depot
   * picked in the Fleet menu); while that store is gone, or none was picked, the start depot's; with no
   * depot, the first store there is. Null when there is no store but the grid. While the mode has
   * a global stock it is that, and there is no picking.
   */
  get selected(): ResourceStore | null {
    if (hasGlobalStock()) return this.global;
    const picked = this.selectedKey !== null ? this.stores.get(this.selectedKey) : undefined;
    return picked ?? this.startDepot() ?? [...this.stores.values()].find(hasPlace) ?? null;
  }
  set selected(r: ResourceStore | null) {
    if (hasGlobalStock()) return;
    this.selectedKey = r?.key ?? null;
  }
  /**
   * The stores the top bar steps through, one for each place goods are kept, in label order. The
   * grid is not one of them. While the mode has a global stock it alone is.
   */
  choices(): ResourceStore[] {
    return hasGlobalStock() ? [this.global] : this.placed();
  }
  /**
   * Every place goods are kept, for what tells the player a place is full (the notices, the
   * advisor): `choices`, and while the mode has a global stock also the town stores and
   * warehouses that stand beside it, which fill up and stop the production that feeds them.
   */
  places(): ResourceStore[] {
    return hasGlobalStock() ? [this.global, ...this.placed()] : this.placed();
  }
  /** Every store that stands somewhere, in label order. */
  private placed(): Store[] {
    return [...this.stores.values()]
      .filter(hasPlace)
      .sort((a, b) => this.label(a).localeCompare(this.label(b)));
  }
  /**
   * What a store holds with the grid's power beside it, as a works sees it (`worksStore`): the
   * top bar shows the selected store so, its power cell the grid's.
   */
  withGrid(base: ResourceStore): ResourceStore {
    let w = this.worksOf.get(base);
    if (!w) {
      w = new WorksStore(base, this.gridWorks.grid);
      this.worksOf.set(base, w);
    }
    return w;
  }
  /**
   * What whoever consumes at a store draws on: while the mode has a global stock the store with the
   * stock behind it, and with a market set the market behind that (`DrawingStore`), one for each
   * store until the next refresh. With no market the stock itself, and any store on Hard, are as
   * they are; with one they have the market behind them alone. None for none.
   */
  drawsFrom(own: ResourceStore | null): ResourceStore | null {
    if (!own) return null;
    const backing = hasGlobalStock() && own.key !== this.global.key ? this.global : null;
    if (!backing && !this.market) return own;
    let d = this.drawing.get(own);
    if (!d) {
      d = new DrawingStore(own, backing, this.market);
      this.drawing.set(own, d);
    }
    return d;
  }

  /** Every store, the grid first. */
  all(): Store[] {
    return [...this.stores.values()];
  }
  byKey(key: string): Store | undefined {
    return this.stores.get(key);
  }
  /**
   * The store of the town whose reach covers the tile (the nearest Townhouse when reaches overlap).
   * A whole tile's answer is kept until the next refresh.
   */
  townStore(x: number, y: number): Store | null {
    const k = tileKey(x, y);
    const have = this.townAtTile.get(k);
    if (have !== undefined) return have;
    const t = gameMode() === 'easy' ? this.d.towns.townAt(x, y) : this.openTownAt(x, y);
    const out =
      (t && (gameMode() === 'easy' ? this.global : this.stores.get(`town:${t.id}`))) || null;
    if (k >= 0) this.townAtTile.set(k, out);
    return out;
  }
  /** The town whose reach covers the tile, when it has a store for what is made there. */
  private openTownAt(x: number, y: number): Town | null {
    const t = this.d.towns.townAt(x, y);
    return t && !this.unfounded.has(t.id) ? t : null;
  }
  /** Whether the store only keeps what a town held before it lost its House or its Warehouse. */
  private isLeftover(key: string): boolean {
    return key.startsWith('town:') && this.unfounded.has(Number(key.slice(5)));
  }
  /** Whether the store of this key holds goods, or is about to (a load). */
  private holdsGoods(key: string): boolean {
    if (this.arriving.has(key)) return true;
    return [...(this.stores.get(key)?.amounts.values() ?? [])].some((n) => n > 1e-6);
  }
  /** The id of the town whose reach covers the tile, kept like `townStore`; null for none. */
  townIdAt(x: number, y: number): number | null {
    const k = tileKey(x, y);
    const have = this.townIdAtTile.get(k);
    if (have !== undefined) return have;
    const id = this.d.towns.townAt(x, y)?.id ?? null;
    if (k >= 0) this.townIdAtTile.set(k, id);
    return id;
  }
  /**
   * Where a station's goods go in and out: a depot's and a warehouse's own store; a Townhouse's,
   * and a warehouse's in a town, the town's. No other station has one. While the mode has a global
   * stock a depot's is that.
   */
  dockOf(st: Station): Store | null {
    if (st.def.depot)
      return hasGlobalStock() ? this.global : (this.stores.get(stationKey(st)) ?? null);
    // a Townhouse stands at the heart of its own town's reach
    if (gameMode() === 'easy') return st.def.id === 'town' || st.def.stockpile ? this.global : null;
    if (st.def.id === 'town') {
      // what an unfounded town still holds is taken from its Townhouse
      const t = this.d.towns.byStation(st.id);
      return (t && this.stores.get(`town:${t.id}`)) ?? null;
    }
    if (st.def.stockpile)
      return this.townStore(st.x, st.y) ?? this.stores.get(stationKey(st)) ?? null;
    return null;
  }
  /**
   * Stores within `range` tiles (Chebyshev) of the tile, nearest first; the grid and the global
   * stock stand nowhere, so they are not among them.
   */
  nearest(x: number, y: number, range = rules.buildReach): Store[] {
    const found: { s: Store; d: number }[] = [];
    for (const s of this.stores.values()) {
      if (!hasPlace(s) || this.isLeftover(s.key)) continue;
      const d = Math.max(Math.abs(s.anchor.x - x), Math.abs(s.anchor.y - y));
      if (d <= range) found.push({ s, d });
    }
    found.sort((a, b) => a.d - b.d || (a.s.key < b.s.key ? -1 : 1));
    return found.map((f) => f.s);
  }
  /**
   * Where a works or a crew at the tile gets its goods and food: its town's store, else the nearest
   * in reach. A whole tile's answer is kept until the next refresh.
   */
  supplierFor(x: number, y: number): Store | null {
    const k = tileKey(x, y);
    const have = this.supplierAtTile.get(k);
    if (have !== undefined) return have;
    const out =
      gameMode() === 'easy' ? this.global : (this.townStore(x, y) ?? this.nearest(x, y)[0] ?? null);
    if (k >= 0) this.supplierAtTile.set(k, out);
    return out;
  }
  /**
   * The tank of a coaling stage, a water tower or a supplied station at the tile, one that is no
   * depot or warehouse: its town's store, else the nearest store within `rules.fuelReach` tiles
   * (each store measured); else none, and it fills nothing. A whole tile's
   * answer is kept until the next refresh. While the mode has a global stock that fills it, in any
   * place.
   */
  fuelSupplierFor(x: number, y: number): Store | null {
    if (hasGlobalStock()) return this.global;
    const k = tileKey(x, y);
    const have = this.fuelAtTile.get(k);
    if (have !== undefined) return have;
    const out = this.townStore(x, y) ?? this.nearest(x, y, rules.fuelReach)[0] ?? null;
    if (k >= 0) this.fuelAtTile.set(k, out);
    return out;
  }
  /**
   * The store a works on the tile runs from: `supplierFor`, except on Normal with
   * `rules.depotWorksReach` set, where a tile in no town and within that many tiles of a depot,
   * nearer it than the store it would otherwise use, takes the global stock.
   */
  worksSupplier(x: number, y: number): Store | null {
    const own = this.supplierFor(x, y);
    const reach = rules.depotWorksReach;
    if (reach <= 0 || gameMode() !== 'normal' || this.townStore(x, y)) return own;
    const depot = this.depotDistance(x, y);
    if (depot > reach) return own;
    if (own && Math.max(Math.abs(own.anchor.x - x), Math.abs(own.anchor.y - y)) <= depot)
      return own;
    return this.global;
  }
  /** Tiles (Chebyshev) from the tile to the nearest depot; kept until the next refresh. */
  private depotDistance(x: number, y: number): number {
    const k = tileKey(x, y);
    const have = this.depotAtTile.get(k);
    if (have !== undefined) return have;
    let out = Infinity;
    for (const s of this.d.builder.stations)
      if (s.def.depot) out = Math.min(out, Math.max(Math.abs(s.x - x), Math.abs(s.y - y)));
    if (k >= 0) this.depotAtTile.set(k, out);
    return out;
  }
  /**
   * What a works runs from (`tickBuildings`): its supplier (`worksSupplier` its corner tile) and what
   * that draws on (`drawsFrom`), with power going to the grid. None when it has no supplier and
   * moves goods other than power; one that moves none (a hydro plant, a bridge) runs on the grid
   * alone.
   */
  worksStore(b: Building): ResourceStore | null {
    const base = this.drawsFrom(this.worksSupplier(b.x, b.y));
    if (!base) return needsStore(b) ? null : this.gridWorks;
    return this.withGrid(base);
  }

  /**
   * Food for one step of `gameDt` game seconds: the eaters at each store (residents and crews, as
   * the caller counts them) eat `rules.wheatPerCrew` a week each from it. A store short for more
   * than FAMINE_AFTER seconds is in famine; fed again, or with nobody left to eat there, it is out
   * of it. Both are told through `onMessage`, under the store's name.
   */
  tickUpkeep(gameDt: number, eaters: Map<ResourceStore, number>) {
    this.clock.time += gameDt;
    this.clock.tracking ||= gameDt > 0;
    this.fromStock.clear();
    const done = new Set<string>();
    for (const [at, n] of eaters) {
      done.add(at.key);
      this.feed(at, n, gameDt);
    }
    for (const s of this.stores.values()) {
      if (done.has(s.key)) continue;
      if (s.famine || this.short.has(s.key)) this.feed(s, 0, gameDt);
    }
  }
  private feed(at: ResourceStore, eaters: number, gameDt: number) {
    const need = (eaters * rules.wheatPerCrew * gameDt) / weekSeconds();
    if (need > 0) this.fromStock.set(at.key, Math.min(at.get('food'), need) / need);
    const got = at.take('food', need);
    if (need > 0 && got < need * 0.999) {
      const short = (this.short.get(at.key) ?? 0) + gameDt;
      this.short.set(at.key, short);
      if (at.famine || short <= FAMINE_AFTER) return;
      const own = ownStore(at);
      if (own) own.famine = true;
      this.onMessage?.(STR.stores.famine(this.label(at)), 'warn');
      return;
    }
    this.short.delete(at.key);
    if (!at.famine) return;
    const own = ownStore(at);
    if (own) own.famine = false;
    this.onMessage?.(STR.stores.fed(this.label(at)), 'good');
  }
  /**
   * How the eaters at a store fared in the last step: whether they went short, and the part of
   * their food that came out of stock rather than from the market.
   */
  fed(key: string): { short: boolean; fromStock: number } {
    return { short: this.short.has(key), fromStock: this.fromStock.get(key) ?? 0 };
  }
  /**
   * The store that pays `cost` for work at the tile: the nearest in reach that holds the whole of
   * it; while the mode has a global stock that, in any place, if it holds the whole of it.
   */
  payerFor(cost: Cost, x: number, y: number): ResourceStore | null {
    if (hasGlobalStock()) return this.global.canAfford(cost) ? this.global : null;
    return this.nearest(x, y).find((s) => s.canAfford(cost)) ?? null;
  }
  /** The store a check named as its payer (`payerFor`), paying for work at the tile. */
  payerOf(key: string, x: number, y: number, reach = rules.buildReach): ResourceStore | null {
    if (hasGlobalStock()) return key === this.global.key ? this.global : null;
    return this.nearest(x, y, reach).find((s) => s.key === key) ?? null;
  }
  /**
   * `payerFor` with no reach limit: the nearest store that holds the whole cost, however far;
   * while the mode has a global stock, that.
   */
  payerAnywhere(cost: Cost, x: number, y: number): ResourceStore | null {
    if (hasGlobalStock()) return this.global.canAfford(cost) ? this.global : null;
    return this.nearest(x, y, Infinity).find((s) => s.canAfford(cost)) ?? null;
  }

  /**
   * Begin the weekly flows over, once the start goods are in or a save is loaded (the goods a game
   * begins with are not received), including construction that was paused when it was saved.
   */
  beginFlowHistory() {
    for (const s of this.stores.values()) s.clearFlows();
    this.clock.time = 0;
    this.clock.tracking = true;
  }

  /** What every store holds now; two of these show what an action moved (`BuildLog`). */
  holdings(): Holdings {
    return new Map([...this.stores].map(([key, s]) => [key, new Map(s.amounts)]));
  }
  /**
   * The store that cannot give what `takes` ask of it, with what it is short of, or null when every
   * one can.
   */
  shortOf(takes: readonly GoodsMove[]): { store: ResourceStore; missing: Cost } | null {
    const asked = new Map<Store, Cost>();
    for (const t of takes) {
      const s = this.stores.get(t.key);
      if (!s) continue;
      const cost = asked.get(s) ?? {};
      cost[t.id] = (cost[t.id] ?? 0) + t.n;
      asked.set(s, cost);
    }
    for (const [store, cost] of asked) {
      const missing: Cost = {};
      for (const [id, n] of Object.entries(cost))
        if (store.get(id) + GOODS_DUST < n) missing[id] = Math.ceil(n - store.get(id));
      if (Object.keys(missing).length) return { store, missing };
    }
    return null;
  }
  /**
   * Take goods back off a store for an undo or a redo. As with goods handed to an heir, no flow
   * counts them.
   */
  withdraw(key: string, id: string, n: number) {
    const s = this.stores.get(key);
    if (s) s.amounts.set(id, s.get(id) - Math.min(n, s.get(id)));
  }
  /**
   * Put goods back into the store they came from for an undo or a redo, past its cap too, as they
   * were paid; no flow counts them. A store gone by then is followed by its heir (`heirAt`).
   */
  deposit(key: string, id: string, n: number) {
    const s = this.stores.get(key) ?? this.heirAt(key, this.placeOf(key));
    s?.amounts.set(id, s.get(id) + n);
  }

  /** Goods in every store together. */
  totals(): Map<string, number> {
    const out = new Map<string, number>();
    for (const s of this.stores.values())
      for (const [id, n] of s.amounts) if (n > 0) out.set(id, (out.get(id) ?? 0) + n);
    return out;
  }
  /** The town's name or the station's. */
  label(r: ResourceStore): string {
    const { towns, builder } = this.d;
    if (r.key === this.grid.key) return STR.stores.grid;
    if (r.key === this.global.key) return STR.stores.global;
    const id = Number(r.key.slice(r.key.indexOf(':') + 1));
    if (r.key.startsWith('town:')) return towns.byId(id)?.name ?? r.key;
    return builder.stationById(id)?.name ?? r.key;
  }

  toJSON(): StoreJSON[] {
    return this.all().map((s) => ({
      key: s.key,
      amounts: Object.fromEntries(s.amounts),
      famine: s.famine,
    }));
  }
  /**
   * Restore goods and famine, in place of whatever the stores held. Call it once the stations and
   * towns are loaded: the stores are derived from them first. A saved store with no place of its
   * own now (a warehouse a town took in, a station that went, the stockpile the step from v20 found
   * no place for) hands its goods and famine to its heir (`heirAt` its place). A load keeps every
   * good it brings, past the caps too.
   */
  load(list: StoreJSON[]) {
    this.arriving = new Set(
      list
        .filter((j) => typeof j?.key === 'string' && [...savedGoods(j)].some(([, n]) => n > 1e-6))
        .map((j) => j.key),
    );
    this.refresh();
    this.arriving.clear();
    for (const s of this.stores.values()) {
      s.amounts.clear();
      s.famine = false;
    }
    const homeless: StoreJSON[] = [];
    for (const j of list) {
      // an entry that is no store, in a file no version wrote, is passed over
      if (typeof j?.key !== 'string') continue;
      const s = this.stores.get(j.key);
      if (!s) homeless.push(j);
      else {
        for (const [id, n] of savedGoods(j)) s.amounts.set(id, n);
        s.famine = !!j.famine;
      }
    }
    for (const j of homeless) {
      const heir = this.heirAt(j.key, this.placeOf(j.key));
      if (!heir) continue;
      for (const [id, n] of savedGoods(j)) heir.amounts.set(id, heir.get(id) + n);
      if (j.famine) heir.famine = true;
    }
  }
  /**
   * Forget every store, what each held, the grid's and the global stock's goods and every famine
   * and shortage, so that a load starts from nothing, whatever game ran before it. The stations
   * bring their stores back at the next `refresh` (`load` runs one).
   */
  clear() {
    this.stores = new Map([[this.grid.key, this.grid]]);
    for (const s of [this.grid, this.global]) {
      s.amounts.clear();
      s.clearFlows();
      s.famine = false;
    }
    this.clock.time = 0;
    this.clock.tracking = false;
    this.selectedKey = null;
    this.short.clear();
    this.forgetTiles();
    this.plants = 0;
    this.depotLevels = 0;
  }
  /**
   * The store that takes the goods of the store `key` names, with no place of its own any more
   * (`refresh`, `load`), so that none are lost: the town store that covers `at`, else the nearest
   * store in reach, else the nearest at any distance; a store of no place at all (a station that
   * went, a key of no place) the start depot's, else the first store there is. While the mode has
   * a global stock that takes those in the start depot's place, and whatever a depot held. Undefined
   * only with no store but the grid.
   */
  private heirAt(key: string, at: { x: number; y: number } | null): Store | undefined {
    const place = hasGlobalStock() && this.namesDepot(key) ? null : at;
    // the nearest at any distance is the nearest in reach when there is one
    const near =
      place && (this.townStore(place.x, place.y) ?? this.nearest(place.x, place.y, Infinity)[0]);
    if (near) return near;
    if (hasGlobalStock()) return this.global;
    return this.startDepot() ?? [...this.stores.values()].find(hasPlace);
  }
  /** Whether a store key is a standing depot's. */
  private namesDepot(key: string) {
    if (!key.startsWith('st:')) return false;
    return !!this.d.builder.stationById(Number(key.slice(3)))?.def.depot;
  }
  /** The start depot's store: the first depot store in registry order. */
  private startDepot(): Store | undefined {
    return [...this.stores.values()].find((s) => s.kind === 'depot');
  }
  /** Where the station or the Townhouse a store key names stands; null for a key of no place. */
  private placeOf(key: string): { x: number; y: number } | null {
    const { builder, towns } = this.d;
    const id = Number(key.slice(key.indexOf(':') + 1));
    if (key.startsWith('st:')) return builder.stationById(id) ?? null;
    const t = key.startsWith('town:') ? towns.byId(id) : undefined;
    return (t && towns.station(t)) ?? null;
  }

  /** Warehouse levels in each town's reach (town id to sum): they raise its cap. */
  private townWarehouseLevels() {
    const { builder, towns } = this.d;
    const out = new Map<number, number>();
    for (const s of builder.stations) {
      const t = s.def.stockpile ? towns.townAt(s.x, s.y) : null;
      if (t) out.set(t.id, (out.get(t.id) ?? 0) + s.level);
    }
    return out;
  }
}

/** Whether a store stands somewhere: the grid and the global stock do not. */
function hasPlace(s: Store) {
  return s.kind !== 'grid' && s.kind !== 'global';
}

/** The goods a saved store holds: every finite amount above nothing. */
function savedGoods(j: StoreJSON): [string, number][] {
  const amounts: unknown = j.amounts;
  if (typeof amounts !== 'object' || amounts === null) return [];
  return Object.entries(amounts).filter(
    (e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] > 0,
  );
}

function stationKey(s: Station) {
  return `st:${s.id}`;
}

/** A whole tile on the map as one number; -1 for anything else, which is then not kept. */
function tileKey(x: number, y: number) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < 65536
    ? y * 65536 + x
    : -1;
}
