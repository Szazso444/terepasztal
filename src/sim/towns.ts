import type { Builder, Decor } from './build';
import { decorDef } from './build';
import type { Station } from './stations';
import { gameMode } from './gameMode';
import {
  buildingRecipe,
  buildingRate,
  effectiveInputs,
  effectiveRate,
  type Building,
  buildingLevel,
} from './buildings';
import type { ResourceStore } from './stores';
import { rules } from './rules';
import { hash2 } from '../engine/rng';
import { dataName } from '../data/content';
import { shutByWork } from './upgrade';

/** Chebyshev reach of a town around its civic Townhouse. */
export const TOWN_RADIUS = 7;
/** People a townhouse from a save older than the house registry starts with. */
export const HOUSE_RESIDENTS = 6;

export interface Town {
  id: number;
  name: string;
  stationId: number;
  /** the player typed the name */
  custom: boolean;
  /** palette index for maps and panels */
  color: number;
}
export interface TownJSON {
  id: number;
  name: string;
  stationId: number;
  custom: boolean;
  color: number;
}
export interface TownMembers {
  stations: Station[];
  buildings: Building[];
  decor: Decor[];
  houses: number;
  warehouses: number;
}

const FIRST = [
  'Kis',
  'Nagy',
  'Új',
  'Ó',
  'Al',
  'Fel',
  'Szent',
  'Vas',
  'Kő',
  'Ér',
  'Sár',
  'Fény',
  'Hév',
  'Bükk',
  'Tölgy',
  'Nyír',
  'Cser',
  'Szil',
  'Hárs',
  'Mező',
];
const LAST = [
  'falva',
  'vár',
  'hely',
  'laka',
  'háza',
  'telek',
  'kút',
  'rét',
  'halom',
  'szeg',
  'völgy',
  'patak',
  'liget',
  'fő',
  'berek',
  'domb',
  'sziget',
  'hida',
];
export const TOWN_COLORS = [
  0x5ec8dc, 0xe0a83a, 0x8fd06a, 0xd86a8a, 0xb08cf0, 0xf0d060, 0x60c0a0, 0xe8804c,
];

/**
 * Towns: one per civic Townhouse. A town is "founded" once a House and a Warehouse stand within
 * reach; then every station inside carries the town's name. Names are generated and can be
 * changed by the player; renaming updates every prefixed station at once.
 */
export class TownRegistry {
  towns: Town[] = [];
  /** names this registry gave to stations (so a player's own name is never overwritten) */
  private assigned = new Map<number, string>();
  private nextId = 1;
  onChanged: (() => void) | null = null;
  /** set by the game: people living in the townhouse on a tile (the house registry keeps count) */
  residentsAt: ((x: number, y: number) => number) | null = null;
  /** goods a week the houses among these decor pieces use beyond food; `HouseRegistry` sets it */
  needsUse: ((decor: TownMembers['decor']) => Record<string, number>) | null = null;
  /**
   * The store a works runs from (the game's is `StoreRegistry.worksStore`). Without it the figures
   * show each works at its stocked rate.
   */
  worksStoreOf: ((b: Building) => ResourceStore | null) | null = null;

  constructor(private readonly builder: Builder) {}

  byStation(stationId: number) {
    return this.towns.find((t) => t.stationId === stationId);
  }
  byId(id: number) {
    return this.towns.find((t) => t.id === id);
  }
  station(t: Town): Station | undefined {
    return this.builder.stationById(t.stationId);
  }
  /** Town whose reach covers a tile (the nearest station when reaches overlap). */
  townAt(x: number, y: number): Town | null {
    let best: Town | null = null;
    let bd = Infinity;
    for (const t of this.towns) {
      const s = this.station(t);
      if (!s) continue;
      const d = s.distTo(x, y);
      if (d <= TOWN_RADIUS && d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  }
  townOfStation(s: Station): Town | null {
    if (s.def.id === 'town') return this.byStation(s.id) ?? null;
    return this.townAt(s.x, s.y);
  }
  members(t: Town): TownMembers {
    const s0 = this.station(t);
    const out: TownMembers = { stations: [], buildings: [], decor: [], houses: 0, warehouses: 0 };
    if (!s0) return out;
    const inside = (x: number, y: number) =>
      s0.distTo(x, y) <= TOWN_RADIUS && this.townAt(x, y)?.id === t.id;
    for (const s of this.builder.stations) {
      if (s === s0) {
        out.stations.push(s);
        continue;
      }
      if (s.def.id === 'town' || !inside(s.x, s.y)) continue;
      out.stations.push(s);
      if (s.def.stockpile) out.warehouses++;
    }
    for (const b of this.builder.buildings.values()) if (inside(b.x, b.y)) out.buildings.push(b);
    for (const d of this.builder.decor.values())
      if (inside(d.x, d.y)) {
        out.decor.push(d);
        if (decorDef(d.id).residents) out.houses++;
      }
    return out;
  }
  /** A town is founded once its anchor has a House and a Warehouse in reach (Easy has no warehouse: a House). */
  founded(t: Town, m = this.members(t)) {
    return m.houses > 0 && (gameMode() === 'easy' || m.warehouses > 0);
  }
  /** Housed residents; crews consume food separately and are not extra residents. */
  population(t: Town, m?: TownMembers) {
    let n = 0;
    // without the members at hand, only the houses are asked which town they stand in (`townAt`
    // walks every town), not every signal and pole in reach as `members` does
    const hall = m ? undefined : this.station(t);
    if (!m && !hall) return 0;
    for (const d of m ? m.decor : this.builder.decor.values()) {
      if (hall && hall.distTo(d.x, d.y) > TOWN_RADIUS) continue;
      const def = decorDef(d.id);
      if (!def.residents || (hall && this.townAt(d.x, d.y)?.id !== t.id)) continue;
      n += this.residentsAt?.(d.x, d.y) ?? def.residents;
    }
    return n;
  }
  /** Batches per week the tick runs a works at: 0 when idle, with famine and the multiplier. */
  private worksRate(b: Building) {
    return this.worksStoreOf
      ? effectiveRate(b, this.worksStoreOf(b))
      : buildingRate(b) * rules.productionMul;
  }
  /**
   * Goods made per week by the town's stations and works, per cargo. A station or works closed for
   * its upgrade makes nothing and adds nothing.
   */
  production(t: Town, m = this.members(t)): Record<string, number> {
    const out: Record<string, number> = {};
    for (const s of m.stations) {
      if (s.closed) continue;
      const list = s.producedCargo().filter((c) => c !== 'passengers');
      for (const c of list)
        out[c] = (out[c] ?? 0) + (s.productionPerWeek * s.productionMul) / list.length;
    }
    for (const b of m.buildings) {
      if (shutByWork(b.work, buildingLevel(b))) continue;
      for (const [k, v] of Object.entries(buildingRecipe(b).out))
        out[k] = (out[k] ?? 0) + v * this.worksRate(b);
    }
    return out;
  }
  /**
   * Goods used per week: works inputs plus residents' food and other needs. A works closed for its upgrade takes
   * nothing in; the residents of a house being upgraded stay and still eat.
   */
  consumption(t: Town, m = this.members(t)): Record<string, number> {
    const out: Record<string, number> = {};
    for (const b of m.buildings) {
      if (shutByWork(b.work, buildingLevel(b))) continue;
      const inputs = this.worksStoreOf
        ? effectiveInputs(b, this.worksStoreOf(b))
        : buildingRecipe(b).in;
      for (const [k, v] of Object.entries(inputs)) out[k] = (out[k] ?? 0) + v * this.worksRate(b);
    }
    const food = this.population(t, m) * rules.wheatPerCrew;
    if (food > 0) out.food = (out.food ?? 0) + food;
    for (const [k, v] of Object.entries(this.needsUse?.(m.decor) ?? {}))
      if (v > 0) out[k] = (out[k] ?? 0) + v;
    return out;
  }

  /** A name no other town uses, seeded by the station so it is stable. */
  generateName(seed: number): string {
    for (let k = 0; k < 64; k++) {
      const a = FIRST[Math.floor(hash2(seed, k * 7 + 1) * FIRST.length) % FIRST.length];
      const b = LAST[Math.floor(hash2(seed * 3 + 11, k * 13 + 5) * LAST.length) % LAST.length];
      const name = a + b.toLowerCase();
      if (!this.towns.some((t) => t.name === name)) return name;
    }
    return `Town ${seed}`;
  }
  /** Register a town for a freshly placed town station. */
  found(s: Station): Town {
    const have = this.byStation(s.id);
    if (have) return have;
    const t: Town = {
      id: this.nextId++,
      name: this.generateName(s.id),
      stationId: s.id,
      custom: false,
      color: (this.towns.length + s.id) % TOWN_COLORS.length,
    };
    this.towns.push(t);
    this.refresh();
    return t;
  }
  rename(t: Town, name: string) {
    const n = name.trim().slice(0, 20);
    if (!n) return;
    t.name = n;
    t.custom = true;
    this.refresh();
  }

  /** A town back with its Townhouse (an undo): the town it was, in the place it had in the list. */
  restore(t: Town, index: number) {
    if (!this.towns.includes(t)) this.towns.splice(index, 0, t);
  }

  /**
   * Re-derive the registry from the stations: towns follow their town station, a removed station
   * dissolves its town, and every station inside a founded town is named after it.
   */
  refresh() {
    const stations = this.builder.stations;
    for (const s of stations)
      if (s.def.id === 'town' && !this.byStation(s.id)) {
        this.towns.push({
          id: this.nextId++,
          name: this.generateName(s.id),
          stationId: s.id,
          custom: false,
          color: (this.towns.length + s.id) % TOWN_COLORS.length,
        });
      }
    this.towns = this.towns.filter((t) => stations.some((s) => s.id === t.stationId));
    // names: "<town> <kind>" inside a founded town, the plain kind elsewhere
    const wanted = new Map<number, string>();
    const perTown = new Map<string, number>();
    for (const s of stations) {
      const t = this.townOfStation(s);
      const inTown = t && (s.def.id === 'town' || this.founded(t));
      const kind = dataName(s.def);
      const base = inTown ? `${t.name} ${kind}` : kind;
      s.townName = inTown ? t.name : null;
      const key = inTown ? `${t.id}:${s.def.id}` : `:${s.def.id}`;
      const n = (perTown.get(key) ?? 0) + 1;
      perTown.set(key, n);
      wanted.set(s.id, n > 1 ? `${base} ${n}` : base);
    }
    let changed = false;
    for (const s of stations) {
      const w = wanted.get(s.id)!;
      const mine = this.assigned.get(s.id);
      const untouched = mine === undefined ? isDefaultName(s) : s.storedName === mine;
      if (!untouched || s.storedName === w) {
        if (mine === undefined && s.storedName === w) this.assigned.set(s.id, w);
        continue;
      }
      s.storedName = w;
      this.assigned.set(s.id, w);
      changed = true;
    }
    for (const id of [...this.assigned.keys()])
      if (!stations.some((s) => s.id === id)) this.assigned.delete(id);
    if (changed) this.onChanged?.();
  }

  toJSON(): TownJSON[] {
    return this.towns.map((t) => ({ ...t }));
  }
  load(list: TownJSON[] | undefined) {
    this.towns = (list ?? []).map((t) => ({ ...t }));
    this.nextId = Math.max(1, ...this.towns.map((t) => t.id + 1));
    this.assigned.clear();
    this.refresh();
  }
}

/** Whether a station still carries the name the builder gave it ("Farm Halt", "Farm Halt 2"). */
function isDefaultName(s: Station) {
  const kind = dataName(s.def);
  if (s.storedName === kind) return true;
  return s.storedName.startsWith(kind + ' ') && /^\d+$/.test(s.storedName.slice(kind.length + 1));
}
