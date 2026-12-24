/**
 * The town council: growth without the player, bought at the town hall and switched off at will
 * (docs/superpowers/specs/2026-12-21-town-growth-design.md). It meets on a game-time schedule and
 * starts the works the player could start, paid from what the town draws on, above a reserve the
 * player sets, and only while the pantry can feed the room it adds. `decide` is both what the next
 * meeting does and what the panel says, so the two never differ.
 */
import type { Builder, PlacementCheck } from './build';
import { isOpen, levelKey } from './unlocks';
import type { HouseRegistry, House } from './houses';
import type { Town, TownMembers, TownRegistry } from './towns';
import { TOWN_RADIUS } from './towns';
import type { Station } from './stations';
import { MAX_LEVEL } from './levels';
import {
  buildingDef,
  buildingLevel,
  buildingUpgradeCost,
  givesPower,
  type Building,
} from './buildings';
import { findPlot, findStreet, type Plot, type Street } from './townPlots';
import { townRankIndex } from './townRank';
import { scaleCost, type ResourceStore } from './stores';
import { hasGlobalStock } from './gameMode';
import { rules, daySeconds } from './rules';
import { workProgress } from './upgrade';
import { decorDef } from './build';
import type { Cost } from '../data/content';
import { hash2 } from '../engine/rng';
import { STR } from '../strings';

export interface CouncilLevel {
  /** residents the town needs before this level can be bought */
  residents: number;
  money: number;
  goods: Cost;
  /** works under way in the town at once, the player's counted */
  slots: number;
  /** game hours between two meetings */
  hours: number;
}

export const COUNCIL_LEVELS: readonly CouncilLevel[] = [
  { residents: 50, money: 1500, goods: { wood: 80, stone: 60 }, slots: 1, hours: 12 },
  { residents: 150, money: 4000, goods: { wood: 160, stone: 150, iron: 30 }, slots: 2, hours: 6 },
  { residents: 400, money: 10000, goods: { wood: 250, stone: 300, iron: 120 }, slots: 3, hours: 4 },
];
/** What the player can keep back of each good the council spends. */
export const RESERVES: readonly number[] = [50, 100, 200, 400, 800];
export const DEFAULT_RESERVE = 200;
/** Weeks of food for a full town the pantry holds before the council adds room. */
export const FOOD_WEEKS = 2;
/**
 * The homes a town has before the council raises one of them to level 2, 3 and so on, as long as it
 * has a plot left: it widens before it rises, or a few towers would stand in an empty meadow.
 */
export const HOMES_BEFORE_STOREYS: readonly number[] = [8, 14, 22, 32, 44];
/** The share of its homes a town has filled when it is short of room. */
export const ROOM_SHARE = 0.8;

export interface CouncilState {
  /** 0 none, 1 .. `COUNCIL_LEVELS.length` */
  level: number;
  on: boolean;
  reserve: number;
  /** the highest rank told (`TOWN_RANKS`); -1 before the town was first looked at */
  rank: number;
  /** the number of the last meeting held */
  met: number;
}
export interface CouncilJSON {
  list: (CouncilState & { town: number })[];
}

export type CouncilJob =
  | { kind: 'house'; cost: Cost; plot: Plot }
  | { kind: 'upgrade'; cost: Cost; house: House }
  | { kind: 'street'; cost: Cost; street: Street }
  | { kind: 'works'; cost: Cost; building: Building }
  | { kind: 'station'; cost: Cost; station: Station };

export type Decision =
  | { state: 'none' | 'off' | 'unfounded' | 'busy' | 'noPlot' }
  /** the homes have room to spare */
  | { state: 'calm'; residents: number; capacity: number }
  | { state: 'food'; job: CouncilJob | null; have: number; need: number }
  /** `short` is what is missing of the price on top of the reserve */
  | { state: 'goods'; job: CouncilJob; short: Cost }
  /** the town's store can never hold the price and the reserve together */
  | { state: 'cap'; job: CouncilJob; good: string; need: number; cap: number }
  /** the people here go without `good`: more homes would only ask for more of it */
  | { state: 'short'; good: string }
  /** a house could rise, but its people would go without this good */
  | { state: 'unready'; good: string }
  | { state: 'ageLocked'; level: number }
  | { state: 'ready'; job: CouncilJob };

/** A work under way in the town, the council's or the player's. */
export interface TownWork {
  name: string;
  /** the level it brings; 0 for a house going up */
  level: number;
  /** 0 .. 1 */
  progress: number;
}

export interface CouncilReport extends CouncilState {
  works: TownWork[];
  decision: Decision;
}

export interface LevelCheck extends PlacementCheck {
  money: number;
}

export class TownCouncil {
  private readonly states = new Map<number, CouncilState>();
  /** game time at which the ranks are looked at next; not saved */
  private nextRankCheck = 0;
  onRank: ((t: Town, rank: number) => void) | null = null;
  /** set by the game: a train stands at the station, which keeps it open */
  trainAt: ((s: Station) => boolean) | null = null;

  constructor(
    private readonly builder: Builder,
    private readonly houses: HouseRegistry,
    private readonly towns: TownRegistry,
    private readonly seed: number,
  ) {}

  state(town: number): CouncilState {
    let s = this.states.get(town);
    if (!s)
      this.states.set(
        town,
        (s = { level: 0, on: false, reserve: DEFAULT_RESERVE, rank: -1, met: -1 }),
      );
    return s;
  }

  // ------------------------------------------------------------------ the player's choices
  /** Whether the town's next council level can be bought, and what it costs. */
  canBuyLevel(t: Town): LevelCheck {
    const st = this.state(t.id);
    const next = COUNCIL_LEVELS[st.level];
    const no = (reason: string, cost: Cost = {}, money = 0) => ({
      ok: false,
      cost,
      money,
      reason,
    });
    const T = STR.council;
    if (!next) return no(T.highest);
    const hall = this.towns.station(t);
    const m = this.towns.members(t);
    const free = this.builder.free;
    const money = free ? 0 : Math.round(next.money * rules.buildCostMul);
    const goods = free ? {} : scaleCost(next.goods, rules.buildCostMul);
    // the price is told all the same: no price would read as a free one
    if (!hall || !this.towns.founded(t, m)) return no(T.unfounded, goods, money);
    if (!free && this.towns.population(t, m) < next.residents)
      return no(T.needResidents(next.residents), goods, money);
    const check = this.builder.affordable(goods, hall.x, hall.y);
    if (!check.ok) return { ...check, money };
    if (money > 0 && !this.builder.economy.canAfford(money))
      return no(STR.build.funds, goods, money);
    return { ...check, money };
  }

  buyLevel(t: Town): boolean {
    const c = this.canBuyLevel(t);
    const hall = this.towns.station(t);
    if (!c.ok || !hall || !this.builder.pay(c, hall.x, hall.y)) return false;
    if (c.money > 0) this.builder.economy.spend(c.money);
    const st = this.state(t.id);
    st.level++;
    st.on = true;
    // it meets at once
    st.met = -1;
    return true;
  }

  setOn(t: Town, on: boolean) {
    this.state(t.id).on = on;
  }
  setReserve(t: Town, reserve: number) {
    if (RESERVES.includes(reserve)) this.state(t.id).reserve = reserve;
  }

  // ------------------------------------------------------------------ meetings
  /** Look at the ranks, and hold the meetings that are due at game time `now`. */
  tick(now: number) {
    const ranks = now >= this.nextRankCheck;
    if (ranks) this.nextRankCheck = now + daySeconds() / 24;
    for (const t of this.towns.towns) {
      const st = this.state(t.id);
      if (ranks) this.watchRank(t, st);
      const level = st.on ? COUNCIL_LEVELS[st.level - 1] : undefined;
      if (!level) continue;
      const meeting = Math.floor(now / ((level.hours * daySeconds()) / 24));
      if (meeting <= st.met) continue;
      st.met = meeting;
      this.meet(t, meeting);
    }
  }

  private watchRank(t: Town, st: CouncilState) {
    const rank = townRankIndex(this.towns.population(t));
    // the first look takes the town as it is: only what happens from here on is news
    if (st.rank < 0) st.rank = rank;
    else if (rank > st.rank) {
      st.rank = rank;
      this.onRank?.(t, rank);
    }
  }

  /** Carry out what `decide` says is ready. */
  private meet(t: Town, meeting: number) {
    const d = this.decide(t, meeting);
    if (d.state !== 'ready') return;
    const store = this.store(t);
    if (!store || !this.carryOut(d.job)) return;
    for (const [good, n] of Object.entries(d.job.cost)) store.take(good, n, false, true);
  }

  private carryOut(job: CouncilJob): boolean {
    const b = this.builder;
    if (job.kind === 'house') {
      const { x, y, rot } = job.plot;
      if (!b.townHouse(x, y, rot)) return false;
      const h = this.houses.at(x, y);
      if (h) h.council = true;
      return true;
    }
    if (job.kind === 'upgrade') return this.houses.councilUpgrade(job.house);
    if (job.kind === 'street') {
      b.townStreet(job.street.tiles);
      return true;
    }
    if (job.kind === 'works') return b.townUpgradeWorks(job.building);
    return b.townUpgradeStation(job.station);
  }

  // ------------------------------------------------------------------ what next
  /** What the town draws on: its own store, and the stock behind it where there is one. */
  private store(t: Town): ResourceStore | null {
    const hall = this.towns.station(t);
    const stores = this.builder.stores;
    return hall ? stores.drawsFrom(stores.townStore(hall.x, hall.y)) : null;
  }

  private townHouses(m: TownMembers): House[] {
    const out: House[] = [];
    for (const d of m.decor) {
      const h = decorDef(d.id).residents ? this.houses.at(d.x, d.y) : undefined;
      if (h) out.push(h);
    }
    return out;
  }

  /** The works under way in the town: the builders are busy with these. */
  works(t: Town, m = this.towns.members(t)): TownWork[] {
    const out: TownWork[] = [];
    for (const h of this.townHouses(m)) {
      const name = decorDef('townhouse').name;
      if (h.progress < 1) out.push({ name, level: 0, progress: h.progress });
      else if (h.work) out.push({ name, level: h.work.to, progress: workProgress(h.work) });
    }
    for (const s of m.stations)
      if (s.work) out.push({ name: s.name, level: s.work.to, progress: workProgress(s.work) });
    for (const b of m.buildings)
      if (b.work)
        out.push({
          name: buildingDef(b.id).name,
          level: b.work.to,
          progress: workProgress(b.work),
        });
    return out;
  }

  /**
   * What the meeting numbered `meeting` does, or why it does nothing: the jobs it would take, in
   * order, and the first of them that can be done. With none ready, the reason of the first.
   */
  decide(t: Town, meeting = this.state(t.id).met + 1): Decision {
    const st = this.state(t.id);
    const level = COUNCIL_LEVELS[st.level - 1];
    if (!level) return { state: 'none' };
    if (!st.on) return { state: 'off' };
    const m = this.towns.members(t);
    const store = this.store(t);
    if (!store || !this.towns.founded(t, m)) return { state: 'unfounded' };
    if (this.works(t, m).length >= level.slots) return { state: 'busy' };
    const need = this.pantryNeed(store, 0);
    if (store.famine)
      return { state: 'food', job: null, have: Math.floor(store.get('food')), need };

    const homes = this.homeJobs(t, m, st.level);
    let jobs = homes.jobs;
    const civicBusy = m.stations.some((s) => s.work) || m.buildings.some((b) => b.work);
    const civic = st.level >= 3 && !civicBusy ? this.civicJob(t, m) : null;
    // every other meeting the town's works come before its homes
    if (civic) jobs = meeting % 2 ? [civic, ...jobs] : [...jobs, civic];

    let first: Decision | null = null;
    for (const job of jobs) {
      const d = this.judge(job, store, st.reserve);
      if (d.state === 'ready') return d;
      first ??= d;
    }
    return first ?? homes.idle;
  }

  /** Whether one job can be paid for and fed. */
  private judge(job: CouncilJob, store: ResourceStore, reserve: number): Decision {
    const short: Cost = {};
    for (const [good, price] of Object.entries(job.cost)) {
      const need = price + reserve;
      if (!hasGlobalStock() && need > store.cap(good))
        return { state: 'cap', job, good, need, cap: store.cap(good) };
      if (store.get(good) < need) short[good] = Math.ceil(need - store.get(good));
    }
    if (Object.keys(short).length) return { state: 'goods', job, short };
    const need = this.pantryNeed(store, this.newPlaces(job));
    const have = store.get('food');
    if (have < need) return { state: 'food', job, have: Math.floor(have), need };
    return { state: 'ready', job };
  }

  private newPlaces(job: CouncilJob): number {
    const c = this.houses.cfg.capacity;
    if (job.kind === 'house' || job.kind === 'street') return c[0];
    if (job.kind === 'upgrade') return c[job.house.level] - c[job.house.level - 1];
    return 0;
  }

  /**
   * The food `FOOD_WEEKS` of eating takes at the store: every home it feeds taken as full, the
   * crews, and `more` new places.
   */
  private pantryNeed(store: ResourceStore, more: number): number {
    const stores = this.builder.stores;
    const all = hasGlobalStock();
    let n = more;
    for (const h of this.houses.houses.values()) {
      const at = stores.townStore(h.x, h.y);
      if (at && (all || at.key === store.key)) n += this.houses.capacity(h);
    }
    for (const c of this.builder.crewSites())
      if (all || stores.supplierFor(c.x, c.y)?.key === store.key) n += c.crew;
    return Math.ceil(n * rules.wheatPerCrew * FOOD_WEEKS);
  }

  /** The jobs that make room for people, best first; `idle` says why there are none. */
  private homeJobs(t: Town, m: TownMembers, level: number): { jobs: CouncilJob[]; idle: Decision } {
    const list = this.townHouses(m);
    let capacity = 0;
    let residents = 0;
    for (const h of list) {
      capacity += this.houses.capacity(h);
      residents += h.residents;
    }
    if (residents < ROOM_SHARE * capacity)
      return { jobs: [], idle: { state: 'calm', residents, capacity } };

    const short = this.houses.needs.shortTowns().find((s) => s.town === t.id);
    if (short) return { jobs: [], idle: { state: 'short', good: short.good } };

    const hall = this.towns.station(t)!;
    const dist = (h: House) => Math.max(Math.abs(h.x - hall.x), Math.abs(h.y - hall.y));
    const { economy } = this.builder;
    let locked = 0;
    // a storey whose people would go without at once is left to the player: it would stop the town
    let lacking: string | null = null;
    const full = list
      .filter((h) => {
        if (h.progress < 1 || h.work || h.level >= this.houses.maxLevel) return false;
        if (h.residents < this.houses.capacity(h) || !this.houses.needs.ready(h)) return false;
        if (!isOpen(levelKey('house', h.level + 1), economy)) {
          locked = h.level + 1;
          return false;
        }
        const good = this.houses.needs.missingFor(h, h.level + 1);
        lacking ??= good;
        return !good;
      })
      .sort(
        (a, b) =>
          a.level - b.level ||
          dist(a) - dist(b) ||
          hash2(a.x, a.y, this.seed) - hash2(b.x, b.y, this.seed),
      )[0];
    const upgrade: CouncilJob | null = full
      ? { kind: 'upgrade', house: full, cost: this.houses.upgradeCost(full)! }
      : null;

    const plot = findPlot(this.builder, this.towns, t, TOWN_RADIUS, this.seed);
    const house: CouncilJob | null = plot
      ? {
          kind: 'house',
          plot,
          cost: scaleCost(decorDef('townhouse').cost, rules.buildCostMul),
        }
      : null;
    // a street comes before a house that would stand off one
    const street =
      level >= 2 && !plot?.street
        ? findStreet(this.builder, this.towns, t, TOWN_RADIUS, this.seed)
        : null;
    const out: CouncilJob[] = [];
    if (street) out.push({ kind: 'street', street, cost: street.cost });
    if (house) out.push(house);
    // with homes enough the nearer of the two first: the middle grows tall, the edge stays loose
    if (upgrade) {
      if (!plot) out.unshift(upgrade);
      else if (list.length >= (HOMES_BEFORE_STOREYS[full.level - 1] ?? 0)) {
        if (dist(full) <= plot.dist) out.unshift(upgrade);
        else out.push(upgrade);
      }
    }
    return {
      jobs: out,
      idle: lacking
        ? { state: 'unready', good: lacking }
        : locked
          ? { state: 'ageLocked', level: locked }
          : { state: 'noPlot' },
    };
  }

  /** The works or station of the town to upgrade next: the lowest level, then the nearest. */
  private civicJob(t: Town, m: TownMembers): CouncilJob | null {
    const hall = this.towns.station(t)!;
    const { economy } = this.builder;
    const dist = (p: { x: number; y: number }) =>
      Math.max(Math.abs(p.x - hall.x), Math.abs(p.y - hall.y));
    const found: { level: number; dist: number; job: CouncilJob }[] = [];
    for (const s of m.stations) {
      if (s.def.depot || s.work || s.level >= MAX_LEVEL || this.trainAt?.(s)) continue;
      if (!isOpen(levelKey(`station:${s.def.id}`, s.level + 1), economy)) continue;
      found.push({
        level: s.level,
        dist: dist(s),
        job: { kind: 'station', station: s, cost: s.upgradeCost() },
      });
    }
    for (const b of m.buildings) {
      const def = buildingDef(b.id);
      const cost = buildingUpgradeCost(b);
      if (def.bridge || givesPower(b) || b.work || !cost) continue;
      if (!isOpen(levelKey(`works:${b.id}`, buildingLevel(b) + 1), economy)) continue;
      found.push({
        level: buildingLevel(b),
        dist: dist(b),
        job: { kind: 'works', building: b, cost },
      });
    }
    found.sort((a, b) => a.level - b.level || a.dist - b.dist);
    return found[0]?.job ?? null;
  }

  report(t: Town): CouncilReport {
    return { ...this.state(t.id), works: this.works(t), decision: this.decide(t) };
  }

  // ------------------------------------------------------------------ save
  toJSON(): CouncilJSON {
    const list: CouncilJSON['list'] = [];
    for (const [town, s] of this.states) if (this.towns.byId(town)) list.push({ town, ...s });
    return { list: list.sort((a, b) => a.town - b.town) };
  }
  load(j: unknown) {
    this.states.clear();
    this.nextRankCheck = 0;
    const list = (j as Partial<CouncilJSON> | null | undefined)?.list;
    if (!Array.isArray(list)) return;
    const int = (v: unknown, min: number, max: number): v is number =>
      typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
    for (const e of list as Partial<CouncilJSON['list'][number]>[]) {
      if (!e || !int(e.town, 0, Number.MAX_SAFE_INTEGER)) continue;
      const level = int(e.level, 0, COUNCIL_LEVELS.length) ? e.level : 0;
      this.states.set(e.town, {
        level,
        on: level > 0 && e.on === true,
        reserve: RESERVES.includes(e.reserve!) ? e.reserve! : DEFAULT_RESERVE,
        rank: int(e.rank, -1, 3) ? e.rank : -1,
        met: int(e.met, -1, Number.MAX_SAFE_INTEGER) ? e.met : -1,
      });
    }
  }
}
