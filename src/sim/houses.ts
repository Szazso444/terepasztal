import type { Builder, Decor, PlacementCheck } from './build';
import { decorDef } from './build';
import { structureTop } from '../world/clearance';
import { levelKey, lockReason } from './unlocks';
import type { Town, TownRegistry } from './towns';
import { scaleCost, type ResourceStore } from './stores';
import type { Station } from './stations';
import { content, type Cost } from '../data/content';
import { rules, daySeconds } from './rules';
import { STR } from '../strings';
import { sfx } from '../engine/audio';
import { Needs, type NeedsJSON } from './needs';
import { hash2 } from '../engine/rng';
import {
  advanceWork,
  isSite,
  startSite,
  startWork,
  workFromJSON,
  workProgress,
  workToJSON,
  type Upgraded,
  type Work,
  type WorkSite,
} from './upgrade';

/** Decor id of the townhouse (its tile, cost and toolbar slot stay with the decor system). */
export const HOUSE_ID = 'townhouse';
/**
 * The looks of a finished house by level, as what follows `townhouse` in the frame's name, so that
 * a street is no row of one house. The tile decides which one stands there, for good: nothing of
 * it is kept in the save. A level past the last draws the last.
 */
export const HOUSE_LOOKS: readonly (readonly string[])[] = [
  ['', '_12', '_13'],
  ['_22', '_2'],
  ['_32', '_3'],
  ['_42', '_4'],
  ['_52', '_5'],
  ['_62', '_6'],
];
/** A townhouse: the decor piece on its tile plus the people in it and how far it is built. */
export interface House {
  x: number;
  y: number;
  /** 1 .. number of capacity steps in the data */
  level: number;
  residents: number;
  /** construction, 0 = foundations laid .. 1 = finished */
  progress: number;
  /** in-game days spent waiting for the next resident */
  grow: number;
  /** in-game days spent at capacity (a full house grows a storey on its own) */
  full: number;
  /** the upgrade under way, absent when none is: nobody moves in, the residents stay */
  work?: Work;
  /** the town council put it up, absent for the player's */
  council?: true;
  /** in-game days with every need met without a break, up to 1 (`src/sim/needs.ts`) */
  metDays?: number;
  /** in-game days a need has gone unmet without a break */
  unmetDays?: number;
  /** the part of a resident that is on the way out */
  leaving?: number;
}
export interface HouseJSON {
  x: number;
  y: number;
  level: number;
  residents: number;
  progress: number;
  grow?: number;
  full?: number;
  /** v15: the upgrade under way, null for none */
  work?: Work | null;
  /** v35: the town council put it up */
  council?: true;
  /** v37: the need counters of `House`, each left out while 0 */
  metDays?: number;
  unmetDays?: number;
  leaving?: number;
}
export interface HousesJSON {
  list: HouseJSON[];
  /** [town id, game time] of recent train arrivals (the town's traffic) */
  arrivals: [number, number][];
  /** towns a train has already reached (first-train newcomers granted) */
  visited: number[];
  /** v37: the shares, warnings and unpaid sum of the needs */
  needs?: NeedsJSON;
}
/** Construction stages 0..2; 3 = finished. */
export type HouseStage = 0 | 1 | 2 | 3;
/** Housing figures of one town for the town panel. */
export interface TownHousing {
  houses: number;
  building: number;
  capacity: number;
  residents: number;
  growthPerDay: number;
  /** residents at which the town builds the next house */
  spawnAt: number;
  /** train arrivals inside the traffic window */
  traffic: number;
  /** houses built per spawn (1 + traffic / trafficPerMul, capped) */
  mul: number;
  /** no tile left to build on */
  cramped: boolean;
}

/**
 * Houses grow residents while their town's store has food and their needs are met
 * (`src/sim/needs.ts`), up to their completed housing capacity. Construction and upgrades are paid player actions, an upgrade from the house's own town store.
 * Townhouses remain the separate civic anchors. The decor entry owns placement; this registry keeps
 * construction and residential state.
 */
export class HouseRegistry {
  readonly houses = new Map<number, House>();
  private arrivals: { town: number; at: number }[] = [];
  private visited = new Set<number>();
  /** game time after which a town that found no free tile may look again */
  private retryAt = new Map<number, number>();
  /** sprite or panel refresh after a stage or level change, and when an upgrade starts */
  onChanged: ((h: House) => void) | null = null;
  /** fired when an upgrade raises a house's level: at once, or when its work is done */
  onUpgraded: ((e: Upgraded) => void) | null = null;
  onMessage: ((msg: string, kind: 'info' | 'warn' | 'good') => void) | null = null;
  /** has the house at the tile current? The game asks the pole grid and the batteries */
  powered: (x: number, y: number) => boolean = () => false;
  /** what the residents use beyond food, and what they pay for it */
  readonly needs: Needs;

  constructor(
    private readonly builder: Builder,
    private readonly towns: TownRegistry,
  ) {
    builder.houseWorks = {
      byCouncil: (x, y) => !!this.at(x, y)?.council,
      at: (x, y) => this.at(x, y)?.work,
      level: (x, y) => this.at(x, y)?.level ?? 1,
      set: (x, y, work) => this.setWork(x, y, work),
    };
    this.needs = new Needs({
      houses: this,
      stores: () => this.builder.stores,
      towns: this.towns,
      say: (msg) => this.onMessage?.(msg, 'warn'),
    });
    towns.needsUse = (houses) => this.needs.townUse(houses.flatMap((d) => this.at(d.x, d.y) ?? []));
  }

  /** A house just placed goes up as a site: its work is the site, and nobody builds on until it is done. */
  setWork(x: number, y: number, work: Work) {
    const h = this.at(x, y);
    if (!h) return;
    h.work = work;
    this.onChanged?.(h);
  }

  private key(x: number, y: number) {
    return y * this.builder.map.w + x;
  }
  get cfg() {
    return content.houses;
  }
  get maxLevel() {
    return this.cfg.capacity.length;
  }
  static isHouse(d: Decor) {
    return !!decorDef(d.id).residents;
  }
  at(x: number, y: number): House | undefined {
    return this.houses.get(this.key(x, y));
  }
  /** Keep the registry in step with the decor map (called for every decor change). */
  sync(d: Decor, removed: boolean) {
    if (!HouseRegistry.isHouse(d)) return;
    const k = this.key(d.x, d.y);
    if (removed) {
      // a house pulled down during its upgrade is gone for good, and so is the work
      const h = this.houses.get(k);
      if (h) delete h.work;
      this.houses.delete(k);
      return;
    }
    if (!this.houses.has(k))
      this.houses.set(k, { x: d.x, y: d.y, level: 1, residents: 0, progress: 0, grow: 0, full: 0 });
  }
  /** A house back with its decor piece (an undo): `sync` then finds it standing, as it was. */
  restore(h: House) {
    this.houses.set(this.key(h.x, h.y), h);
  }
  /** Pre-built houses (a level's content) stand finished with their first residents. */
  finishAll() {
    for (const h of this.houses.values())
      if (h.progress < 1) {
        h.progress = 1;
        h.residents = Math.min(this.capacity(h), this.cfg.startResidents);
        this.onChanged?.(h);
      }
  }

  capacity(h: House) {
    const c = this.cfg.capacity;
    return c[Math.min(c.length, Math.max(1, h.level)) - 1];
  }
  finished(h: House) {
    return h.progress >= 1;
  }
  stage(h: House): HouseStage {
    if (this.finished(h)) return 3;
    return Math.min(2, Math.floor(h.progress * 3)) as HouseStage;
  }
  /** Atlas frame of a house at its stage, or its level's look for its tile. */
  frame(h: House) {
    const s = this.stage(h);
    if (s < 3) return `structures/${HOUSE_ID}_s${s}`;
    const looks = HOUSE_LOOKS[Math.min(h.level, HOUSE_LOOKS.length) - 1];
    return `structures/${HOUSE_ID}${looks[Math.floor(hash2(h.x, h.y, 0x40a5e) * looks.length)]}`;
  }
  /** Frame for any decor piece: houses by stage and level, everything else by id. */
  frameFor(d: Decor) {
    const h = HouseRegistry.isHouse(d) ? this.at(d.x, d.y) : undefined;
    return h ? this.frame(h) : `structures/${d.id}`;
  }
  residentsAt(x: number, y: number) {
    return this.at(x, y)?.residents ?? 0;
  }
  residentsTotal() {
    let n = 0;
    for (const h of this.houses.values()) n += h.residents;
    return n;
  }
  /** The store of the town the house stands in and what that draws on, which feed it. */
  store(h: House): ResourceStore | null {
    const stores = this.builder.stores;
    return stores.drawsFrom(stores.townStore(h.x, h.y));
  }
  /**
   * People only move in while their town's store has food and no famine. A house outside every town
   * has no store to eat from: it eats nothing and starves never, but nobody moves in either.
   */
  foodOk(h: House) {
    const s = this.store(h);
    return !!s && s.get('food') > 0 && !s.famine;
  }
  /** A house being upgraded, or one that has gone without for a day, lets nobody in. */
  open(h: House) {
    return this.finished(h) && !h.work && !this.needs.stalled(h);
  }
  /** Days until the next resident arrives in a house (null when nobody is coming). */
  growthDaysLeft(h: House): number | null {
    if (!this.open(h) || h.residents >= this.capacity(h) || !this.foodOk(h)) return null;
    return Math.max(0, this.cfg.growthDays - h.grow);
  }

  // ------------------------------------------------------------------ upgrades
  upgradeCost(h: House): Cost | null {
    if (h.level >= this.maxLevel) return null;
    const c = this.cfg.upgradeCost[h.level - 1] ?? {};
    return this.builder.free ? {} : scaleCost(c, rules.buildCostMul);
  }
  /**
   * Whether the player may pay for the next level: built, opened by the age, affordable at the
   * nearest store in reach that holds the whole cost (`Builder.affordable`, as for any building
   * work), which the check names (`payer`).
   */
  canUpgrade(h: House): PlacementCheck {
    if (h.work) return { ok: false, cost: {}, reason: STR.build.upgradingNow };
    const cost = this.upgradeCost(h);
    if (!cost) return { ok: false, cost: {}, reason: STR.house.maxed };
    if (!this.finished(h)) return { ok: false, cost, reason: STR.house.building };
    const low = this.underBridge(h);
    if (low) return { ok: false, cost, reason: low };
    if (this.builder.free) return { ok: true, cost };
    const locked = lockReason(levelKey('house', h.level + 1), this.builder.economy);
    if (locked) return { ok: false, cost, reason: locked };
    const short = this.needs.refusal(h);
    if (short) return { ok: false, cost, reason: short };
    return this.builder.siteCheck(cost, h.x, h.y);
  }
  /**
   * The player pays for a bigger house from the store the check named, and the work starts: the
   * level rises when its time is up (`tickWorks`), at once in the editor or when upgrades take no
   * time.
   */
  upgrade(h: House) {
    if (this.at(h.x, h.y) !== h) return false;
    const c = this.canUpgrade(h);
    if (!c.ok) return false;
    if (!this.builder.pay(c, h.x, h.y)) return false;
    sfx('station.upgrade');
    const work = c.site
      ? startSite(h.level + 1, c.cost)
      : this.builder.free
        ? null
        : startWork(h.level + 1);
    if (!work) {
      this.levelUp(h);
      return true;
    }
    h.work = work;
    this.onChanged?.(h);
    return true;
  }
  /** Why a house may not grow a storey for the bridge over it, or null. */
  private underBridge(h: House): string | null {
    return this.builder.underDeck(h.x, h.y, structureTop(HOUSE_ID, h.level + 1));
  }
  /** Start the next storey for the town council, which has chosen the house and pays for it. */
  councilUpgrade(h: House) {
    if (this.at(h.x, h.y) !== h || !this.finished(h) || h.work || h.level >= this.maxLevel)
      return false;
    if (this.underBridge(h) || !this.needs.ready(h)) return false;
    const work = startWork(h.level + 1);
    if (!work) {
      this.levelUp(h, true);
      return true;
    }
    h.work = { ...work, council: true };
    this.onChanged?.(h);
    return true;
  }
  /** Advance every work under way by `gameDt` game seconds; a house whose work is done rises. */
  tickWorks(gameDt: number) {
    for (const h of [...this.houses.values()]) {
      if (!h.work) continue;
      this.builder.supplySite(h.work, h.x, h.y, gameDt);
      if (advanceWork(h.work, gameDt)) this.levelUp(h);
    }
  }
  /** Every house being upgraded, with how far its work has come. */
  works(): WorkSite[] {
    const out: WorkSite[] = [];
    for (const h of this.houses.values())
      if (h.work) out.push({ x: h.x, y: h.y, w: 1, h: 1, progress: workProgress(h.work) });
    return out;
  }
  private levelUp(h: House, council = h.work?.council) {
    // a new house's site, which brings the level it has, only lets its own construction begin
    if (h.work && h.work.to <= h.level) {
      delete h.work;
      this.onChanged?.(h);
      return;
    }
    h.level = Math.min(this.maxLevel, h.level + 1);
    h.full = 0;
    // the new level's needs have to be met for a day of their own
    if (this.needs.on) h.metDays = 0;
    delete h.work;
    // The toast and the notice (`Game.onUpgraded`) read the same words, so say the name once.
    const name = decorDef(HOUSE_ID).name;
    this.onChanged?.(h);
    if (!council) this.onMessage?.(STR.upgrade.done(name, h.level), 'good');
    this.onUpgraded?.({
      kind: 'house',
      x: h.x,
      y: h.y,
      w: 1,
      h: 1,
      name,
      level: h.level,
      ...(council && { council }),
    });
  }

  // ------------------------------------------------------------------ towns
  townHouses(t: Town): House[] {
    const out: House[] = [];
    for (const d of this.towns.members(t).decor) {
      const h = HouseRegistry.isHouse(d) ? this.at(d.x, d.y) : undefined;
      if (h) out.push(h);
    }
    return out;
  }
  /** Train arrivals at the town's stations inside the traffic window. */
  traffic(t: Town) {
    let n = 0;
    for (const a of this.arrivals) if (a.town === t.id) n++;
    return n;
  }
  spawnMul(t: Town) {
    return Math.min(
      this.cfg.spawnMulCap,
      1 + this.traffic(t) / Math.max(1, this.cfg.trafficPerMul),
    );
  }
  townHousing(t: Town): TownHousing {
    const list = this.townHouses(t);
    const out: TownHousing = {
      houses: 0,
      building: 0,
      capacity: 0,
      residents: 0,
      growthPerDay: 0,
      spawnAt: 0,
      traffic: this.traffic(t),
      mul: this.spawnMul(t),
      cramped: false,
    };
    for (const h of list) {
      out.capacity += this.capacity(h);
      out.residents += h.residents;
      if (this.finished(h)) {
        out.houses++;
        if (this.open(h) && h.residents < this.capacity(h) && this.foodOk(h))
          out.growthPerDay += 1 / this.cfg.growthDays;
      } else out.building++;
    }
    out.spawnAt = Math.ceil(this.cfg.spawnAt * out.capacity);
    out.cramped = (this.retryAt.get(t.id) ?? 0) > 0;
    return out;
  }
  /** Move `n` people into the town's open houses that have room; returns how many fit. */
  private welcome(t: Town, n: number) {
    const list = this.townHouses(t).filter((h) => this.open(h));
    let left = n;
    let guard = 0;
    while (left > 0 && guard++ < 1000) {
      const h = list.find((x) => x.residents < this.capacity(x));
      if (!h) break;
      h.residents++;
      left--;
      // round robin: the next newcomer tries the following house
      list.push(list.splice(list.indexOf(h), 1)[0]);
    }
    return n - left;
  }
  /** A producing station or works was built: newcomers for the town it stands in. */
  industryPlaced(x: number, y: number) {
    const t = this.towns.townAt(x, y);
    if (!t) return;
    const n = this.welcome(t, this.cfg.bonusIndustry);
    if (n > 0) this.onMessage?.(STR.town.newcomers(t.name, n), 'good');
  }
  /** A train pulled into a station: counts as traffic; the first one brings newcomers. */
  arrival(s: Station, now: number) {
    const t = this.towns.townOfStation(s);
    if (!t) return;
    this.arrivals.push({ town: t.id, at: now });
    if (this.visited.has(t.id)) return;
    const n = this.welcome(t, this.cfg.bonusFirstTrain);
    if (n <= 0) return;
    this.visited.add(t.id);
    this.onMessage?.(STR.town.firstTrain(t.name, n), 'good');
  }

  // ------------------------------------------------------------------ sim
  /** Advance construction and residents; the legacy spawn argument no longer creates houses. */
  tick(gdt: number, now: number, spawn = true) {
    const cfg = this.cfg;
    const days = gdt / daySeconds();
    for (const h of this.houses.values()) {
      if (!this.finished(h)) {
        // its own construction time starts when its site is done
        if (h.work) continue;
        const before = this.stage(h);
        h.progress = Math.min(1, h.progress + days / cfg.constructionDays);
        if (this.finished(h)) {
          h.residents = Math.min(this.capacity(h), cfg.startResidents);
          if (!h.council) this.onMessage?.(STR.house.finished, 'info');
        }
        if (this.stage(h) !== before) this.onChanged?.(h);
        continue;
      }
      // closed for its upgrade: the residents stay and nobody moves in
      if (h.work || this.needs.stalled(h)) continue;
      const cap = this.capacity(h);
      const food = this.foodOk(h);
      if (h.residents < cap) {
        h.full = 0;
        if (!food) continue;
        h.grow += days;
        while (h.grow >= cfg.growthDays && h.residents < cap) {
          h.grow -= cfg.growthDays;
          h.residents++;
        }
        if (h.residents >= cap) h.grow = 0;
      } else {
        h.grow = 0;
        if (!food) continue;
        h.full += days;
        // Housing capacity grows only when the player builds or pays for an upgrade.
      }
    }
    // Keep the recent arrival count for town statistics.
    const oldest = now - cfg.trafficWindowDays * daySeconds();
    if (this.arrivals.length && this.arrivals[0].at < oldest)
      this.arrivals = this.arrivals.filter((a) => a.at >= oldest);
    void spawn;
  }

  toJSON(): HousesJSON {
    const needs = this.needs.toJSON();
    return {
      list: [...this.houses.values()].map((h) => ({
        x: h.x,
        y: h.y,
        level: h.level,
        residents: h.residents,
        progress: h.progress,
        grow: h.grow,
        full: h.full,
        work: workToJSON(h.work),
        ...(h.council && { council: h.council }),
        ...(h.metDays && { metDays: h.metDays }),
        ...(h.unmetDays && { unmetDays: h.unmetDays }),
        ...(h.leaving && { leaving: h.leaving }),
      })),
      arrivals: this.arrivals.map((a) => [a.town, a.at]),
      visited: [...this.visited],
      ...(needs && { needs }),
    };
  }
  /** Apply saved state to the houses already synced from the decor map. */
  load(j: HousesJSON | undefined) {
    this.arrivals = [];
    this.visited.clear();
    this.retryAt.clear();
    this.needs.load(j?.needs);
    if (!j) return;
    for (const hj of j.list ?? []) {
      const h = this.at(hj.x, hj.y);
      if (!h) continue;
      h.level = Math.max(1, Math.min(this.maxLevel, Math.round(hj.level) || 1));
      h.progress = Math.max(0, Math.min(1, hj.progress ?? 1));
      h.residents = Math.max(0, Math.min(this.capacity(h), Math.round(hj.residents) || 0));
      h.grow = hj.grow ?? 0;
      h.full = hj.full ?? 0;
      if (hj.council === true) h.council = true;
      h.metDays = Math.max(0, Math.min(1, hj.metDays ?? 0));
      h.unmetDays = Math.max(0, hj.unmetDays ?? 0);
      h.leaving = Math.max(0, hj.leaving ?? 0);
      // only a finished house is upgraded, but a new one may still wait on its site
      const saved = workFromJSON(hj.work, h.level, this.maxLevel);
      const work =
        saved && (this.finished(h) || (isSite(saved) && saved.to <= h.level)) ? saved : null;
      if (work) h.work = work;
      else delete h.work;
      this.onChanged?.(h);
    }
    this.arrivals = (j.arrivals ?? []).map(([town, at]) => ({ town, at }));
    this.visited = new Set(j.visited ?? []);
  }
}
