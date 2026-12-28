import { STR } from '../strings';
import {
  footprintOf,
  boreColumns,
  type TrackClass,
  type TrackGraph,
  type TrackPiece,
} from '../world/track';
import { BELOW, isBelow, onRampOf, type Bore } from '../world/below';
import type { ReclassDir } from '../world/reclass';
import { decorDef, type Builder, type Decor, type FilledTile, type GroundChange } from './build';
import { buildingDef, buildingFootprint, buildingLevel, type Building } from './buildings';
import type { SupplyKind } from './catenary';
import type { CommandResult } from './commands';
import type { ContractDispatcher } from './contractDispatch';
import { contractTitle, type Contract, type ContractBoard } from './contracts';
import type { Fleet } from './fleet';
import type { HistoryStep } from './history';
import type { House, HouseRegistry } from './houses';
import type { Station } from './stations';
import { fmtCostRich, type GoodsMove, type Holdings } from './stores';
import type { GameClock } from './time';
import type { Town, TownRegistry } from './towns';
import type { DigWork } from './underground';
import { startSite, type Work } from './upgrade';
import type { Cost } from '../data/content';
import { levelAt } from '../world/elevation';
import type { PropInstance } from '../world/tiles';

/**
 * Undo and redo of what the player builds. While a transaction is open (`Commands.act`) the builder
 * tells a `BuildLog` each thing it is about to do, as a low-level operation that holds what its
 * inverse needs. Closing the log makes one `BuildStep`, which the history keeps.
 *
 * A step goes back or forward as a whole: it checks everything first and changes nothing if it is
 * refused. Goods are not kept with the operations: an action's own costs, refunds and hand-overs to
 * an heir store all land in one difference of what each store holds, so a step gives back and takes
 * back exactly what happened, store by store, whatever a cap or a network did to it.
 *
 * A train's stops are no part of a step: a station that leaves, by a demolish or by an undo, leaves
 * the schedules, programs and jobs that name it as they are, and they work again when it comes
 * back. Only a train at its platform, or on a piece, holds a step.
 *
 * A contract is not undoable, but one that lapses because its station left (`ContractBoard.tick`)
 * comes back with the station while its deadline is ahead: whole, with a train, or the undo is
 * refused until a train can take it. A deadline passed is the end of it either way.
 */

type Tile = { x: number; y: number };

/** The parts of the game a step reads and changes. */
export interface BuildWorld {
  builder: Builder;
  fleet: Fleet;
  towns: TownRegistry;
  houses: HouseRegistry;
  contracts: ContractBoard;
  contractJobs: ContractDispatcher;
  clock: GameClock;
}

/**
 * A track piece as `TrackGraph.place` lays it, without where. `health` is what a piece lifted or
 * replaced had left: laid back, it is as worn as it was. A piece without it is laid new.
 */
export type PieceSpec = Pick<TrackPiece, 'kind' | 'rot' | 'cls' | 'cls2' | 'form'> & {
  health?: number;
  /** `PieceWear.salvage`, of a piece an upgrade or a downgrade left with less than its price */
  salvage?: number;
  /** `TrackPiece.eased`: the guideway was built under */
  eased?: true;
};

/** A station's level and the upgrade under way. */
interface StationLevel {
  level: number;
  work: Work | null;
}
/** A works' level and the upgrade under way. */
interface WorksLevel {
  level: number | undefined;
  work: Work | undefined;
}

/** A contract that hung on a station when it left, and what it was then. */
interface HeldContract {
  contract: Contract;
  status: 'offer' | 'active';
}

/** A piece laid, replaced, lifted or moved to another line; `tiles` are all it covers. */
interface TrackOp {
  op: 'track';
  x: number;
  y: number;
  tiles: Tile[];
  was: PieceSpec | null;
  now: PieceSpec | null;
  /** which way an Upgrade or Downgrade moved it */
  reclass?: ReclassDir;
  /** a switch that gives up part of its block to the piece laid (`BuildLog.track`) */
  aside?: boolean;
}
/**
 * A station's, decor's or works' `built` says which way the action went. What leaves the world
 * keeps here what leaving takes from it, in whichever direction it leaves.
 */
interface StationOp {
  op: 'station';
  station: Station;
  built: boolean;
  /** its place in the builder's list */
  index: number;
  work: Work | null;
  /** built as a construction site needing this: a redo puts a new site back (`BuildLog.sited`) */
  site?: Cost;
  /** the town of a Townhouse, and its place in the registry's list */
  town: { town: Town; index: number } | null;
  contracts: HeldContract[];
}
interface DecorOp {
  op: 'decor';
  decor: Decor;
  built: boolean;
  /** what the house registry held for it */
  house: House | null;
  /** built as a construction site needing this (see `StationOp.site`) */
  site?: Cost;
}
interface BuildingOp {
  op: 'building';
  building: Building;
  built: boolean;
  work: Work | undefined;
  /** built as a construction site needing this (see `StationOp.site`) */
  site?: Cost;
}

export type BuildOp =
  | TrackOp
  | StationOp
  | DecorOp
  | BuildingOp
  | { op: 'supply'; x: number; y: number; was: SupplyKind | null; now: SupplyKind | null }
  /** a raise or a lower, and the money it cost: money is not among the goods a step counts */
  | { op: 'ground'; changes: readonly GroundChange[]; money: number }
  /** a dig, the ground it raised and the money it cost */
  | { op: 'dig'; work: DigWork; changes: readonly GroundChange[]; money: number }
  /** a back-fill; `money` is what it cost, so a refund stands below zero */
  | { op: 'fill'; tile: FilledTile; money: number }
  /** a stretch below, built or taken up whole */
  | { op: 'bore'; bore: Bore; built: boolean }
  /** `spur`: a road the game laid to a door by itself */
  | { op: 'road'; x: number; y: number; laid: boolean; spur: boolean }
  | { op: 'stationLevel'; station: Station; was: StationLevel; now: StationLevel }
  | { op: 'worksLevel'; building: Building; was: WorksLevel; now: WorksLevel }
  | { op: 'deck'; building: Building; was: number | undefined; now: number | undefined }
  | { op: 'name'; station: Station; was: string; now: string; shown: string };

/** Residents a house gained or lost in an action (`HouseRegistry.industryPlaced`). */
interface PeopleMove {
  x: number;
  y: number;
  n: number;
}

/**
 * What stands on a tile, in the terms an undo cares about: the track, road, wire, station, works
 * and decor there, and the ground under it, the levels of the tile and its four sides, as a piece
 * stands back with no rule asked and only the ground it left is sure to carry it, and whether the
 * tile is dug or cut. A station's level, a signal's turn or a switch's form are not in it: they
 * change without anything new having been built.
 */
function tileState(b: Builder, x: number, y: number): string {
  const p = b.track.get(x, y);
  // below there is the line alone: what stands over it does not hold it
  if (isBelow(y)) return p ? `${p.kind} ${p.rot} ${p.cls}` : '';
  return [
    [
      levelAt(b.map, x, y),
      levelAt(b.map, x + 1, y),
      levelAt(b.map, x - 1, y),
      levelAt(b.map, x, y + 1),
      levelAt(b.map, x, y - 1),
    ].join(' '),
    p ? `${p.kind} ${p.rot} ${p.cls} ${p.cls2 ?? ''} ${p.unit?.ax ?? ''} ${p.unit?.ay ?? ''}` : '',
    b.roads.has(x, y) ? 'road' : '',
    b.catenary?.supplyAt(x, y) ?? '',
    b.stationAt(x, y)?.id ?? '',
    b.buildingAt(x, y)?.id ?? '',
    b.decorAt(x, y)?.id ?? '',
    b.underground.isDug(x, y) ? 'dug' : b.underground.isCut(x, y) ? 'cut' : '',
  ].join('|');
}

function pieceSpec(p: PieceSpec): PieceSpec {
  const { kind, rot, cls, cls2, form, salvage, eased } = p;
  return {
    kind,
    rot,
    cls,
    cls2,
    form,
    ...(salvage !== undefined && { salvage }),
    ...(eased && { eased }),
  };
}
function pieceAt(track: TrackGraph, x: number, y: number): PieceSpec | null {
  const p = track.get(x, y);
  if (!p) return null;
  const { health, salvage } = p.wear;
  return { ...pieceSpec(p), health, ...(salvage !== undefined && { salvage }) };
}
const stationLevelOf = (s: Station): StationLevel => ({ level: s.level, work: s.work });
/** The level a station or works has, or is on its way to. */
const reaches = (x: { level?: number; work?: Work | null }) => x.work?.to ?? x.level ?? 1;
const worksLevelOf = (b: Building): WorksLevel => ({ level: b.level, work: b.work });

/** Every tile a stretch below stands on, on both levels. */
function boreTiles(bore: Bore): Tile[] {
  const n = bore.path.length;
  return boreColumns(bore).flatMap((tiles, i) =>
    onRampOf(i, n) ? tiles : tiles.map((t) => ({ x: t.x, y: t.y + BELOW })),
  );
}

/** The money an operation cost: only those that move ground or dig carry any. */
function moneyOf(op: BuildOp): number {
  return op.op === 'ground' || op.op === 'dig' || op.op === 'fill' ? op.money : 0;
}
/** The operation wrote ground levels. */
function movesGround(op: BuildOp): boolean {
  return op.op === 'ground' || (op.op === 'dig' && op.changes.length > 0);
}

/** What moved in each store between two looks at them: a good left alone differs by nothing. */
function goodsMoved(before: Holdings, after: Holdings): GoodsMove[] {
  const out: GoodsMove[] = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(key);
    const now = after.get(key);
    for (const id of new Set([...(was?.keys() ?? []), ...(now?.keys() ?? [])])) {
      const n = (now?.get(id) ?? 0) - (was?.get(id) ?? 0);
      if (n) out.push({ key, id, n });
    }
  }
  return out;
}

/** What an action does, told by the builder before it does it. */
export class BuildLog {
  private readonly ops: BuildOp[] = [];
  /** each tile the action touches, as it stood before the first touch */
  private readonly before = new Map<number, string>();
  /** the map's props on those tiles then: laying track takes them off the map for good */
  private readonly props = new Map<number, PropInstance[] | undefined>();
  private readonly goods: Holdings;
  private readonly people = new Map<House, number>();

  constructor(private readonly w: BuildWorld) {
    this.goods = w.builder.stores.holdings();
    for (const h of w.houses.houses.values()) this.people.set(h, h.residents);
  }

  private touch(tiles: readonly Tile[]) {
    const b = this.w.builder;
    for (const t of tiles) {
      const k = t.y * b.map.w + t.x;
      if (this.before.has(k)) continue;
      this.before.set(k, tileState(b, t.x, t.y));
      // the line below takes nothing off the map
      if (!isBelow(t.y))
        this.props.set(
          k,
          b.map.props.get(k)?.map((p) => ({ ...p })),
        );
    }
  }

  /**
   * The piece anchored at (x, y) is replaced by `now`, or lifted (null). `aside`: it only makes room
   * for the piece the player lays, which the step is named after.
   */
  track(x: number, y: number, now: PieceSpec | null, reclass?: ReclassDir, aside?: boolean) {
    const { track } = this.w.builder;
    const was = pieceAt(track, x, y);
    const tiles = now
      ? footprintOf(x, y, now.kind, now.rot, now.cls, now.form)
      : track.unitTiles(x, y);
    this.touch(tiles);
    const op: TrackOp = { op: 'track', x, y, tiles, was, now: now && pieceSpec(now), reclass };
    // it stays as worn as it was
    if (aside) Object.assign(op, { aside }, op.now && { now: { ...op.now, health: now!.health } });
    this.ops.push(op);
  }
  supply(x: number, y: number, now: SupplyKind | null) {
    this.touch([{ x, y }]);
    const was = this.w.builder.catenary?.supplyAt(x, y) ?? null;
    this.ops.push({ op: 'supply', x, y, was, now });
  }
  ground(changes: readonly GroundChange[], money: number) {
    this.touch(changes);
    this.ops.push({ op: 'ground', changes, money });
  }
  dig(work: DigWork, changes: readonly GroundChange[], money: number) {
    this.touch([...work.dig, ...work.cut, ...changes]);
    this.ops.push({ op: 'dig', work, changes, money });
  }
  fill(tile: FilledTile, money: number) {
    this.touch([tile]);
    this.ops.push({ op: 'fill', tile, money });
  }
  bore(bore: Bore, built: boolean) {
    this.touch(boreTiles(bore));
    this.ops.push({ op: 'bore', bore, built });
  }
  road(x: number, y: number, laid: boolean, spur = false) {
    this.touch([{ x, y }]);
    this.ops.push({ op: 'road', x, y, laid, spur });
  }
  station(s: Station, built: boolean) {
    this.touch(s.footprint());
    const op: StationOp = {
      op: 'station',
      station: s,
      built,
      index: this.w.builder.stations.length,
      work: null,
      town: null,
      contracts: [],
    };
    if (!built) keepStation(this.w, op);
    this.ops.push(op);
  }
  decor(d: Decor, built: boolean) {
    this.touch([d]);
    const op: DecorOp = { op: 'decor', decor: d, built, house: null };
    if (!built) keepHouse(this.w, op);
    this.ops.push(op);
  }
  building(b: Building, built: boolean) {
    this.touch(buildingFootprint(b.id, b.x, b.y, b.rot ?? 0));
    this.ops.push({ op: 'building', building: b, built, work: built ? undefined : b.work });
  }
  /**
   * What the thing just placed was placed as: a construction site needing `need`. A redo puts a
   * new site back, nothing delivered, as the undo gave back all that had been.
   */
  sited(need: Cost) {
    for (let i = this.ops.length - 1; i >= 0; i--) {
      const op = this.ops[i];
      if ((op.op === 'station' || op.op === 'decor' || op.op === 'building') && op.built) {
        op.site = need;
        return;
      }
    }
  }
  /** Before a station's level or upgrade changes. */
  stationLevel(s: Station) {
    this.touch(s.footprint());
    const was = stationLevelOf(s);
    this.ops.push({ op: 'stationLevel', station: s, was, now: was });
  }
  /** Before a works' level or upgrade changes. */
  deck(b: Building) {
    this.ops.push({ op: 'deck', building: b, was: b.deck, now: b.deck });
  }
  worksLevel(b: Building) {
    this.touch(buildingFootprint(b.id, b.x, b.y, b.rot ?? 0));
    const was = worksLevelOf(b);
    this.ops.push({ op: 'worksLevel', building: b, was, now: was });
  }
  /** Before a station takes the name `now`. */
  name(s: Station, now: string) {
    if (s.storedName === now) return;
    this.touch(s.footprint());
    this.ops.push({ op: 'name', station: s, was: s.storedName, now, shown: s.name });
  }

  /** The action is over: the step it makes, or null when it did nothing. */
  close(stroke?: number): BuildStep | null {
    if (!this.ops.length) return null;
    const b = this.w.builder;
    const after = new Map<number, string>();
    for (const k of this.before.keys())
      after.set(k, tileState(b, k % b.map.w, Math.floor(k / b.map.w)));
    for (const op of this.ops) {
      if (op.op === 'stationLevel') op.now = stationLevelOf(op.station);
      else if (op.op === 'worksLevel') op.now = worksLevelOf(op.building);
      else if (op.op === 'deck') op.now = op.building.deck;
    }
    const people: PeopleMove[] = [];
    for (const [h, was] of this.people)
      if (h.residents !== was) people.push({ x: h.x, y: h.y, n: h.residents - was });
    const goods = goodsMoved(this.goods, b.stores.holdings());
    return new BuildStep(this.w, this.ops, this.before, after, this.props, goods, people, stroke);
  }
}

/** A station is leaving: what leaving takes from it. */
function keepStation(w: BuildWorld, op: StationOp) {
  const s = op.station;
  const town = w.towns.byStation(s.id);
  op.index = w.builder.stations.indexOf(s);
  op.work = s.work;
  op.town = town ? { town, index: w.towns.towns.indexOf(town) } : null;
  op.contracts = [];
  for (const contract of w.contracts.contracts) {
    const { status, originId, destId } = contract;
    if ((status === 'offer' || status === 'active') && (originId === s.id || destId === s.id))
      op.contracts.push({ contract, status });
  }
}
/** Decor is leaving: a copy of its house, as the registry takes the work off the house itself. */
function keepHouse(w: BuildWorld, op: DecorOp) {
  const h = w.houses.at(op.decor.x, op.decor.y);
  op.house = h ? { ...h } : null;
}

/** An upgrade's work as a redo starts it: a site is a new one, nothing delivered. */
function renewed<T extends Work | null | undefined>(work: T): T {
  return (work?.site ? startSite(work.to, work.site.need) : work) as T;
}

/** One action of the player, back or forward. */
export class BuildStep implements HistoryStep {
  constructor(
    private readonly w: BuildWorld,
    private readonly ops: BuildOp[],
    /** the tiles it touches as they stood before it, and as it left them */
    private readonly before: Map<number, string>,
    private readonly after: Map<number, string>,
    /** the map's props on those tiles before it */
    private readonly props: Map<number, PropInstance[] | undefined>,
    private goods: GoodsMove[],
    private readonly people: PeopleMove[],
    /** what an action over many frames goes by (`Commands.act`) */
    private readonly stroke?: number,
  ) {}

  get label() {
    return stepLabel(this.ops);
  }
  undo() {
    return this.run(false);
  }
  redo() {
    return this.run(true);
  }

  absorb(next: HistoryStep) {
    if (!(next instanceof BuildStep)) return false;
    if (this.stroke === undefined || next.stroke !== this.stroke) return false;
    this.ops.push(...next.ops);
    for (const [k, v] of next.before) if (!this.before.has(k)) this.before.set(k, v);
    for (const [k, v] of next.after) this.after.set(k, v);
    // ground that moved has moved under the sides of the tiles before it too
    if (next.ops.some(movesGround)) {
      const b = this.w.builder;
      for (const k of this.after.keys())
        this.after.set(k, tileState(b, k % b.map.w, Math.floor(k / b.map.w)));
    }
    for (const [k, v] of next.props) if (!this.props.has(k)) this.props.set(k, v);
    this.people.push(...next.people);
    const sum = new Map(this.goods.map((m) => [`${m.key} ${m.id}`, { ...m }]));
    for (const m of next.goods) {
      const have = sum.get(`${m.key} ${m.id}`);
      if (have) have.n += m.n;
      else sum.set(`${m.key} ${m.id}`, { ...m });
    }
    this.goods = [...sum.values()];
    return true;
  }

  /**
   * Check first, change after. Goods leave a store while the world still has it and arrive once the
   * world is back to where that store exists: a Townhouse's undo takes from a town store that goes
   * with it and gives to a warehouse's that comes back with its going.
   */
  private run(forward: boolean): CommandResult {
    const moves = this.goods.map((m) => ({ ...m, n: forward ? m.n : -m.n }));
    const takes = moves.filter((m) => m.n < 0).map((m) => ({ ...m, n: -m.n }));
    const why = this.refusal(forward, takes);
    if (why) return { ok: false, message: why };
    const { builder, houses, contracts, contractJobs } = this.w;
    for (const m of takes) builder.stores.withdraw(m.key, m.id, m.n);
    for (const op of forward ? this.ops : [...this.ops].reverse()) this.apply(op, forward);
    for (const m of moves) if (m.n > 0) builder.stores.deposit(m.key, m.id, m.n);
    for (const p of this.people) {
      const h = houses.at(p.x, p.y);
      if (!h) continue;
      // what really moves: a house has grown or emptied since, and the way back is that much
      p.n = Math.min(p.n, forward ? Math.max(0, houses.capacity(h) - h.residents) : h.residents);
      h.residents += forward ? p.n : -p.n;
    }
    if (!forward) this.putPropsBack();
    // a tile a later frame of a drag first touched noted its sides with the earlier frames' ground
    // moved; the way forward starts from the ground as the undo left it
    if (!forward && this.ops.some(movesGround))
      for (const k of this.before.keys())
        this.before.set(k, tileState(builder, k % builder.map.w, Math.floor(k / builder.map.w)));
    for (const { held } of this.lapsed(forward)) {
      contracts.revive(held.contract, held.status);
      if (held.status === 'active') contractJobs.assign(held.contract);
    }
    return { ok: true };
  }

  /** The trees and deposits the action took off its tiles, which a redo takes off again. */
  private putPropsBack() {
    const { builder: b } = this.w;
    for (const [k, list] of this.props) {
      if (list)
        b.map.props.set(
          k,
          list.map((p) => ({ ...p })),
        );
      else b.map.props.delete(k);
      b.onPropsBack?.(k % b.map.w, Math.floor(k / b.map.w));
    }
  }

  /**
   * The contracts the stations coming back in this direction lapsed by leaving, that can take up
   * again: their deadline is ahead and both their ends stand once this step has run.
   */
  private lapsed(forward: boolean) {
    const { builder: b, clock } = this.w;
    const back = this.ops
      .filter((op): op is StationOp => op.op === 'station')
      .filter((op) => op.built === forward);
    const at = (id: number) =>
      back.find((op) => op.station.id === id)?.station ?? b.stationById(id);
    const out: { held: HeldContract; origin: Station; dest: Station }[] = [];
    for (const op of back)
      for (const held of op.contracts) {
        const origin = at(held.contract.originId);
        const dest = at(held.contract.destId);
        const waiting = held.contract.status === 'expired' && clock.time < held.contract.expires;
        if (waiting && origin && dest) out.push({ held, origin, dest });
      }
    return out;
  }

  /** Why this step cannot go now, or null when it can. Changes nothing. */
  private refusal(forward: boolean, takes: readonly GoodsMove[]): string | null {
    const { builder: b, fleet, contractJobs } = this.w;
    for (const [k, state] of forward ? this.before : this.after)
      if (tileState(b, k % b.map.w, Math.floor(k / b.map.w)) !== state)
        return STR.history.builtOver;
    // what stands beside moved ground is not on the step's own tiles; a house a town grew may be
    for (const op of this.ops)
      if (op.op === 'ground' || op.op === 'dig')
        for (const c of op.changes)
          if (!c.held && b.holdsLevel(c.x, c.y)) return STR.history.builtOver;
    // a level raised again since (the town council does) is not this step's to take back
    for (const op of this.ops) {
      if (op.op !== 'stationLevel' && op.op !== 'worksLevel') continue;
      const now = op.op === 'stationLevel' ? op.station : op.building;
      if (reaches(now) > reaches(forward ? op.was : op.now)) return STR.history.builtOver;
    }
    const rails: Tile[] = [];
    for (const op of this.ops) {
      if (op.op === 'track' && (forward ? op.was : op.now)) rails.push(...op.tiles);
      if (op.op === 'bore' && op.built !== forward) rails.push(...boreTiles(op.bore));
      if (op.op !== 'station' || op.built === forward) continue;
      // a train at its platform stands in the way; a stop or a job on a route does not
      const at = fleet.trainAt(op.station);
      if (at) return STR.history.trainAt(at.name, op.station.name);
      rails.push(...op.station.footprint());
    }
    const train = fleet.trainOn(rails);
    if (train) return STR.history.trainOn(train.name);
    const short = b.stores.shortOf(takes);
    if (short) return STR.history.short(b.stores.label(short.store), fmtCostRich(short.missing));
    let money = 0;
    for (const op of this.ops) money += forward ? moneyOf(op) : -moneyOf(op);
    if (money > 0 && !b.economy.canAfford(money)) return STR.build.funds;
    // a contract that had a train comes back with one: not as work nobody will do, and a fine
    for (const { held, origin, dest } of this.lapsed(forward)) {
      const c = held.contract;
      if (held.status === 'active' && c.trainId !== null && !contractJobs.canWork(c, origin, dest))
        return STR.history.contractNoTrain(contractTitle(c.name));
    }
    return null;
  }

  /** Pay what an operation cost, or take it back: what comes back was never earned. */
  private settle(money: number, forward: boolean) {
    const { economy } = this.w.builder,
      paid = forward ? money : -money;
    if (paid > 0) economy.spend(paid);
    else economy.refund(-paid);
  }

  private apply(op: BuildOp, forward: boolean) {
    const { builder: b, towns, houses } = this.w;
    switch (op.op) {
      case 'track':
        b.setTrack(op.x, op.y, forward ? op.now : op.was);
        break;
      case 'supply':
        b.setSupply(op.x, op.y, forward ? op.now : op.was);
        break;
      case 'ground':
        this.settle(op.money, forward);
        b.setGround(op.changes, forward);
        break;
      case 'dig':
        this.settle(op.money, forward);
        b.setDug(op.work, op.changes, forward);
        break;
      case 'fill':
        this.settle(op.money, forward);
        b.setFilled(op.tile, forward);
        break;
      case 'bore':
        if (op.built === forward) b.standBore(op.bore);
        else b.dropBore(op.bore);
        break;
      case 'road':
        b.setRoad(op.x, op.y, op.laid === forward);
        break;
      case 'station':
        if (op.built === forward) {
          // a placed site comes back as a new one: what it had was given back by the undo
          op.station.work = op.built && op.site ? startSite(1, op.site) : op.work;
          if (op.town) towns.restore(op.town.town, op.town.index);
          // a station that left stands with its warning; one built anew has none, as placing it
          b.standStation(op.station, op.index, !op.built);
        } else {
          keepStation(this.w, op);
          // an undone placement gives back what its site had been delivered
          if (op.built) b.dropSite(op.work, op.station.x, op.station.y);
          b.dropStation(op.station);
        }
        break;
      case 'decor':
        if (op.built === forward) {
          if (op.built && op.site) {
            // the house is raised anew with a new site, not as it had grown
            b.standDecor(op.decor);
            houses.setWork(op.decor.x, op.decor.y, startSite(1, op.site));
            break;
          }
          if (op.house) houses.restore({ ...op.house });
          b.standDecor(op.decor);
        } else {
          keepHouse(this.w, op);
          if (op.built) b.dropSite(op.house?.work, op.decor.x, op.decor.y);
          b.dropDecor(op.decor);
        }
        break;
      case 'building':
        if (op.built === forward) {
          if (op.built && op.site) op.building.work = startSite(1, op.site);
          else if (op.work) op.building.work = op.work;
          b.standBuilding(op.building);
        } else {
          op.work = op.building.work;
          if (op.built) b.dropSite(op.work, op.building.x, op.building.y);
          b.dropBuilding(op.building);
        }
        break;
      case 'stationLevel': {
        // what stands now, a work finished since or not, is what the way back comes to
        const to = forward ? op.now : op.was;
        if (forward) op.was = stationLevelOf(op.station);
        else op.now = stationLevelOf(op.station);
        // an upgrade's site given up gives back what it was delivered
        b.dropSite(op.station.work, op.station.x, op.station.y);
        b.setStationLevel(op.station, to.level, forward ? renewed(to.work) : to.work);
        break;
      }
      case 'worksLevel': {
        const to = forward ? op.now : op.was;
        if (forward) op.was = worksLevelOf(op.building);
        else op.now = worksLevelOf(op.building);
        b.dropSite(op.building.work, op.building.x, op.building.y);
        b.setWorksLevel(op.building, to.level, forward ? renewed(to.work) : to.work);
        break;
      }
      case 'deck':
        b.setDeck(op.building, forward ? op.now : op.was);
        break;
      case 'name':
        op.station.name = forward ? op.now : op.was;
        break;
    }
  }
}

const lineName = (cls: TrackClass) => STR.toolbar.trackClass[cls] ?? cls;

/** The lines a piece moved to: one for a straight, up to two for a crossing. */
function linesReached(op: TrackOp): TrackClass[] {
  const { was, now } = op;
  if (!was || !now) return [];
  const out = now.cls !== was.cls ? [now.cls] : [];
  if (now.cls2 && now.cls2 !== (was.cls2 ?? was.cls)) out.push(now.cls2);
  return out;
}

/** What a stretch of track work is called: its tiles and line, or plain words for several lines. */
function trackLabel(ops: TrackOp[]): string {
  const H = STR.history;
  const n = ops.reduce((sum, op) => sum + op.tiles.length, 0);
  const dir = ops.find((op) => op.reclass)?.reclass;
  if (dir) {
    const lines = new Set(ops.flatMap(linesReached));
    const [line] = lines;
    if (lines.size !== 1) return dir === 'up' ? H.upgradedTrack : H.downgradedTrack;
    return dir === 'up' ? H.upgradedTiles(n, lineName(line)) : H.downgradedTiles(n, lineName(line));
  }
  const lifted = ops.every((op) => !op.now);
  const pieces = ops.flatMap((op) => (lifted ? op.was : op.now) ?? []);
  // a crossing has two lines: a run through one is named after the plain pieces around it
  const plain = pieces.filter((p) => p.kind !== 'crossing');
  const lines = new Set((plain.length ? plain : pieces).map((p) => p.cls));
  const [line] = lines;
  if (lines.size !== 1) return lifted ? H.demolished(H.track) : H.built(H.track);
  return lifted ? H.demolishedTiles(n, lineName(line)) : H.builtTiles(n, lineName(line));
}

/** What a step is called, in the words of its tooltip and toasts. */
export function stepLabel(ops: readonly BuildOp[]): string {
  const H = STR.history;
  const tracks = ops.filter((op): op is TrackOp => op.op === 'track' && !op.aside);
  if (tracks.length) return trackLabel(tracks);
  const main = ops.filter((op) => op.op !== 'road' || !op.spur);
  const first = main.find((op) => op.op === 'bore') ?? main[0] ?? ops[0];
  const done = (built: boolean, what: string) => (built ? H.built(what) : H.demolished(what));
  switch (first.op) {
    case 'station':
      return done(first.built, first.built ? first.station.def.name : first.station.name);
    case 'decor':
      return done(first.built, decorDef(first.decor.id).name);
    case 'building':
      return done(first.built, buildingDef(first.building.id).name);
    case 'supply': {
      const n = main.filter((op) => op.op === 'supply').length;
      const kind = STR.toolbar.supply[first.now ?? first.was ?? ''];
      return first.now ? H.builtTiles(n, kind) : H.demolishedTiles(n, kind);
    }
    case 'road': {
      // the spurs a stroke brought are tiles of road it built
      const n = ops.filter((op) => op.op === 'road').length;
      return first.laid ? H.builtTiles(n, H.road) : H.demolishedTiles(n, H.road);
    }
    case 'bore': {
      const n = boreTiles(first.bore).length,
        name = (first.bore.way === 'over' ? H.bridgeOf : H.tunnelOf)(lineName(first.bore.cls));
      return first.built ? H.builtTiles(n, name) : H.demolishedTiles(n, name);
    }
    case 'stationLevel': {
      const { was, now } = first;
      return now.level < was.level
        ? H.downgradedTo(first.station.name, now.level)
        : H.upgradedTo(first.station.name, was.level + 1);
    }
    case 'worksLevel':
      return H.upgradedTo(
        buildingDef(first.building.id).name,
        buildingLevel({ ...first.building, level: first.was.level }) + 1,
      );
    case 'deck':
      return (first.now ?? -1) < (first.was ?? -1)
        ? H.lowered(buildingDef(first.building.id).name)
        : H.raised(buildingDef(first.building.id).name);
    case 'name':
      return H.renamed(first.shown, first.now);
    case 'ground':
      return H.groundMoved;
    case 'dig':
      return H.tunnelDug;
    case 'fill':
      return H.tunnelFilled;
    default:
      return H.built(H.track);
  }
}
