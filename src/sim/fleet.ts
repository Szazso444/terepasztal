import { RoundMap } from './roundMap';
import { pacedStops } from './autoStops';
import { BELOW, surfaceY } from '../world/below';
import { railGrade, type RailBed } from '../world/railProfile';
import { blockingGroups, blockingCycles } from './recovery';
import {
  Train,
  defaultStop,
  newTrip,
  type AsideSpots,
  type DeliveryEvent,
  type TickCtx,
  type StopPlan,
  type LocoSlotInit,
  type RouteMode,
  type TrainState,
} from './trains';
import type { TrackGraph, TrackClass, TrackPiece } from '../world/track';
import { findPath } from '../world/pathfinding';
import { ringsFrom, trainsWithoutPassingPlace } from './passingPlace';
import { pieceClassFor, vehicleAccess, consistAccess, consistGauge, gaugeOf } from './compat';
import { content, type Gauge } from '../data/content';

/** Where a train would appear, or why it cannot. */
export interface SpawnPreview {
  gate: { x: number; y: number } | null;
  depot: Station | null;
  reason: string | null;
  stops: StopPlan[];
  routeFailed: boolean;
}

/** A line of rails out of a depot's gates, with a station to run to. */
export interface DepotLine {
  /** the gate the line leaves from; the free one when several gates share the line */
  gate: { x: number; y: number };
  /** the stations on it, the depot among them */
  stops: Station[];
  /** no train stands on that gate */
  free: boolean;
  /** a train is out on this line and nothing lets two pass (`jamsFrom`) */
  jams: boolean;
  /** goods standing at its stations for a train to fetch */
  waiting: number;
}

export interface GateInfo {
  x: number;
  y: number;
  cls: TrackClass | null;
  entry: number | null;
  /** tiles of usable run in front of the gate */
  run: number;
  ok: boolean;
  reason: string | null;
  /** the run is short only because another train stands on the track ahead */
  byTrain?: boolean;
}
import type { Builder } from './build';
import type { GameMap } from '../world/tiles';
import type { Inventory } from '../gacha/inventory';
import {
  wagonDef,
  locoDef,
  levelMul,
  type Item,
  type LocoDef,
  type WagonDef,
} from '../gacha/items';
import { DIR_DX, DIR_DY, DIRS, type Dir } from '../engine/iso';
import type { Economy } from './economy';
import { DrawingStore, previewOf, type ResourceStore } from './stores';
import { hasGlobalStock } from './gameMode';
import { cargoDef } from './cargo';
import type { Station } from './stations';
import { sfx } from '../engine/audio';
import { ENGLISH, STR } from '../strings';
import { biomeDef, biomeAt } from './biomes';
import { daySeconds, rules } from './rules';
import { MaintenanceBoard, urgentWork } from './maintenance';
import { Traffic } from './traffic';
import { Junctions } from './junctions';
import { Signals, HEADWAY } from './signals';
import type { SupplyKind } from './catenary';

const NOBODY: readonly number[] = [];
export const MAX_WAGONS = 16;
export const MAX_LOCOS = 4;

/**
 * What a try at a depot's gates came to. `routeFailed`: a gate was usable and no route was found
 * from it, the one refusal that searched the track. Without a usable gate nothing was searched.
 */
type RollOut =
  | { gate: { x: number; y: number }; reason: null; routeFailed: false }
  | { gate: null; reason: string; routeFailed: boolean };

/** Game seconds between two looks for another stop of a train that found no way. */
const LOST_RETRY = 5;

/** Owns all trains: creation from inventory items, recall, per-tick simulation. */
export class Fleet {
  trains: Train[] = [];
  onDelivery: ((e: DeliveryEvent) => number) | null = null;
  /** the market trains sell overflow to (the trade desk, set by the step); none, nothing is sold */
  market: { sellPrice(cargo: string, today?: boolean): number } | null = null;
  /** told of goods a delivery put into a store, once per drop */
  onStored: ((e: DeliveryEvent) => void) | null = null;
  /**
   * Set by the game from the landmark registry: how much of the cargo the restoring landmarks in
   * reach of the station still miss, and the credit of a delivery to them (units credited). Trains
   * unload and load for that need whatever the station accepts, and credit it before contracts.
   */
  landmarkWants: ((station: Station, cargo: string) => number) | null = null;
  landmarkCredit: ((e: DeliveryEvent) => number) | null = null;
  private occ = new RoundMap<readonly number[]>();
  /** the list of one train alone, by its id: what nearly every occupied tile holds */
  private readonly alone = new Map<number, readonly number[]>();
  /** set by the game each tick: is a tile inside a live power network? */
  powered: (x: number, y: number) => boolean = () => false;
  /** the power poles' grid at a tile, which a Tube Terminal draws on */
  onGrid: (x: number, y: number) => boolean = () => false;
  onFlow: (x: number, y: number, resource: string, delta: number) => void = () => {};
  onPassengers: (station: Station, n: number, boarding: boolean) => void = () => {};
  /** last clock time seen by `tick`; used to stamp trips created between ticks */
  clockTime = 0;
  /** section claims, stuck detection and statistics */
  /** Height profile of the straight rail lines, kept current by the game on track changes. */
  railBeds: ReadonlyMap<number, RailBed> = new Map();
  readonly traffic: Traffic;
  /** junction clustering and congestion notifications (observes only) */
  readonly junctions: Junctions;
  /** block signals and token working */
  readonly signals: Signals;
  /** the pieces maintenance trains look after */
  readonly maintenance: MaintenanceBoard;
  supplyAt: (x: number, y: number) => SupplyKind | null = () => null;
  gridFactor: (x: number, y: number) => number = () => 1;
  gridDraw: (x: number, y: number, u: number) => void = () => {};
  gridBegin: () => void = () => {};
  /** a train entered or left service */
  onChanged: (() => void) | null = null;
  /** a train gave a contract job back (it could not load for the cargo it carried): the contract's book decides */
  onJobHandedBack: ((t: Train, contractId: number, held: string) => void) | null = null;
  /** a train emptied wagons at a stop: the cargo kinds they can take again */
  onWagonsFreed: ((t: Train, kinds: ReadonlySet<string>) => void) | null = null;

  constructor(
    readonly track: TrackGraph,
    readonly builder: Builder,
    readonly map: GameMap,
    readonly inventory: Inventory,
    readonly economy: Economy,
  ) {
    this.traffic = new Traffic(track, builder);
    this.signals = new Signals(track);
    this.junctions = new Junctions(track);
    this.traffic.junctionReport = () => this.junctions.report();
    this.maintenance = new MaintenanceBoard(() => this.trains, builder);
  }

  /** What batteries charge from. */
  get grid(): ResourceStore {
    return this.builder.stores.grid;
  }

  /**
   * The store that supplies the tile the train's head stands on (`StoreRegistry.supplierFor`) and
   * what that draws on, where an emergency delivery comes from. While the mode has a global stock a
   * train with no such store has that.
   */
  supplierOf(t: Train): ResourceStore | null {
    const stores = this.builder.stores;
    const head = t.headTile;
    const own = stores.drawsFrom(head && stores.supplierFor(head.x, surfaceY(head.y)));
    return own ?? (hasGlobalStock() ? stores.global : null);
  }
  /**
   * Whether a delivery from `store` and `grid` would leave every tank of the train full, tried out
   * on a copy of the train. Both are taken from: pass previews (`previewOf`).
   */
  private wouldFill(t: Train, store: ResourceStore | null, grid: ResourceStore) {
    const c = Object.create(Object.getPrototypeOf(t)) as Train;
    Object.assign(c, t);
    if (store) c.refuel(store, { fuel: true, water: true }, 2);
    c.refuel(grid, { fuel: true, water: false }, 2);
    return (
      c.coal >= c.coalCap - 1e-6 &&
      c.oil >= c.oilCap - 1e-6 &&
      c.water >= c.waterCap - 1e-6 &&
      c.battery >= c.batteryCap - 1e-6
    );
  }
  /**
   * Emergency refuel: carts bring every tank full from the train's supplier (`supplierOf`), the
   * battery from the grid, at twice the materials; the crew settles what it owes there. With less
   * than every tank needs it takes nothing at all, and the train stands until it is refuelled; with
   * no supplier a train with nothing but a battery still charges. It uses stock alone: a delivery
   * buys nothing, the crew's food included. Returns what was taken.
   */
  emergencyRefuel(t: Train): Record<string, number> {
    const store = this.supplierOf(t);
    const grid = this.builder.stores.grid;
    if (!this.wouldFill(t, store && previewOf(store), previewOf(grid))) return {};
    if (!store) return t.refuel(grid, { fuel: true, water: false }, 2);
    const stock =
      store instanceof DrawingStore ? new DrawingStore(store.own, store.backing) : store;
    return t.fillUp(stock, grid, { fuel: true, water: true }, 2);
  }
  /**
   * Emergency refuel for every train of the group, or for none: each fills from its own supplier
   * (`emergencyRefuel`), and it is done only when, tried out on copies of the stores first, every
   * one of them would be full.
   */
  refuelAll(trains: Train[]) {
    const stores = this.builder.stores;
    const valid = [...new Set(trains)].filter((t) => this.trains.includes(t));
    // trains that share a supplier draw on one copy of it, and all that draw on the stock on one
    // copy of that, wherever they stand
    const copies = new Map<ResourceStore, ResourceStore>();
    const copyOf = (r: ResourceStore): ResourceStore => {
      let c = copies.get(r);
      if (!c) {
        c =
          r instanceof DrawingStore
            ? new DrawingStore(copyOf(r.own), r.backing && copyOf(r.backing))
            : previewOf(r);
        copies.set(r, c);
      }
      return c;
    };
    const grid = copyOf(stores.grid);
    for (const t of valid) {
      const store = this.supplierOf(t);
      if (!this.wouldFill(t, store && copyOf(store), grid)) return false;
    }
    for (const t of valid) this.emergencyRefuel(t);
    return true;
  }
  byId(id: number) {
    return this.trains.find((t) => t.id === id);
  }
  /** Crew aboard every train in service. */
  crewTotal() {
    return this.trains.reduce((a, t) => a + t.crew, 0);
  }

  /**
   * Default schedule: every station with platform track, visited in nearest-neighbour order
   * starting from the first producing station. Trains created without stops get this.
   */
  /** Track tiles reachable from a depot's gates (undirected walk over the rails). */
  reachableFrom(depot: Station | undefined): Set<number> {
    if (!depot) return new Set();
    return this.reachableTiles(
      this.builder.platformTiles(depot).map((p) => p.y * this.map.w + p.x),
    );
  }
  /** Track tiles reachable from the given tile keys (undirected walk over the rails). */
  reachableTiles(seeds: number[]): Set<number> {
    return this.track.reach(seeds);
  }
  /** Stations a depot's rails lead to (every station with a platform when no depot is given). */
  stationsServedBy(depot: Station | undefined): Station[] {
    const reach = depot ? this.reachableFrom(depot) : null;
    return this.builder.stations.filter((s) => {
      const plat = this.builder.platformTiles(s);
      if (!plat.length) return false;
      return !reach || plat.some((p) => reach.has(p.y * this.map.w + p.x));
    });
  }
  autoSchedule(
    depot: Station | undefined = this.builder.depots()[0],
    classes?: ReadonlySet<TrackClass>,
    takes?: ReadonlySet<string>,
  ): StopPlan[] {
    // with no line of its own it gets the others' stops, so the gates say why it cannot go
    const usable = depot ? this.lines(depot, classes) : [];
    // the best line a train may run without jamming that makes something the wagons take
    const useful = takes?.size
      ? usable.find(
          (l) => !l.jams && l.stops.some((s) => s.producedCargo().some((c) => takes.has(c))),
        )
      : undefined;
    const best = depot && (useful ?? usable[0] ?? this.lines(depot)[0]);
    return this.loopOf(best ? best.stops : this.stationsServedBy(depot));
  }

  /** The stations in nearest-neighbour order from the first producing one. */
  private loopOf(list: readonly Station[]): StopPlan[] {
    if (list.length < 2) return list.map((s) => defaultStop(s.id));
    const start = list.find((s) => s.producedCargo().length > 0) ?? list[0];
    const order = [start];
    const left = list.filter((s) => s !== start);
    while (left.length) {
      const cur = order[order.length - 1];
      let bi = 0;
      let bd = Infinity;
      left.forEach((s, i) => {
        const d = Math.abs(s.x - cur.x) + Math.abs(s.y - cur.y);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      order.push(left.splice(bi, 1)[0]);
    }
    return order.map((s) => this.autoStop(s));
  }

  /**
   * A stop as an automatic route makes it. A train on one brings goods to a depot and never takes
   * them out of it again. Where the depots share one stock the same goes the other way round for a
   * warehouse: it is where goods are fetched, not where they are put.
   */
  autoStop(s: Station): StopPlan {
    const stop = defaultStop(s.id);
    if (s.def.depot) return { ...stop, load: 'none' };
    if (hasGlobalStock() && s.def.stockpile && s.def.id !== 'town')
      return { ...stop, unload: 'none' };
    return stop;
  }

  /** The rails out of each depot, walked once per state of the track and the stations. */
  private lineCache = new Map<
    number,
    { key: string; lines: { gates: { x: number; y: number }[]; stops: Station[] }[] }
  >();

  private railLines(depot: Station) {
    const key = `${this.track.version}:${this.builder.stations.map((s) => s.id).join()}`;
    const held = this.lineCache.get(depot.id);
    if (held?.key === key) return held.lines;
    const lines: { gates: { x: number; y: number }[]; stops: Station[] }[] = [];
    const walked: { reach: Set<number>; line: (typeof lines)[number] }[] = [];
    for (const g of this.builder.platformTiles(depot)) {
      const at = g.y * this.map.w + g.x;
      const same = walked.find((w) => w.reach.has(at));
      if (same) {
        same.line.gates.push(g);
        continue;
      }
      const reach = this.reachableTiles([at]);
      const stops = this.builder.stations.filter((s) =>
        this.builder.platformTiles(s).some((p) => reach.has(p.y * this.map.w + p.x)),
      );
      const line = { gates: [g], stops };
      walked.push({ reach, line });
      // a line that leads only back to its own shed is no line to run
      if (stops.some((s) => s !== depot)) lines.push(line);
    }
    this.lineCache.set(depot.id, { key, lines });
    return lines;
  }

  /**
   * The separate lines out of a depot, the best for a new train first: one no train would be
   * jammed on, with its gate free, with goods waiting. Two gates that the rails join are one line;
   * a depot is not run through, so two that they do not join never share a route. With `classes`,
   * only the lines whose gate track a consist of those classes may use: a narrow line at a depot
   * is no line of a standard train's.
   */
  lines(depot: Station, classes?: ReadonlySet<TrackClass>): DepotLine[] {
    const usable = (g: { x: number; y: number }) => {
      const cls = this.gateClassAt(depot, g);
      return cls !== null && classes!.has(cls);
    };
    return this.railLines(depot)
      .map(({ gates, stops }) => ({ gates: classes ? gates.filter(usable) : gates, stops }))
      .filter(({ gates }) => gates.length)
      .map(({ gates, stops }) => {
        const free = gates.find((g) => !this.occupied(g.x, g.y, -1));
        const gate = free ?? gates[0];
        return {
          gate,
          stops,
          free: !!free,
          jams: this.jamsFrom(gate),
          waiting: stops.reduce((a, s) => a + (s === depot ? 0 : s.totalStored()), 0),
        };
      })
      .sort(
        (a, b) =>
          Number(a.jams) - Number(b.jams) ||
          Number(b.free) - Number(a.free) ||
          b.waiting - a.waiting ||
          b.stops.length - a.stops.length,
      );
  }

  /** Gates of the depot that lead to no station yet. */
  freeGates(depot: Station): { x: number; y: number }[] {
    const used = new Set(this.railLines(depot).flatMap((l) => l.gates.map((g) => `${g.x},${g.y}`)));
    return depot.gateTiles().filter((g) => !used.has(`${g.x},${g.y}`));
  }

  /**
   * The longest train that another can pass on the rails from this tile: what the shortest of
   * their sidings may be, going by the tiles of the rings they make. Unlimited where there is none.
   */
  passingLength(from: { x: number; y: number }): number {
    const { count, tiles } = ringsFrom(this.track, from);
    return count ? tiles.size / (2 * count) - 2 : Infinity;
  }

  /**
   * Whether a train sent out of this gate would block one already out, one standing at a gate
   * included: a line with passing places holds one train more than it has of them. With no place
   * between the gate and a train's head or any stop of its the two would block each other. With the
   * new train's `length` the sidings also have to be long enough for the trains.
   */
  jamsFrom(gate: { x: number; y: number }, length = 0): boolean {
    if (!this.trains.length) return false;
    const reach = this.reachableTiles([gate.y * this.map.w + gate.x]);
    const stopsOf = (t: Train) =>
      t.schedule
        .flatMap((s) => {
          const st = this.builder.stationById(s.stationId);
          return st && !st.def.depot ? this.builder.platformTiles(st) : [];
        })
        .filter((p) => reach.has(p.y * this.map.w + p.x));
    // the rails a train stands on, not the stations it calls at: one may have a platform on two
    // lines, or on two gauges, and is no way from the one to the other
    const onLine = this.trains.filter((t) =>
      t.headTile ? reach.has(t.headTile.y * this.map.w + t.headTile.x) : stopsOf(t).length > 0,
    );
    if (!onLine.length) return false;
    const rings = ringsFrom(this.track, gate).count;
    // also a train in the shed, whose head is on no tile
    if (onLine.length > rings) return true;
    if (length && Math.max(length, ...onLine.map((t) => t.length)) > this.passingLength(gate) + 1)
      return true;
    const heads = onLine.map((t) => t.headTile);
    return trainsWithoutPassingPlace(this.track, gate, heads).some((i) => {
      const ahead = stopsOf(onLine[i]);
      // a stop with a place to pass on the way to it: the train comes by there
      return trainsWithoutPassingPlace(this.track, gate, ahead).length >= ahead.length;
    });
  }

  /**
   * Put a train on a free gate of the depot from which one of its stops can be reached, facing
   * away from the shed, with its route index at that stop. Tries every free gate and both ways
   * of standing on it. Returns the gate, or the reason nothing worked. A maintenance train goes to
   * the track, not to a stop: a piece that failed between the depot and every stop is what it is
   * sent for. It takes the gate and way of standing from which the board has the most urgent job
   * for it, and with no job in reach the first gate it can run out through.
   */
  private rollOut(t: Train, depot: Station, mode: RouteMode = 'schedule'): RollOut {
    const report = this.gateReport(t, depot);
    if (!report.some((g) => g.cls !== null))
      return { gate: null, reason: STR.fleet.depotNoGate(depot.name), routeFailed: false };
    // one that takes another's place keeps to that one's side of a line where no two can pass
    const side = this.sideGate;
    if (side && side.depot === depot.id) {
      const own = report.find((g) => g.x === side.x && g.y === side.y);
      if (own && !own.ok) return { gate: null, reason: own.reason ?? '', routeFailed: false };
      if (own) report.splice(0, report.length, own);
    }
    const usable = report.filter((g) => g.ok);
    const entries = (g: GateInfo) => {
      const out: number[] = g.entry !== null ? [g.entry] : [];
      for (const l of this.track.get(g.x, g.y)!.links)
        for (const d of l) if (!out.includes(d)) out.push(d);
      return out;
    };
    const maintenance = mode === 'maintenance';
    if (maintenance) {
      let best: { g: GateInfo; entry: number; tier: number } | null = null;
      for (const g of usable)
        for (const entry of entries(g)) {
          if (!t.spawnAt(this.track, g.x, g.y, entry)) continue;
          const tier = this.maintenance.peek(t, this.track)?.tier ?? Infinity;
          if (!best || tier < best.tier) best = { g, entry, tier };
        }
      if (best) {
        t.spawnAt(this.track, best.g.x, best.g.y, best.entry);
        return { gate: { x: best.g.x, y: best.g.y }, reason: null, routeFailed: false };
      }
    }
    const stops = maintenance ? [] : t.schedule;
    for (let si = 0; si < stops.length; si++) {
      const st = this.builder.stationById(stops[si].stationId);
      if (!st || st === depot || !this.builder.platformTiles(st).length) continue;
      for (const g of usable) {
        for (const entry of entries(g)) {
          if (!t.spawnAt(this.track, g.x, g.y, entry)) continue;
          t.routeIndex = si;
          if (t.dispatch(this.track, this.builder, this.map))
            return { gate: { x: g.x, y: g.y }, reason: null, routeFailed: false };
        }
      }
    }
    // nothing worked: say why, gate by gate; when a route exists but the consist may not use
    // it, name the vehicle and the first tile that bars it
    const first = this.builder.stationById(
      stops.find((s) => s.stationId !== depot.id)?.stationId ?? -1,
    );
    const lines: string[] = [];
    for (const g of report) {
      if (!g.ok) {
        lines.push(g.reason ?? '');
        continue;
      }
      const blocked = first ? this.firstBlockedTile(t, g, first) : null;
      lines.push(
        blocked
          ? STR.compat.blockedAt(
              blocked.name,
              blocked.x,
              blocked.y,
              STR.toolbar.trackClass[blocked.cls],
            )
          : STR.compat.gateNoRoute(g.x, g.y, first?.name ?? '?'),
      );
    }
    return {
      gate: null,
      reason:
        lines.filter(Boolean).join(' · ') || STR.fleet.depotNoRoute(depot.name, first?.name ?? '?'),
      routeFailed: usable.length > 0,
    };
  }

  /** The tile where a route from a gate to a station first uses track the consist may not. */
  private firstBlockedTile(
    t: Train,
    g: GateInfo,
    st: Station,
  ): { name: string; x: number; y: number; cls: TrackClass } | null {
    const plat = new Set(this.builder.platformTiles(st).map((p) => p.y * this.map.w + p.x));
    if (!plat.size || g.entry === null) return null;
    const path = findPath(
      this.track,
      { x: g.x, y: g.y, in: g.entry },
      (x, y) => plat.has(y * this.map.w + x),
      100000,
    );
    if (!path) return null;
    for (const s of path) {
      const p = this.track.get(s.x, s.y);
      if (!p) continue;
      const cls = pieceClassFor(p, s.in);
      if (!t.access.classes.has(cls)) {
        const who = t.access.blockedBy[cls];
        return { name: who?.name ?? t.name, x: s.x, y: s.y, cls };
      }
    }
    return null;
  }

  /**
   * Deployment check of every gate of a depot for a consist (spec §5): track present and of a
   * usable class, continuing onward for at least one more usable tile, with room for the whole
   * consist before the first blocking feature, and nobody standing on the gate. A maintenance train
   * waiting for work is no blocking feature: it moves off for the train (`makeWay`).
   */
  gateReport(t: Train, depot: Station): GateInfo[] {
    const out: GateInfo[] = [];
    const need = t.length;
    for (const g of depot.gateTiles()) {
      const piece = this.builder.gateTrack(g);
      const info: GateInfo = {
        x: g.x,
        y: g.y,
        cls: null,
        entry: null,
        run: 0,
        ok: false,
        reason: null,
      };
      out.push(info);
      if (!piece) {
        info.reason = STR.compat.gateNoTrack(g.x, g.y);
        continue;
      }
      const entry = depot.gateEntry(g, piece.links);
      if (entry === undefined) {
        info.reason = STR.compat.gateNoTrack(g.x, g.y);
        continue;
      }
      info.entry = entry;
      info.cls = pieceClassFor(piece, entry);
      if (!t.access.classes.has(info.cls)) {
        const who = t.access.blockedBy[info.cls];
        info.reason = STR.compat.gateClass(
          g.x,
          g.y,
          STR.toolbar.trackClass[info.cls],
          who?.name ?? t.name,
          [...t.access.classes].map((c) => STR.toolbar.trackClass[c]).join(' / ') || '?',
        );
        continue;
      }
      if (this.occupied(g.x, g.y, t.id)) {
        info.reason = STR.compat.gateBusy(g.x, g.y);
        continue;
      }
      // a train on the depot's own line that is coming in here: they would meet for good
      const coming = [...this.traffic.blindHolders(g.x, g.y, t.id)].some((id) =>
        this.byId(id)?.schedule.some((s) => s.stationId === depot.id),
      );
      if (coming) {
        info.reason = STR.compat.gateTrainAhead(g.x, g.y);
        continue;
      }
      // walk outward until the first blocking feature
      let cx = g.x;
      let cy = g.y;
      let cin = entry;
      let run = 0;
      let tiles = 0;
      // the walk ended at a tile another train stands on, with the track going on
      let cutByTrain = false;
      for (;;) {
        const exits = this.track.exits(cx, cy, cin);
        const out2 = exits.find((e) => e === (cin + 2) % 4) ?? exits[0];
        if (out2 === undefined) break;
        run += this.track.segLength(cx, cy, cin, out2);
        tiles++;
        // a consist shorter than half a tile still needs the gate's onward tile checked
        if (run >= need + 0.5 && tiles >= 2) break;
        const { x: nx, y: ny } = this.track.next(cx, cy, out2);
        if (!this.track.connected(cx, cy, out2)) break;
        const np = this.track.get(nx, ny)!;
        if (!t.access.classes.has(pieceClassFor(np, (out2 + 2) % 4))) break;
        if (this.occupants(nx, ny, t.id).some((o) => !(o.maintaining && o.state === 'idle'))) {
          cutByTrain = true;
          break;
        }
        cx = nx;
        cy = ny;
        cin = (out2 + 2) % 4;
      }
      info.run = run;
      if (cutByTrain && run < need) info.byTrain = true;
      // a run cut short by a train is that train's doing, not the track's: it ends or is too short
      // only where the walk stopped for want of track
      if (tiles < 2) {
        info.reason = cutByTrain
          ? STR.compat.gateTrainAhead(g.x, g.y)
          : STR.compat.gateStub(g.x, g.y);
        continue;
      }
      if (run < need) {
        info.reason = cutByTrain
          ? STR.compat.gateRoomTrain(g.x, g.y, run, need)
          : STR.compat.gateRoom(g.x, g.y, run, need);
        continue;
      }
      info.ok = true;
    }
    return out;
  }
  /**
   * The gates of a depot as the depot bar asks about them: with a stand-in engine, gate by gate,
   * and no route asked. Nothing is changed.
   */
  gateCheck(depot: Station): GateInfo[] {
    const probe = new Train([this.probeLoco(depot.def.gauge ?? 'regular')], 'probe', -1);
    return this.gateReport(probe, depot);
  }
  /** The trains on a tile, other than `self`. */
  private occupants(x: number, y: number, self: number): Train[] {
    const ids = this.idsOn(x, y, self);
    return ids.flatMap((id) => (id === self ? [] : (this.byId(id) ?? [])));
  }
  /** Classes of the track at a depot's gates (for greying the picker). */
  depotClasses(depot: Station): Set<TrackClass> {
    const out = new Set<TrackClass>();
    for (const g of depot.gateTiles()) {
      const cls = this.gateClassAt(depot, g);
      if (cls !== null) out.add(cls);
    }
    return out;
  }
  /** The class of the track on one gate of a depot; null with none. */
  private gateClassAt(depot: Station, g: { x: number; y: number }): TrackClass | null {
    const p = this.builder.gateTrack(g);
    if (!p) return null;
    const toStation = DIRS.find((d) => depot.covers(g.x + DIR_DX[d], g.y + DIR_DY[d]));
    const entry =
      toStation !== undefined && p.links.some((l) => l.includes(toStation))
        ? toStation
        : p.links[0]?.[0];
    return entry === undefined ? null : pieceClassFor(p, entry);
  }
  /** Why a model could not roll out of this depot (null when it can). */
  modelDeployReason(def: LocoDef | WagonDef, depot: Station): string | null {
    // each gauge has its own sheds
    if (gaugeOf(def) !== (depot.def.gauge ?? 'regular')) return STR.fleet.wrongDepot(depot.name);
    const classes = this.depotClasses(depot);
    if (!classes.size) return STR.fleet.depotNoGate(depot.name);
    let why: string | null = null;
    for (const cls of classes) {
      const r = vehicleAccess(def, cls);
      if (!r) return null;
      why = STR.compat.cannotUse(def.name, STR.toolbar.trackClass[cls], r);
    }
    return why;
  }
  /**
   * The depot a consist rolls out of. The consist's gauge decides: the depot asked for when it is
   * of that gauge, else the first one that is (a narrow train finds its narrow depot by itself).
   * With no engine chosen yet, the depot asked for sets the gauge. A mixed consist, or no depot of
   * the gauge, gives the reason instead.
   */
  depotFor(gauge: ReturnType<typeof consistGauge>, depotId: number | null): Station | string {
    if (gauge === 'mixed') return STR.fleet.mixedGauge;
    const st = depotId !== null ? this.builder.stationById(depotId) : undefined;
    const asked = st?.def.depot ? st : undefined;
    const own = gauge ?? asked?.def.gauge ?? 'regular';
    const depot =
      asked && (asked.def.gauge ?? 'regular') === own ? asked : this.builder.depotsOf(own)[0];
    if (!depot) {
      if (own === 'maglev') return STR.fleet.noMaglevDepot;
      if (own === 'hyperloop') return STR.fleet.noTubeTerminal;
      return own === 'narrow' ? STR.fleet.noNarrowDepot : STR.fleet.noDepot;
    }
    return depot;
  }
  /** The gauge a train runs on: its leading engine's. */
  private gaugeOfTrain(t: Train): Gauge {
    return t.locos[0] ? gaugeOf(t.locos[0].def) : 'regular';
  }
  /**
   * The depot a train belongs to, read and never searched for: `settleHomes` keeps it. Station ids
   * start again past the highest on a load, so a station may hold an id a train still has: only a
   * depot of the train's gauge is its home. None when its gauge has no depot left.
   */
  homeDepot(t: Train): Station | null {
    const st = t.depotId !== null ? this.builder.stationById(t.depotId) : undefined;
    return st?.def.depot && gaugeOf(st.def) === this.gaugeOfTrain(t) ? st : null;
  }
  /**
   * Find a home for every train without one: after a load, and when a depot is removed or stands
   * again. It goes to the first depot of its gauge on its rails, else to the first of its gauge.
   * Each depot's rails are walked once, and only for such a train. Nothing here moves a train. The
   * tiles under every train are noted too: a loaded game that stands paused must not let the player
   * take up track with a train on it.
   */
  settleHomes() {
    const rails = new Map<Station, Set<number>>();
    const reaches = (d: Station, key: number) => {
      let r = rails.get(d);
      if (!r) rails.set(d, (r = this.reachableFrom(d)));
      return r.has(key);
    };
    for (const t of this.trains) {
      if (this.homeDepot(t)) continue;
      const depots = this.builder.depotsOf(this.gaugeOfTrain(t));
      const head = t.headTile;
      const key = head ? head.y * this.map.w + head.x : -1;
      t.depotId = (depots.find((d) => reaches(d, key)) ?? depots[0])?.id ?? null;
    }
    this.rebuildOccupancy();
  }
  /** A stand-in engine of a gauge for previews: one the player owns, else a starter. */
  probeLoco(gauge: Gauge): LocoSlotInit {
    const owned = this.inventory.items.find(
      (i) => i.kind === 'loco' && gaugeOf(locoDef(i.defId)) === gauge,
    );
    const def = owned
      ? locoDef(owned.defId)
      : (content.locomotives.find((l) => l.starter && gaugeOf(l) === gauge) ??
        content.locomotives.find((l) => gaugeOf(l) === gauge)!);
    return { uid: -1, def, level: 1 };
  }
  /** Where a train with this consist and route would appear, or why it cannot (no side effects). */
  previewSpawn(
    locoUids: number[],
    schedule: (StopPlan | number)[],
    depotId: number | null,
    mode: RouteMode = 'schedule',
  ): SpawnPreview {
    const items = locoUids
      .map((u) => this.inventory.byUid(u))
      .filter((l) => l && l.kind === 'loco');
    const locos: LocoSlotInit[] = items.map((l) => ({
      uid: l!.uid,
      def: locoDef(l!.defId),
      level: l!.level,
      inCab: l!.inCab,
    }));
    return this.preview(locos, [], schedule, depotId, mode);
  }

  /**
   * `previewSpawn` for a whole consist by its models, owned or still to be built, so that a gate
   * with too short a run is known before anything is built.
   */
  previewModels(
    locoIds: readonly string[],
    wagonIds: readonly string[],
    schedule: (StopPlan | number)[],
    depotId: number | null,
    mode: RouteMode = 'schedule',
  ): SpawnPreview {
    const locos = locoIds.map((id) => ({ uid: -1, def: locoDef(id), level: 1 }));
    return this.preview(locos, wagonIds, schedule, depotId, mode);
  }

  /** A stand-in train of these vehicles. */
  private standIn(locos: LocoSlotInit[], wagonIds: readonly string[]): Train {
    const t = new Train(locos, 'probe', -1);
    t.wagons = wagonIds.map((id) => ({
      uid: -1,
      def: wagonDef(id),
      level: 1,
      cargo: null,
      amount: 0,
      origin: null,
    }));
    return t;
  }

  /**
   * The tiles of straight run this consist needs out of the depot, when no gate with track its
   * vehicles may use has as much; null when one has, or none has such track at all. A train
   * standing in the way does not count: it moves on. For one that takes the place of `old` only
   * the gate of that one's side counts, where it has to keep to it (`gateOfOwn`).
   */
  runShort(
    locoIds: readonly string[],
    wagonIds: readonly string[],
    depot: Station,
    old?: Train | null,
  ): number | null {
    if (!locoIds.length) return null;
    const t = this.standIn(
      locoIds.map((id) => ({ uid: -1, def: locoDef(id), level: 1 })),
      wagonIds,
    );
    const side = old ? this.gateOfOwn(old) : null;
    // the rails alone: a train on the gate or on the track ahead moves on, that is no want of track
    const gates = this.bareGates(t, depot).filter(
      (g) => !side || side.depot !== depot.id || (g.x === side.x && g.y === side.y),
    );
    const ahead = (g: GateInfo) => g.reason === STR.compat.gateTrainAhead(g.x, g.y);
    if (gates.some((g) => g.ok || (g.cls !== null && ahead(g)))) return null;
    const usable = gates.some((g) => g.cls !== null && t.access.classes.has(g.cls));
    return usable ? Math.ceil(t.length + 0.5) : null;
  }

  /**
   * The longest train that can stand at the stops of `t` without hanging out of its shed's far side
   * over a gate another line runs from: a stop close to the depot leaves little rail for the tail.
   * Unlimited where no other train uses the depot.
   */
  tailRoom(t: Train): number {
    const depot = t.depotId === null ? undefined : this.builder.stationById(t.depotId);
    const side = this.gateOfOwn(t);
    if (!depot || !side) return Infinity;
    const others = depot
      .gateTiles()
      .filter((g) => (g.x !== side.x || g.y !== side.y) && this.trainsFrom(g) > 0)
      // through the shed runs the track in line with the gate
      .filter((g) => g.x === side.x || g.y === side.y);
    if (!others.length) return Infinity;
    const through = Math.min(...others.map((g) => Math.abs(g.x - side.x) + Math.abs(g.y - side.y)));
    const piece = this.builder.gateTrack(side);
    const entry = piece && depot.gateEntry(side, piece.links);
    if (entry === undefined) return Infinity;
    let least = Infinity;
    for (const s of t.schedule) {
      const st = this.builder.stationById(s.stationId);
      if (!st || st.def.depot) continue;
      const at = new Set(this.builder.platformTiles(st).map((p) => p.y * this.map.w + p.x));
      const goal = (x: number, y: number) => at.has(y * this.map.w + x);
      const path = findPath(this.track, { x: side.x, y: side.y, in: entry }, goal, 100000);
      if (path) least = Math.min(least, path.length - 1);
    }
    return least + through - 0.6;
  }

  /** `gateReport` as if no train stood anywhere. */
  private bareGates(t: Train, depot: Station): GateInfo[] {
    this.occ.clear();
    try {
      return this.gateReport(t, depot);
    } finally {
      this.rebuildOccupancy();
    }
  }

  /**
   * Whether a consist that would take the place of `old` only waits for its gate: another train
   * stands on it or hangs over it out of the shed. It moves on, so this is no lasting refusal.
   */
  waitsForGate(old: Train, locoIds: readonly string[], wagonIds: readonly string[]): boolean {
    const depot = old.depotId === null ? undefined : this.builder.stationById(old.depotId);
    if (!depot || !locoIds.length) return false;
    const side = this.gateOfOwn(old);
    return this.without(old, () => {
      const t = this.standIn(
        locoIds.map((id) => ({ uid: -1, def: locoDef(id), level: 1 })),
        wagonIds,
      );
      const own = (g: GateInfo) => !side || (g.x === side.x && g.y === side.y);
      if (this.gateReport(t, depot).some((g) => own(g) && g.ok)) return false;
      // with no train about it would fit: then only one of them is in the way
      return this.bareGates(t, depot).some(
        (g) => own(g) && (g.ok || g.reason === STR.compat.gateTrainAhead(g.x, g.y)),
      );
    });
  }

  /** Tiles of rail a train of these models takes. */
  consistLength(locoIds: readonly string[], wagonIds: readonly string[]): number {
    return this.standIn(
      locoIds.map((id) => ({ uid: -1, def: locoDef(id), level: 1 })),
      wagonIds,
    ).length;
  }

  /** Coal the tanks of engines of these models take. */
  tankCoal(locoIds: readonly string[]): number {
    return this.standIn(
      locoIds.map((id) => ({ uid: -1, def: locoDef(id), level: 1 })),
      [],
    ).coalCap;
  }

  private preview(
    picked: LocoSlotInit[],
    wagonIds: readonly string[],
    schedule: (StopPlan | number)[],
    depotId: number | null,
    mode: RouteMode,
  ): SpawnPreview {
    const gauge = consistGauge(picked.map((l) => l.def));
    const depot = this.depotFor(gauge, depotId);
    if (typeof depot === 'string')
      return { gate: null, depot: null, reason: depot, stops: [], routeFailed: false };
    let stops = schedule.map((s) => (typeof s === 'number' ? defaultStop(s) : s));
    const auto = stops.length < 2;
    if (auto) {
      const defs = [...picked.map((l) => l.def), ...wagonIds.map((id) => wagonDef(id))];
      const takes = new Set(wagonIds.flatMap((id) => wagonDef(id).accepts ?? []));
      stops = this.autoSchedule(depot, consistAccess(defs).classes, takes);
    }
    if (stops.length < 2 && mode !== 'maintenance')
      return { gate: null, depot, reason: STR.fleet.needTwoStops, stops, routeFailed: false };
    const locos = picked.length ? picked : [this.probeLoco(depot.def.gauge ?? 'regular')];
    const probe = this.standIn(locos, wagonIds);
    probe.schedule = stops;
    const out = this.place(probe, depot, mode, auto);
    return { ...out, depot, stops: probe.schedule };
  }

  /**
   * The train a consist, a route and a depot make, ready to roll out, or the reason it cannot be
   * made: every refusal `create` has before the gate, in its order. `id` is for a probe, which
   * takes no train number. Nothing is changed. A maintenance train needs its wagon and no stops.
   */
  private assemble(
    locoUids: number[],
    wagonUids: number[],
    schedule: (StopPlan | number)[],
    name: string | undefined,
    depotId: number | null,
    mode: RouteMode,
    id?: number,
  ):
    | { train: Train; depot: Station; auto: boolean; locoItems: Item[]; wagonItems: Item[] }
    | string {
    if (!locoUids.length) return STR.fleet.needLoco;
    if (locoUids.length > MAX_LOCOS) return STR.fleet.tooManyLocos(MAX_LOCOS);
    if (wagonUids.length > MAX_WAGONS) return STR.fleet.tooManyWagons(MAX_WAGONS);
    const locoItems = locoUids.map((u) => this.inventory.byUid(u));
    if (locoItems.some((l) => !l || l.kind !== 'loco' || l.assigned !== null))
      return STR.fleet.locoUnavailable;
    const wagons = wagonUids.map((u) => this.inventory.byUid(u));
    if (wagons.some((w) => !w || w.kind !== 'wagon' || w.assigned !== null))
      return STR.fleet.wagonUnavailable;
    const locos: LocoSlotInit[] = locoItems.map((l) => ({
      uid: l!.uid,
      def: locoDef(l!.defId),
      level: l!.level,
      inCab: l!.inCab,
    }));
    const t = new Train(locos, name, id);
    t.wagons = wagons.map((w) => ({
      uid: w!.uid,
      def: wagonDef(w!.defId),
      level: w!.level,
      cargo: null,
      amount: 0,
      origin: null,
    }));
    if (t.emptyWeight > t.power)
      return STR.fleet.tooHeavy(Math.round(t.emptyWeight), Math.round(t.power));
    if (mode === 'maintenance' && !t.hasMaintenanceWagon) return STR.fleet.needMaintenanceWagon;
    const gauge = consistGauge([...locos.map((l) => l.def), ...t.wagons.map((w) => w.def)]);
    const depot = this.depotFor(gauge, depotId);
    if (typeof depot === 'string') return depot;
    let stops = schedule.map((s) => (typeof s === 'number' ? defaultStop(s) : s));
    const auto = stops.length < 2;
    const takes = new Set(t.wagons.flatMap((w) => w.def.accepts ?? []));
    if (auto) stops = this.autoSchedule(depot, t.access.classes, takes);
    if (stops.length < 2 && mode !== 'maintenance') return STR.fleet.needTwoStops;
    t.schedule = stops;
    return { train: t, depot, auto, locoItems: locoItems as Item[], wagonItems: wagons as Item[] };
  }

  /**
   * `rollOut`, and with an automatic route one line after the other: when the best line's gate
   * cannot take this train, the next one may. The train keeps the stops of the line it left by.
   */
  private place(t: Train, depot: Station, mode: RouteMode, auto: boolean): RollOut {
    const first = t.schedule;
    const out = this.rollOut(t, depot, mode);
    if (out.gate || !auto || mode === 'maintenance') return out;
    for (const line of this.lines(depot, t.access.classes).slice(1)) {
      t.schedule = this.loopOf(line.stops);
      const other = this.rollOut(t, depot, mode);
      if (other.gate) return other;
    }
    t.schedule = first;
    return out;
  }

  /**
   * Whether `create` would roll this train out, and where, with no side effects: the one question
   * `create` and the depot screen both ask, so they never disagree. The consist is the real one,
   * wagons and length included, rolled out of the depot's gates as it would be. `reason` is what
   * `create` would answer, null when it would go; `gate`, `depot` and `stops` are what is known by
   * then (the route is the automatic one when `schedule` has fewer than two stops). `mode` is the
   * one the train would be sent out on.
   */
  dispatchCheck(
    locoUids: number[],
    wagonUids: number[],
    schedule: (StopPlan | number)[],
    depotId: number | null,
    mode: RouteMode = 'schedule',
  ): {
    reason: string | null;
    gate: { x: number; y: number } | null;
    depot: Station | null;
    stops: StopPlan[];
    routeFailed: boolean;
  } {
    const made = this.assemble(locoUids, wagonUids, schedule, 'probe', depotId, mode, -1);
    if (typeof made === 'string')
      return { reason: made, gate: null, depot: null, stops: [], routeFailed: false };
    const { train, depot, auto } = made;
    const out = this.place(train, depot, mode, auto);
    return { ...out, depot, stops: train.schedule };
  }

  /** Assemble a train and roll it out of a depot gate. Returns an error string on failure. */
  create(
    locoUids: number[],
    wagonUids: number[],
    schedule: (StopPlan | number)[],
    name?: string,
    mode: RouteMode = 'schedule',
    depotId: number | null = null,
  ): Train | string {
    const made = this.assemble(locoUids, wagonUids, schedule, name, depotId, mode);
    if (typeof made === 'string') return made;
    const { train: t, depot, auto, locoItems, wagonItems: wagons } = made;
    t.mode = mode;
    const placed = this.place(t, depot, mode, auto);
    if (placed.gate === null) return placed.reason;
    if (t.mode !== 'schedule') {
      // a roaming train starts with the stop it would pick, not the automatic loop
      const next = this.chooseNext(t);
      if (next !== null) {
        t.schedule = [defaultStop(next)];
        t.routeIndex = 0;
        t.dispatch(this.track, this.builder, this.map);
      }
    }
    t.autoRoute = mode === 'schedule' && this.coversLine(t.schedule, depot, placed.gate);
    t.depotId = depot.id;
    t.trip = newTrip(this.clockTime);
    for (const l of locoItems) l!.assigned = t.id;
    for (const w of wagons) w!.assigned = t.id;
    this.trains.push(t);
    // tanks start with whatever the depot's store can spare
    const dock = this.builder.stores.dockOf(depot);
    if (dock) t.fillUp(dock, this.builder.stores.grid, { fuel: true, water: true });
    sfx('train.dispatch');
    this.rebuildOccupancy();
    if (t.mode === 'maintenance') t.takeUpWork(this.ctx(this.clockTime, 1));
    else if (t.dispatch(this.track, this.builder, this.map)) t.onPathReady(this.ctx(0, 1));
    else t.state = 'noRoute';
    this.onChanged?.();
    return t;
  }

  /** Whether a route is the automatic one: every station of the line out of `gate`, loading and
   * unloading by itself, or as `autoStop` has it. */
  private coversLine(stops: StopPlan[], depot: Station, gate: { x: number; y: number }) {
    const line = this.lineAt(depot, gate);
    if (!line) return false;
    const named = new Set(stops.map((s) => s.stationId));
    return (
      line.stops.every((s) => named.has(s.id)) &&
      stops.every((s) => {
        const station = this.builder.stationById(s.stationId);
        const own = station && this.autoStop(station);
        return (
          (s.load === 'auto' || s.load === own?.load) &&
          (s.unload === 'auto' || s.unload === own?.unload)
        );
      })
    );
  }
  private lineAt(depot: Station, gate: { x: number; y: number }) {
    return this.railLines(depot).find((l) => l.gates.some((g) => g.x === gate.x && g.y === gate.y));
  }

  /**
   * Whether a further stop at `station` would bring the train onto another's stretch of a line
   * where nothing lets two pass: the other's stops come nearer to it. The two would only stand in
   * each other's way.
   */
  crowds(t: Train, station: Station): boolean {
    const mates = this.lineMates(t);
    if (!mates.length || !t.headTile || ringsFrom(this.track, t.headTile).count) return false;
    const reach = this.railsOf(t)!;
    // of a station with platforms on several lines the one on this line
    const place = (s: Station) =>
      this.builder.platformTiles(s).find((p) => reach.has(p.y * this.map.w + p.x));
    const at = place(station);
    if (!at) return false;
    const near = (o: Train) =>
      Math.min(
        Infinity,
        ...o.schedule.flatMap((s) => {
          const st = this.builder.stationById(s.stationId);
          const p = st && !st.def.depot ? place(st) : undefined;
          return p ? [Math.abs(p.x - at.x) + Math.abs(p.y - at.y)] : [];
        }),
      );
    const own = near(t);
    return mates.some((o) => o.mode === 'schedule' && near(o) < own);
  }

  /** The tiles of the rails a train stands on; null in the shed. */
  private railsOf(t: Train): Set<number> | null {
    return t.headTile && this.reachableTiles([t.headTile.y * this.map.w + t.headTile.x]);
  }

  /** The other trains on the same rails: those it has to pass somewhere. */
  lineMates(t: Train): Train[] {
    const reach = this.railsOf(t);
    if (!reach) return [];
    return this.trains.filter(
      (o) => o !== t && o.headTile && reach.has(o.headTile.y * this.map.w + o.headTile.x),
    );
  }

  /** Trains on the rails that lead out of a gate. */
  trainsFrom(gate: { x: number; y: number }): number {
    const reach = this.reachableTiles([gate.y * this.map.w + gate.x]);
    return this.trains.filter(
      (o) => o.headTile && reach.has(o.headTile.y * this.map.w + o.headTile.x),
    ).length;
  }

  /** the track and stations `followLines` last looked at */
  private followed = '';

  /**
   * A train on an automatic route calls at the stations of its line, one built after it left too:
   * a station joined to the line joins the route, at the end, and no player has to send another
   * train for it (which a single line would not take).
   */
  private followLines() {
    const key = `${this.track.version}:${this.builder.stations.map((s) => s.id).join()}`;
    if (key === this.followed) return;
    this.followed = key;
    for (const t of this.trains) {
      if (!t.autoRoute || t.mode !== 'schedule' || t.job || t.depotId === null) continue;
      const depot = this.builder.stationById(t.depotId);
      if (!depot) continue;
      const named = new Set(t.schedule.map((s) => s.stationId));
      const line = this.railLines(depot).find((l) =>
        l.stops.some((s) => s !== depot && named.has(s.id)),
      );
      const fresh = line?.stops.filter((s) => !named.has(s.id) && !this.crowds(t, s)) ?? [];
      if (!fresh.length) continue;
      t.schedule = pacedStops([...t.schedule, ...fresh.map((s) => this.autoStop(s))], t.fullWait);
    }
  }

  /** when a train on an automatic route was last helped past a stop it cannot reach */
  private helpedAt = new WeakMap<Train, number>();

  /**
   * A train on an automatic route that finds no way to its next stop heads for the next one it can
   * reach: nobody chose the order of its stops, so nobody has to mend it. Asked every few seconds.
   */
  private skipLostStops(now: number) {
    for (const t of this.trains) {
      if (t.state !== 'noRoute' || !t.autoRoute || t.mode !== 'schedule' || t.job) continue;
      if (now - (this.helpedAt.get(t) ?? -Infinity) < LOST_RETRY) continue;
      this.helpedAt.set(t, now);
      const from = t.routeIndex;
      for (let k = 1; k <= t.schedule.length; k++) {
        t.routeIndex = (from + k) % t.schedule.length;
        if (!t.dispatch(this.track, this.builder, this.map)) continue;
        t.onPathReady(this.ctx(now, 1));
        break;
      }
      if (t.state === 'noRoute') t.routeIndex = from;
    }
  }

  setSchedule(t: Train, schedule: StopPlan[]) {
    t.autoRoute = false;
    t.schedule = schedule;
    t.routeIndex = Math.min(t.routeIndex, Math.max(0, schedule.length - 1));
  }

  /**
   * Switch a train's routing mode. `schedule` keeps the stops the train runs and is refused with
   * fewer than two, the mode left as it was. A roaming mode re-plans the train the way `create`
   * does: the stop it would pick becomes a one-stop schedule. A train standing without a route,
   * idling or running a plain leg heads there at once; one at a platform, in a yield, backing off
   * or stopped for fuel, power or weight goes when that wait ends. With nothing worth picking, a
   * train without a route idles and asks again, as a roaming train does. A contract job keeps its
   * two stops: the new mode takes over when the train goes back to its own program. The program
   * `schedule` checks is the one the train goes back to (`Train.program`), also after a job
   * closed and before the train has taken its program up again. `maintenance` is refused for a
   * train without a maintenance wagon (`leaveMaintenance` is the way out when it loses it); a train
   * given it looks for work at once, unless it has a wait of its own to end, and one that leaves it
   * ends its job, whose repair so far stays.
   */
  setMode(t: Train, mode: RouteMode): { ok: true } | { ok: false; message: string } {
    if (mode === 'maintenance' && !t.hasMaintenanceWagon)
      return { ok: false, message: STR.fleet.needMaintenanceWagon };
    if (mode === 'schedule' && t.program.length < 2)
      return { ok: false, message: STR.fleet.needTwoStops };
    const was = t.mode;
    if (was === 'maintenance' && mode !== was) t.leaveWork();
    t.mode = mode;
    if (mode === 'schedule') return { ok: true };
    if (mode === 'maintenance') {
      if (was !== mode && !t.job) t.takeUpWork(this.ctx(this.clockTime, 1));
    } else if (!t.job) this.replan(t);
    return { ok: true };
  }
  /**
   * A train that lost its maintenance wagon leaves the mode: back to its own stop list, or to
   * freight when it has fewer than two stops.
   */
  private leaveMaintenance(t: Train) {
    this.setMode(t, t.program.length >= 2 ? 'schedule' : 'freight');
  }
  /** Point a roaming train at the stop it would pick now (see `setMode`). */
  private replan(t: Train) {
    const next = this.chooseNext(t);
    if (next === null) {
      // rather than retry a dead stop, wait and choose again later
      if (t.state === 'noRoute') this.idle(t);
      return;
    }
    const was = { schedule: t.schedule, routeIndex: t.routeIndex };
    t.schedule = [defaultStop(next)];
    t.routeIndex = 0;
    // the train's own logic heads for the new stop once the platform work, yield or back-off ends
    if (t.state === 'loading' || t.state === 'waiting' || t.state === 'yielding' || t.holding)
      return;
    // an idle train may stand on a platform: it leaves it when it sets off
    const st = t.atStation;
    st?.occupants.delete(t.id);
    t.atStation = null;
    if (t.dispatch(this.track, this.builder, this.map)) {
      // stopped for fuel, power or weight: it rolls onto the new path when that clears
      if (t.state === 'moving' || t.state === 'noRoute' || t.state === 'idle')
        t.onPathReady(this.ctx(this.clockTime, 1));
      return;
    }
    // no way there from where it stands: it stays at the station it stood at (an idle train
    // holding no platform there)
    t.atStation = st;
    if (st && t.state !== 'idle') st.occupants.add(t.id);
    if (t.state === 'noRoute') this.idle(t);
    else if (t.state !== 'idle') {
      // under way or stopped on the line: carry on with what it was doing and choose at the stop
      t.schedule = was.schedule;
      t.routeIndex = was.routeIndex;
    }
  }
  /** A roaming train with nowhere to go waits where it stands and chooses again shortly. */
  private idle(t: Train) {
    t.idle();
  }

  /** the one gate a train taking another's place may leave by, while that is asked or done */
  private sideGate: { depot: number; x: number; y: number } | null = null;

  /**
   * The gate of its depot a train belongs to: of those whose rails it stands on the one that leads to
   * most of its stops, the nearest by rail where several do. A station may have a platform on two lines, so that another gate
   * leads to a stop too, but into the stretch of another train. Null where it makes no difference:
   * the train is alone, or every gate leads to the same stops and trains can pass on the way.
   */
  gateOfOwn(t: Train): { depot: number; x: number; y: number } | null {
    const depot = t.depotId === null ? undefined : this.builder.stationById(t.depotId);
    if (!depot || this.trains.length < 2) return null;
    const stops = [...new Set(t.schedule.map((s) => s.stationId))].flatMap((id) => {
      const st = this.builder.stationById(id);
      const tiles = st && !st.def.depot ? this.builder.platformTiles(st) : [];
      return tiles.length ? [new Set(tiles.map((p) => p.y * this.map.w + p.x))] : [];
    });
    const ways = depot.gateTiles().flatMap((g) => {
      const piece = this.builder.gateTrack(g);
      const entry = piece && depot.gateEntry(g, piece.links);
      if (entry === undefined) return [];
      const reach = this.reachableTiles([g.y * this.map.w + g.x]);
      const mine = stops.filter((tiles) => [...tiles].some((k) => reach.has(k)));
      const far = Math.min(
        Infinity,
        ...mine.slice(0, 1).map((tiles) => {
          const goal = (x: number, y: number) => tiles.has(y * this.map.w + x);
          return findPath(this.track, { x: g.x, y: g.y, in: entry }, goal, 100000)?.length ?? 1e9;
        }),
      );
      const on = !!t.headTile && reach.has(t.headTile.y * this.map.w + t.headTile.x);
      const passes = ringsFrom(this.track, g).count > 0;
      return [{ g, on: on && mine.length > 0, stops: mine.length, far, passes }];
    });
    if (ways.length < 2) return null;
    ways.sort((a, b) => +b.on - +a.on || b.stops - a.stops || a.far - b.far);
    const [best] = ways;
    const alike = ways.filter((w) => w.stops === best.stops);
    if (!best.stops || (alike.length > 1 && alike.every((w) => w.passes))) return null;
    return { depot: depot.id, x: best.g.x, y: best.g.y };
  }

  /**
   * Ask something as if `t` were off the track with its vehicles back in the shed: whether another
   * train could take its place. Nothing is changed once the answer is given.
   */
  without<T>(t: Train, ask: () => T): T {
    const at = this.trains.indexOf(t);
    if (at < 0) return ask();
    const own = this.inventory.items.filter((i) => i.assigned === t.id);
    const side = this.sideGate;
    this.sideGate = this.gateOfOwn(t);
    this.trains.splice(at, 1);
    for (const i of own) i.assigned = null;
    this.rebuildOccupancy();
    try {
      return ask();
    } finally {
      this.sideGate = side;
      this.trains.splice(at, 0, t);
      for (const i of own) i.assigned = t.id;
      this.rebuildOccupancy();
    }
  }

  /**
   * Recall `old` and put the train `create` makes in its place: the tanks go over to it, and what it
   * does not take goes where a recall would have poured it.
   */
  swap(old: Train, create: () => Train | string): Train | string {
    const tanks = Object.assign(Object.create(Object.getPrototypeOf(old)) as Train, old);
    old.coal = old.oil = old.water = old.battery = 0;
    const side = this.gateOfOwn(old);
    this.recall(old);
    this.sideGate = side;
    let next: Train | string;
    try {
      next = create();
    } finally {
      this.sideGate = null;
    }
    if (typeof next !== 'string') tanks.handTanksTo(next);
    tanks.drainTo(this.drainStore(tanks), this.builder.stores.grid);
    return next;
  }

  /**
   * Remove a train; cargo aboard is salvaged at 40 % of base price, tank contents go to
   * `drainStore` (the battery to the grid).
   */
  recall(t: Train): number {
    t.recall();
    let salvage = 0;
    for (const w of t.wagons)
      if (w.cargo && w.amount > 0) salvage += w.amount * cargoDef(w.cargo).price * 0.4;
    salvage = Math.round(salvage);
    if (salvage > 0) this.economy.earn(salvage, 'salvage');
    t.drainTo(this.drainStore(t), this.builder.stores.grid);
    const i = this.trains.indexOf(t);
    if (i >= 0) this.trains.splice(i, 1);
    for (const it of this.inventory.items) if (it.assigned === t.id) it.assigned = null;
    this.onChanged?.();
    // its tiles are free at once: a train built right after (clock paused) must see the gate clear
    this.rebuildOccupancy();
    return salvage;
  }

  /**
   * Where a recalled train's tanks go: the store that supplies the tile of its head (or of the
   * station it stands at), else the nearest store at all; with no place on the map, the first
   * depot's store. While the mode has a global stock a train with no such store gives to that, so
   * its tanks are never lost for want of one, and no store is looked for at any distance.
   */
  private drainStore(t: Train): ResourceStore | null {
    const stores = this.builder.stores;
    const head = t.headTile;
    const at = head ? { x: head.x, y: surfaceY(head.y) } : t.atStation;
    if (hasGlobalStock()) return (at ? stores.supplierFor(at.x, at.y) : null) ?? stores.global;
    if (at)
      return stores.supplierFor(at.x, at.y) ?? stores.nearest(at.x, at.y, Infinity)[0] ?? null;
    const depot = this.builder.stations.find((s) => s.def.depot);
    return depot ? stores.dockOf(depot) : null;
  }

  /** Token working: a plain section may hold one train; another must wait outside it. */
  tokenBlocked(x: number, y: number, self: number) {
    if (this.signals.level !== 'token') return false;
    const id = this.traffic.sectionOf(x, y);
    if (id <= 0) return false;
    for (const k of this.traffic.tilesOfSection(id)) {
      const l = this.occ.get(k);
      if (l && l.some((t) => t !== self)) return true;
    }
    return false;
  }
  /**
   * Each semaphore's own aspect by tile key, for the trains where they stand now: what
   * `signals.aspect(post, (x, y) => this.occupied(x, y, -1))` gives, kept between calls
   * (`Signals.postAspects`).
   */
  postAspects() {
    return this.signals.postAspects(this.occ);
  }
  /** The train standing on one of `tiles`, read from the cars as they stand now. */
  trainOn(tiles: readonly { x: number; y: number }[]): Train | undefined {
    const keys = new Set(tiles.map((t) => t.y * this.map.w + t.x));
    // a train on the upper level of an overpass counts as on the tile too (`Train.tileKey`)
    const area = this.map.w * this.track.h;
    return this.trains.find((t) =>
      t.occupancyKeys(this.map.w).some((k) => keys.has(k >= BELOW * this.map.w ? k : k % area)),
    );
  }
  /** The train standing at a station's platform now. A stop or a job there still to come is not. */
  trainAt(s: Station): Train | undefined {
    return this.trains.find((t) => s.occupants.has(t.id));
  }
  /** Is `tile` under any train other than `self`? Rebuilt each tick from car poses. */
  occupied(x: number, y: number, self: number) {
    const list = this.idsOn(x, y, self);
    for (const id of list) if (id !== self) return true;
    return false;
  }
  /**
   * The trains on a tile as `self` meets them: on an overpass only those on its own level
   * (`Train.tileKey`), and on both for no train of the fleet.
   */
  private idsOn(x: number, y: number, self: number): readonly number[] {
    const key = y * this.map.w + x;
    const below = this.occ.get(key) ?? NOBODY;
    if (!this.track.overpass(x, y)) return below;
    const t = self < 0 ? undefined : this.byId(self);
    if (t) return this.occ.get(t.tileKey(x, y, this.map.w)) ?? NOBODY;
    return [...below, ...(this.occ.get(key + this.map.w * this.track.h) ?? NOBODY)];
  }
  private listOf(id: number) {
    let list = this.alone.get(id);
    if (!list) this.alone.set(id, (list = [id]));
    return list;
  }
  private rebuildOccupancy() {
    this.occ.clear();
    for (const t of this.trains) {
      t.layOn(this.track);
      for (const k of t.occupancyKeys(this.map.w)) {
        const l = this.occ.get(k);
        // the lists are shared and never written to: a second train on a tile makes a new one
        if (!l) this.occ.set(k, this.listOf(t.id));
        else if (!l.includes(t.id)) this.occ.set(k, [...l, t.id]);
      }
    }
  }
  private ctx(
    now: number,
    speedFactor: number,
    tileMul?: (x: number, y: number) => number,
    belowSpeedFactor = 1,
  ): TickCtx {
    return {
      track: this.track,
      builder: this.builder,
      map: this.map,
      onDelivery: (e: DeliveryEvent) => this.onDelivery?.(e) ?? 0,
      onStored: (e: DeliveryEvent) => this.onStored?.(e),
      landmarkWants: (s, c) => this.landmarkWants?.(s, c) ?? 0,
      landmarkCredit: (e) => this.landmarkCredit?.(e) ?? 0,
      spend: (v: number) => this.economy.charge(v, 'upkeep'),
      earn: (v: number, at) => this.economy.earn(v, 'fare', at),
      sellSurplus: (cargo, units, at) => {
        const money = units * (this.market?.sellPrice(cargo, true) ?? 0);
        if (money > 0) this.economy.earn(money, 'trade', at);
        return money;
      },
      occupied: (x, y, self) => this.occupied(x, y, self),
      occupants: (x, y, self = -1) => this.idsOn(x, y, self),
      now,
      speedFactor,
      belowSpeedFactor,
      tileMul,
      stores: this.builder.stores,
      // off the ground, wire and current are asked at the stretch's mouth (`Builder.feedTile`)
      powered: (x, y) => {
        const at = this.builder.feedTile(x, y);
        return this.powered(at.x, at.y);
      },
      onGrid: (x, y) => this.onGrid(x, y),
      supplyAt: (x, y) => {
        const at = this.builder.feedTile(x, y);
        return this.supplyAt(at.x, at.y);
      },
      gridFactor: (x, y) => {
        const at = this.builder.feedTile(x, y);
        return this.gridFactor(at.x, at.y);
      },
      gridDraw: (x, y, u) => {
        const at = this.builder.feedTile(x, y);
        this.gridDraw(at.x, at.y, u);
      },
      signals: this.signals.count === 0 || this.signals.level === 'token' ? null : this.signals,
      tokenBlocked: (x, y, self) => this.tokenBlocked(x, y, self),
      headway: (t) => {
        const level = this.signals.level;
        if (level === 'in_cab' && !t.locos.some((l) => l.inCab || l.def.inCab))
          return HEADWAY.absolute_block;
        return HEADWAY[level];
      },
      onFlow: (x, y, r, d) => this.onFlow(x, y, r, d),
      onPassengers: (s, n, b) => this.onPassengers(s, n, b),
      trainPath: (id) => this.byId(id)?.pathTileKeys(this.map.w) ?? new Set<number>(),
      claimedBy: (x, y, self) => this.traffic.claimedBy(x, y, self),
      recoveryOwner: (x, y, self) => this.traffic.recoveries.ownerAt(y * this.map.w + x, self),
      reserveRecovery: (t, path, group) =>
        this.traffic.reserveRecovery(t, path, group, this.trains, now),
      reservedBy: (x, y, self) => {
        const t = this.byId(self);
        const key = t ? t.tileKey(x, y, this.map.w) : y * this.map.w + x;
        const id = this.reserved.get(key) ?? 0;
        return id === self ? 0 : id;
      },
      chooseNext: (t) => this.chooseNext(t),
      depotTakes: (t, cargo) => this.depotTakes(t, cargo),
      maintenance: this.maintenance,
      biomeAt: (x, y) => {
        const d = biomeDef(biomeAt(this.map, x, y));
        return {
          speedMul: this.builder.underground.isDug(x, y) ? 1 : d.speedMul,
          waterUseMul: d.waterUseMul,
        };
      },
      gradeAt: (s) => railGrade(this.railBeds, this.map.w, s.x, s.y, s.in, s.out),
      framed: this.framed,
    };
  }
  /** tile key -> train id for the next stretch of every moving train's path */
  private reserved = new RoundMap<number>();
  private rebuildReservations() {
    this.reserved.clear();
    for (const t of this.trains) {
      if (t.state !== 'moving') continue;
      t.reservePathTiles(this.map.w, 8, this.reserved);
    }
  }
  /**
   * Stations with a platform that the rails under the train lead to: a nearer station on a
   * disconnected line would be picked, found unreachable and leave the train parked in the way.
   */
  private stationsOnRails(t: Train) {
    const ht = t.headTile;
    const reach = ht ? this.reachableTiles([ht.y * this.map.w + ht.x]) : null;
    return this.builder.stations.filter((s) => this.leadsTo(s, reach));
  }
  /** Whether a station has a platform among the tile keys `reach` (any, for null). */
  private leadsTo(s: Station, reach: ReadonlySet<number> | null) {
    const plat = this.builder.platformTiles(s);
    if (!plat.length) return false;
    return !reach || plat.some((p) => reach.has(p.y * this.map.w + p.x));
  }
  /** Whether the station is a depot with room for the cargo that the train has not ruled out. */
  private depotRoom(t: Train, s: Station, cargo: string) {
    return !!s.def.depot && !t.isBadTarget(s.id, this.clockTime) && s.roomFor(cargo) >= DUMP_ROOM;
  }
  /** What the rails from a tile lead to, by tile key, kept until the track changes (`depotTakes`). */
  private railsFrom = new Map<number, Set<number>>();
  private railsVersion = -1;
  /**
   * Whether a depot the train can get to has room for the cargo. A train loading at a store asks
   * every tick, so the rails are walked once for the tile it stands on.
   */
  depotTakes(t: Train, cargo: string) {
    if (this.railsVersion !== this.track.version) {
      this.railsVersion = this.track.version;
      this.railsFrom.clear();
    }
    const ht = t.headTile;
    const key = ht ? ht.y * this.map.w + ht.x : null;
    let reach = key !== null ? this.railsFrom.get(key) : undefined;
    return this.builder.stations.some((s) => {
      if (!this.depotRoom(t, s, cargo)) return false;
      if (key !== null && !reach) {
        reach = this.reachableTiles([key]);
        this.railsFrom.set(key, reach);
      }
      return this.leadsTo(s, reach ?? null);
    });
  }
  /** Stations dynamic trains are currently heading for. */
  private dynamicTargets(except: number) {
    const out = new Set<number>();
    for (const t of this.trains)
      if (
        t.dynamic &&
        t.mode !== 'maintenance' &&
        t.id !== except &&
        t.route.length &&
        !t.makingWay &&
        (t.state === 'moving' || t.state === 'yielding' || t.state === 'waiting')
      )
        out.add(t.route[t.routeIndex % t.route.length]);
    return out;
  }
  /** Nearest station of a kind, by walking distance estimate. */
  private nearest(list: Station[], from: { x: number; y: number }) {
    let best: Station | null = null;
    let bd = Infinity;
    for (const s of list) {
      const d = Math.abs(s.cx - from.x) + Math.abs(s.cy - from.y);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }
  /**
   * Stops chosen on the fly. With cargo aboard: a contract's destination, else a town for
   * passengers, else where the goods go, after a top-up at another producer while room is left
   * and the dump is not nearer. Goods go to the nearest store with room for them (a depot, a
   * warehouse or a Townhouse) that they did not come from; goods out of an upload pile
   * (`Station.uploadPile`) to the nearest depot, with no top-up. Empty, a freight train picks the
   * station with the biggest load waiting: a producer's own pile (`Station.pickupPile`: never a
   * store, nor a harvester whose goods go to its town's) or what an upload pile holds and a depot
   * has room for, a town's goods all counting as surplus, as what it then lacks it draws from the
   * stock. The load is weighed against the way there and on to where it would go, the time since a
   * train last loaded there and how full the station is. Stations other free-roaming trains are
   * bound for are skipped, as are upload piles on a dock they are bound for and stations the tanks
   * could not reach and leave again.
   */
  chooseNext(t: Train): number | null {
    // a maintenance train picks track to mend, not stations
    if (t.mode === 'maintenance') return null;
    const head = t.poses[0] ?? { x: 0, y: 0 };
    const dist = (s: Station) => Math.abs(s.cx - head.x) + Math.abs(s.cy - head.y);
    const between = (a: Station, b: Station) => Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy);
    const withPlat = this.stationsOnRails(t);
    const stores = withPlat.filter((s) => s.isStore);
    const fuelPoints = withPlat.filter((s) => t.fuelsAt(s) && s.refuelsWater);
    const range = t.rangeTiles;
    const now = this.clockTime;
    const ok = (s: Station) => !t.isBadTarget(s.id, now);
    // can the train get there and on to fuel afterwards?
    const reachable = (s: Station) => {
      if (range === Infinity) return true;
      const f = this.nearest(fuelPoints, { x: s.cx, y: s.cy });
      const onward = f ? between(f, s) : 0;
      return (dist(s) + onward) * 1.3 + 4 <= range;
    };
    // where a load of goods goes: the nearest store (`only` narrows them) with room for some of it
    // (the cap is per kind), never back to a station it came from (`origins`)
    const origins = new Set(t.wagons.map((w) => w.origin).filter((o): o is number => o !== null));
    const dumpFor = (
      from: { x: number; y: number },
      loadUnits: number,
      cargos: readonly string[],
      not: ReadonlySet<number>,
      only: (s: Station) => boolean = () => true,
    ) =>
      this.nearest(
        stores.filter(
          (s) =>
            only(s) &&
            ok(s) &&
            !not.has(s.id) &&
            cargos.some((c) => s.roomFor(c) >= Math.min(loadUnits, DUMP_ROOM)),
        ),
        from,
      );
    const isDepot = (s: Station) => !!s.def.depot;
    const taken = this.dynamicTargets(t.id);
    // a Townhouse and a warehouse of one town keep one store: one pickup
    const takenDocks = new Set([...taken].map((id) => this.builder.stationById(id)?.dock?.key));
    const trainCap = t.wagons.reduce((a, w) => a + w.def.capacity * levelMul(w.level), 0) || 1;
    const loaded = t.wagons.filter((w) => w.cargo && w.amount > 0);
    if (loaded.length) {
      for (const w of loaded) {
        const c = this.contractDest?.(w.cargo!, w.origin ?? -1);
        if (c !== null && c !== undefined && !t.isBadTarget(c, now)) return c;
      }
      const wantsPeople = loaded.some((w) => cargoDef(w.cargo!).class === 'people');
      if (wantsPeople) {
        // Passengers travel to the nearest other passenger Station.
        const origin = loaded.find((w) => w.origin !== null)?.origin ?? -1;
        const towns = withPlat.filter(
          (s) => s.accepts('passengers') && !s.def.pool && s.id !== origin && ok(s),
        );
        return (
          this.nearest(
            towns.length ? towns : withPlat.filter((s) => s.accepts('passengers') && !s.def.pool),
            head,
          )?.id ?? null
        );
      }
      const units = loaded.reduce((a, w) => a + w.amount, 0);
      // goods that came out of a town's or a warehouse's store go up to a depot, never to another
      const uploading = loaded.some(
        (w) => w.origin !== null && this.builder.stationById(w.origin)?.uploadPile,
      );
      const dump = dumpFor(
        head,
        units,
        loaded.map((w) => w.cargo!),
        origins,
        uploading ? isDepot : undefined,
      );
      // room left for the kinds already aboard (and empty wagons): top up at another producer
      // before dumping, unless a dump is nearer or lies on the way there. A store is no place to
      // top up: it is no pickup
      const kinds = new Set(loaded.map((w) => w.cargo!));
      const spare = Math.max(0, t.power - t.weight);
      let room = 0;
      for (const w of t.wagons) {
        const cap = w.def.capacity * levelMul(w.level);
        if (w.cargo) room += Math.max(0, cap - w.amount);
        else if ([...kinds].some((c) => (w.def.accepts ?? []).includes(c))) room += cap;
      }
      const roomFrac = room / Math.max(1, trainCap);
      if (!uploading && roomFrac > 0.15 && spare > 1) {
        let best: { s: Station; score: number } | null = null;
        for (const s of withPlat) {
          if (!s.pickupPile || !ok(s) || taken.has(s.id) || !reachable(s)) continue;
          let top = 0;
          for (const c of kinds) {
            if (!s.availableCargo().includes(c)) continue;
            top = Math.max(top, Math.min(room, s.stored(c), spare / cargoDef(c).weight));
          }
          // worth a detour only for a real share of the room left
          if (top < Math.max(4, room * 0.25)) continue;
          const sc = top / (12 + 0.5 * dist(s));
          if (!best || sc > best.score) best = { s, score: sc };
        }
        if (best) {
          const dDump = dump ? dist(dump) : Infinity;
          const dSrc = dist(best.s);
          const viaDump = dump ? dist(dump) + between(dump, best.s) : Infinity;
          const dumpFirst = dDump <= dSrc || viaDump <= dSrc * 1.15;
          if (!dumpFirst) return best.s.id;
        }
      }
      return dump?.id ?? null;
    }
    let best: { id: number; score: number } | null = null;
    for (const s of withPlat) {
      if (taken.has(s.id) || s.def.pool || !ok(s)) continue;
      if (!reachable(s)) continue;
      let score = -Infinity;
      if (t.mode === 'contract') return null;
      if (t.mode === 'transport') {
        if (!s.accepts('passengers')) continue;
        const waiting = this.waitingAt(s.id);
        if (waiting < 1 && s.passengerPopulation <= 0) continue;
        // People waiting per tile of travel; a populated catchment can supply the next coach.
        // distance counts at half weight and a town left alone climbs in priority
        score = ((waiting + 0.5) * this.neglect(s.id, now)) / (10 + 0.5 * dist(s));
      } else {
        // a producer's own pile, or goods of a store for a depot; a store's are no pickup otherwise
        const upload = s.uploadPile;
        if (!s.pickupPile && !upload) continue;
        if (upload && takenDocks.has(s.dock?.key)) continue;
        let haul = 0;
        const spare = Math.max(0, t.power - t.weight);
        for (const c of s.availableCargo()) {
          if (cargoDef(c).class === 'people') continue;
          if (upload && !withPlat.some((d) => this.depotRoom(t, d, c))) continue;
          // what the wagons hold and the engines can pull
          const cap = Math.min(Fleet.capacityFor(t, c), spare / cargoDef(c).weight);
          if (cap < 1) continue;
          const stored = s.stored(c);
          haul = Math.max(haul, Math.min(cap, stored) + 0.25 * stored);
        }
        // a producer that is filling up counts even before the pile is big
        if (!upload && haul > 0 && haul < trainCap * 0.15 && s.productionPerWeek > 0)
          haul = Math.max(haul, Math.min(trainCap, s.fullest()) + 0.25 * s.fullest());
        if (haul < Math.min(trainCap * 0.15, 8)) continue;
        const dump = dumpFor(
          { x: s.cx, y: s.cy },
          haul,
          s.availableCargo(),
          new Set([s.id]),
          upload ? isDepot : undefined,
        );
        if (upload && !dump) continue;
        const onward = dump ? between(dump, s) : 0;
        // fuller stations first: a producer near its cap is throwing output away; distance counts
        // at half weight so a full pile far away beats a thin one next door; stations left alone
        // climb in priority
        const fill = s.fill();
        const pressure = 1 + fill + (fill >= 0.8 ? 1 : 0);
        score =
          (pressure * this.neglect(s.id, now) * haul) / trainCap / (12 + 0.5 * (dist(s) + onward));
      }
      if (!best || score > best.score) best = { id: s.id, score };
    }
    if (best) return best.id;
    // nothing within reach: with the tanks below half, go and fill up at the nearest fuel point
    // rather than idle where the tanks will never refill
    if (range !== Infinity && t.rangeAt(0) < t.rangeAt(1) * 0.5) {
      const here = t.atStation;
      const fp = fuelPoints.filter((s) => ok(s) && s !== here && dist(s) * 1.2 + 2 <= range);
      const f = this.nearest(fp, head);
      if (f) return f.id;
    }
    return null;
  }
  /** set by the game: destination station of an active contract for this cargo/origin, if any */
  contractDest: ((cargo: string, origin: number) => number | null) | null = null;
  /** game time a train last loaded at each station; stations left alone climb in priority */
  private lastServed = new Map<number, number>();
  /** 1 for a station served just now, up to 3 for one nobody has visited for two days */
  private neglect(stationId: number, now: number) {
    const last = this.lastServed.get(stationId);
    const days = last === undefined ? 2 : (now - last) / daySeconds();
    return 1 + Math.min(2, Math.max(0, days));
  }
  /** set by the game: travellers waiting at a station */
  waitingAt: (stationId: number) => number = () => 0;
  /** fired once each time a train pulls into a station (passing through does not count) */
  onArrive: ((t: Train, s: Station) => void) | null = null;

  /** set by the first `beginFrame`: from then on the loop tick, not each step, captures poses */
  private framed = false;
  /**
   * Call once per loop tick, before its simulation steps: every train's poses become the ones the
   * renderer interpolates from, and until the next call no `tick` overwrites them, so the
   * interpolation spans all the steps the loop tick runs. Without it each `tick` captures them.
   */
  beginFrame() {
    this.framed = true;
    for (const t of this.trains) t.capturePoses();
  }

  tick(
    gdt: number,
    now: number,
    speedFactor = 1,
    tileMul?: (x: number, y: number) => number,
    belowSpeedFactor = 1,
  ) {
    this.followLines();
    this.skipLostStops(now);
    this.clockTime = now;
    this.rebuildOccupancy();
    this.rebuildReservations();
    this.gridBegin();
    this.traffic.assign(this.trains, now);
    const ctx = this.ctx(now, speedFactor, tileMul, belowSpeedFactor);
    for (const t of this.trains)
      if (t.mode === 'maintenance' && !t.hasMaintenanceWagon) this.leaveMaintenance(t);
    for (const t of this.trains) {
      const before = t.atStation;
      t.tick(gdt, ctx);
      for (const h of t.takeHandedBack()) this.onJobHandedBack?.(t, h.contractId, h.held);
      const freed = t.takeFreed();
      if (freed) this.onWagonsFreed?.(t, freed);
      if (t.atStation && t.atStation !== before) this.onArrive?.(t, t.atStation);
      if (t.state === 'loading' && t.atStation) this.lastServed.set(t.atStation.id, now);
    }
    this.traffic.observe(this.trains, now, gdt);
    this.junctions.tick(this.trains, now, gdt);
    // Build the complete wait-for graph once, including queues feeding other queues. A
    // group's chosen train owns its escape corridor before any other group can plan a move.
    this.rebuildOccupancy();
    this.makeWay(ctx, now, gdt);
    this.yieldWork(ctx, now);
    this.workBehind(ctx);
    const groups = blockingGroups(this.trains).sort(
      (a, b) => Math.max(...b.map((t) => t.blockedTime)) - Math.max(...a.map((t) => t.blockedTime)),
    );
    this.keepJamNotes(groups);
    for (const group of groups) {
      if (!group.some((t) => t.blockedTime >= MUTUAL_GRACE)) continue;
      if (!this.traffic.canRecover(group, now)) continue;
      const ids = group.map((t) => t.id);
      const parked = (t: Train) =>
        t.state === 'idle' || t.state === 'waiting' || (t.state === 'loading' && t.waitingForCargo);
      // Don't interrupt useful platform work, a repair (a train leaves that by `yieldWork`, or not
      // at all) or a train making progress at the front of a queue.
      const blockedIds = new Set(group.filter((t) => t.blocked).map((t) => t.id));
      const tail = group.find((t) => !blockedIds.has(t.id) && t.claimBlocker === null);
      if (tail && !parked(tail) && ['moving', 'loading', 'repairing'].includes(tail.state))
        continue;
      const order = [...group].sort(
        (a, b) =>
          Number(parked(b)) - Number(parked(a)) ||
          a.yieldCount - b.yieldCount ||
          a.length - b.length ||
          a.weight - b.weight ||
          a.id - b.id,
      );
      const candidates = [];
      for (const t of order) {
        if (t.holding || t.yieldUntil > now) continue;
        const previous = t.blockedBy;
        const other =
          previous ??
          t.claimBlocker ??
          group.find((o) => o.blockedBy === t.id || o.claimBlocker === t.id)?.id;
        if (other === undefined || other === null) continue;
        t.blockedBy = other;
        const plan = t.planRetreat(ctx, ids);
        t.blockedBy = previous;
        if (plan) candidates.push({ train: t, other, plan });
      }
      const cycle = blockingCycles(group);
      candidates.sort(
        (a, b) =>
          Number(cycle.has(b.train.id)) - Number(cycle.has(a.train.id)) ||
          backOffOrder(a.train, this.track) - backOffOrder(b.train, this.track) ||
          a.train.yieldCount - b.train.yieldCount ||
          a.plan.distance - b.plan.distance ||
          a.train.id - b.train.id,
      );
      let moved = false;
      for (const { train: t, other, plan } of candidates) {
        if (t.retreat(ctx, ids, plan)) {
          this.traffic.yielded(t, other, now);
          // giving way to the same train again before reaching its stop: the line keeps the two
          // from passing, so the jam is counted though one of them could pull aside
          if (t.gaveWay(other)) {
            this.traffic.deadlock(group, now);
            this.noteJam(group, now);
          }
          this.rebuildOccupancy();
          this.rebuildReservations();
          moved = true;
          break;
        }
      }
      if (!moved && group.some((t) => t.blockedTime >= MUTUAL_GRACE * 4)) {
        this.traffic.deadlock(group, now);
        this.noteJam(group, now);
        // the trains held in it say why (an idle train in the way says so itself, `makeWay`)
        for (const t of group) {
          const head = t.poses[0];
          if (!head || t.holding || this.jams.has(t.id)) continue;
          if (t.state !== 'moving' && t.state !== 'yielding') continue;
          if (!t.blocked && t.claimBlocker === null) continue;
          this.jams.set(t.id, { x: head.x, y: head.y, state: t.state, was: t.lastMessage });
          t.lastMessage = ENGLISH.traffic.jammed;
        }
      }
    }
    this.builder.wear.flush();
  }

  /**
   * Trains held in a jam no train of it could pull aside from, with where each stood, what it was
   * doing and the note it had: its note says it is jammed until it moves, does something else or
   * leaves the jam.
   */
  private jams = new Map<number, { x: number; y: number; state: TrainState; was: string }>();
  /**
   * The jams counted lately, by the trains of each (sorted ids): where its first train's head
   * stood and when the fleet last found it held. A jam stays here while its trains keep being
   * held and for `JAM_KEPT` game seconds after, then it is over. Not saved: a load finds a jam
   * again within seconds.
   */
  private jamLog = new Map<string, { ids: number[]; x: number; y: number; seen: number }>();
  private noteJam(group: Train[], now: number) {
    const ids = group.map((t) => t.id).sort((a, b) => a - b);
    const head = group[0]?.headTile;
    if (!head) return;
    this.jamLog.set(ids.join(','), { ids, x: head.x, y: surfaceY(head.y), seen: now });
  }
  /**
   * The jams in force now, for the player to be told of: the trains in each (still in the fleet
   * and still held) and a tile of the line they block. Empty when nothing is jammed. A jam that a
   * train joined or left stands in the log under both sets of trains for a while: it is told once,
   * by the larger set.
   */
  jamGroups(): { ids: number[]; names: string[]; x: number; y: number }[] {
    const out: { ids: number[]; names: string[]; x: number; y: number }[] = [];
    for (const [key, jam] of this.jamLog) {
      if (this.clockTime - jam.seen > JAM_KEPT) {
        this.jamLog.delete(key);
        continue;
      }
      const members = jam.ids
        .map((id) => this.byId(id))
        .filter(
          (t): t is Train => !!t && (this.jams.has(t.id) || t.blocked || t.claimBlocker !== null),
        );
      if (members.length < 2) continue;
      out.push({
        ids: members.map((t) => t.id),
        names: members.map((t) => t.name),
        x: jam.x,
        y: jam.y,
      });
    }
    return out.filter(
      (g, i) =>
        !out.some(
          (o, k) =>
            k !== i &&
            g.ids.every((id) => o.ids.includes(id)) &&
            (o.ids.length > g.ids.length || k < i),
        ),
    );
  }
  /** Whether a train is held in a jam in force (`jamGroups`): it can work no contract until it is free. */
  inJam(id: number): boolean {
    return this.jamGroups().some((g) => g.ids.includes(id));
  }
  /**
   * Keep each jammed train's note while the jam lasts. Once it ends the train gets its own note
   * back, unless it has set off from where it pulled aside, which a note of then no longer fits.
   */
  private keepJamNotes(groups: Train[][]) {
    if (!this.jams.size) return;
    const inJam = new Set(groups.flat().map((t) => t.id));
    for (const [id, jam] of this.jams) {
      const t = this.byId(id);
      const head = t?.poses[0];
      if (!t || !head) {
        this.jams.delete(id);
        continue;
      }
      const held =
        inJam.has(id) &&
        !t.holding &&
        t.state === jam.state &&
        Math.hypot(head.x - jam.x, head.y - jam.y) <= JAM_MOVED;
      if (held) t.lastMessage = ENGLISH.traffic.jammed;
      else {
        this.jams.delete(id);
        if (t.lastMessage === ENGLISH.traffic.jammed)
          t.lastMessage = t.state === jam.state ? jam.was : '';
      }
    }
  }

  /**
   * Idle trains make way. An idle train standing on a tile another train's route crosses (the
   * path it runs, or the one it waits on a siding to take) moves aside to the nearest place off
   * every train's route that holds it, a siding first (`Train.planAside`), reserved as an escape
   * is, so the trains it makes way for hold back until it has passed, and idles where it parks.
   * When those trains stand in the way out, it shows them the way it would take
   * (`Train.wantAside`), so the jam resolution backs one of them off once it has to wait; with no
   * way out at all it stands and says so. Runs after the trains have moved, so the claims of the
   * next tick hold the others back before any train moves again.
   */
  private makeWay(ctx: TickCtx, now: number, gdt: number) {
    // a few looks a second, on the ticks that pass a multiple of WAY_CHECK of game time: a game
    // loaded from a save looks on the ticks the saved one would have
    if (Math.floor(now / WAY_CHECK) === Math.floor((now - gdt) / WAY_CHECK)) return;
    const idle = this.trains.filter((t) => t.state === 'idle' && !t.holding);
    if (!idle.length) return;
    const w = this.map.w;
    const notes: string[] = [
      ENGLISH.traffic.waitAside,
      ENGLISH.traffic.noWayAside,
      ENGLISH.traffic.replan,
    ];
    const routes = new Map(this.trains.map((t) => [t.id, t.pathTileKeys(w)]));
    let sidings: Set<number> | null = null;
    for (const t of idle) {
      const mine = t.occupancyKeys(w);
      const group = this.trains.filter(
        (o) => o !== t && mine.some((k) => routes.get(o.id)!.has(k)),
      );
      if (!group.length) {
        // nobody needs its tiles (any more): it wants nothing and has nothing to say about it
        t.wantAside(null);
        if (notes.includes(t.lastMessage)) t.lastMessage = '';
        continue;
      }
      // the train keeps when it may look again, so a game loaded from a save looks when the saved
      // one would have
      if (t.asideRetry > now) continue;
      t.asideRetry = now + ASIDE_RETRY;
      sidings ??= this.sidingTiles();
      const spots = this.asideSpots(t, routes, sidings);
      const ids = group.map((o) => o.id);
      const plan = t.planAside(ctx, ids, spots);
      if (plan && t.retreat(ctx, ids, plan)) {
        this.traffic.yielded(t, ids[0], now);
        this.rebuildOccupancy();
        this.rebuildReservations();
        routes.set(t.id, t.pathTileKeys(w));
        continue;
      }
      // the way out is taken by the trains it is in the way of, or there is none. The way it would
      // take were they to back off ends off their lines too: not under them, nor on the line
      // behind them, which they would back over and cross again
      const lines = new Set(spots.theirs);
      for (const o of group)
        for (const k of [...o.occupancyKeys(w), ...o.lineBehind(this.track)]) lines.add(k);
      const wanted = t.planAside(ctx, ids, { ...spots, theirs: lines }, true);
      t.wantAside(wanted?.path ?? null);
      routes.set(t.id, t.pathTileKeys(w));
      t.lastMessage = wanted ? ENGLISH.traffic.waitAside : ENGLISH.traffic.noWayAside;
    }
  }
  /**
   * Where `t` may stand out of the way (`Train.planAside`): off every other train's route, and off
   * the platforms of every station another train is bound for.
   */
  private asideSpots(t: Train, routes: Map<number, Set<number>>, sidings: Set<number>): AsideSpots {
    const w = this.map.w;
    const theirs = new Set<number>();
    const stops = new Set<number>();
    for (const o of this.trains) {
      if (o === t) continue;
      for (const k of routes.get(o.id)!) theirs.add(k);
      for (const s of [...o.schedule, ...o.program]) stops.add(s.stationId);
      for (const j of o.job ? [o.job, ...o.jobs] : o.jobs) stops.add(j.originId).add(j.destId);
    }
    const bound = new Set<number>();
    for (const id of stops) {
      const s = this.builder.stationById(id);
      if (s) for (const p of this.builder.platformTiles(s)) bound.add(p.y * w + p.x);
    }
    return { theirs, bound, sidings };
  }
  /**
   * A train at work on a job not urgent (`urgentWork`) gives way (spec, section 6): once a train has
   * been held for `trackYieldSeconds`, by it or at a signal with it on the route ahead, it pulls
   * aside as an idle train does (`makeWay`), its health as it stands. It keeps the job: where the
   * way ends it idles and comes back as soon as it can (`Train.comeBack`). With no way aside it works
   * on, and looks again every ASIDE_RETRY seconds.
   */
  private yieldWork(ctx: TickCtx, now: number) {
    const held = this.trains.filter((o) => o.blocked && o.blockedTime > rules.trackYieldSeconds);
    const workers = this.trains.filter(
      (t) =>
        t.state === 'repairing' &&
        t.maint !== null &&
        !urgentWork(t, this.track) &&
        t.asideRetry <= now,
    );
    if (!held.length || !workers.length) return;
    const w = this.map.w;
    const routes = new Map(this.trains.map((o) => [o.id, o.pathTileKeys(w)]));
    let sidings: Set<number> | null = null;
    for (const t of workers) {
      const mine = t.occupancyKeys(w);
      const ids = held
        .filter((o) => o.blockedBy === t.id || mine.some((k) => routes.get(o.id)!.has(k)))
        .map((o) => o.id);
      if (!ids.length) continue;
      t.asideRetry = now + ASIDE_RETRY;
      sidings ??= this.sidingTiles();
      const plan = t.planAside(ctx, ids, this.asideSpots(t, routes, sidings));
      if (!plan || !t.retreat(ctx, ids, plan)) continue;
      this.traffic.yielded(t, ids[0], now);
      this.rebuildOccupancy();
      this.rebuildReservations();
      routes.set(t.id, t.pathTileKeys(w));
    }
  }
  /**
   * A worker on an urgent job, held behind a train with no way on, works from where it stands (spec,
   * section 6): the way to its job's tile runs through that train, or ends under it, and the train
   * can only leave once the piece is mended. The train is not backed off. A post or a token holds it
   * short of the train, with the claim it could not get (`claimBlocker`) naming the train, or with
   * none when a switch lies between and its claims reach no further: then it is the first train on
   * its way. A worker gone for fuel or water is not on its way to the job.
   */
  private workBehind(ctx: TickCtx) {
    for (const t of this.trains) {
      if (t.state !== 'moving' || !t.blocked || t.speed > HELD_SPEED || t.holding) continue;
      if (!t.goingToWork || !urgentWork(t, this.track)) continue;
      const by = t.blockedBy ?? t.claimBlocker;
      const ahead = by === null ? this.firstOnWay(t) : this.byId(by);
      if (ahead?.noWayOn) t.workBehind(ctx);
    }
  }
  /** The first train on the path ahead of `t`. */
  private firstOnWay(t: Train): Train | undefined {
    for (const p of t.pathAhead()) {
      const [o] = this.occupants(p.x, p.y, t.id);
      if (o) return o;
    }
    return undefined;
  }
  /**
   * Tile keys of the sidings: runs of plain track from a switch to a dead end with no platform on
   * them. No train runs through one, so a train parked there is in nobody's way.
   */
  private sidingTiles(): Set<number> {
    const w = this.map.w;
    const track = this.track;
    const platforms = new Set<number>();
    for (const s of this.builder.stations)
      for (const p of this.builder.platformTiles(s)) platforms.add(p.y * w + p.x);
    const plain = (p: TrackPiece | undefined): p is TrackPiece =>
      !!p && p.links.length === 1 && !(p.unit && p.kind !== 'curve');
    const out = new Set<number>();
    for (const { x: tx, y: ty, piece } of track.tiles()) {
      if (!plain(piece)) continue;
      const [a, b] = piece.links[0];
      // walk from a dead end towards the switch the run hangs off
      const openA = track.connected(tx, ty, a);
      if (openA === track.connected(tx, ty, b)) continue;
      const run = [ty * w + tx];
      let x = tx;
      let y = ty;
      let dir = openA ? a : b;
      let switched = false;
      for (let i = 0; i < w * this.map.h && track.connected(x, y, dir); i++) {
        ({ x, y } = track.next(x, y, dir));
        const next = track.get(x, y);
        if (!plain(next)) {
          switched = true;
          break;
        }
        run.push(y * w + x);
        const exits = track.exits(x, y, ((dir + 2) % 4) as Dir);
        if (exits.length !== 1) break;
        dir = exits[0];
      }
      if (switched && run.every((k) => !platforms.has(k))) for (const k of run) out.add(k);
    }
    return out;
  }

  /** Total capacity of a train for a cargo type. */
  static capacityFor(t: Train, cargo: string) {
    return t.wagons
      .filter((w) => (w.def.accepts ?? []).includes(cargo))
      .reduce((a, w) => a + w.def.capacity * levelMul(w.level), 0);
  }
}
const MUTUAL_GRACE = 4;
/** units of room a store needs for a load of at least as many to be taken there */
const DUMP_ROOM = 5;
/**
 * Which train of a jam backs off first, among those equally able to clear it: one on a job that is
 * not urgent (`urgentWork`), then the rest, and last one on a job that is.
 */
function backOffOrder(t: Train, track: TrackGraph) {
  if (!t.maint) return 1;
  return urgentWork(t, track) ? 2 : 0;
}
/** tiles a second under which a held train counts as stood: its speed only dies away to none */
const HELD_SPEED = 0.01;
/** tiles a jammed train's head moves before its note no longer says it is jammed */
const JAM_MOVED = 0.5;
/** game seconds a counted jam is still told of after the fleet last found its trains held */
const JAM_KEPT = 20;
/** seconds an idle train in another train's way waits before looking again for a way aside */
const ASIDE_RETRY = 2;
/** seconds between looks at whether an idle train stands in another train's way */
const WAY_CHECK = 0.25;
