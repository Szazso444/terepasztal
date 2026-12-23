// A reference player that measures the tempo of building trains, headlessly and deterministically.
//
// It plays by the game's rules through the Builder, the Fleet and Crafting on a generated map: a
// new game's mode rules, money, start depot, start stock and starter inventory, paid stations,
// works and track, and real trains whose fuel, water and loading the sim step runs. It is run by
// `trainLoop.test.ts`, which prints the tables.
//
// What it simplifies, so the numbers are read with it in mind:
// - narrow gauge only: one dead-end line from each of the depot's two gates, every station beside
//   one of them. The shed does not join them, so at most two trains run (one a line, never
//   meeting); a third train that is built waits in the shed. No switches, signals or passing places;
// - no passengers, contracts, events, situations, landmarks, land buying, upgrades or sales: money
//   only falls, by fuel and iron bought and by what the game buys when a store runs out (food);
// - works stand near the warehouse (Normal) or the depot (Hard);
// - the season offset is fixed, so the calendar does not depend on the day the script runs.

import { simWorld, type SimWorld } from './simWorld';
import { rules, DEFAULT_RULES, daySeconds, modeRules, type Rules } from '../sim/rules';
import { setGameMode, supplyOfMode, hasGlobalStock, type GameMode } from '../sim/gameMode';
import { setSeasonOffset, seasonOf, productionMul } from '../sim/weather';
import { biomeAt, biomeDef } from '../sim/biomes';
import { ensureStartDepot, startDepotKind } from '../sim/startDepot';
import { SimStep, startStock, type StepContext } from '../sim/step';
import { SIM_STEP } from '../sim/time';
import { defaultStop, type StopPlan, type Train } from '../sim/trains';
import { Station, harvestBreakdown } from '../sim/stations';
import { stationDef } from '../sim/stations';
import { unbuildable } from '../sim/build';
import { pieceLinks, type TrackItem } from '../world/track';
import { Terrain, TERRAIN_NAMES, terrainAt, inBounds } from '../world/tiles';
import { content } from '../data/content';
import { CARGO } from '../sim/cargo';
import { DIRS, DIR_DX, DIR_DY, type Dir } from '../engine/iso';
import type { ResourceStore } from '../sim/stores';
import type { Item } from '../gacha/items';

export const MATERIALS = ['iron', 'wood', 'stone', 'coal'] as const;
type Material = (typeof MATERIALS)[number];

/** Changes to the shipped tables and rules, applied in memory for one run. */
export interface Tables {
  /** materials of one engine / one wagon, small size */
  loco?: Record<string, number>;
  wagon?: Record<string, number>;
  /** works by id: units a week (batches) and recipe */
  works?: Record<
    string,
    { perWeek?: number; in?: Record<string, number>; out?: Record<string, number> }
  >;
  /** harvesters' units a week by level (stations.json `levels.production`) */
  production?: number[];
  /** wagons by id: units carried (wagons.json `capacity`) */
  capacity?: Record<string, number>;
  /** factor on the mode's "Fuel use x" (`rules.runningCostMul`), so each mode keeps its ratio */
  fuel?: number;
  /** game rules, on top of the mode's */
  rules?: Partial<Rules>;
}

export interface LoopOptions {
  mode: GameMode;
  seed: number;
  tables?: Tables;
  /** most trains the player builds (default: no limit) */
  maxBuilt?: number;
  /** build trains as soon as the stock covers one, not only once the base network stands */
  eager?: boolean;
  /** leave the second starter engine in the shed, so a built train takes the second line */
  noSpare?: boolean;
  /** after the base network stands, build nothing more but trains */
  noExpansion?: boolean;
}

/** Puts `tables` into the live content, and gives back what undoes it. */
function applyTables(t: Tables | undefined): () => void {
  const undo: (() => void)[] = [];
  const swap = <T extends object, K extends keyof T>(o: T, k: K, v: T[K]) => {
    const was = o[k];
    o[k] = v;
    undo.push(() => (o[k] = was));
  };
  if (t?.loco) swap(content.crafting.instanceCost.loco, 'small', t.loco);
  if (t?.wagon) swap(content.crafting.instanceCost.wagon, 'small', t.wagon);
  if (t?.production) swap(content.stations.levels, 'production', t.production);
  for (const [id, n] of Object.entries(t?.capacity ?? {})) {
    const def = content.wagons.find((v) => v.id === id);
    if (!def) throw new Error('no wagon ' + id);
    swap(def, 'capacity', n);
  }
  for (const [id, w] of Object.entries(t?.works ?? {})) {
    const def = content.buildings.find((b) => b.id === id);
    if (!def) throw new Error('no works ' + id);
    if (w.perWeek !== undefined) swap(def, 'perWeek', w.perWeek);
    if (w.in || w.out)
      swap(def, 'recipe', { in: w.in ?? def.recipe.in, out: w.out ?? def.recipe.out });
  }
  return () => undo.reverse().forEach((f) => f());
}

interface Tile {
  x: number;
  y: number;
}
const key = (x: number, y: number) => y * 100000 + x;

export interface Built {
  minute: number;
  engines: number;
  wagons: number;
}

export interface LoopResult {
  mode: GameMode;
  seed: number;
  /** what one train cost in this run, under its tables */
  cost: Record<string, number>;
  /** real minute each train was built (crafted engine and three wagons) */
  built: Built[];
  /** per real minute: stock of each material where building pays from, money, trains running */
  samples: { minute: number; stock: Record<Material, number>; money: number; running: number }[];
  /** units made so far of each good, by real minute */
  made: Record<string, number>[];
  /** real minutes each material was short of one train's cost */
  short: Record<Material, number>;
  /** real minute the base network stood complete, or null */
  networkAt: number | null;
  /** tiles of track of the line from each gate */
  lineLength: number[];
  bankrupt: boolean;
  /** what was built, by def id */
  placed: Record<string, number>;
  /** base price of everything trains have set down in the depot's stock, by real minute */
  delivered: number[];
  /** coal and water the trains have taken into their tanks, at base price, by real minute */
  fuelTaken: number[];
  /** train-minutes spent out of fuel or water */
  dry: number;
  /** money spent buying coal and water when no engine could run */
  boughtFuel: number;
  /** iron bought for a works */
  boughtIron: number;
  /** times a train was called home out of coal or water */
  recalls: number;
}

/** A good's base price, 0 for what has none. */
export function price(id: string): number {
  return CARGO.find((c) => c.id === id)?.price ?? 0;
}

/** What one train costs: the starter engine and its three wagons. */
export function trainCost(w: SimWorld): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of ['mav490', ...WAGONS])
    for (const [k, v] of Object.entries(w.crafting.instanceCost(id))) out[k] = (out[k] ?? 0) + v;
  return out;
}
const WAGONS = ['narrow_box', 'mine_tub', 'narrow_tank'];
/** how much of a yield's factor one tile away from the depot costs: the player keeps lines short */
const SPREAD = 0.02;

export class LoopPlayer {
  readonly w: SimWorld;
  readonly depot: Station;
  /** the depot's store on Hard, the global stock otherwise */
  readonly bank: ResourceStore;
  private readonly step: SimStep;
  private readonly ctx: StepContext = { mode: 'play', weather: true };
  private lines: { gate: Tile; path: Tile[] }[] = [];
  private railSet = new Set<number>();
  /** the line each running train was sent along */
  private lineOf = new Map<Train, number>();
  private warehouse: Station | null = null;
  private trains: Train[] = [];
  private shed: number[][] = [];
  private starterSent = false;
  private lastExpand = 0;
  private secondSent = false;
  private made: Record<string, number> = {};
  readonly res: LoopResult;
  private delivered = 0;
  private fuelTaken = 0;
  private nextHour = 0;
  private nextMinute = 0;
  private readonly start: number;

  constructor(readonly opts: LoopOptions) {
    const { mode, seed } = opts;
    Object.assign(rules, DEFAULT_RULES);
    setGameMode(mode);
    Object.assign(rules, modeRules(mode));
    Object.assign(rules, opts.tables?.rules);
    rules.runningCostMul *= opts.tables?.fuel ?? 1;
    setSeasonOffset(3);
    const w = (this.w = simWorld({
      seed,
      mode,
      supply: supplyOfMode(mode),
      market: true,
      sites: mode === 'hard',
    }));
    w.clock.time = daySeconds() * 0.5;
    this.start = w.clock.time;
    w.economy.money = rules.startMoney;
    const depot = ensureStartDepot(w.builder, startDepotKind());
    if (!depot) throw new Error('no depot site');
    this.depot = depot;
    this.bank = hasGlobalStock() ? w.stores.global : w.stores.dockOf(depot)!;
    const amounts = (this.bank as unknown as { amounts: Map<string, number> }).amounts;
    for (const [id, n] of Object.entries(startStock()))
      amounts.set(id, this.bank.get(id) + Math.round(n * rules.startStock));
    w.stores.beginFlowHistory();
    const season = () => {
      const s = seasonOf(w.clock.day);
      for (const st of w.builder.stations) {
        const biome = biomeDef(biomeAt(w.map, st.x, st.y)).production[st.def.id] ?? 1;
        st.productionMul = productionMul(st.def.id, s) * biome;
      }
    };
    season();
    this.step = new SimStep(w, { season });
    this.res = {
      mode,
      seed,
      cost: {},
      built: [],
      samples: [],
      made: [],
      short: { iron: 0, wood: 0, stone: 0, coal: 0 },
      networkAt: null,
      lineLength: [],
      bankrupt: false,
      placed: {},
      delivered: [],
      fuelTaken: [],
      dry: 0,
      boughtFuel: 0,
      recalls: 0,
      boughtIron: 0,
    };
    // what the trains bring in: their unloading marks itself as a haul
    const bank = this.bank;
    const add = bank.add.bind(bank);
    bank.add = (id, n, haul, build) => {
      const got = add(id, n, haul, build);
      if (haul) this.delivered += got * price(id);
      return got;
    };
    this.layLines();
    this.nextHour = w.clock.time;
    this.nextMinute = w.clock.time;
  }

  get minute() {
    return (this.w.clock.time - this.start) / 60;
  }

  /** Advance to real minute `m` (1x speed: a game second is a real second). */
  run(m: number) {
    const restore = applyTables(this.opts.tables);
    try {
      const end = this.start + m * 60;
      const hour = daySeconds() / 24;
      while (this.w.clock.time < end - 1e-9) {
        this.w.clock.time += SIM_STEP;
        this.stepOnce();
        if (this.w.clock.time >= this.nextHour) {
          this.nextHour += hour;
          this.decide();
        }
        if (this.w.clock.time >= this.nextMinute) {
          this.nextMinute += 60;
          this.sample();
        }
      }
    } finally {
      restore();
    }
    return this.res;
  }

  private readonly counted = new WeakSet<Station>();
  /** One sim step, counting what each station made in it. */
  private stepOnce() {
    for (const s of this.w.builder.stations) if (!this.counted.has(s)) this.watch(s);
    this.step.run(SIM_STEP, this.ctx);
  }
  /** Wrap a station's own tick: what it holds grows by what it made (up to its cap). */
  private watch(s: Station) {
    this.counted.add(s);
    const tick = s.tick.bind(s);
    s.tick = (dt: number) => {
      const goods = s.producedCargo();
      const before = goods.map((c) => this.heldAt(s, c));
      tick(dt);
      goods.forEach((c, i) => {
        const d = this.heldAt(s, c) - before[i];
        if (d > 0) this.made[c] = (this.made[c] ?? 0) + d;
      });
    };
  }
  private heldAt(s: Station, c: string) {
    return s.outlet ? s.outlet.get(c) : (s.storage.get(c) ?? 0);
  }

  private sample() {
    const w = this.w;
    const stock = Object.fromEntries(MATERIALS.map((m) => [m, this.bank.get(m)])) as Record<
      Material,
      number
    >;
    this.res.samples.push({
      minute: Math.round(this.minute),
      stock,
      money: Math.round(w.economy.money),
      running: this.trains.length,
    });
    const made = { ...this.made };
    for (const b of w.builder.buildings.values())
      for (const [k, v] of Object.entries(b.made ?? {})) made[k] = (made[k] ?? 0) + v;
    this.res.made.push(made);
    this.res.delivered.push(this.delivered);
    this.res.fuelTaken.push(this.fuelTaken);
    const cost = trainCost(w);
    this.res.cost = cost;
    for (const m of MATERIALS) if (stock[m] < (cost[m] ?? 0)) this.res.short[m]++;
    this.res.dry += this.trains.filter(
      (t) => t.state === 'noFuel' || t.state === 'stranded',
    ).length;
    this.res.bankrupt = w.economy.bankrupt;
  }

  // ------------------------------------------------------------------ the ring
  private free(x: number, y: number) {
    const w = this.w;
    if (!inBounds(w.map, x, y) || !w.regions.isTileUnlocked(x, y)) return false;
    if (unbuildable(terrainAt(w.map, x, y))) return false;
    const b = w.builder;
    return !b.stationAt(x, y) && !b.decorAt(x, y) && !b.buildingAt(x, y) && !w.track.has(x, y);
  }

  /** Every owned tile. */
  private tiles(): Tile[] {
    const out: Tile[] = [];
    for (let y = 0; y < this.w.map.h; y++)
      for (let x = 0; x < this.w.map.w; x++)
        if (this.w.regions.isTileUnlocked(x, y)) out.push({ x, y });
    return out;
  }

  private factor(t: Tile, defId: string) {
    return harvestBreakdown(this.w.map, t.x, t.y, defId, 1, 'spring')?.factor ?? 1;
  }

  private standsOn(t: Tile, defId: string) {
    const def = stationDef(defId);
    if (!this.free(t.x, t.y)) return false;
    const ground = def.standOn as readonly string[] | undefined;
    if (ground) {
      const name = TERRAIN_NAMES[terrainAt(this.w.map, t.x, t.y)];
      if (!ground.includes(name)) return false;
    }
    if (
      def.needsWater &&
      !DIRS.some((d) => terrainAt(this.w.map, t.x + DIR_DX[d], t.y + DIR_DY[d]) === Terrain.Water)
    )
      return false;
    return true;
  }

  /** Cheapest way from (from, heading) to a tile accepted by `goal`, turns dearer than straights. */
  private route(
    from: Tile,
    heading: Dir,
    goal: (x: number, y: number, d: Dir) => boolean,
    blocked: Set<number>,
  ): { tiles: Tile[]; heading: Dir } | null {
    interface Node {
      x: number;
      y: number;
      d: Dir;
      cost: number;
      prev: Node | null;
    }
    const best = new Map<number, number>();
    const buckets: Node[][] = [[{ ...from, d: heading, cost: 0, prev: null }]];
    for (let c = 0; c < buckets.length; c++)
      for (const n of buckets[c] ?? []) {
        if (goal(n.x, n.y, n.d)) {
          const tiles: Tile[] = [];
          for (let p: Node | null = n; p; p = p.prev) tiles.push({ x: p.x, y: p.y });
          tiles.reverse();
          if (new Set(tiles.map((t) => key(t.x, t.y))).size !== tiles.length) continue;
          return { tiles, heading: n.d };
        }
        for (const d of DIRS) {
          if ((DIR_DX[d] === 0) === (DIR_DY[d] === 0)) continue;
          if (DIR_DX[d] === -DIR_DX[n.d] && DIR_DY[d] === -DIR_DY[n.d]) continue;
          const x = n.x + DIR_DX[d];
          const y = n.y + DIR_DY[d];
          if (blocked.has(key(x, y)) || !this.free(x, y)) continue;
          const cost = n.cost + (d === n.d ? 2 : 3);
          const k = key(x, y) * 8 + DIRS.indexOf(d);
          if ((best.get(k) ?? Infinity) <= cost) continue;
          best.set(k, cost);
          (buckets[cost] ??= []).push({ x, y, d, cost, prev: n });
        }
      }
    return null;
  }

  /**
   * Plan and lay one dead-end line from each of the depot's two gates, each past the harvest sites
   * on its side. The shed does not join them, so each carries one train and no two ever meet.
   */
  private layLines() {
    const d = this.depot;
    const gates = d.gateTiles().slice(0, 2);
    const shed = d.footprint();
    const outward = (g: Tile) =>
      DIRS.find(
        (dir) =>
          (DIR_DX[dir] === 0) !== (DIR_DY[dir] === 0) &&
          shed.some((t) => t.x === g.x - DIR_DX[dir] && t.y === g.y - DIR_DY[dir]),
      )!;
    const heads = gates.map((g) => {
      const out = outward(g);
      return { gate: g, out, first: { x: g.x + DIR_DX[out], y: g.y + DIR_DY[out] } };
    });
    const dist = (t: Tile) => Math.abs(t.x - d.x) + Math.abs(t.y - d.y);
    const all = this.tiles();
    const taken = new Set<number>(heads.map((h) => key(h.first.x, h.first.y)));
    const wanted = ['farm', 'lumber', 'quarry', 'pump'];
    if (supplyOfMode(this.opts.mode) === 'full') wanted.push('mine');
    const sides: Tile[][] = [[], []];
    let lumber: Tile | null = null;
    const near = (a: Tile, b: Tile) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
    for (const id of wanted) {
      const site = all
        .filter((t) => dist(t) > 3 && !taken.has(key(t.x, t.y)) && this.standsOn(t, id))
        .map((t) => ({ t, s: (id === 'pump' ? 1 : this.factor(t, id)) - SPREAD * dist(t) }))
        .sort((p, q) => q.s - p.s)[0]?.t;
      if (!site) continue;
      taken.add(key(site.x, site.y));
      if (id === 'lumber') lumber = site;
      const to = (h: (typeof heads)[number]) =>
        Math.abs(h.first.x - site.x) + Math.abs(h.first.y - site.y);
      sides[to(heads[0]) <= to(heads[1]) ? 0 : 1].push(site);
    }
    const blocked = new Set([...sides.flat()].map((t) => key(t.x, t.y)));
    for (const h of heads) blocked.add(key(h.first.x, h.first.y));
    const beside = (s: Tile) => (x: number, y: number) =>
      Math.abs(x - s.x) + Math.abs(y - s.y) === 1;
    const perms = <T>(l: T[]): T[][] =>
      l.length < 2
        ? [l]
        : l.flatMap((v, i) => perms(l.filter((_, j) => j !== i)).map((p) => [v, ...p]));
    heads.forEach((h, n) => {
      let best: { path: Tile[]; heading: Dir; reached: number } | null = null;
      for (const order of perms(sides[n])) {
        const used = new Set(blocked);
        let at = h.first;
        let heading = h.out;
        const path: Tile[] = [h.first];
        let reached = 0;
        for (const s of order) {
          if (!beside(s)(at.x, at.y)) {
            const leg = this.route(at, heading, beside(s), used);
            if (!leg) continue;
            for (const t of leg.tiles.slice(1)) {
              path.push(t);
              used.add(key(t.x, t.y));
            }
            at = path[path.length - 1];
            heading = leg.heading;
          }
          reached++;
        }
        if (new Set(path.map((t) => key(t.x, t.y))).size !== path.length) continue;
        if (
          !best ||
          reached > best.reached ||
          (reached === best.reached && path.length < best.path.length)
        )
          best = { path, heading, reached };
      }
      // the last tile runs on straight and ends the line
      const full = [h.gate, ...best!.path];
      const end = full[full.length - 1];
      const prev = full[full.length - 2];
      full.push({ x: 2 * end.x - prev.x, y: 2 * end.y - prev.y });
      for (let i = 1; i < full.length - 1; i++) this.lay(full[i - 1], full[i], full[i + 1]);
      const line = { gate: h.gate, path: best!.path };
      // the line past the woods comes first: with only one engine coaled, it is the one to run,
      // as the colliery burns wood to make the coal
      const woods = lumber && line.path.some((r) => near(r, lumber!));
      if (woods) this.lines.unshift(line);
      else this.lines.push(line);
      for (const t of best!.path) this.railSet.add(key(t.x, t.y));
    });
    this.res.lineLength = this.lines.map((l) => l.path.length + 1);
  }

  private lay(p: Tile, t: Tile, n: Tile) {
    const w = this.w;
    const to = (q: Tile) =>
      DIRS.find((dir) => DIR_DX[dir] === q.x - t.x && DIR_DY[dir] === q.y - t.y)!;
    const want = [to(p), to(n)];
    const kind = p.x === n.x || p.y === n.y ? 'straight' : 'curve';
    const item = { kind, cls: 'narrow', cls2: 'narrow' } as TrackItem;
    const rot = [0, 1, 2, 3].find((r) =>
      pieceLinks(kind, r).some((l) => want.every((dir) => l.includes(dir))),
    )!;
    if (!w.builder.placeTrack(t.x, t.y, item, rot))
      throw new Error(
        `line tile ${t.x},${t.y}: ${w.builder.checkTrack(t.x, t.y, item, rot).reason}`,
      );
  }

  // ------------------------------------------------------------------ building
  private count(id: string) {
    return this.res.placed[id] ?? 0;
  }
  private note(id: string) {
    this.res.placed[id] = this.count(id) + 1;
  }

  /** The best site beside the ring for one more station of a kind, paid for. */
  private addStation(id: string): boolean {
    const d = this.depot;
    const near = (t: Tile) => Math.abs(t.x - d.x) + Math.abs(t.y - d.y);
    const spots = new Map<number, Tile>();
    for (const r of this.lines.flatMap((l) => l.path))
      for (const dir of DIRS) {
        const t = { x: r.x + DIR_DX[dir], y: r.y + DIR_DY[dir] };
        if (!this.railSet.has(key(t.x, t.y)) && this.free(t.x, t.y)) spots.set(key(t.x, t.y), t);
      }
    // the warehouse stands first out of the depot, so the empty train takes its coal and iron
    const head = this.lines[0].path[0];
    const score = (t: Tile) =>
      id === 'warehouse'
        ? -(Math.abs(t.x - head.x) + Math.abs(t.y - head.y))
        : this.factor(t, id) - SPREAD * near(t);
    const sorted = [...spots.values()].sort((p, q) => score(q) - score(p));
    for (const t of sorted) {
      for (const rot of [0, 1, 2, 3]) {
        const c = this.w.builder.checkStation(t.x, t.y, id, rot);
        if (!c.ok) continue;
        const s = this.w.builder.placeStation(t.x, t.y, id, rot);
        if (!s) return false;
        if (!this.w.builder.platformTiles(s).length) {
          this.w.builder.removeStation(s);
          continue;
        }
        if (id === 'warehouse') this.warehouse = s;
        this.note(id);
        this.reschedule();
        return true;
      }
    }
    return false;
  }

  private addWorks(id: string): boolean {
    const c = this.warehouse ?? this.depot;
    const spots = this.tiles()
      .map((t) => ({ t, d: Math.max(Math.abs(t.x - c.x), Math.abs(t.y - c.y)) }))
      .filter((p) => p.d > 1 && p.d <= rules.buildReach)
      .sort((p, q) => p.d - q.d);
    for (const { t } of spots) {
      if (this.railSet.has(key(t.x, t.y))) continue;
      if (!this.w.builder.checkBuilding(t.x, t.y, id).ok) continue;
      if (!this.w.builder.placeBuilding(t.x, t.y, id)) return false;
      this.note(id);
      return true;
    }
    return false;
  }

  /** Whether a new site can have all its material beside what the standing sites still await. */
  private covered(id: string) {
    const b = this.w.builder;
    if (!b.sitesOn) return true;
    const def = content.buildings.find((v) => v.id === id) ?? stationDef(id);
    const due: Record<string, number> = { ...def.cost };
    for (const site of [...b.stations, ...b.buildings.values()]) {
      const q = site.work?.site;
      if (!q) continue;
      for (const [k, v] of Object.entries(q.need))
        due[k] = (due[k] ?? 0) + Math.max(0, v - (q.got[k] ?? 0));
    }
    return Object.entries(due).every(([k, v]) => this.bank.get(k) >= v);
  }

  private add(id: string): boolean {
    if (!this.covered(id)) return false;
    return content.buildings.some((b) => b.id === id) ? this.addWorks(id) : this.addStation(id);
  }

  private coalWorks() {
    if (supplyOfMode(this.opts.mode) !== 'full') return 'kiln';
    const hill = this.tiles().some((t) => terrainAt(this.w.map, t.x, t.y) === Terrain.Hill);
    return hill ? 'colliery' : 'kiln';
  }

  /**
   * The base network, in the order it is built. The works that eat wood or stone come after the
   * yards that can feed them: a charcoal kiln takes 80 wood a week, a lumber yard makes about 30.
   */
  private base(): string[] {
    const full = supplyOfMode(this.opts.mode) === 'full';
    const list = ['farm', 'lumber', 'pump', 'quarry', 'lumber'];
    if (this.opts.mode === 'normal') list.push('warehouse');
    if (full) list.push('mine', this.coalWorks(), 'ironworks');
    else list.push('lumber', 'quarry', 'grinder', this.coalWorks());
    // food comes with the start: a windmill once it is running low
    if (this.bank.get('food') < 200) list.push('windmill');
    return list;
  }

  private stops(line: number): StopPlan[] {
    const order = new Map<number, number>();
    for (const s of this.w.builder.stations) {
      if (s.def.depot) continue;
      // wheat would fill the box wagons before the wood: the farm is served once there is a mill
      if (s.def.id === 'farm' && !this.count('windmill')) continue;
      const plat = this.w.builder.platformTiles(s);
      const at = this.lines[line].path.findIndex((r) =>
        plat.some((p) => p.x === r.x && p.y === r.y),
      );
      if (at >= 0) order.set(s.id, at);
    }
    const stops: StopPlan[] = [...order.entries()]
      .sort((p, q) => p[1] - q[1])
      .map(([id]) => ({
        ...defaultStop(id),
        refuel: true,
        waitFull: false,
        // on Easy every yard works straight into the stock: there is nothing to carry
        // ore and stone share the hoppers: what the depot has plenty of is left where it is
        load: this.opts.mode === 'easy' || this.plenty(id) ? 'none' : 'auto',
        // the warehouse is where goods wait to go up: take them on, put nothing down there
        unload: id === this.warehouse?.id ? 'none' : 'auto',
      }));
    // the depot only takes goods in: loading there would carry the stock round the ring
    stops.push({
      ...defaultStop(this.depot.id),
      load: 'none',
      waitFull: false,
    });
    return stops;
  }

  /** The depot has enough of what this station makes: the mine or the quarry is passed by. */
  private plenty(id: number) {
    const def = this.w.builder.stationById(id)?.def.id;
    if (def === 'mine') return this.bank.get('iron') + this.bank.get('iron_ore') > 120;
    if (def === 'quarry') return this.bank.get('stone') > 120;
    return false;
  }

  private reschedule() {
    for (const t of this.trains) {
      const stops = this.stops(this.lineOf.get(t)!);
      if (stops.length < 2) continue;
      const at = t.schedule[t.routeIndex % t.schedule.length]?.stationId;
      this.w.fleet.setSchedule(t, stops);
      const i = t.schedule.findIndex((s) => s.stationId === at);
      if (i >= 0) t.routeIndex = i;
    }
  }

  /** Send a train out along a line that has none; false when no free line can take it yet. */
  private send(uids: number[]): boolean {
    const [loco, ...wagons] = uids;
    for (const [n, line] of this.lines.entries()) {
      if ([...this.lineOf.values()].includes(n)) continue;
      const stops = this.stops(n);
      if (stops.length < 2) continue;
      const check = this.w.fleet.dispatchCheck([loco], wagons, stops, this.depot.id);
      if (check.reason || check.gate?.x !== line.gate.x || check.gate?.y !== line.gate.y) continue;
      const t = this.w.fleet.create([loco], wagons, stops, undefined, 'schedule', this.depot.id);
      if (typeof t === 'string') continue;
      const refuel = t.refuel.bind(t);
      t.refuel = (store, what, mul) => {
        const got = refuel(store, what, mul);
        for (const [k, v] of Object.entries(got)) this.fuelTaken += v * price(k);
        return got;
      };
      this.trains.push(t);
      this.lineOf.set(t, n);
      return true;
    }
    return false;
  }

  private home(t: Train) {
    this.w.fleet.recall(t);
    this.trains.splice(this.trains.indexOf(t), 1);
    this.lineOf.delete(t);
  }

  private spare(defId: string, skip: Set<number>): Item {
    const it = this.w.inventory.items.find(
      (i) => i.defId === defId && i.assigned === null && !skip.has(i.uid),
    );
    if (!it) throw new Error('no spare ' + defId);
    skip.add(it.uid);
    return it;
  }

  private craftTrain() {
    const cost = trainCost(this.w);
    if (!this.bank.canAfford(cost)) return;
    const uids: number[] = [];
    for (const id of ['mav490', ...WAGONS]) {
      // a failed draw cannot happen: these are common (failChance 0)
      const r = this.w.crafting.craft(id, this.bank, this.w.clock.time);
      if (!r || !r.ok) throw new Error('craft failed: ' + id);
      uids.push(r.item.uid);
    }
    this.shed.push(uids);
    this.res.built.push({ minute: this.minute, engines: 1, wagons: WAGONS.length });
  }

  /** A site still waiting for its material (Hard). */
  private building() {
    const b = this.w.builder;
    return (
      b.stations.some((s) => s.work?.site) || [...b.buildings.values()].some((v) => v.work?.site)
    );
  }

  /**
   * An engine out of coal or water is called home (free; an emergency refuel wants both tanks
   * twice over) and waits in the shed until the depot has some. With every engine home and the
   * depot dry nothing can be hauled, so then a load is bought at the spot price.
   */
  private fuelCare() {
    const { trade, economy, inventory } = this.w;
    // water is cheap and a narrow tank wagon carries less than an engine drinks in a lap: the
    // Market screen's auto-buy for it goes on once the depot runs low
    if (this.bank.get('water') < 40) trade.autoBuy.add('water');
    for (const t of [...this.trains]) {
      if (t.state !== 'noFuel' && t.state !== 'stranded') continue;
      const uids = [...t.locos.map((l) => l.uid), ...t.wagons.map((v) => v.uid)];
      this.home(t);
      if (uids.every((u) => inventory.byUid(u))) this.shed.push(uids);
      this.res.recalls++;
    }
    if (this.trains.length || !this.shed.length) return;
    for (const [id, low, load] of [
      ['coal', 30, 60],
      ['water', 60, 100],
    ] as const) {
      if (this.bank.get(id) >= low) continue;
      const price = trade.spotQuote(id).buy;
      // never the last of the money: the crews' food has to be paid for too
      const n = Math.min(load, Math.floor((economy.money - 3000) / price));
      if (n < 1 || !economy.spend(n * price, 'purchase')) continue;
      this.bank.add(id, n);
      this.res.boughtFuel += n * price;
    }
  }

  /**
   * The ironworks and the colliery cost a little iron, and iron comes from the ironworks: a player
   * who spent it all on trains buys that little at the spot price rather than stay without.
   */
  private buyIron(missing: string[]) {
    const { trade, economy } = this.w;
    for (const id of ['ironworks', this.coalWorks()]) {
      const need = content.buildings.find((b) => b.id === id)?.cost.iron ?? 0;
      const lack = Math.ceil(need - this.bank.get('iron'));
      if (!missing.includes(id) || lack <= 0) continue;
      const cost = lack * trade.spotQuote('iron').buy;
      if (economy.money - cost < 3000 || !economy.spend(cost, 'purchase')) continue;
      this.bank.add('iron', lack);
      this.res.boughtIron += lack;
    }
  }

  /** The player's turn, once a game hour. */
  private decide() {
    this.fuelCare();
    const missing = this.base().filter((id, i, l) => {
      const before = l.slice(0, i).filter((x) => x === id).length;
      return this.count(id) <= before;
    });
    // one thing at a time, in order; what cannot be had yet waits
    if (missing.length) {
      for (const id of missing) if (this.add(id)) break;
      this.buyIron(missing);
    } else if (!this.building() && this.res.networkAt === null) this.res.networkAt = this.minute;
    if (!this.starterSent && this.count('lumber')) {
      const skip = new Set<number>();
      const uids = [
        'mav490',
        'narrow_box',
        'narrow_box',
        'mine_tub',
        'mine_tub',
        'narrow_tank',
      ].map((id) => this.spare(id, skip).uid);
      this.starterSent = this.send(uids);
    }
    // the second starter engine takes the other line once there is coal for it
    if (!this.opts.noSpare && this.starterSent && !this.secondSent && this.bank.get('coal') > 60) {
      const skip = new Set<number>();
      this.secondSent = this.send(
        ['rocket', 'narrow_box', 'mine_tub', 'narrow_tank'].map((id) => this.spare(id, skip).uid),
      );
    }
    // a train every time the stock covers one, once wood, stone, coal and iron are being made; an
    // eager player does not wait for that: the start stock is a train too
    const max = this.opts.maxBuilt ?? Infinity;
    const ready = this.res.networkAt !== null || (this.opts.eager && this.starterSent);
    if (ready && this.res.built.length < max) this.craftTrain();
    // a train waiting in the shed takes a free line when the depot can coal it, the longest
    // first; with none out at all, on whatever there is
    this.shed.sort((p, q) => q.length - p.length);
    const coal = this.trains.length ? 60 : 20;
    if (this.shed.length && this.bank.get('water') > 40 && this.bank.get('coal') > coal)
      if (this.send(this.shed[0])) this.shed.shift();
    if (!this.opts.noExpansion) this.expand();
    this.reschedule();
  }

  /** What the next train waits for longest gets one more maker, at most one every four minutes. */
  private expand() {
    // the base network is saved up for first: nothing is added beside it
    if (this.res.networkAt === null || this.minute - this.lastExpand < 4) return;
    const cost = trainCost(this.w);
    const s = this.res.samples;
    const past = this.res.made[Math.max(0, this.res.made.length - 6)] ?? {};
    const now = this.res.made[this.res.made.length - 1] ?? {};
    const waits = MATERIALS.map((m) => {
      const lack = (cost[m] ?? 0) - this.bank.get(m);
      const rate = Math.max(0.01, ((now[m] ?? 0) - (past[m] ?? 0)) / 5);
      return { m, wait: lack > 0 ? lack / rate : 0 };
    }).sort((p, q) => q.wait - p.wait);
    if (s.length < 6) return;
    for (const { m, wait } of waits) {
      if (wait <= 0) return;
      const id = this.makerOf(m);
      const max = id === 'mine' || id === 'quarry' || id === 'lumber' ? 6 : 4;
      if (this.count(id) < max && this.add(id)) {
        this.lastExpand = this.minute;
        return;
      }
    }
  }

  /** What to build for more of a material. */
  private makerOf(m: Material) {
    if (m === 'wood') return 'lumber';
    if (m === 'stone') return 'quarry';
    if (m === 'coal') return this.bank.get('wood') < 40 ? 'lumber' : this.coalWorks();
    if (supplyOfMode(this.opts.mode) !== 'full')
      return this.bank.get('stone') > 60 && this.count('grinder') < 3 ? 'grinder' : 'quarry';
    if (this.bank.get('iron_ore') <= 40) return 'mine';
    return this.bank.get('coal') > 30 ? 'ironworks' : this.coalWorks();
  }

  /** Recall the first running train and take its vehicles out of the inventory. */
  loseTrain() {
    const t = this.trains[0];
    if (!t) return false;
    this.home(t);
    const items = this.w.inventory.items;
    const uids = new Set([...t.locos.map((l) => l.uid), ...t.wagons.map((v) => v.uid)]);
    for (let i = items.length - 1; i >= 0; i--) if (uids.has(items[i].uid)) items.splice(i, 1);
    this.starterSent = true;
    this.secondSent = true;
    return true;
  }
}
