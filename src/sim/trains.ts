import { type Vec2, Dir, DIR_DX, DIR_DY, opposite, DIRS } from '../engine/iso';
import { passingOver } from '../world/overpass';
import type { TrackGraph, TrackPiece } from '../world/track';
import { curveFactor } from '../world/trackGeom';
import { findPath, walkBack, type PathSegment, type PathStart } from '../world/pathfinding';
import { lineSpeedCap, approachCap } from './lineSpeed';
import type { MaintenanceBoard, MaintJob } from './maintenance';
import { MEND, mendRate } from './mendSkills';
import {
  consistAccess,
  consistGauge,
  lineToll,
  pieceClassFor,
  trainClassOf,
  type ConsistAccess,
} from './compat';
import { drawsWire, isAtomic, ROD } from './atomic';
import { collectorCeiling, type SupplyKind } from './catenary';
import { tubeLive } from './tube';
import { BRIDGE_SLOW_FACTOR, slowsOnBridge } from './bridges';
import type { Signals } from './signals';
import { Terrain, terrainAt, type GameMap } from '../world/tiles';
import { isBelow, isOff, levelOf, surfaceY } from '../world/below';
import { locoDef, wagonDef, levelMul, type LocoDef, type WagonDef } from '../gacha/items';
import type { LocoType, MendSkill, TrainClass } from '../data/content';
import type { ResourceStore, StoreRegistry } from './stores';
import type { Builder } from './build';
import type { Station } from './stations';
import { cargoDef, cargoClass, cargoName } from './cargo';
import { content } from '../data/content';
import { DEFAULT_RULES, rules, daySeconds, weekSeconds, tankCap, withTankCaps } from './rules';
import { stateOf } from './wear';
import { findRefugePath, stateKey, statesReaching } from './recovery';
import { ENGLISH } from '../strings';
import {
  poseConsist,
  consistCentres,
  turnedSpec,
  vehicleSpec,
  consistLength,
  facingOf,
  type VehiclePose,
  type VehicleSpec,
  type BodyFields,
} from './body';
import { dieselFuelId, sandPerTile } from './supply';
import { CLIMB_SPEED } from '../world/railProfile';
import { climbSpeedFactor, hasResearch, researchMul } from './researchEffects';
import { savedTrainColour } from './trainColours';

const trackData = content.track;
import { sfx } from '../engine/audio';
import { tractionOf, type HornMode, type SfxOpts } from '../engine/soundMath';
import { hypot2 } from './hypot';

export type TrainState =
  | 'moving'
  | 'loading'
  | 'waiting'
  | 'idle'
  | 'yielding'
  | 'repairing'
  | 'noRoute'
  | 'stranded'
  | 'noFuel'
  | 'noPower'
  | 'overweight';

/**
 * How a unit works in the consist. The first unit leads; a unit of the leader's control class
 * runs in multiple (full effort); anything else, and every steam engine, is double-headed (the
 * summed effort is derated); a standby unit rides along dead until the pulling units lose their
 * power, then takes over until they recover.
 */
export type LocoMode = 'leading' | 'multiple' | 'doubleHeaded' | 'standby';
export interface LocoSlot {
  uid: number;
  def: LocoDef;
  level: number;
  /** as set by the player (or the default rule) */
  mode: LocoMode;
  /** runtime: pulling right now. A unit without usable power drops out; a standby unit steps in. */
  engaged: boolean;
  /** fitted with in-cab signalling equipment (the model may carry it by itself) */
  inCab?: boolean;
}
/** A slot as handed to the constructor: mode and engagement are filled in by the rule. */
export type LocoSlotInit = Omit<LocoSlot, 'mode' | 'engaged'> &
  Partial<Pick<LocoSlot, 'mode' | 'engaged'>>;
/** Default mode of a unit by its position and control class. */
export function defaultLocoMode(i: number, def: LocoDef, leader: LocoDef): LocoMode {
  if (i === 0) return 'leading';
  const cc = def.controlClass;
  return cc && cc === leader.controlClass ? 'multiple' : 'doubleHeaded';
}
/** Which locomotive type a refuelling cart serves. */
export function serviceLocoType(service: 'coal' | 'fuel' | 'battery'): LocoType {
  return service === 'coal' ? 'steam' : service === 'fuel' ? 'diesel' : 'electric';
}
const PHYS = content.track.physics;
export interface ConsistPhysics {
  /** effort of the pulling units, derated when any of them works double-headed */
  effort: number;
  /** every vehicle plus cargo, tonnes */
  mass: number;
  /** tiles/s² the effort gives the mass, clamped; 0 when nothing pulls */
  acceleration: number;
  /** tiles/s: the slowest vehicle of the consist */
  vMax: number;
  /** tonnes the units on duty (not standby, or a standby that has stepped in) may haul: a hard cap */
  haul: number;
  /** a pulling unit works double-headed */
  doubleHeaded: boolean;
  /** units pulling */
  engaged: number;
}
/**
 * Consist physics from the vehicles alone, so the depot can show a train before it exists.
 * Effort is the haul rating times a data constant; acceleration is effort over mass; the top
 * speed is the slowest vehicle's. A slower engine therefore caps the speed and adds effort.
 */
export function consistPhysics(
  locos: readonly { def: LocoDef; level: number; mode: LocoMode; engaged: boolean }[],
  wagons: readonly { def: WagonDef; level: number; cargo: string | null; amount: number }[],
): ConsistPhysics {
  return consistPhysicsInto(
    {
      effort: 0,
      mass: 0,
      acceleration: 0,
      vMax: 0,
      haul: 0,
      doubleHeaded: false,
      engaged: 0,
    },
    locos,
    wagons,
  );
}
/** `consistPhysics`, written into `out` (which is returned). */
function consistPhysicsInto(
  out: ConsistPhysics,
  locos: readonly { def: LocoDef; level: number; mode: LocoMode; engaged: boolean }[],
  wagons: readonly { def: WagonDef; level: number; cargo: string | null; amount: number }[],
): ConsistPhysics {
  const leader = locos[0]?.def;
  let effort = 0;
  let haul = 0;
  let mass = 0;
  let vMax = Infinity;
  let doubleHeaded = false;
  let engaged = 0;
  for (let i = 0; i < locos.length; i++) {
    const l = locos[i];
    mass += l.def.weight;
    vMax = Math.min(vMax, l.def.speed * levelMul(l.level));
    const rating = l.def.power * levelMul(l.level);
    if (l.mode !== 'standby' || l.engaged) haul += rating;
    if (!l.engaged) continue;
    engaged++;
    effort += rating * PHYS.effortPerTonne;
    // a unit set to multiple whose class no longer matches the leader's works double-headed
    const cc = l.def.controlClass;
    if (i > 0 && (l.mode === 'doubleHeaded' || !(cc && leader && cc === leader.controlClass)))
      doubleHeaded = true;
  }
  // Common Control (research): double-heading loses no effort
  if (doubleHeaded && !hasResearch('multiple_control')) effort *= PHYS.doubleHeadEfficiency;
  for (const w of wagons) {
    mass += w.def.weight + (w.cargo ? w.amount * cargoDef(w.cargo).weight : 0);
    vMax = Math.min(vMax, w.def.vmax ?? PHYS.wagonVmax);
  }
  const ceiling = leader?.accel ?? PHYS.maxAccel;
  const acceleration =
    effort > 0 ? Math.min(ceiling, Math.max(0.05, effort / Math.max(1, mass))) : 0;
  out.effort = effort;
  out.mass = mass;
  out.acceleration = acceleration;
  out.vMax = (vMax === Infinity ? 0 : vMax) * rules.trainSpeedMul;
  out.haul = haul;
  out.doubleHeaded = doubleHeaded;
  out.engaged = engaged;
  return out;
}
/** What the getters below read one number of at once, many times a tick; never handed out. */
const PHYSICS_NOW = consistPhysics([], []);
/**
 * Static: `schedule` follows the player's stop list to the letter. Dynamic: `freight` heads for
 * the fullest producer or warehouse and hauls its goods on (producer goods into the nearest
 * warehouse or a depot, warehouse goods into a depot), `transport` carries passengers between
 * town stations, `contract` works the contracts handed to it; all three pick their stops on the
 * fly. `maintenance` looks after the track and needs a maintenance wagon; it is not among
 * `DYNAMIC_MODES`, since only a consist with the wagon is offered it (`dispatchModes`).
 */
export type RouteMode = 'schedule' | 'freight' | 'transport' | 'contract' | 'maintenance';
export const DYNAMIC_MODES: RouteMode[] = ['freight', 'transport', 'contract'];
/** What a train does at one stop of its looped schedule. */
export interface StopPlan {
  stationId: number;
  load: 'auto' | 'none';
  /** auto: only at a warehouse or where a contract / passengers want it */
  unload: 'auto' | 'all' | 'none';
  waitFull: boolean;
  refuel: boolean;
  depart: 'auto' | 'forward' | 'reverse';
  /** pass through without stopping */
  pass: boolean;
  /** stay at least this long (game seconds; 0 = only as long as loading takes) */
  minDwell?: number;
  /** leave after this long at the latest (game seconds; 0 = the default limit) */
  maxDwell?: number;
  /**
   * On the train's first round only: leave after this long with what it has, once that is at least
   * one unit (game seconds; 0 or absent = `maxDwell` alone). A train just sent out sets it.
   */
  firstDwell?: number;
}
/**
 * The store a train fills its tanks from at a station: its dock (a depot's or a warehouse's own, a
 * Townhouse's and a warehouse's in a town the town's) and what that draws on
 * (`StoreRegistry.drawsFrom`); at another station that refuels, its trackside supplier within
 * `rules.fuelReach` (`StoreRegistry.fuelSupplierFor`), or while the mode has a global stock that
 * stock, in any place, and what that draws on; none at any other.
 */
export function stationStore(stores: StoreRegistry, st: Station): ResourceStore | null {
  const dock = stores.dockOf(st);
  if (dock) return stores.drawsFrom(dock);
  return st.refuelsFuel || st.refuelsWater
    ? stores.drawsFrom(stores.fuelSupplierFor(st.x, st.y))
    : null;
}

/** What a train owes as its save holds it: optional, as a file written before has none. */
function owedJSON(owed: { food: number; sand: number }): {
  owed?: { food: number; sand: number };
} {
  return { owed: { ...owed } };
}
/** A maintenance train's jobs, waiting place and repair debt in its save: only when it has them. */
function maintJSON(
  maint: MaintJob | null,
  heldJob: MaintJob | null,
  parkAt: { x: number; y: number } | null,
  repairOwed: Record<string, number>,
): {
  maint?: MaintJob;
  heldJob?: MaintJob;
  parkAt?: { x: number; y: number };
  repairOwed?: Record<string, number>;
} {
  return {
    ...(maint && { maint: { ...maint } }),
    ...(heldJob && { heldJob: { ...heldJob } }),
    ...(parkAt && { parkAt: { ...parkAt } }),
    ...(Object.keys(repairOwed).length && { repairOwed: { ...repairOwed } }),
  };
}
/** A maintenance train's job as a file holds it: null unless whole. */
function maintOf(v: MaintJob | undefined): MaintJob | null {
  if (typeof v !== 'object' || v === null) return null;
  const { ax, ay, tier, x, y } = v;
  const tiles = [ax, ay, x, y].every(Number.isInteger);
  return tiles && (tier === 0 || tier === 1 || tier === 2) ? { ax, ay, tier, x, y } : null;
}
/** A waiting place as a file holds it: null unless a whole tile. */
function parkAtOf(v: { x: number; y: number } | undefined): { x: number; y: number } | null {
  if (typeof v !== 'object' || v === null) return null;
  const { x, y } = v;
  return Number.isInteger(x) && Number.isInteger(y) ? { x, y } : null;
}
/** What repairs left owing as a file holds it: the finite amounts above 0. */
function repairOwedOf(v: Record<string, number> | undefined): Record<string, number> {
  const owed = typeof v === 'object' && v !== null ? Object.entries(v) : [];
  return Object.fromEntries(owed.filter(([, n]) => owedOf(n) > 0));
}
/** An amount owed as a file holds it: 0 unless a finite amount above 0. */
const owedOf = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0);

export function defaultStop(stationId: number): StopPlan {
  return {
    stationId,
    load: 'auto',
    unload: 'auto',
    waitFull: true,
    refuel: true,
    depart: 'auto',
    pass: false,
    minDwell: 0,
    maxDwell: 0,
  };
}
/**
 * A contract handed to a train: fetch `cargo` at `originId`, bring it to `destId`. Worked as a
 * plain two-stop job once the current leg is done; the standing program resumes afterwards.
 */
export interface TrainJob {
  contractId: number;
  /** contract name, for the panels */
  name: string;
  originId: number;
  destId: number;
  cargo: string;
}
/** The two stops of a job: wait for a load at the origin, take nothing on at the destination. */
export function jobStop(stationId: number, phase: 'origin' | 'dest'): StopPlan {
  return {
    ...defaultStop(stationId),
    load: phase === 'origin' ? 'auto' : 'none',
    waitFull: phase === 'origin',
  };
}
/** Bookkeeping for one loop of the schedule. */
export interface TripStats {
  startedAt: number;
  /** clock time the loop closed (0 while running) */
  endedAt: number;
  distance: number;
  fuel: Record<string, number>;
  loaded: Record<string, number>;
  delivered: Record<string, number>;
  /** fares this train took (the week's income figure projects this, so it stays fares only) */
  income: number;
  /** the payout of a contract its delivery finished (a one-off, never projected) */
  paid: number;
  /** what the goods it set down are worth at their base price (a freight train earns no fare) */
  worth: number;
}
export function newTrip(now: number): TripStats {
  return {
    startedAt: now,
    endedAt: 0,
    distance: 0,
    fuel: {},
    loaded: {},
    delivered: {},
    income: 0,
    paid: 0,
    worth: 0,
  };
}
function bump(rec: Record<string, number>, k: string, v: number) {
  rec[k] = (rec[k] ?? 0) + v;
}

/** One tile of a train's path ahead: the tile, how it is run, and the arc it starts at. */
export interface AheadTile {
  readonly x: number;
  readonly y: number;
  readonly in: Dir;
  readonly out: Dir;
  readonly arc: number;
}
const NO_TILES: readonly AheadTile[] = [];

/** A path's points grouped into runs on one segment (one per tile), with a tile lookup. */
export interface PathTiles {
  /** the points it was built from, and how many there were */
  readonly pts: readonly unknown[];
  readonly n: number;
  /** one entry per run, at the arc of its first point */
  readonly tiles: AheadTile[];
  /** for every point, the index of its run */
  readonly run: Int32Array;
  /** map width `keys` is for (-1 before the first lookup) */
  w: number;
  /** tile key of every run */
  keys: Int32Array;
  /** the key the train on the path holds a tile by (`Train.tileKey`) */
  key: (x: number, y: number, w: number, alongX?: boolean) => number;
}

/** The run each list `pathAhead` built starts at, in the grouping it came from. */
const AHEAD_RUNS = new WeakMap<readonly AheadTile[], { tiles: PathTiles; from: number }>();

/**
 * For a list `Train.pathAhead()` returned whole: the tile keys (`Train.tileKey`) of its path's tiles,
 * `list[i]` standing on `keys[from + i]`, and the grouping they belong to (the same object for as
 * long as the train runs that path). Null for any other list.
 */
export function aheadRun(
  list: readonly AheadTile[],
  w: number,
): { keys: Int32Array; from: number; tiles: PathTiles } | null {
  const run = AHEAD_RUNS.get(list);
  if (!run) return null;
  const tiles = run.tiles;
  if (tiles.w !== w) {
    tiles.w = w;
    tiles.keys = Int32Array.from(tiles.tiles, (t) => tiles.key(t.x, t.y, w, runsAlongX(t.in)));
  }
  return { keys: tiles.keys, from: run.from, tiles };
}

/** Whether two lists of bodies pose alike: the same lengths and segments, vehicle by vehicle. */
function sameSpecs(a: readonly VehicleSpec[], b: readonly VehicleSpec[]) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = b[i];
    if (p.L !== q.L || p.segments.length !== q.segments.length) return false;
    for (let k = 0; k < p.segments.length; k++) {
      const s = p.segments[k];
      const t = q.segments[k];
      if (
        s.part !== t.part ||
        s.L !== t.L ||
        s.W !== t.W ||
        s.nb !== t.nb ||
        s.bogie !== t.bogie ||
        s.front !== t.front ||
        !!s.mirror !== !!t.mirror
      )
        return false;
    }
  }
  return true;
}

/** The first index from 1 on whose running sum reaches `arc` (`cum.length` when none does). */
function reach(cum: readonly number[], arc: number) {
  let lo = 1;
  let hi = cum.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < arc) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * How much trail a train lays crossing `seg`, up to the tile's centre with `head` (where a head
 * stops): the chords between the tile's geometry points, which `spawnAt` lays and a moving train
 * lays where its path turns or crosses a tile edge (`layTrail`). A curve's chords fall a little
 * short of its arc (`segLength`), so the cars stand by these, not by the arcs.
 */
function trailLength(track: TrackGraph, seg: PathSegment, head = false) {
  const pts = track.segGeom(seg.x, seg.y, seg.in, seg.out, seg.route).pts;
  const upto = head ? Math.floor(pts.length / 2) + 1 : pts.length;
  let sum = 0;
  for (let i = 1; i < upto; i++)
    sum += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return sum;
}

/**
 * The index in `path` of the tile the rear end of a train `length` long stands on once its head
 * stops at the centre of the last tile, counted back along the trail the way lays (`trailLength`),
 * or -1 when the way is shorter than the train. A rear end on a tile edge (within `EDGE_SLACK`)
 * stands on the tile beyond it, the one `reversedTrail` sets off from.
 */
function rearOn(track: TrackGraph, path: readonly PathSegment[], length: number) {
  let behind = 0;
  for (let i = path.length - 1; i >= 0; i--) {
    behind += trailLength(track, path[i], i === path.length - 1);
    if (behind > length + EDGE_SLACK) return i;
  }
  return -1;
}

/** Trail laid past the rear of a train placed on the track (`spawnAt`): a tile and a half. */
const SPAWN_REACH = 1.5;

/**
 * The track behind a train `length` long whose head stops on `seg`: the tiles `walkBack` finds,
 * as many as it takes for the trail laid along them and the head's half of its own tile
 * (`trailLength`) to reach SPAWN_REACH past the rear, or as many as there are before the rails
 * end; the trail that must reach, and how much the tiles lay. A straight tile lays a tile of
 * trail and a curve less, so the walk asks for a tile per tile of train and one more, then for
 * what the curves left short.
 */
function trackBehind(track: TrackGraph, seg: PathSegment, length: number) {
  const need = length + SPAWN_REACH;
  const head = trailLength(track, seg, true);
  let tiles = Math.ceil(length) + 1;
  let before = -1;
  for (;;) {
    const back = walkBack(track, seg.x, seg.y, seg.in, tiles);
    let laid = head;
    for (const s of back) laid += trailLength(track, s);
    // done when the trail reaches, when the rails end, or (never on built track) when it stalls
    if (laid >= need || back.length < tiles || laid <= before) return { back, need, laid };
    before = laid;
    tiles += Math.ceil(need - laid) + 1;
  }
}

export interface WagonSlot {
  uid: number;
  def: WagonDef;
  level: number;
  cargo: string | null;
  amount: number;
  origin: number | null;
}
interface TrailPoint {
  x: number;
  y: number;
  seg: PathSegment;
}
export interface CarPose {
  x: number;
  y: number;
  heading: number;
}

const DECEL = 1.1;
const MIN_DWELL = 2;
/** tiles of path scanned ahead for other trains */
const LOOKAHEAD = 2.5;
/** distance kept before an occupied tile */
const HOLD_GAP = 0.45;
/** tiles short of the end of its path at which a train has arrived */
const ARRIVE = 1e-3;
/** A speed below this is standing still (`dispatch`: a train at rest may be at a stop by its body). */
const STANDING = 1e-3;
/**
 * Tiles within which a point of the trail counts as on a tile edge: rounding in the car lengths
 * and in the trail's sums. A head on an edge stands on the tile it is leaving; a rear end on the
 * tile beyond it, which the train sets off from reversing and `onwardTest` counts from.
 */
const EDGE_SLACK = 1e-6;
/** seconds blocked before trying another path */
const REROUTE_AFTER = 6;
/** blocked this long: try rerouting again */
const RETRY_EVERY = 20;
/** seconds between a maintenance train's looks for its way back to a job it pulled away from */
const BACK_EVERY = 4;
/** states of a train that cannot work: it gives up its job (`Train.maint`) */
const STOPS_WORK: readonly TrainState[] = ['stranded', 'noFuel', 'noPower'];
/** states of a train standing with no way on (`Train.noWayOn`) */
const NO_WAY_ON: readonly TrainState[] = ['noRoute', ...STOPS_WORK];
/** The notes on why a train finds no way to its stop, before and after what each names. */
const NO_WAY_NOTES = [
  ENGLISH.trainNote.noPlatform,
  ENGLISH.trainNote.lineBars,
  ENGLISH.trainNote.bridgeBars,
].map((note) => note('\0').split('\0'));
/** Whether a note says why there is no way: it goes once there is one. */
const tellsNoWay = (note: string) =>
  NO_WAY_NOTES.some(([before, after]) => note.startsWith(before) && note.endsWith(after));
/** notes about a yield, dropped when the train sets off from it */
const YIELD_NOTES: readonly string[] = [
  ENGLISH.traffic.pullingAside,
  ENGLISH.traffic.keptBack,
  ENGLISH.traffic.replan,
  ENGLISH.traffic.noWayOn,
  ENGLISH.traffic.jammed,
];
/** tank fraction below which the economy mode kicks in */
const ECO_BELOW = 0.3;
/** speed and consumption multiplier while saving fuel */
const ECO_MUL = 0.6;
/** Speed multiplier of a hungry train (`Train.hungry`), on top of the weather's. */
export const FAMINE_SPEED_MUL = 0.7;
export const MAX_DWELL = 40;
/** longest a train waits for full wagons */
export const MAX_DWELL_FULL = 240;
/** A pod stands at a stop no longer than this, loading or waiting for full cars: it is there to be quick. */
export const MAX_DWELL_POD = 20;

/** Per-tick services the simulation hands to every train. */
export interface TickCtx {
  track: TrackGraph;
  builder: Builder;
  map: GameMap;
  /** apply a delivery to contracts; returns units credited to a contract */
  onDelivery: (e: DeliveryEvent) => number;
  /** goods a delivery put into a store (a depot's, a warehouse's); tells, changes nothing */
  onStored?: (e: DeliveryEvent) => void;
  /** what the restoring landmarks in reach of the station still miss of the cargo (0: none) */
  landmarkWants: (station: Station, cargo: string) => number;
  /** credit a delivery to those landmarks, which come before contracts; returns units credited */
  landmarkCredit: (e: DeliveryEvent) => number;
  /** where goods are kept: trains fill their tanks from them, electric ones run on the grid */
  stores: StoreRegistry;
  /** is the tile inside a live electric network? */
  powered: (x: number, y: number) => boolean;
  /** electrification kind on a tile (null: bare rails) */
  supplyAt: (x: number, y: number) => SupplyKind | null;
  /** does the power poles' grid reach the tile? (missing: `powered`) */
  onGrid?: (x: number, y: number) => boolean;
  /** share of its draw a substation can deliver to trains under it (1 = all) */
  gridFactor: (x: number, y: number) => number;
  /** a train reports what it draws, units per second */
  gridDraw: (x: number, y: number, unitsPerSecond: number) => void;
  /** block signals (null when the game runs without) */
  signals: Signals | null;
  /** token working: is this plain section held by another train? */
  tokenBlocked: (x: number, y: number, self: number) => boolean;
  /** tiles a train keeps behind the one ahead under the signalling level */
  headway: (t: Train) => number;
  /** a resource entered (+) or left (-) a store at a tile: drives the floating indicators */
  onFlow: (x: number, y: number, resource: string, delta: number) => void;
  /** passengers boarded (true) or alighted (false) at a station */
  onPassengers: (station: Station, n: number, boarding: boolean) => void;
  /** tile keys (y*w+x) of another train's remaining path plus the tiles it stands on */
  trainPath: (id: number) => Set<number>;
  /** traffic control: train holding a tile (other than self), or null */
  claimedBy: (x: number, y: number, self: number) => number | null;
  /**
   * Atomically reserve a retreat before changing direction or leaving a platform: for a shunt,
   * both legs one after the other (`Traffic.reserveRecovery`).
   */
  reserveRecovery: (t: Train, path: PathSegment[], group: number[]) => boolean;
  /** Exclusive escape corridor of a different recovery, if any. */
  recoveryOwner: (x: number, y: number, self: number) => number | null;
  /** which other train has the next few tiles of its path through here (0 = nobody) */
  reservedBy: (x: number, y: number, self: number) => number;
  /** dynamic routing: the station a train should head for next, or null to keep its schedule */
  chooseNext: (t: Train) => number | null;
  /** whether a depot the train can get to has room for the cargo (`Fleet.depotTakes`) */
  depotTakes: (t: Train, cargo: string) => boolean;
  /** the pieces maintenance trains look after */
  maintenance: MaintenanceBoard;
  spend: (v: number) => void;
  /** money taken in: a fare, at the train's own place */
  earn: (v: number, at?: { x: number; y: number }) => void;
  /** sell goods off a train at the market's price (Overflow Sales); returns the money taken */
  sellSurplus?: (cargo: string, units: number, at?: { x: number; y: number }) => number;
  /** is a tile occupied by any train other than `self`? */
  occupied: (x: number, y: number, self: number) => boolean;
  /** ids of the trains standing on a tile */
  occupants: (x: number, y: number, self?: number) => readonly number[];
  now: number;
  /** weather / season speed multiplier */
  speedFactor: number;
  /** the same for a train below the ground, which no weather reaches; missing: 1 */
  belowSpeedFactor?: number;
  /** biome under a tile: speed and water-use multipliers; a dug tile has no speed of its biome */
  biomeAt: (x: number, y: number) => { speedMul: number; waterUseMul: number };
  /** factor on the head's speed from the tile it stands on (situations' `lineSlow`); 1 when absent */
  tileMul?: (x: number, y: number) => number;
  /** speed multiplier for crossing a segment: slower climbing a hill, faster coming down */
  gradeAt?: (seg: PathSegment) => number;
  /**
   * The fleet captured the render poses at the start of this loop tick (`Fleet.beginFrame`), so a
   * tick leaves prevPoses alone and the renderer interpolates across every step of the loop tick.
   */
  framed?: boolean;
}

export interface RetreatPlan {
  path: PathSegment[];
  flip: boolean;
  group: number[];
  /** how far the move runs: both legs of a shunt */
  distance: number;
  /**
   * A shunt's second leg (`findShuntPath`): at the end of `path`, at rest and clear of the switch,
   * the train turns where it stands and runs it from the tile its rear end is on.
   */
  back?: PathSegment[];
}
/**
 * A save's way of a train under way (`Train.wayJSON`, since v17): the rest of its path, from the
 * first tile the train still counts as ahead of it or still stands on, and how far the head has
 * left to run along it.
 */
export interface WaySave {
  path: PathSegment[];
  left: number;
}
/**
 * A save's escape of a train backing off for another: the rest of its path, and its group. Since
 * v17 the path is a way (`WaySave`) with how far the head has left to run; before, it started on
 * the tile the head stood on, or the one it was leaving.
 */
export interface RetreatSave {
  path: PathSegment[];
  group: number[];
  left?: number;
  /**
   * The second leg of a shunt still to run after the path (`RetreatPlan.back`), with no format
   * version of its own: a save without it holds no shunt, as no save before it did.
   */
  back?: PathSegment[];
  /**
   * The escape gives way to the same train again (`Train.gaveWay`), with no format version of its
   * own either: a save without it was not kept back, as no save before it was.
   */
  kept?: boolean;
}
/** Reserves an escape for the train being resumed, as `TickCtx.reserveRecovery` does. */
export type ReserveEscape = (path: PathSegment[], group: number[]) => boolean;
/** What a stop fills (`Train.refuel`). */
export interface Fill {
  fuel: boolean;
  water: boolean;
  /** coal tanks, when not as `fuel` says */
  coal?: boolean;
  /** oil or diesel tanks, when not as `fuel` says */
  liquid?: boolean;
  fuelFrac?: number;
  waterFrac?: number;
}
/** The track tile of a fuel or water service a train is heading to, and what it hands out. */
export interface ServiceStop {
  x: number;
  y: number;
  fuel: boolean;
  water: boolean;
  /**
   * The tile the head stops on when that is not the service's: past the tile a fuel building
   * faces, so that the tender stands there (`Train.runOn`).
   */
  end?: { x: number; y: number };
}

/**
 * The service points of one `TickCtx` and the store each fills from, shared by every train that
 * looks for a fuel stop in the step (they all look on the same step, every few seconds). Which tiles
 * serve and which store they fill from change only when something is built or the stores are
 * refreshed, never within a step; the lists are read again when the track, the stations or the
 * decor differ from when they were made (a test may keep one `ctx` across such changes).
 */
interface ServiceLookup {
  track: number;
  stations: number;
  decor: number;
  tiles: ReturnType<Builder['serviceTiles']>;
  stores: Map<number, ResourceStore | null>;
}
const serviceLookups = new WeakMap<TickCtx, ServiceLookup>();
function serviceLookup(ctx: TickCtx): ServiceLookup {
  const { builder, track } = ctx;
  let l = serviceLookups.get(ctx);
  if (
    !l ||
    l.track !== track.version ||
    l.stations !== builder.stations.length ||
    l.decor !== builder.decor.size
  ) {
    l = {
      track: track.version,
      stations: builder.stations.length,
      decor: builder.decor.size,
      tiles: builder.serviceTiles(),
      stores: new Map(),
    };
    serviceLookups.set(ctx, l);
  }
  return l;
}

/** Where an idle train may stand to make way (`Train.planAside`), as tile keys. */
export interface AsideSpots {
  /** the routes of the other trains: never a place to stand */
  theirs: Set<number>;
  /** platforms of the stations other trains are bound for: never a place to stand */
  bound: Set<number>;
  /** sidings: dead-end track with no platform on it, which no train runs through; tried first */
  sidings: Set<number>;
}

export interface DeliveryEvent {
  cargo: string;
  amount: number;
  origin: number;
  station: Station;
  train: Train;
  /** set by the contract board: the payout of every contract this delivery finished */
  paid?: number;
}

let nextTrainId = 1;
export function resetTrainIds(v = 1) {
  nextTrainId = v;
}

// what a unit holds and burns, named once so the fuel getters, read many times a tick, make no closure
const fuelCapOf = (l: LocoSlot) => tankCap(l.def.fuelCap) * levelMul(l.level);
const waterCapOf = (l: LocoSlot) => tankCap(l.def.waterCap) * levelMul(l.level);
const fuelPerTileOf = (l: LocoSlot) => l.def.fuelPerTile ?? 0;
const waterPerTileOf = (l: LocoSlot) => l.def.waterPerTile ?? 0;
const powerPerTileOf = (l: LocoSlot) => l.def.powerPerTile ?? 0;

/** A grade factor (`TickCtx.gradeAt`) with Hill Gearing on the climbs. */
const gradeSpeed = (grade: number) => (grade === CLIMB_SPEED ? climbSpeedFactor() : grade);
/** Big Tender (research): how many times its own tanks a steam engine carries. */
const tender = () => (hasResearch('big_tender') ? 2 : 1);
/** Feedwater Heater (research): the share of its water a steam engine still takes. */
const feedwater = () => (hasResearch('feedwater_heater') ? 0.5 : 1);
/**
 * Units of wood that fire a steam engine as far as one of coal: twice what a Charcoal Kiln takes for
 * it, so that the kiln stays worth its place.
 */
export const WOOD_PER_COAL = 2;
/** Units of the diesel engines' fuel that fire a steam engine as far as one of coal. */
export const LIQUID_PER_COAL = 1;
/** The goods that fire a boiler in coal's place, by the cards that are done. */
export function boilerGoods(): string[] {
  return [
    ...(hasResearch('wood_firing') ? ['wood'] : []),
    ...(hasResearch('oil_firing') ? [dieselFuelId()] : []),
  ];
}
/**
 * What a store holds to fire steam engines with, in units of coal: Wood Firing and Oil Firing
 * count. `liquid` is what the diesel engines take of their fuel first.
 */
export function coalToFire(store: Pick<ResourceStore, 'get'>, liquid = 0): number {
  return boilerGoods().reduce(
    (sum, id) =>
      sum +
      (id === 'wood'
        ? store.get(id) / WOOD_PER_COAL
        : Math.max(0, store.get(id) - liquid) / LIQUID_PER_COAL),
    store.get('coal'),
  );
}
/**
 * The share of a dry train's coal without which no cart sets out: all of it, or half where wood or
 * oil fires boilers too, since what is there would else be sold for the coal that is short.
 */
export const cartShare = () => (boilerGoods().length ? 0.5 : 1);
/** An engine's tanks and thirst as it runs in this game, for the lines that show them. */
export function engineAsRun(l: LocoDef): LocoDef {
  const now = withTankCaps(l);
  if (l.type !== 'steam') return now;
  return {
    ...now,
    fuelCap: now.fuelCap && now.fuelCap * tender(),
    waterCap: now.waterCap && now.waterCap * tender(),
    waterPerTile: now.waterPerTile && now.waterPerTile * feedwater(),
  };
}

/**
 * A consist's segment and bogie poses, or what they follow from until somebody reads them. The
 * poses handed out are never written to again; the copy of the trail is, once no train points here.
 */
class PosedBodies {
  private made: VehiclePose[] | null = null;
  private trail: TrailPoint[] = [];
  private lens: number[] = [];
  private specs: VehicleSpec[] = [];
  private reversed = false;
  /** the train whose record this is: a copy of a train (`Fleet.swap`) writes over none of them */
  constructor(
    readonly owner: Train | null,
    made: VehiclePose[] | null = null,
  ) {
    this.made = made;
  }
  /** Take the trail as it stands, since the train's own arrays move on. */
  hold(
    trail: readonly TrailPoint[],
    lens: readonly number[],
    specs: VehicleSpec[],
    reversed: boolean,
  ) {
    const n = trail.length;
    this.trail.length = n;
    this.lens.length = n;
    for (let i = 0; i < n; i++) {
      this.trail[i] = trail[i];
      this.lens[i] = lens[i];
    }
    this.specs = specs;
    this.reversed = reversed;
    this.made = null;
  }
  read(): VehiclePose[] {
    this.made ??= poseConsist(this.trail, this.lens, this.specs, this.reversed).vehiclePoses;
    return this.made;
  }
}

/** the point `Train.occupancyKeys` samples into, kept rather than made afresh */
const OCCUPANCY_POINT: CarPose = { x: 0, y: 0, heading: 0 };
/** Does a train that came in by edge `d`, or heads `heading`, run along x? */
const runsAlongX = (d: Dir) => d === Dir.E || d === Dir.W;
const headsX = (heading: number) => Math.abs(Math.cos(heading)) > Math.abs(Math.sin(heading));

export class Train {
  readonly id: number;
  name: string;
  /** the player's colour code, an index into `TRAIN_COLOURS`: the outliner groups trains by it */
  colour = 0;
  /** the depot it belongs to, where it rolled out of; `Fleet.settleHomes` keeps it */
  depotId: number | null = null;
  locos: LocoSlot[];
  wagons: WagonSlot[] = [];
  schedule: StopPlan[] = [];
  routeIndex = 0;
  /** coal in the steam tanks */
  coal = 0;
  /** what the diesel tanks hold: oil in the simple production chain, diesel in the full one */
  oilKind: 'oil' | 'diesel' = 'oil';
  /**
   * What part of `coal` is another good fired in its place (Wood Firing, Oil Firing), by the good, in
   * units of coal. It burns first, and a recall gives it back as what it was.
   */
  fired: Record<string, number> = {};
  oil = 0;
  water = 0;
  /** power units in the battery carts */
  battery = 0;
  trip: TripStats = newTrip(0);
  lastTrip: TripStats | null = null;
  /** first locomotive: drives art, smoke and glow */
  get locoDef(): LocoDef {
    return this.locos[0].def;
  }
  /** station ids of the schedule (compat accessor) */
  get route(): number[] {
    return this.schedule.map((s) => s.stationId);
  }
  set route(ids: number[]) {
    this.schedule = ids.map(
      (id) => this.schedule.find((s) => s.stationId === id) ?? defaultStop(id),
    );
  }
  get currentStop(): StopPlan | undefined {
    return this.schedule[this.routeIndex % Math.max(1, this.schedule.length)];
  }
  state: TrainState = 'noRoute';
  /** crate thumps sounded at this stop (not saved): three at most, one per wagon handled */
  private loadThumps = 0;
  stateTime = 0;
  reversed = false;
  speed = 0;
  distance = 0;
  // geometry
  private trail: TrailPoint[] = [];
  private trailCum: number[] = [];
  /** `trailLen[i]`: length from trail point i - 1 to i, kept by `pushTrail` for `trailLenOf` */
  private trailLen: number[] = [];
  private trailLenOf: TrailPoint[] | null = null;
  private path: PathSegment[] | null = null;
  private pathPts: { x: number; y: number; seg: PathSegment; factor: number }[] = [];
  private pathCum: number[] = [];
  private pathPos = 0;
  /** the path ends where failed track stops it, not at a stop: held on it, the train has no way on */
  private shortWay = false;
  /** the piece whose wear the head last paid for (not saved): one hit per piece entered */
  lastWornPiece: TrackPiece['wear'] | null = null;
  /** `pathPts` grouped by tile, built once per path (`pathTiles`) */
  private tilesOfPath: PathTiles | null = null;
  /** the last `pathAhead` list, kept while the head stays at the same path point */
  private aheadList: { tiles: PathTiles; from: number; list: readonly AheadTile[] } | null = null;
  private trackVersion = -1;
  /** store deliveries at the current stop, flushed to `onFlow` every second or so */
  private flowAcc: Record<string, number> = {};
  private flowTimer = 0;

  /** Tiles of the current leg plus the next `legs` legs of the schedule, for map highlighting. */
  predictPath(track: TrackGraph, builder: Builder, legs = 2): { x: number; y: number }[][] {
    const out: { x: number; y: number }[][] = [];
    let cursor: PathSegment | null = null;
    if (this.path && this.path.length) {
      // from the head's tile onward
      const head = this.trail[this.trail.length - 1]?.seg;
      const from = head ? this.path.findIndex((s) => s.x === head.x && s.y === head.y) : 0;
      const seg = this.path.slice(Math.max(0, from));
      out.push(seg.map((s) => ({ x: s.x, y: surfaceY(s.y) })));
      cursor = seg[seg.length - 1] ?? null;
    } else if (this.trail.length) cursor = this.trail[this.trail.length - 1].seg;
    if (!cursor || !this.route.length || this.maintaining) return out;
    for (let k = 1; k <= legs; k++) {
      const id = this.route[(this.routeIndex + k) % this.route.length];
      const st = builder.stationById(id);
      if (!st) break;
      const plat = new Set(builder.platformTiles(st).map((p) => p.y * track.w + p.x));
      if (!plat.size) break;
      const p = this.pathTo(
        track,
        { x: cursor.x, y: cursor.y, in: cursor.in },
        (x, y) => plat.has(y * track.w + x),
        4000,
      );
      if (!p) break;
      out.push(p.map((s) => ({ x: s.x, y: surfaceY(s.y) })));
      cursor = p[p.length - 1];
    }
    return out;
  }
  private flushFlow(ctx: TickCtx, st: Station) {
    for (const [k, v] of Object.entries(this.flowAcc))
      if (Math.abs(v) > 0.05) ctx.onFlow(st.x, st.y, k, v);
    this.flowAcc = {};
    this.flowTimer = 0;
  }
  /** Range in tiles if every tank were topped up to at least `frac` of capacity. */
  rangeAt(frac: number) {
    const r: number[] = [];
    if (this.coalRate > 0) r.push(Math.max(this.coal, this.coalCap * frac) / this.coalRate);
    if (this.waterRate > 0) r.push(Math.max(this.water, this.waterCap * frac) / this.waterRate);
    if (this.oilRate > 0) r.push(Math.max(this.oil, this.oilCap * frac) / this.oilRate);
    return r.length ? Math.min(...r) : Infinity;
  }
  /** A temporary service stop leaves the scheduled destination and cargo program intact. */
  private serviceStop: ServiceStop | null = null;
  /** game time of the next look for a service */
  private nextFuelCheck = 0;
  /** Route to the closest reachable, stocked service that replenishes the limiting tank. */
  planFuelDetour(ctx: TickCtx): boolean {
    if (
      this.holding ||
      this.serviceStop ||
      this.detour !== null ||
      this.rangeTiles === Infinity ||
      !this.trail.length
    )
      return false;
    const remaining = this.path ? this.pathTotal - this.pathPos : 0;
    if (this.tankFraction > 0.4 && this.rangeTiles > remaining * 1.6 + 12) return false;
    const coalNeed =
      this.coalCap > 0 &&
      this.coal < this.coalCap * 0.9 &&
      (this.coal / this.coalCap < 0.5 ||
        this.coal / Math.max(1e-6, this.coalRate) < remaining * 1.6 + 12);
    const oilNeed =
      this.oilCap > 0 &&
      this.oil < this.oilCap * 0.9 &&
      (this.oil / this.oilCap < 0.5 ||
        this.oil / Math.max(1e-6, this.oilRate) < remaining * 1.6 + 12);
    const waterNeed =
      this.waterCap > 0 &&
      this.water < this.waterCap * 0.9 &&
      (this.water / this.waterCap < 0.5 ||
        this.water / Math.max(1e-6, this.waterRate) < remaining * 1.6 + 12);
    // what fires the boiler: coal, or wood and the diesels' fuel once research lets it
    const hasCoal = (store: ResourceStore) =>
      store.get('coal') > 0.1 ||
      !!store.buys?.('coal') ||
      (hasResearch('wood_firing') && store.get('wood') > 0.1 * WOOD_PER_COAL) ||
      (hasResearch('oil_firing') && store.get(dieselFuelId()) > 0.1 * LIQUID_PER_COAL);
    const hasLiquid = (store: ResourceStore) =>
      store.get(dieselFuelId()) > 0.1 || !!store.buys?.(dieselFuelId());
    const fuelRange = Math.min(
      coalNeed ? this.coal / Math.max(1e-6, this.coalRate) : Infinity,
      oilNeed ? this.oil / Math.max(1e-6, this.oilRate) : Infinity,
    );
    const waterRange = waterNeed ? this.water / Math.max(1e-6, this.waterRate) : Infinity;
    const wantsFuel = (coalNeed || oilNeed) && fuelRange <= waterRange;
    const wantsWater = waterNeed && waterRange <= fuelRange;
    // a point is worth the detour only when the store it fills from holds or buys what is wanted
    const candidates = serviceLookup(ctx).tiles.filter((p) => {
      const store = this.serviceStoreAt(ctx, p.x, p.y);
      return (
        !!store &&
        ((wantsFuel &&
          ((coalNeed && p.coal && hasCoal(store)) || (oilNeed && p.liquid && hasLiquid(store)))) ||
          (wantsWater && p.water && (store.get('water') > 0.1 || store.buys?.('water'))))
      );
    });
    if (!candidates.length) return false;
    const points = new Map(candidates.map((p) => [p.y * ctx.track.w + p.x, p]));
    const target = (x: number, y: number) => points.has(y * ctx.track.w + x);
    const head = this.trail[this.trail.length - 1].seg;
    // A scheduled destination already offering the needed service is the planned fuel stop.
    const end = this.path?.[this.path.length - 1];
    if (end && target(end.x, end.y) && remaining * 1.6 + 2 < this.rangeTiles) {
      const supply = points.get(end.y * ctx.track.w + end.x)!;
      if ((!coalNeed || supply.coal) && (!oilNeed || supply.liquid) && (!waterNeed || supply.water))
        return false;
    }
    const reverse = this.reversedTrail();
    const rear = reverse.trail[reverse.trail.length - 1]?.seg;
    const plans = [{ flip: false, head }, ...(rear ? [{ flip: true, head: rear }] : [])]
      .flatMap((p) => {
        const route = this.pathTo(
          ctx.track,
          { x: p.head.x, y: p.head.y, in: p.head.in },
          target,
          6000,
        );
        if (!route) return [];
        const distance = route.reduce((n, s) => n + ctx.track.segLength(s.x, s.y, s.in, s.out), 0);
        return distance * 1.6 + 1 < this.rangeTiles ? [{ ...p, route, distance }] : [];
      })
      .sort((a, b) => a.distance - b.distance);
    const best = plans[0];
    if (!best) return false;
    if (best.flip) this.reverseConsist();
    const last = best.route[best.route.length - 1];
    const { x, y, fuel, water, faced } = points.get(last.y * ctx.track.w + last.x)!;
    const path = faced ? this.runOn(ctx.track, best.route) : best.route;
    const stopOn = path[path.length - 1];
    this.serviceStop = {
      x,
      y,
      fuel,
      water,
      ...(stopOn !== last ? { end: { x: stopOn.x, y: stopOn.y } } : {}),
    };
    this.atStation?.occupants.delete(this.id);
    this.atStation = null;
    this.setPath(path, ctx.map, ctx.track, ctx.builder);
    this.trackVersion = ctx.track.version;
    this.setState('moving');
    this.lastMessage = ENGLISH.trainNote.service;
    return true;
  }
  /**
   * `route`, which ends on the tile a fuel building faces, run on until the tender stands there,
   * or the engine when it has none: the head stops on a tile's centre, so whole tiles, which leaves
   * it within half a tile. Where the line ends sooner the train stops at its end.
   */
  private runOn(track: TrackGraph, route: PathSegment[]): PathSegment[] {
    const spec = this.vehicleSpecs[0];
    const L = spec?.L ?? 0;
    const out = [...route];
    // the plan is the body's, not the definition's: a measured model's comes from its gear
    for (let i = Math.round(L * (spec?.plan === 'tender' ? 0.8 : 0.5)); i > 0; i--) {
      const last = out[out.length - 1];
      if (!track.connected(last.x, last.y, last.out)) break;
      const { x, y } = track.next(last.x, last.y, last.out);
      const entry = opposite(last.out);
      if (!this.canUse(track.get(x, y)!, entry)) break;
      const exits = track.exits(x, y, entry);
      out.push({ x, y, in: entry, out: exits.find((e) => e === last.out) ?? exits[0] ?? last.out });
    }
    return out;
  }
  /** The tile the train's way to its service ends on: the service's own once its track is gone. */
  private serviceEnd(track: TrackGraph) {
    const s = this.serviceStop;
    return s?.end && track.has(s.x, s.y) ? s.end : s;
  }
  /**
   * The store a fuel or water point on a track tile fills from: on the platforms of a depot or a
   * supplied station, that station's (`stationStore`); elsewhere the tile's trackside supplier and
   * what that draws on.
   */
  private serviceStoreAt(ctx: TickCtx, x: number, y: number): ResourceStore | null {
    const stores = serviceLookup(ctx).stores;
    const key = y * ctx.track.w + x;
    const have = stores.get(key);
    if (have !== undefined) return have;
    const st = ctx.builder.stations.find(
      (s) =>
        !s.def.stockpile &&
        (s.refuelsFuel || s.refuelsWater) &&
        s.distTo(x, y) <= 1 &&
        ctx.builder.platformTiles(s).some((p) => p.x === x && p.y === y),
    );
    const out = st
      ? stationStore(ctx.stores, st)
      : ctx.stores.drawsFrom(ctx.stores.fuelSupplierFor(x, y));
    stores.set(key, out);
    return out;
  }

  poses: CarPose[] = [];
  prevPoses: CarPose[] = [];
  atStation: Station | null = null;
  lastMessage = '';
  /** held behind another train */
  /** free-running speed target of the last move tick (before braking for holds or the stop) */
  freeSpeed = 0;
  /** distance to the hold point ahead of the last move tick (occupancy or claim limit); Infinity when clear */
  holdDist = Infinity;
  blocked = false;
  /** id of the train currently blocking this one */
  blockedBy: number | null = null;
  blockedTime = 0;
  private rerouted = false;
  /** while set, the train is backing off for an oncoming one and must not be asked to yield again */
  yieldUntil = 0;
  /**
   * Game time from which an idle train in another train's way may look again for a way aside
   * (`Fleet.makeWay`): each look puts it ASIDE_RETRY seconds on.
   */
  asideRetry = 0;
  /**
   * Game time from which a jam the train is in may be searched again for one to back off
   * (`Traffic.canRecover`): each search puts it 4 s on for every train of the jam.
   */
  recoveryRetry = 0;
  /** the current path ends at a holding spot, not a station */
  holding = false;
  /** the holding path is an idle train making way: at its end the train idles there again */
  private aside = false;
  /**
   * An idle train on its way out of other trains' route (`retreat` from the idle state, or from
   * standing with no stop at all).
   */
  get makingWay() {
    return this.aside;
  }
  /** distance along the path to the first tile the traffic control did not grant (Infinity: free) */
  claimLimit = Infinity;
  /** train holding that tile */
  claimBlocker: number | null = null;
  /** seconds spent in the yielding state without a way forward */
  private yieldWait = 0;
  /** units taken on since arriving at the current stop */
  private loadedHere = 0;
  /**
   * A freight train has put goods down at the stop it stands at. It takes nothing on there and
   * does not pick the stop again, nor another station of the same upload pile, so what it put down
   * is not hauled straight back out; only after standing idle at an upload pile may it pick that
   * pile after all (`depart`). Saved.
   */
  private dropped = false;
  /** a roaming train sitting at a station with nothing coming aboard: it has nowhere urgent to be */
  get waitingForCargo() {
    return this.dynamic && this.loadedHere < 1 && this.stateTime > 6;
  }
  /** the train we pulled aside for */
  /** times this train pulled aside since it last reached a station: jams take turns */
  yieldCount = 0;
  /** station id of a refuelling detour taken before the scheduled stop */
  detour: number | null = null;
  /**
   * How the next stop is chosen: `schedule` follows the stop list, every other mode asks the fleet
   * (`Fleet.chooseNext`).
   */
  mode: RouteMode = 'schedule';
  /** sent with the automatic route: stations built on its line later join it (`Fleet.followLines`) */
  autoRoute = false;
  /** true for every mode that picks stops on the fly */
  get dynamic() {
    return this.mode !== 'schedule';
  }
  /** the piece it looks after (`MaintenanceBoard`), kept until the job is done or left */
  maint: MaintJob | null = null;
  /** the job it left to mend a failed piece that cut it off (`MaintenanceBoard.takeCut`), claimed still */
  heldJob: MaintJob | null = null;
  /** the tile it waits on with no job, or heads for to wait (`MaintenanceBoard.park`) */
  parkAt: { x: number; y: number } | null = null;
  /** what its repairs have cost short of a whole unit, by resource */
  repairOwed: Record<string, number> = {};
  /** at work with no store able to pay the next units: it stands and waits (not saved) */
  repairUnpaid = false;
  /** On the Maintenance mode, its work and not its stop list decides where it goes. */
  get maintaining() {
    return this.mode === 'maintenance' && !this.job;
  }
  /** Stopped with no way on, for now or for good: it needs no more track than it stands on. */
  get noWayOn() {
    return NO_WAY_ON.includes(this.state);
  }
  /** A maintenance train on no refuelling detour is bound for its job, its waiting place or nowhere. */
  private get boundForWork() {
    return this.maintaining && this.detour === null;
  }
  /** Bound for its job or its waiting place, with no stop for fuel or water first? */
  get goingToWork() {
    return this.boundForWork && !this.serviceStop;
  }
  /** contracts waiting for this train, in order */
  jobs: TrainJob[] = [];
  /** the contract being worked right now */
  job: TrainJob | null = null;
  /** heading for the job's origin to load, or for its destination to deliver */
  jobPhase: 'origin' | 'dest' = 'origin';
  /** the standing program set aside while a job runs */
  private suspended: { schedule: StopPlan[]; routeIndex: number } | null = null;
  /** a job was closed under a moving train: re-route to the resumed program on the next tick */
  private resumePending = false;
  /**
   * Set by `fromJSON` until `resumeAfterLoad` runs: the id of the station the train stood at when
   * saved, which a train cannot look up before it meets the builder, the escape it was backing
   * off along, which the traffic control has to reserve again, and the way it was running.
   */
  private loaded: {
    station: number | null;
    retreat: RetreatSave | null;
    way: WaySave | null;
  } | null = null;
  /** the waiting group the escape being run (`holding`) was reserved for */
  private retreatGroup: number[] = [];
  /** the second leg of the shunt being run, reserved with the path: run after the turn */
  private shunt: PathSegment[] | null = null;
  /**
   * the train the last escape in a jam gave way to (`gaveWay`) since the train last reached a stop,
   * not kept in a save
   */
  private gaveWayTo: number | null = null;
  /** the escape being run gives way to the same train again (`gaveWay`): said where it ends */
  private kept = false;
  /** Queue a contract; it starts once the current leg is done. */
  addJob(j: TrainJob) {
    if (
      this.job?.contractId === j.contractId ||
      this.jobs.some((q) => q.contractId === j.contractId)
    )
      return;
    this.jobs.push(j);
  }
  /**
   * Drop a contract from the queue, or close the one being worked: the train falls back to its
   * program at the next stop, or right away when it is under way or stands with no route to the
   * job (which has no next stop).
   */
  dropJob(contractId: number) {
    this.jobs = this.jobs.filter((j) => j.contractId !== contractId);
    if (this.job?.contractId !== contractId) return;
    this.job = null;
    if ((this.state === 'moving' && !this.holding) || this.state === 'noRoute')
      this.resumePending = true;
  }
  /**
   * The train's own program: the one set aside while a contract job runs, or after the job closed
   * until the train takes it up again; else the schedule it runs.
   */
  get program(): readonly StopPlan[] {
    return this.suspended?.schedule ?? this.schedule;
  }
  /**
   * Give the train a new program of its own. While one is set aside, the new one takes its place
   * and starts at its first stop once the train goes back to it; otherwise the train runs it now,
   * at the same index where it can.
   */
  setProgram(schedule: StopPlan[]) {
    if (this.suspended) {
      this.suspended = { schedule, routeIndex: Math.max(0, schedule.length - 1) };
      return;
    }
    this.schedule = schedule;
    this.routeIndex = Math.min(this.routeIndex, Math.max(0, schedule.length - 1));
  }
  /** Set the program aside and take up the next queued contract as a two-stop schedule. */
  private startJob() {
    const j = this.jobs.shift();
    if (!j) return;
    if (!this.suspended) this.suspended = { schedule: this.schedule, routeIndex: this.routeIndex };
    this.job = j;
    this.jobPhase = 'origin';
    this.putDownTried = false;
    this.schedule = [jobStop(j.originId, 'origin'), jobStop(j.destId, 'dest')];
    this.routeIndex = 0;
    this.detour = null;
    this.lastMessage = ENGLISH.trainNote.onContract(j.name);
  }
  /**
   * Back to the standing program. A schedule train rejoins at the stop after the one it left
   * for the job (`advance`: the caller does not step the index itself); a roaming train simply
   * chooses again.
   */
  private resumeProgram(advance: boolean) {
    const s = this.suspended;
    this.suspended = null;
    this.job = null;
    if (!s) return;
    this.schedule = s.schedule;
    const n = Math.max(1, s.schedule.length);
    this.routeIndex = advance ? (s.routeIndex + 1) % n : s.routeIndex % n;
    this.lastMessage = ENGLISH.trainNote.regularRun;
  }
  /**
   * The job closed with the train away from its stops: under way, or standing with no route to
   * them. It takes up the next queued contract, or goes back to its program at the stop after the
   * one it left for the job, a roaming train choosing again (with nothing worth picking it keeps
   * the stop it had). A roaming train with no way to its stop marks it bad and waits, as at a
   * platform; anything else with no way stands without a route and retries.
   */
  private resumeAway(ctx: TickCtx) {
    if (this.jobs.length) this.startJob();
    else {
      this.resumeProgram(true);
      const next = this.dynamic ? ctx.chooseNext(this) : null;
      if (next !== null) {
        this.schedule = [defaultStop(next)];
        this.routeIndex = 0;
      }
    }
    const moving = this.state === 'moving';
    const wasReversed = this.reversed;
    if (this.dispatch(ctx.track, ctx.builder, ctx.map)) {
      if (!moving) {
        if (!this.planFuelDetour(ctx)) this.onPathReady(ctx);
      } else if (!this.path) {
        this.pathPts = [];
        this.pathCum = [];
        this.onPathReady(ctx);
      } else if (wasReversed !== this.reversed) this.updatePoses();
    } else if (this.dynamic && !this.job) {
      this.badTargets.set(this.route[this.routeIndex % this.route.length], ctx.now + 240);
      this.idle(ENGLISH.trainNote.noTrackToStop);
    } else if (moving) this.setState('noRoute');
    else this.stateTime = 0;
  }
  /**
   * The train stood at the job's origin with no wagon free for the load and has already run a
   * lap to put what it carried down at the destination: if it is still full, it gives the job back
   * rather than wait. Not saved: after a load it simply tries the lap once more.
   */
  private putDownTried = false;
  /** contracts this train gave back, for the fleet to pass on (`takeHandedBack`) */
  private handedBack: { contractId: number; held: string }[] = [];
  /** The contracts the train gave back since it was last asked, with what blocked it. */
  takeHandedBack() {
    const out = this.handedBack;
    this.handedBack = [];
    return out;
  }
  /** Cargo kinds that found a wagon emptied since the fleet last asked (`takeFreed`). Not saved. */
  private freed: Set<string> | null = null;
  /** The cargo kinds the wagons emptied since the last ask can take again (null: none was emptied). */
  takeFreed(): ReadonlySet<string> | null {
    const out = this.freed;
    this.freed = null;
    return out;
  }
  /** What the wagons carry that is not the job's load from its origin (null: nothing). */
  private foreignCargo(): string | null {
    const j = this.job;
    for (const w of this.wagons)
      if (w.cargo && w.amount > 1e-3 && !(j && w.cargo === j.cargo && w.origin === j.originId))
        return w.cargo;
    return null;
  }
  /** A wagon that takes the job's cargo and is empty, so the load has somewhere to go. */
  private hasJobRoom() {
    const j = this.job;
    return (
      !!j &&
      this.wagons.some(
        (w) =>
          w.def.capacity > 0 &&
          (w.def.accepts ?? []).includes(j.cargo) &&
          (!w.cargo || w.amount <= 1e-3),
      )
    );
  }
  /** Any of the job's cargo aboard, taken on at its origin. */
  private hasJobCargo() {
    const j = this.job;
    return (
      !!j && this.wagons.some((w) => w.cargo === j.cargo && w.amount > 0 && w.origin === j.originId)
    );
  }
  /**
   * Job bookkeeping when a stop is done, before the program chooses the next stop. Returns what
   * the job wants: `go` (the job's own schedule and index are in force), `stay` (wait here for
   * the load), `none` (no job: the program decides, its index stepped by the caller as usual).
   */
  private stepJob(st: Station | null): 'go' | 'stay' | 'none' {
    if (this.job) {
      if (this.jobPhase === 'origin' && st?.id === this.job.originId) {
        if (this.hasJobCargo() || this.hasJobRoom()) {
          this.putDownTried = false;
          if (!this.hasJobCargo()) return 'stay';
          this.jobPhase = 'dest';
          this.routeIndex = 1;
          return 'go';
        }
        // every wagon for the load is taken by something else: waiting here would be for ever.
        // Run to the destination first, which takes the goods into its store; if the wagons are
        // still full after that lap, the stops of the contract do not take them: give it back
        const held = this.foreignCargo() ?? this.job.cargo;
        if (!this.putDownTried) {
          this.putDownTried = true;
          this.jobPhase = 'dest';
          this.routeIndex = 1;
          this.lastMessage = ENGLISH.trainNote.wagonsOccupied(cargoName(held));
          return 'go';
        }
        this.handedBack.push({ contractId: this.job.contractId, held });
        this.putDownTried = false;
        this.resumeProgram(false);
        this.lastMessage = ENGLISH.trainNote.jobHandedBack(cargoName(held));
        if (this.jobs.length) {
          this.startJob();
          return 'go';
        }
        return 'none';
      }
      if (this.jobPhase === 'dest' && st?.id === this.job.destId) {
        // delivered a load: another round until the book closes the contract
        this.jobPhase = 'origin';
        this.routeIndex = 0;
        this.lastMessage = ENGLISH.trainNote.onContract(this.job.name);
        return 'go';
      }
      return 'go';
    }
    if (this.suspended) this.resumeProgram(false);
    if (this.jobs.length) {
      this.startJob();
      return 'go';
    }
    return 'none';
  }
  /** stations a roaming train could not reach, with the time the memory expires */
  private badTargets = new Map<number, number>();
  isBadTarget(id: number, now: number) {
    const until = this.badTargets.get(id);
    return until !== undefined && until > now;
  }
  private anticipateAt = 0;
  /**
   * the tiles of the way a waiting train would take once the line clears: on from a siding
   * (`yielding`), or aside out of another train's way (`idle`, `wantAside`)
   */
  private wantTiles: { x: number; y: number }[] | null = null;
  /** the states that run on to the stop `onwardTest` checks, kept for the rest of the tick */
  private onwardMemo: { key: string; states: Set<number> } | null = null;

  constructor(locos: LocoSlotInit[], name?: string, id?: number) {
    if (!locos.length) throw new Error('a train needs a locomotive');
    this.id = id ?? nextTrainId++;
    if (id !== undefined) nextTrainId = Math.max(nextTrainId, id + 1);
    this.locos = locos.map((l, i) => {
      const mode = i === 0 ? 'leading' : (l.mode ?? defaultLocoMode(i, l.def, locos[0].def));
      return { uid: l.uid, def: l.def, level: l.level, mode, engaged: mode !== 'standby' };
    });
    this.name = name ?? `${this.locoDef.name} ${this.id}`;
  }

  // ------------------------------------------------------------ stats
  /** Effort, mass, acceleration and top speed of the consist as it stands. */
  get physics(): ConsistPhysics {
    return consistPhysics(this.locos, this.wagons);
  }
  private physicsNow(): Readonly<ConsistPhysics> {
    return consistPhysicsInto(PHYSICS_NOW, this.locos, this.wagons);
  }
  /** Slowest vehicle sets the pace. */
  get maxSpeed() {
    return this.physicsNow().vMax;
  }
  /** Tonnes the pulling engines can haul together (haul capacity). */
  get power() {
    return this.physicsNow().haul;
  }
  get effort() {
    return this.physicsNow().effort;
  }
  /** Every vehicle plus cargo, tonnes. */
  get mass() {
    return this.physicsNow().mass;
  }
  /** Tiles/s² the pulling engines give the whole consist. */
  /** How hard it brakes, tiles per second per second: the leading engine's own, else every train's. */
  private get decel() {
    return this.locos[0]?.def.brake ?? DECEL;
  }
  get acceleration() {
    return this.physicsNow().acceleration;
  }
  /**
   * Set a non-leading unit to standby (dead weight, no fuel, steps in when the pulling units lose
   * their power) or back to its default mode.
   */
  setStandby(i: number, standby: boolean) {
    if (i <= 0 || i >= this.locos.length) return;
    const l = this.locos[i];
    l.mode = standby ? 'standby' : defaultLocoMode(i, l.def, this.locos[0].def);
    l.engaged = !standby;
  }
  /** Does a refuelling cart have an engine of its type to serve? */
  cartMatched(w: WagonSlot) {
    const svc = w.def.service;
    if (!svc) return true;
    const type = serviceLocoType(svc);
    // a battery cart has nothing to give an engine that draws no current from outside
    return this.locos.some((l) => l.def.type === type && (type !== 'electric' || drawsWire(l.def)));
  }
  /** Capacity of the refuelling carts of a kind with a matching engine aboard. */
  private cartCap(kind: 'coal' | 'fuel' | 'battery') {
    let cap = 0;
    for (const w of this.wagons)
      if (w.def.service === kind && this.cartMatched(w)) cap += w.def.serviceCap ?? 0;
    return cap;
  }
  /** Consumption multiplier from matching carts: each cuts a share, up to a cap. */
  private cartSaving(kind: 'coal' | 'fuel' | 'battery') {
    let carts = 0;
    for (const w of this.wagons) if (w.def.service === kind && this.cartMatched(w)) carts++;
    return 1 - Math.min(PHYS.cartSavingCap, PHYS.cartSaving * carts);
  }
  /** Does the train haul a maintenance wagon? Only then may it take the Maintenance mode. */
  get hasMaintenanceWagon(): boolean {
    return this.wagons.some((w) => w.def.maintenance === true);
  }
  /** How many times the plain repair rate it mends at, its machines at home nowhere (`mendRate`). */
  get mendSpeed(): number {
    return mendRate(this.wagons.map((w) => w.def));
  }
  /** Does one of its machines, or a locomotive of it, have this skill? */
  hasMendSkill(skill: MendSkill): boolean {
    return (
      this.wagons.some((w) => w.def.mendSkill === skill) ||
      this.locos.some((l) => l.def.mendSkill === skill)
    );
  }
  /** Tonnes hauled: wagons plus payload. */
  get weight() {
    let w = 0;
    for (const s of this.wagons)
      w += s.def.weight + (s.cargo ? s.amount * cargoDef(s.cargo).weight : 0);
    return w;
  }
  get emptyWeight() {
    return this.wagons.reduce((a, w) => a + w.def.weight, 0);
  }
  get crew() {
    return this.locos.reduce((a, l) => a + l.def.crew, 0);
  }
  /** Speed multiplier from load: heavy trains crawl. */
  get loadFactor() {
    const r = this.weight / Math.max(1, this.power);
    return r <= 0.8 ? 1 : Math.max(0.4, 1 - (r - 0.8) * 0.6);
  }
  get length() {
    return this.bodies().length;
  }
  get carLengths(): number[] {
    return this.vehicleSpecs.map((s) => s.L);
  }
  /** Body geometry of every vehicle, loco first. Shared while the consist stays the same: read only. */
  get vehicleSpecs(): VehicleSpec[] {
    return this.bodies().specs;
  }
  /** The bodies of the consist and its length, kept while it is made of the same vehicles. */
  private bodiesOf: { defs: BodyFields[]; specs: VehicleSpec[]; length: number } | null = null;
  private bodies() {
    const kept = this.bodiesOf;
    const nl = this.locos.length;
    const tail = this.tailDef;
    if (kept && kept.defs.length === nl + this.wagons.length + (tail ? 1 : 0)) {
      let same = true;
      for (let i = 0; i < nl && same; i++) same = kept.defs[i] === this.locos[i].def;
      for (let i = 0; i < this.wagons.length && same; i++)
        same = kept.defs[nl + i] === this.wagons[i].def;
      if (tail && same) same = kept.defs[kept.defs.length - 1] === tail;
      if (same) return kept;
    }
    const defs: BodyFields[] = [...this.locos.map((l) => l.def), ...this.wagons.map((w) => w.def)];
    const specs = defs.map((d) => vehicleSpec(d));
    if (tail) {
      defs.push(tail);
      specs.push(turnedSpec(vehicleSpec(tail)));
    }
    const built = { defs, specs, length: consistLength(specs.map((s) => s.L)) };
    this.bodiesOf = built;
    return built;
  }
  /**
   * Poses of every body segment and bogie, in car order (loco first). Worked out on the first read
   * after `updatePoses`, as they stood then: the simulation itself reads only `poses`, and between
   * two drawn frames several steps may pass.
   */
  get vehiclePoses(): VehiclePose[] {
    return this.bodiesNow.read();
  }
  set vehiclePoses(poses: VehiclePose[]) {
    this.bodiesNow = new PosedBodies(null, poses);
  }
  private bodiesNow = new PosedBodies(null, []);
  private accessCache: { of: object; access: ConsistAccess; cls: TrainClass | null } | null = null;
  private consistInfo() {
    // kept with the bodies: the same record means the same vehicles
    const of = this.bodies();
    if (this.accessCache?.of !== of) {
      const defs = [...this.locos.map((l) => l.def), ...this.wagons.map((w) => w.def)];
      this.accessCache = { of, access: consistAccess(defs), cls: trainClassOf(defs) };
    }
    return this.accessCache;
  }
  /** Track lines every vehicle of the consist may use, and who bars the rest. */
  get access(): ConsistAccess {
    return this.consistInfo().access;
  }
  /** Distance (tiles) the train needs to stop from its current speed. */
  get stopDistance() {
    return (this.speed * this.speed) / (2 * this.decel);
  }
  /** Train class: its biggest vehicle's (null for an empty consist). */
  get trainClass(): TrainClass | null {
    return this.consistInfo().cls;
  }
  /** Pathfinding predicate: may the consist enter this piece through `entry`? */
  readonly canUse = (p: TrackPiece, entry: Dir) => this.fits(p, entry) && p.wear.health > 0;
  /** May the consist run on this piece through `entry`, whatever its health? */
  private fits(p: TrackPiece, entry: Dir) {
    return (
      this.access.classes.has(pieceClassFor(p, entry)) &&
      // a platform under a line that passes over carries the lower line alone
      (this.mass <= (p.bridgeCapacity ?? Infinity) ||
        (!!this.upperLine && passingOver(p)?.line === this.upperLine))
    );
  }
  /** `pathTo` as if every piece were sound: where the way would run but for failed track. */
  pathPastBreaks(
    track: TrackGraph,
    start: readonly PathStart[],
    isTarget: (x: number, y: number) => boolean,
  ) {
    const fits = (p: TrackPiece, entry: Dir) => this.fits(p, entry);
    return findPath(track, [...start], isTarget, 100000, undefined, fits, this.tollOf);
  }
  /** Route cost multiplier: a smaller train pays extra on a bigger line (`lineToll`). */
  readonly tollOf = (p: TrackPiece, entry: Dir) =>
    lineToll(this.trainClass, pieceClassFor(p, entry));
  /** findPath with this consist's class access and line tolls applied. */
  pathTo(
    track: TrackGraph,
    start: PathStart | readonly PathStart[],
    isTarget: (x: number, y: number) => boolean,
    maxCost = 100000,
    avoid?: (x: number, y: number) => boolean,
  ) {
    return findPath(track, start, isTarget, maxCost, avoid, this.canUse, this.tollOf);
  }
  get prevVehiclePoses(): VehiclePose[] {
    return this.bodiesBefore.read();
  }
  set prevVehiclePoses(poses: VehiclePose[]) {
    this.bodiesBefore = new PosedBodies(null, poses);
  }
  private bodiesBefore = new PosedBodies(null, []);
  /** the record `bodiesBefore` last let go of, for `updatePoses` to write over */
  private bodiesSpare: PosedBodies | null = null;
  /** Points along the consist every half tile from head to tail: what the train stands on. */
  occupancyPoints(): Vec2[] {
    const out: Vec2[] = [];
    const total = this.trailCum[this.trailCum.length - 1] ?? 0;
    const len = Math.min(total, this.length);
    if (!this.trail.length) return out;
    for (let s = 0; s <= len + 1e-6; s += 0.5) {
      const p = this.sampleTrail(total - Math.min(s, len));
      out.push({ x: p.x, y: p.y });
    }
    const tail = this.sampleTrail(total - len);
    out.push({ x: tail.x, y: tail.y });
    return out;
  }
  /**
   * Tile keys of the plain line behind the consist, from its rear back to the first switch or
   * dead end (at most `max` tiles): the track it would back over, and cross again going on.
   */
  lineBehind(track: TrackGraph, max = 64): number[] {
    const out: number[] = [];
    const rear = this.reversedTrail().trail.at(-1)?.seg;
    if (!rear) return out;
    let { x, y } = rear;
    let dir = rear.out;
    for (let i = 0; i < max && track.connected(x, y, dir); i++) {
      ({ x, y } = track.next(x, y, dir));
      const piece = track.get(x, y);
      if (!piece || piece.links.length !== 1 || (piece.unit && piece.kind !== 'curve')) break;
      out.push(y * track.w + x);
      const exits = track.exits(x, y, ((dir + 2) % 4) as Dir);
      if (exits.length !== 1) break;
      dir = exits[0];
    }
    return out;
  }
  /** The longest this train waits for full wagons where its stop sets no limit, in seconds. */
  get fullWait() {
    return this.pod ? MAX_DWELL_POD : MAX_DWELL_FULL;
  }
  /**
   * The longest this train stands loading where its stop sets no limit and it does not wait for
   * full wagons, in seconds. A pod never stands longer than it would wait for full cars.
   */
  get loadingWait() {
    return this.pod ? MAX_DWELL_POD : MAX_DWELL;
  }
  /** A pod of the tube. */
  get pod() {
    return this.locos[0]?.def.gauge === 'hyperloop';
  }
  /** The line this train runs on where that line can pass over others; null for rail stock. */
  get upperLine(): 'maglev' | 'hyperloop' | null {
    const gauge = this.locos[0]?.def.gauge;
    return gauge === 'maglev' || gauge === 'hyperloop' ? gauge : null;
  }
  /** the track such a train runs on, for `tileKey`, and its version when the kept keys were made */
  private graph: TrackGraph | null = null;
  private graphVersion = -1;
  /** Tell a pod or a maglev which track it stands on, so that its keys know the overpasses. */
  layOn(track: TrackGraph) {
    if (!this.upperLine || (this.graph === track && this.graphVersion === track.version)) return;
    this.graph = track;
    this.graphVersion = track.version;
    this.occupiedKept = null;
    if (this.tilesOfPath) this.tilesOfPath.w = -1;
  }
  /**
   * The key this train holds tile (x, y) by, `y * w + x` but where its line passes over another
   * there (`TrackGraph.overpass`): then it is on a level of its own (`y` past the map), and meets
   * nothing on the line below. `alongX` says which way it runs there, which tells the two apart
   * where a line passes over its own kind; without it the train's own way over the tile does.
   */
  tileKey(x: number, y: number, w: number, alongX?: boolean): number {
    const key = y * w + x;
    if (!this.graph || !this.graph.overpass(x, y)) return key;
    const piece = this.graph.get(x, y)!,
      pass = passingOver(piece);
    if (!pass || pass.line !== this.upperLine) return key;
    if (pass.lower === pass.line) {
      const way = alongX ?? this.wayOver(x, y);
      if (way === undefined || way !== runsAlongX(piece.links[pass.link][0])) return key;
    }
    return key + w * this.graph.h;
  }
  /** Does the train run along x over tile (x, y)? From its path, then the trail behind it. */
  private wayOver(x: number, y: number): boolean | undefined {
    for (const p of this.pathPts) if (p.seg.x === x && p.seg.y === y) return runsAlongX(p.seg.in);
    for (const s of this.shunt ?? []) if (s.x === x && s.y === y) return runsAlongX(s.in);
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const s = this.trail[i].seg;
      if (s.x === x && s.y === y) return runsAlongX(s.in);
    }
    return undefined;
  }
  /** The row, on its own level, of the tile the trail holds in column (x, y). */
  private rowOf(x: number, y: number) {
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const s = this.trail[i].seg;
      if (s.x === x && surfaceY(s.y) === y) return s.y;
    }
    return y;
  }
  /** `tileKey` of the tile under a pose, on the level the train is on there. */
  private poseKey(p: CarPose, w: number) {
    const x = Math.floor(p.x + 0.5);
    return this.tileKey(x, this.rowOf(x, Math.floor(p.y + 0.5)), w, headsX(p.heading));
  }
  /** `tileKey` under the point `p`, `arc` along the trail: its level is the trail's there. */
  private keyAt(p: CarPose, arc: number, w: number) {
    const x = Math.floor(p.x + 0.5),
      y = Math.floor(p.y + 0.5),
      i = Math.min(reach(this.trailCum, arc), this.trail.length - 1),
      a = this.trail[Math.max(0, i - 1)].seg,
      b = this.trail[i].seg,
      at = [a, b].find((s) => s.x === x && surfaceY(s.y) === y);
    return this.tileKey(x, at ? at.y : y + b.y - surfaceY(b.y), w, headsX(p.heading));
  }
  /**
   * The level vehicle `i` of the consist (as `poses` lists them) is on: 0 the ground and the ramps,
   * -1 below, 1 and 2 the bridge tiers (`levelOf`).
   */
  levelAt(i: number): number {
    const p = this.poses[i];
    return p ? levelOf(this.rowOf(Math.floor(p.x + 0.5), Math.floor(p.y + 0.5))) : 0;
  }
  /** Is vehicle `i` below the ground? */
  belowAt(i: number): boolean {
    return this.levelAt(i) < 0;
  }
  /** Is its head below the ground? What it sounds like and whether it is seen go by this. */
  get headBelow(): boolean {
    const head = this.headSeg;
    return !!head && isBelow(head.y);
  }
  /** Tile keys (`tileKey`) under the consist. Shared until the train moves: read only. */
  occupancyKeys(w: number): readonly number[] {
    const trail = this.trail;
    const n = trail.length;
    const kept = this.occupiedKept;
    if (
      kept &&
      kept.w === w &&
      kept.trail === trail &&
      kept.n === n &&
      kept.last === trail[n - 1] &&
      kept.length === this.length
    )
      return kept.keys;
    const keys: number[] = [];
    // the points `occupancyPoints` lists, each read as it is sampled
    const total = this.trailCum[this.trailCum.length - 1] ?? 0;
    const len = Math.min(total, this.length);
    if (trail.length) {
      const p = OCCUPANCY_POINT;
      for (let s = 0; s <= len + 1e-6; s += 0.5) {
        const arc = total - Math.min(s, len);
        this.sampleTrailInto(arc, p);
        const k = this.keyAt(p, arc, w);
        if (!keys.includes(k)) keys.push(k);
      }
      this.sampleTrailInto(total - len, p);
      const k = this.keyAt(p, total - len, w);
      if (!keys.includes(k)) keys.push(k);
    }
    this.occupiedKept = {
      w,
      trail,
      n,
      last: trail[n - 1],
      length: this.length,
      keys,
    };
    return keys;
  }
  /** What the kept `occupancyKeys` were worked out from: several passes of a tick ask for them. */
  private occupiedKept: {
    w: number;
    trail: TrailPoint[];
    n: number;
    last: TrailPoint | undefined;
    length: number;
    keys: number[];
  } | null = null;
  // ------------------------------------------------------------ fuel
  /** Tanks are pooled per type over every unit (a standby unit's tank is filled and kept). */
  private sumBy(type: LocoType, f: (l: LocoSlot) => number) {
    let sum = 0;
    for (const l of this.locos) if (l.def.type === type) sum += f(l);
    return sum;
  }
  /** Only the pulling units burn. */
  private burnBy(type: LocoType, f: (l: LocoSlot) => number) {
    let sum = 0;
    for (const l of this.locos) if (l.def.type === type && l.engaged) sum += f(l);
    return sum;
  }
  get coalCap() {
    return this.sumBy('steam', fuelCapOf) * tender() + this.cartCap('coal');
  }
  get oilCap() {
    return this.sumBy('diesel', fuelCapOf) + this.cartCap('fuel');
  }
  get waterCap() {
    return this.sumBy('steam', waterCapOf) * tender();
  }
  /** Power the battery carts can hold for an electric. */
  get batteryCap() {
    return this.cartCap('battery');
  }
  get coalRate() {
    return (
      this.burnBy('steam', fuelPerTileOf) *
      rules.runningCostMul *
      this.cartSaving('coal') *
      researchMul('machine')
    );
  }
  get oilRate() {
    return (
      this.burnBy('diesel', fuelPerTileOf) *
      rules.runningCostMul *
      this.cartSaving('fuel') *
      (this.maintaining && this.hasMendSkill('thrifty') ? MEND.fuel : 1) *
      researchMul('machine')
    );
  }
  get waterRate() {
    return (
      this.burnBy('steam', waterPerTileOf) *
      rules.runningCostMul *
      feedwater() *
      researchMul('machine')
    );
  }
  get powerRate() {
    return (
      this.burnBy('electric', powerPerTileOf) *
      rules.runningCostMul *
      this.cartSaving('battery') *
      researchMul('machine')
    );
  }
  get hasSteam() {
    return this.coalCap > 0;
  }
  get hasDiesel() {
    return this.oilCap > 0;
  }
  get hasElectric() {
    return this.locos.some((l) => drawsWire(l.def));
  }
  // ------------------------------------------------------------ fuel rods
  /** whether the last draw found rods (not saved: the next tick draws again) */
  private rodsIn = true;
  /** An atomic engine of the consist stands for want of fuel rods. */
  get outOfRods() {
    return !this.rodsIn && this.locos.some((l) => isAtomic(l.def));
  }
  /**
   * The store the rods come from: the home depot's and what it draws on. A train with no depot
   * (a map built without one) takes them from the store the player looks at.
   */
  private rodStore(ctx: TickCtx): ResourceStore | null {
    const stores = ctx.stores;
    const depot = this.depotId === null ? undefined : ctx.builder.stationById(this.depotId);
    return stores.drawsFrom((depot && stores.dockOf(depot)) || stores.selected);
  }
  /**
   * Every atomic engine of the train uses its rods evenly over the week, pulling or standing. With
   * none left it has no power until some arrive.
   */
  private burnRods(gdt: number, ctx: TickCtx) {
    let perWeek = 0;
    for (const l of this.locos) perWeek += l.def.rodsPerWeek ?? 0;
    // `rodsPerWeek` is what a Normal game uses: the fuel rule scales it from there
    const mul = rules.runningCostMul / DEFAULT_RULES.runningCostMul;
    const want = (perWeek * mul * gdt) / weekSeconds();
    if (want <= 0) {
      if (gdt > 0) this.rodsIn = true;
      return;
    }
    const got = this.rodStore(ctx)?.take(ROD, want) ?? 0;
    this.rodsIn = got > want / 2;
    if (got > 0) bump(this.trip.fuel, ROD, got);
  }
  /** Lowest tank as a fraction of its capacity (1 for pure electric). */
  get tankFraction() {
    // the least full of the tanks the consist has (Math.min, so NaN wins as it did)
    let f = Infinity;
    let tanks = 0;
    if (this.coalCap > 0) {
      f = Math.min(f, this.coal / this.coalCap);
      tanks++;
    }
    if (this.waterCap > 0) {
      f = Math.min(f, this.water / this.waterCap);
      tanks++;
    }
    if (this.oilCap > 0) {
      f = Math.min(f, this.oil / this.oilCap);
      tanks++;
    }
    return tanks ? f : 1;
  }
  /** Economy mode: a tank is low, so the train crawls and burns proportionally less. */
  get eco() {
    return this.tankFraction < ECO_BELOW;
  }
  /** The whole consist is on the bridge until its rear leaves it. */
  bridgeSpeed(track: TrackGraph) {
    let factor = 1;
    for (const k of this.occupancyKeys(track.w)) {
      // a train passing over is carried by nothing under it
      if (k >= track.w * track.h) continue;
      const cap = track.get(k % track.w, Math.floor(k / track.w))?.bridgeCapacity;
      if (cap && slowsOnBridge(this.mass, cap)) factor = Math.min(factor, BRIDGE_SLOW_FACTOR);
    }
    return factor;
  }
  /**
   * The engine whose second end car closes the train at its tail (a push-pull set), or null. The
   * tail comes last in `vehicleSpecs` and the poses, after the wagons; it is not in `locos`.
   */
  get tailDef(): LocoDef | null {
    const lead = this.locos[0].def;
    return lead.pushPull ? lead : null;
  }
  /** Where the end that leads stands in the poses: the first vehicle, or a push-pull set's tail. */
  get leadIndex(): number {
    return this.reversed && this.tailDef ? this.vehicleSpecs.length - 1 : 0;
  }
  /**
   * Pushing the consist backwards is slow; a heavy train is slower still. A push-pull set has a
   * cab at either end and loses nothing.
   */
  get reverseFactor() {
    if (this.tailDef) return 1;
    const load = this.power > 0 ? Math.min(1, this.weight / this.power) : 1;
    return 0.7 - 0.35 * load;
  }
  /** Tiles the current tanks last for (Infinity for pure electric). */
  get rangeTiles() {
    const r: number[] = [];
    if (this.coalRate > 0) r.push(this.coal / this.coalRate);
    if (this.waterRate > 0) r.push(this.water / this.waterRate);
    if (this.oilRate > 0) r.push(this.oil / this.oilRate);
    return r.length ? Math.min(...r) : Infinity;
  }
  /**
   * Speed ceiling the wire under the head allows the consist's collectors, or null when no
   * electric unit can draw from what is there (bare rails, dead wire, wrong collector).
   */
  wireCeiling(ctx: TickCtx): number | null {
    const head = this.headTile;
    // the tube carries its own current while a Tube Terminal on its line is on the grid
    if (this.pod)
      return head &&
        tubeLive(ctx.track, ctx.builder.stations, head.x, head.y, ctx.onGrid ?? ctx.powered)
        ? Infinity
        : null;
    // a guideway is its own supply: no wire to hang, no ceiling
    // (under the tube the guideway is the second line of a crossing)
    if (this.locoDef.gauge === 'maglev' && head) {
      const piece = ctx.track.get(head.x, head.y);
      if (piece?.cls === 'maglev' || piece?.cls2 === 'maglev') return Infinity;
    }
    if (!head || !ctx.powered(head.x, head.y)) return null;
    const kind = ctx.supplyAt(head.x, head.y);
    if (!kind) return null;
    let best: number | null = null;
    for (const l of this.locos) {
      if (!drawsWire(l.def)) continue;
      const c = collectorCeiling(l.def.collector, kind);
      if (c !== null && (best === null || c > best)) best = c;
    }
    return best;
  }
  /** Is the head on live track with power to draw? */
  private onWire(ctx: TickCtx) {
    return this.wireCeiling(ctx) !== null && ctx.stores.grid.get('power') > 0.1;
  }
  /**
   * Which units pull. A unit in a working mode pulls while it has usable power (fuel and water,
   * oil, or the wire or a charged battery); when none of them has any, the first standby unit
   * that does steps in, and steps back the moment a working unit recovers.
   */
  refreshModes(ctx: TickCtx) {
    const wired = this.onWire(ctx);
    let any = false;
    for (const l of this.locos)
      if (l.mode !== 'standby') {
        l.engaged = this.hasPowerFor(l, wired);
        any ||= l.engaged;
      }
    let promoted = false;
    for (const l of this.locos)
      if (l.mode === 'standby') {
        l.engaged = !any && !promoted && this.hasPowerFor(l, wired);
        promoted ||= l.engaged;
      }
  }
  /** Does the unit have what it burns: fuel and water, oil, or the wire or a charged battery? */
  private hasPowerFor(l: LocoSlot, wired: boolean) {
    if (isAtomic(l.def)) return this.rodsIn;
    return l.def.type === 'steam'
      ? this.coal > 1e-6 && this.water > 1e-6
      : l.def.type === 'diesel'
        ? this.oil > 1e-6
        : wired || this.battery > 1e-6;
  }
  /** What a train without current says: a pod's tube may be dead, else the grid is. */
  private powerNote(ctx: TickCtx): string {
    return this.pod && this.wireCeiling(ctx) === null
      ? ENGLISH.trainNote.noTubePower
      : ENGLISH.trainNote.noPower;
  }
  /** Why the train cannot move right now, or null. */
  fuelProblem(ctx: TickCtx, step: number): 'noFuel' | 'noPower' | null {
    this.refreshModes(ctx);
    if (this.eco) step *= ECO_MUL;
    let engaged = false;
    for (const l of this.locos) engaged ||= l.engaged;
    if (!engaged) return drawsWire(this.locoDef) ? 'noPower' : 'noFuel';
    if (this.coalRate > 0 && this.coal < this.coalRate * step) return 'noFuel';
    if (this.waterRate > 0 && this.water < this.waterRate * step) return 'noFuel';
    if (this.oilRate > 0 && this.oil < this.oilRate * step) return 'noFuel';
    if (this.powerRate > 0) {
      const need = this.powerRate * step;
      const head = this.headTile;
      const wired = !!head && this.wireCeiling(ctx) !== null;
      if ((wired ? Math.max(ctx.stores.grid.get('power'), this.battery) : this.battery) < need)
        return 'noPower';
    }
    return null;
  }
  /**
   * Whether a station can fill this consist's fuel tanks: a coaling stage no diesel's, a Fuel Pump
   * no steam engine's, a depot or a warehouse every one.
   */
  fuelsAt(s: Station) {
    return (
      s.refuelsFuel && (!this.hasSteam || s.refuelsCoal) && (!this.hasDiesel || s.refuelsLiquid)
    );
  }
  /**
   * Fill tanks from what a store holds: coal, oil or diesel, water, and power for the
   * battery (only the grid holds power: `fillUp` charges the battery there). `fuel` fills them
   * all; `coal` and `liquid` say so for one kind of tank (a coaling stage, a Fuel Pump). `mul` > 1
   * charges extra (emergency delivery). With Wood Firing or Oil Firing researched, coal tanks
   * take coal in stock, then wood, then the diesels' fuel, and only then coal the store buys.
   */
  refuel(store: ResourceStore, opts: Fill, mul = 1) {
    const taken: Record<string, number> = {};
    const coalTarget = this.coalCap * (opts.fuelFrac ?? 1);
    const stoke = (opts.coal ?? opts.fuel) && this.coalCap > 0;
    const wood = hasResearch('wood_firing');
    const oilFired = hasResearch('oil_firing');
    if (stoke && (wood || oilFired)) {
      this.shovel(store, 'coal', 1, coalTarget, mul, taken, true);
      if (wood) this.shovel(store, 'wood', WOOD_PER_COAL, coalTarget, mul, taken, true);
    } else if (stoke) this.shovel(store, 'coal', 1, coalTarget, mul, taken);
    const oilTarget = this.oilCap * (opts.fuelFrac ?? 1);
    if ((opts.liquid ?? opts.fuel) && this.oilCap > 0 && this.oil < oilTarget - 1e-6) {
      const liquid = dieselFuelId();
      const got = store.take(liquid, (oilTarget - this.oil) * mul) / mul;
      this.oil = Math.min(this.oilCap, this.oil + got);
      if (got > 0) {
        this.oilKind = liquid;
        taken[liquid] = got;
      }
    }
    // after the diesel tanks, which can burn nothing else; then coal the store would buy
    if (stoke && (wood || oilFired)) {
      if (oilFired)
        this.shovel(store, dieselFuelId(), LIQUID_PER_COAL, coalTarget, mul, taken, true);
      this.shovel(store, 'coal', 1, coalTarget, mul, taken);
    }
    const waterTarget = this.waterCap * (opts.waterFrac ?? 1);
    if (opts.water && this.waterCap > 0 && this.water < waterTarget - 1e-6) {
      const got = store.take('water', (waterTarget - this.water) * mul) / mul;
      this.water = Math.min(this.waterCap, this.water + got);
      if (got > 0) taken.water = got;
    }
    const batteryTarget = this.batteryCap * (opts.fuelFrac ?? 1);
    if (opts.fuel && this.batteryCap > 0 && this.battery < batteryTarget - 1e-6) {
      const got = store.take('power', (batteryTarget - this.battery) * mul) / mul;
      this.battery = Math.min(this.batteryCap, this.battery + got);
      if (got > 0) taken.power = got;
    }
    return taken;
  }
  /**
   * Fire the coal tanks up to `target` with `id`, `per` units of it to one of coal. `stockOnly`
   * takes what the store holds and buys nothing.
   */
  private shovel(
    store: ResourceStore,
    id: string,
    per: number,
    target: number,
    mul: number,
    taken: Record<string, number>,
    stockOnly = false,
  ) {
    if (this.coal >= target - 1e-6) return;
    const want = (target - this.coal) * per * mul;
    const got = store.take(id, stockOnly ? Math.min(want, store.get(id)) : want);
    if (got <= 0) return;
    const coal = Math.min(this.coalCap, this.coal + got / per / mul);
    if (id !== 'coal') this.fired[id] = (this.fired[id] ?? 0) + coal - this.coal;
    this.coal = coal;
    taken[id] = (taken[id] ?? 0) + got / mul;
  }
  /**
   * Fill up at a store: the tanks from it (`refuel`), the battery from the grid, and the crew
   * settles what it owes there (`settle`). Returns what was taken.
   */
  fillUp(store: ResourceStore, grid: ResourceStore, what: Fill, mul = 1) {
    const taken = this.refuel(store, what, mul);
    if (what.fuel && this.batteryCap > 0)
      for (const [k, v] of Object.entries(
        this.refuel(grid, { fuel: true, water: false, fuelFrac: what.fuelFrac }, mul),
      ))
        taken[k] = (taken[k] ?? 0) + v;
    this.settle(store);
    return taken;
  }
  /**
   * Give the tanks' contents back (recall): fuel and water to the store, up to its caps, the
   * battery to the grid. What does not fit is lost.
   */
  /** Pour what is in this train's tanks into another's, as far as they take it. */
  handTanksTo(next: Train) {
    const coal = Math.max(0, Math.min(this.coal, next.coalCap - next.coal));
    const water = Math.max(0, Math.min(this.water, next.waterCap - next.water));
    const battery = Math.max(0, Math.min(this.battery, next.batteryCap - next.battery));
    const oil =
      next.oilKind === this.oilKind ? Math.max(0, Math.min(this.oil, next.oilCap - next.oil)) : 0;
    next.coal += coal;
    next.water += water;
    next.battery += battery;
    next.oil += oil;
    // what was fired in coal's place goes first, as it burns first, and stays what it is
    let fired = coal;
    for (const id in this.fired) {
      const part = Math.min(fired, this.fired[id]);
      fired -= part;
      if (part > 0) next.fired[id] = (next.fired[id] ?? 0) + part;
      if (this.fired[id] - part <= 1e-9) delete this.fired[id];
      else this.fired[id] -= part;
    }
    this.coal -= coal;
    this.water -= water;
    this.battery -= battery;
    this.oil -= oil;
  }
  drainTo(store: ResourceStore | null, grid: ResourceStore) {
    if (store) {
      let coal = this.coal;
      for (const id in this.fired) {
        const part = Math.min(coal, this.fired[id]);
        coal -= part;
        if (part > 0) store.add(id, part * (id === 'wood' ? WOOD_PER_COAL : LIQUID_PER_COAL));
      }
      if (coal > 0) store.add('coal', coal);
      if (this.oil > 0) store.add(this.oilKind, this.oil);
      if (this.water > 0) store.add('water', this.water);
    }
    if (this.battery > 0) grid.add('power', this.battery);
    this.coal = this.oil = this.water = this.battery = 0;
    this.fired = {};
  }
  /** Burn `n` units out of the coal tank, what was fired in coal's place first. */
  private burnCoal(n: number) {
    this.coal -= n;
    for (const id in this.fired) {
      const part = Math.min(n, this.fired[id]);
      n -= part;
      if (this.fired[id] - part <= 1e-9) delete this.fired[id];
      else this.fired[id] -= part;
    }
  }
  /**
   * Food and sand the train owes: its crew eats `rules.wheatPerCrew` a week each, and in the full
   * production chain it spreads sand on every tile it runs. Both are taken at the next store it
   * fills up at (`settle`), and from a worker as it finishes a job or waits (`payCrew`).
   */
  owed = { food: 0, sand: 0 };
  /** Food the crew eats in a game day. */
  get dailyFood() {
    return (this.crew * rules.wheatPerCrew * daySeconds()) / weekSeconds();
  }
  /** It owes more than a day of its crew's food: it runs at FAMINE_SPEED_MUL until fed. */
  get hungry() {
    return this.owed.food > this.dailyFood;
  }
  /**
   * Pay what is owed at a store: it gives the food owed, as much of it as it holds or buys, and the
   * sand owed, as much of it as it holds, and the debt is cleared.
   */
  settle(store: ResourceStore) {
    store.take('food', this.owed.food);
    store.take('sand', Math.min(this.owed.sand, store.get('sand')));
    this.owed = { food: 0, sand: 0 };
  }
  get headTile(): { x: number; y: number } | null {
    const p = this.trail[this.trail.length - 1];
    return p ? { x: p.seg.x, y: p.seg.y } : null;
  }
  /** Track segment under the leading car, the start of any path search from here. */
  get headSeg(): PathSegment | null {
    return this.trail[this.trail.length - 1]?.seg ?? null;
  }
  get headPos(): Vec2 | null {
    const p = this.trail[this.trail.length - 1];
    return p ? { x: p.x, y: p.y } : null;
  }
  totalCargo() {
    return this.wagons.reduce((a, w) => a + w.amount, 0);
  }

  // ------------------------------------------------------------ placement
  /**
   * Place the train stopped on a track tile entered by `entry`, its head halfway across facing
   * on, and its cars back along a trail that reaches SPAWN_REACH past the rear however the track
   * behind it winds (`trackBehind`).
   */
  spawnAt(track: TrackGraph, x: number, y: number, entry: Dir) {
    this.layOn(track);
    const piece = track.get(x, y);
    if (!piece) return false;
    const exits = track.exits(x, y, entry);
    const out = exits.find((e) => e === (entry + 2) % 4) ?? exits[0];
    if (out === undefined) return false;
    const seg: PathSegment = { x, y, in: entry, out };
    const { back, need, laid } = trackBehind(track, seg, this.length);
    this.trail = [];
    this.trailCum = [];
    this.trailLen = [];
    this.trailLenOf = this.trail;
    // the consist stands behind the gate: where the rails end (inside the shed) a straight
    // virtual run carries the rest of the cars, hidden under the shed until they roll out
    const first = back[0] ?? seg;
    const firstPts = track.segGeom(first.x, first.y, first.in, first.out, first.route).pts;
    // the trail lies at real positions; its segments say which level they are on
    const p0 = { x: first.x + firstPts[0].x, y: surfaceY(first.y) + firstPts[0].y };
    const behind = need - laid;
    const dx = DIR_DX[first.in];
    const dy = DIR_DY[first.in];
    for (let d = Math.ceil(behind / 0.125); d >= 1; d--)
      this.pushTrail({ x: p0.x + dx * d * 0.125, y: p0.y + dy * d * 0.125, seg: first });
    for (const s of [...back, seg]) {
      const pts = track.segGeom(s.x, s.y, s.in, s.out, s.route).pts;
      const upto = s === seg ? Math.floor(pts.length / 2) + 1 : pts.length;
      for (let i = 0; i < upto; i++)
        this.pushTrail({ x: s.x + pts[i].x, y: surfaceY(s.y) + pts[i].y, seg: s });
    }
    this.reversed = false;
    this.speed = 0;
    this.pathPos = 0;
    this.path = null;
    this.updatePoses();
    this.capturePoses();
    return true;
  }

  /**
   * Rebuild the trail (car positions and travel direction) from a save: `[x, y, tile x, tile y,
   * in, out]` per point, and since v14 the route of a multi-tile piece the point lies on.
   */
  restoreTrail(points: number[][], reversed: boolean) {
    this.trail = [];
    this.trailCum = [];
    this.trailLen = [];
    this.trailLenOf = this.trail;
    const segs = new Map<string, PathSegment>();
    for (const [x, y, sx, sy, sin, sout, route] of points) {
      const key = `${sx},${sy},${sin},${sout},${route}`;
      let seg = segs.get(key);
      if (!seg) {
        seg = { x: sx, y: sy, in: sin as Dir, out: sout as Dir };
        if (route !== undefined) seg.route = route;
        segs.set(key, seg);
      }
      const last = this.trail[this.trail.length - 1];
      const d = last ? Math.hypot(x - last.x, y - last.y) : 0;
      this.trailCum.push(last ? this.trailCum[this.trailCum.length - 1] + d : 0);
      this.trailLen.push(d);
      this.trail.push({ x, y, seg });
    }
    this.reversed = reversed;
    this.speed = 0;
    this.path = null;
    this.updatePoses();
    this.capturePoses();
  }

  /** Take the current poses as the ones the renderer interpolates from. */
  capturePoses() {
    this.prevPoses = this.poses.map((p) => ({ ...p }));
    if (this.bodiesBefore !== this.bodiesNow) this.bodiesSpare = this.bodiesBefore;
    this.bodiesBefore = this.bodiesNow;
  }

  private pushTrail(p: TrailPoint) {
    const last = this.trail[this.trail.length - 1];
    if (last) {
      const d = hypot2(p.x - last.x, p.y - last.y);
      if (d < 1e-6) {
        last.seg = p.seg;
        return;
      }
      this.trailCum.push(this.trailCum[this.trailCum.length - 1] + d);
      this.trailLen.push(d);
    } else {
      this.trailCum.push(0);
      this.trailLen.push(0);
    }
    this.trail.push(p);
    // trim
    const total = this.trailCum[this.trailCum.length - 1];
    const keep = this.length + 2;
    while (this.trail.length > 2 && total - this.trailCum[1] > keep) {
      this.trail.shift();
      this.trailCum.shift();
      this.trailLen.shift();
    }
  }

  private sampleTrail(arc: number): CarPose {
    return this.sampleTrailInto(arc, { x: 0, y: 0, heading: 0 });
  }
  /** `sampleTrail`, written into `out` (which is returned): for the callers that keep no pose. */
  private sampleTrailInto(arc: number, out: CarPose): CarPose {
    const cum = this.trailCum;
    const pts = this.trail;
    if (!pts.length) {
      out.x = 0;
      out.y = 0;
      out.heading = 0;
      return out;
    }
    if (arc <= 0 || pts.length === 1) {
      out.heading = pts.length > 1 ? Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) : 0;
      out.x = pts[0].x;
      out.y = pts[0].y;
      return out;
    }
    const i = reach(cum, arc);
    if (i >= cum.length) {
      const n = pts.length - 1;
      out.heading = Math.atan2(pts[n].y - pts[n - 1].y, pts[n].x - pts[n - 1].x);
      out.x = pts[n].x;
      out.y = pts[n].y;
      return out;
    }
    const t = (arc - cum[i - 1]) / (cum[i] - cum[i - 1]);
    const a = pts[i - 1];
    const b = pts[i];
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.heading = Math.atan2(b.y - a.y, b.x - a.x);
    return out;
  }

  updatePoses() {
    const specs = this.vehicleSpecs;
    // poses follow from the trail, the direction and the bodies alone: with none of them changed
    // since the last call (a standing train) they are the ones already there
    const trail = this.trail;
    const kept = this.posedFor;
    if (
      kept &&
      kept.trail === trail &&
      kept.n === trail.length &&
      kept.first === trail[0] &&
      kept.last === trail[trail.length - 1] &&
      kept.reversed === this.reversed &&
      sameSpecs(kept.specs, specs)
    )
      return;
    // the lengths between trail points, kept with the trail (`pushTrail`); worked out again for a
    // trail set some other way
    if (this.trailLenOf !== trail || this.trailLen.length !== trail.length) {
      this.trailLen = trail.map((p, i) =>
        i ? Math.hypot(p.x - trail[i - 1].x, p.y - trail[i - 1].y) : 0,
      );
      this.trailLenOf = trail;
    }
    this.poses = consistCentres(trail, this.trailLen, specs, this.reversed);
    // written over the record nothing reads any more: the newest one, unless it is also the one
    // before, else the one the last capture let go of
    let next = this.bodiesNow !== this.bodiesBefore ? this.bodiesNow : this.bodiesSpare;
    if (next?.owner !== this || next === this.bodiesBefore) next = new PosedBodies(this);
    next.hold(trail, this.trailLen, specs, this.reversed);
    this.bodiesNow = next;
    this.posedFor = {
      trail,
      n: trail.length,
      first: trail[0],
      last: trail[trail.length - 1],
      reversed: this.reversed,
      specs,
    };
  }
  /** What the current poses were worked out from (`updatePoses`). */
  private posedFor: {
    trail: TrailPoint[];
    n: number;
    first: TrailPoint | undefined;
    last: TrailPoint | undefined;
    reversed: boolean;
    specs: VehicleSpec[];
  } | null = null;

  /** Facing index (of 24) for a car (loco faces backwards when pushed). */
  facingOf(_carIndex: number, pose: CarPose) {
    return facingOf(pose.heading + (this.reversed ? Math.PI : 0));
  }

  // ------------------------------------------------------------ routing
  /** The tiles the train is bound for: its job's, or the platforms of its stop or detour. */
  private boundTiles(builder: Builder): { x: number; y: number }[] {
    if (this.boundForWork) {
      const to = this.maint ?? this.parkAt;
      return to ? [to] : [];
    }
    const id = this.detour ?? this.route[this.routeIndex % this.route.length];
    const target = builder.stationById(id);
    return target ? builder.platformTiles(target) : [];
  }
  /** Try to path to the next station. Returns false when nothing is reachable. */
  dispatch(
    track: TrackGraph,
    builder: Builder,
    map: GameMap,
    avoid?: (x: number, y: number) => boolean,
    mode: 'auto' | 'forward' | 'reverse' = 'auto',
  ): boolean {
    if ((this.route.length === 0 && !this.maintaining) || !this.trail.length) return false;
    this.serviceStop = null;
    const plat = this.boundTiles(builder);
    if (!plat.length) {
      const target = this.boundForWork
        ? undefined
        : builder.stationById(this.detour ?? this.route[this.routeIndex % this.route.length]);
      if (target) this.lastMessage = ENGLISH.trainNote.noPlatform(target.storedName);
      return false;
    }
    const targetSet = new Set(plat.map((p) => p.y * track.w + p.x));
    const isTarget = (x: number, y: number) => targetSet.has(y * track.w + x);
    const head = this.trail[this.trail.length - 1];
    const seg = head.seg;
    // already there?
    if (isTarget(seg.x, seg.y)) {
      this.path = null;
      return true;
    }
    let path =
      mode === 'reverse'
        ? null
        : this.pathTo(track, { x: seg.x, y: seg.y, in: seg.in }, isTarget, 100000, avoid);
    if (!path && mode === 'auto' && avoid) {
      // a forward route exists but other trains stand on it: keep facing forward and let the
      // traffic control hold us, rather than turning the consist around
      const busy = this.pathTo(track, { x: seg.x, y: seg.y, in: seg.in }, isTarget, 100000);
      if (busy) path = busy;
    }
    if (!path && mode !== 'forward') {
      // Preview from the actual rear. A failed search must never flip or relocate the consist.
      const reversed = this.reversedTrail();
      const rear = reversed.trail[reversed.trail.length - 1]?.seg;
      if (rear) {
        if (isTarget(rear.x, rear.y)) {
          this.reverseConsist();
          this.path = null;
          this.trackVersion = track.version;
          return true;
        }
        const alt = this.pathTo(
          track,
          { x: rear.x, y: rear.y, in: rear.in },
          isTarget,
          100000,
          avoid,
        );
        if (alt) {
          this.reverseConsist();
          path = alt;
        }
      }
    }
    if (!path && this.standsOnPlatform(track, targetSet)) {
      // No way to a platform tile ahead or behind, and the train stands with its body on one: a
      // long consist at one station covers the platform of the next, and a search cannot reach a
      // tile under the train itself (forward it only runs on from the head, and a back-up search
      // starts from the rear, past it), so it would stand in `noRoute` for good. Loading asks for
      // no wagon at a given place on the platform, only that the train stands on it. Only a train
      // at rest and only when no way exists: one under way that merely passes over a platform has
      // not arrived, and a train that can run to its stop still does.
      this.path = null;
      return true;
    }
    if (!path) {
      if (mode === 'auto') this.noteBar(track, isTarget);
      return false;
    }
    if (tellsNoWay(this.lastMessage)) this.lastMessage = '';
    this.setPath(path, map, track, builder);
    this.trackVersion = track.version;
    return true;
  }
  /**
   * The train found no way to its stop. When track leads there all the same, note the first piece
   * that bars it: of a line its class may not use, or a bridge too weak for it.
   */
  private noteBar(track: TrackGraph, isTarget: (x: number, y: number) => boolean) {
    const ends = [this.trail, this.reversedTrail().trail].flatMap((trail) => {
      const seg = trail[trail.length - 1]?.seg;
      return seg ? [{ x: seg.x, y: seg.y, in: seg.in }] : [];
    });
    const sound = (p: TrackPiece) => p.wear.health > 0;
    const way = findPath(track, ends, isTarget, 100000, undefined, sound);
    if (tellsNoWay(this.lastMessage)) this.lastMessage = '';
    for (const { x, y, in: entry } of way ?? []) {
      const p = track.get(x, y);
      if (!p || this.fits(p, entry)) continue;
      const cls = pieceClassFor(p, entry);
      this.lastMessage = this.access.classes.has(cls)
        ? ENGLISH.trainNote.bridgeBars(p.bridgeCapacity!)
        : ENGLISH.trainNote.lineBars(ENGLISH.toolbar.trackClass[cls]);
      return;
    }
  }

  /** Whether the train is at rest with some part of its body on one of the platform tiles. */
  private standsOnPlatform(track: TrackGraph, tiles: ReadonlySet<number>): boolean {
    return this.speed < STANDING && this.occupancyKeys(track.w).some((k) => tiles.has(k));
  }

  /**
   * The trail turned round at the rear end, which becomes the head: the points from the head back
   * to the rear end, each crossing reversed. The new head sets off from the tile the rear end
   * stands on (`crossingBehind`).
   */
  private reversedTrail() {
    const total = this.trailCum[this.trailCum.length - 1];
    const newHeadArc = Math.min(total, this.length); // arc behind head of the rear end
    const pts = [...this.trail].reverse();
    const cumR = pts.map((_, i) => total - this.trailCum[this.trail.length - 1 - i]);
    const flip = (s: PathSegment): PathSegment => ({ x: s.x, y: s.y, in: s.out, out: s.in });
    // truncate at newHeadArc
    const nt: TrailPoint[] = [];
    const nc: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      if (cumR[i] <= newHeadArc) {
        nt.push({ ...pts[i], seg: flip(pts[i].seg) });
        nc.push(cumR[i]);
      } else {
        const prev = i > 0 ? pts[i - 1] : pts[i];
        const pc = i > 0 ? cumR[i - 1] : 0;
        const t = (newHeadArc - pc) / Math.max(1e-6, cumR[i] - pc);
        nt.push({
          x: prev.x + (pts[i].x - prev.x) * t,
          y: prev.y + (pts[i].y - prev.y) * t,
          seg: flip(pts[i].seg),
        });
        nc.push(newHeadArc);
        break;
      }
    }
    const rear = this.crossingBehind(newHeadArc);
    if (rear && nt.length) nt[nt.length - 1].seg = flip(rear);
    return { trail: nt, cum: nc };
  }

  /**
   * The crossing of the tile under the trail `back` behind the head: the tile the point there lies
   * in, or for a point on a tile edge (within `EDGE_SLACK`) the tile beyond it, away from the head,
   * where a rear end stands and `onwardTest` counts from. A point of the trail on an edge may carry
   * either tile (`spawnAt` gives it the one nearer the head, `layTrail` the one farther), so the
   * tile is read from where the point lies, and its crossing from the nearest point of the trail
   * within a tile and a half that carries that tile; failing one, from the point just beyond.
   * A train turned round where it stands has a trail that starts at its rear end (`reversedTrail`
   * cuts it there), so a point short of the trail's start is read on along its first chord.
   */
  private crossingBehind(back: number): PathSegment | undefined {
    const pts = this.trail;
    const cum = this.trailCum;
    if (!pts.length) return undefined;
    const end = cum[cum.length - 1] - back;
    const at = end - EDGE_SLACK;
    let p: Vec2 = this.sampleTrail(Math.max(cum[0], at));
    if (at < cum[0]) {
      // the trail may start on two points that coincide, where `reversedTrail` cut it on a point
      const q = pts.find((r) => Math.hypot(r.x - pts[0].x, r.y - pts[0].y) > 1e-6);
      if (q) {
        const a = pts[0];
        const k = (cum[0] - at) / Math.hypot(q.x - a.x, q.y - a.y);
        p = { x: a.x - (q.x - a.x) * k, y: a.y - (q.y - a.y) * k };
      }
    }
    const x = Math.floor(p.x + 0.5);
    const y = Math.floor(p.y + 0.5);
    let found: PathSegment | undefined;
    let near = 1.5;
    let beyond = 0;
    for (let i = 0; i < pts.length; i++) {
      if (cum[i] < end) beyond = i;
      const s = pts[i].seg;
      const d = Math.abs(cum[i] - at);
      if (s.x === x && surfaceY(s.y) === y && d < near) {
        found = s;
        near = d;
      }
    }
    return found ?? pts[beyond].seg;
  }

  private reverseConsist() {
    const next = this.reversedTrail();
    this.trail = next.trail;
    this.trailCum = next.cum;
    this.reversed = !this.reversed;
    this.updatePoses();
    this.capturePoses();
  }

  /**
   * Follow `path` from the head. `headRoute` is the route of a multi-tile piece the head already
   * runs along on the path's first tile, where that tile alone cannot tell the routes apart.
   */
  private setPath(
    path: PathSegment[],
    map: GameMap,
    track: TrackGraph,
    builder: Builder,
    headRoute?: number,
  ) {
    this.path = path;
    this.shortWay = false;
    const outPts: { x: number; y: number; seg: PathSegment; factor: number }[] = [];
    const cum: number[] = [];
    this.pathPts = outPts;
    this.pathCum = cum;
    let n = 0;
    let lastX = 0;
    let lastY = 0;
    track.resolveRoutes(path);
    if (headRoute !== undefined && path[0]?.route !== undefined) path[0].route = headRoute;
    for (let s = 0; s < path.length; s++) {
      const seg = path[s];
      const geom = track.segGeom(seg.x, seg.y, seg.in, seg.out, seg.route);
      const pts = geom.pts;
      const last = s === path.length - 1;
      const upto = last ? Math.floor(pts.length / 2) + 1 : pts.length;
      let factor = curveFactor(geom.radius, trackData.curveSpeed);
      // a pod runs in its tube, over the water and the hill
      // below there is no ground to ask: the line runs level
      if (seg.x !== undefined && !this.pod && !isOff(seg.y)) {
        const t = terrainAt(map, seg.x, seg.y);
        if (t === Terrain.Water && !this.upperLine && !track.get(seg.x, seg.y)?.bridgeCapacity)
          factor = Math.min(factor, trackData.bridgeSpeed);
        // inside, a train runs as on flat ground: the hill is over it
        if (t === Terrain.Hill && !builder.underground.isDug(seg.x, seg.y))
          factor = Math.min(factor, 0.85);
      }
      for (let i = 0; i < upto; i++) {
        const px = seg.x + pts[i].x;
        const py = surfaceY(seg.y) + pts[i].y;
        if (n > 0) {
          const gap = Math.hypot(lastX - px, lastY - py);
          if (gap < 1e-6) continue;
          cum.push(cum[n - 1] + gap);
        } else cum.push(0);
        outPts.push({ x: px, y: py, seg, factor });
        n++;
        lastX = px;
        lastY = py;
      }
    }
    // locate head on the first segment
    const head = this.trail[this.trail.length - 1];
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.pathPts.length; i++) {
      if (this.pathPts[i].seg !== path[0]) break;
      const a = this.pathPts[i],
        b = this.pathPts[i + 1] ?? a;
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const along = Math.max(
        0,
        Math.min(
          1,
          ((head.x - a.x) * dx + (head.y - a.y) * dy) / Math.max(1e-9, dx * dx + dy * dy),
        ),
      );
      const d = Math.hypot(a.x + dx * along - head.x, a.y + dy * along - head.y);
      if (d < bd) {
        bd = d;
        best = this.pathCum[i] + Math.hypot(dx, dy) * along;
      }
    }
    this.pathPos = best;
    this.speed = 0;
  }

  /** arc position along the current path */
  get pathProgress() {
    return this.pathPos;
  }
  /**
   * Tiles of the path from the head onwards (one entry per tile, with the arc it starts at): the
   * first from half a tile behind the head. The list is shared by every caller until the head
   * passes the next path point, so it is read-only.
   */
  pathAhead(maxTiles = Infinity): readonly AheadTile[] {
    if (!this.path) return NO_TILES;
    const from = this.firstPointFrom(this.pathPos - 0.5);
    if (from >= this.pathPts.length) return NO_TILES;
    const tiles = this.pathTiles();
    const kept = this.aheadList;
    let list: readonly AheadTile[];
    if (kept && kept.tiles === tiles && kept.from === from) list = kept.list;
    else {
      // the first entry starts at the first point ahead, which may lie inside its tile
      const run = tiles.run[from];
      const seg = this.pathPts[from].seg;
      const out: AheadTile[] = [
        { x: seg.x, y: seg.y, in: seg.in, out: seg.out, arc: this.pathCum[from] },
      ];
      for (let r = run + 1; r < tiles.tiles.length; r++) out.push(tiles.tiles[r]);
      list = out;
      this.aheadList = { tiles, from, list };
      AHEAD_RUNS.set(list, { tiles, from: run });
    }
    return maxTiles < list.length ? list.slice(0, maxTiles) : list;
  }
  /** The first path point at or beyond `arc` (`pathPts.length` when none is). */
  private firstPointFrom(arc: number) {
    const cum = this.pathCum;
    let lo = 0;
    let hi = cum.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < arc) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  /** `pathPts` grouped into runs on one segment, one per tile, rebuilt when the path changes. */
  private pathTiles(): PathTiles {
    const pts = this.pathPts;
    const kept = this.tilesOfPath;
    if (kept && kept.pts === pts && kept.n === pts.length) return kept;
    const tiles: AheadTile[] = [];
    const run = new Int32Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const seg = pts[i].seg;
      if (i === 0 || seg !== pts[i - 1].seg)
        tiles.push({ x: seg.x, y: seg.y, in: seg.in, out: seg.out, arc: this.pathCum[i] });
      run[i] = tiles.length - 1;
    }
    const built: PathTiles = {
      pts,
      n: pts.length,
      tiles,
      run,
      w: -1,
      keys: new Int32Array(0),
      key: (x, y, w, alongX) => this.tileKey(x, y, w, alongX),
    };
    this.tilesOfPath = built;
    return built;
  }
  get pathTotal() {
    return this.pathCum[this.pathCum.length - 1] ?? 0;
  }

  private factorAt(arc: number) {
    const i = Math.min(reach(this.pathCum, arc), this.pathCum.length) - 1;
    const p = this.pathPts[Math.min(i + 1, this.pathPts.length - 1)];
    let f = p.factor;
    if (p.seg && p.factor === 1) {
      // straight through a switch
      f = 1;
    }
    return f;
  }

  /**
   * Validate the remaining path after a track edit (or `path`, before following it). A piece the
   * head has run past may have failed: only the tail is on it, and the crawl sees to the tail.
   */
  pathStillValid(track: TrackGraph, path = this.path): boolean {
    if (!path) return true;
    const head = path === this.path && this.headSeg ? path.indexOf(this.headSeg) : -1;
    return path.every(
      (s, i) =>
        track.opensTo(s.x, s.y, s.in) &&
        track.opensTo(s.x, s.y, s.out) &&
        (i < head || this.canUse(track.get(s.x, s.y)!, s.in)),
    );
  }

  /**
   * A train standing on a failed piece runs off it: on over every failed piece in a row, then over
   * sound track until the whole train is clear, the way its path goes where it can, and stops
   * there to look for a way on (`noRoute`). It never runs from sound track onto a failed piece or
   * into a train, so a stretch of sound track too short for it, or the end of the line, leaves its
   * tail behind. False when no vehicle stands on a failed piece, or the head would reach no new
   * tile, or no sound one: a train with no room stands, and does not go to and fro.
   */
  leaveBroken(ctx: TickCtx): boolean {
    const track = ctx.track;
    const head = this.headSeg;
    const failed = ctx.builder.wear.unusable;
    if (!head || !track.has(head.x, head.y)) return false;
    if (!this.headFailed(track) && !this.occupancyKeys(track.w).some((k) => failed.has(k)))
      return false;
    const stateKey = (s: { x: number; y: number; in: Dir }) => track.key(s.x, s.y) * 4 + s.in;
    const planned = new Map(this.path?.map((s) => [stateKey(s), s.out]));
    planned.set(stateKey(head), head.out);
    const seen = new Set<number>();
    const path: PathSegment[] = [];
    let at = { x: head.x, y: head.y, in: head.in };
    /** arc of the sound tiles walked, to the far edge of the last; null before the first */
    let sound: number | null = null;
    while (!seen.has(stateKey(at))) {
      seen.add(stateKey(at));
      const onSound = stateOf(track.get(at.x, at.y)!) !== 'unusable';
      const ways = track.exits(at.x, at.y, at.in).filter((out) => {
        const to = track.next(at.x, at.y, out),
          next = track.get(to.x, to.y);
        return (
          !!next &&
          track.connected(at.x, at.y, out) &&
          this.fits(next, opposite(out)) &&
          !(onSound && stateOf(next) === 'unusable') &&
          !ctx.occupied(to.x, to.y, this.id)
        );
      });
      const want = planned.get(stateKey(at)) ?? opposite(at.in);
      const out = ways.includes(want) ? want : (ways[0] ?? want);
      path.push({ ...at, out });
      if (onSound) {
        const len = track.segLength(at.x, at.y, at.in, out);
        sound = (sound ?? 0) + len;
        // the head stops halfway across the last tile
        if (sound - len / 2 >= this.length + 0.5) break;
      }
      if (!ways.length) break;
      at = { ...track.next(at.x, at.y, out), in: opposite(out) };
    }
    if (sound === null || path.length < 2) return false;
    this.serviceStop = null;
    this.setPath(
      path,
      ctx.map,
      track,
      ctx.builder,
      path[0].out === head.out ? head.route : undefined,
    );
    this.shortWay = true;
    this.trackVersion = track.version;
    this.setState('moving');
    return true;
  }
  /** Does the head stand on a failed piece? */
  private headFailed(track: TrackGraph) {
    const head = this.headSeg;
    const under = head && track.get(head.x, head.y);
    return !!under && stateOf(under) === 'unusable';
  }
  /**
   * With no way round a failed piece on its path, run on at the speed the train has as far as the
   * last sound tile before it. False when no failed piece cuts the path.
   */
  private stopShort(ctx: TickCtx): boolean {
    const path = this.path;
    const head = this.headSeg;
    if (!path || !head) return false;
    const from = Math.max(0, path.indexOf(head));
    const cut = path.findIndex((s, i) => {
      const p = ctx.track.get(s.x, s.y);
      return i > from && !!p && stateOf(p) === 'unusable';
    });
    if (cut < 0) return false;
    const way = path.slice(from, cut);
    if (!this.pathStillValid(ctx.track, way)) return false;
    this.followAfterLoad(way, ctx.builder, way[0].route);
    this.shortWay = true;
    return true;
  }

  // ------------------------------------------------------------ tick
  /** Advance by in-game seconds. */
  tick(gdt: number, ctx: TickCtx) {
    this.layOn(ctx.track);
    if (!ctx.framed) this.capturePoses();
    // the fleet's traffic control resumes every loaded train before any of them ticks; a train
    // ticked on its own does it here
    this.resumeAfterLoad(ctx.builder, ctx.now, (path, group) =>
      ctx.reserveRecovery(this, path, group),
    );
    this.stateTime += gdt;
    // the crew eats wherever the train is: it pays at the next store it fills up at
    this.owed.food += (this.dailyFood * gdt) / daySeconds();
    this.burnRods(gdt, ctx);
    this.refreshModes(ctx);
    if (this.resumePending) {
      // the contract closed under way or with no route to it: head for the program's next stop
      this.resumePending = false;
      if (
        !this.job &&
        this.suspended &&
        ((this.state === 'moving' && !this.holding) || this.state === 'noRoute')
      ) {
        this.resumeAway(ctx);
        return;
      }
    }
    if (ctx.track.version !== this.trackVersion && this.state === 'moving') {
      this.trackVersion = ctx.track.version;
      const head = this.headTile;
      if (!head || !ctx.track.has(head.x, head.y)) {
        this.setState('stranded');
        this.speed = 0;
        return;
      }
      if (
        !this.pathStillValid(ctx.track) &&
        !(this.headFailed(ctx.track) && this.leaveBroken(ctx))
      ) {
        if (this.dispatch(ctx.track, ctx.builder, ctx.map)) this.onPathReady(ctx);
        else if (!this.stopShort(ctx)) this.setState('noRoute');
      }
    }
    if (['moving', 'idle', 'noRoute'].includes(this.state) && ctx.now >= this.nextFuelCheck) {
      this.nextFuelCheck = ctx.now + 5;
      if (this.planFuelDetour(ctx)) return;
    }
    switch (this.state) {
      case 'moving':
        if (this.lookingOnTheWay) this.tickMaintenance(gdt, ctx);
        if (this.state === 'moving') this.tickMove(gdt, ctx);
        break;
      case 'loading':
        this.tickLoad(gdt, ctx);
        break;
      case 'waiting': {
        if (this.atStation && this.atStation.hasFreePlatform()) {
          this.atStation.occupants.add(this.id);
          this.setState('loading');
        }
        break;
      }
      case 'idle':
        if (this.maintaining) this.tickMaintenance(gdt, ctx);
        else if (this.stateTime > 10) this.depart(ctx);
        break;
      case 'repairing':
        this.tickMaintenance(gdt, ctx);
        break;
      case 'yielding': {
        // wait on the siding until a path to the target avoids every tile other trains stand on
        if (this.stateTime < 2) break;
        const held = this.stateTime;
        this.stateTime = 0;
        const avoid = (x: number, y: number) =>
          ctx.occupied(x, y, this.id) || ctx.claimedBy(x, y, this.id) !== null;
        const wasReversed = this.reversed;
        if (
          this.dispatch(ctx.track, ctx.builder, ctx.map, avoid) ||
          (ctx.now > this.yieldUntil + 60 && this.dispatch(ctx.track, ctx.builder, ctx.map))
        ) {
          this.wantTiles = null;
          this.yieldWait = 0;
          this.clearHold();
          // on its way again: a note about pulling aside, or about the jam, no longer holds
          if (YIELD_NOTES.includes(this.lastMessage)) this.lastMessage = '';
          if (!this.path) {
            this.pathPts = [];
            this.pathCum = [];
            this.onPathReady(ctx);
          } else {
            if (wasReversed !== this.reversed) this.updatePoses();
            this.setState('moving');
          }
        } else {
          this.noteBlockerOnPlainPath(ctx, held);
          this.yieldWait += held;
          // a roaming train with no way to its pick stays parked here and chooses again later
          if (this.dynamic && this.yieldWait > 20 && this.blockedBy === null) {
            if (!this.maintaining)
              this.badTargets.set(this.route[this.routeIndex % this.route.length], ctx.now + 240);
            this.yieldWait = 0;
            this.atStation = null;
            this.idle(ENGLISH.trainNote.parked);
          }
        }
        break;
      }
      case 'noFuel':
      case 'noPower':
      case 'overweight':
        if (this.stateTime > 3) {
          this.stateTime = 0;
          if (this.state === 'overweight' && this.weight > this.power) break;
          if (this.state !== 'overweight' && this.fuelProblem(ctx, 0.05)) break;
          if (this.lastMessage === ENGLISH.trainNote.noRods) this.lastMessage = '';
          // it gave its job up when it stopped: it looks again
          if (this.goingToWork && !this.maint && !this.parkAt) this.nextWork(ctx);
          else if (this.path) this.setState('moving');
          else if (this.dispatch(ctx.track, ctx.builder, ctx.map)) this.onPathReady(ctx);
          else this.setState('noRoute');
        }
        break;
      case 'noRoute':
      case 'stranded':
        if (this.stateTime > 4) {
          const head = this.headTile;
          if (this.state === 'stranded' && head && !ctx.track.has(head.x, head.y)) {
            this.stateTime = 0;
            break;
          }
          if (this.headFailed(ctx.track) && this.leaveBroken(ctx)) break;
          // a contract closed while the train stood here (or before a reload): never retry its
          // stops, go back to the program
          if (!this.job && this.suspended) {
            this.resumeAway(ctx);
            break;
          }
          // a train with nowhere to go takes up a queued contract right away
          if (!this.job && this.jobs.length) this.startJob();
          if (this.maintaining) {
            if (!this.leaveBroken(ctx)) this.nextWork(ctx);
          } else if (this.dispatch(ctx.track, ctx.builder, ctx.map)) {
            if (!this.planFuelDetour(ctx)) this.onPathReady(ctx);
          } else if (!this.leaveBroken(ctx)) this.stateTime = 0;
        }
        break;
    }
  }

  /**
   * A maintenance train's own step, in place of the route logic: at work it mends the piece at the
   * repair rate, paid as it goes, and at 100 % takes the next job; with no job it looks again every
   * `trackLookSeconds` game seconds, standing or on its way to wait, and standing with a job it
   * pulled away from it comes back to that. When no store can pay it waits at the piece.
   */
  tickMaintenance(gdt: number, ctx: TickCtx): void {
    if (this.state === 'moving') {
      this.stateTime = 0;
      this.takeJob(ctx, true);
      return;
    }
    if (this.state === 'idle') {
      if (this.maint) this.comeBack(gdt, ctx);
      else if (this.stateTime >= rules.trackLookSeconds && !this.leaveBroken(ctx))
        this.nextWork(ctx);
      return;
    }
    if (!this.maintaining) {
      this.leaveWork();
      return;
    }
    const job = this.maint;
    const piece = job && ctx.track.get(job.ax, job.ay);
    if (piece && piece.wear.health < 1) {
      const tiles = ctx.track.unitTiles(job.ax, job.ay);
      const rate = mendRate(
        this.wagons.map((w) => w.def),
        {
          kind: piece.kind,
          broken: job.tier === 0,
          wired: tiles.some((t) => ctx.supplyAt(t.x, t.y) !== null),
        },
      );
      const done = (gdt * rate) / rules.trackRepairSeconds;
      const share = Math.min(1 - piece.wear.health, done);
      this.repairUnpaid = !this.payRepair(piece, share, ctx);
      if (this.repairUnpaid) return;
      ctx.builder.wear.restore(job.ax, job.ay, share);
      if (this.hasMendSkill('neighbours')) this.mendBeside(piece, tiles, done * MEND.beside, ctx);
      if (piece.wear.health < 1) return;
      if (this.hasMendSkill('bedding')) ctx.builder.wear.bed(job.ax, job.ay);
    }
    this.payCrew(ctx);
    this.nextWork(ctx);
  }
  /**
   * Mend every piece the line runs on to from the job's `tiles` by `share`, paid like the job. One
   * no store can pay for is passed over: the job itself goes on.
   */
  private mendBeside(
    job: TrackPiece,
    tiles: readonly { x: number; y: number }[],
    share: number,
    ctx: TickCtx,
  ) {
    const seen = new Set([job.wear]);
    for (const { x, y } of tiles)
      for (const d of DIRS) {
        if (!ctx.track.connected(x, y, d)) continue;
        const at = ctx.track.next(x, y, d);
        const piece = ctx.track.get(at.x, at.y);
        if (!piece || seen.has(piece.wear)) continue;
        seen.add(piece.wear);
        const part = Math.min(1 - piece.wear.health, share);
        if (part > 0 && this.payRepair(piece, part, ctx))
          ctx.builder.wear.restore(at.x, at.y, part);
      }
  }
  /**
   * It calls at no station: the crew settles at the nearest store, however far, and what that
   * draws on (`settle`, `StoreRegistry.drawsFrom`).
   */
  private payCrew(ctx: TickCtx) {
    const head = this.headTile;
    const store =
      head && ctx.stores.drawsFrom(ctx.stores.nearest(head.x, surfaceY(head.y), Infinity)[0]);
    if (store) this.settle(store);
  }
  /**
   * Add what `share` of the piece comes to, and pay the whole units of it from the nearest store
   * that holds them, however far. False, with nothing changed, when none can.
   */
  private payRepair(piece: TrackPiece, share: number, ctx: TickCtx): boolean {
    if (ctx.builder.free) return true;
    if (this.hasMendSkill('cheap')) share *= MEND.price;
    const owed = { ...this.repairOwed };
    const whole: Record<string, number> = {};
    for (const [k, v] of Object.entries(ctx.builder.wear.repairDue(piece, share))) {
      const due = (owed[k] ?? 0) + v;
      const units = Math.floor(due + 1e-9);
      owed[k] = Math.max(0, due - units);
      if (units > 0) whole[k] = units;
    }
    if (Object.keys(whole).length) {
      const head = this.headTile!;
      const payer = ctx.stores.payerAnywhere(whole, head.x, surfaceY(head.y));
      if (!payer) return false;
      payer.spend(whole);
    }
    this.repairOwed = owed;
    return true;
  }
  /**
   * Standing with a job it pulled away from, it looks for the way back every BACK_EVERY seconds and
   * takes it once no train stands on it, holds it or is about to run over it. After
   * `trackLookSeconds` it takes it as it is: a train parked on the way only moves off for a train
   * on the way, and traffic control sees to the rest. With no way it mends the failed piece that
   * cuts it off, and with none it can mend it stands and looks again.
   */
  private comeBack(gdt: number, ctx: TickCtx) {
    const t = this.stateTime;
    if (Math.floor(t / BACK_EVERY) === Math.floor((t - gdt) / BACK_EVERY)) return;
    if (this.leaveBroken(ctx)) return;
    const board = ctx.maintenance;
    if (!board.unfinished(this, ctx.track)) {
      this.nextWork(ctx);
      return;
    }
    const way = board.wayToJob(this, ctx.track);
    if (!way) {
      this.mendCut(ctx);
      return;
    }
    const taken = (s: PathSegment) =>
      ctx.occupied(s.x, s.y, this.id) ||
      ctx.claimedBy(s.x, s.y, this.id) !== null ||
      ctx.reservedBy(s.x, s.y, this.id) !== 0;
    if (t >= rules.trackLookSeconds || !way.some(taken)) this.backToJob(way, ctx);
  }
  /** On its way to wait, is it time to look for work again? */
  private get lookingOnTheWay() {
    return (
      this.goingToWork &&
      this.parkAt !== null &&
      !this.holding &&
      this.stateTime >= rules.trackLookSeconds
    );
  }
  /**
   * Take the next job, if there is one it can reach; `ahead`, past its head (`pick`). A job with
   * work left stays its job, and one set aside comes next: it goes back to that, mends what cuts it
   * off, or stands and looks for the way (`comeBack`).
   */
  private takeJob(ctx: TickCtx, ahead = false): boolean {
    if (this.heldJob && !ctx.maintenance.unfinished(this, ctx.track)) {
      this.maint = this.heldJob;
      this.heldJob = null;
    }
    if (ctx.maintenance.unfinished(this, ctx.track)) {
      const way = ctx.maintenance.wayToJob(this, ctx.track);
      if (way) this.backToJob(way, ctx);
      else if (!this.mendCut(ctx)) this.idle();
      return true;
    }
    const found = ctx.maintenance.pick(this, ctx.track, ahead);
    if (!found) return false;
    this.parkAt = null;
    if (!this.setOff(found.path, ctx)) this.startWork();
    return true;
  }
  /** Off to the failed piece that cuts it off from its job; false when there is none to take. */
  private mendCut(ctx: TickCtx): boolean {
    const way = ctx.maintenance.takeCut(this, ctx.track);
    if (way) this.backToJob(way, ctx);
    return !!way;
  }
  /** Set off along a way to the job it holds: the way's end is the tile it works from now. */
  private backToJob(way: PathSegment[], ctx: TickCtx) {
    const end = way[way.length - 1];
    this.maint = { ...this.maint!, x: end.x, y: end.y };
    if (!this.setOff(way, ctx)) this.startWork();
  }
  /**
   * The next job. With none it goes to wait by the nearest depot (`MaintenanceBoard.park`), or
   * stands where it is with no depot in reach. A train already waiting stays: it may have made way
   * for another, and going back would only put it in the way again.
   */
  private nextWork(ctx: TickCtx) {
    this.detour = null;
    this.serviceStop = null;
    if (this.takeJob(ctx)) return;
    if (this.state === 'idle' && this.parkAt) {
      this.payCrew(ctx);
      this.idle();
      return;
    }
    const spot = ctx.maintenance.park(this, ctx.track);
    this.parkAt = spot?.at ?? null;
    if (spot && this.setOff(spot.path, ctx)) return;
    this.payCrew(ctx);
    this.idle(ENGLISH.trainNote.noWork);
  }
  /** Follow a way from either end of the train; false when it stands where the way ends. */
  private setOff(path: PathSegment[], ctx: TickCtx): boolean {
    const head = this.headSeg!;
    const from = path[0];
    if (from.x !== head.x || from.y !== head.y || from.in !== head.in) this.reverseConsist();
    if (path.length < 2) return false;
    this.atStation?.occupants.delete(this.id);
    this.atStation = null;
    this.setPath(path, ctx.map, ctx.track, ctx.builder);
    this.trackVersion = ctx.track.version;
    this.setState('moving');
    sfx('train.whistle', this.sound('depart'));
    return true;
  }
  /**
   * A wagon of goods is emptied at a stop: a crate set down, and the soft chime of goods delivered.
   * It is no coin: money has its own sound, played where the money is credited (`Economy.earn`).
   */
  private wagonEmptied() {
    // the stop reads as a short phrase: the squeal, the crate, the pluck, then the coin
    sfx('train.deliver', { ...this.sound(), delay: 0.7 });
    this.thump();
  }
  /** A crate thumped down; three a stop at most, so a long train is not a drum. */
  private thump() {
    if (this.loadThumps++ < 3) sfx('train.load', { ...this.sound(), delay: 0.35 });
  }
  /** What the sound needs to place and voice this train: where it is, which one, how it runs. */
  private sound(mode?: HornMode): SfxOpts {
    const p = this.headPos;
    return {
      pos: p ?? undefined,
      trainId: this.id,
      below: this.headBelow,
      variant: tractionOf(this.locoDef.type, this.locoDef.gauge === 'maglev' || this.pod),
      mode,
      // a departure toot comes after anything the train says as it leaves a stop
      delay: mode === 'depart' ? 0.6 : undefined,
    };
  }
  /**
   * Held behind a train with no way on, on the way to an urgent job (`Fleet.workBehind`): it takes a
   * way round the train if there is one, and with none starts work where it stands.
   */
  workBehind(ctx: TickCtx): void {
    const avoid = (x: number, y: number) => ctx.occupied(x, y, this.id);
    if (!this.dispatch(ctx.track, ctx.builder, ctx.map, avoid, 'forward')) this.startWork();
  }
  /** The head stands on the job's tile, or as near as it can get: the work begins. */
  private startWork() {
    this.atStation?.occupants.delete(this.id);
    this.atStation = null;
    this.dropPath();
    this.speed = 0;
    this.lastMessage = '';
    this.setState('repairing');
  }
  /**
   * The train was given the Maintenance mode: it looks for work now, unless it is at a platform,
   * backing off, stopped or in any other wait, whose end asks for the same.
   */
  takeUpWork(ctx: TickCtx): void {
    if (!this.holding && ['moving', 'idle', 'noRoute'].includes(this.state)) this.nextWork(ctx);
  }
  /**
   * The train leaves the Maintenance mode: its job is off. At work, or running to the job or to wait
   * on a way of its own, it drops the way and stands free to plan again; a detour, a service stop or a
   * back-off it is on ends as usual.
   */
  leaveWork(): void {
    this.maint = null;
    this.heldJob = null;
    this.parkAt = null;
    this.repairUnpaid = false;
    const onItsWay =
      this.state === 'moving' && !this.holding && !this.serviceStop && this.detour === null;
    if (this.state !== 'repairing' && !onItsWay) return;
    this.dropPath();
    this.standAfterLoad();
  }
  /** Where a search for this train may start: its head, and its rear end for the train turned round. */
  pathEnds(): PathStart[] {
    const head = this.headSeg;
    if (!head) return [];
    const rear = this.reversedTrail().trail.at(-1)?.seg;
    const ends: PathStart[] = [{ x: head.x, y: head.y, in: head.in }];
    if (rear) ends.push({ x: rear.x, y: rear.y, in: rear.in });
    return ends;
  }

  /**
   * A train already holding on a siding still has to report who stands in its way, otherwise the
   * fleet's jam resolution never sees a ring of holding trains waiting on each other. Records the
   * plain path it wants to take and the first train standing on it.
   */
  private noteBlockerOnPlainPath(ctx: TickCtx, held: number) {
    if (!this.trail.length || (!this.route.length && !this.maintaining)) return;
    const plat = this.boundTiles(ctx.builder);
    const w = ctx.track.w;
    const targetSet = new Set(plat.map((p) => p.y * w + p.x));
    const isTarget = (x: number, y: number) => targetSet.has(y * w + x);
    const head = this.trail[this.trail.length - 1].seg;
    const path =
      this.pathTo(ctx.track, { x: head.x, y: head.y, in: head.in }, isTarget, 100000) ??
      this.pathTo(ctx.track, { x: head.x, y: head.y, in: head.out }, isTarget, 100000);
    this.wantTiles = path ? path.map((s) => ({ x: s.x, y: s.y })) : null;
    // with no track on at all it is not waiting for traffic: say so rather than stand silent
    if (!path) this.lastMessage = ENGLISH.traffic.noWayOn;
    else if (this.lastMessage === ENGLISH.traffic.noWayOn) this.lastMessage = '';
    let by: number | null = null;
    if (path)
      for (const s of path) {
        const o = ctx.occupants(s.x, s.y).filter((id) => id !== this.id);
        if (o.length) {
          by = o[0];
          break;
        }
        const claim = ctx.claimedBy(s.x, s.y, this.id);
        if (claim !== null) {
          by = claim;
          break;
        }
      }
    this.blocked = by !== null;
    this.blockedBy = by;
    this.blockedTime = by !== null ? this.blockedTime + held : 0;
  }
  /** Forget any hold-behind-train bookkeeping. */
  private clearHold() {
    this.blocked = false;
    this.blockedBy = null;
    this.blockedTime = 0;
    this.rerouted = false;
  }
  private setState(s: TrainState) {
    if (s !== 'moving') this.clearHold();
    // a train that cannot go on gives its job back: the claim does not outlive the work
    if (STOPS_WORK.includes(s)) {
      this.maint = null;
      this.heldJob = null;
      this.repairUnpaid = false;
    }
    // the way an idle train wants aside is its own (`wantAside`): never a later yield's way on
    if (s !== this.state && (s === 'idle' || this.state === 'idle')) this.wantTiles = null;
    // a train under way that finds no way on says so, quietly (the bus keeps it to once a minute)
    if (
      (s === 'noRoute' && this.state === 'moving') ||
      (s === 'waiting' && this.state !== 'waiting')
    )
      sfx('train.stuck', this.sound());
    this.state = s;
    this.stateTime = 0;
    if (s === 'noRoute' && this.consistProblem) this.lastMessage = this.consistProblem;
  }
  /**
   * Nothing worth hauling (or no way to the stop it picked): stand where the train is and choose
   * again in a while. An idle train keeps nothing it does not need: no platform of the station it
   * stands at, so a train that comes there can load, and no path or wanted path, so no other train
   * plans around a route it is not taking. It still stands on its tiles; the fleet moves it aside
   * when another train needs them (`Fleet.makeWay`). `note` replaces the panel's note.
   */
  idle(note?: string) {
    this.atStation?.occupants.delete(this.id);
    this.path = null;
    this.pathPts = [];
    this.pathCum = [];
    this.speed = 0;
    if (note !== undefined) this.lastMessage = note;
    this.setState('idle');
  }
  /** Why the consist can run on no track at all: narrow and regular stock coupled together. */
  get consistProblem(): string | null {
    const defs = [...this.locos.map((l) => l.def), ...this.wagons.map((w) => w.def)];
    return consistGauge(defs) === 'mixed' ? ENGLISH.fleet.mixedGaugeTrain : null;
  }

  /** After dispatch(): either start moving or handle "already at target". */
  onPathReady(ctx: { builder: Builder } | TickCtx) {
    const target = ctx.builder.stationById(
      this.detour ?? this.route[this.routeIndex % this.route.length],
    );
    if (!this.path) {
      if (this.boundForWork && this.maint) this.startWork();
      else if (this.boundForWork) this.idle(ENGLISH.trainNote.noWork);
      else if (target) this.arrive(target, 'track' in ctx ? ctx : undefined);
      else this.setState('noRoute');
      return;
    }
    this.setState('moving');
  }

  private tickMove(gdt: number, ctx: TickCtx) {
    const remaining = this.pathTotal - this.pathPos;
    // look ahead for other trains; hold a little before the first occupied tile
    let blockDist = Infinity;
    let blocker: number | null = null;
    {
      // under block working a train keeps a whole headway behind the one ahead
      const gap = Math.max(HOLD_GAP, ctx.headway(this));
      const from = this.pathPos + 0.3;
      const to = this.pathPos + LOOKAHEAD + gap;
      // tiles under this train's own cars never block it (two trains that already overlap
      // must be allowed to separate)
      const own = new Set<number>();
      for (const p of this.poses) own.add(this.poseKey(p, ctx.track.w));
      for (let i = this.firstPointFrom(from); i < this.pathPts.length; i++) {
        const arc = this.pathCum[i];
        if (arc > to) break;
        const p = this.pathPts[i];
        if (own.has(this.tileKey(p.seg.x, p.seg.y, ctx.track.w, runsAlongX(p.seg.in)))) continue;
        if (
          ctx.occupied(p.seg.x, p.seg.y, this.id) ||
          ctx.tokenBlocked(p.seg.x, p.seg.y, this.id)
        ) {
          blockDist = Math.max(0, arc - this.pathPos - gap);
          blocker = ctx.occupants(p.seg.x, p.seg.y, this.id).find((id) => id !== this.id) ?? null;
          break;
        }
      }
    }
    // Escape moves use the same interlocking as scheduled trains.
    if (this.claimLimit - HOLD_GAP < blockDist) {
      blockDist = Math.max(0, this.claimLimit - HOLD_GAP);
      blocker = this.claimBlocker;
    }
    // block signals: stop short of a semaphore at danger; under caution approach the next one
    // slowly enough to stop there
    let cautionArc: number | null = null;
    if (ctx.signals && ctx.signals.count && this.path && !this.holding) {
      const sig = ctx.signals.ahead(this.pathAhead(), (x, y) => ctx.occupied(x, y, this.id));
      if (sig.stopArc !== null) {
        const d = sig.stopArc - HOLD_GAP - this.pathPos;
        if (d >= -0.1 && d < blockDist) {
          blockDist = Math.max(0, d);
          blocker = null;
        }
      }
      if (sig.cautionArc !== null && sig.cautionArc - this.pathPos > 0.2)
        cautionArc = sig.cautionArc;
    }
    this.blocked = blockDist < 0.3;
    this.blockedBy = this.blocked ? blocker : null;
    this.holdDist = blockDist;
    if (!this.holding && this.dynamic && ctx.now >= this.anticipateAt && this.path) {
      // look 8 tiles ahead: if another train has reserved that stretch coming our way, try a
      // path around it now instead of stopping later
      this.anticipateAt = ctx.now + 4;
      let oncoming = 0;
      for (let i = this.firstPointFrom(this.pathPos + 0.5); i < this.pathPts.length; i++) {
        const arc = this.pathCum[i];
        if (arc > this.pathPos + 8) break;
        const s = this.pathPts[i].seg;
        const other = ctx.reservedBy(s.x, s.y, this.id);
        if (other) {
          const theirs = ctx.trainPath(other);
          const head = this.headTile;
          // they are heading into us when our head tile is on their path too
          if (head && theirs.has(this.tileKey(head.x, head.y, ctx.track.w))) oncoming = other;
          break;
        }
      }
      if (oncoming) {
        const avoid = (x: number, y: number) =>
          ctx.occupied(x, y, this.id) || ctx.reservedBy(x, y, this.id) === oncoming;
        const wasReversed = this.reversed;
        if (this.dispatch(ctx.track, ctx.builder, ctx.map, avoid, 'forward')) {
          this.lastMessage = ENGLISH.trainNote.detouring;
          if (!this.path) {
            this.pathPts = [];
            this.pathCum = [];
            this.onPathReady(ctx);
            return;
          }
          if (wasReversed !== this.reversed) this.updatePoses();
          return;
        }
      }
    }
    if (this.blocked) {
      if (this.shortWay && this.speed === 0) {
        // nothing lies past this way but failed track: it waits for the repair, not for the train
        this.setState('noRoute');
        return;
      }
      this.blockedTime += gdt;
      if (!this.holding && this.blockedTime > REROUTE_AFTER && !this.rerouted) {
        this.rerouted = true;
        // try a path that avoids the tiles other trains are sitting on
        const avoid = (x: number, y: number) => ctx.occupied(x, y, this.id);
        const wasReversed = this.reversed;
        if (this.dispatch(ctx.track, ctx.builder, ctx.map, avoid)) {
          this.lastMessage = ENGLISH.trainNote.rerouted;
          if (!this.path) {
            // the head already stands on the target's platform: arrive instead of walking a stale path
            this.pathPts = [];
            this.pathCum = [];
            this.onPathReady(ctx);
          } else if (wasReversed !== this.reversed) this.updatePoses();
          return;
        }
      }
      if (this.blockedTime > REROUTE_AFTER + RETRY_EVERY) {
        // still stuck: allow another reroute attempt
        this.blockedTime = REROUTE_AFTER * 0.5;
        this.rerouted = false;
      }
    } else {
      this.blockedTime = 0;
    }
    const ecoMul = this.eco ? ECO_MUL : 1;
    const headT = this.headTile;
    const bio =
      headT && !isBelow(headT.y)
        ? ctx.biomeAt(headT.x, surfaceY(headT.y))
        : { speedMul: 1, waterUseMul: 1 };
    const bridgeFactor = this.bridgeSpeed(ctx.track);
    const vmax =
      this.maxSpeed *
      this.loadFactor *
      bridgeFactor *
      this.factorAt(this.pathPos + 0.3) *
      (headT && isBelow(headT.y) ? (ctx.belowSpeedFactor ?? 1) : ctx.speedFactor) *
      bio.speedMul *
      (headT && ctx.tileMul && !isOff(headT.y) ? ctx.tileMul(headT.x, headT.y) : 1) *
      gradeSpeed(this.headSeg && ctx.gradeAt ? ctx.gradeAt(this.headSeg) : 1) *
      ecoMul *
      (this.hungry ? FAMINE_SPEED_MUL : 1) *
      (this.reversed ? this.reverseFactor : 1);
    this.freeSpeed = vmax;
    let cap = vmax;
    // electric traction: the wire's ceiling for the collectors, and the substation's share
    const electricPulling = this.locos.some((l) => l.engaged && drawsWire(l.def));
    if (electricPulling) {
      const ceil = this.wireCeiling(ctx);
      if (ceil !== null) cap = Math.min(cap, ceil);
      if (headT && !this.pod) cap *= ctx.gridFactor(headT.x, headT.y);
    }
    // Brake on the approach as well as under the span; a one-tile bridge is still a speed limit.
    for (const s of this.pathAhead()) {
      const d = s.arc - this.pathPos;
      if (d < 0) continue;
      if (d > 2 + (this.speed * this.speed) / (2 * this.decel)) break;
      const limit = ctx.track.get(s.x, s.y)?.bridgeCapacity;
      if (limit && slowsOnBridge(this.mass, limit)) {
        const crossing = (vmax / bridgeFactor) * BRIDGE_SLOW_FACTOR;
        cap = Math.min(
          cap,
          Math.sqrt(crossing * crossing + 2 * this.decel * Math.max(0, d - 0.25)),
        );
      }
    }
    // line speed: some lines cap top speed, braking ahead of a lower cap
    const steady = this.maintaining && this.hasMendSkill('steady');
    for (const s of this.pathAhead(12)) {
      const piece = ctx.track.get(s.x, s.y);
      if (!piece) continue;
      let limit = lineSpeedCap(pieceClassFor(piece, s.in));
      if (stateOf(piece) === 'degraded' && !steady)
        limit = Math.min(limit, this.maxSpeed * rules.trackDegradedSpeed);
      if (limit === Infinity) continue;
      const d = s.arc - this.pathPos;
      if (d > 2 + (this.speed * this.speed) / (2 * this.decel)) break;
      cap = Math.min(cap, approachCap(limit, d, this.decel));
    }
    // on failed track it crawls until its last vehicle is off
    const failed = ctx.builder.wear.unusable;
    if (failed.size > 0 && this.occupancyKeys(ctx.track.w).some((k) => failed.has(k)))
      cap = Math.min(cap, rules.trackCrawlSpeed);
    if (cautionArc !== null)
      cap = Math.min(
        cap,
        Math.max(
          0.25,
          Math.sqrt(2 * this.decel * Math.max(0, cautionArc - HOLD_GAP - this.pathPos)),
        ),
      );
    const vStop = Math.sqrt(2 * this.decel * Math.max(0, Math.min(remaining, blockDist)));
    const target = Math.min(cap, vStop);
    const prevSpeed = this.speed;
    const accelerating = target > this.speed;
    if (target > this.speed) this.speed = Math.min(target, this.speed + this.acceleration * gdt);
    else this.speed = Math.max(target, this.speed - this.decel * gdt * 1.5);
    if (bridgeFactor < 1) this.speed = Math.min(this.speed, cap);
    const braking = this.speed < prevSpeed - 1e-6;
    const travel = Math.min(
      remaining,
      Math.max(0, blockDist),
      Math.max(0.02 * gdt, this.speed * gdt),
    );
    // a head that comes within ARRIVE of the end of its path runs the rest: it stops on the end,
    // the last tile's centre, which `onwardTest` counts the cars back from
    const step = remaining - travel < ARRIVE ? remaining : travel;
    const problem = this.fuelProblem(ctx, step * ecoMul * Math.max(1, bio.waterUseMul));
    if (step > 0 && problem) {
      this.speed = 0;
      this.setState(problem);
      this.lastMessage = this.outOfRods
        ? ENGLISH.trainNote.noRods
        : problem === 'noFuel'
          ? ENGLISH.trainNote.ranDry
          : this.powerNote(ctx);
      return;
    }
    const from = this.pathPos;
    this.pathPos += step;
    this.distance += step;
    if (step > 0) {
      const problem = this.fuelProblem(ctx, step);
      if (problem) {
        this.speed = 0;
        this.setState(problem);
        this.lastMessage = this.outOfRods
          ? ENGLISH.trainNote.noRods
          : problem === 'noFuel'
            ? ENGLISH.trainNote.outOfFuel
            : this.powerNote(ctx);
        return;
      }
      const burn = step * ecoMul;
      if (this.coalRate > 0) {
        this.burnCoal(this.coalRate * burn);
        bump(this.trip.fuel, 'coal', this.coalRate * burn);
      }
      if (this.waterRate > 0) {
        const wb = this.waterRate * burn * bio.waterUseMul;
        this.water -= wb;
        bump(this.trip.fuel, 'water', wb);
      }
      if (this.oilRate > 0) {
        this.oil -= this.oilRate * burn;
        bump(this.trip.fuel, this.oilKind, this.oilRate * burn);
      }
      // traction sand (full production chain): spread on the rails, never a reason to stop; it
      // is paid for at the next store (`settle`)
      const sand = sandPerTile();
      if (sand > 0) {
        this.owed.sand += sand * step;
        bump(this.trip.fuel, 'sand', sand * step);
      }
      if (this.powerRate > 0) {
        // accelerating draws far more than cruising; braking gives a share back (regeneration)
        const need = this.powerRate * burn * (accelerating ? 3 : 1);
        if (headT && this.wireCeiling(ctx) !== null) {
          // on the wire: the grid feeds the motors and tops the battery carts up
          const grid = ctx.stores.grid;
          const got = grid.take('power', need);
          // the tube is fed at its terminals, not through a substation
          if (!this.pod) ctx.gridDraw(headT.x, headT.y, need / Math.max(1e-6, gdt));
          if (braking) grid.add('power', 0.3 * this.powerRate * step);
          if (got < need) this.battery = Math.max(0, this.battery - (need - got));
          if (this.batteryCap > 0 && this.battery < this.batteryCap - 1e-6) {
            const room = this.batteryCap - this.battery;
            const charge = grid.take('power', Math.min(room, PHYS.batteryChargePerTile * step));
            this.battery += charge;
            if (charge > 0) bump(this.trip.fuel, 'refuel_power', charge);
          }
        } else this.battery = Math.max(0, this.battery - need);
        bump(this.trip.fuel, 'power', need);
      }
      if (this.waterRate > 0 && this.water < this.waterCap * 0.5) this.drawTankerWater();
      this.trip.distance += step;
    }
    this.layTrail(from, this.pathPos);
    this.wearTrack(ctx);
    this.updatePoses();
    if (this.pathTotal - this.pathPos < ARRIVE) {
      if (!this.path) {
        this.speed = 0;
        this.setState('noRoute');
        return;
      }
      const seg = this.path[this.path.length - 1];
      const st = ctx.builder.stationForTrackTile(seg.x, seg.y);
      const want = ctx.builder.stationById(
        this.detour ?? this.route[this.routeIndex % this.route.length],
      );
      this.path = null;
      this.speed = 0;
      if (this.serviceStop) {
        const { x, y } = this.serviceStop;
        const service = ctx.builder.serviceAt(x, y);
        const store = this.serviceStoreAt(ctx, x, y);
        const taken = store ? this.fillUp(store, ctx.stores.grid, service) : {};
        for (const [k, v] of Object.entries(taken)) bump(this.trip.fuel, 'refuel_' + k, v);
        this.serviceStop = null;
        this.nextFuelCheck = ctx.now + 10;
        if (this.dispatch(ctx.track, ctx.builder, ctx.map)) {
          if (!this.planFuelDetour(ctx)) this.onPathReady(ctx);
        } else if (this.boundForWork) this.nextWork(ctx);
        else this.setState('noRoute');
        return;
      }
      if (this.holding) {
        if (this.shunt) {
          this.turn(ctx, this.shunt);
          return;
        }
        this.holding = false;
        if (this.aside) {
          // made way: it waits here for something worth hauling, not to go back where it stood
          this.aside = false;
          this.idle(ENGLISH.traffic.madeWay);
          return;
        }
        this.setState('yielding');
        if (this.kept) this.lastMessage = ENGLISH.traffic.keptBack;
        this.kept = false;
        return;
      }
      if (this.boundForWork) {
        // at the job's tile, at its waiting place, or at the end of a way failed track cut short
        const to = this.maint ?? this.parkAt;
        if (to?.x !== seg.x || to.y !== seg.y) this.setState('noRoute');
        else if (this.maint) this.startWork();
        else {
          this.payCrew(ctx);
          this.idle(ENGLISH.trainNote.noWork);
        }
        return;
      }
      if (want && st === want) this.arrive(want, ctx);
      else if (want && ctx.builder.platformTiles(want).some((t) => t.x === seg.x && t.y === seg.y))
        this.arrive(want, ctx);
      else this.setState('noRoute');
    }
  }

  /** A tank wagon of water tops the boiler tanks up once they fall below half. */
  private drawTankerWater() {
    for (const w of this.wagons) {
      if (w.def.body !== 'tank' || w.cargo !== 'water' || w.amount <= 0) continue;
      const take = Math.min(w.amount, this.waterCap - this.water);
      if (take <= 1e-6) break;
      w.amount -= take;
      this.water += take;
      bump(this.trip.fuel, 'refuel_water', take);
      if (w.amount < 1e-3) {
        w.amount = 0;
        w.cargo = null;
        w.origin = null;
      }
    }
  }

  /**
   * The point `arc` along the path, on the tile it lies in. A point on a tile edge (within
   * `EDGE_SLACK`) stands on the tile it is leaving, the one the path's own point on that edge
   * carries: the path keeps the point that ends a tile and drops the same point starting the next.
   */
  private samplePath(arc: number): TrailPoint {
    const cum = this.pathCum;
    const pts = this.pathPts;
    const i = reach(cum, arc);
    if (i >= cum.length) {
      const l = pts[pts.length - 1];
      return { x: l.x, y: l.y, seg: l.seg };
    }
    const t = (arc - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
    const a = pts[i - 1];
    const b = pts[i];
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const leaving =
      Math.max(Math.abs(x - a.seg.x), Math.abs(y - surfaceY(a.seg.y))) <= 0.5 + EDGE_SLACK;
    return { x, y, seg: leaving ? a.seg : b.seg };
  }

  /** The head ran onto a piece it was not on: one hit, however many tiles the piece spans. */
  private wearTrack(ctx: TickCtx) {
    const head = this.headSeg;
    const piece = head && ctx.track.get(head.x, head.y);
    if (!head || !piece || piece.wear === this.lastWornPiece) return;
    this.lastWornPiece = piece.wear;
    ctx.builder.wear.hit(head.x, head.y, head.in, this.mass);
  }

  /**
   * Lay the trail the head ran along the path from arc `from` to `to`: each geometry point between
   * them at which the path turns or crosses a tile edge, then the head. The trail then runs along
   * the chords `trailLength` measures, and every tile edge it crosses is a point of it.
   */
  private layTrail(from: number, to: number) {
    const pts = this.pathPts;
    const cum = this.pathCum;
    let i = reach(cum, from);
    while (i < cum.length && cum[i] <= from) i++;
    for (; i + 1 < pts.length && cum[i] < to; i++) {
      const a = pts[i - 1];
      const p = pts[i];
      const b = pts[i + 1];
      const turn = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x);
      if (b.seg !== p.seg || Math.abs(turn) > 1e-12) this.pushTrail({ x: p.x, y: p.y, seg: p.seg });
    }
    this.pushTrail(this.samplePath(to));
  }

  private arrive(st: Station, ctx?: TickCtx) {
    this.atStation = st;
    this.yieldCount = 0;
    this.gaveWayTo = null;
    this.loadedHere = 0;
    this.dropped = false;
    this.clearHold();
    if (this.detour === st.id) {
      // fuel stop on the way: fill up, then carry on to the scheduled stop
      sfx('train.arrive', this.sound());
      if (st.hasFreePlatform()) {
        st.occupants.add(this.id);
        this.setState('loading');
      } else this.setState('waiting');
      return;
    }
    const stop = this.currentStop;
    if (stop?.pass && ctx) {
      this.atStation = null;
      this.routeIndex = (this.routeIndex + 1) % Math.max(1, this.schedule.length);
      if (this.dispatch(ctx.track, ctx.builder, ctx.map, undefined, stop.depart))
        this.onPathReady(ctx);
      else this.setState('noRoute');
      return;
    }
    sfx('train.arrive', this.sound());
    this.loadThumps = 0;
    if (st.hasFreePlatform()) {
      st.occupants.add(this.id);
      this.setState('loading');
    } else this.setState('waiting');
  }

  private tickLoad(gdt: number, ctx: TickCtx) {
    const st = this.atStation;
    if (!st) {
      this.setState('noRoute');
      return;
    }
    const atDetour = this.detour === st.id;
    const stop: StopPlan = atDetour
      ? { ...defaultStop(st.id), load: 'none', unload: 'none', waitFull: false }
      : (this.currentStop ?? defaultStop(st.id));
    if (stop.refuel && this.stateTime < gdt * 1.5) {
      // top up once on arrival (a fuel detour too): a station with a dock (a depot, a warehouse,
      // a Townhouse) fills every tank from its store, a station supplied with fuel or water what
      // it supplies from its trackside supplier in reach, or from the global stock where the mode
      // has one (`stationStore`); the crew settles what it owes there. Elsewhere nothing.
      const store = stationStore(ctx.stores, st);
      const all = !!ctx.stores.dockOf(st);
      const taken = store
        ? this.fillUp(store, ctx.stores.grid, {
            fuel: all || st.refuelsFuel,
            coal: all || st.refuelsCoal,
            liquid: all || st.refuelsLiquid,
            water: all || st.refuelsWater,
          })
        : {};
      for (const [k, v] of Object.entries(taken)) {
        bump(this.trip.fuel, `refuel_${k}`, v);
        this.flowAcc[k] = (this.flowAcc[k] ?? 0) - v;
      }
    }
    if (atDetour) {
      if (this.stateTime >= MIN_DWELL) this.depart(ctx);
      return;
    }
    let busy = false;
    // in passenger units: Loading Cranes moves freight `cranes` times as fast, out of the same time
    const cranes = hasResearch('loading_cranes') ? 2 : 1;
    const own = this.locos[0]?.def.loadMul ?? 1;
    let budget = st.loadRate * st.loadBoost * rules.loadRateMul * researchMul('track') * own * gdt;
    // the job it came in with: a delivery below may finish it and start the next one
    const working = this.job;
    const fareTiles = hasResearch('distance_fares') ? 20 : 40;
    // unload: contract cargo is credited first, everything else enters the station's store
    this.flowTimer += gdt;
    for (const w of this.wagons) {
      if (stop.unload === 'none') break;
      if (!w.cargo || w.amount <= 0) continue;
      // never hand back what was taken on right here (a warehouse would just refill the wagon)
      // (a contract train on its way to put down what blocks its wagons does hand it back)
      if (w.origin === st.id && !(this.job && this.jobPhase === 'dest' && !this.hasJobCargo()))
        continue;
      if (cargoClass(w.cargo) === 'people') {
        // passengers only alight at a station that takes them (a town) and pay per head
        if (!st.accepts(w.cargo)) continue;
        const n = Math.min(w.amount, budget);
        if (n <= 1e-6) continue;
        const origin = w.origin !== null ? ctx.builder.stationById(w.origin) : undefined;
        const dist = origin ? Math.abs(origin.x - st.x) + Math.abs(origin.y - st.y) : 10;
        const fare = n * cargoDef(w.cargo).price * (1 + Math.min(3, dist / fareTiles));
        ctx.earn(fare, this.headPos ?? undefined);
        this.trip.income += fare;
        ctx.onPassengers(st, n, false);
        w.amount -= n;
        budget -= n;
        busy = true;
        bump(this.trip.delivered, w.cargo, n);
        if (w.amount < 1e-3) {
          w.amount = 0;
          w.cargo = null;
          w.origin = null;
        }
        continue;
      }
      // where the load can go: the landmarks in reach that still miss it (whatever the station
      // accepts), a contract for it here, then the store of a depot, a warehouse or a Townhouse,
      // up to its room
      const contractable = !st.def.pool && st.accepts(w.cargo);
      const wanted = ctx.landmarkWants(st, w.cargo);
      if (!st.isStore && !contractable && wanted <= 1e-6) continue;
      let n = Math.min(w.amount, budget * cranes);
      if (n <= 1e-6) continue;
      const event = { cargo: w.cargo, origin: w.origin ?? -1, station: st, train: this };
      const forLandmark =
        wanted > 1e-6 ? ctx.landmarkCredit({ ...event, amount: Math.min(n, wanted) }) : 0;
      const handed: DeliveryEvent = { ...event, amount: n - forLandmark };
      const credited = contractable ? ctx.onDelivery(handed) : 0;
      if (handed.paid) this.trip.paid += handed.paid;
      const left = n - forLandmark - credited;
      const toStore = st.isStore ? Math.min(left, st.roomFor(w.cargo)) : 0;
      // Overflow Sales: what the full store has no room for is sold; landmarks, the Laboratory and
      // contracts have had their share above, and a contract's load is sold only where it is bound
      let sold = 0;
      if (
        left - toStore > 1e-6 &&
        hasResearch('overflow_sales') &&
        st.isStore &&
        st.accepts(w.cargo) &&
        (!working || (working.destId === st.id && working.cargo === w.cargo))
      ) {
        const money = ctx.sellSurplus?.(w.cargo, left - toStore, this.headPos ?? undefined) ?? 0;
        if (money > 0) {
          sold = left - toStore;
          this.trip.income += money;
        }
      }
      n = forLandmark + credited + toStore + sold;
      if (n <= 1e-6) continue;
      if (toStore > 0) {
        st.store(w.cargo, toStore);
        ctx.onStored?.({ ...event, amount: toStore });
        this.flowAcc[w.cargo] = (this.flowAcc[w.cargo] ?? 0) + toStore;
      }
      w.amount -= n;
      budget -= n / cranes;
      busy = true;
      if (this.mode === 'freight' && !this.job) this.dropped = true;
      bump(this.trip.delivered, w.cargo, n);
      this.trip.worth += n * cargoDef(w.cargo).price;
      if (w.amount < 1e-3) {
        w.amount = 0;
        w.cargo = null;
        w.origin = null;
        for (const c of w.def.accepts ?? []) (this.freed ??= new Set()).add(c);
        this.wagonEmptied();
      }
    }
    if (this.flowTimer >= 90) this.flushFlow(ctx, st);
    // load what the station makes, or its store holds, when a later stop takes it. A roaming
    // train takes goods on only at a producer's own pile (`pickupPile`) or, on freight, for a
    // depot at an upload pile (`uploadPile`), and there not at a stop where it put goods down:
    // those stay. A transport train only takes passengers
    const job = this.job;
    const roaming = this.dynamic && !job;
    const upload = roaming && this.mode === 'freight' && st.uploadPile && !this.dropped;
    const produced =
      roaming && !st.pickupPile && !upload
        ? []
        : st.availableCargo().filter((c) => {
            // at a contract's origin only the contract's cargo comes aboard
            if (job && st.id === job.originId) return c === job.cargo;
            if (this.mode === 'transport') return cargoClass(c) === 'people';
            if (!upload) return true;
            return this.wagons.some((w) => w.def.accepts?.includes(c)) && ctx.depotTakes(this, c);
          });
    // a dynamic train has no fixed route: any other station may take what it loads here; a
    // train on a contract follows the job's two stops
    const routeStations = (
      this.dynamic && !job
        ? ctx.builder.stations.filter((s) => ctx.builder.platformTiles(s).length > 0)
        : this.route.map((id) => ctx.builder.stationById(id))
    ).filter((s): s is Station => !!s && s !== st);
    // goods go on to a station that wants them, or to a store that is not the one they came out
    // of (two warehouses of one town are one store; two unbound warehouses count as one too)
    const oneStore = (a: Station, b: Station) =>
      a.dock && b.dock ? a.dock.key === b.dock.key : !!a.def.stockpile && !!b.def.stockpile;
    // a station within reach of a restoring landmark that misses the cargo takes it too
    const taker = (c: string) =>
      routeStations.some((s) =>
        cargoClass(c) === 'people'
          ? s.accepts(c)
          : (s.isStore ? !oneStore(s, st) : s.accepts(c)) || ctx.landmarkWants(s, c) > 1e-6,
      );
    let allFull = true;
    let canLoadAny = false;
    for (const w of this.wagons) {
      if (stop.load === 'none') break;
      if (budget <= 0) break;
      // a wagon that holds nothing (the maintenance wagon) is never waited on
      if (w.def.capacity <= 0) continue;
      if (w.cargo && w.amount >= w.def.capacity * levelMul(w.level) - 1e-3) continue;
      const options = produced.filter(
        (c) => (w.def.accepts ?? []).includes(c) && (!w.cargo || w.cargo === c) && taker(c),
      );
      if (!routeStations.length) break;
      if (!options.length) continue;
      // prefer the cargo with the most in storage
      options.sort((a, b) => st.stored(b) - st.stored(a));
      const c = options[0];
      const cap = w.def.capacity * levelMul(w.level);
      const room = cap - (w.cargo === c ? w.amount : 0);
      // never load beyond what the engines can haul
      const spareTonnes = this.power - this.weight;
      const pace = cargoClass(c) === 'people' ? 1 : cranes;
      const want = Math.min(room, budget * pace, Math.max(0, spareTonnes / cargoDef(c).weight));
      if (want <= 1e-6) {
        allFull = false;
        continue;
      }
      canLoadAny = true;
      allFull = false;
      // nothing on hand right now: wait for output (the wait-for-full rule decides how long)
      if (st.stored(c) < Math.min(want, 1)) continue;
      const n = st.take(c, want);
      if (n <= 0) continue;
      if (!w.cargo) {
        w.cargo = c;
        w.amount = 0;
        w.origin = st.id;
      }
      w.amount += n;
      budget -= n / pace;
      this.loadedHere += n;
      bump(this.trip.loaded, c, n);
      if (cargoClass(c) === 'people') ctx.onPassengers(st, n, true);
      // still taking goods on: stay while the station keeps handing them over
      if (n > 1e-6 && (st.stored(c) >= 1 || n >= want * 0.5)) busy = true;
      if (w.amount < cap - 1e-3) allFull = false;
      else this.thump();
    }
    // wait for full wagons only while the station still has something to give, and never when
    // the tanks are low (fuel comes first)
    // a scheduled train waits for its wagons to fill while the station keeps producing (up to
    // the dwell limit); a roaming train only waits while there is still a pile to take from
    const canFill = this.dynamic
      ? produced.some((c) => st.stored(c) >= 1)
      : produced.some((c) => st.stored(c) >= 1 || st.productionPerWeek > 0);
    const waitFull = stop.load !== 'none' && stop.waitFull && canFill && canLoadAny && !this.eco;
    if (waitFull && !allFull && this.stateTime < this.fullWait) busy = true;
    const maxDwell =
      stop.maxDwell && stop.maxDwell > 0
        ? stop.maxDwell
        : waitFull
          ? this.fullWait
          : this.loadingWait;
    const minDwell = Math.max(MIN_DWELL, stop.minDwell ?? 0);
    // the first round of a train just sent out: what it has goes, so that something arrives soon
    const firstDue =
      !this.lastTrip &&
      !!stop.firstDwell &&
      this.stateTime >= stop.firstDwell &&
      (!waitFull || this.totalCargo() >= 1);
    if ((!busy && this.stateTime >= minDwell) || this.stateTime >= maxDwell || firstDue)
      this.depart(ctx);
  }

  private depart(ctx: TickCtx) {
    const st = this.atStation;
    // an idle train asking again: it never tried to load where it stands
    const wasIdle = this.state === 'idle';
    if (st) {
      st.occupants.delete(this.id);
      this.flushFlow(ctx, st);
      // the crew pays for what it ate while it stood here: at the store it fills up from, else at
      // the store of the town the station stands in
      const store =
        stationStore(ctx.stores, st) ?? ctx.stores.drawsFrom(ctx.stores.townStore(st.x, st.y));
      if (store) this.settle(store);
    }
    this.atStation = null;
    if (this.maintaining) {
      const job = this.maint;
      this.detour = null;
      if (this.tooHeavy()) return;
      // a stop on the way: it goes on with the job it holds
      if (job && this.dispatch(ctx.track, ctx.builder, ctx.map)) this.onPathReady(ctx);
      else this.nextWork(ctx);
      return;
    }
    if (this.route.length < 1) {
      this.setState('noRoute');
      return;
    }
    const wasDetour = this.detour !== null && st?.id === this.detour;
    this.detour = null;
    const leaving = wasDetour ? undefined : this.currentStop;
    const jobWants = wasDetour ? 'none' : this.stepJob(st);
    if (jobWants === 'stay' && st) {
      // at the contract's origin with nothing aboard yet: keep waiting for the load
      this.atStation = st;
      st.occupants.add(this.id);
      this.loadedHere = 0;
      this.setState('loading');
      return;
    }
    // otherwise the job's two-stop schedule is in force, its index set by the job bookkeeping
    const program = jobWants !== 'go' && !wasDetour;
    if (program && this.dynamic) {
      // what it put down in a store it takes up to a depot itself once it has stood idle there:
      // left standing, a lone train would never bring those goods on
      const takeUp = wasIdle && !!st?.uploadPile;
      // a Townhouse and a warehouse of one town are one pile: the stop is either of them
      const here = (s: Station | undefined) =>
        !!s && (s === st || (!!st?.uploadPile && s.dock === st.dock));
      let next = ctx.chooseNext(this);
      if (
        next !== null &&
        st &&
        here(ctx.builder.stationById(next)) &&
        ((this.dropped && !takeUp) || (this.loadedHere < 1 && !wasIdle))
      ) {
        // nothing came aboard here, or what the train put down here is what makes the stop
        // worth picking: the pick is stale, look elsewhere for a minute
        for (const s of ctx.builder.stations) if (here(s)) this.badTargets.set(s.id, ctx.now + 60);
        next = ctx.chooseNext(this);
      }
      if (next !== null && next !== st?.id) {
        this.schedule = [defaultStop(next)];
        this.routeIndex = 0;
      } else if (next !== null && st) {
        // this station is still the best pick, or something worth hauling turned up where the
        // train stood idle: load as its output comes in, once a platform is free
        this.schedule = [defaultStop(st.id)];
        this.routeIndex = 0;
        this.atStation = st;
        this.loadedHere = 0;
        if (takeUp) this.dropped = false;
        if (st.hasFreePlatform()) {
          st.occupants.add(this.id);
          this.setState('loading');
        } else this.setState('waiting');
        return;
      } else {
        // nothing worth doing right now: stay where it stands, holding no platform, and ask again
        // in a while (a train that just finished here drops the note of its last run)
        this.atStation = st;
        this.idle(wasIdle ? undefined : '');
        return;
      }
    } else if (program) this.routeIndex = (this.routeIndex + 1) % this.route.length;
    if (this.routeIndex === 0 && !wasDetour) {
      this.trip.endedAt = ctx.now;
      this.lastTrip = this.trip;
      this.trip = newTrip(ctx.now);
    }
    if (this.tooHeavy()) return;
    sfx('train.whistle', this.sound('depart'));
    // prefer a path that keeps clear of tiles other trains stand on (takes the loop when one is
    // free); fall back to the plain shortest path
    const avoid = (x: number, y: number) => ctx.occupied(x, y, this.id);
    const mode = leaving?.depart ?? 'auto';
    if (
      this.dispatch(ctx.track, ctx.builder, ctx.map, avoid, mode) ||
      this.dispatch(ctx.track, ctx.builder, ctx.map, undefined, mode)
    ) {
      // setting off: what it put down at this stop stays behind
      this.dropped = false;
      if (!this.planFuelDetour(ctx)) this.onPathReady(ctx);
      else if (this.path) this.setState('moving');
    } else if (this.leaveBroken(ctx)) {
      // no way on from the failed piece it stands on: it gets off that first
    } else if (this.dynamic) {
      // a roaming train remembers the station it could not reach and picks another one soon
      this.badTargets.set(this.route[this.routeIndex % this.route.length], ctx.now + 240);
      this.atStation = st;
      this.idle(ENGLISH.trainNote.noTrackToStop);
    } else this.setState('noRoute');
  }

  /** Too much on the hook to set off: it stands and says so. */
  private tooHeavy(): boolean {
    if (this.weight <= this.power + 1e-6) return false;
    this.setState('overweight');
    this.lastMessage = ENGLISH.trainNote.tooHeavy;
    return true;
  }

  /**
   * Head-on meeting: back off to the previous stop (or any path that avoids the other train)
   * and let the oncoming train through. Returns false when there is nowhere to go.
   */
  planRetreat(ctx: TickCtx, group: number[] = []): RetreatPlan | null {
    if (!this.trail.length || this.blockedBy === null || this.holding) return null;
    if (['noFuel', 'noPower', 'overweight', 'stranded'].includes(this.state)) return null;
    const members = [...new Set([this.id, this.blockedBy, ...group])];
    const theirs = new Set<number>();
    for (const id of members)
      if (id !== this.id) for (const key of ctx.trainPath(id)) theirs.add(key);
    const w = ctx.track.w;
    if (this.occupancyKeys(w).every((key) => !theirs.has(key))) return null;
    const platforms = new Set<number>();
    for (const station of ctx.builder.stations)
      for (const tile of ctx.builder.platformTiles(station)) platforms.add(tile.y * w + tile.x);
    return this.refugePlan(ctx, members, theirs, platforms);
  }

  /**
   * Where an idle train, or one at work on a piece (`Fleet.yieldWork`), can go to get out of the way
   * of `group`, the trains whose route crosses the tiles it stands on: the nearest place that holds
   * the whole consist off every route in `spots.theirs`, in a siding when one is free, else on plain
   * track, a platform or a depot gate no other train is bound for. The way there crosses no other
   * train, no other escape and no claim of a train outside the group; the group's claims give way to
   * the move. With `through` the way may cross the trains of the group: the way it would take were
   * they to back off. Null when there is nowhere to go.
   */
  planAside(ctx: TickCtx, group: number[], spots: AsideSpots, through = false): RetreatPlan | null {
    if (this.state !== 'idle' && this.state !== 'repairing') return null;
    if (this.holding || !this.trail.length) return null;
    const members = [...new Set([this.id, ...group])];
    const past = through ? new Set(group) : undefined;
    const plan = (only?: Set<number>) =>
      this.refugePlan(ctx, members, spots.theirs, spots.bound, past, only);
    return plan(spots.sidings) ?? plan();
  }
  /**
   * The way an idle train in the way would take aside were the trains in that way gone (from
   * `planAside` with `through`), or null. It counts as the idle train's route (`pathTileKeys`), so
   * the jam resolution sees a train standing in it and can back that train off.
   */
  wantAside(path: readonly PathSegment[] | null) {
    this.wantTiles = path ? path.map((s) => ({ x: s.x, y: s.y })) : null;
  }

  /**
   * Whether a refuge leaves the train a way on (`refugePlan`): from where the way there ends, it
   * can run, either end first, to its next stop, or, idle, back to the station it stood at. Null
   * when there is nothing to check: no such stop, or no way there from where the train stands
   * now either, so no refuge leaves it worse off.
   */
  private onwardTest(ctx: TickCtx): ((path: readonly PathSegment[]) => boolean) | null {
    const stop = this.route.length ? this.route[this.routeIndex % this.route.length] : null;
    const id = this.state === 'idle' ? (this.atStation?.id ?? stop) : (this.detour ?? stop);
    const head = this.trail.at(-1)?.seg;
    if (id === null || !head) return null;
    const station = ctx.builder.stationById(id);
    const plat = station ? ctx.builder.platformTiles(station) : [];
    if (!plat.length) return null;
    const w = ctx.track.w;
    const key = `${id}|${ctx.track.version}|${ctx.now}`;
    if (this.onwardMemo?.key !== key)
      this.onwardMemo = { key, states: statesReaching(ctx.track, plat, this.canUse) };
    const { states } = this.onwardMemo;
    const on = (x: number, y: number, entry: Dir) => states.has(stateKey(w, x, y, entry));
    const rear = this.reversedTrail().trail.at(-1)?.seg;
    if (!on(head.x, head.y, head.in) && !(rear && on(rear.x, rear.y, rear.in))) return null;
    const length = this.length;
    return (path) => {
      // the head stops at the last tile's centre: on through it, head first
      const last = path[path.length - 1];
      if (on(last.x, last.y, last.in)) return true;
      // or rear first, from the tile the rear stands on (`rearOn`; the first, when the way is
      // shorter than the train): looking back from the head would count a stop under the cars,
      // which the rear runs away from
      const s = path[Math.max(0, rearOn(ctx.track, path, length))];
      return on(s.x, s.y, s.out);
    };
  }

  /**
   * The shorter way, either end first, to a refuge that holds the whole consist: plain track off
   * the routes in `theirs` and off the tiles in `barred` (and on the tiles of `only`, when given),
   * from which the train has a way on (`onwardTest`). The way never crosses another train or
   * another escape, nor a claim of a train outside `members`; with `through`, it may cross the
   * trains in that set.
   */
  private refugePlan(
    ctx: TickCtx,
    members: number[],
    theirs: Set<number>,
    barred: Set<number>,
    through?: Set<number>,
    only?: Set<number>,
  ): RetreatPlan | null {
    const w = ctx.track.w;
    const standing = through
      ? (x: number, y: number) =>
          ctx.occupants(x, y, this.id).some((id) => id !== this.id && !through.has(id))
      : (x: number, y: number) => ctx.occupied(x, y, this.id);
    const avoid = (x: number, y: number) => {
      if (standing(x, y) || ctx.recoveryOwner(x, y, this.id) !== null) return true;
      const owner = ctx.claimedBy(x, y, this.id);
      // Waiting group members surrender future claims to the chosen escape move. Physical
      // occupancy and other groups' reservations are never surrendered.
      return owner !== null && !members.includes(owner);
    };
    const refuge = (x: number, y: number) => {
      const key = y * w + x;
      const piece = ctx.track.get(x, y);
      return (
        !!piece &&
        piece.links.length === 1 &&
        !piece.unit &&
        !theirs.has(key) &&
        !barred.has(key) &&
        (!only || only.has(key)) &&
        !avoid(x, y)
      );
    };
    const onward = this.onwardTest(ctx) ?? undefined;
    const reversed = this.reversedTrail();
    const track = ctx.track;
    const arc = (way: PathSegment[]) =>
      way.reduce((sum, p) => sum + track.segLength(p.x, p.y, p.in, p.out), 0);
    const plans: RetreatPlan[] = [];
    for (const flip of [false, true]) {
      const points = flip ? reversed.trail : this.trail;
      const head = points[points.length - 1]?.seg;
      if (!head) continue;
      const path = findRefugePath(track, head, this.length, avoid, refuge, this.canUse, onward);
      if (path) plans.push({ path, flip, group: members, distance: arc(path) });
    }
    return plans.sort((a, b) => a.distance - b.distance)[0] ?? null;
  }

  /**
   * Pull aside along a plan (from `planRetreat`, or `planAside` for an idle train), reserved before
   * anything changes, both legs of a shunt with it. An idle train, one at work on a piece, or one
   * standing with no stop at all, makes way and idles where the way ends; any other waits there to
   * go on (`yielding`).
   */
  retreat(ctx: TickCtx, group: number[] = [], plan = this.planRetreat(ctx, group)): boolean {
    if (!plan) return false;
    const way = plan.back ? [...plan.path, ...plan.back] : plan.path;
    if (!ctx.reserveRecovery(this, way, plan.group)) return false;
    // The complete plan is reserved before changing direction or leaving the platform.
    this.aside =
      this.state === 'idle' ||
      this.state === 'repairing' ||
      (this.state === 'noRoute' && !this.route.length);
    this.serviceStop = null;
    if (plan.flip) this.reverseConsist();
    if (this.atStation) this.atStation.occupants.delete(this.id);
    this.atStation = null;
    this.setPath(plan.path, ctx.map, ctx.track, ctx.builder);
    this.shunt = plan.back ?? null;
    this.trackVersion = ctx.track.version;
    this.holding = true;
    this.kept = false;
    this.retreatGroup = plan.group;
    this.yieldCount++;
    this.yieldUntil = ctx.now + 30;
    this.clearHold();
    this.lastMessage = this.aside ? ENGLISH.traffic.makingWay : ENGLISH.traffic.pullingAside;
    this.setState('moving');
    return true;
  }
  /**
   * Note that the escape a working train has just set off along in a jam (`retreat`) gives way to
   * train `other`. True when the last escape it gave way on in a jam was for that train too and it
   * has reached no stop since (`gaveWayTo`, which `arrive` clears): the line keeps the two from
   * passing, and where the escape ends the train says it is kept back (`ENGLISH.traffic.keptBack`).
   * Making way while idle counts for nothing here, though it adds to `yieldCount`. Always false for
   * a train with no stop, or making way.
   */
  gaveWay(other: number): boolean {
    if (!this.holding || this.aside || !this.route.length) return false;
    this.kept = this.gaveWayTo === other;
    this.gaveWayTo = other;
    return this.kept;
  }

  /**
   * A shunt's turn, at the end of its first leg: at rest, wholly on plain track past the switch,
   * the train turns where it stands, no car moving (`reverseConsist`), and sets off along `back`
   * from the tile its rear end was on. When that is not where `back` starts, it neither turns nor
   * goes on (`cancelRetreat`).
   */
  private turn(ctx: TickCtx, back: PathSegment[]) {
    this.shunt = null;
    const rear = this.reversedTrail().trail.at(-1)?.seg;
    const from = back[0];
    if (!rear || rear.x !== from.x || rear.y !== from.y || rear.in !== from.in) {
      this.cancelRetreat(ctx.now);
      return;
    }
    this.reverseConsist();
    this.setPath(back, ctx.map, ctx.track, ctx.builder);
    this.trackVersion = ctx.track.version;
  }

  /** Stop a stale recovery at its current position; physical occupancy remains protected. */
  cancelRetreat(now: number) {
    if (!this.holding) return;
    this.holding = false;
    this.shunt = null;
    this.kept = false;
    this.speed = 0;
    this.yieldUntil = now + 4;
    if (this.aside) {
      // making way: it stops where it is and idles; the fleet moves it on if still in the way
      this.aside = false;
      if (this.state === 'moving') this.idle(ENGLISH.traffic.replan);
      return;
    }
    if (this.state === 'moving' || this.state === 'yielding') {
      this.lastMessage = ENGLISH.traffic.replan;
      this.setState('yielding');
    }
  }
  /**
   * Tile keys of the remaining path and every tile under the cars, plus the way a waiting train
   * wants to take: on from a siding (`yielding`), or aside out of another train's way (`idle`),
   * and the second leg of a shunt.
   */
  pathTileKeys(w: number, ahead = Infinity): Set<number> {
    const out = new Set<number>();
    this.visitPathTiles(w, ahead, (k) => out.add(k));
    return out;
  }

  /**
   * `pathTileKeys(w, ahead)` entered into `into` for this train where no train has a tile yet,
   * without the set: how the fleet reserves the next stretch of every moving train's path.
   */
  reservePathTiles(
    w: number,
    ahead: number,
    into: { has(key: number): boolean; set(key: number, id: number): unknown },
  ) {
    const id = this.id;
    this.visitPathTiles(w, ahead, (k) => {
      if (!into.has(k)) into.set(k, id);
    });
  }

  /** The tile keys `pathTileKeys` holds, in its order, each handed to `visit` (repeats included). */
  private visitPathTiles(w: number, ahead: number, visit: (key: number) => void) {
    for (const p of this.poses) visit(this.poseKey(p, w));
    if ((this.state === 'yielding' || this.state === 'idle') && this.wantTiles)
      for (const s of this.wantTiles) visit(this.tileKey(s.x, s.y, w));
    for (const s of this.shunt ?? []) visit(this.tileKey(s.x, s.y, w, runsAlongX(s.in)));
    if (this.path)
      for (let i = this.firstPointFrom(this.pathPos - 0.5); i < this.pathPts.length; i++) {
        if (this.pathCum[i] > this.pathPos + ahead) break;
        const s = this.pathPts[i].seg;
        visit(this.tileKey(s.x, s.y, w, runsAlongX(s.in)));
      }
  }

  /** Remove from the world: clear platform occupancy. */
  recall() {
    if (this.atStation) this.atStation.occupants.delete(this.id);
    this.atStation = null;
  }

  /**
   * After a load, once, before the train's first tick: it stands at the station it was saved at
   * again (among the station's occupants only while loading: a train waiting for a platform holds
   * none, and an idle one none either), a train backing off for another or making way for it has
   * its escape reserved again (`reserve`) and runs on along it, and any other train with a way
   * runs on along the way it had (`wayJSON`), keeping its speed. The fleet's traffic control
   * calls this for every train before any claim is made or any train moves, so loaded trains find
   * each other on the platforms and their paths are claimed from the first tick. What the save
   * does not hold is settled as play would settle it: a train backing off whose escape cannot be
   * reserved again stops and plans again (making way, it stops and idles), a train under way whose
   * way the save does not hold (a save before v17) or the track no longer carries plans its path
   * again (`replanAfterLoad`), a contract that closed under it (the hand-back was pending, not
   * saved) hands the program back on the first tick, and a train whose station or way is gone
   * stands without a route and looks for one at once.
   */
  resumeAfterLoad(builder: Builder, now: number, reserve: ReserveEscape) {
    const loaded = this.loaded;
    if (!loaded) return;
    this.loaded = null;
    // a train backing off runs on along its escape or stops: it has no other way
    const backing = this.holding;
    if (backing && !this.resumeRetreat(builder, loaded.retreat, reserve)) this.cancelRetreat(now);
    if (this.state === 'loading' || this.state === 'waiting' || this.state === 'idle') {
      const st = loaded.station === null ? undefined : builder.stationById(loaded.station);
      if (st) {
        this.atStation = st;
        if (this.state === 'loading') st.occupants.add(this.id);
      } else if (this.state !== 'idle') this.standAfterLoad();
    }
    if (
      !this.job &&
      this.suspended &&
      ((this.state === 'moving' && !this.holding) || this.state === 'noRoute')
    )
      this.resumePending = true;
    else if (
      backing ||
      !loaded.way ||
      !this.leadsOn(builder, loaded.way.path) ||
      !this.followSaved(builder, loaded.way)
    ) {
      if (this.state === 'moving' && !this.path && !this.replanAfterLoad(builder))
        this.standAfterLoad();
    }
  }
  /**
   * The path of a loaded train under way whose save holds no way it can run on, planned again
   * from its head to where it was bound at the speed it had: the fuel or water service it was
   * heading to, or else the stop (a refuelling detour's station first). The head may already
   * stand on the tile it halts on, short of the middle. A service it can no longer reach is
   * dropped for the stop, as `dispatch` drops it. False when the stop or every way there is gone.
   */
  private replanAfterLoad(builder: Builder): boolean {
    const track = builder.track;
    const head = this.trail[this.trail.length - 1]?.seg;
    if (!head) return false;
    const keys = new Set<number>();
    const service = this.serviceEnd(track);
    if (service) keys.add(service.y * track.w + service.x);
    else for (const p of this.boundTiles(builder)) keys.add(p.y * track.w + p.x);
    const isTarget = (x: number, y: number) => keys.has(y * track.w + x);
    const path = !keys.size
      ? null
      : isTarget(head.x, head.y)
        ? [{ ...head }]
        : this.pathTo(track, { x: head.x, y: head.y, in: head.in }, isTarget);
    if (!path) {
      if (!service) return false;
      this.serviceStop = null;
      return this.replanAfterLoad(builder);
    }
    // leaving the head's tile the way the head runs, it stays on the route it stands on
    this.followAfterLoad(path, builder, path[0].out === head.out ? head.route : undefined);
    return true;
  }
  /**
   * The escape of a loaded train that was backing off for another: the rest of the path it was
   * running and a shunt's second leg, reserved again for the same waiting group. False when the
   * save holds none, the train no longer stands on it or is not under way, the track no longer
   * carries it, or another train or escape is in the way.
   */
  private resumeRetreat(
    builder: Builder,
    retreat: RetreatSave | null,
    reserve: ReserveEscape,
  ): boolean {
    if (this.state !== 'moving' || !retreat || !this.followSaved(builder, retreat)) return false;
    const back = retreat.back?.length ? retreat.back.map((s) => ({ ...s })) : null;
    if (
      (back && !this.pathStillValid(builder.track, back)) ||
      !reserve(back ? [...this.path!, ...back] : this.path!, retreat.group)
    ) {
      this.dropPath();
      return false;
    }
    this.shunt = back;
    this.kept = retreat.kept === true;
    this.retreatGroup = retreat.group;
    return true;
  }
  /**
   * Run on along a saved way from where the head stands, at the speed the train had: true when
   * the track still carries it and the head stands on it where the save has it. A way saved
   * before v17, which holds no `left`, starts on the head's tile or on the one the head is just
   * leaving for it.
   */
  private followSaved(builder: Builder, way: { path: PathSegment[]; left?: number }): boolean {
    const head = this.trail[this.trail.length - 1]?.seg;
    const path = way.path.map((s) => ({ ...s }));
    if (!head || !path.length || !this.pathStillValid(builder.track, path)) return false;
    const under = (s?: PathSegment) => s?.x === head.x && s.y === head.y && s.in === head.in;
    if (way.left === undefined && !under(path[0]) && !under(path[1])) return false;
    this.followAfterLoad(path, builder, path[0].route);
    if (way.left === undefined) return true;
    const at = this.pathTotal - way.left;
    this.pathPos = Math.max(0, at);
    if (at > -1e-6 && under(this.samplePath(this.pathPos).seg)) return true;
    this.dropPath();
    return false;
  }
  /**
   * Whether a saved way still ends where the train is bound: at the fuel or water service it
   * heads to, or else on a platform of its stop (a refuelling detour's station first). What is
   * left of an escape cut short, which a yielding train may still have, ends where it was to pull
   * aside.
   */
  private leadsOn(builder: Builder, path: readonly PathSegment[]): boolean {
    const end = path[path.length - 1];
    if (this.state === 'yielding' || !end) return !!end;
    const service = this.serviceEnd(builder.track);
    if (service) return end.x === service.x && end.y === service.y;
    return this.boundTiles(builder).some((p) => p.x === end.x && p.y === end.y);
  }
  /** Run on along `path` from the head at the speed the train had. */
  private followAfterLoad(path: PathSegment[], builder: Builder, headRoute?: number) {
    const speed = this.speed;
    this.setPath(path, builder.map, builder.track, builder, headRoute);
    this.trackVersion = builder.track.version;
    this.speed = speed;
  }
  /** Forget a way taken up after a load that cannot be run after all. */
  private dropPath() {
    this.path = null;
    this.pathPts = [];
    this.pathCum = [];
    this.pathPos = 0;
  }
  /**
   * The rest of the path the train runs, for a save: from the first tile it still counts as ahead
   * (`pathAhead`, from half a tile behind the head) or, when nearer, the tile of the last point
   * the head has passed, and how far the head has left to run along it.
   */
  private wayJSON(): WaySave | null {
    const path = this.path;
    if (!path || !this.pathPts.length) return null;
    let k = 0;
    while (
      k + 1 < this.pathPts.length &&
      this.pathCum[k] < this.pathPos - 0.5 &&
      this.pathCum[k + 1] <= this.pathPos
    )
      k++;
    const from = Math.max(0, path.indexOf(this.pathPts[k].seg));
    return { path: path.slice(from).map((s) => ({ ...s })), left: this.pathTotal - this.pathPos };
  }
  /**
   * The rest of the escape a train backing off runs (`wayJSON`), and the group it is for; a shunt's
   * second leg too, before the turn, and that it is kept back.
   */
  private retreatJSON(): RetreatSave | null {
    const way = this.holding ? this.wayJSON() : null;
    const back = this.shunt && { back: this.shunt.map((s) => ({ ...s })) };
    const kept = this.kept && { kept: true };
    return (
      way && { path: way.path, group: [...this.retreatGroup], left: way.left, ...back, ...kept }
    );
  }
  /** Nothing to carry on with after a load: stand without a route and look for one at once. */
  private standAfterLoad() {
    this.serviceStop = null;
    this.speed = 0;
    this.setState('noRoute');
    this.stateTime = 10;
  }

  toJSON() {
    const head = this.trail[this.trail.length - 1];
    return {
      id: this.id,
      name: this.name,
      colour: this.colour,
      depot: this.depotId,
      locos: this.locos.map((l) => ({
        uid: l.uid,
        defId: l.def.id,
        level: l.level,
        mode: l.mode,
        inCab: l.inCab,
      })),
      schedule: this.schedule,
      tanks: {
        coal: this.coal,
        oil: this.oil,
        water: this.water,
        battery: this.battery,
        oilKind: this.oilKind,
        // only a train that burns wood or oil in coal's place carries it
        ...(Object.keys(this.fired).length ? { fired: { ...this.fired } } : {}),
      },
      trip: this.trip,
      lastTrip: this.lastTrip,
      wagons: this.wagons.map((w) => ({
        uid: w.uid,
        defId: w.def.id,
        level: w.level,
        cargo: w.cargo,
        amount: w.amount,
        origin: w.origin,
      })),
      routeIndex: this.routeIndex,
      detour: this.detour,
      mode: this.mode,
      ...(this.autoRoute ? { autoRoute: true } : {}),
      jobs: this.jobs,
      job: this.job,
      jobPhase: this.jobPhase,
      suspended: this.suspended,
      distance: this.distance,
      // v14: what the train was doing, so it carries on after a load
      state: this.state,
      stateTime: this.stateTime,
      speed: this.speed,
      // the station it stands at: loading, waiting for a platform, or idle there (a train loaded
      // and saved again before its first tick has not looked it up yet)
      station: this.atStation?.id ?? this.loaded?.station ?? null,
      holding: this.holding,
      // v17: the escape is an idle train making way, which idles where it ends
      aside: this.aside,
      // the escape it is backing off along, and the group it was reserved for
      retreat: this.loaded ? this.loaded.retreat : this.retreatJSON(),
      // v17: the way any other train with one runs, which it runs on along after a load (before,
      // a train under way planned its path again)
      way: this.loaded ? this.loaded.way : this.holding ? null : this.wayJSON(),
      blockedTime: this.blockedTime,
      // v17: the train a yielding train last found in its way, and the tiles of the way a waiting
      // train would take once the line clears: on from a siding, or aside (`wantAside`)
      blockedBy: this.state === 'yielding' ? this.blockedBy : null,
      want: this.wantTiles && this.wantTiles.map((s) => [s.x, s.y]),
      yieldCount: this.yieldCount,
      // the game time until which it is not asked to back off again, and a yielding train sets
      // off ignoring other trains a minute after it
      yieldUntil: this.yieldUntil,
      // v17: the game time from which it may look again for a way aside, and from which a jam it
      // is in may be searched again
      asideRetry: this.asideRetry,
      recoveryRetry: this.recoveryRetry,
      // the stations a roaming train ruled out, with the game time each comes back
      badTargets: [...this.badTargets],
      // the fuel or water service it is heading to before its stop, and the game time it next
      // looks for one
      serviceStop: this.serviceStop && { ...this.serviceStop },
      nextFuelCheck: this.nextFuelCheck,
      head: head
        ? { x: head.seg.x, y: head.seg.y, in: head.seg.in, reversed: this.reversed }
        : null,
      reversed: this.reversed,
      // at full precision, since a car placed a hair off can reach its stop a tick early or late;
      // since v14 with the route of a multi-tile piece, which the tile alone may not tell
      trail: this.trail.map((p) => [
        p.x,
        p.y,
        p.seg.x,
        p.seg.y,
        p.seg.in,
        p.seg.out,
        ...(p.seg.route === undefined ? [] : [p.seg.route]),
      ]),
      // v17: the note it shows
      note: this.lastMessage,
      // v18: a freight train has put goods down at the stop it stands at
      dropped: this.dropped,
      // the food and sand it owes the next store; a file without them owes nothing
      ...owedJSON(this.owed),
      // the job it holds, where it waits and what its repairs left owing; a file without them has
      // none of these
      ...maintJSON(this.maint, this.heldJob, this.parkAt, this.repairOwed),
    };
  }

  static fromJSON(j: ReturnType<Train['toJSON']>, track: TrackGraph): Train {
    const t = new Train(
      j.locos.map((l) => ({
        uid: l.uid,
        def: locoDef(l.defId),
        level: l.level,
        mode: l.mode,
        inCab: l.inCab,
      })),
      j.name,
      j.id,
    );
    t.colour = savedTrainColour(j.colour);
    // a file without it has trains of no depot, which `Fleet.settleHomes` finds one for
    t.depotId = j.depot ?? null;
    t.wagons = j.wagons.map((w) => ({
      uid: w.uid,
      def: wagonDef(w.defId),
      level: w.level,
      cargo: w.cargo,
      amount: w.amount,
      origin: w.origin,
    }));
    t.schedule = j.schedule.map((s) => ({ ...defaultStop(s.stationId), ...s }));
    t.routeIndex = j.routeIndex;
    t.detour = j.detour ?? null;
    t.jobs = j.jobs ?? [];
    t.job = j.job ?? null;
    t.jobPhase = j.jobPhase === 'dest' ? 'dest' : 'origin';
    t.suspended = j.suspended
      ? {
          schedule: j.suspended.schedule.map((s) => ({ ...defaultStop(s.stationId), ...s })),
          routeIndex: j.suspended.routeIndex,
        }
      : null;
    // the migration steps map the old mode names to the current ones and fill the battery
    t.mode = DYNAMIC_MODES.includes(j.mode) || j.mode === 'maintenance' ? j.mode : 'schedule';
    t.autoRoute = !!j.autoRoute;
    t.coal = j.tanks.coal;
    t.oil = j.tanks.oil;
    t.water = j.tanks.water;
    t.battery = Math.min(t.batteryCap, j.tanks.battery);
    t.oilKind = j.tanks.oilKind === 'diesel' ? 'diesel' : 'oil';
    for (const id of ['wood', 'oil', 'diesel']) {
      const part = j.tanks.fired?.[id];
      if (typeof part === 'number' && part > 0) t.fired[id] = part;
    }
    t.trip = { ...newTrip(0), ...j.trip };
    t.lastTrip = j.lastTrip ? { ...newTrip(0), ...j.lastTrip } : null;
    t.distance = j.distance;
    if (j.trail && j.trail.length >= 2 && j.trail.every(([, , sx, sy]) => track.has(sx, sy))) {
      t.restoreTrail(j.trail, !!j.reversed);
    } else if (j.head) {
      t.spawnAt(track, j.head.x, j.head.y, j.head.in as Dir);
    }
    // placing the consist stopped it: the speed it had comes after
    t.state = j.state;
    // an engine with no tank that was saved out of fuel stands for want of rods
    t.rodsIn = !(j.state === 'noFuel' && !t.hasSteam && !t.hasDiesel);
    t.stateTime = j.stateTime;
    t.speed = j.speed;
    t.holding = j.holding;
    t.aside = j.aside;
    t.blockedTime = j.blockedTime;
    t.yieldCount = j.yieldCount;
    t.yieldUntil = j.yieldUntil;
    t.asideRetry = j.asideRetry;
    t.recoveryRetry = j.recoveryRetry;
    t.badTargets = new Map(j.badTargets);
    t.serviceStop = j.serviceStop && { ...j.serviceStop };
    t.nextFuelCheck = j.nextFuelCheck;
    t.dropped = j.dropped === true;
    t.owed = { food: owedOf(j.owed?.food), sand: owedOf(j.owed?.sand) };
    t.maint = maintOf(j.maint);
    t.heldJob = maintOf(j.heldJob);
    t.parkAt = parkAtOf(j.parkAt);
    t.repairOwed = repairOwedOf(j.repairOwed);
    // a yielding train looks again only every two seconds: until then what it last found holds
    if (t.state === 'yielding') {
      t.blockedBy = j.blockedBy;
      t.blocked = j.blockedBy !== null;
    }
    t.wantTiles = j.want && j.want.map(([x, y]) => ({ x, y }));
    // the station, the escape and the way wait for the builder (`resumeAfterLoad`)
    t.loaded = { station: j.station, retreat: j.retreat, way: j.way };
    // the note it showed, but that it is jammed: the fleet says so again while the jam lasts, and
    // keeps what it would say after only while it runs (`Fleet.keepJamNotes`)
    t.lastMessage = j.note === ENGLISH.traffic.jammed ? '' : j.note;
    if (t.consistProblem) t.lastMessage = t.consistProblem;
    return t;
  }
}
