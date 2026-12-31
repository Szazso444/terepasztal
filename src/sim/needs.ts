/**
 * What the people of a house use beyond their own living: a house of level L uses the needs of the
 * levels 1 to L (`src/data/needs.json`). Each step they are drawn from what the house's town store
 * draws on (power from the grid), summed per store, so the cost does not grow with the houses; the
 * residents pay for what came out of stock into one hourly sum. Food is the exception: only
 * `StoreRegistry.tickUpkeep` eats it, and this module only reads how that went.
 *
 * `rules.needsMul` scales every need but food; at 0 there are no needs at all: nothing is drawn,
 * counted or paid.
 */
import needsJson from '../data/needs.json';
import houseJson from '../data/houses.json';
import { CARGO, cargoDef, cargoName } from './cargo';
import { isHiddenAge } from './ages';
import { MARKET_DAY_PAY_MUL, hasResearch, isMarketDay, researchMul } from './researchEffects';
import { rules, daySeconds, weekSeconds } from './rules';
import { seasonOf, type Season } from './weather';
import { STR } from '../strings';
import type { Economy } from './economy';
import type { House, HouseRegistry } from './houses';
import type { ResourceStore, StoreRegistry } from './stores';
import type { Town, TownRegistry } from './towns';

export interface NeedDef {
  id: string;
  /** a cargo id, or `power` */
  good: string;
  /** the lowest house level that uses it */
  fromLevel: number;
  /** units per resident a week; absent for food, which `rules.wheatPerCrew` sets */
  perWeek?: number;
  /** factor on `perWeek` in each season; absent = 1 all year */
  season?: Record<Season, number>;
  /** the base price of a good that is no cargo (power) */
  price?: number;
}

/** A share of what was asked that counts as met. */
export const MET_SHARE = 0.9;
/** The share of a day the met share is smoothed over, so batches of goods do not flicker. */
const SMOOTH_DAYS = 0.25;
/** Days a need goes unmet before nobody moves in. */
export const STALL_DAYS = 1;
/** Days a need goes unmet before residents leave. */
export const LEAVE_DAYS = 3;
/** The part of a house's residents that leave a day, at least one. */
const LEAVE_SHARE = 0.1;
/**
 * The price a resident pays against the base price, by the days of stock the store holds: straight
 * lines between these points, level outside them.
 */
const PRICE_BANDS: readonly (readonly [number, number])[] = [
  [1, 1.5],
  [2, 1],
  [4, 1],
  [5, 0.7],
];

const SEASON_NAMES: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

/** Problems with a needs table as `src/data/needs.json` holds it; empty means valid. */
export function needsProblems(defs: unknown, levels: number): string[] {
  if (!Array.isArray(defs)) return ['needs: must be a list'];
  const out: string[] = [];
  const seen = new Set<unknown>();
  const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  for (const [i, d] of (defs as Record<string, unknown>[]).entries()) {
    const at = (p: string) => out.push(`need ${String(d?.id ?? i)}: ${p}`);
    if (!d || typeof d !== 'object') {
      at('must be an object');
      continue;
    }
    if (typeof d.id !== 'string' || !d.id || seen.has(d.id)) at('needs an id of its own');
    seen.add(d.id);
    if (typeof d.good !== 'string' || !d.good) at('needs a good');
    const l = d.fromLevel;
    if (!Number.isInteger(l) || (l as number) < 1 || (l as number) > levels)
      at(`fromLevel must be a level from 1 to ${levels}`);
    if (d.good === 'food' ? d.perWeek !== undefined : !positive(d.perWeek))
      at(d.good === 'food' ? 'food is set by the rules' : 'perWeek must be above 0');
    if (d.good === 'power' && !positive(d.price)) at('price must be above 0');
    const s = d.season as Record<string, unknown> | undefined;
    if (
      s !== undefined &&
      !SEASON_NAMES.every((n) => typeof s[n] === 'number' && (s[n] as number) >= 0)
    )
      at('season needs a factor of 0 or more for each season');
  }
  return out;
}

const problems = needsProblems(needsJson, houseJson.capacity.length);
if (problems.length) throw new Error(problems.join('; '));
export const NEEDS = needsJson as NeedDef[];

/** The factor a season puts on a need; with the card Tiled Stove winter heats like autumn. */
export function seasonUse(n: NeedDef, season: Season): number {
  if (n.id === 'power' && hasResearch('saver_lamps')) return (n.season?.[season] ?? 1) / 2;
  const factor = n.season?.[season] ?? 1;
  return n.id === 'heating' && season === 'winter' && hasResearch('tiled_stove')
    ? Math.min(factor, n.season?.autumn ?? 1)
    : factor;
}

/** The price factor at `days` of stock. */
export function stockPriceMul(days: number): number {
  let [d0, m0] = PRICE_BANDS[0];
  if (days <= d0) return m0;
  for (const [d1, m1] of PRICE_BANDS) {
    if (days <= d1) return d1 === d0 ? m1 : m0 + ((m1 - m0) * (days - d0)) / (d1 - d0);
    [d0, m0] = [d1, m1];
  }
  return m0;
}

/** The goods a house of `level` asks for, food first: cargo ids, or `power`. */
export function goodsAt(level: number): string[] {
  return NEEDS.filter((n) => n.fromLevel <= level && asked(n)).map((n) => n.good);
}

/** Whether anything asks for this need yet: its good exists and its age is not hidden. */
function asked(n: NeedDef) {
  if (n.good === 'power') return true;
  const c = CARGO.find((d) => d.id === n.good);
  return !!c && !isHiddenAge(c.tier ?? 0);
}

/** One need of a town or a house, for the panels. */
export interface NeedRow {
  id: string;
  cargo: string;
  /** units a week the residents that have the need use now */
  perWeek: number;
  /** the smoothed share of it they get, 0 to 1 */
  share: number;
  met: boolean;
  /** residents that have the need */
  residents: number;
  /** days the store lasts at what its houses use; null while they use none */
  days: number | null;
  /** what a resident pays for a unit now */
  pricePerUnit: number;
}

export interface NeedsJSON {
  /** [store key, need id, share], the shares below 1 */
  shares: [string, string, number][];
  /** [town id, need id, days short]; from `STALL_DAYS` on the player is told (`shortTowns`) */
  short: [number, string, number][];
  /** towns the player has been told people are leaving */
  left: number[];
  /** what the residents owe and has not been credited yet, and when it next is */
  owed: number;
  payAt: number;
}

interface Deps {
  houses: HouseRegistry;
  stores: () => StoreRegistry;
  towns: TownRegistry;
  say: (msg: string) => void;
}

/** The finished houses that draw on one town store. */
interface Group {
  store: ResourceStore;
  /** residents by house level (index 1 up), all of them and those with current */
  all: number[];
  lit: number[];
  /** which of the needs asked (`Needs.asked`) the store gives a met share of */
  fed: boolean[];
}

/** A finished house with a town store. */
interface Home {
  h: House;
  group: Group;
  current: boolean;
}

/** What the houses of a moment use. */
interface Census {
  /** the needs that have a good to ask for */
  asked: NeedDef[];
  /** `homes` is a pool kept from step to step: only its first `nHomes` are this step's */
  homes: Home[];
  nHomes: number;
  groups: Group[];
}

/** What is drawn from one store for one need: the grid's power is one for every town. */
interface Draw {
  need: NeedDef;
  store: ResourceStore;
  residents: number;
}

export class Needs {
  /** where the calendar day is read from; the sim step sets it */
  dayOf: () => number = () => 1;
  private shares = new Map<string, number>();
  /** last step's `shares`, cleared and filled as the next one so that a step builds no map */
  private spare = new Map<string, number>();
  /** `store key|need id` and `town id|need id`, built once rather than every step */
  private keys = new Map<string, Map<string, string>>();
  private townKeys = new Map<number, Map<string, string>>();
  /** what one step works with, kept so that a step makes no object per house */
  private homes: Home[] = [];
  private groups = new Map<ResourceStore, Group>();
  private groupList: Group[] = [];
  private seen = new Set<Group>();
  private draws = new Map<string, Draw>();
  private lacking = new Map<number, { town: Town; need: NeedDef }>();
  private unmetTowns = new Set<number>();
  private short = new Map<string, { town: number; need: string; days: number }>();
  private left = new Set<number>();
  private owed = 0;
  private payAt = 0;

  constructor(private readonly d: Deps) {}

  get on() {
    return rules.needsMul > 0;
  }

  /** Nobody moves into a house that has gone without for `STALL_DAYS`. */
  stalled(h: House) {
    return this.on && (h.unmetDays ?? 0) >= STALL_DAYS && !!this.d.houses.store(h);
  }
  /** Has the house had all its needs for long enough to rise a level? */
  ready(h: House) {
    return !this.on || !this.d.houses.store(h) || (h.metDays ?? 0) >= 1;
  }
  /** Why the house may not rise yet, naming a good that is short; null when it may. */
  refusal(h: House): string | null {
    if (this.ready(h)) return null;
    const [good] = this.lacks(h);
    return good ? STR.needs.upgradeShort(cargoName(good)) : STR.needs.upgradeWait;
  }

  /**
   * The good a level above would ask for that the house could not be given, or null: current that
   * reaches it with some in the grid, or a week of the good for the full house in its store.
   */
  missingFor(h: House, level: number): string | null {
    const store = this.d.houses.store(h);
    if (!this.on || !store) return null;
    const people = this.d.houses.cfg.capacity[level - 1] ?? 0;
    for (const n of NEEDS) {
      if (n.fromLevel <= h.level || n.fromLevel > level || !asked(n)) continue;
      const held = this.drawn(n, store).get(n.good);
      const there =
        n.good === 'power' ? held > 0 && this.current(h) : held >= people * this.rate(n);
      if (!there) return n.good;
    }
    return null;
  }

  /** Units a resident uses a week, this season. */
  private rate(n: NeedDef) {
    if (n.good === 'food') return rules.wheatPerCrew;
    return n.perWeek! * rules.needsMul * this.seasonFactor(n);
  }
  private seasonFactor(n: NeedDef) {
    return seasonUse(n, seasonOf(this.dayOf()));
  }
  private drawn(n: NeedDef, store: ResourceStore) {
    return n.good === 'power' ? this.d.stores().grid : store;
  }
  private shareKey(n: NeedDef, store: ResourceStore) {
    const at = this.drawn(n, store).key;
    let byNeed = this.keys.get(at);
    if (!byNeed) this.keys.set(at, (byNeed = new Map()));
    let key = byNeed.get(n.id);
    if (key === undefined) byNeed.set(n.id, (key = `${at}|${n.id}`));
    return key;
  }
  private townKey(town: number, need: string) {
    let byNeed = this.townKeys.get(town);
    if (!byNeed) this.townKeys.set(town, (byNeed = new Map()));
    let key = byNeed.get(need);
    if (key === undefined) byNeed.set(need, (key = `${town}|${need}`));
    return key;
  }
  private shareOf(n: NeedDef, store: ResourceStore) {
    return this.shares.get(this.shareKey(n, store)) ?? 1;
  }
  private current(h: House) {
    return this.d.houses.powered(h.x, h.y);
  }
  private hasMet(n: NeedDef, store: ResourceStore, current: boolean) {
    if (n.good === 'power' && !current) return false;
    return this.shareOf(n, store) >= MET_SHARE;
  }
  /** The cargo ids of the needs a house goes without. */
  lacks(h: House): string[] {
    const store = this.d.houses.store(h);
    if (!this.on || !store || !this.d.houses.finished(h)) return [];
    const current = this.current(h);
    return NEEDS.filter(
      (n) => n.fromLevel <= h.level && asked(n) && !this.hasMet(n, store, current),
    ).map((n) => n.good);
  }

  private census(): Census {
    const { groups, groupList, homes, seen } = this;
    groupList.length = 0;
    seen.clear();
    let nHomes = 0;
    for (const h of this.d.houses.houses.values()) {
      if (!this.d.houses.finished(h)) continue;
      const store = this.d.houses.store(h);
      // outside every town nothing is used, and nothing goes short
      if (!store) continue;
      let group = groups.get(store);
      if (!group) groups.set(store, (group = { store, all: [], lit: [], fed: [] }));
      if (!seen.has(group)) {
        seen.add(group);
        group.all.length = 0;
        group.lit.length = 0;
        groupList.push(group);
      }
      const current = this.current(h);
      group.all[h.level] = (group.all[h.level] ?? 0) + h.residents;
      group.lit[h.level] = (group.lit[h.level] ?? 0) + (current ? h.residents : 0);
      const home = homes[nHomes];
      if (home) {
        home.h = h;
        home.group = group;
        home.current = current;
      } else homes.push({ h, group, current });
      nHomes++;
    }
    // houses that are gone are not held on to
    if (homes.length > nHomes) homes.length = nHomes;
    // a store no house draws on any more is let go
    if (groups.size > groupList.length)
      for (const store of groups.keys()) if (!seen.has(groups.get(store)!)) groups.delete(store);
    return { asked: NEEDS.filter(asked), homes, nHomes, groups: groupList };
  }
  /** What each store's houses use: residents by the need and the store it is drawn from. */
  private demand(c: Census) {
    const out = this.draws;
    out.clear();
    for (const group of c.groups)
      for (const need of c.asked) {
        if (need.fromLevel >= group.all.length) continue;
        const key = this.shareKey(need, group.store);
        let e = out.get(key);
        if (!e) out.set(key, (e = { need, store: this.drawn(need, group.store), residents: 0 }));
        const by = need.good === 'power' ? group.lit : group.all;
        for (let l = need.fromLevel; l < by.length; l++) e.residents += by[l] ?? 0;
      }
    return out;
  }
  private quote(n: NeedDef, store: ResourceStore, residents: number) {
    const daily = (residents * this.rate(n)) / 7;
    const days = daily > 0 ? store.get(n.good) / daily : null;
    const base = n.price ?? cargoDef(n.good).price;
    const research = researchMul('town') * (isMarketDay(this.dayOf()) ? MARKET_DAY_PAY_MUL : 1);
    return { days, price: base * stockPriceMul(days ?? Infinity) * research };
  }

  /** Draw what the houses use over `gdt`, count who went without, and take the payment. */
  tick(gdt: number, now: number, economy: Economy) {
    if (!this.on) {
      // turned off in the running game: nothing is asked, so nothing is short
      this.short.clear();
      this.left.clear();
      return;
    }
    const census = this.census();
    const alpha = 1 - Math.exp(-gdt / (daySeconds() * SMOOTH_DAYS));
    const shares = this.spare;
    shares.clear();
    for (const [key, { need, store, residents }] of this.demand(census)) {
      const units = (residents * this.rate(need) * gdt) / weekSeconds();
      let sample = 1;
      if (need.good === 'food') {
        const fed = this.d.stores().fed(store.key);
        sample = fed.short ? 0 : 1;
        if (units > 0 && fed.fromStock > 0)
          this.owed += units * fed.fromStock * this.quote(need, store, residents).price;
      } else if (units > 0) {
        const { price } = this.quote(need, store, residents);
        const held = store.get(need.good);
        sample = Math.min(1, store.take(need.good, units) / units);
        // what was bought because the stock ran out is not paid for again
        this.owed += Math.min(held, units) * price;
      }
      const was = this.shares.get(key) ?? 1;
      shares.set(key, was + (sample - was) * alpha);
    }
    this.spare = this.shares;
    this.shares = shares;
    for (const g of census.groups) {
      g.fed.length = census.asked.length;
      for (let i = 0; i < census.asked.length; i++)
        g.fed[i] = this.shareOf(census.asked[i], g.store) >= MET_SHARE;
    }
    this.count(census, gdt / daySeconds());
    this.pay(now, economy);
  }

  /** Each house's days with and without, the residents that leave, and the warnings. */
  private count({ asked: needs, homes, nHomes }: Census, days: number) {
    // by town and need, one number so that no house builds a string for it
    const { lacking, unmetTowns } = this;
    lacking.clear();
    unmetTowns.clear();
    const stores = this.d.stores();
    for (let k = 0; k < nHomes; k++) {
      const { h, group, current } = homes[k];
      let first: NeedDef | undefined;
      let town: Town | null = null;
      for (let i = 0; i < needs.length; i++) {
        const need = needs[i];
        if (need.fromLevel > h.level || (group.fed[i] && (current || need.good !== 'power')))
          continue;
        if (!first) {
          first = need;
          const id = stores.townIdAt(h.x, h.y);
          town = id === null ? null : (this.d.towns.byId(id) ?? null);
        }
        const key = town && town.id * needs.length + i;
        if (key !== null && !lacking.has(key)) lacking.set(key, { town: town!, need });
      }
      if (!first) {
        h.unmetDays = 0;
        h.leaving = 0;
        h.metDays = Math.min(1, (h.metDays ?? 0) + days);
        continue;
      }
      h.metDays = 0;
      h.unmetDays = (h.unmetDays ?? 0) + days;
      if (!town) continue;
      unmetTowns.add(town.id);
      if (h.unmetDays > LEAVE_DAYS && this.leave(h, days) && !this.left.has(town.id)) {
        this.left.add(town.id);
        this.d.say(STR.needs.leaving(town.name, cargoName(first.good)));
      }
    }
    // a town and need no house lacks now is no longer short
    for (const [key, s] of this.short) {
      let i = needs.length;
      while (i-- > 0 && needs[i].id !== s.need);
      if (i < 0 || !lacking.has(s.town * needs.length + i)) this.short.delete(key);
    }
    for (const id of this.left) if (!unmetTowns.has(id)) this.left.delete(id);
    for (const { town, need } of lacking.values()) {
      const key = this.townKey(town.id, need.id);
      const was = this.short.get(key);
      if (was) was.days += days;
      else this.short.set(key, { town: town.id, need: need.id, days });
    }
  }
  /** Residents move out down to what the level below holds; true when one did. */
  private leave(h: House, days: number) {
    const { capacity, startResidents } = this.d.houses.cfg;
    const floor = h.level > 1 ? capacity[h.level - 2] : startResidents;
    if (h.residents <= floor) return false;
    h.leaving = (h.leaving ?? 0) + Math.max(1, h.residents * LEAVE_SHARE) * days;
    const n = Math.min(h.residents - floor, Math.floor(h.leaving));
    h.leaving -= n;
    h.residents -= n;
    return n > 0;
  }
  /** Credit what is owed, as one sum, once a game hour. */
  private pay(now: number, economy: Economy) {
    const hour = daySeconds() / 24;
    if (!this.payAt) this.payAt = now + hour;
    if (now < this.payAt) return;
    this.payAt = now + hour;
    if (this.owed > 0) economy.earn(this.owed, 'town');
    this.owed = 0;
  }

  // ------------------------------------------------------------------ readers
  private rows(list: House[]): NeedRow[] {
    const census = this.census();
    const demand = this.demand(census);
    const wanted = new Set(list);
    const of = census.homes.filter((home) => wanted.has(home.h));
    const out: NeedRow[] = [];
    for (const need of census.asked) {
      let residents = 0;
      let got = 0;
      let met = true;
      let at: ResourceStore | undefined;
      for (const { h, group, current } of of) {
        if (need.fromLevel > h.level) continue;
        at = group.store;
        residents += h.residents;
        if (need.good !== 'power' || current) got += h.residents * this.shareOf(need, at);
        met &&= this.hasMet(need, at, current);
      }
      if (!at) continue;
      const users = demand.get(this.shareKey(need, at))?.residents ?? 0;
      const quote = this.quote(need, this.drawn(need, at), users);
      out.push({
        id: need.id,
        cargo: need.good,
        perWeek: residents * this.rate(need),
        share: residents > 0 ? got / residents : this.shareOf(need, at),
        met,
        residents,
        days: quote.days,
        pricePerUnit: quote.price,
      });
    }
    return out;
  }
  /** Every need the town's houses have. */
  townNeeds(t: Town): NeedRow[] {
    return this.on ? this.rows(this.d.houses.townHouses(t)) : [];
  }
  /** The needs of one house, and the cargo ids of those it goes without. */
  houseNeeds(h: House): { needs: NeedRow[]; lacks: string[] } {
    if (!this.on) return { needs: [], lacks: [] };
    return { needs: this.rows([h]), lacks: this.lacks(h) };
  }
  /**
   * The residents of finished houses of each level and above that go without nothing, by level
   * (index 1 up): what the age goals count. With needs off everyone counts.
   */
  servedByLevel(): number[] {
    const out = new Array<number>(this.d.houses.cfg.capacity.length + 1).fill(0);
    for (const h of this.d.houses.houses.values()) {
      if (!this.d.houses.finished(h)) continue;
      if (this.on && (!this.d.houses.store(h) || this.lacks(h).length)) continue;
      for (let l = 0; l <= h.level && l < out.length; l++) out[l] += h.residents;
    }
    return out;
  }
  /** What a town's houses use a week of each good but food, which the town counts itself. */
  townUse(houses: House[]): Record<string, number> {
    const out: Record<string, number> = {};
    if (!this.on) return out;
    const needs = NEEDS.filter(asked);
    for (const h of houses) {
      if (!this.d.houses.finished(h)) continue;
      for (const n of needs) {
        if (n.fromLevel > h.level || n.good === 'food') continue;
        if (n.good === 'power' && !this.current(h)) continue;
        out[n.good] = (out[n.good] ?? 0) + h.residents * this.rate(n);
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ save
  /** Undefined while there is nothing to keep. */
  /** What each town has gone short of for `STALL_DAYS` or more, by town id and need. */
  shortTowns(): { town: number; good: string }[] {
    const out: { town: number; good: string }[] = [];
    if (!this.on) return out;
    for (const s of this.short.values()) {
      const need = NEEDS.find((n) => n.id === s.need);
      if (need && s.days >= STALL_DAYS) out.push({ town: s.town, good: need.good });
    }
    return out;
  }
  toJSON(): NeedsJSON | undefined {
    const shares: NeedsJSON['shares'] = [];
    for (const [key, share] of this.shares) {
      const at = key.lastIndexOf('|');
      if (share < 1) shares.push([key.slice(0, at), key.slice(at + 1), share]);
    }
    if (!shares.length && !this.short.size && !this.left.size && !this.payAt) return undefined;
    return {
      shares,
      short: [...this.short.values()].map((s) => [s.town, s.need, s.days]),
      left: [...this.left],
      owed: this.owed,
      payAt: this.payAt,
    };
  }
  load(j: NeedsJSON | undefined) {
    this.shares = new Map((j?.shares ?? []).map(([s, n, v]) => [`${s}|${n}`, v]));
    this.short = new Map(
      (j?.short ?? []).map(([town, need, days]) => [`${town}|${need}`, { town, need, days }]),
    );
    this.left = new Set(j?.left ?? []);
    this.owed = j?.owed ?? 0;
    this.payAt = j?.payAt ?? 0;
  }
}
