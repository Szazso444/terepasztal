// A third reference player: it does what the goal card says (`ObedientPlayer`) and, beside it, what
// the age goal asks: towns with their Townhouse and Warehouse, houses and their levels, the
// harvesters and works of each need, power, and at last the age itself. It builds through the
// Builder's own checks and pays the game's prices; it uses no cheat.
//
// Its decisions are one table, "what is short -> what to do" (`SOURCES`): demand is what the houses
// will use at their planned size, supply is what the standing harvesters and works can make, and a
// good with too little gets one more maker, or an upgrade of one. Each act is logged.
//
// What it simplifies: a town keeps everything in its own reach, so its harvesters carry straight to
// the town's store and no train is needed for them; track is laid only to stand a station beside.

import { ObedientPlayer, type ObedientOptions } from './obedientPlayer';
import { rules } from '../sim/rules';
import { scaleGoal, goalsOf, nextAge, shownAge } from '../sim/ages';
import { ageSnapshot } from '../sim/step';
import { NEEDS } from '../sim/needs';
import { gameMode } from '../sim/gameMode';
import { STR } from '../strings';
import { content, type Cost } from '../data/content';
import { buildingDef, buildingLevel, buildingRecipe, buildingRate } from '../sim/buildings';
import type { ResourceStore } from '../sim/stores';
import { stationDef, stationFootprint, weeklyOutput, type Station } from '../sim/stations';
import { lockReason } from '../sim/unlocks';
import { TOWN_RADIUS, type Town } from '../sim/towns';
import { defaultStop } from '../sim/trains';
import { pieceCost, type TrackItem } from '../world/track';
import { TERRAIN_NAMES, terrainAt, inBounds } from '../world/tiles';
import { knownGround, landWorth, POOR_GROUND, Territory } from '../sim/territory';
import { outward, planGroundLine, type LineStart } from '../sim/gateLine';
import { emptyGoal, type TrainGoal } from '../sim/trainGoal';
import { DIRS, DIR_DX, DIR_DY, type Dir } from '../engine/iso';

interface Tile {
  x: number;
  y: number;
}
const k = (t: Tile) => t.y * 100000 + t.x;

/** What is short -> what to build or upgrade, first choice first. */
const SOURCES: Record<string, { kind: 'station' | 'works'; id: string }[]> = {
  wheat: [{ kind: 'station', id: 'farm' }],
  food: [{ kind: 'works', id: 'windmill' }],
  wood: [{ kind: 'station', id: 'lumber' }],
  stone: [{ kind: 'station', id: 'quarry' }],
  water: [{ kind: 'station', id: 'pump' }],
  coal: [
    { kind: 'works', id: 'colliery' },
    { kind: 'works', id: 'kiln' },
  ],
  iron: [{ kind: 'works', id: 'grinder' }],
  goods: [{ kind: 'works', id: 'workshop' }],
  power: [
    { kind: 'works', id: 'hydro_plant' },
    { kind: 'works', id: 'power_plant' },
  ],
};
/** the order the shortages are served in: what feeds the rest first */
const ORDER = ['wood', 'stone', 'wheat', 'food', 'coal', 'water', 'iron', 'goods', 'power'];
/** makers over demand */
const MARGIN = 1.25;
/** residents planned over the age goal */
const SPARE = 1.15;
/** money never spent on materials */
const KEEP_MONEY = 1500;
/** what a town keeps of each good; the rest is sold */
const RESERVES: Record<string, number> = {
  food: 400,
  wheat: 150,
  wood: 250,
  stone: 250,
  coal: 300,
  iron: 200,
  goods: 200,
};
/** makers of a building material a town goes to while it waits for it */
const MATERIAL_MAKERS = 6;
/** trains that call at a town's warehouse */
const HAULERS = 2;
/** the building materials kept in the common stock (or the depot's) while money is there */
const FLOOR: Record<string, number> = { wood: 80, stone: 80, iron: 40 };
/** most yards of one kind the player runs */
const MOST_YARDS = 8;
/** money under which no yard or land is paid for */
const YARD_MONEY = 3000;
/** most trains calling at one yard */
const YARD_TRAINS = 3;
/** Hard: units of a good bought at a time for the open sites */
const SITE_BATCH = 40;
/** most towns */
const MAX_TOWNS = 4;

export interface AgeOptions extends ObedientOptions {
  /** houses, towns and needs only: the goal card is left alone after the first train */
  noCard?: boolean;
}

export class AgePlayer extends ObedientPlayer {
  /** what the age side did, by minute */
  readonly ageActs: string[] = [];
  /** minute each age was entered, by age index */
  readonly ageAt = new Map<number, number>();
  /** first time a house went without something */
  firstShort: { minute: number; good: string } | null = null;
  /** what the age side wants to do and cannot, with the reason */
  waiting = '';
  private readonly halls: number[] = [];
  private readonly noCard: boolean;
  /** goods no maker could be placed or upgraded for, until this minute */
  private readonly blocked = new Map<string, number>();
  private townBlocked = 0;
  private nextHaul = 0;
  /** houses that need current and that no pole or Battery can bring it to */
  private readonly boxed = new Set<number>();
  /** money the towns' surplus has been sold for */
  soldFor = 0;
  /** goods bought at the market to keep the stock, by good */
  readonly restocked: Record<string, number> = {};
  private nextYard: Record<string, number> = {};
  private readonly restockedSeen: Record<string, number> = {};
  private readonly piled = new Map<number, number>();
  private nextTrain = 0;

  constructor(opts: AgeOptions) {
    super(opts);
    this.noCard = !!opts.noCard;
  }

  private note2(text: string) {
    this.ageActs.push(`${this.minute.toFixed(1)} ${text}`);
  }

  protected override decide() {
    // as a player who saves up: with trains running, no further one is built while the age side
    // waits for materials, unless fuel is short
    const saving =
      this.log.sent.length >= 2 && /needs/.test(this.waiting) && !this.loop.fuelTrouble();
    if (!(this.noCard && this.log.sent.length) && !saving) super.decide();
    // the starter steps come first: track, a farm, a train
    if (this.log.sent.length || this.minute > 3) this.ageTurn();
  }

  // ------------------------------------------------------------------ reading the game
  private towns(): Town[] {
    return this.halls.map((id) => this.w.towns.byStation(id)).filter((t): t is Town => !!t);
  }
  private hall(t: Town) {
    return this.w.towns.station(t)!;
  }
  private inTown(t: Town, x: number, y: number) {
    return this.w.towns.townAt(x, y)?.id === t.id;
  }
  private houses(t: Town) {
    return this.w.houses.townHouses(t);
  }
  /** The goal ahead: residents and the house level they need; null at the last age. */
  goal(): { age: number; target: number; level: number } | null {
    const next = nextAge(this.w.economy.tier);
    if (next === null) return null;
    const g = goalsOf(next)[0];
    if (!g || 'anyOf' in g || g.kind !== 'served') return null;
    return { age: next, target: scaleGoal(g.target, rules.ageGoalMul), level: g.level! };
  }
  served() {
    return ageSnapshot(this.w).served!;
  }
  private note_short() {
    if (this.firstShort) return;
    for (const h of this.w.houses.houses.values()) {
      const [good] = this.w.houses.needs.lacks(h);
      if (good) {
        this.firstShort = { minute: this.minute, good };
        return;
      }
    }
  }
  /** The goods the finished houses go without, with the residents that do. */
  lacking(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const h of this.w.houses.houses.values())
      for (const good of this.w.houses.needs.lacks(h)) out[good] = (out[good] ?? 0) + h.residents;
    return out;
  }

  private storeOf(t: Town) {
    const c = this.hall(t);
    return this.w.stores.townStore(c.x, c.y);
  }

  // ------------------------------------------------------------------ materials
  /**
   * What the towns' stores hold over a reserve is sold at the market, from each as the Market
   * screen offers: on Normal a town's goods pay for no building, but their money does.
   */
  private sellSurplus() {
    const { trade, economy } = this.w;
    const stores = new Set<ResourceStore | null>(this.towns().map((t) => this.storeOf(t)));
    stores.add(this.bank);
    for (const store of stores) {
      if (!store) continue;
      for (const [id, keep] of Object.entries(RESERVES)) {
        const n = Math.floor(Math.min(store.get(id) - keep, 100));
        if (n < 20) continue;
        store.take(id, n);
        economy.earn(n * trade.spotQuote(id).sell, 'trade');
        this.soldFor += n * trade.spotQuote(id).sell;
      }
    }
  }
  /** The stores a town's building work may be paid from. */
  private storesNear(at: Tile): ResourceStore[] {
    const s = this.w.stores;
    return gameMode() === 'hard' ? s.nearest(at.x, at.y, rules.buildReach) : [s.global];
  }
  /**
   * See that one store in reach holds `cost`, buying what lacks at the market; false (and what is
   * waited for) when it cannot be had yet.
   */
  private stock(cost: Cost, at: Tile, what: string, now = false): boolean {
    const b = this.w.builder;
    // on Hard a building is a site that draws its material as it goes (`feedSites`)
    if (b.sitesOn && !now) return true;
    if (b.payerAt(cost, at.x, at.y)) return true;
    const store = this.storesNear(at)[0];
    if (!store) return false;
    const lack = Object.entries(cost)
      .map(([id, v]) => [id, Math.ceil(v - store.get(id))] as const)
      .filter(([, v]) => v > 0);
    const money = lack.reduce((a, [id, v]) => a + v * this.w.trade.spotQuote(id).buy, 0);
    if (
      this.w.economy.money - money < KEEP_MONEY ||
      lack.some(([id, v]) => store.cap(id) - store.get(id) < v)
    ) {
      this.waiting = `${what}: needs ${lack.map(([id, v]) => `${v} ${id}`).join(', ')}`;
      return false;
    }
    if (!this.w.economy.spend(money, 'purchase')) return false;
    for (const [id, v] of lack) store.add(id, v);
    this.note2(`buy ${lack.map(([id, v]) => `${v} ${id}`).join(', ')} for ${what}`);
    return !!b.payerAt(cost, at.x, at.y);
  }
  /** Sites still waiting for material (Hard): no more than a few at once. */
  private openSites() {
    const b = this.w.builder;
    let n = 0;
    for (const s of b.stations) if (s.work?.site) n++;
    for (const v of b.buildings.values()) if (v.work?.site) n++;
    for (const h of this.w.houses.houses.values()) if (h.work?.site) n++;
    return n;
  }

  /** Hard: what a site still wants and no store in its reach holds is bought for it. */
  private feedSites() {
    const b = this.w.builder;
    const sites = [
      ...b.stations.map((v) => ({ x: v.x, y: v.y, work: v.work })),
      ...[...b.buildings.values()].map((v) => ({ x: v.x, y: v.y, work: v.work })),
      ...[...this.w.houses.houses.values()].map((v) => ({ x: v.x, y: v.y, work: v.work })),
    ];
    const lack: Record<string, number> = {};
    let at: Tile | null = null;
    for (const { x, y, work } of sites) {
      if (!work?.site) continue;
      at = { x, y };
      for (const [g, v] of Object.entries(work.site.need))
        lack[g] = (lack[g] ?? 0) + Math.max(0, v - (work.site.got[g] ?? 0));
    }
    if (!at) return;
    const near = this.storesNear(at);
    if (!near.length) return;
    for (const [g, v] of Object.entries(lack)) {
      // a batch at a time, while money is twice its price: the works that eat the same goods
      // would swallow all that the open sites want, bought at once and again every turn
      const n = Math.ceil(Math.min(v, SITE_BATCH) - near.reduce((a, st) => a + st.get(g), 0));
      if (n <= 0) continue;
      const money = n * this.w.trade.spotQuote(g).buy;
      if (this.w.economy.money <= 2 * money + KEEP_MONEY) continue;
      if (!this.w.economy.spend(money, 'purchase')) continue;
      near[0].add(g, n);
      this.note2(`buy ${n} ${g} for a site`);
    }
  }

  // ------------------------------------------------------------------ placing
  private tilesWithin(c: Tile, r: number): Tile[] {
    const out: Tile[] = [];
    for (let y = c.y - r; y <= c.y + r; y++)
      for (let x = c.x - r; x <= c.x + r; x++)
        if (inBounds(this.w.map, x, y) && this.w.regions.isTileUnlocked(x, y)) out.push({ x, y });
    return out;
  }
  private dist(a: Tile, b: Tile) {
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  }

  /** Places where track went down and the station still did not fit: not tried again as things stand. */
  private readonly noFit = new Set<string>();

  /** A station at `t`, with a piece of track laid beside it when none is there. */
  private stationAt(id: string, t: Tile, cost: Cost): Station | null {
    const b = this.w.builder;
    let c = b.checkStation(t.x, t.y, id, 0);
    for (let rot = 0; rot < 4; rot++) {
      c = b.checkStation(t.x, t.y, id, rot);
      if (c.ok || c.missing) {
        if (!this.stock(cost, t, id)) return null;
        return b.placeStation(t.x, t.y, id, rot);
      }
    }
    // only a station that lacks nothing but its track is worth laying some for, and only with
    // the price of both in store
    const tried = [id, k(t), b.stations.length].join();
    if (this.noFit.has(tried)) return null;
    const both = { ...cost };
    for (const [g, v] of Object.entries(pieceCost('straight', 'narrow')))
      both[g] = (both[g] ?? 0) + v;
    if (c.reason !== STR.build.needTrack || !this.stock(both, t, id, true)) return null;
    for (const rot of [0, 1]) {
      const own = stationFootprint(id, t.x, t.y, rot);
      for (const f of own)
        for (const d of DIRS) {
          if ((DIR_DX[d] === 0) === (DIR_DY[d] === 0)) continue;
          const n = { x: f.x + DIR_DX[d], y: f.y + DIR_DY[d] };
          if (!this.free(n.x, n.y) || own.some((o) => k(o) === k(n))) continue;
          const item = { kind: 'straight', cls: 'narrow', cls2: 'narrow' } as TrackItem;
          const run = DIR_DX[d] === 0 ? 1 : 0;
          if (!b.checkTrack(n.x, n.y, item, run).ok) continue;
          if (!b.placeTrack(n.x, n.y, item, run)) continue;
          for (const r of [rot, rot + 2]) {
            const after = b.checkStation(t.x, t.y, id, r);
            if (!after.ok && !after.missing) continue;
            this.stock(cost, t, id);
            const s = b.placeStation(t.x, t.y, id, r);
            if (s) {
              this.railSet.add(k(n));
              return s;
            }
            b.removeTrack(n.x, n.y);
            this.noFit.add(tried);
            return null;
          }
          b.removeTrack(n.x, n.y);
        }
    }
    this.noFit.add(tried);
    return null;
  }

  private stationCost(id: string): Cost {
    const b = this.w.builder;
    const mul = 1 + rules.repeatCostStep * b.kindCount(id);
    return Object.fromEntries(
      Object.entries(stationDef(id).cost).map(([g, v]) => [
        g,
        Math.ceil(v * mul * rules.buildCostMul),
      ]),
    );
  }

  /** The best ground in the town for one more harvester, by the builder's own factor. */
  private harvester(t: Town, id: string): boolean {
    const b = this.w.builder;
    if (lockReason(`station:${id}`, this.w.economy)) return false;
    const c = this.hall(t);
    const spots = this.tilesWithin(c, TOWN_RADIUS + 1)
      .filter((v) => this.inTown(t, v.x, v.y) && this.standsOn(v, id))
      .map((v) => ({ v, s: id === 'pump' ? 1 : b.harvestFactor(v.x, v.y, id) }))
      .filter((p) => p.s >= POOR_GROUND)
      .sort((a, z) => z.s - a.s || this.dist(a.v, c) - this.dist(z.v, c));
    const cost = this.stationCost(id);
    for (const { v } of spots.slice(0, 40)) {
      const s = this.stationAt(id, v, cost);
      if (s) {
        this.note2(`${id} at ${v.x},${v.y} factor ${s.terrainFactor.toFixed(2)}`);
        return true;
      }
      if (this.waiting) return false;
    }
    return false;
  }

  /** Works as near the town as they stand, running from its store. */
  private works(t: Town, id: string): boolean {
    const b = this.w.builder;
    const def = buildingDef(id);
    if (lockReason(`works:${id}`, this.w.economy)) return false;
    const c = this.hall(t);
    const key = `town:${t.id}`;
    // the town's houses and harvesters keep the ground within its reach, as far as there is other
    const spots = this.tilesWithin(c, TOWN_RADIUS + 8)
      .filter((v) => this.free(v.x, v.y) && (def.bridge || this.dist(v, c) > 2))
      .sort((a, z) => {
        const out = (v: Tile) => (this.dist(v, c) > TOWN_RADIUS ? 0 : 1);
        return out(a) - out(z) || this.dist(a, c) - this.dist(z, c);
      });
    for (const v of spots) {
      if (gameMode() !== 'easy' && this.w.stores.supplierFor(v.x, v.y)?.key !== key) continue;
      const check = b.checkBuilding(v.x, v.y, id);
      if (!check.ok && !check.missing) continue;
      if (!this.stock(check.cost, v, id)) return false;
      if (!b.placeBuilding(v.x, v.y, id)) continue;
      this.note2(`${id} at ${v.x},${v.y}`);
      return true;
    }
    return false;
  }

  /** Raise the lowest harvester or works of a kind in the town. */
  private upgradeMaker(t: Town, kind: 'station' | 'works', id: string): boolean {
    const b = this.w.builder;
    if (kind === 'station') {
      const list = b.stations.filter((s) => s.def.id === id && this.feeds(t, s));
      // the richest of the lowest: an upgrade multiplies what the ground gives
      for (const s of list.sort((a, z) => a.level - z.level || z.terrainFactor - a.terrainFactor)) {
        const c = b.canUpgrade(s);
        if (!c.ok && !c.missing) continue;
        if (!this.stock(s.upgradeCost(), s, `${id} level ${s.level + 1}`)) return false;
        if (!b.upgradeStation(s)) continue;
        this.note2(`upgrade ${id} to ${s.level + (s.work ? 1 : 0)}`);
        return true;
      }
      return false;
    }
    const mine = this.makersOfWorks(t, id);
    for (const v of mine.sort((a, z) => buildingLevel(a) - buildingLevel(z))) {
      const c = b.canUpgradeBuilding(v);
      if (!c.ok && !c.missing) continue;
      if (!this.stock(c.cost, v, `${id} level ${buildingLevel(v) + 1}`)) return false;
      if (!b.upgradeBuilding(v)) continue;
      this.note2(`upgrade ${id}`);
      return true;
    }
    return false;
  }

  private makersOfWorks(t: Town, id: string) {
    const c = this.hall(t);
    return [...this.w.builder.buildings.values()].filter(
      (b) =>
        b.id === id &&
        (gameMode() === 'easy'
          ? this.w.towns.townAt(c.x, c.y)?.id === t.id
          : this.w.stores.supplierFor(b.x, b.y)?.key === `town:${t.id}`),
    );
  }

  // ------------------------------------------------------------------ demand and supply
  /** Units a week the town will use and can make, by good, with one more house of the plan. */
  private balance(t: Town, level: number) {
    const cap = content.houses.capacity;
    const list = this.houses(t);
    // residents by level as the houses will be: each full, and one more house to come
    const sizes = list.map((h) => ({
      n: cap[(h.work?.to ?? h.level) - 1],
      l: h.work?.to ?? h.level,
    }));
    sizes.push({ n: cap[level - 1], l: level });
    const demand: Record<string, number> = {};
    const add = (g: string, v: number) => (demand[g] = (demand[g] ?? 0) + v);
    for (const s of sizes)
      for (const need of NEEDS) {
        if (need.fromLevel > s.l) continue;
        const rate =
          need.good === 'food'
            ? rules.wheatPerCrew
            : need.perWeek! * rules.needsMul * Math.max(1, ...Object.values(need.season ?? {}));
        add(need.good, s.n * rate);
      }
    add('food', this.w.builder.crewTotal() * rules.wheatPerCrew);
    // wood and stone build as much as they feed
    add('wood', 150);
    add('stone', 120);

    const supply: Record<string, number> = {};
    for (const s of this.w.builder.stations) {
      if (s.def.depot || !s.def.terrain || !this.feeds(t, s)) continue;
      const good = s.def.produces[0]?.cargo;
      if (!good) continue;
      const level = s.work ? s.work.to : s.level;
      // with the season and the climate as they are now: a farm makes less in the cold
      supply[good] =
        (supply[good] ?? 0) +
        weeklyOutput(level, s.terrainFactor, rules, s.def.id) * s.productionMul;
    }
    const ids = new Set(Object.values(SOURCES).flatMap((l) => l.map((v) => v.id)));
    const works = [...ids].flatMap((id) =>
      content.buildings.some((b) => b.id === id) ? this.makersOfWorks(t, id) : [],
    );
    for (const b of works) {
      const level = b.work ? b.work.to : buildingLevel(b);
      const rate = buildingRate({ id: b.id, level }) * rules.productionMul;
      const r = buildingRecipe(b);
      for (const [g, v] of Object.entries(r.out)) supply[g] = (supply[g] ?? 0) + v * rate;
    }
    // what the works take for what is wanted: walked from the end of the chains back
    for (const good of [...ORDER].reverse()) {
      const want = demand[good];
      if (!want) continue;
      const src = SOURCES[good].find((s) => s.kind === 'works');
      if (!src) continue;
      const has = works.find((b) => SOURCES[good].some((s) => s.id === b.id));
      const id = has?.id ?? this.firstOpen(good)?.id ?? src.id;
      const def = buildingDef(id);
      const r = buildingRecipe({ id, level: 1 });
      const out = r.out[good] ?? 1;
      if (def.id === 'hydro_plant') continue;
      for (const [g, v] of Object.entries(r.in)) add(g, (want / out) * v);
    }
    return { demand, supply };
  }
  private firstOpen(good: string) {
    return SOURCES[good].find(
      (s) =>
        !lockReason(`${s.kind}:${s.id}`, this.w.economy) &&
        (s.kind === 'station' || content.buildings.some((b) => b.id === s.id)),
    );
  }

  /** One more maker of a good, or a bigger one. */
  private more(t: Town, good: string): boolean {
    const sources = SOURCES[good].filter((s) => !lockReason(`${s.kind}:${s.id}`, this.w.economy));
    for (const s of sources) if (this.upgradeMaker(t, s.kind, s.id)) return true;
    for (const s of sources) {
      if (this.waiting) return false;
      if (s.kind === 'station' ? this.harvester(t, s.id) : this.works(t, s.id)) return true;
    }
    for (const s of sources) {
      // the town's own ground is used up: a yard further off, else land for one
      if (s.kind !== 'station' || s.id === 'pump' || this.waiting) continue;
      if (this.w.economy.money < YARD_MONEY || this.w.builder.kindCount(s.id) >= MOST_YARDS)
        continue;
      if ((this.nextYard[s.id] ?? 0) > this.minute) continue;
      this.nextYard[s.id] = this.minute + 6;
      if (this.yard(t, s.id) || this.land(s.id)) return true;
    }
    return false;
  }

  /** The good a short one waits for: itself, or what its makers have too little of. */
  private shortest(t: Town, good: string, depth = 0): string {
    const works = SOURCES[good]?.find((v) => v.kind === 'works');
    const has = works && this.makersOfWorks(t, works.id)[0];
    if (!has || depth > 3) return good;
    const store = this.storeOf(t);
    for (const g of Object.keys(buildingRecipe(has).in))
      // on Hard a town runs on its own store: the depot's stock is no help to its works
      if (SOURCES[g] && (store?.get(g) ?? 0) + (gameMode() === 'hard' ? 0 : this.bank.get(g)) < 5)
        return this.shortest(t, g, depth + 1);
    return good;
  }

  // ------------------------------------------------------------------ raw materials
  /**
   * (c) what the stock lacks of the building materials is bought, when money is twice the price:
   * into the common stock (or the depot's), and on Hard into each town's store too, which its
   * works and sites run on.
   */
  private restock() {
    // trains that run are kept in water and coal, or the yards' goods never arrive
    const floors = this.w.fleet.trains.length ? { ...FLOOR, water: 200, coal: 100 } : FLOOR;
    this.buyUp(this.bank, floors);
    if (gameMode() !== 'hard') return;
    for (const t of this.towns()) {
      const store = this.storeOf(t);
      if (store) this.buyUp(store, FLOOR);
    }
  }
  private buyUp(store: ResourceStore, floors: Record<string, number>) {
    for (const [g, floor] of Object.entries(floors)) {
      const n = Math.floor(Math.min(floor - store.get(g), store.cap(g) - store.get(g)));
      if (n < floor / 2) continue;
      const money = n * this.w.trade.spotQuote(g).buy;
      if (this.w.economy.money <= 2 * money + KEEP_MONEY) continue;
      if (!this.w.economy.spend(money, 'purchase')) continue;
      store.add(g, n);
      this.restocked[g] = (this.restocked[g] ?? 0) + n;
      this.note2(`short of ${g}: bought ${n}`);
    }
  }

  /**
   * A raw material is short and money is there: (a) one more yard on good free ground with track
   * to it, else (b) the chunk the game names, for the next one.
   */
  private rawShort(t: Town) {
    for (const [g, id] of [
      ['wood', 'lumber'],
      ['stone', 'quarry'],
    ] as const) {
      // iron is ground out of stone, so a lack of iron asks for quarries too
      // what had to be bought since the last yard was short, whatever the stock holds now
      const bought = (this.restocked[g] ?? 0) > (this.restockedSeen[g] ?? 0);
      const short =
        bought ||
        this.bank.get(g) < FLOOR[g] ||
        new RegExp(` ${g}(,|$)`).test(this.waiting) ||
        (g === 'stone' && this.bank.get('iron') < FLOOR.iron);
      if (!short || (this.nextYard[id] ?? 0) > this.minute) continue;
      if (this.w.economy.money < YARD_MONEY || this.w.builder.kindCount(id) >= MOST_YARDS) continue;
      this.nextYard[id] = this.minute + 6;
      this.restockedSeen[g] = this.restocked[g] ?? 0;
      this.note2(`short of ${g}`);
      if (!this.yard(t, id)) this.land(id);
    }
  }

  /** (b) buy the chunk `landWorth` names, or with no ground to reach, the one with a place. */
  private land(id: string): boolean {
    const b = this.w.builder;
    const at = landWorth(b, id) ?? knownGround(b, id).find((v) => v.toBuy);
    if (!at) return false;
    const chunk = b.regions.regionIndex(at.x, at.y);
    const price = b.regions.price(chunk);
    if (this.w.economy.money - price < YARD_MONEY || !this.w.economy.spend(price)) return false;
    b.regions.own(chunk);
    this.note2(`bought a chunk for ${price} (${id})`);
    this.nextYard[id] = this.minute + 0.5;
    return true;
  }

  /** (a) one more yard of a kind, its goods on their way to where they are used. */
  private yard(t: Town, id: string): boolean {
    if (lockReason(`station:${id}`, this.w.economy)) return false;
    // on Easy every yard works straight into the stock: a piece of track beside it is enough
    if (gameMode() === 'easy') {
      const cost = this.stationCost(id);
      for (const v of knownGround(this.w.builder, id)) {
        if (v.toBuy || v.factor < POOR_GROUND) continue;
        const s = this.stationAt(id, v, cost);
        if (s) {
          this.note2(`${id} at ${v.x},${v.y} factor ${s.terrainFactor.toFixed(2)}`);
          return true;
        }
      }
      return false;
    }
    return this.railYard(t, id);
  }

  /** Where new rails may start: a free gate, or an open end of what runs out of a gate. */
  private lineStarts(cls: 'narrow' | 'branch'): LineStart[] {
    const { track, fleet } = this.w;
    const out: LineStart[] = [];
    for (const depot of this.w.builder.depots()) {
      if ((depot.def.gauge === 'narrow' ? 'narrow' : 'branch') !== cls) continue;
      for (const gate of depot.gateTiles()) {
        const add = (x: number, y: number, d: Dir) => {
          const nx = x + DIR_DX[d];
          const ny = y + DIR_DY[d];
          if (!track.has(nx, ny) && !depot.covers(nx, ny)) out.push({ x, y, d, gate });
        };
        if (!track.has(gate.x, gate.y)) {
          const d = outward(depot, gate);
          if (d !== undefined) add(gate.x, gate.y, d);
          continue;
        }
        for (const n of fleet.reachableTiles([gate.y * track.w + gate.x])) {
          const x = n % track.w;
          const y = Math.floor(n / track.w);
          for (const d of DIRS) if (track.opensTo(x, y, d)) add(x, y, d);
        }
        if (cls === 'narrow') out.push(...this.switchStarts(gate));
      }
    }
    return out;
  }

  /** Where narrow rails out of a gate can take a switch: a plain straight clear of the platforms. */
  private switchStarts(gate: Tile): LineStart[] {
    const { track, builder } = this.w;
    const out: LineStart[] = [];
    const held = new Set(builder.stations.flatMap((s) => builder.platformTiles(s).map(k)));
    // outward from the gate, so that the way each tile was reached is the way back to the depot
    const seen = new Set([k(gate)]);
    const queue: { x: number; y: number; back?: Dir; far: number }[] = [{ ...gate, far: 0 }];
    for (const { x, y, back, far } of queue) {
      const p = track.get(x, y);
      const plain = p?.kind === 'straight' && p.cls === 'narrow' && (p.cls2 ?? p.cls) === 'narrow';
      if (plain && back !== undefined && far >= 3 && !held.has(k({ x, y })))
        for (const d of [(back + 1) % 4, (back + 3) % 4] as Dir[])
          if (!track.has(x + DIR_DX[d], y + DIR_DY[d])) out.push({ x, y, d, gate, points: back });
      for (const d of DIRS) {
        const next = { x: x + DIR_DX[d], y: y + DIR_DY[d] };
        if (seen.has(k(next)) || !track.connected(x, y, d)) continue;
        seen.add(k(next));
        queue.push({ ...next, back: ((d + 2) % 4) as Dir, far: far + 1 });
      }
    }
    return out;
  }

  private consist(cls: 'narrow' | 'branch', id: string): { locos: string[]; wagons: string[] } {
    const bulk = stationDef(id).produces[0].cargo === 'wood' || id === 'farm';
    const wagon =
      cls === 'narrow' ? (bulk ? 'narrow_box' : 'mine_tub') : bulk ? 'flatbed' : 'wood_hopper';
    return { locos: [cls === 'narrow' ? 'mav490' : 'mav375'], wagons: [wagon, wagon] };
  }

  /** The stations whose platform the rails out of a gate reach. */
  private onLine(gate: Tile): Station[] {
    const { track, builder, fleet } = this.w;
    const reach = fleet.reachableTiles([gate.y * track.w + gate.x]);
    return builder.stations.filter(
      (s) => !s.def.depot && builder.platformTiles(s).some((p) => reach.has(p.y * track.w + p.x)),
    );
  }
  private callers(s: Station) {
    return this.w.fleet.trains.filter((v) => v.schedule.some((p) => p.stationId === s.id));
  }

  /**
   * The vehicles of a train as the Crafting and depot screens give them: free ones from the shed,
   * the rest built from known recipes, with what the stock lacks bought. Null when not to be had.
   */
  private vehicles(ids: string[]): number[] | null {
    const { crafting, inventory, trade, economy, clock } = this.w;
    const uids: number[] = [];
    for (const id of ids) {
      let item = inventory.items.find(
        (i) => i.defId === id && i.assigned === null && !uids.includes(i.uid),
      );
      if (!item) {
        if (!crafting.knows(id)) return null;
        const lack = Object.entries(crafting.instanceCost(id))
          .map(([g, v]) => [g, Math.ceil(v - this.bank.get(g))] as const)
          .filter(([, v]) => v > 0);
        const money = lack.reduce((a, [g, v]) => a + v * trade.spotQuote(g).buy, 0);
        if (money > 0) {
          if (economy.money - money < KEEP_MONEY || !economy.spend(money, 'purchase')) return null;
          for (const [g, v] of lack) this.bank.add(g, v);
        }
        const made = crafting.craft(id, this.bank, clock.time);
        if (!made?.ok) return null;
        item = made.item;
      }
      uids.push(item.uid);
    }
    return uids;
  }

  /** A further train for a yard: out to it and back to the depot, by the warehouse on Hard. */
  private sendTo(s: Station, depot: Station, consist: { locos: string[]; wagons: string[] }) {
    const goal: TrainGoal = { ...emptyGoal(depot.id), ...consist };
    if (this.loop.jams(goal)) {
      this.unjam(goal);
      if (this.loop.jams(goal)) return 'the trains could not pass';
    }
    const { fleet } = this.w;
    const b = this.w.builder;
    const yard = { ...defaultStop(s.id), maxDwell: 90 };
    const home = { ...defaultStop(depot.id), load: 'none' as const, waitFull: false };
    const ways = [[yard, home]];
    const wh = b.stations.find((v) => v.def.id === 'warehouse');
    // on Hard a town lives on its own store: the goods are set down at its warehouse, if the
    // rails go there
    if (gameMode() === 'hard' && wh)
      ways.unshift([yard, { ...defaultStop(wh.id), load: 'none', waitFull: false }, home]);
    let why = 'no way there';
    for (const stops of ways) {
      const asked = fleet.previewModels(consist.locos, consist.wagons, stops, depot.id, 'schedule');
      if (asked.reason !== null) {
        why = asked.reason;
        continue;
      }
      const locos = this.vehicles(consist.locos);
      const wagons = locos && this.vehicles(consist.wagons);
      if (!locos || !wagons) return 'no vehicles to be had';
      const train = fleet.create(locos, wagons, stops, undefined, 'schedule', depot.id);
      if (typeof train === 'string') return train;
      this.note2(`train to ${s.name}${stops.length > 2 ? ' and the warehouse' : ''}`);
      return '';
    }
    return why;
  }

  /** None of a kind stands inside another's square. */
  private crowded(id: string, x: number, y: number) {
    return !!Territory.blocker(this.w.builder.stations, id, [{ x, y }]);
  }

  private railYard(t: Town, id: string): boolean {
    const b = this.w.builder;
    let best: {
      plan: NonNullable<ReturnType<typeof planGroundLine>>;
      cls: 'narrow' | 'branch';
    } | null = null;
    for (const cls of ['narrow', 'branch'] as const) {
      const c = this.consist(cls, id);
      const length = this.w.fleet.consistLength(c.locos, c.wagons);
      // the planner reads only the ground: a place where no such yard may stand counts as none
      const def = stationDef(id);
      const land = {
        map: b.map,
        track: b.track,
        stations: b.stations,
        openGround: (x: number, y: number) => b.openGround(x, y),
        checkLine: (p: Parameters<typeof b.checkLine>[0]) => b.checkLine(p),
        harvestFactor: (x: number, y: number) =>
          [0, 1, 2, 3].every((r) => b.siteRefusal(def, x, y, r) !== null) || this.crowded(id, x, y)
            ? 0
            : b.harvestFactor(x, y, id),
      };
      const plan = planGroundLine(land, this.lineStarts(cls), cls, length, id);
      if (
        plan &&
        (!best ||
          b.harvestFactor(plan.at.x, plan.at.y, id) >
            b.harvestFactor(best.plan.at.x, best.plan.at.y, id))
      )
        best = { plan, cls };
    }
    if (!best) return false;
    const { plan, cls } = best;
    const price: Cost = { ...plan.cost };
    for (const [g, v] of Object.entries(this.stationCost(id))) price[g] = (price[g] ?? 0) + v;
    if (!this.stock(price, plan.at, `${id} and its line`, true)) return false;
    const depot = b.depots().find((d) => d.gateTiles().some((g) => k(g) === k(plan.gate)));
    if (!depot || !b.placeLine(plan.pieces)) return false;
    for (const p of plan.pieces) this.railSet.add(k(p));
    // the rails may have cost more than planned (a switch, a harder tile): top the stock up
    this.stock(b.checkStation(plan.at.x, plan.at.y, id, 0).cost, plan.at, id, true);
    let s: Station | null = null;
    for (let rot = 0; rot < 4 && !s; rot++) s = b.placeStation(plan.at.x, plan.at.y, id, rot);
    if (!s) {
      const why = [0, 1, 2, 3].map((r) => b.checkStation(plan.at.x, plan.at.y, id, r).reason);
      this.note2(`rails laid for a ${id}, none stands at ${plan.at.x},${plan.at.y}: ${why[0]}`);
      return false;
    }
    this.note2(`${id} at ${s.x},${s.y} factor ${s.terrainFactor.toFixed(2)} on new rails`);
    // a train of that line takes it on its round while it has one yard or none; else its own
    const line = this.onLine(plan.gate).filter((v) => v !== s && v.def.terrain);
    const train = this.w.fleet.trains.find(
      (v) =>
        v.schedule.filter((p) => b.stationById(p.stationId)?.def.terrain).length === 1 &&
        v.schedule.some((p) => line.some((y) => y.id === p.stationId)) &&
        v.wagons.some((c) => c.def.accepts?.includes(stationDef(id).produces[0].cargo)),
    );
    if (train) {
      this.w.fleet.setSchedule(train, [{ ...defaultStop(s.id), maxDwell: 90 }, ...train.schedule]);
      this.note2(`${train.name} also calls at ${s.name}`);
      return true;
    }
    const why = this.sendTo(s, depot, this.consist(cls, id));
    if (why) this.note2(`no train to ${s.name}: ${why}`);
    return true;
  }

  /** More than one train for a rich yard where goods pile up, and a first one for one left out. */
  private moreTrains() {
    if (gameMode() === 'easy' || this.minute < this.nextTrain) return;
    this.nextTrain = this.minute + 2;
    const b = this.w.builder;
    for (const s of b.stations) {
      if (!s.def.terrain || s.outlet || s.work) continue;
      const full = s.fullest() >= 0.6 * s.capacity;
      const since = full ? (this.piled.get(s.id) ?? this.minute) : this.minute;
      this.piled.set(s.id, since);
      const callers = this.callers(s);
      // one no train calls at gets one at once; a further one when goods pile up
      if (callers.length && (!full || this.minute - since < 6)) continue;
      if (callers.length >= YARD_TRAINS) continue;
      const depot = b
        .depots()
        .find((d) => d.gateTiles().some((g) => this.onLine(g).some((v) => v === s)));
      if (!depot) continue;
      const cls = depot.def.gauge === 'narrow' ? 'narrow' : 'branch';
      const why = this.sendTo(s, depot, this.consist(cls, s.def.id));
      this.piled.set(s.id, this.minute);
      if (why) this.note2(`goods pile at ${s.name}, no further train: ${why}`);
      else return;
    }
  }

  /** Whether a yard's goods reach the town or the stock it draws on. */
  private feeds(t: Town, s: Station) {
    if (this.inTown(t, s.x, s.y) || gameMode() === 'easy') return true;
    const trains = this.callers(s);
    if (gameMode() === 'normal') return trains.length > 0;
    return trains.some((v) =>
      v.schedule.some((p) => {
        const to = this.w.builder.stationById(p.stationId);
        return to?.def.id === 'warehouse' && this.inTown(t, to.x, to.y);
      }),
    );
  }

  // ------------------------------------------------------------------ towns and houses
  /** The ground a town at `c` would have: free tiles, and the best harvest of each kind. */
  private siteScore(c: Tile) {
    const b = this.w.builder;
    let free = 0;
    const best: Record<string, number> = {};
    for (const v of this.tilesWithin(c, TOWN_RADIUS)) {
      if (!this.free(v.x, v.y)) continue;
      free++;
      for (const id of ['farm', 'lumber', 'quarry'])
        best[id] = Math.max(best[id] ?? 0, b.harvestFactor(v.x, v.y, id));
      if (this.standsOn(v, 'pump')) best.pump = 1;
      if (TERRAIN_NAMES[terrainAt(this.w.map, v.x, v.y)] === 'hill') best.hill = 0.5;
    }
    const ground = (best.farm ?? 0) + (best.lumber ?? 0) + (best.quarry ?? 0) + (best.pump ?? 0);
    return free / 100 + ground + (best.hill ?? 0);
  }

  private found(): boolean {
    const d = this.depot;
    const others = this.towns().map((t) => this.hall(t));
    const spots: { t: Tile; s: number }[] = [];
    for (let y = 2; y < this.w.map.h - 2; y += 2)
      for (let x = 2; x < this.w.map.w - 2; x += 2) {
        if (!this.w.regions.isTileUnlocked(x, y)) continue;
        const far = this.dist({ x, y }, d);
        if (far > rules.buildReach + 6 * others.length * 4 || far < 6) continue;
        if (others.some((o) => this.dist({ x, y }, o) <= 2 * TOWN_RADIUS)) continue;
        if (!this.free(x, y)) continue;
        // where goods stay with their town, a line near by is what takes them to the depot
        const served =
          gameMode() === 'normal' &&
          this.own.some(
            (l) => l.cls === 'narrow' && l.tiles.some((r) => this.dist(r, { x, y }) <= 5),
          );
        spots.push({ t: { x, y }, s: this.siteScore({ x, y }) - far * 0.02 + (served ? 2 : 0) });
      }
    spots.sort((a, z) => z.s - a.s);
    for (const { t } of spots.slice(0, 12)) {
      const s = this.stationAt('town', t, this.stationCost('town'));
      if (s) {
        this.halls.push(s.id);
        this.note2(`town at ${t.x},${t.y}`);
        return true;
      }
      if (this.waiting) return false;
    }
    return false;
  }

  private warehouseFor(t: Town): boolean {
    const c = this.hall(t);
    const spots = this.tilesWithin(c, 5)
      .filter((v) => this.inTown(t, v.x, v.y) && this.free(v.x, v.y))
      .sort((a, z) => this.dist(a, c) - this.dist(z, c));
    const cost = this.stationCost('warehouse');
    if (gameMode() === 'normal') {
      // beside a line that has trains, so that they can take the town's goods to the depot
      const rails = this.own.filter((l) => l.cls === 'narrow').flatMap((l) => l.tiles);
      spots.sort(
        (a, z) =>
          Number(rails.some((r) => this.dist(r, z) <= 1)) -
          Number(rails.some((r) => this.dist(r, a) <= 1)),
      );
    }
    for (const v of spots) {
      if (this.stationAt('warehouse', v, cost)) {
        this.note2(`warehouse at ${v.x},${v.y}`);
        return true;
      }
      if (this.waiting) return false;
    }
    return false;
  }

  /**
   * Normal: a town's goods reach the common stock only by train. The line nearest the warehouse is
   * run on to it where none passes, and each train of that line calls there on its round.
   */
  private haul(t: Town) {
    const b = this.w.builder;
    const wh = b.stations.find((s) => s.def.id === 'warehouse' && this.inTown(t, s.x, s.y));
    if (!wh) return;
    const at = (tiles: Tile[], s: Station) => {
      const plat = new Set(b.platformTiles(s).map(k));
      return tiles.some((r) => plat.has(k(r)));
    };
    let lines = this.own.filter((l) => l.cls === 'narrow' && at(l.tiles, wh));
    const trainsOn = (tiles: Tile[]) =>
      this.w.fleet.trains.filter((v) =>
        v.schedule.some((p) => {
          const s = b.stationById(p.stationId);
          return !!s && !s.def.depot && s !== wh && at(tiles, s);
        }),
      );
    if (!lines.some((l) => trainsOn(l.tiles).length) && this.minute >= this.nextHaul) {
      this.nextHaul = this.minute + 10;
      const near = this.own
        .filter((l) => l.cls === 'narrow' && trainsOn(l.tiles).length)
        .sort((a, z) => this.dist(a.tiles.at(-1)!, wh) - this.dist(z.tiles.at(-1)!, wh));
      for (const l of near) {
        this.stock({ wood: 30, iron: 30 }, wh, 'haul track', true);
        this.toward(l, wh);
        if (at(l.tiles, wh)) {
          this.note2(`line run on to the warehouse`);
          lines = [l];
          break;
        }
      }
    }
    // two trains carry the town's goods: with more of them the goods are mostly on the road
    let hauling = this.w.fleet.trains.filter((v) =>
      v.schedule.some((p) => p.stationId === wh.id),
    ).length;
    for (const l of lines)
      for (const train of trainsOn(l.tiles)) {
        if (hauling >= HAULERS) return;
        if (train.schedule.some((p) => p.stationId === wh.id)) continue;
        hauling++;
        const depot = train.schedule.filter((p) => b.stationById(p.stationId)?.def.depot);
        const yards = train.schedule.filter((p) => !depot.includes(p));
        const stop = { ...defaultStop(wh.id), unload: 'none' as const, waitFull: false };
        this.w.fleet.setSchedule(train, [...yards, stop, ...depot]);
        this.note2(`${train.name} calls at the warehouse`);
      }
  }

  /** A house in the town, off the best harvest ground while there is other. */
  private house(t: Town): boolean {
    const b = this.w.builder;
    const c = this.hall(t);
    const worth = (v: Tile) =>
      Math.max(b.harvestFactor(v.x, v.y, 'lumber'), b.harvestFactor(v.x, v.y, 'quarry'));
    const spots = this.tilesWithin(c, TOWN_RADIUS)
      .filter((v) => this.inTown(t, v.x, v.y) && this.free(v.x, v.y))
      .map((v) => ({ v, s: this.dist(v, c) + 2 * worth(v) }))
      .sort((a, z) => a.s - z.s);
    for (const { v } of spots) {
      const check = b.checkDecor(v.x, v.y, 'townhouse', 0);
      if (!check.ok && !check.missing) continue;
      if (!this.stock(check.cost, v, 'house')) return false;
      if (!b.placeDecor(v.x, v.y, 'townhouse', 0)) continue;
      this.note2(`house at ${v.x},${v.y}`);
      return true;
    }
    return false;
  }

  /** Poles from the live grid to each house that has none, for the houses that need current. */
  private wire(): void {
    const b = this.w.builder;
    const power = this.w.power;
    const dark = [...this.w.houses.houses.values()].filter(
      (h) => h.level >= 3 && !this.w.houses.powered(h.x, h.y) && !this.boxed.has(k(h)),
    );
    if (!dark.length || !power.plants) return;
    const h = dark[0];
    // breadth first from every live pole and plant, in hops a wire spans
    const from: Tile[] = [];
    for (const e of power.edges()) if (e.live) from.push(e.a, e.b);
    for (const v of b.buildings.values())
      if (buildingDef(v.id).power && !v.work) from.push({ x: v.x, y: v.y });
    const prev = new Map<number, Tile | null>(from.map((v) => [k(v), null]));
    const queue = [...from];
    for (let i = 0; i < queue.length && i < 4000; i++) {
      const at = queue[i];
      if (this.dist(at, h) <= 1 && prev.get(k(at))) {
        const path: Tile[] = [];
        for (let v: Tile | null | undefined = at; v && prev.get(k(v)); v = prev.get(k(v)))
          path.push(v);
        for (const v of path.reverse()) {
          if (b.decorAt(v.x, v.y)) continue;
          const c = b.checkDecor(v.x, v.y, 'power_line', 0);
          if (!c.ok && !c.missing) return;
          if (!this.stock(c.cost, v, 'power line', true)) return;
          b.placeDecor(v.x, v.y, 'power_line', 0);
        }
        this.note2(`${path.length} poles to the house at ${h.x},${h.y}`);
        return;
      }
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const v = { x: at.x + dx, y: at.y + dy };
          if (prev.has(k(v))) continue;
          const c = b.checkDecor(v.x, v.y, 'power_line', 0);
          if (!c.ok && !c.missing) continue;
          prev.set(k(v), at);
          queue.push(v);
        }
    }
    // boxed in: a Battery on powered ground within six tiles lights it, as a player would
    const near = this.tilesWithin(h, 6)
      .filter((v) => power.isPowered(v.x, v.y) && this.free(v.x, v.y))
      .sort((a, z) => this.dist(a, h) - this.dist(z, h));
    for (const v of near) {
      const c = b.checkBuilding(v.x, v.y, 'substation');
      if (!c.ok && !c.missing) continue;
      if (!this.stock(c.cost, v, 'substation')) return;
      if (!b.placeBuilding(v.x, v.y, 'substation')) continue;
      this.note2(`battery at ${v.x},${v.y} for the house at ${h.x},${h.y}`);
      return;
    }
    this.boxed.add(k(h));
    this.waiting = `no way for current to the house at ${h.x},${h.y}`;
  }

  /** Raise a house of the town to the goal's level, one of the lowest first. */
  private raise(t: Town, level: number): boolean {
    const hs = this.w.houses;
    const list = this.houses(t)
      .filter((h) => h.level < level && !h.work)
      .sort((a, z) => a.level - z.level);
    for (const h of list) {
      const c = hs.canUpgrade(h);
      if (!c.ok) {
        if (!c.missing) {
          this.waiting = `house upgrade: ${c.reason}`;
          continue;
        }
      }
      if (!this.stock(c.cost, h, `house level ${h.level + 1}`)) return false;
      if (!hs.upgrade(h)) continue;
      this.note2(`house at ${h.x},${h.y} to level ${h.level + 1}`);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ the turn
  private ageTurn() {
    this.note_short();
    const w = this.w;
    if (w.economy.ageReady) {
      w.economy.enterNextAge();
      w.crafting.onAgeEntered(w.economy.tier);
      this.step.nextAgeCheck = 0;
      this.ageAt.set(w.economy.tier, this.minute);
      this.note2(`enters age ${shownAge(w.economy.tier)}`);
      this.blocked.clear();
      this.townBlocked = 0;
    }
    this.sellSurplus();
    const goal = this.goal();
    if (!goal) return;
    this.moreTrains();
    if (this.towns().length) this.rawShort(this.towns()[0]);
    this.restock();
    this.waiting = '';
    this.wire();
    if (gameMode() === 'hard') this.feedSites();
    if (gameMode() === 'hard' && this.openSites() >= 8) {
      this.waiting = 'sites wait for material';
      return;
    }
    if (!this.towns().length) {
      this.found();
      return;
    }
    // residents the plan's houses hold, over all towns
    const cap = content.houses.capacity;
    const planned = () =>
      [...w.houses.houses.values()].reduce((a, h) => {
        const l = h.work?.to ?? h.level;
        // a house no current reaches counts for nothing: another one is wanted
        return a + (l >= goal.level && !this.boxed.has(k(h)) ? cap[l - 1] : 0);
      }, 0);
    const enough = planned() >= goal.target * SPARE;
    for (const t of this.towns()) {
      if (gameMode() !== 'easy' && !w.towns.members(t).warehouses) {
        if (this.warehouseFor(t)) return;
        if (this.waiting) return;
      }
      if (gameMode() === 'normal') this.haul(t);
      // an empty larder comes before everything: food bought at the market ends a game
      const larder = this.storeOf(t);
      // on Normal the common stock feeds the town too
      const spare = gameMode() === 'normal' ? this.bank.get('food') : 0;
      const hungry =
        !!larder &&
        this.houses(t).length > 0 &&
        larder.get('food') + spare < 30 &&
        this.minute > 20;
      if (hungry) {
        const source = larder.get('wheat') < 10 ? 'wheat' : 'food';
        if ((this.blocked.get('hungry') ?? 0) <= this.minute) {
          this.blocked.set('hungry', this.minute + 4);
          this.more(t, source);
        }
        return;
      }
      // what is short -> what to do
      const { demand, supply } = this.balance(t, goal.level);
      const lacking = this.lacking();
      for (const good of ORDER) {
        const want = demand[good] ?? 0;
        if (want <= 0 || (this.blocked.get(good) ?? 0) > this.minute) continue;
        if ((supply[good] ?? 0) >= want * MARGIN) continue;
        if (!this.firstOpen(good)) continue;
        if (this.more(t, good)) return;
        if (this.waiting) {
          // a maker that waits for material is saved up for: nothing else is built meanwhile
          if (/needs/.test(this.waiting)) {
            this.materialMaker(t);
            return;
          }
          break;
        }
        this.blocked.set(good, this.minute + 10);
        this.note2(
          `no room for more ${good} (${Math.round(supply[good] ?? 0)} of ${Math.round(want)})`,
        );
      }
      // the houses go without although the makers should do: one maker more, now and then
      for (const good of Object.keys(lacking)) {
        const g = good === 'power' ? 'power' : good;
        if (!SOURCES[g] || (this.blocked.get(`lack ${g}`) ?? 0) > this.minute) continue;
        this.blocked.set(`lack ${g}`, this.minute + 20);
        if (this.more(t, this.shortest(t, g))) return;
      }
      if (enough) continue;
      // houses: new ones until the plan is full, then their levels
      const at = this.houses(t).filter((h) => (h.work?.to ?? h.level) >= goal.level).length;
      const lows = this.houses(t).length - at;
      if (lows > 0 && this.raise(t, goal.level)) return;
      if (this.towns().length && planned() + lows * cap[goal.level - 1] < goal.target * SPARE) {
        const need = Math.ceil((goal.target * SPARE) / cap[goal.level - 1]);
        if (w.houses.houses.size - this.boxed.size < need + 2 && this.house(t)) return;
      }
    }
    if (enough || this.waiting) return;
    if (this.towns().length < MAX_TOWNS && this.minute >= this.townBlocked) {
      const need = Math.ceil((goal.target * SPARE) / cap[goal.level - 1]);
      if (w.houses.houses.size - this.boxed.size >= need) return;
      this.townBlocked = this.minute + 15;
      this.found();
    }
  }

  /** While a good to build with is waited for: more of its maker, when it can be had. */
  private materialMaker(t: Town): boolean {
    const goods = ['wood', 'stone', 'iron'].filter((g) =>
      new RegExp(` ${g}(,|$)`).test(this.waiting),
    );
    const was = this.waiting;
    this.waiting = '';
    for (const g of goods) {
      const has =
        g === 'iron'
          ? this.makersOfWorks(t, 'grinder').length
          : this.w.builder.stations.filter(
              (s) => s.def.id === SOURCES[g][0].id && this.inTown(t, s.x, s.y),
            ).length;
      if (has >= MATERIAL_MAKERS) continue;
      if (this.more(t, g)) return true;
    }
    this.waiting = was;
    return false;
  }

  get townCount() {
    return this.towns().length;
  }
  /** Stores of the towns, for a report. */
  townStocks(): string {
    return this.towns()
      .map((t) => {
        const c = this.hall(t);
        const s = this.w.stores.townStore(c.x, c.y);
        if (!s) return 'global';
        return ['food', 'wheat', 'wood', 'stone', 'coal', 'iron', 'goods']
          .map((g) => `${g} ${Math.round(s.get(g))}`)
          .join(' ');
      })
      .join(' / ');
  }
  /** The open sites and what they still want, for a report. */
  siteWants(): string {
    const b = this.w.builder;
    const out: string[] = [];
    for (const [name, work] of [
      ...b.stations.map((v) => [v.def.id, v.work] as const),
      ...[...b.buildings.values()].map((v) => [v.id, v.work] as const),
      ...[...this.w.houses.houses.values()].map((v) => ['house', v.work] as const),
    ]) {
      if (!work?.site) continue;
      const want = Object.entries(work.site.need)
        .map(([g, v]) => [g, Math.ceil(v - (work.site!.got[g] ?? 0))] as const)
        .filter(([, v]) => v > 0)
        .map(([g, v]) => `${v} ${g}`);
      out.push(`${name}(${want.join(' ') || 'building'})`);
    }
    return out.join(' ');
  }
  /** The yards at the end, each kind with its factors, for a report. */
  yards(): string {
    const n: Record<string, string[]> = {};
    for (const s of this.w.builder.stations)
      if (s.def.terrain) (n[s.def.id] ??= []).push(s.terrainFactor.toFixed(2));
    return Object.entries(n)
      .map(([a, v]) => `${a} ${v.length}: ${v.join(' ')}`)
      .join(' | ');
  }
  /** The global stock (or the depot's), for a report. */
  bankStocks(): string {
    return ['wood', 'stone', 'iron', 'coal', 'water', 'food', 'wheat']
      .map((g) => `${g} ${Math.round(this.bank.get(g))}`)
      .join(' ');
  }
  /** Sites of station, works, for a report. */
  census(): string {
    const n: Record<string, number> = {};
    for (const s of this.w.builder.stations) n[s.def.id] = (n[s.def.id] ?? 0) + 1;
    for (const b of this.w.builder.buildings.values()) n[b.id] = (n[b.id] ?? 0) + 1;
    return Object.entries(n)
      .map(([a, v]) => `${a}:${v}`)
      .join(' ');
  }
}
