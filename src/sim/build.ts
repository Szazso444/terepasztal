import { DIRS, DIR_DX, DIR_DY, Dir, rotateDir, TILE_H, TILE_W, tileToWorld } from '../engine/iso';
import { Terrain, TERRAIN_NAMES, inBounds, terrainAt, type GameMap } from '../world/tiles';
import { NO_LEVEL, levelAt, tileLevels } from '../world/elevation';
import { reshape, type Reshape } from '../world/reshape';
import type { RegionState } from '../world/regions';
import {
  CLASS_N,
  LINES,
  TrackGraph,
  pieceCost,
  footprintOf,
  isUnitKind,
  memberClear,
  makePiece,
  boreColumns,
  BELOW,
  surfaceY,
  type Bore,
  networkOf,
  portClass,
  classesJoin,
  rotationCount,
  type TrackClass,
  type TrackItem,
  type TrackKind,
  type TrackPiece,
  type TrackTuple,
} from '../world/track';
import { nearAnchor, type SwitchForm } from '../world/trackGeom';
import {
  ABOVE,
  BORE_RAMP,
  isOff,
  levelOf,
  levelOfStretch,
  offsetOf,
  onRampOf,
  rampOf,
  type BorePiece,
} from '../world/below';
import { DIR_DX as DDX, DIR_DY as DDY, opposite } from '../engine/iso';
import { SUPPLY_DEFS, type Catenary, type SupplyKind } from './catenary';
import { TrackWear } from './wear';
import {
  content,
  dataName,
  type BuildingDef,
  type DecorDef,
  type Cost,
  type Gauge,
  type Recipe,
  type StationDef,
} from '../data/content';
import { daySeconds, rules } from './rules';
import {
  Station,
  terrainFactorAt,
  stationDef,
  stationFootprint,
  stationGates,
  depotTrackTiles,
  MAX_LEVEL,
} from './stations';
import { isOpen, levelKey, lockReason, trackKey, type UnlockKey } from './unlocks';
import type { Economy } from './economy';
import { scaleCost, type ResourceStore, type StoreRegistry } from './stores';
import type { LandmarkEffects } from './landmarks';
import {
  buildingDef,
  standsInside,
  buildingLevel,
  buildingUpgradeCost,
  worksMaxLevel,
  buildingFootprint,
  buildingSpan,
  BuildingMap,
  BUILDING_DEFS,
  givesPower,
  mayGivePower,
  switchRecipe,
  type Building,
} from './buildings';
import {
  advanceWork,
  deliverToSite,
  isSite,
  startSite,
  startWork,
  workProgress,
  type Upgraded,
  type Work,
  type WorkSite,
  shutByWork,
} from './upgrade';
import { biomeDef, biomeAt } from './biomes';
import { inSupplyMode } from './supply';
import { hasGlobalStock, offeredInMode } from './gameMode';
import { wrapRotation } from './rotation';
import { facingRotations } from './facing';
import { FAIRWAY, jettyTiles } from './harbour';
import { StationIndex } from './stationIndex';
import { STR } from '../strings';
import { cargoWord } from './cargo';
import {
  bridgeCapacity,
  bridgeCarries,
  bridgeRefusal,
  connectedPlatforms,
  MAX_DECK_HEIGHT,
  RAISE_SHARE,
  spanLevel,
  strongerBridge,
} from './bridges';
import { PYLON_GAP, powerLinks, powerNodes, type PowerNode } from './power';
import {
  rampLength,
  fitsUnder,
  topUnderDeck,
  type Lower,
  minRise,
  structureTop,
  LOWER_TOPS,
  MAX_RISE,
  STANDARD_RISE,
  M_PX,
  POLE_AT,
  SUPPORTS,
  TILE_METRES,
  wireClearance,
  type UpperLine,
} from '../world/clearance';
import {
  climbAxes,
  railLevel,
  railProfile,
  rampReach,
  supportedDeck,
  type RailBed,
} from '../world/railProfile';
import {
  NO_OVERPASSES,
  planOverpasses,
  passingOver,
  type OverpassGround,
  type Overpasses,
} from '../world/overpass';
import { sfx } from '../engine/audio';
import { planReclass, type PieceChange, type ReclassDir } from '../world/reclass';
import { continuesLine, onRails, stone } from './mountainTrack';
import {
  Roads,
  SPUR_REACH,
  crossingRefusal,
  findSpur,
  roadCost,
  roadLinks,
  roadServes,
  type RoadLinks,
} from './roads';
import { hasDoors, streetDoors, type Door, type PlaceAt } from './doors';
import {
  RAMP_LENGTH,
  TUNNEL_COVER,
  Underground,
  drillLine,
  faceTo,
  touchesWater,
  type DigPlan,
  type DigWork,
  type Portal,
} from './underground';
import type { BuildLog, PieceSpec } from './buildLog';
import { hasResearch } from './researchEffects';

const trackData = content.track;

export type { DecorDef };
export const DECOR_DEFS: DecorDef[] = content.decor;
export function decorDef(id: string): DecorDef {
  // a plain walk, as `stationDef`: the step asks for every decor, and `find` would make a closure
  for (let i = 0; i < DECOR_DEFS.length; i++) if (DECOR_DEFS[i].id === id) return DECOR_DEFS[i];
  throw new Error(`unknown decor ${id}`);
}
export interface Decor {
  id: string;
  x: number;
  y: number;
  rot: number;
}
/** World-pixel offset from the tile centre where a decor sprite stands (signals sit beside the rails). */
export function decorOffset(d: { id: string; rot: number }): { dx: number; dy: number } {
  if (d.id === 'signal') {
    const fx = DIR_DX[d.rot] * 0.3 + DIR_DY[d.rot] * 0.24;
    const fy = DIR_DY[d.rot] * 0.3 - DIR_DX[d.rot] * 0.24;
    const p = tileToWorld(fx, fy);
    return { dx: Math.round(p.x), dy: Math.round(p.y) };
  }
  if (d.id === 'power_line') {
    const p = tileToWorld(0.3, -0.3);
    return { dx: Math.round(p.x), dy: Math.round(p.y) };
  }
  return { dx: 0, dy: 0 };
}

/** A recipe switch of a placed works (`Builder.buildingSwitches`). */
export interface SwitchOffer {
  id: string;
  /** the level of the works it is offered from */
  fromLevel: number;
  /** what a batch takes and gives in the running chain */
  recipe: Recipe;
  picked: boolean;
  open: boolean;
  /** why it cannot be picked, in the words the player reads; null when open */
  reason: string | null;
}
export interface PlacementCheck {
  ok: boolean;
  cost: Cost;
  reason?: string;
  /** the key of the store that pays `cost` (`Builder.payerAt`); absent when nothing is paid */
  payer?: string;
  /** Hard: it goes up as a construction site, at no cost now (`Builder.siteCheck`) */
  site?: boolean;
  /** refused for want of goods: what the store looked at lacks of them (the reason names it in words) */
  missing?: Cost;
  /**
   * goods given back when it is built, past what `cost` took off: the standing track it goes over
   * gives more of them than it takes (`Builder.netted`)
   */
  back?: Cost;
}

/** Where the houses keep their works, which the builder cannot reach: set by `HouseRegistry`. */
export interface HouseWorks {
  /** the level of the house at the tile, which is how high it stands */
  level(x: number, y: number): number;
  /** the town council put the house up (it does not raise the player's repeat price) */
  byCouncil(x: number, y: number): boolean;
  /** the work on the house at the tile, if any */
  at(x: number, y: number): Work | undefined;
  /** put a work on the house just placed at the tile */
  set(x: number, y: number, work: Work): void;
}

/** What a bridge's deck has to clear on one tile: how high it reaches over the level it stands on. */
interface DeckTop {
  top: number;
  base: number;
  /** what to say where no rise clears it */
  why?: string;
}

/**
 * What Raise or Lower would do, as `reshape` gives it. `moved` is what `reshapeGround` writes, and
 * holds tiles that only keep their level: a ghost or a count compares `to` with the level there.
 * `cost` is in money, under `money`, and refused tiles cost nothing.
 */
export interface GroundCheck extends PlacementCheck {
  moved: Reshape['moved'];
  refused: Reshape['refused'];
}

/** A tile a raise or lower writes: its entry in the ground level plane and its terrain, each way. */
export interface GroundChange {
  x: number;
  y: number;
  /** the tile's entry in the plane, each way */
  was: number;
  now: number;
  /** the tile only keeps the level it has (`Reshape`) */
  held?: boolean;
  terrainWas: Terrain;
  terrainNow: Terrain;
}

/** A tile back-filled, as it stood: dug at `floor`, or a cut when that is undefined. */
export interface FilledTile {
  x: number;
  y: number;
  floor: number | undefined;
  portals: Portal[];
}

/**
 * Why nothing can be built on terrain `t`, naming the ground, or null when it takes buildings.
 * The one list of where nothing stands: stations, works, decor off the track, roads and a depot's
 * gates all ask it, and a bridge platform asks it everywhere but on water, which it spans, as a
 * road on a platform does. Track has rules of its own (`checkTrackTile`, and `trackRules` for
 * rock and mountain), and so do the walkers (`walkable` in people.ts) and the town paving
 * (`cityTiles` in city.ts).
 */
export function unbuildable(t: Terrain): string | null {
  switch (t) {
    case Terrain.Water:
      return STR.build.nothingOn.water;
    case Terrain.Rock:
      return STR.build.nothingOn.rock;
    case Terrain.Mountain:
      return STR.build.nothingOn.mountain;
    case Terrain.Ice:
      return STR.build.nothingOn.ice;
    default:
      return null;
  }
}

/** The platforms a route bridges water with by itself, the cheapest first. */
export const ROUTE_BRIDGES = ['bridge_wood', 'bridge_stone'];

/**
 * One piece of a line, in the order the line lays it: a track piece by its anchor tile, item and
 * rotation, as `checkTrack` and `placeTrack` take them, or a bridge platform (`defId` names a
 * building with `bridge`; a platform stands at rotation 0). Each piece is judged as if the pieces
 * before it stood already, so a bridge lists each tile's platform before the rail on it.
 */
export type LinePiece =
  /**
   * `replaces`: the track on the tiles the piece covers is lifted for it, and refunded; the wire
   * or third rail on those tiles stays.
   * `over`: a one-tile piece goes over the one-tile piece there as `placeTrack` lays it: the old
   * one is refunded, its wire and signals stay.
   */
  | {
      kind: 'track';
      x: number;
      y: number;
      item: TrackItem;
      rot: number;
      replaces?: boolean;
      over?: boolean;
      /** electric supply strung on tiles the piece covers, priced and paid with it */
      wires?: readonly { x: number; y: number; supply: SupplyKind }[];
    }
  | { kind: 'platform'; x: number; y: number; defId: string };

/** A piece's verdict within a line: its own price or refusal; `skip` when it stands already. */
export interface LineStep extends PlacementCheck {
  skip?: boolean;
}

/** The tiles of a line the Drill may have to open for it: those of its straights, in order. */
function drillTiles(pieces: readonly LinePiece[]): { x: number; y: number }[] {
  return pieces
    .filter((p) => p.kind === 'track' && p.item.kind === 'straight')
    .map((p) => ({ x: p.x, y: p.y }));
}

/**
 * A line's verdict. `cost` is the total of every piece that would be laid; `reason` is the first
 * refusal: the first refused piece's own, or else the stock falling short of the total.
 */
export interface LineCheck extends PlacementCheck {
  /** index of the first refused piece; absent when no piece is refused */
  at?: number;
  /** each piece's verdict, in the line's order */
  steps: LineStep[];
}

/** The share of its list price that is in a piece as it stands. */
const inPiece = (p: TrackPiece) => p.wear.health * (p.wear.salvage ?? 1);
/**
 * The share of its list price that is in the piece a reclass makes of `was`, once it is whole: what
 * was left in `was` and the difference paid, of the good that has the least. Undefined: all of it.
 */
function salvageLeft(was: TrackPiece, now: Pick<TrackPiece, 'kind' | 'cls' | 'cls2'>) {
  const old = pieceCost(was.kind, was.cls, was.cls2) as Record<string, number>;
  const left = inPiece(was);
  let share = 1;
  for (const [k, v] of Object.entries(pieceCost(now.kind, now.cls, now.cls2)))
    if (v > 0) {
      const had = old[k] ?? 0;
      share = Math.min(share, (had * left + Math.max(0, v - had)) / v);
    }
  return share < 1 ? share : undefined;
}

/**
 * The spans the wires hang between the poles and pylons among `decor` and the works among
 * `buildings`, one going up or being upgraded included, as it will be wired.
 */
function powerLinksOf(
  decor: Iterable<Decor>,
  buildings: Iterable<Building>,
): [PowerNode, PowerNode][] {
  const nodes = powerNodes(
    decor,
    [...buildings].map((b) => ({ ...b, work: undefined })),
  );
  return powerLinks(nodes).map(([a, b]) => [nodes[a], nodes[b]]);
}

/** Placement rules, resource costs and refunds for track, stations, decor and buildings. */
export class Builder {
  readonly stations: Station[] = [];
  /** `stations` looked up by id and tile (`stationById`, `stationAt`, `jettyAt`) */
  private readonly stationIndex = new StationIndex(this.stations);
  /** signals, towers, coaling stages, power poles keyed by tile */
  readonly decor = new Map<number, Decor>();
  /**
   * processing buildings keyed by their footprint's corner tile, also found from any tile they
   * cover (`buildingAt`)
   */
  readonly buildings: BuildingMap;
  /** the stretches below that stand (src/world/below.ts) */
  readonly bores: Bore[] = [];
  /** editor mode: no costs, no region or tier locks */
  free = false;
  /**
   * Hard in play: a station, works, house or upgrade goes up as a construction site, at no cost,
   * and the stores in reach deliver its material (`siteCheck`, `tickWorks`). Unset it is paid at
   * once. The editor's free building never makes sites.
   */
  sitesOn = false;
  /** the houses' works, for a house placed as a site and one removed (set by the registry) */
  houseWorks: HouseWorks | null = null;
  /** the transaction open on this builder (`Commands.act`); outside one nothing is recorded */
  log: BuildLog | null = null;
  onTrackChanged: ((x: number, y: number) => void) | null = null;
  /**
   * The rendered hill decides what its ground carries: `straight` rails climb at most one level
   * per tile, `level` pieces and structures need a level tile. Unset means level everywhere, and
   * no link is too steep (`cliffAt`).
   */
  groundCheck: ((x: number, y: number, need: 'straight' | 'level') => boolean) | null = null;
  /** A train stands on the tile (set by the game): no deck rises under it. */
  busy: ((x: number, y: number) => boolean) | null = null;
  /**
   * The Drill is on: track and signals go on dug tiles, on cuts, and on the open tile a portal looks
   * at, so one drag lays a line out of a tunnel. Off, a dug tile takes neither, as it has a surface
   * over it, and a cut still takes both. UI state, set by the build controller: the tick must
   * never read it.
   */
  insideMode = false;
  onStationChanged: ((s: Station, removed: boolean) => void) | null = null;
  onDecorChanged: ((d: Decor, removed: boolean) => void) | null = null;
  onBuildingChanged: ((b: Building, removed: boolean) => void) | null = null;
  onSupplyChanged: ((x: number, y: number) => void) | null = null;
  /** fired when material sets off to a site: where the store stands, and where the site is */
  onCourier: ((from: { x: number; y: number }, to: { x: number; y: number }) => void) | null = null;
  /**
   * What each site has had moved to it since it last sent a courier, the game seconds until it may
   * send the next, and the store the latest came from. Pictures only: not saved.
   */
  private readonly couriers = new WeakMap<
    Work,
    { moved: number; wait: number; from: ResourceStore | null }
  >();
  /**
   * The terrain the ground tools gave a tile, by key, as it stands now. `map.terrain` holds it for
   * the game; the save holds it from here, as a load reads terrain back from the chunks.
   */
  terrainEdits = new Map<number, Terrain>();
  /** fired when a raise, a lower or a dig, or the undo or redo of one, wrote these changes */
  onGroundChanged: ((changes: readonly GroundChange[]) => void) | null = null;
  /** fired when an undo gave a tile back the props track or a structure took off it */
  onPropsBack: ((x: number, y: number) => void) | null = null;
  /** the overpass plan as last worked out, and what it was worked out from */
  private plan: Overpasses = NO_OVERPASSES;
  private planFrom: readonly number[] = [];
  /** the beds of the track as it stands, and the plan they were worked out under */
  private beds: Map<number, RailBed> | null = null;
  private bedsFrom: readonly number[] | null = null;
  /** bumped when a station, a works or the ground changes, which the plan reads beside the track */
  private builtStamp = 0;
  /** fired when a road is laid on or taken off a tile (`placeRoad`, `removeRoad`) */
  onRoadChanged: ((x: number, y: number) => void) | null = null;
  /** electrification overlay (set by the game) */
  catenary: Catenary | null = null;
  /** the wear of the track (src/sim/wear.ts) */
  readonly wear: TrackWear;
  /** fired once when a producing station or a works building is newly placed (not on load or upgrade) */
  onIndustryPlaced: ((x: number, y: number) => void) | null = null;
  /** fired when a station loses (true) or regains (false) its last platform tile */
  onStationOrphaned: ((s: Station, orphaned: boolean) => void) | null = null;
  /**
   * fired when an upgrade raises a station's or a building's level: at once, or when its work is
   * done (`tickWorks`), after `onStationChanged` or `onBuildingChanged`
   */
  onUpgraded: ((e: Upgraded) => void) | null = null;
  /**
   * fired once by `reclassTrack` after a stroke relaid track, with the anchor of every piece it
   * relaid and which way it moved them
   */
  onReclassed: ((tiles: { x: number; y: number }[], dir: ReclassDir) => void) | null = null;

  /**
   * What restored landmarks add to the stations in their reach (the game's `LandmarkRegistry`):
   * loading speed and visitors, read by `refreshStationBoosts`. None until the game sets it.
   */
  landmarks: LandmarkEffects | null = null;

  constructor(
    readonly map: GameMap,
    readonly regions: RegionState,
    readonly track: TrackGraph,
    readonly economy: Economy,
    /** where the goods are kept: building pays from the nearest store (the global stock, if any) and refunds to one */
    readonly stores: StoreRegistry,
    /** the roads on the map (src/sim/roads.ts); a line's probe shares its builder's */
    readonly roads: Roads = new Roads(track),
    /** what the Drill has made (src/sim/underground.ts); a line's probe shares its builder's */
    readonly underground: Underground = new Underground(map.w, map.h),
  ) {
    this.buildings = new BuildingMap(map.w, map.h);
    this.wear = new TrackWear(track, this);
    track.lifts = (x, y) => this.overpasses().decks.has(this.key(x, y));
    // two facing switches run into each other on one level, on the same side of a tunnel's wall
    track.mayJoin = (a, b) =>
      (this.deckAt(a.x, a.y) ?? this.railAt(a.x, a.y)) ===
        (this.deckAt(b.x, b.y) ?? this.railAt(b.x, b.y)) &&
      this.underground.isDug(a.x, a.y) === this.underground.isDug(b.x, b.y);
  }

  // ------------------------------------------------------------------ helpers
  /**
   * Where the guideway rises over a railway (`planOverpasses`), worked out anew only when the
   * track, what stands beside it or the ground has changed.
   */
  overpasses(): Overpasses {
    // asked for every tile a train holds: compared number by number, with nothing made
    const from = this.planFrom;
    if (
      from[0] !== this.track.version ||
      from[1] !== this.builtStamp ||
      from[2] !== this.stations.length ||
      from[3] !== this.buildings.size ||
      from[4] !== this.underground.version ||
      from[5] !== this.roads.version
    ) {
      this.planFrom = [
        this.track.version,
        this.builtStamp,
        this.stations.length,
        this.buildings.size,
        this.underground.version,
        this.roads.version,
      ];
      this.plan = this.clearOfWires();
    }
    return this.plan;
  }
  /**
   * The plan for the track as it stands, every line it lifts clear of the wires: where one would
   * run into a span (a blocker taken away beside an old crossing can let it rise), it stays down.
   */
  private clearOfWires(): Overpasses {
    const hit = new Set<number>(),
      links = powerLinksOf(this.decor.values(), this.buildings.values());
    let plan = planOverpasses(this.map, this.track, this.overpassGround());
    for (let round = 0; round < 8 && links.length && plan.raised.size; round++) {
      this.bedsFrom = null;
      const k = this.wiresHit(this.track, plan, links);
      if (k === null || !plan.raised.has(k)) break;
      hit.add(k);
      plan = planOverpasses(this.map, this.track, this.overpassGround(this.track, hit));
    }
    this.bedsFrom = null;
    return plan;
  }
  /** What keeps the guideway on the level: see `OverpassGround`. */
  overpassGround(track = this.track, blocked: ReadonlySet<number> = new Set()): OverpassGround {
    const tunnel = (x: number, y: number) =>
        this.underground.isDug(x, y) || this.underground.isCut(x, y),
      station = (x: number, y: number) =>
        !!this.stationAt(x, y) || !!this.stationForTrackTile(x, y);
    // a pole with wires on it holds its tile down, as does a wire a line would run into
    let wired: Set<number> | null = null;
    const held = (x: number, y: number) => {
      wired ??= this.wiredPoles();
      const k = this.key(x, y);
      return wired.has(k) || blocked.has(k);
    };
    return {
      // a pole or a bridge's deck stands as high as a longer ramp would be: the hump stays short
      cramped: (x, y) => {
        const d = this.decorAt(x, y),
          def = d && decorDef(d.id);
        return !!def?.power || !!def?.highVoltage || this.decksOver(x, y).length > 0;
      },
      stays: (x, y) =>
        station(x, y) ||
        this.deckAt(x, y) !== undefined ||
        tunnel(x, y) ||
        held(x, y) ||
        !!track.get(x, y)?.bore,
      flat: (x, y) => station(x, y) || tunnel(x, y) || held(x, y),
      road: (x, y) => this.roads.has(x, y),
      bridge: (x, y) => !!this.bridgeAt(x, y),
      drilled: this.underground,
      deck: this.deckAt,
    };
  }
  /**
   * A station is gone: where that may let a guideway rise, the track counts as changed, as its
   * trains meet at different places from now on. Nothing else built lifts or lowers one: what
   * would is refused.
   */
  private replanWithout() {
    for (const p of this.track.pieces.values())
      if (p.cls === 'maglev' || p.cls === 'hyperloop' || p.cls2 === 'maglev') {
        this.track.version++;
        return;
      }
  }
  private key(x: number, y: number) {
    return y * this.map.w + x;
  }
  stationAt(x: number, y: number): Station | undefined {
    return this.stationIndex.covering(x, y);
  }
  depots() {
    return this.stations.filter((s) => s.def.depot);
  }
  /** Depots of one gauge: each gauge has its own sheds and its own cap. */
  depotsOf(gauge: Gauge) {
    return this.depots().filter((s) => (s.def.gauge ?? 'regular') === gauge);
  }
  /** The depot of the gauge of the track on a tile that lies nearest to it, as the crow flies. */
  depotForTrack(x: number, y: number): Station | undefined {
    const piece = this.track.get(x, y);
    if (!piece) return undefined;
    // under the tube it is the line on the ground that a depot serves
    const net = networkOf((this.track.overpass(x, y) && piece.cls2) || piece.cls);
    const gauge = net === 'standard' ? 'regular' : net;
    const near = this.depotsOf(gauge).sort((a, b) => a.distTo(x, y) - b.distTo(x, y));
    return near[0];
  }
  /** Depots the player may own: one, plus one per nine chunks of land (`RegionState.landCount`). */
  depotsAllowed() {
    return 1 + Math.floor(this.regions.landCount() / 9);
  }
  stationById(id: number) {
    return this.stationIndex.byId(id);
  }
  decorAt(x: number, y: number): Decor | undefined {
    return this.decor.get(this.key(x, y));
  }
  bridgeAt(x: number, y: number) {
    const b = this.buildingAt(x, y);
    return b && buildingDef(b.id).bridge ? b : undefined;
  }
  /** `bridgeAt` for any tile, on the map or off it. */
  platformAt(x: number, y: number) {
    return inBounds(this.map, x, y) ? this.bridgeAt(x, y) : undefined;
  }
  /** The stored deck height on a tile, if a raised platform stands there. */
  private deckAt = (x: number, y: number) => this.platformAt(x, y)?.deck;
  /** A tile a ramp cannot lift: a road crosses it, or a station stands on its rail. */
  private staysLevel = (x: number, y: number) =>
    this.roads.has(x, y) || !!this.stationForTrackTile(x, y) || !!this.track.get(x, y)?.bore;
  /**
   * Whether the bridge at (x, y) can rise one height, and what it costs: half a platform's price
   * per platform (`RAISE_SHARE`). It is refused at `MAX_DECK_HEIGHT`, where a road or station
   * stands on it, where a train is on it or on its ramps, and where a ramp would climb under a
   * piece that must stay level (`rampReach`).
   */
  checkRaise(x: number, y: number): PlacementCheck {
    const why = STR.build.raise,
      no = (reason: string): PlacementCheck => ({ ok: false, cost: {}, reason }),
      b = this.platformAt(x, y);
    if (!b) return no(why.none);
    const span = connectedPlatforms(this, b),
      deck = spanLevel(this, span) + 1;
    if (deck > MAX_DECK_HEIGHT) return no(why.highest);
    if (span.some((p) => this.roads.has(p.x, p.y))) return no(why.road);
    if (span.some((p) => this.stationForTrackTile(p.x, p.y))) return no(why.station);
    const on = new Set(span.map((p) => this.key(p.x, p.y))),
      split = span.some((p) => {
        const unit = this.track.get(p.x, p.y)?.unit;
        return (
          unit && this.track.unitTiles(unit.ax, unit.ay).some((t) => !on.has(this.key(t.x, t.y)))
        );
      }),
      reach = rampReach(
        this.map,
        (tx, ty) => (inBounds(this.map, tx, ty) ? this.track.get(tx, ty) : undefined),
        span.map((p) => ({ x: p.x, y: p.y, deck })),
        this.staysLevel,
        (tx, ty) => this.deckAt(tx, ty) !== undefined,
      );
    if (split || reach.blocked.length) return no(why.ramp);
    // a line that passes over rises with the deck under it, where there is room
    const low = this.raisedRefusal(span, deck);
    if (low) return no(low);
    if ([...span, ...reach.climbs].some((t) => this.busy?.(t.x, t.y))) return no(why.train);
    // a deck raised under a bridge of a stretch would come up into it
    if ([...span, ...reach.climbs].some((t) => this.decksOver(t.x, t.y).length))
      return no(STR.build.underBridge);
    const cost: Cost = {};
    for (const p of span)
      for (const [k, v] of Object.entries(this.priced(buildingDef(p.id).cost, RAISE_SHARE)))
        cost[k] = (cost[k] ?? 0) + v;
    return this.affordable(cost, x, y);
  }
  /** Why the lines that pass over could not rise with these platforms at `deck`, or null. */
  private raisedRefusal(span: readonly { x: number; y: number }[], deck: number): string | null {
    if (!this.overpasses().decks.size) return null;
    const lifted = new Set(span.map((p) => this.key(p.x, p.y))),
      ground = this.overpassGround(),
      plan = planOverpasses(this.map, this.track, {
        ...ground,
        // judged as it will be: no ramp stands on a platform with a height of its own
        stays: (x, y) => lifted.has(this.key(x, y)) || !!ground.stays?.(x, y),
        deck: (x, y) => (lifted.has(this.key(x, y)) ? deck : ground.deck?.(x, y)),
      });
    return this.planRefusal(this.track, plan, [], (x, y) => this.roads.has(x, y));
  }
  /**
   * Lift the whole bridge at (x, y) one height, its stored height from then on. The approaches
   * ramp up by themselves (railProfile); capacity levels stay as they are.
   */
  raiseSpan(x: number, y: number): boolean {
    return this.sweeping(() => this.raiseSpanNow(x, y));
  }
  private raiseSpanNow(x: number, y: number): boolean {
    const c = this.checkRaise(x, y);
    if (!c.ok || !this.pay(c, x, y)) {
      sfx('build.invalid');
      return false;
    }
    this.liftSpan(x, y);
    sfx('build.place');
    return true;
  }
  /**
   * Whether the bridge at (x, y) can come down one height. It costs nothing and gives nothing back.
   * It is refused where it stands at its lowest, automatic, and where a train is on it or on its
   * ramps.
   */
  checkLower(x: number, y: number): PlacementCheck {
    const why = STR.build.raise,
      no = (reason: string): PlacementCheck => ({ ok: false, cost: {}, reason }),
      b = this.platformAt(x, y);
    if (!b) return no(why.none);
    const span = connectedPlatforms(this, b);
    if (spanLevel(this, span) <= spanLevel(this, span, false)) return no(why.lowest);
    const reach = rampReach(
      this.map,
      (tx, ty) => (inBounds(this.map, tx, ty) ? this.track.get(tx, ty) : undefined),
      span.map((p) => ({ x: p.x, y: p.y, deck: spanLevel(this, span) })),
    );
    if ([...span, ...reach.climbs].some((t) => this.busy?.(t.x, t.y))) return no(why.train);
    return { ok: true, cost: {} };
  }
  /** Bring the whole bridge at (x, y) down one height; at its lowest it is automatic again. */
  lowerSpan(x: number, y: number): boolean {
    return this.sweeping(() => this.lowerSpanNow(x, y));
  }
  private lowerSpanNow(x: number, y: number): boolean {
    if (!this.checkLower(x, y).ok) {
      sfx('build.invalid');
      return false;
    }
    const span = connectedPlatforms(this, this.platformAt(x, y)!),
      deck = spanLevel(this, span) - 1,
      lowest = spanLevel(this, span, false);
    for (const p of span) {
      this.log?.deck(p);
      this.setDeck(p, deck > lowest ? deck : undefined);
    }
    sfx('build.remove');
    return true;
  }
  /** Stand a platform's deck at `deck`, or back on automatic. */
  setDeck(b: Building, deck: number | undefined) {
    if (deck === undefined) delete b.deck;
    else b.deck = deck;
    this.worksLevelChanged(b);
  }
  /** Would laying `tiles` (in `piece`, the probe they lie on) put a level piece on a ramp? */
  private onRamp(tiles: readonly { x: number; y: number }[], piece: TrackGraph) {
    const decks = new Map<number, { x: number; y: number; deck: number }>();
    for (const t of tiles)
      for (const d of DIRS)
        for (let n = 0; n <= MAX_DECK_HEIGHT; n++) {
          const x = t.x + DIR_DX[d] * n,
            y = t.y + DIR_DY[d] * n,
            deck = this.deckAt(x, y);
          if (deck !== undefined) decks.set(this.key(x, y), { x, y, deck });
        }
    if (!decks.size) return false;
    const pieceAt = (x: number, y: number) =>
      inBounds(this.map, x, y) ? (piece.get(x, y) ?? this.track.get(x, y)) : undefined;
    return rampReach(this.map, pieceAt, [...decks.values()], this.staysLevel).blocked.length > 0;
  }
  refreshBridgeCapacity(x: number, y: number) {
    const p = this.track.get(x, y);
    // a platform under piers carries nothing
    if (p)
      p.bridgeCapacity =
        this.bridgeAt(x, y) && !this.onPiersAt(x, y)
          ? (bridgeCapacity(this.bridgeAt(x, y)!) ?? undefined)
          : undefined;
  }
  /**
   * Derive again what the builder keeps of finished research: the capacity on the track of every
   * standing bridge (Braced Bridges), and the power of works with a work under way (Open During
   * Works). Call it when a card is finished and after a load has set the research.
   */
  refreshResearch() {
    let changed = false;
    for (const b of this.buildings.values()) {
      if (buildingDef(b.id).bridge) {
        const was = this.track.get(b.x, b.y)?.bridgeCapacity;
        this.refreshBridgeCapacity(b.x, b.y);
        changed ||= this.track.get(b.x, b.y)?.bridgeCapacity !== was;
      } else if (b.work && (mayGivePower(b.id) || buildingDef(b.id).substation))
        this.buildingChanged(b, false);
    }
    // the trains read their ways again
    if (changed) this.track.version++;
  }
  /** The works that covers (x, y): any tile of its footprint finds it. */
  buildingAt(x: number, y: number): Building | undefined {
    return this.buildings.at(x, y);
  }
  /**
   * What the ground of (x, y) multiplies a price by. For a piece of track, pass its lines: with the
   * card Forest Trail, Narrow Gauge pays on any ground what it pays on grass.
   */
  terrainMul(x: number, y: number, line?: { cls: TrackClass; cls2?: TrackClass }): number {
    const narrow = line?.cls === 'narrow' && (line.cls2 ?? 'narrow') === 'narrow';
    const costs = trackData.terrainCost as Record<string, number>;
    let base = costs[TERRAIN_NAMES[terrainAt(this.map, x, y)]] ?? 0;
    if (narrow && hasResearch('forest_trail')) base = Math.min(base, costs.grass);
    return base * biomeDef(biomeAt(this.map, x, y)).trackCostMul;
  }
  private priced(cost: Cost, mul: number): Cost {
    return this.free ? {} : scaleCost(cost, mul * rules.buildCostMul);
  }
  /** How many of one kind stand already (stations, services, works). */
  kindCount(defId: string) {
    let n = 0;
    for (const s of this.stations) if (s.def.id === defId) n++;
    for (const d of this.decor.values())
      if (d.id === defId && !this.houseWorks?.byCouncil(d.x, d.y)) n++;
    for (const b of this.buildings.values()) if (b.id === defId) n++;
    return n;
  }
  /** Each further one of a kind costs a step more than the base (track and depots excepted). */
  kindMul(defId: string) {
    return 1 + rules.repeatCostStep * this.kindCount(defId);
  }
  /**
   * The store that pays `cost` for work at (x, y): the nearest in reach that holds all of it; while
   * the mode has a global stock, that, in any place.
   */
  payerAt(cost: Cost, x: number, y: number): ResourceStore | null {
    return this.stores.payerFor(cost, x, y);
  }
  /**
   * Whether the cost of work at (x, y) can be paid, and by which store (`payer`). Free mode and a
   * cost of nothing need no store. Refused, the reason names the nearest store's shortfall (or
   * the whole cost with no store in reach): stores are never added up. With a global stock it names
   * the stock's shortfall, and the warehouses and town stores are not looked at.
   */
  affordable(cost: Cost, x: number, y: number): PlacementCheck {
    if (this.free || !hasPrice(cost)) return { ok: true, cost };
    const payer = this.payerAt(cost, x, y);
    if (payer) return { ok: true, cost, payer: payer.key };
    const stock = hasGlobalStock();
    const miss = (stock ? this.stores.global : this.stores.nearest(x, y)[0])?.missing(cost) ?? cost;
    const what = Object.entries(miss)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${v} ${cargoWord(k)}`)
      .join(', ');
    return {
      ok: false,
      cost,
      missing: miss,
      reason: stock ? STR.build.noStock(what) : STR.build.noStoreInReach(rules.buildReach, what),
    };
  }
  /**
   * Like `affordable`, for work that goes up as a construction site while `sitesOn`: nothing is
   * paid now, nothing needs to be in reach, and the check says `site`. A cost of nothing, and the
   * editor, are no site.
   */
  siteCheck(cost: Cost, x: number, y: number): PlacementCheck {
    if (!this.sitesOn || this.free || !hasPrice(cost)) return this.affordable(cost, x, y);
    return { ok: true, cost, site: true };
  }
  /**
   * Pay what a check approved for work at (x, y), from the store it named (`payer`), which stands
   * within `reach` tiles.
   */
  pay(c: PlacementCheck, x: number, y: number, reach = rules.buildReach) {
    if (this.free || c.site || !hasPrice(c.cost)) return true;
    const payer = c.payer === undefined ? null : this.stores.payerOf(c.payer, x, y, reach);
    return !!payer && payer.spend(c.cost, 1, true);
  }
  /**
   * The store that takes in goods from (x, y): while the mode has a global stock, that; else the
   * one that supplies the tile, else the nearest.
   */
  private intakeAt(x: number, y: number): ResourceStore | undefined {
    if (hasGlobalStock()) return this.stores.global;
    return this.stores.supplierFor(x, y) ?? this.stores.nearest(x, y, Infinity)[0];
  }
  /** The store a refund for work at (x, y) goes to (`refund`), for the words that say where it went. */
  refundStoreAt(x: number, y: number): ResourceStore | undefined {
    return this.intakeAt(x, y);
  }
  /** The name of a store as the player knows it. */
  storeLabel(s: ResourceStore): string {
    return this.stores.label(s);
  }
  /** The stone of a dig goes to the store for the dug tile with the lowest key (`dig`). */
  private stoneStore(c: DigWork) {
    if (!c.dig.length) return undefined;
    const at = c.dig.reduce((a, t) => (this.key(t.x, t.y) < this.key(a.x, a.y) ? t : a));
    return this.intakeAt(at.x, at.y);
  }
  /** How much of the stone `c` brings in a store has room for: the ghost says if it is not all. */
  stoneTaken(c: DigPlan): number {
    const store = this.stoneStore(c);
    return store ? Math.min(c.stone, Math.max(0, store.cap('stone') - store.get('stone'))) : 0;
  }
  /** Give back the refund share of `cost` to the store that takes in goods from (x, y). */
  private refund(cost: Cost, x: number, y: number) {
    if (this.free) return;
    this.intakeAt(x, y)?.refund(cost, rules.refundRate, true);
  }
  /**
   * The share of its list price a removed or replaced piece of track gives back: the refund rate,
   * or with the card Salvaged Rail all that is not worn off it, so that taking a worn piece up and
   * laying it again is no free repair. Under a build cost below 1, all is the list price at that
   * cost, never more than was paid.
   */
  private trackRefundRate(p: TrackPiece) {
    if (!hasResearch('salvaged_rail')) return rules.refundRate;
    return Math.max(rules.refundRate, Math.min(1, rules.buildCostMul) * inPiece(p));
  }
  private refundTrack(p: TrackPiece, x: number, y: number) {
    if (this.free) return;
    const cost = pieceCost(p.kind, p.cls, p.cls2);
    this.intakeAt(x, y)?.refund(cost, this.trackRefundRate(p), true);
  }
  /**
   * Give back all that was delivered to a site, whole and past the refund rate: to the store that
   * supplies (x, y), else the nearest in reach, else the nearest at any distance. A work that is
   * no site gives nothing back. The cost of a site is not refunded: it was never paid.
   */
  dropSite(work: Work | null | undefined, x: number, y: number) {
    if (!work?.site) return;
    const to = this.intakeAt(x, y);
    if (!to) return;
    for (const [id, n] of Object.entries(work.site.got)) if (n > 0) to.add(id, n, false, true);
  }
  /**
   * Move on a site's material, from the stores in reach of (x, y): `siteRate` units a game day.
   * For each game hour's worth of it, and at most once an hour, a courier sets out from the store
   * that gave (`onCourier`): a picture only, it changes nothing.
   */
  supplySite(work: Work, x: number, y: number, gameDt: number) {
    if (!work.site || !(gameDt > 0)) return;
    const gave: ResourceStore[] = [];
    const moved = deliverToSite(
      work,
      this.stores.nearest(x, y),
      (rules.siteRate * gameDt) / daySeconds(),
      gave,
    );
    let c = this.couriers.get(work);
    if (!c) this.couriers.set(work, (c = { moved: 0, wait: 0, from: null }));
    c.wait = Math.max(0, c.wait - gameDt);
    c.moved += moved;
    if (gave.length) c.from = gave[0];
    if (!c.from || c.wait > 0 || c.moved < (rules.siteRate / 24) * (1 - 1e-9)) return;
    this.onCourier?.(c.from.anchor, { x, y });
    c.moved = 0;
    c.wait = daySeconds() / 24;
  }
  /**
   * A station was placed, removed or changed (a level, an upgrade begun): it is told, then the
   * stores are derived again, as they follow the stations (`StoreRegistry.refresh`).
   */
  private stationChanged(s: Station, removed: boolean) {
    this.builtStamp++;
    if (removed) this.replanWithout();
    this.wear.invalidateGates();
    this.onStationChanged?.(s, removed);
    this.stores.refresh();
  }
  /** A works or a platform changed: it is told; a power plant also changes the grid's cap. */
  private buildingChanged(b: Building, removed: boolean) {
    this.builtStamp++;
    this.onBuildingChanged?.(b, removed);
    if (mayGivePower(b.id)) this.stores.refresh();
  }
  /** Whether the sea of the map's coast covers part of the tile (the game sets it): see `tileUnderSea`. */
  underSea: ((x: number, y: number) => boolean) | null = null;
  private unlocked(x: number, y: number) {
    if (this.underSea?.(x, y)) return false;
    return this.free || this.regions.isTileUnlocked(x, y);
  }
  /** Why `unlocked` is false at (x, y): its chunk is not bought, or the sea covers part of it. */
  private lockedReason(x: number, y: number) {
    return !this.free && !this.regions.isTileUnlocked(x, y) ? STR.build.locked : STR.build.underSea;
  }
  /**
   * Why the Drill's work on (x, y) keeps off what stands on the surface, or null on open ground: a
   * dug tile has the mountain over it, and a cut takes rail alone.
   */
  private drilled(x: number, y: number): string | null {
    if (this.underground.isDug(x, y)) return STR.build.overTunnel;
    return this.underground.isCut(x, y) ? STR.build.inCutting : null;
  }
  /**
   * Why (x, y) takes nothing but rail, or null: the Drill's work on it, or a portal looking out at
   * it, as a portal has to be able to carry a line out for as long as it stands. Every check of
   * what stands off the rails asks this; track and signals ask `drilled`, as such a tile stays
   * open ground under them.
   */
  private railsOnly(x: number, y: number): string | null {
    return this.drilled(x, y) ?? (this.underground.fronted(x, y) ? STR.build.portalFront : null);
  }
  /**
   * Track beside (x, y); with a station kind given, beside its footprint turned to `rot` (beside
   * any of its tiles, so a station of two tiles is served from either).
   */
  hasAdjacentTrack(x: number, y: number, defId?: string, rot = 0) {
    if (defId !== undefined) return stationGates(defId, x, y, rot).some((g) => this.gateTrack(g));
    return DIRS.some((d) => this.gateTrack({ x: x + DIR_DX[d], y: y + DIR_DY[d] }));
  }
  /**
   * The track a station on the surface meets on tile `g`. There is none on a dug tile: the rail
   * inside runs under the ground, behind the wall of the tunnel. A cut lies open, and serves.
   */
  gateTrack(g: { x: number; y: number }): TrackPiece | undefined {
    return this.underground.isDug(g.x, g.y) ? undefined : this.track.get(g.x, g.y);
  }
  /** Track tiles serving a station: its platforms (a depot's gates with track on them). */
  platformTiles(s: Station): { x: number; y: number }[] {
    const gates = s.gateTiles().filter((p) => this.gateTrack(p));
    if (!s.def.depot) return gates;
    // rails through the shed serve it too
    for (const t of s.footprint()) if (this.track.has(t.x, t.y)) gates.push(t);
    return gates;
  }
  /** Station whose platform set contains this track tile (if any). */
  stationForTrackTile(x: number, y: number): Station | undefined {
    if (this.underground.isDug(x, y)) return undefined;
    return this.stations.find((s) => s.gateTiles().some((g) => g.x === x && g.y === y));
  }
  isOrphaned(s: Station) {
    return this.platformTiles(s).length === 0;
  }
  decorHas(id: string) {
    for (const d of this.decor.values()) if (d.id === id) return true;
    return false;
  }
  buildingHas(id: string) {
    for (const b of this.buildings.values()) if (b.id === id) return true;
    return false;
  }
  /**
   * Where the crews of everything built work, and how many there are: stations, works and the
   * services beside the track, each at its anchor tile, those with no crew left out. A works being
   * upgraded has no crew to feed (a closed station's crew is 0 already). Trains have their own.
   */
  crewSites(): { x: number; y: number; crew: number }[] {
    const out: { x: number; y: number; crew: number }[] = [];
    this.eachCrew((x, y, crew) => {
      if (crew > 0) out.push({ x, y, crew });
    });
    return out;
  }
  /** `crewSites` without the list, for the step: a site with no crew is handed over too. */
  eachCrew(add: (x: number, y: number, crew: number) => void) {
    for (const s of this.stations) add(s.x, s.y, s.crew);
    this.decor.forEach((d) => add(d.x, d.y, decorDef(d.id).crew));
    this.buildings.forEach((b) => {
      if (!shutByWork(b.work, buildingLevel(b))) add(b.x, b.y, buildingDef(b.id).crew);
    });
  }
  /** Crew of everything built, `crewSites` added up (trains add their own). */
  crewTotal() {
    let n = 0;
    this.eachCrew((_x, _y, crew) => {
      if (crew > 0) n += crew;
    });
    return n;
  }
  warehouseLevels() {
    return this.stations.filter((s) => s.def.stockpile).reduce((a, s) => a + s.level, 0);
  }
  depotCount() {
    return this.depots().length;
  }
  /** Townhouses standing (the house registry knows who lives in them). */
  houseCount() {
    let n = 0;
    for (const d of this.decor.values()) if (decorDef(d.id).residents) n++;
    return n;
  }
  /**
   * Whether a works or bridge may rise a level: works one level per age from the age they appear
   * in, up to the level of their `lastTier` age when they have one (`worksUpgradeMax`: the Charcoal
   * Kiln ends at level 3), bridges to their four levels in any age. The editor ignores the age but
   * not that top. None while one runs.
   */
  canUpgradeBuilding(b: Building): PlacementCheck {
    if (b.work) return { ok: false, cost: {}, reason: STR.build.upgradingNow };
    const cost = buildingUpgradeCost(b);
    if (!cost) return { ok: false, cost: {}, reason: STR.station.maxed };
    if (this.free) return { ok: true, cost: {} };
    const def = buildingDef(b.id);
    const locked = def.bridge
      ? null
      : lockReason(levelKey(`works:${b.id}`, buildingLevel(b) + 1), this.economy);
    if (locked) return { ok: false, cost, reason: locked };
    return def.bridge ? this.affordable(cost, b.x, b.y) : this.siteCheck(cost, b.x, b.y);
  }
  /**
   * The platforms the panel strengthens in one go: every platform of the bridge `b` is part of
   * that stands no higher than `b` does and has no work under way. The weakest platform sets what a
   * bridge carries, so one alone is no use.
   */
  bridgeUpgrade(b: Building): PlacementCheck & { platforms: Building[] } {
    const own = this.canUpgradeBuilding(b);
    const platforms = connectedPlatforms(this, b).filter(
      (p) => p === b || (!p.work && buildingLevel(p) <= buildingLevel(b)),
    );
    if (platforms.length === 1 || (!own.ok && !Object.keys(own.cost).length))
      return { ...own, platforms };
    const cost: Cost = {};
    for (const p of platforms)
      for (const [k, v] of Object.entries(this.canUpgradeBuilding(p).cost))
        cost[k] = (cost[k] ?? 0) + v;
    return { ...this.affordable(cost, b.x, b.y), platforms };
  }
  /** Strengthen the whole bridge `b` is part of (`bridgeUpgrade`), or, short of its cost, nothing. */
  upgradeBridge(b: Building): boolean {
    if (this.buildingAt(b.x, b.y) !== b) return false;
    const { platforms, ...c } = this.bridgeUpgrade(b);
    if (!c.ok || !this.pay(c, b.x, b.y)) return false;
    sfx('station.upgrade');
    for (const p of platforms) {
      this.log?.worksLevel(p);
      if (this.free) this.finishBuilding(p, undefined, p !== b);
      else {
        const work = startWork(buildingLevel(p) + 1);
        if (work) p.work = work;
        else this.finishBuilding(p, undefined, p !== b);
        this.buildingChanged(p, false);
      }
    }
    return true;
  }
  /**
   * Pay for the next level and start the work: the building closes until its time is up
   * (`tickWorks`), with `onBuildingChanged` fired so the power is rebuilt. In the editor, or when
   * upgrades take no time, the level rises at once.
   */
  upgradeBuilding(b: Building) {
    if (this.buildingAt(b.x, b.y) !== b) return false;
    const c = this.canUpgradeBuilding(b);
    if (!c.ok || !this.pay(c, b.x, b.y)) return false;
    sfx('station.upgrade');
    this.log?.worksLevel(b);
    const work = c.site
      ? startSite(buildingLevel(b) + 1, c.cost)
      : this.free
        ? null
        : startWork(buildingLevel(b) + 1);
    if (!work) {
      this.finishBuilding(b);
      return true;
    }
    b.work = work;
    this.buildingChanged(b, false);
    return true;
  }
  /**
   * The building's level rises by one: it opens again, and the change is reported. A new works'
   * site, which brings the level it has, only opens it. `quiet` tells nobody of it.
   */
  private finishBuilding(b: Building, council = b.work?.council, quiet = false) {
    const def = buildingDef(b.id);
    if (b.work && b.work.to <= buildingLevel(b)) {
      delete b.work;
      this.worksLevelChanged(b);
      return;
    }
    b.level = Math.min(worksMaxLevel(b), buildingLevel(b) + 1);
    delete b.work;
    this.worksLevelChanged(b);
    // a bridge strengthened whole is one piece of news, told by the last of its platforms
    const more = (p: Building) => p !== b && !!p.work && p.work.to <= buildingLevel(b);
    if (quiet || (def.bridge && connectedPlatforms(this, b).some(more))) return;
    this.onUpgraded?.({
      kind: 'works',
      x: b.x,
      y: b.y,
      w: 1,
      h: 1,
      name: def.name,
      level: b.level,
      ...(council && { council }),
    });
  }
  /** A works' level changed: a bridge carries another load now, and the change is reported. */
  private worksLevelChanged(b: Building) {
    if (buildingDef(b.id).bridge) {
      this.refreshBridgeCapacity(b.x, b.y);
      this.track.version++;
    }
    this.buildingChanged(b, false);
  }
  /**
   * The recipe switches a works offers in this game's production chain, each open or closed and
   * why: its age, or the works' level. None for a works that has no switch.
   */
  buildingSwitches(b: Building): SwitchOffer[] {
    const out: SwitchOffer[] = [];
    for (const sw of buildingDef(b.id).switches ?? []) {
      const recipe = switchRecipe(sw);
      if (!recipe) continue;
      const reason =
        this.shut(`recipe:${b.id}:${sw.id}`) ??
        (buildingLevel(b) < sw.fromLevel ? STR.build.recipeLevel(sw.fromLevel) : null);
      out.push({
        id: sw.id,
        fromLevel: sw.fromLevel,
        recipe,
        picked: b.recipe === sw.id,
        open: !reason,
        reason,
      });
    }
    return out;
  }
  /**
   * Pick the recipe a works runs: a switch of its own by id, or null for its first, which is
   * always allowed. A works that starts or stops making power joins or leaves the grid.
   */
  setRecipe(b: Building, id: string | null): PlacementCheck {
    if (id !== null) {
      const offer = this.buildingSwitches(b).find((o) => o.id === id);
      if (!offer) return { ok: false, cost: {}, reason: STR.build.noRecipe };
      if (!offer.open) return { ok: false, cost: {}, reason: offer.reason! };
    }
    if ((b.recipe ?? null) !== id) {
      b.recipe = id ?? undefined;
      this.buildingChanged(b, false);
    }
    return { ok: true, cost: {} };
  }
  /** Power plants at work: one shut by a work (`shutByWork`) gives no power. */
  plantCount() {
    let n = 0;
    for (const b of this.buildings.values())
      if (!shutByWork(b.work, buildingLevel(b)) && givesPower(b)) n++;
    return n;
  }
  /**
   * Advance every work under way by `gameDt` game seconds (the step calls this once with its game
   * time); a station or building whose work is done rises a level.
   */
  tickWorks(gameDt: number) {
    for (const s of [...this.stations]) {
      if (!s.work) continue;
      this.supplySite(s.work, s.x, s.y, gameDt);
      if (advanceWork(s.work, gameDt)) this.finishStation(s);
    }
    for (const b of [...this.buildings.values()]) {
      if (!b.work) continue;
      this.supplySite(b.work, b.x, b.y, gameDt);
      if (advanceWork(b.work, gameDt)) this.finishBuilding(b);
    }
  }
  /** Every station and building being upgraded, with how far its work has come. */
  works(): WorkSite[] {
    const out: WorkSite[] = [];
    for (const s of this.stations)
      if (s.work) out.push({ x: s.x, y: s.y, w: s.w, h: s.h, progress: workProgress(s.work) });
    for (const b of this.buildings.values())
      if (b.work) {
        // the whole footprint, as turned: the progress overlay covers every tile, not the corner
        const { w, h } = buildingSpan(buildingDef(b.id), b.rot ?? 0);
        out.push({ x: b.x, y: b.y, w, h, progress: workProgress(b.work) });
      }
    return out;
  }

  /**
   * What a tile hands out. A decor serves a platform or the rail directly within its advertised
   * radius, each its own (`fuel` is coal, `liquidFuel`, `water`); a depot or a warehouse is universal.
   * A stop stands on the surface, so its radius reaches no rail inside (`gateTrack`).
   */
  serviceAt(x: number, y: number) {
    let coal = false,
      liquid = false,
      water = false;
    const rail = this.gateTrack({ x, y });
    for (const d of this.decor.values()) {
      const def = decorDef(d.id);
      if (!rail || Math.max(Math.abs(x - d.x), Math.abs(y - d.y)) > (def.radius ?? 0)) continue;
      coal ||= !!def.fuel;
      liquid ||= !!def.liquidFuel;
      water ||= !!def.water;
    }
    for (const st of this.stations)
      if (!st.def.stockpile && this.platformTiles(st).some((p) => p.x === x && p.y === y)) {
        coal ||= st.refuelsCoal;
        liquid ||= st.refuelsLiquid;
        water ||= st.refuelsWater;
      }
    return { fuel: coal || liquid, coal, liquid, water };
  }
  /**
   * The rotations of a building at (x, y) whose front touches track on the surface: those a
   * `facesTrack` decor may stand in.
   */
  trackFacingRots(x: number, y: number): number[] {
    return facingRotations((rot) => {
      const f = facedTile(x, y, rot);
      // rail inside the mountain is no front: the building stands on the surface
      return !!this.gateTrack(f) && this.track.railOn(f.x, f.y);
    });
  }
  /**
   * The rotations of a station of kind `defId` with its corner at (x, y) whose gates touch track
   * (`hasAdjacentTrack`): the sides a depot turns to face the rails by itself, by the same rule
   * (`facingRotations`) as a `facesTrack` decor. A harbour turns its back to the water its jetty
   * needs. A station with one picture does not turn, so it asks nothing of this.
   */
  stationFacingRots(defId: string, x: number, y: number): number[] {
    const def = stationDef(defId);
    if (def.jetty) return facingRotations((rot) => this.jettyRefusal(def, x, y, rot) === null);
    return facingRotations((rot) => this.hasAdjacentTrack(x, y, defId, rot));
  }
  /**
   * The track tiles a train leaves its route for to reach a decor's service: the tile a
   * `facesTrack` decor's front faces. One that faces no track (it was placed before buildings had
   * to, or the track went) still serves every track tile in its radius.
   */
  private serviceTilesOf(d: Decor): { x: number; y: number }[] {
    const def = decorDef(d.id);
    const f = facedTile(d.x, d.y, d.rot);
    if (def.facesTrack && this.gateTrack(f) && this.track.railOn(f.x, f.y)) return [f];
    const r = def.radius ?? 0;
    const out: { x: number; y: number }[] = [];
    for (let y = d.y - r; y <= d.y + r; y++)
      for (let x = d.x - r; x <= d.x + r; x++) if (this.gateTrack({ x, y })) out.push({ x, y });
    return out;
  }
  /**
   * Every track tile some service reaches, with what it offers there: `serviceAt` for each of them,
   * worked out in one pass over the decor and the stations rather than one `serviceAt` scan of both
   * per tile (the trains ask for the list every few seconds, all on the same step).
   */
  serviceTiles() {
    type Offer = {
      coal: boolean;
      liquid: boolean;
      water: boolean;
      faced: boolean;
      listed: boolean;
    };
    const found = new Map<number, Offer>();
    const at = (key: number) => {
      let o = found.get(key);
      if (!o)
        found.set(
          key,
          (o = { coal: false, liquid: false, water: false, faced: false, listed: false }),
        );
      return o;
    };
    for (const d of this.decor.values()) {
      const def = decorDef(d.id);
      if (!def.fuel && !def.liquidFuel && !def.water) continue;
      // what a tile hands out is every building whose radius covers it (`serviceAt`) ...
      const r = def.radius ?? 0;
      for (let y = d.y - r; y <= d.y + r; y++)
        for (let x = d.x - r; x <= d.x + r; x++)
          if (this.gateTrack({ x, y })) {
            const o = at(this.key(x, y));
            o.coal ||= !!def.fuel;
            o.liquid ||= !!def.liquidFuel;
            o.water ||= !!def.water;
          }
      // ... but a train heads only for the tiles the building serves: its faced tile when it has one
      const tiles = this.serviceTilesOf(d);
      for (const p of tiles) at(this.key(p.x, p.y)).listed = true;
      if (def.facesTrack && tiles.length === 1) at(this.key(tiles[0].x, tiles[0].y)).faced = true;
    }
    for (const s of this.stations)
      if (!s.def.stockpile && (s.refuelsFuel || s.refuelsWater))
        for (const p of this.platformTiles(s)) {
          const o = at(this.key(p.x, p.y));
          o.coal ||= s.refuelsCoal;
          o.liquid ||= s.refuelsLiquid;
          o.water ||= s.refuelsWater;
          o.listed = true;
        }
    const out: {
      x: number;
      y: number;
      faced: boolean;
      fuel: boolean;
      coal: boolean;
      liquid: boolean;
      water: boolean;
    }[] = [];
    for (const [k, o] of found)
      if (o.listed)
        out.push({
          x: k % this.map.w,
          y: Math.floor(k / this.map.w),
          faced: o.faced,
          fuel: o.coal || o.liquid,
          coal: o.coal,
          liquid: o.liquid,
          water: o.water,
        });
    return out;
  }
  // ------------------------------------------------------------------ track
  /**
   * May this piece lie inside depot `st`: a straight of the depot's own gauge along its rows, from
   * gate to gate. Anything else would pass through a wall, or carry trains the shed cannot serve.
   */
  private runsThrough(st: Station, item: TrackItem, rot: number): boolean {
    const net = networkOf(item.cls);
    return (
      item.kind === 'straight' &&
      (net === 'standard' ? 'regular' : net) === (st.def.gauge ?? 'regular') &&
      // at rotations 0 and 2 the rows run east to west, as a straight at rotation 1 does
      rot % 2 !== st.rot % 2
    );
  }
  private checkTrackTile(
    x: number,
    y: number,
    item: TrackItem,
    rot: number,
    anchor: boolean,
    replace: boolean,
    clear = false,
    freed = false,
    /** the piece stands on piers of its own: a guideway or a tube with no rails under it */
    piers = false,
  ): string | null {
    const kind = item.kind;
    if (!inBounds(this.map, x, y)) return STR.build.offMap;
    if (!this.unlocked(x, y)) return this.lockedReason(x, y);
    // a landmark's tiles hold no track, not even a clear member of a curve
    if (this.landmarks?.occupies(x, y)) return STR.build.landmark;
    const t = terrainAt(this.map, x, y);
    // no track on a glacier, of any kind: the one ground it never crosses
    if (t === Terrain.Ice) return STR.build.nothingOn.ice;
    // the guideway and the tube stand in the water on their own piers; rails want a bridge
    if (t === Terrain.Water && kind !== 'bridge' && !this.bridgeAt(x, y)) {
      if (!piers) return STR.build.needBridge;
      if (this.jettyAt(x, y)) return STR.build.occupied;
    }
    if (t !== Terrain.Water && kind === 'bridge') return STR.build.bridgeOnWater;
    const st = this.stationAt(x, y);
    // a depot is a through-station: its own line may run through the shed, on the rows that carry
    // track (a platform beside the line holds none). A clear member of a
    // curve or switch (no rail on it) may go over whatever stands there
    if (
      !clear &&
      ((st && !(st.carriesTrack(x, y) && anchor)) ||
        (this.buildingAt(x, y) && !this.bridgeAt(x, y)))
    )
      return STR.build.occupied;
    if (!clear && st && !this.runsThrough(st, item, rot)) {
      // a guideway or a tube over another line is refused for what it is
      const over = kind === 'crossing' && (item.cls === 'maglev' || item.cls === 'hyperloop');
      return over ? STR.build.crossStation : STR.build.depotThrough;
    }
    // a platform carries rail or a road, never both: no level crossing on a bridge (#493). What
    // stands on its own piers passes over a road's bridge
    if (this.bridgeAt(x, y) && this.roads.has(x, y) && !(piers && kind === 'straight'))
      return STR.build.bridgeCarriesRoad;
    const dec = this.decorAt(x, y);
    if (dec && !clear && !decorDef(dec.id).onTrack) return STR.build.occupied;
    const existing = this.track.get(x, y);
    if (existing?.bore) return STR.build.boreRamp;
    // a wide piece needs its whole footprint free of track; a one-tile piece may replace another
    // one-tile piece (outside a line) but never a member of a wide one
    if (existing && !freed && (!anchor || existing.unit || !replace)) return STR.build.trackInWay;
    return null;
  }
  /**
   * Can a piece with its anchor at (x,y) be laid? Checks every footprint tile, that its whole
   * footprint is on the right side of the ground (`insideRefusal`), that a piece on rock or a
   * mountain continues a line, the ground under it, then that each open edge meeting existing track
   * joins a line of the same network.
   */
  checkTrack(x: number, y: number, item: TrackItem, rot = 0): PlacementCheck {
    const c = this.trackRules(x, y, item, rot, true);
    if (!c.ok) return c;
    // a one-tile piece goes over the one there, as `placeTrack` lays it
    const old = isUnitKind(item.kind, item.cls) ? undefined : this.track.get(x, y),
      n =
        old && !this.standing(x, y, item, rot)
          ? this.netted(c.cost, this.givenBack(old, this.trackRefundRate(old), x, y))
          : { cost: c.cost };
    return { ...this.affordable(n.cost, x, y), ...(n.back && { back: n.back }) };
  }
  /**
   * What the track `p` on (x, y) gives back at `rate`, good by good, as taking it in would
   * (`intakeAt`): nothing where no store takes it.
   */
  private givenBack(p: TrackPiece, rate: number, x: number, y: number): Cost {
    const out: Cost = {};
    if (this.free || !this.intakeAt(x, y)) return out;
    for (const [k, v] of Object.entries(pieceCost(p.kind, p.cls, p.cls2))) {
      const n = Math.floor(v * rate);
      if (n > 0) out[k] = n;
    }
    return out;
  }
  /**
   * The one place a price meets what is given back for it: `cost` less `back`, which is what the
   * stores are asked for and what every preview shows, and what is left of `back` over that.
   */
  netted(cost: Cost, back: Cost): { cost: Cost; back?: Cost } {
    const net: Cost = { ...cost },
      over: Cost = {};
    for (const [k, v] of Object.entries(back)) {
      const d = (net[k] ?? 0) - v;
      if (d > 0) net[k] = d;
      else delete net[k];
      if (d < 0) over[k] = -d;
    }
    return { cost: net, ...(Object.keys(over).length && { back: over }) };
  }
  /** Take in what a build gives back past its price. */
  private giveBack(back: Cost | undefined, x: number, y: number) {
    if (back) this.intakeAt(x, y)?.refund(back, 1, true);
  }
  /**
   * Why a piece of line `cls` (and `cls2`, for a crossing) may not stand on `tiles`: one of them
   * is a bridge platform whose bridge does not carry the line (`bridgeCarries`). Null when it may.
   */
  private deckRefusal(
    tiles: readonly { x: number; y: number }[],
    cls: TrackClass,
    cls2?: TrackClass,
  ): string | null {
    for (const t of tiles) {
      const deck = this.bridgeAt(t.x, t.y);
      const why = deck && bridgeRefusal(deck, cls2 ? [cls, cls2] : [cls]);
      if (why) return why;
    }
    return null;
  }
  /** The track as it would stand with a piece laid, the switches around it formed as they will be. */
  private trackWith(x: number, y: number, item: TrackItem, rot: number): TrackGraph {
    const after = new TrackGraph(this.map.w, this.map.h);
    after.mayJoin = this.track.mayJoin;
    after.copyFrom(this.track);
    const site = this.switchSite(x, y, item, rot),
      partner = item.kind === 'switch' ? this.track.nearPartner(x, y, rot, item.cls) : null,
      tiles: { x: number; y: number }[] = [];
    if (partner?.full) {
      const { full, other, form } = partner;
      tiles.push(...after.removeAt(full.x, full.y));
      after.place(other.x, other.y, 'switch', other.rot, item.cls, undefined, form);
    }
    tiles.push(...after.place(site.x, site.y, item.kind, rot, item.cls, item.cls2, site.form));
    after.refreshSwitchForms(tiles);
    return after;
  }
  /**
   * Why a piece would leave no room where one line passes over another, or null (`planRefusal`).
   * (x, y) is where the piece is held, `tiles` its footprint.
   */
  private overpassRefusal(
    x: number,
    y: number,
    item: TrackItem,
    rot: number,
    tiles: readonly { x: number; y: number }[],
  ): string | null {
    const passes = (c: TrackClass | undefined) => c === 'maglev' || c === 'hyperloop';
    if (!passes(item.cls) && !passes(item.cls2) && !this.overpasses().decks.size) return null;
    const after = this.trackWith(x, y, item, rot),
      plan = planOverpasses(this.map, after, this.overpassGround());
    return this.planRefusal(after, plan, tiles, (tx, ty) => this.roads.has(tx, ty));
  }
  /**
   * Why the track and the roads may not stand as `after`, `plan` and `road` have them with `tiles`
   * newly built on, or null: whatever is built there passes over what it meets with room to, no
   * passage that stands comes down, and the wires clear what passes overhead.
   */
  private planRefusal(
    after: TrackGraph,
    plan: Overpasses,
    tiles: readonly { x: number; y: number }[],
    road: (x: number, y: number) => boolean,
  ): string | null {
    const tunnel = (k: number) => {
        const x = k % this.map.w,
          y = Math.floor(k / this.map.w);
        return this.underground.isDug(x, y) || this.underground.isCut(x, y);
      },
      wired = this.wiredPoles(),
      pole = (k: number | undefined) =>
        k !== undefined && wired.has(k)
          ? STR.build.atTile(STR.build.poleInWay, k % this.map.w, Math.floor(k / this.map.w))
          : null,
      why = (k: number) => {
        const x = k % this.map.w,
          y = Math.floor(k / this.map.w);
        if (this.stationAt(x, y) || this.stationForTrackTile(x, y)) return STR.build.crossStation;
        if (tunnel(k)) return STR.build.crossTunnel;
        const inWay = plan.stopped.get(k),
          named = pole(k) ?? pole(inWay);
        if (named) return named;
        if (inWay !== undefined && tunnel(inWay)) return STR.build.rampIntoCutting;
        const missing = plan.short.get(k);
        return missing ? STR.build.noRampRoom(missing) : STR.build.tooHigh;
      };
    const fresh = new Set(tiles.map((t) => this.key(t.x, t.y)));
    for (const t of tiles) {
      const k = this.key(t.x, t.y);
      if (passingOver(after.get(t.x, t.y), road(t.x, t.y)) && !plan.decks.has(k)) return why(k);
    }
    for (const k of this.overpasses().decks.keys()) {
      const x = k % this.map.w,
        y = Math.floor(k / this.map.w);
      if (!plan.decks.has(k) && !fresh.has(k) && passingOver(after.pieces.get(k), road(x, y)))
        return (
          pole(k) ??
          pole(plan.stopped.get(k)) ??
          ([...fresh].some(tunnel) ? STR.build.rampIntoCutting : STR.build.intoRamp)
        );
    }
    // a pole the line would pass over is taken away, unless wires hang on it
    const under = new Set(this.polesUnder(this.track, this.overpasses())),
      doomed = this.polesUnder(after, plan).filter((d) => !under.has(d)),
      links = powerLinksOf(this.decor.values(), this.buildings.values());
    for (const d of doomed) {
      const named = pole(this.key(d.x, d.y));
      if (named) return named;
    }
    // a hump of the old kind does not rise into a bridge
    for (const k of plan.raised) {
      const x = k % this.map.w,
        y = Math.floor(k / this.map.w);
      if (!this.overpasses().raised.has(k) && this.decksOver(x, y).length)
        return STR.build.underBridge;
    }
    return this.wiresRefusal(after, plan, links);
  }
  /** The tiles of the power poles that have wires on them. */
  private wiredPoles(): Set<number> {
    const out = new Set<number>();
    for (const link of powerLinksOf(this.decor.values(), this.buildings.values()))
      for (const n of link) if (!n.plant && !n.battery && !n.pylon) out.add(this.key(n.x, n.y));
    return out;
  }
  /** The power poles on tiles where a line stands overhead, as `track` and `plan` have them. */
  private polesUnder(track: TrackGraph, plan: Overpasses): Decor[] {
    const out: Decor[] = [];
    for (const [k, d] of this.decor)
      if (
        decorDef(d.id).power &&
        (track.pieces.get(k)?.cls === 'hyperloop' ||
          plan.raised.has(k) ||
          this.decksOver(d.x, d.y).length)
      )
        out.push(d);
    return out;
  }
  /**
   * Change the world: a pole it puts under a line goes, as a tree does. Every change that can lift
   * a line or lay one runs through here; one with wires on it holds the line off instead.
   */
  private sweeping<T>(change: () => T): T {
    const poles = [...this.decor.values()].some((d) => decorDef(d.id).power);
    if (!poles) return change();
    const under = new Set(this.polesUnder(this.track, this.overpasses())),
      out = change();
    for (const d of this.polesUnder(this.track, this.overpasses()))
      if (!under.has(d)) this.removeDecor(d.x, d.y);
    return out;
  }
  /**
   * Why a platform may not be put under the guideway or the tube that stands over (x, y), or null:
   * a line that passes over another beside it keeps its room.
   */
  private platformRefusal(tiles: readonly { x: number; y: number }[]): string | null {
    const put = new Set(tiles.map((t) => this.key(t.x, t.y))),
      ground = this.overpassGround(),
      plan = planOverpasses(this.map, this.track, {
        ...ground,
        bridge: (x, y) => put.has(this.key(x, y)) || !!ground.bridge?.(x, y),
      });
    return this.planRefusal(this.track, plan, [], (x, y) => this.roads.has(x, y));
  }
  /** Does a guideway or a tube stand over (x, y) on piers, with no rails there? */
  private onPiersAt(x: number, y: number): boolean {
    const p = this.track.get(x, y),
      above = (c: TrackClass | undefined) => c === 'maglev' || c === 'hyperloop';
    return !!p && above(p.cls) && (p.kind !== 'crossing' || above(p.cls2));
  }
  /** Why a road on (x, y) would not fit under the guideway or the tube that runs there, or null. */
  private underRefusal(x: number, y: number, roads: Roads): string | null {
    const cls = this.track.get(x, y)?.cls;
    if (cls !== 'maglev' && cls !== 'hyperloop') return null;
    const road = (rx: number, ry: number) => (rx === x && ry === y) || roads.has(rx, ry),
      plan = planOverpasses(this.map, this.track, { ...this.overpassGround(), road });
    return this.planRefusal(this.track, plan, [{ x, y }], road);
  }
  /** Why no pole or pylon may stand on (x, y) for the lines that pass over others, or null. */
  private poleRefusal(x: number, y: number, defId: string): string | null {
    // a mast would stand up through the tube, the raised beam or a bridge
    if (
      this.track.get(x, y)?.cls === 'hyperloop' ||
      this.raisedAt(x, y) ||
      this.decksOver(x, y).length
    )
      return STR.build.poleUnder;
    const links = powerLinksOf(
      [...this.decor.values(), { id: defId, x, y, rot: 0 }],
      this.buildings.values(),
    ).filter(([a, b]) => (a.x === x && a.y === y) || (b.x === x && b.y === y));
    return this.wiresRefusal(this.track, this.overpasses(), links);
  }
  /** Why no works that is wired may stand at (x, y), for the wires it would hang, or null. */
  private hookupRefusal(x: number, y: number, defId: string, rot: number): string | null {
    const def = buildingDef(defId),
      b: Building = { id: defId, x, y, rot, acc: 0, active: false, rate: 0 };
    if (!def.substation && !givesPower(b)) return null;
    const links = powerLinksOf(this.decor.values(), [...this.buildings.values(), b]).filter(
      ([p, q]) => (p.x === x && p.y === y) || (q.x === x && q.y === y),
    );
    return this.wiresRefusal(this.track, this.overpasses(), links);
  }
  /** Is the guideway's bed off the ground on (x, y)? */
  raisedAt(x: number, y: number): boolean {
    return this.overpasses().raised.has(this.key(x, y));
  }
  /**
   * Why the wires of the spans in `links` would not clear what passes overhead, a tube or a maglev
   * on a raised guideway, or null. Every wire of a span is judged as it is drawn, against the bed
   * where it passes over.
   */
  private wiresRefusal(
    track: TrackGraph,
    plan: Overpasses,
    links: readonly [PowerNode, PowerNode][],
    /** decks not yet standing, to be judged with those that are */
    more: readonly { x: number; y: number; cls: TrackClass; level: number }[] = [],
  ): string | null {
    return this.wiresHit(track, plan, links, more) === null ? null : STR.build.wiresTooLow;
  }
  /** The first tile a wire of `links` would run into, or null. */
  private wiresHit(
    track: TrackGraph,
    plan: Overpasses,
    links: readonly [PowerNode, PowerNode][],
    more: readonly { x: number; y: number; cls: TrackClass; level: number }[] = [],
  ): number | null {
    let beds = track === this.track && this.bedsFrom === this.planFrom ? this.beds : null;
    /** the upper line over (x, y) and the level of its bed right there, or null */
    const overhead = (
      x: number,
      y: number,
    ): { k: number; line: TrackClass; bed: number } | null => {
      const tx = Math.round(x),
        ty = Math.round(y);
      // the highest bridge there
      let deck = more.find((t) => t.x === tx && t.y === ty) as
        { cls: TrackClass; level: number } | undefined;
      for (const d of this.decksOver(tx, ty))
        if (!deck || d.level > deck.level) deck = { cls: d.bore.cls, level: d.level };
      if (deck) return { k: this.key(tx, ty), line: deck.cls, bed: deck.level };
      const k = this.key(tx, ty),
        piece = track.pieces.get(k),
        line: UpperLine | null = plan.raised.has(k)
          ? 'maglev'
          : piece?.cls === 'hyperloop'
            ? 'hyperloop'
            : null;
      if (!line || !piece) return null;
      if (!beds) {
        beds = railProfile(
          this.map,
          track,
          (bx, by) => !!this.bridgeAt(bx, by),
          this.underground,
          this.deckAt,
          plan,
        );
        if (track === this.track) [this.beds, this.bedsFrom] = [beds, this.planFrom];
      }
      // the upper line runs along the piece's first axis
      const alongX = piece.links[0][0] === Dir.E || piece.links[0][0] === Dir.W,
        bed = beds.get(k),
        one = bed && ((bed.axis === 'x') === alongX ? bed : bed.cross);
      return {
        k,
        line,
        bed: one ? railLevel(one, alongX ? x : y) : levelAt(this.map, tx, ty),
      };
    };
    for (const [a, b] of links) {
      const works = [a, b].some((n) => n.plant || n.battery),
        end = (n: PowerNode) => {
          const pole = !n.pylon && !n.plant && !n.battery,
            w = n.w ?? 1,
            h = n.h ?? 1,
            support = pole ? ('pole' as const) : ('pylon' as const),
            x = n.x + (w - 1) / 2 + (pole ? POLE_AT.x : 0),
            y = n.y + (h - 1) / 2 + (pole ? POLE_AT.y : 0);
          return {
            x,
            y,
            level: levelAt(this.map, n.x, n.y),
            support,
            // works hang their wires from gantries anywhere along their walls
            half: n.plant || n.battery ? Math.max(w, h) / 2 : SUPPORTS[support].half / TILE_METRES,
          };
        },
        p = end(a),
        q = end(b),
        dx = q.x - p.x,
        dy = q.y - p.y,
        length = Math.hypot((dx - dy) * (TILE_W / 2), (dx + dy) * (TILE_H / 2)) / M_PX,
        steps = 16 * Math.ceil(Math.max(1, Math.abs(dx), Math.abs(dy)));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps,
          half = p.half + (q.half - p.half) * t;
        for (const sx of [-half, 0, half])
          for (const sy of [-half, 0, half]) {
            const over = overhead(p.x + dx * t + sx, p.y + dy * t + sy);
            if (over && (works || wireClearance(p, q, t, over.line, over.bed, length) < 0))
              return over.k;
          }
      }
    }
    return null;
  }
  /**
   * Does a tube line run across (x, y), at right angles to one laid at `rot`? A lone piece of tube
   * may be turned; one that goes on to a neighbour may not be cut.
   */
  private tubeAcross(x: number, y: number, rot: number): boolean {
    const p = this.track.get(x, y);
    if (p?.cls !== 'hyperloop') return false;
    // an even edge (N, S) lies on the axis of rotation 0
    return p.links[0].some((d) => d % 2 !== rot % 2 && this.track.connected(x, y, d));
  }
  /**
   * `checkTrack`'s rules and price, without asking whether the stock can pay. `replace` lets a
   * one-tile piece go over another one-tile piece; without it any track in the way refuses.
   */
  private trackRules(
    x: number,
    y: number,
    item: TrackItem,
    rot: number,
    replace: boolean,
  ): PlacementCheck {
    const kind = item.kind;
    if (this.insideMode) {
      if (!drillLine(item)) return { ok: false, cost: {}, reason: STR.build.drillLine };
      const shut = this.shut('tool:drill');
      if (shut) return { ok: false, cost: {}, reason: shut };
    }
    if ((item.cls === 'narrow' || item.cls2 === 'narrow') && !rules.narrowUnlocked)
      return { ok: false, cost: {}, reason: STR.build.narrowLocked };
    const early = this.shut(trackKey(item));
    if (early) return { ok: false, cost: {}, reason: early };
    if (!LINES[item.cls].curves && kind !== 'straight' && kind !== 'crossing')
      return { ok: false, cost: {}, reason: STR.build.lineRefused.noCurves };
    const wide = isUnitKind(kind, item.cls);
    const { x: ax, y: ay, form } = this.switchSite(x, y, item, rot);
    const tiles = footprintOf(ax, ay, kind, rot, item.cls, form);
    // the switch it faces gives up what its narrow block does not need
    const freed = new Set(this.freedBy(x, y, item, rot).map((t) => this.key(t.x, t.y)));
    const tube = item.cls === 'hyperloop';
    const above = (c: TrackClass) => c === 'maglev' || c === 'hyperloop',
      piers = above(item.cls) && (kind !== 'crossing' || above(item.cls2 ?? item.cls));
    if (tube && kind === 'straight' && tiles.some((t) => this.tubeAcross(t.x, t.y, rot)))
      return { ok: false, cost: {}, reason: STR.build.tubeAcross };
    for (const [i, t] of tiles.entries()) {
      const clear = wide && memberClear(kind, item.cls, rot, i, form);
      const free = freed.has(this.key(t.x, t.y));
      const why = this.checkTrackTile(t.x, t.y, item, rot, !wide, replace, clear, free, piers);
      if (why) return { ok: false, cost: {}, reason: why };
    }
    const inside = this.insideRefusal(tiles);
    if (inside) return { ok: false, cost: {}, reason: inside };
    const lines = [item.cls, item.cls2 ?? item.cls];
    for (const t of tiles) {
      const low = this.underDeck(t.x, t.y, lines);
      if (low) return { ok: false, cost: {}, reason: low };
    }
    // the relief carves a cut along one axis, so nothing but a straight runs through one
    if (kind !== 'straight' && tiles.some((t) => this.underground.isCut(t.x, t.y)))
      return { ok: false, cost: {}, reason: STR.build.cutStraight };
    // a ramp climbs along one line: nothing but a straight lies on it
    if (kind !== 'straight' && tiles.some((t) => this.underground.rampAt(t.x, t.y)))
      return { ok: false, cost: {}, reason: STR.build.rampStraightOnly };
    // a platform carries only the lines its bridge does: a Trunk Line wants a stone bridge
    // the guideway and the tube stand on piers of their own: no platform carries them
    const carried = [item.cls, ...(kind === 'crossing' ? [item.cls2 ?? item.cls] : [])].filter(
      (c) => !above(c),
    );
    const heavy = carried.length ? this.deckRefusal(tiles, carried[0], carried[1]) : null;
    if (heavy) return { ok: false, cost: {}, reason: heavy };
    // class compatibility with the neighbours the new piece would open onto
    const probe = new TrackGraph(this.map.w, this.map.h);
    probe.place(ax, ay, kind, rot, item.cls, item.cls2, form);
    // A road on a tile the piece covers makes a level crossing there, which only a plain straight
    // across the road can be (src/sim/roads.ts).
    for (const t of tiles) {
      if (!this.roads.has(t.x, t.y)) continue;
      const why = crossingRefusal(probe.get(t.x, t.y), t.x, t.y, (rx, ry) =>
        this.roads.has(rx, ry),
      );
      if (why) return { ok: false, cost: {}, reason: why };
    }
    // Rock and mountain take track only as the continuation of a line, so a mountain line is
    // always drawn up from its foot or from track already on the mountain. The ground under it
    // is asked next, as anywhere. Nothing climbs on a tile the Drill made, so it asks none of this:
    // a junction can be laid in a mountain before the line reaches it, and a cut is the way in.
    if (
      tiles.some((t) => stone(terrainAt(this.map, t.x, t.y)) && !this.drilled(t.x, t.y)) &&
      !continuesLine(this.track, probe, tiles)
    )
      return { ok: false, cost: {}, reason: STR.build.mountainLine };
    // Straights and crossings may climb. Curves and switches need smooth ground on every tile, or a bridge platform under every tile: then
    // they sit at the deck, the level of the rails they meet off the bridge. A dug or cut tile asks
    // nothing of the ground: its rail stands on a bed of its own. Off a deck every tile of a wide
    // piece stands at one rail level, as one piece cannot bend.
    const members = tiles.map((t) => ({ ...t, links: probe.get(t.x, t.y)?.links ?? [] })),
      // Members of a wide piece are parts of a curve or switch, whatever their links look like.
      climbs = !wide && members.some((m) => climbAxes(m.links).length > 0),
      bedded = (t: { x: number; y: number }) => !!this.drilled(t.x, t.y),
      deck = tiles.every((t) => this.bridgeAt(t.x, t.y)),
      raised = tiles.some((t) => this.deckAt(t.x, t.y) !== undefined);
    if (
      !climbs &&
      (raised ||
        (this.groundCheck &&
          (!tiles.every((t) => bedded(t) || this.groundCheck!(t.x, t.y, 'level')) ||
            (!deck && new Set(tiles.map((t) => this.railAt(t.x, t.y))).size > 1))))
    ) {
      if (!deck) return { ok: false, cost: {}, reason: STR.build.notSmooth };
      const under = this.underground;
      if (
        supportedDeck(
          this.map,
          members,
          (bx, by) => !!this.bridgeAt(bx, by),
          under,
          this.deckAt,
        ) === null
      )
        return { ok: false, cost: {}, reason: STR.build.deckLevels };
    }
    if (this.onRamp(tiles, probe)) return { ok: false, cost: {}, reason: STR.build.onRamp };
    for (const t of tiles) {
      const p = probe.get(t.x, t.y);
      if (!p) continue;
      if (climbs && this.groundCheck && !bedded(t) && !this.groundCheck(t.x, t.y, 'straight'))
        return { ok: false, cost: {}, reason: STR.build.tooSteep };
      for (const [a, b] of p.links)
        for (const d of [a, b]) {
          const nx = t.x + DDX[d];
          const ny = t.y + DDY[d];
          if (tiles.some((q) => q.x === nx && q.y === ny)) continue;
          const q = this.track.get(nx, ny);
          if (!q || !this.track.opensTo(nx, ny, opposite(d))) continue;
          const mine = portClass(p, d),
            theirs = portClass(q, opposite(d));
          // the standard lines join each other; a separate network joins only itself
          if (!classesJoin(mine, theirs)) {
            // a line laid over a crossing would be a third one on the tile
            const over = kind === 'straight' && this.track.get(ax, ay)?.kind === 'crossing';
            return {
              ok: false,
              cost: {},
              reason: over ? STR.build.threeLines : STR.build.gaugeBreak,
            };
          }
          // a link that stands already stays, on any step; only a new one is judged
          if (this.groundCheck && !this.track.opensTo(t.x, t.y, d) && this.cliffAt(t, nx, ny))
            return { ok: false, cost: {}, reason: STR.build.tooSteep };
        }
    }
    const low = this.overpassRefusal(x, y, item, rot, tiles);
    if (low) return { ok: false, cost: {}, reason: low };
    let mul = 0;
    for (const t of tiles) mul = Math.max(mul, this.terrainMul(t.x, t.y, item));
    return { ok: true, cost: this.priced(pieceCost(kind, item.cls, item.cls2), mul) };
  }
  /**
   * Why a piece on `tiles`, every tile of its footprint, may not go there as the Drill stands, or
   * null. On, it stands wholly on dug tiles, or wholly outside on cuts and the tiles portals look
   * at, so no wall cuts through a curve or a switch and none stands across the mouth of a tunnel.
   * Off, no tile may be dug: rail off the Drill runs on the surface, and a dug tile has none to
   * give.
   */
  private insideRefusal(tiles: readonly { x: number; y: number }[]): string | null {
    const { underground: under } = this,
      dug = tiles.filter((t) => under.isDug(t.x, t.y)).length;
    if (!this.insideMode) return dug ? STR.build.overTunnel : null;
    if (dug === tiles.length) return null;
    // open ground has nothing over it to dig: a line laid with the Drill on runs out onto it
    const outside = tiles.every(
      (t) => under.isCut(t.x, t.y) || under.fronted(t.x, t.y) || levelAt(this.map, t.x, t.y) === 0,
    );
    return !dug && outside ? null : STR.build.notDug;
  }
  /** The level rail stands at on (x, y): the bed on a dug or cut tile, else the ground. */
  private railAt(x: number, y: number): number {
    return this.underground.bedAt(x, y) ?? levelAt(this.map, x, y);
  }
  /**
   * Rail takes a level a tile, and generated ground steps up to four: is the edge between `t` and
   * (nx, ny) too steep for a link? Each side counts at its rail: a dug or cut tile at its bed, so
   * the ground over it does not bind the link, and open ground at its level. The sides of a dug
   * tile are the wall of the tunnel: the way out of one, to a cut or to open ground, is a portal on
   * exactly that face, at the floor. Elsewhere rail takes the step, at most one, or a viaduct
   * crosses it: a platform on the lower tile carries the rail level off the higher one. A platform
   * only on the higher tile carries nothing across, as the bare ground below sets the rail's foot.
   */
  private cliffAt(t: { x: number; y: number }, nx: number, ny: number): boolean {
    const under = this.underground,
      n = { x: nx, y: ny },
      step = Math.abs(this.railAt(t.x, t.y) - this.railAt(nx, ny)),
      dug = under.isDug(t.x, t.y);
    if (dug !== under.isDug(nx, ny)) {
      const [inner, outer] = dug ? [t, n] : [n, t];
      return step > 0 || !under.hasPortal(inner.x, inner.y, faceTo(inner, outer));
    }
    const lo = this.railAt(t.x, t.y) <= this.railAt(nx, ny) ? t : n;
    return step > 1 && !this.bridgeAt(lo.x, lo.y);
  }
  refundFor(p: TrackPiece): Cost {
    if (this.free) return {};
    const cost = pieceCost(p.kind, p.cls, p.cls2);
    if (!hasResearch('salvaged_rail'))
      return scaleCost(cost, rules.buildCostMul * rules.refundRate);
    // each part rounded down, as the store takes it back
    const rate = this.trackRefundRate(p);
    return Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, Math.floor(v * rate)]));
  }
  placeTrack(x: number, y: number, item: TrackItem, rot: number): boolean {
    const c = this.checkTrack(x, y, item, rot);
    if (!c.ok) return false;
    // a wide piece replaces nothing: the tile the pointer holds its anchor on may be another's
    const existing = isUnitKind(item.kind, item.cls) ? undefined : this.track.get(x, y);
    if (
      existing &&
      existing.kind === item.kind &&
      existing.rot === rot &&
      existing.cls === item.cls &&
      (existing.cls2 ?? existing.cls) === (item.cls2 ?? item.cls)
    )
      return false;
    if (!this.pay(c, x, y)) return false;
    this.giveBack(c.back, x, y);
    this.sweeping(() => this.layTrack(x, y, item, rot));
    sfx('build.place');
    return true;
  }
  /** Where a piece held with its anchor at (x, y) is laid, and a switch's form (`switchPlace`). */
  private switchSite(x: number, y: number, item: TrackItem, rot: number) {
    if (item.kind !== 'switch') return { x, y, form: 'turn' as SwitchForm };
    return this.track.switchPlace(x, y, rot, item.cls);
  }
  /**
   * The tiles the switch that one held at (x, y) would join gives up for it: what its full block
   * covers and its narrow one does not (`TrackGraph.nearPartner`).
   */
  freedBy(x: number, y: number, item: TrackItem, rot: number) {
    if (item.kind !== 'switch' || !isUnitKind('switch', item.cls)) return [];
    const partner = this.track.nearPartner(x, y, rot, item.cls);
    if (!partner?.full) return [];
    const { other, form, full } = partner;
    const kept = footprintOf(other.x, other.y, 'switch', other.rot, item.cls, form);
    return this.track
      .unitTiles(full.x, full.y)
      .filter((t) => !kept.some((k) => k.x === t.x && k.y === t.y));
  }
  /** Lay a piece its check let through, with everything that follows from it: no price, no sound. */
  private layTrack(x: number, y: number, item: TrackItem, rot: number) {
    const site = this.switchSite(x, y, item, rot),
      partner = item.kind === 'switch' ? this.track.nearPartner(x, y, rot, item.cls) : null;
    const freed = this.freedBy(x, y, item, rot);
    if (freed.length) this.clearRailside(freed);
    const tiles = partner?.full ? this.narrow(partner.full, partner.other, partner.form) : [];
    this.log?.track(site.x, site.y, {
      ...item,
      rot,
      ...(site.form !== 'turn' && { form: site.form }),
    });
    tiles.push(...this.track.place(site.x, site.y, item.kind, rot, item.cls, item.cls2, site.form));
    this.trackChanged(tiles);
  }
  /** The switch in the full block at `full` stands in its narrow one from now on; the tiles of both. */
  private narrow(
    full: { x: number; y: number },
    to: { x: number; y: number; rot: number },
    form: SwitchForm,
  ): { x: number; y: number }[] {
    const { cls, wear } = this.track.get(full.x, full.y)!;
    this.log?.track(full.x, full.y, null, undefined, true);
    const tiles = this.track.removeAt(full.x, full.y);
    const now = { kind: 'switch', cls, rot: to.rot, form, ...wear } as const;
    this.log?.track(to.x, to.y, now, undefined, true);
    this.track.place(to.x, to.y, 'switch', to.rot, cls, undefined, form);
    for (const t of this.track.unitTiles(to.x, to.y)) this.track.get(t.x, t.y)!.wear = wear;
    return tiles;
  }
  /** The track on `tiles` was laid or lifted: everything that follows from it. */
  private trackChanged(tiles: { x: number; y: number }[]) {
    for (const t of tiles) {
      this.refreshBridgeCapacity(t.x, t.y);
      this.onTrackChanged?.(t.x, t.y);
    }
    // a switch beside a parallel track bends its branch into an S (and back)
    for (const t of this.track.refreshSwitchForms(tiles)) this.onTrackChanged?.(t.x, t.y);
    for (const t of tiles) this.checkOrphans(t.x, t.y);
  }
  /** The anchor of the switch in a narrow block whose full block would have its anchor at (x, y). */
  private nearStanding(x: number, y: number, item: TrackItem, rot: number) {
    const n = CLASS_N[item.cls];
    for (let d = 1; d < n; d++) {
      const own = nearAnchor(n, rot, d),
        at = { x: x + own.dx, y: y + own.dy },
        p = this.track.get(at.x, at.y);
      if (p?.kind !== 'switch' || p.cls !== item.cls || p.rot !== rot || p.form !== `join${d}`)
        continue;
      if (p.unit?.ax === at.x && p.unit.ay === at.y) return at;
    }
    return null;
  }
  /**
   * The piece with its anchor at (x,y) stands already: the same kind, class and turn (a switch's
   * form aside, which the track around it chooses). A line skips it.
   */
  private standing(x: number, y: number, item: TrackItem, rot: number) {
    const { x: ax, y: ay } =
      item.kind === 'switch' ? (this.nearStanding(x, y, item, rot) ?? { x, y }) : { x, y };
    const p = this.track.get(ax, ay);
    if (!p) return false;
    const n = rotationCount(item.kind);
    const anchor = isUnitKind(item.kind, item.cls)
      ? p.unit?.ax === ax && p.unit.ay === ay
      : !p.unit;
    return (
      anchor &&
      p.kind === item.kind &&
      p.cls === item.cls &&
      (item.kind !== 'crossing' || (p.cls2 ?? p.cls) === (item.cls2 ?? item.cls)) &&
      (((p.rot - rot) % n) + n) % n === 0
    );
  }

  /**
   * What moving the pieces on `tiles` one line up or down would change and cost. An upgrade
   * charges, piece by piece, what the new piece costs above the old one; a downgrade is free and
   * returns nothing. `from` is the tile a stroke came from (it picks a crossing's line). `left`
   * holds the anchors of the pieces that stay as they are although the move would change them: a
   * curve or switch of the wrong size, or anything the check refuses.
   */
  checkReclass(
    tiles: { x: number; y: number }[],
    dir: ReclassDir,
    from?: { x: number; y: number },
  ): PlacementCheck & { changes: PieceChange[]; left: { x: number; y: number }[] } {
    const plan = planReclass(this.track, tiles, dir, from);
    const sized = plan.left.map(({ x, y }) => ({ x, y }));
    if (!plan.changes.length) {
      const first = plan.left[0];
      return {
        ok: false,
        cost: {},
        changes: [],
        left: sized,
        reason: first
          ? STR.build.reclassSize(STR.toolbar.trackClass[first.to], first.need, first.n)
          : STR.build.reclass[plan.reason ?? 'nothing'],
      };
    }
    const refused = (reason: string) => ({
      ok: false,
      cost: {},
      changes: plan.changes,
      left: [...sized, ...plan.changes.map(({ x, y }) => ({ x, y }))],
      reason,
    });
    for (const c of plan.changes) {
      const early = this.shut(trackKey(c));
      if (early) return refused(early);
    }
    // a piece of another line may cover other tiles than the one it replaces
    if (
      plan.changes.some((c) =>
        footprintOf(c.x, c.y, c.kind, c.rot, c.cls).some((t) => this.landmarks?.occupies(t.x, t.y)),
      )
    )
      return refused(STR.build.landmark);
    // the line a piece would become must be one its platform's bridge carries; track already
    // laid on a lighter one (an older save) stays, and downgrading it is always possible
    for (const c of plan.changes) {
      const heavy = this.deckRefusal(footprintOf(c.x, c.y, c.kind, c.rot, c.cls), c.cls, c.cls2);
      if (heavy) return refused(heavy);
    }
    const crossing = this.reclassCrossing(plan.changes);
    if (crossing) return refused(crossing);
    const cost: Cost = {};
    if (dir === 'up')
      for (const c of plan.changes) {
        const old = this.track.get(c.x, c.y)!;
        let mul = 0;
        for (const t of this.track.unitTiles(c.x, c.y))
          mul = Math.max(mul, this.terrainMul(t.x, t.y));
        // the difference of the two prices as they would be charged here: rounding the
        // difference instead would bill more than the list on any ground but grass
        const was = this.priced(pieceCost(old.kind, old.cls, old.cls2), mul);
        for (const [k, v] of Object.entries(this.priced(pieceCost(c.kind, c.cls, c.cls2), mul)))
          if (v > (was[k] ?? 0)) cost[k] = (cost[k] ?? 0) + v - (was[k] ?? 0);
      }
    // a stroke pays from its first tile
    const at = tiles[0] ?? { x: 0, y: 0 };
    const paid = this.affordable(cost, at.x, at.y);
    if (!paid.ok) return { ...refused(paid.reason ?? ''), cost };
    return { ...paid, changes: plan.changes, left: sized };
  }
  /**
   * Why converting would leave a level crossing on a piece no road may cross (a line without
   * level crossings), or null when it would not: a road keeps its tile, so the piece laid there in the
   * place of the old one has to take it (`crossingRefusal`).
   */
  private reclassCrossing(changes: readonly PieceChange[]): string | null {
    const road = (rx: number, ry: number) => this.roads.has(rx, ry);
    for (const c of changes)
      for (const t of footprintOf(c.x, c.y, c.kind, c.rot, c.cls)) {
        if (!road(t.x, t.y)) continue;
        // every tile of a wide piece is a part of its curve or switch: the kind refuses it
        const why = crossingRefusal(makePiece(c.kind, c.rot, c.cls, c.cls2), t.x, t.y, road);
        if (why) return why;
      }
    return null;
  }
  /** Why a thing is still closed to the player (`unlocks.ts`); null when open, as in the editor. */
  private shut(key: UnlockKey): string | null {
    return this.free ? null : lockReason(key, this.economy);
  }
  /** Move the pieces on `tiles` one standard line up or down. */
  reclassTrack(
    tiles: { x: number; y: number }[],
    dir: ReclassDir,
    from?: { x: number; y: number },
  ): boolean {
    const c = this.checkReclass(tiles, dir, from);
    const at = tiles[0] ?? { x: 0, y: 0 };
    if (!c.ok || !this.pay(c, at.x, at.y)) return false;
    const laid: { x: number; y: number }[] = [];
    for (const p of c.changes) {
      const salvage = salvageLeft(this.track.get(p.x, p.y)!, p);
      this.log?.track(p.x, p.y, { ...p, salvage }, dir);
      laid.push(...this.track.place(p.x, p.y, p.kind, p.rot, p.cls, p.cls2, p.form ?? 'turn'));
      if (salvage !== undefined) this.track.get(p.x, p.y)!.wear.salvage = salvage;
    }
    for (const t of laid) {
      this.refreshBridgeCapacity(t.x, t.y);
      this.onTrackChanged?.(t.x, t.y);
    }
    // switches keep the form they had: the track around them did not change
    for (const t of laid) this.checkOrphans(t.x, t.y);
    sfx('build.place');
    this.onReclassed?.(
      c.changes.map((p) => ({ x: p.x, y: p.y })),
      dir,
    );
    return true;
  }
  /**
   * What mending the pieces on `tiles` by hand would cost: every one that is not whole, once
   * however many of its tiles are given, at the hand price, paid from the nearest store that holds
   * it, however far (`StoreRegistry.payerAnywhere`). `pieces` holds their anchors.
   */
  checkRepair(tiles: { x: number; y: number }[]): PlacementCheck & {
    pieces: { x: number; y: number }[];
  } {
    const pieces: { x: number; y: number }[] = [];
    const cost: Cost = {};
    const seen = new Set<object>();
    // a stretch is mended whole, what of it cannot be pointed at with it
    const asked = tiles.flatMap((t) => {
      const bore = this.track.get(t.x, t.y)?.bore && this.boreAt(t.x, t.y);
      return bore ? this.stretchTiles(bore) : [t];
    });
    for (const t of asked) {
      const p = this.track.get(t.x, t.y);
      if (!p || seen.has(p.wear)) continue;
      seen.add(p.wear);
      if (p.wear.health >= 1) continue;
      pieces.push(this.track.anchorOf(t.x, t.y));
      for (const [k, v] of Object.entries(this.wear.repairCost(p, 1 - p.wear.health, true)))
        cost[k] = (cost[k] ?? 0) + v;
    }
    if (!pieces.length) return { ok: false, cost: {}, pieces, reason: STR.build.repairNothing };
    if (this.free || !hasPrice(cost)) return { ok: true, cost, pieces };
    const at = tiles[0];
    const payer = this.stores.payerAnywhere(cost, at.x, at.y);
    if (payer) return { ok: true, cost, pieces, payer: payer.key };
    const miss = this.stores.nearest(at.x, at.y, Infinity)[0]?.missing(cost) ?? cost;
    const what = Object.entries(miss)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${v} ${cargoWord(k)}`)
      .join(', ');
    return { ok: false, cost, pieces, missing: miss, reason: STR.build.repairNoStore(what) };
  }
  /** Mend the pieces on `tiles` at once, paying the price `checkRepair` named. */
  repairTrack(tiles: { x: number; y: number }[]): boolean {
    const c = this.checkRepair(tiles);
    const at = tiles[0];
    if (!c.ok || !this.pay(c, at.x, at.y, Infinity)) return false;
    for (const { x, y } of c.pieces) this.wear.restore(x, y, 1 - this.track.get(x, y)!.wear.health);
    sfx('build.place');
    return true;
  }
  /** Compatibility: lay a Branch Line piece by kind. */
  placeTrackKind(x: number, y: number, kind: TrackKind, rot: number) {
    return this.placeTrack(x, y, { kind, cls: 'branch', cls2: 'branch' }, rot);
  }
  /** `keepWire`: tiles whose electric supply stays, as rail goes straight back on them. */
  removeTrack(x: number, y: number, keepWire: readonly { x: number; y: number }[] = []): boolean {
    return this.sweeping(() => this.removeTrackNow(x, y, true, keepWire));
  }
  private removeTrackNow(
    x: number,
    y: number,
    refunded = true,
    keepWire: readonly { x: number; y: number }[] = [],
  ): boolean {
    const p = this.track.get(x, y);
    if (!p) return false;
    // a ramp or the line below goes with its whole stretch
    if (p.bore) return this.removeBore(x, y);
    const tiles = this.track.unitTiles(x, y);
    this.clearRailside(tiles, keepWire);
    const anchor = this.track.anchorOf(x, y);
    this.log?.track(anchor.x, anchor.y, null);
    this.track.removeAt(x, y);
    if (refunded) this.refundTrack(p, x, y);
    this.trackChanged(tiles);
    sfx('build.remove');
    return true;
  }
  /**
   * The player takes up the track on (x, y). A crossing gives up one of its two lines and stays a
   * straight of the other: the line that has lost more of the track it ran on to, else the one on
   * top. So lifting along a line takes that line out of the crossing, and leaves the other.
   */
  demolishTrack(x: number, y: number): boolean {
    return this.sweeping(() => this.demolishTrackNow(x, y));
  }
  private demolishTrackNow(x: number, y: number): boolean {
    const p = this.track.get(x, y);
    if (p?.kind !== 'crossing') return this.removeTrack(x, y);
    const joined = p.links.map(
        (link) => link.filter((d) => this.track.connected(x, y, d as Dir)).length,
      ),
      top = passingOver(p, false)?.link ?? 1,
      goes = joined[0] === joined[1] ? top : joined[0] < joined[1] ? 0 : 1,
      stays = 1 - goes,
      cls = stays === 0 ? p.cls : (p.cls2 ?? p.cls),
      // an even edge (N, S) lies on the axis of rotation 0
      rot = p.links[stays][0] % 2,
      wear = p.wear,
      back = pieceCost(p.kind, p.cls, p.cls2),
      kept = pieceCost('straight', cls) as Record<string, number>,
      rate = this.trackRefundRate(p);
    this.log?.track(x, y, { kind: 'straight', rot, cls, ...wear });
    this.track.place(x, y, 'straight', rot, cls);
    this.track.get(x, y)!.wear = wear;
    // what the straight left standing does not hold comes back
    const spare: Record<string, number> = {};
    for (const [k, v] of Object.entries(back)) spare[k] = Math.max(0, v - (kept[k] ?? 0));
    if (!this.free) this.intakeAt(x, y)?.refund(spare as Cost, rate, true);
    if (cls === 'maglev' || cls === 'hyperloop')
      if (this.catenary?.supplyAt(x, y)) this.removeSupply(x, y);
    this.trackChanged([{ x, y }]);
    sfx('build.remove');
    return true;
  }
  /** Take what stands only where there is rail off `tiles`, whose rail goes: signals, poles, wires. */
  private clearRailside(
    tiles: readonly { x: number; y: number }[],
    keepWire: readonly { x: number; y: number }[] = [],
  ) {
    for (const t of tiles) {
      const dec = this.decorAt(t.x, t.y);
      if (dec && decorDef(dec.id).onTrack && !decorDef(dec.id).anyTile) this.removeDecor(t.x, t.y);
    }
    for (const t of tiles) {
      if (keepWire.some((k) => k.x === t.x && k.y === t.y)) continue;
      if (this.catenary?.supplyAt(t.x, t.y)) this.removeSupply(t.x, t.y);
    }
  }
  /** Re-evaluate platform access of the stations around a changed track tile. */
  private checkOrphans(x: number, y: number) {
    for (const s of this.stations) {
      if (!s.gateTiles().some((g) => g.x === x && g.y === y)) continue;
      this.onStationOrphaned?.(s, this.platformTiles(s).length === 0);
    }
  }

  // ------------------------------------------------------------------ lines
  /**
   * Price and judge a line (a dragged run of track, a bridge with its rail) as a whole. Each piece
   * is judged as if the pieces before it stood already. A track piece that stands already is
   * skipped at no cost; any other track in the way refuses the line, which replaces or removes only
   * what a piece says it does (`replaces`, `over`). A platform that carries as much or more is
   * skipped too, and one that carries less is rebuilt under its rail (`rebuildRules`); any other
   * follows the rule `checkBuilding` gives it. The line is refused for its first refused piece, or
   * for a total the
   * stock cannot pay.
   */
  checkLine(pieces: readonly LinePiece[]): LineCheck {
    const probe = this.probe();
    const steps: LineStep[] = [];
    const cost: Cost = {},
      back: Cost = {};
    let at: number | undefined;
    for (const p of pieces) {
      const step = probe.judge(p);
      steps.push(step);
      if (!step.ok) at ??= steps.length - 1;
      if (!step.ok || step.skip) continue;
      for (const [k, v] of Object.entries(step.cost)) cost[k] = (cost[k] ?? 0) + v;
      for (const [k, v] of Object.entries(step.back ?? {})) back[k] = (back[k] ?? 0) + v;
      probe.lay(p);
    }
    const n = this.netted(cost, back);
    if (at !== undefined) return { ok: false, ...n, reason: steps[at].reason, at, steps };
    // a line pays from its first tile
    const first = pieces[0] ?? { x: 0, y: 0 };
    return { ...this.affordable(n.cost, first.x, first.y), ...(n.back && { back: n.back }), steps };
  }
  /**
   * What tile (x, y) is to a route of `cls` running along `axis` (0 north to south, 1 east to
   * west): ground a straight may lie on, water a bridge platform may span, or no way. Track that
   * stands there is no way: a route ends at a line, it does not run over one. The stock is not
   * asked: `checkLine` prices the whole route.
   */
  routeGround(
    x: number,
    y: number,
    cls: TrackClass,
    axis: 0 | 1,
  ): 'land' | 'water' | 'tunnel' | null {
    if (!inBounds(this.map, x, y) || this.track.has(x, y)) return null;
    // the guideway and the tube take no bridge
    if (
      cls !== 'maglev' &&
      cls !== 'hyperloop' &&
      terrainAt(this.map, x, y) === Terrain.Water &&
      !this.bridgeAt(x, y)
    )
      return this.routeBridge([{ x, y }], cls) ? 'water' : null;
    if (this.trackRules(x, y, { kind: 'straight', cls }, axis, false).ok) return 'land';
    // ground that stands over the rail and takes none on top: the Drill's, once its age is here
    const drill =
      !this.insideMode &&
      (this.free || isOpen('tool:drill', this.economy)) &&
      drillLine({ cls }) &&
      levelAt(this.map, x, y) > 0 &&
      this.unlocked(x, y) &&
      !this.drilled(x, y) &&
      !this.surfaceTaken(x, y);
    return drill ? 'tunnel' : null;
  }
  /**
   * The tunnel a route would dig along `tiles`, a straight run on floor 0 in the order it is
   * travelled, and the price of the rail of `cls` on them. It is one a route makes by itself only
   * when the Drill's own plan lets it through, takes every tile of the run (dug under cover, cut at
   * the foot), opens a portal and lifts no ground: a run that would raise a ridge is the Drill
   * tool's to make, by hand.
   */
  checkRouteTunnel(
    tiles: readonly { x: number; y: number }[],
    cls: TrackClass,
  ): { ok: boolean; reason?: string; dig: DigPlan; rail: Cost } {
    const dig = this.checkDig(tiles, 0);
    const rail: Cost = {};
    for (const t of tiles) {
      const c = this.priced(pieceCost('straight', cls), this.terrainMul(t.x, t.y, { cls }));
      for (const [k, v] of Object.entries(c)) rail[k] = (rail[k] ?? 0) + v;
    }
    if (!dig.ok) return { ok: false, reason: dig.reason, dig, rail };
    const made = new Set([...dig.dig, ...dig.cut].map((t) => t.y * this.map.w + t.x));
    const whole = tiles.every((t) => made.has(t.y * this.map.w + t.x));
    const lifts = dig.raise.some((r) => r.to !== levelAt(this.map, r.x, r.y));
    if (!whole || lifts || !dig.dig.length || !dig.portals.length)
      return { ok: false, reason: STR.build.routeNoTunnel, dig, rail };
    return { ok: true, dig, rail };
  }
  /**
   * The bridge a line of `cls` lays over `tiles` by itself, all of one kind: the kind it goes on
   * from or lies beside, where that one carries the line, else the first of `ROUTE_BRIDGES` that
   * does. Null where no such platform may stand on every tile.
   */
  routeBridge(tiles: readonly { x: number; y: number }[], cls: TrackClass): string | null {
    const beside = tiles
        .flatMap((t) => DIRS.map((d) => this.platformAt(t.x + DDX[d], t.y + DDY[d])))
        .flatMap((b) => (b ? [b.id] : [])),
      kinds = new Set([...beside, ...ROUTE_BRIDGES]);
    for (const id of kinds)
      if (
        bridgeCarries(buildingDef(id).bridge, cls) &&
        tiles.every((t) => this.buildingRules(t.x, t.y, id).ok)
      )
        return id;
    return null;
  }
  /** The tiles a piece laid at (x, y) covers, where `placeTrack` would lay it. */
  pieceTiles(x: number, y: number, item: TrackItem, rot: number) {
    const at = this.switchSite(x, y, item, rot);
    return footprintOf(at.x, at.y, item.kind, rot, item.cls, at.form);
  }
  /**
   * A line laid with the Drill on (the author, 2026-12-10: one drag, not three steps): its
   * straights dig what they need on `floor`, as the Drill's own drag over their tiles would
   * (`checkDig`: cover is dug, the foot is cut, open ground is left), and the rail goes on all of
   * it. A tile the dig will write takes its straight at the list price, unjudged until it is dug;
   * every other piece is judged as `checkLine` judges it, so a curve still needs a room that is
   * dug. `dig` is the Drill's plan, or null when the line needs none.
   */
  checkDrillLine(pieces: readonly LinePiece[], floor = 0): LineCheck & { dig: DigPlan | null } {
    const tiles = drillTiles(pieces);
    const plan = tiles.length ? this.checkDig(tiles, floor) : null;
    if (!plan || (plan.ok && !plan.dig.length && !plan.cut.length))
      return { ...this.checkLine(pieces), dig: null };
    if (!plan.ok) {
      const bad = new Set(plan.refused.map((t) => this.key(t.x, t.y)));
      const steps = pieces.map((p): LineStep => {
        const ok = !bad.has(this.key(p.x, p.y));
        return ok ? { ok, cost: {} } : { ok, cost: {}, reason: plan.reason };
      });
      const at = steps.findIndex((s) => !s.ok);
      return {
        ok: false,
        cost: plan.cost,
        reason: plan.reason,
        steps,
        dig: plan,
        ...(at < 0 ? {} : { at }),
      };
    }
    const written = new Set([...plan.dig, ...plan.cut].map((t) => this.key(t.x, t.y)));
    const probe = this.probe();
    const steps: LineStep[] = [];
    const rail: Cost = {};
    let at: number | undefined;
    for (const p of pieces) {
      let step: LineStep;
      if (p.kind === 'track' && p.item.kind === 'straight' && written.has(this.key(p.x, p.y))) {
        const mul = this.terrainMul(p.x, p.y, p.item);
        step = drillLine(p.item)
          ? this.wiredStep(p, {
              ok: true,
              cost: this.priced(pieceCost('straight', p.item.cls), mul),
            })
          : { ok: false, cost: {}, reason: STR.build.drillLine };
      } else {
        step = probe.judge(p);
        if (step.ok && !step.skip) probe.lay(p);
      }
      steps.push(step);
      if (!step.ok) at ??= steps.length - 1;
      if (!step.ok || step.skip) continue;
      for (const [k, v] of Object.entries(step.cost)) rail[k] = (rail[k] ?? 0) + v;
    }
    const cost: Cost = { ...plan.cost };
    for (const [k, v] of Object.entries(rail)) cost[k] = (cost[k] ?? 0) + v;
    if (at !== undefined)
      return { ok: false, cost, reason: steps[at].reason, at, steps, dig: plan };
    const first = pieces[0] ?? { x: 0, y: 0 };
    const paid = this.affordable(rail, first.x, first.y);
    return { ...paid, cost, steps, dig: plan };
  }
  /**
   * Lay a line with the Drill on: dig what `checkDrillLine` planned, then lay the whole line.
   * 'none' when nothing was done; 'noRail' when the way was dug and the rail refused after all,
   * which leaves the tunnel standing for the Track tool.
   */
  placeDrillLine(pieces: readonly LinePiece[], floor = 0): 'laid' | 'none' | 'noRail' {
    const c = this.checkDrillLine(pieces, floor);
    if (!c.ok) return 'none';
    if (!c.dig) return this.placeLine(pieces) ? 'laid' : 'none';
    if (!this.dig(drillTiles(pieces), floor)) return 'none';
    return this.placeLine(pieces) ? 'laid' : 'noRail';
  }
  /** Lay every piece of a line and pay its total, or, when `checkLine` refuses it, nothing. */
  placeLine(pieces: readonly LinePiece[]): boolean {
    const c = this.checkLine(pieces);
    const first = pieces[0] ?? { x: 0, y: 0 };
    if (!c.ok || !this.pay(c, first.x, first.y)) return false;
    let laid = false;
    this.sweeping(() =>
      pieces.forEach((p, i) => {
        if (c.steps[i].skip) return;
        // a bridge rebuilt gives back what its removal would
        const deck = p.kind === 'platform' ? this.platformAt(p.x, p.y) : undefined;
        if (deck) this.refund(buildingDef(deck.id).cost, deck.x, deck.y);
        // what track stood there is in the line's price already (`judge`)
        if (p.kind === 'track' && p.replaces) {
          const under = this.under(p);
          for (const t of under)
            if (this.track.has(t.x, t.y))
              this.sweeping(() => this.removeTrackNow(t.x, t.y, false, under));
        }
        this.lay(p);
        laid = true;
      }),
    );
    if (laid) {
      this.giveBack(c.back, first.x, first.y);
      sfx('build.place');
    }
    return true;
  }
  /**
   * A copy of this builder's world to judge a dragged run on piece by piece, as the Track tool
   * lays it: `checkTrack` judges a piece with the ones before it down, and `lay` puts one down
   * there with no price, no sound and nothing changed here.
   */
  runProbe() {
    const p = this.probe();
    return {
      track: p.track,
      checkTrack: (x: number, y: number, item: TrackItem, rot: number) =>
        p.checkTrack(x, y, item, rot),
      lay: (x: number, y: number, item: TrackItem, rot: number) => p.layTrack(x, y, item, rot),
    };
  }
  /**
   * A copy of this builder's world with the pieces of a line down, no rule asked: how the line
   * will stand, for a ghost to be drawn from.
   */
  previewLine(pieces: readonly LinePiece[]): Builder {
    const after = this.probe();
    for (const p of pieces) if (p.kind === 'track' || !after.buildingAt(p.x, p.y)) after.lay(p);
    return after;
  }
  /** One piece of a line against this builder's world as it stands, without the stock. */
  private judge(p: LinePiece): LineStep {
    if (p.kind === 'track') {
      if (this.standing(p.x, p.y, p.item, p.rot)) return { ok: true, cost: {}, skip: true };
      // on a probe only: what the piece replaces is off before it is judged
      let back: Cost = {};
      if (p.replaces) {
        const seen = new Set<object>();
        for (const t of this.under(p)) {
          const old = this.track.get(t.x, t.y);
          if (!old || seen.has(old.wear)) continue;
          seen.add(old.wear);
          back = addCost(back, this.givenBack(old, this.trackRefundRate(old), t.x, t.y), 1);
        }
        for (const t of this.under(p)) this.track.removeAt(t.x, t.y);
      }
      const old = p.over ? this.track.get(p.x, p.y) : undefined,
        c = this.wiredStep(p, this.trackRules(p.x, p.y, p.item, p.rot, !!p.over));
      if (!c.ok) return c;
      if (old) back = addCost(back, this.givenBack(old, rules.refundRate, p.x, p.y), 1);
      return { ...c, ...this.netted(c.cost, back) };
    }
    if (!buildingDef(p.defId).bridge) throw new Error(`not a bridge platform: ${p.defId}`);
    const old = this.platformAt(p.x, p.y);
    return old ? this.rebuildRules(old, p.defId) : this.buildingRules(p.x, p.y, p.defId);
  }
  /**
   * `step`, the judgement of a track piece's rail, with the piece's wires: refused for a supply
   * the age has not opened or for wire in the tube, else their price added.
   */
  private wiredStep(p: Extract<LinePiece, { kind: 'track' }>, step: LineStep): LineStep {
    if (!step.ok || !p.wires?.length) return step;
    const cost: Cost = { ...step.cost };
    for (const w of p.wires) {
      const shut = this.shut(`supply:${w.supply}`);
      if (shut) return { ok: false, cost: {}, reason: shut };
      if (p.item.cls === 'hyperloop' && p.item.kind !== 'crossing')
        return { ok: false, cost: {}, reason: STR.build.tubeNoWire };
      for (const [k, v] of Object.entries(this.priced(SUPPLY_DEFS[w.supply].cost, 1)))
        cost[k] = (cost[k] ?? 0) + v;
    }
    return { ...step, cost };
  }
  /** The tiles with track that a track piece of a line would cover. */
  private under(p: Extract<LinePiece, { kind: 'track' }>): { x: number; y: number }[] {
    const site = this.switchSite(p.x, p.y, p.item, p.rot);
    return footprintOf(site.x, site.y, p.item.kind, p.rot, p.item.cls, site.form).filter((t) =>
      this.track.has(t.x, t.y),
    );
  }
  private lay(p: LinePiece) {
    if (p.kind === 'track') {
      this.layTrack(p.x, p.y, p.item, p.rot);
      for (const w of p.wires ?? []) this.setSupplyLogged(w.x, w.y, w.supply);
      return;
    }
    const old = this.platformAt(p.x, p.y);
    if (old) this.relayPlatform(old, p.defId);
    else this.layBuilding(p.x, p.y, p.defId, 0);
  }
  /**
   * A platform of `defId` where the platform `old` stands: a bridge that carries more takes its
   * place, at the new bridge's price and under whatever rail or road runs on it; one that
   * carries no more leaves it standing, so a line joins it.
   */
  private rebuildRules(old: Building, defId: string): LineStep {
    const def = buildingDef(defId);
    if (old.id === defId || !strongerBridge(def, buildingDef(old.id)))
      return { ok: true, cost: {}, skip: true };
    if (!this.unlocked(old.x, old.y))
      return { ok: false, cost: {}, reason: this.lockedReason(old.x, old.y) };
    const shut = this.defRefusal(def);
    if (shut) return { ok: false, cost: {}, reason: shut };
    return { ok: true, cost: this.priced(def.cost, 1) };
  }
  /** The platform on (x, y) that a bridge of `defId` would take the place of. */
  private weakerPlatform(x: number, y: number, defId: string): Building | undefined {
    const old = this.platformAt(x, y),
      def = buildingDef(defId);
    return old && def.bridge && strongerBridge(def, buildingDef(old.id)) ? old : undefined;
  }
  /** The stronger platform in the place of `old`: the same height, the same rail on it. */
  private relayPlatform(old: Building, defId: string): Building {
    this.log?.building(old, false);
    this.dropSite(old.work, old.x, old.y);
    delete old.work;
    const b: Building = { id: defId, x: old.x, y: old.y, acc: 0, rot: 0, active: false, rate: 0 };
    if (old.deck !== undefined) b.deck = old.deck;
    this.log?.building(b, true);
    this.standBuilding(b);
    return b;
  }
  /**
   * A builder to judge a line on: the same map, regions, economy, stock and rules, with copies of
   * the track, stations, decor and buildings and no callbacks. Laying on it changes none of this
   * builder's state, and it lays exactly as this builder would.
   */
  private probe(roads = this.roads): Builder {
    const track = new TrackGraph(this.track.w, this.track.h);
    track.copyFrom(this.track);
    const b = new Builder(
      this.map,
      this.regions,
      track,
      this.economy,
      this.stores,
      roads,
      this.underground,
    );
    b.free = this.free;
    b.groundCheck = this.groundCheck;
    b.landmarks = this.landmarks;
    b.insideMode = this.insideMode;
    b.stations.push(...this.stations);
    for (const [k, d] of this.decor) b.decor.set(k, d);
    for (const [k, w] of this.buildings) b.buildings.set(k, w);
    b.bores.push(...this.bores);
    return b;
  }

  // ------------------------------------------------------------------ stations
  /** Minimum Chebyshev distance between two town stations. */
  static readonly TOWN_SPACING = 25;
  checkStation(x: number, y: number, defId: string, rot = 0): PlacementCheck {
    const def = stationDef(defId);
    if (def.gauge === 'narrow' && !rules.narrowUnlocked)
      return { ok: false, cost: {}, reason: STR.build.narrowLocked };
    if (
      [...stationFootprint(defId, x, y, rot), ...stationGates(defId, x, y, rot)].some(
        (t) => this.track.get(t.x, t.y)?.bore,
      )
    )
      return { ok: false, cost: {}, reason: STR.build.boreRamp };
    // a station reaches up further than a bridge leaves room for
    if (stationFootprint(defId, x, y, rot).some((t) => this.decksOver(t.x, t.y).length))
      return { ok: false, cost: {}, reason: STR.build.underBridge };
    for (const { x: tx, y: ty } of stationFootprint(defId, x, y, rot)) {
      if (!inBounds(this.map, tx, ty)) return { ok: false, cost: {}, reason: STR.build.offMap };
      if (!this.unlocked(tx, ty)) return { ok: false, cost: {}, reason: this.lockedReason(tx, ty) };
      if (this.landmarks?.occupies(tx, ty))
        return { ok: false, cost: {}, reason: STR.build.landmark };
      const drilled = this.railsOnly(tx, ty);
      if (drilled) return { ok: false, cost: {}, reason: drilled };
      const bad = unbuildable(terrainAt(this.map, tx, ty));
      if (bad) return { ok: false, cost: {}, reason: bad };
      if (
        (this.track.railOn(tx, ty) && !this.tubeThrough(def, x, y, rot, tx, ty)) ||
        this.stationAt(tx, ty) ||
        this.decorAt(tx, ty) ||
        this.buildingAt(tx, ty)
      )
        return { ok: false, cost: {}, reason: STR.build.occupied };
      if (this.roads.has(tx, ty)) return { ok: false, cost: {}, reason: STR.build.roadInWay };
      if (this.groundCheck && !this.groundCheck(tx, ty, 'level'))
        return { ok: false, cost: {}, reason: STR.build.notLevel };
    }
    const shut = this.shut(`station:${def.id}`);
    if (shut) return { ok: false, cost: {}, reason: shut };
    if (!this.free && (!inSupplyMode(def) || !offeredInMode(def)))
      return { ok: false, cost: {}, reason: STR.build.supplyLocked };
    if (def.depot && !this.free) {
      const allowed = this.depotsAllowed();
      const have = this.depotsOf(def.gauge ?? 'regular').length;
      // Tube Terminals are the stops of a line: any number stand along one
      if (def.gauge !== 'hyperloop' && have >= allowed)
        return {
          ok: false,
          cost: {},
          reason: STR.build.depotLocked(allowed * 9 + this.regions.startCount - 1),
        };
    }
    if (defId === 'town') {
      const near = this.stations.find(
        (s) => s.def.id === 'town' && s.distTo(x, y) < Builder.TOWN_SPACING,
      );
      if (near)
        return { ok: false, cost: {}, reason: STR.build.townTooClose(Builder.TOWN_SPACING) };
    }
    if (!def.depot && !this.hasAdjacentTrack(x, y, defId, rot))
      return { ok: false, cost: {}, reason: STR.build.needTrack };
    const own =
      this.stationGround(def, stationFootprint(defId, x, y, rot)) ??
      this.jettyRefusal(def, x, y, rot);
    if (own) return { ok: false, cost: {}, reason: own };
    const taken = [...stationFootprint(defId, x, y, rot), ...stationGates(defId, x, y, rot)];
    if (taken.some((t) => this.overpasses().decks.has(this.key(t.x, t.y))))
      return { ok: false, cost: {}, reason: STR.build.crossStation };
    if (this.inRamps(taken)) return { ok: false, cost: {}, reason: STR.build.intoRamp };
    return this.siteCheck(
      this.priced(
        def.cost,
        Math.max(1, this.terrainMul(x, y)) * (def.depot ? 1 : this.kindMul(defId)),
      ),
      x,
      y,
    );
  }
  /** Would a station that takes `tiles`, its platforms' with them, bring a guideway down? */
  private inRamps(tiles: readonly { x: number; y: number }[]): boolean {
    const standing = this.overpasses();
    if (!standing.decks.size) return false;
    const taken = new Set(tiles.map((t) => this.key(t.x, t.y))),
      ground = this.overpassGround(),
      with_ = (rule: OverpassGround['stays']) => (x: number, y: number) =>
        taken.has(this.key(x, y)) || !!rule?.(x, y),
      plan = planOverpasses(this.map, this.track, {
        stays: with_(ground.stays),
        flat: with_(ground.flat),
      });
    return [...standing.decks.keys()].some((k) => !plan.decks.has(k));
  }
  /**
   * May a Tube Terminal go up over the track on (tx, ty)? Over a straight of the tube that runs
   * along the row its own line takes: a stop is put into a line that stands already.
   */
  private tubeThrough(
    def: StationDef,
    x: number,
    y: number,
    rot: number,
    tx: number,
    ty: number,
  ): boolean {
    const p = this.track.get(tx, ty);
    return (
      def.gauge === 'hyperloop' &&
      p?.kind === 'straight' &&
      p.cls === 'hyperloop' &&
      // at rotations 0 and 2 the row runs east to west, a straight at rotation 1
      p.rot % 2 !== rot % 2 &&
      depotTrackTiles(def, x, y, rot).some((t) => t.x === tx && t.y === ty)
    );
  }
  /**
   * A station's own ground rules, asked after the rules every station keeps: one with `standOn`
   * goes only on those terrains, then one that `needsWater` only with water on one of the four
   * sides of its footprint, water of any biome (a lake, a river, the sea, a swamp's ponds). The
   * reason it is refused, or null. Asked when placing only, so a station a save holds where these
   * would refuse it keeps its place.
   */
  private stationGround(def: StationDef, tiles: { x: number; y: number }[]): string | null {
    const ground = def.standOn as readonly string[] | undefined;
    if (ground && tiles.some((t) => !ground.includes(TERRAIN_NAMES[terrainAt(this.map, t.x, t.y)])))
      return STR.build.standOn[def.id] ?? STR.build.needGround(ground);
    if (def.needsWater && !this.waterBeside(tiles))
      return STR.build.besideWater[def.id] ?? STR.build.needWaterside;
    return null;
  }
  /** Water lies on one of the four sides of a footprint: next to one of its tiles, outside it. */
  private waterBeside(tiles: { x: number; y: number }[]) {
    const inside = (x: number, y: number) => tiles.some((t) => t.x === x && t.y === y);
    return tiles.some((t) =>
      DIRS.some((d) => {
        const x = t.x + DDX[d],
          y = t.y + DDY[d];
        return !inside(x, y) && terrainAt(this.map, x, y) === Terrain.Water;
      }),
    );
  }
  /**
   * Why a harbour's jetty has no place behind it, or null: every tile of it (`jettyTiles`) must be
   * water as high as the ground the harbour stands on, in an owned chunk, with no bridge on it and
   * no other harbour's jetty, and there must be water past its end (`FAIRWAY`). Null for a station
   * without a jetty.
   */
  private jettyRefusal(def: StationDef, x: number, y: number, rot: number): string | null {
    const tiles = jettyTiles(def, x, y, rot),
      level = levelAt(this.map, x, y);
    for (const t of jettyTiles(def, x, y, rot, FAIRWAY))
      if (
        !inBounds(this.map, t.x, t.y) ||
        terrainAt(this.map, t.x, t.y) !== Terrain.Water ||
        levelAt(this.map, t.x, t.y) !== level
      )
        return STR.build.besideWater[def.id] ?? STR.build.needWaterside;
    for (const t of tiles) {
      if (!this.unlocked(t.x, t.y)) return this.lockedReason(t.x, t.y);
      if (this.landmarks?.occupies(t.x, t.y)) return STR.build.landmark;
      if (this.buildingAt(t.x, t.y) || this.track.has(t.x, t.y) || this.jettyAt(t.x, t.y))
        return STR.build.jettyTaken;
    }
    return null;
  }
  /** The harbour whose jetty lies on (x, y): nothing else is built there. */
  jettyAt(x: number, y: number): Station | undefined {
    return this.stationIndex.jettyOn(x, y);
  }
  /** Output multiplier a harvesting station would get on a tile (1 for others). */
  harvestFactor(x: number, y: number, defId: string) {
    return terrainFactorAt(this.map, x, y, defId);
  }
  /** Recompute every station's nearby-resource multiplier (after terrain edits). */
  refreshHarvest() {
    for (const s of this.stations) s.terrainFactor = terrainFactorAt(this.map, s.x, s.y, s.def.id);
  }
  /**
   * Place a station turned to `rot`, one of the four rotations (`BUILDING_ROTATIONS`); its
   * footprint and gates follow the rotation's axis, so `rot` and `rot + 2` cover the same tiles.
   * Its street door, on the side away from its platform, gets its spur to the roads, free
   * (`connectPlace`).
   */
  /**
   * Units in the first harvesting station of each kind as it opens. A game sets it; the editor and
   * a bare world leave it at 0. Taking the station down and building it again costs more than it.
   */
  openingHarvest = 0;
  placeStation(x: number, y: number, defId: string, rot = 0): Station | null {
    return this.sweeping(() => this.placeStationNow(x, y, defId, rot));
  }
  private placeStationNow(x: number, y: number, defId: string, rot: number): Station | null {
    const turn = wrapRotation(rot);
    const c = this.checkStation(x, y, defId, turn);
    if (!c.ok || !this.pay(c, x, y)) return null;
    const count = this.stations.filter((s) => s.def.id === defId).length;
    const s = new Station(
      defId,
      x,
      y,
      count ? `${dataName(stationDef(defId))} ${count + 1}` : undefined,
    );
    s.rot = turn;
    if (c.site) s.work = startSite(1, c.cost);
    s.terrainFactor = terrainFactorAt(this.map, x, y, defId);
    this.log?.station(s, true);
    if (c.site) this.log?.sited(c.cost);
    // the first station of a kind opens with a small harvest, so its first train has a load to take
    const made = s.def.terrain && s.def.produces[0]?.cargo;
    if (made && !count && !c.site) s.store(made, this.openingHarvest);
    this.stations.push(s);
    this.refreshStationBoosts();
    this.stationChanged(s, false);
    if (s.def.produces.length) this.onIndustryPlaced?.(x, y);
    this.connectPlace(stationPlace(s));
    sfx('build.place');
    return s;
  }
  removeStation(s: Station): boolean {
    return this.sweeping(() => this.removeStationNow(s));
  }
  private removeStationNow(s: Station): boolean {
    const i = this.stations.indexOf(s);
    if (i < 0) return false;
    this.log?.station(s, false);
    this.stations.splice(i, 1);
    // removed during its upgrade, it is gone for good: no level rises later
    const unbuilt = s.work && isSite(s.work) && s.work.to <= s.level;
    this.dropSite(s.work, s.x, s.y);
    s.work = null;
    // a site that never stood has no cost to refund: it was never paid
    if (!unbuilt) this.refund(s.def.cost, s.x, s.y);
    this.stationChanged(s, true);
    return true;
  }
  /**
   * Whether a station may rise a level: one level per age from the age it appears in, and not
   * while an upgrade runs.
   */
  canUpgrade(s: Station): PlacementCheck {
    if (s.work) return { ok: false, cost: {}, reason: STR.build.upgradingNow };
    if (s.level >= MAX_LEVEL) return { ok: false, cost: {}, reason: STR.station.maxed };
    if (this.free) return { ok: true, cost: {} };
    const locked = lockReason(levelKey(`station:${s.def.id}`, s.level + 1), this.economy);
    if (locked) return { ok: false, cost: s.upgradeCost(), reason: locked };
    // a depot's upgrade is paid at once, as it takes no time
    return s.def.depot
      ? this.affordable(s.upgradeCost(), s.x, s.y)
      : this.siteCheck(s.upgradeCost(), s.x, s.y);
  }
  /** Editor only: lower a station's level (an upgrade under way is dropped with it). */
  downgradeStation(s: Station): boolean {
    if (!this.free || s.level <= 1) return false;
    this.log?.stationLevel(s);
    s.level--;
    s.work = null;
    this.stationChanged(s, false);
    return true;
  }
  /**
   * Pay for the next level and start the work: the station closes until its time is up
   * (`tickWorks`). A depot's upgrade, the editor's, and any when upgrades take no time raise the
   * level at once.
   */
  upgradeStation(s: Station): boolean {
    if (!this.stations.includes(s)) return false;
    const c = this.canUpgrade(s);
    if (!c.ok || !this.pay(c, s.x, s.y)) return false;
    sfx('station.upgrade');
    this.log?.stationLevel(s);
    const work = c.site
      ? startSite(s.level + 1, c.cost)
      : s.def.depot || this.free
        ? null
        : startWork(s.level + 1);
    if (!work) {
      this.finishStation(s);
      return true;
    }
    s.work = work;
    this.stationChanged(s, false);
    return true;
  }
  /** The station's level rises by one: it opens again, and the change is reported. */
  private finishStation(s: Station, council = s.work?.council) {
    // a new station's site, which brings the level it has, only opens it
    if (s.work && s.work.to <= s.level) {
      s.work = null;
      this.stationChanged(s, false);
      return;
    }
    s.level = Math.min(MAX_LEVEL, s.level + 1);
    s.work = null;
    this.stationChanged(s, false);
    this.onUpgraded?.({
      kind: 'station',
      x: s.x,
      y: s.y,
      w: s.w,
      h: s.h,
      name: s.name,
      level: s.level,
      ...(council && { council }),
    });
  }

  // ------------------------------------------------------------------ the town council
  // What a council does by itself (src/sim/council.ts). It has chosen the spot and pays for it,
  // so none of these asks for money or goods, makes a sound, or is a step the player can undo.

  /** A house the town puts up, with the one road tile at its door when a street runs past it. */
  townHouse(x: number, y: number, rot: number): boolean {
    if (this.canPlaceDecor(x, y, 'townhouse')) return false;
    const d: Decor = { id: 'townhouse', x, y, rot: wrapRotation(rot) };
    this.standDecor(d);
    const [door] = streetDoors(decorPlace(d));
    const { reach } = door;
    const beside = DIRS.some((s) => this.roads.has(reach.x + DIR_DX[s], reach.y + DIR_DY[s]));
    if (beside && !this.roadRefusal(reach.x, reach.y)) this.townStreet([reach]);
    return true;
  }
  /** Road tiles the town lays. */
  townStreet(tiles: readonly { x: number; y: number }[]) {
    for (const t of tiles) if (this.roads.add(t.x, t.y)) this.onRoadChanged?.(t.x, t.y);
  }
  /** Why a road may not be laid on (x, y), price aside; null when it may. */
  roadRefusal(x: number, y: number): string | null {
    return this.roadRules(x, y);
  }
  /** Start a station's next level for the council. */
  townUpgradeStation(s: Station): boolean {
    if (!this.stations.includes(s) || s.work || s.def.depot || s.level >= MAX_LEVEL) return false;
    const work = startWork(s.level + 1);
    if (!work) {
      this.finishStation(s, true);
      return true;
    }
    s.work = { ...work, council: true };
    this.stationChanged(s, false);
    return true;
  }
  /** Start a works' next level for the council. */
  townUpgradeWorks(b: Building): boolean {
    if (this.buildingAt(b.x, b.y) !== b || b.work || !buildingUpgradeCost(b)) return false;
    const work = startWork(buildingLevel(b) + 1);
    if (!work) {
      this.finishBuilding(b, true);
      return true;
    }
    b.work = { ...work, council: true };
    this.buildingChanged(b, false);
    return true;
  }

  // ------------------------------------------------------------------ decor
  /** Placement rules for decor without the price check (the reason when it cannot stand here). */
  canPlaceDecor(x: number, y: number, defId: string): string | null {
    const def = decorDef(defId);
    if (this.track.get(x, y)?.bore) return STR.build.boreRamp;
    if (!def.power && !def.highVoltage) {
      const under = this.underDeck(x, y, structureTop(defId));
      if (under) return under;
    }
    const low = def.power || def.highVoltage ? this.poleRefusal(x, y, defId) : null;
    if (low) return low;
    if (!inBounds(this.map, x, y)) return STR.build.offMap;
    if (!this.unlocked(x, y)) return this.lockedReason(x, y);
    if (this.landmarks?.occupies(x, y)) return STR.build.landmark;
    if (this.decorAt(x, y) || this.buildingAt(x, y)) return STR.build.occupied;
    if (onRails(defId)) {
      if (!this.track.railOn(x, y)) return STR.build.needTrackHere;
      // what stands on the rails goes where a piece of track would
      const inside = this.insideRefusal([{ x, y }]);
      if (inside) return inside;
    } else {
      const drilled = this.railsOnly(x, y);
      if (drilled) return drilled;
      const bad = unbuildable(terrainAt(this.map, x, y));
      if (bad) return bad;
      if (this.stationAt(x, y)) return STR.build.occupied;
      if (!def.anyTile && this.track.railOn(x, y)) return STR.build.occupied;
      // a road keeps its tile from what stands off the rails; a pole goes beside it
      if (!def.anyTile && this.roads.has(x, y)) return STR.build.roadInWay;
      if (!def.anyTile && this.groundCheck && !this.groundCheck(x, y, 'level'))
        return STR.build.notLevel;
    }
    return null;
  }
  /** Why a `facesTrack` decor cannot stand here: no track beside it, or `rot` turned from it. */
  private facingProblem(x: number, y: number, defId: string, rot?: number): string | null {
    if (!decorDef(defId).facesTrack) return null;
    const rots = this.trackFacingRots(x, y);
    if (!rots.length) return STR.build.needTrack;
    return rot === undefined || rots.includes(wrapRotation(rot)) ? null : STR.build.facesTrack;
  }
  checkDecor(x: number, y: number, defId: string, rot?: number): PlacementCheck {
    const reason = this.canPlaceDecor(x, y, defId) ?? this.facingProblem(x, y, defId, rot);
    if (reason) return { ok: false, cost: {}, reason };
    const cost = this.priced(decorDef(defId).cost, this.kindMul(defId));
    return decorDef(defId).residents ? this.siteCheck(cost, x, y) : this.affordable(cost, x, y);
  }
  /**
   * Place decor turned to `rot`, and pay for it. A house or a service stop gets its spur to the
   * roads, free (`connectPlace`).
   */
  placeDecor(x: number, y: number, defId: string, rot: number): Decor | null {
    const c = this.checkDecor(x, y, defId, rot);
    if (!c.ok || !this.pay(c, x, y)) return null;
    const d = this.addDecor(x, y, defId, rot);
    if (c.site) {
      this.houseWorks?.set(x, y, startSite(1, c.cost));
      this.log?.sited(c.cost);
    }
    this.connectPlace(decorPlace(d));
    return d;
  }
  /**
   * Decor the world builds itself (a town raising a house): no price, still needs a free tile, and
   * no spur: the game lays roads only for what the player places.
   */
  spawnDecor(x: number, y: number, defId: string, rot: number): Decor | null {
    if (this.canPlaceDecor(x, y, defId)) return null;
    return this.addDecor(x, y, defId, rot);
  }
  private addDecor(x: number, y: number, defId: string, rot: number): Decor {
    const d: Decor = { id: defId, x, y, rot: rot % decorDef(defId).rotations };
    this.log?.decor(d, true);
    this.standDecor(d);
    sfx('build.place');
    return d;
  }
  decorRefund(d: Decor): Cost {
    return this.free ? {} : scaleCost(decorDef(d.id).cost, rules.buildCostMul * rules.refundRate);
  }
  removeDecor(x: number, y: number): boolean {
    return this.sweeping(() => this.removeDecorNow(x, y));
  }
  private removeDecorNow(x: number, y: number): boolean {
    const d = this.decorAt(x, y);
    if (!d) return false;
    this.log?.decor(d, false);
    const work = this.houseWorks?.at(x, y);
    this.dropSite(work, x, y);
    // a house still waiting on its site never stood: its cost was never paid
    if (!work || !isSite(work) || work.to > 1) this.refund(decorDef(d.id).cost, x, y);
    this.dropDecor(d);
    sfx('build.remove');
    return true;
  }
  /**
   * The pylons a drag from `from` to `to` puts up: as few as keep every span wired (`PYLON_GAP`),
   * evenly along the straight line, moved back where a tile takes none. A pylon that stands on the
   * line already is used as it is. `broken`: ground that takes no pylon is wider than a span, so
   * the line comes in two.
   */
  planPylons(from: { x: number; y: number }, to: { x: number; y: number }) {
    const length = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    const tile = (i: number) => ({
      x: from.x + Math.round(((to.x - from.x) * i) / (length || 1)),
      y: from.y + Math.round(((to.y - from.y) * i) / (length || 1)),
    });
    const stands = (t: { x: number; y: number }) => {
      const d = this.decorAt(t.x, t.y);
      return !!d && !!decorDef(d.id).highVoltage;
    };
    const takes = (i: number) => {
      const t = tile(i);
      return stands(t) || !this.canPlaceDecor(t.x, t.y, 'pylon');
    };
    const chosen: number[] = [];
    let broken = false;
    let at = 0;
    while (at <= length && !takes(at)) at++;
    if (at <= length) chosen.push(at);
    while (at < length) {
      const spans = Math.ceil((length - at) / PYLON_GAP);
      const ideal = at + Math.ceil((length - at) / spans);
      let next = ideal;
      while (next > at && !takes(next)) next--;
      if (next === at) {
        next = ideal + 1;
        while (next <= length && !takes(next)) next++;
        if (next > length) break;
        if (next - at > PYLON_GAP) broken = true;
      }
      chosen.push(next);
      at = next;
    }
    const tiles = chosen.map(tile).filter((t) => !stands(t));
    return { tiles, broken };
  }

  /** Put up the pylons of a drag, each paid as one placed by itself; returns how many went up. */
  placePylons(from: { x: number; y: number }, to: { x: number; y: number }): number {
    let n = 0;
    for (const t of this.planPylons(from, to).tiles) if (this.placeDecor(t.x, t.y, 'pylon', 0)) n++;
    return n;
  }

  /** Water towers, coaling stages and Fuel Pumps within their radius mark stations as supplied; towers also boost loading. */
  refreshStationBoosts() {
    for (const s of this.stations) {
      let boost = 0;
      let count = 0;
      s.waterSupply = false;
      s.coalSupply = false;
      s.liquidSupply = false;
      for (const d of this.decor.values()) {
        const def = decorDef(d.id);
        if (!def.radius) continue;
        if (s.distTo(d.x, d.y) > def.radius) continue;
        if (def.loadBoost && count < 2) {
          boost += def.loadBoost;
          count++;
        }
        if (def.water) s.waterSupply = true;
        if (def.fuel) s.coalSupply = true;
        if (def.liquidFuel) s.liquidSupply = true;
      }
      // a restored landmark's boost comes on top of the decor's limit of two
      s.loadBoost = 1 + boost + (this.landmarks?.boostAt(s) ?? 0);
      s.visitorsPerDay = this.landmarks?.visitorsAt(s, this.stations) ?? 0;
    }
  }

  // ------------------------------------------------------------------ buildings
  /**
   * Whether a works may stand with its corner at (x, y), turned to `rot`: every tile of its
   * footprint (`buildingFootprint`) must be on the map, unlocked, buildable, level and free of
   * track, stations, decor, works and roads, as `checkStation` asks of a station. The site rules
   * are asked of the footprint as a whole: water must lie beside it (on a side of any of its
   * tiles, `waterBeside`), and the ground it needs (`terrain`) and the deposit (`deposit`) must be
   * under any one of its tiles, so a colliery on a 3 x 2 needs a hill, not six. A bridge platform
   * may also go where a weaker one stands, and takes its place (`rebuildRules`).
   */
  checkBuilding(x: number, y: number, defId: string, rot = 0): PlacementCheck {
    const old = this.weakerPlatform(x, y, defId),
      c = old ? this.rebuildRules(old, defId) : this.buildingRules(x, y, defId, rot);
    if (!c.ok) return c;
    const low =
      this.hookupRefusal(x, y, defId, wrapRotation(rot)) ??
      (buildingDef(defId).bridge && this.onPiersAt(x, y) ? this.platformRefusal([{ x, y }]) : null);
    if (low) return { ok: false, cost: {}, reason: low };
    return buildingDef(defId).bridge ? this.affordable(c.cost, x, y) : this.siteCheck(c.cost, x, y);
  }
  /** Why the age or the production chain keeps a works or a bridge from being built, or null. */
  private defRefusal(def: BuildingDef): string | null {
    const shut = this.shut(`works:${def.id}`);
    if (shut || this.free) return shut;
    return inSupplyMode(def) && offeredInMode(def) ? null : STR.build.supplyLocked;
  }
  /** `checkBuilding`'s rules and price, without asking whether the stock can pay. */
  private buildingRules(x: number, y: number, defId: string, rot = 0): PlacementCheck {
    const def = buildingDef(defId);
    const tiles = buildingFootprint(defId, x, y, wrapRotation(rot));
    for (const t of tiles) {
      if (!inBounds(this.map, t.x, t.y)) return { ok: false, cost: {}, reason: STR.build.offMap };
      if (!this.unlocked(t.x, t.y))
        return { ok: false, cost: {}, reason: this.lockedReason(t.x, t.y) };
      if (this.landmarks?.occupies(t.x, t.y))
        return { ok: false, cost: {}, reason: STR.build.landmark };
    }
    const shut = this.defRefusal(def);
    if (shut) return { ok: false, cost: {}, reason: shut };
    for (const t of tiles) {
      const low = this.underDeck(t.x, t.y, structureTop(def.id));
      if (low) return { ok: false, cost: {}, reason: low };
    }
    // Inside a mountain (the author, 2026-12-09): with the Drill on, a works low enough to stand
    // under a floor's ceiling (`standsInside`) goes in a room, every tile of it dug on one floor and
    // none on a ramp. It asks nothing of the ground there: the room's floor is level and bare.
    const under = this.underground,
      dug = tiles.filter((t) => under.isDug(t.x, t.y)).length;
    // a bridge platform is no works: it keeps to the open
    const inside = this.insideMode && !def.bridge;
    const room = inside && dug === tiles.length;
    if (inside) {
      if (!room) {
        // a cutting or a portal's front says so itself; plain ground is simply not dug
        const own = tiles.map((t) => this.railsOnly(t.x, t.y)).find((r) => r);
        return { ok: false, cost: {}, reason: own ?? STR.build.roomNotDug };
      }
      if (!standsInside(defId)) return { ok: false, cost: {}, reason: STR.build.tooTallInside };
      if (
        new Set(tiles.map((t) => under.floorAt(t.x, t.y))).size > 1 ||
        tiles.some((t) => under.rampAt(t.x, t.y))
      )
        return { ok: false, cost: {}, reason: STR.build.roomLevel };
    }
    for (const { x: tx, y: ty } of tiles) {
      const drilled = room ? null : this.railsOnly(tx, ty);
      if (drilled) return { ok: false, cost: {}, reason: drilled };
      const t = terrainAt(this.map, tx, ty);
      // Bridge platforms stand on water or carry a rail level across a dip in the land.
      const bad = room || (def.bridge && t === Terrain.Water) ? null : unbuildable(t);
      if (bad) return { ok: false, cost: {}, reason: bad };
      if (!room && !def.bridge && this.groundCheck && !this.groundCheck(tx, ty, 'level'))
        return { ok: false, cost: {}, reason: STR.build.notLevel };
      if (
        // a platform goes in under the guideway and the tube, which stand over it on piers
        (def.bridge
          ? this.track.has(tx, ty) && !this.onPiersAt(tx, ty)
          : this.track.railOn(tx, ty)) ||
        this.stationAt(tx, ty) ||
        this.decorAt(tx, ty) ||
        this.buildingAt(tx, ty) ||
        this.jettyAt(tx, ty)
      )
        return { ok: false, cost: {}, reason: STR.build.occupied };
      if (this.roads.has(tx, ty)) return { ok: false, cost: {}, reason: STR.build.roadInWay };
    }
    if (def.needsWater && !this.waterBeside(tiles))
      return { ok: false, cost: {}, reason: STR.build.needWaterside };
    if (
      def.terrain &&
      !tiles.some((t) => TERRAIN_NAMES[terrainAt(this.map, t.x, t.y)].toLowerCase() === def.terrain)
    )
      return { ok: false, cost: {}, reason: STR.build.needTerrain(def.terrain) };
    if (def.deposit && !tiles.some((t) => this.hasDeposit(t.x, t.y, def.deposit!)))
      return { ok: false, cost: {}, reason: STR.build.needDeposit(def.deposit) };
    return { ok: true, cost: this.priced(def.cost, def.bridge ? 1 : this.kindMul(defId)) };
  }
  /** A deposit prop (coal seam, oil seep) lies on the tile. */
  hasDeposit(x: number, y: number, kind: string) {
    return !!this.map.props.get(this.key(x, y))?.some((p) => p.kind === kind);
  }

  // ------------------------------------------------------------------ ground
  /** A road, a station, a works or a deposit lies on (x, y). */
  private builtOn(x: number, y: number) {
    return (
      this.roads.has(x, y) ||
      !!this.stationAt(x, y) ||
      !!this.buildingAt(x, y) ||
      this.hasDeposit(x, y, 'coal') ||
      this.hasDeposit(x, y, 'oil')
    );
  }
  /**
   * Something stands on (x, y) that Raise, Lower and the Drill leave alone. The track of a dug tile
   * and what stands on it run under the ground, so they do not hold it; a cut lies open, and holds
   * it.
   */
  private surfaceTaken(x: number, y: number) {
    const dug = this.underground.isDug(x, y),
      decor = this.decorAt(x, y);
    return (
      (this.track.has(x, y) && !dug) ||
      this.builtOn(x, y) ||
      (!!decor && !(dug && onRails(decor.id))) ||
      this.underground.isCut(x, y)
    );
  }
  /** A stretch below runs through the column of (x, y): a ramp of it, or the line under it. */
  private boreOn(x: number, y: number) {
    return !!this.track.get(x, y)?.bore || this.track.has(x, y + BELOW) || this.deckOn(x, y);
  }
  /** Why `boreOn` is true: what of a stretch stands in the column. */
  private boreReason(x: number, y: number) {
    if (this.track.get(x, y)?.bore) return STR.build.boreRamp;
    return this.track.has(x, y + BELOW) ? STR.build.boreHere : STR.build.underBridge;
  }
  private deckOn(x: number, y: number) {
    return this.track.has(x, y + ABOVE) || this.track.has(x, y + 2 * ABOVE);
  }
  /** Nothing on (x, y) but rail and what stands on it: a portal may look out at it. */
  private railOnly(x: number, y: number) {
    const decor = this.decorAt(x, y);
    return !this.builtOn(x, y) && (!decor || onRails(decor.id));
  }
  /** Raise and Lower leave (x, y) alone: what stands on it, or a portal looking out at it. */
  private groundTaken(x: number, y: number) {
    // ground raised under a bridge would come up into it
    return this.surfaceTaken(x, y) || this.underground.fronted(x, y) || this.deckOn(x, y);
  }
  /**
   * What stands on (x, y) needs level ground, as `groundCheck` asks it when it is placed: a station,
   * depot, works or house, or track that is no plain straight. Rail on a platform or on a tile the
   * Drill made stands on a bed of its own, and a platform stands on any ground.
   */
  private needsLevel(x: number, y: number) {
    if (this.stationAt(x, y)) return true;
    const works = this.buildingAt(x, y),
      decor = this.decorAt(x, y),
      p = this.track.get(x, y);
    if (p?.bore) return true;
    if (works && !buildingDef(works.id).bridge) return true;
    if (decor && !decorDef(decor.id).onTrack && !decorDef(decor.id).anyTile) return true;
    if (!p || this.bridgeAt(x, y) || this.drilled(x, y)) return false;
    return !!p.unit || p.links.length > 1 || !climbAxes(p.links).length;
  }
  /** A side of (x, y) holds a piece that needs level ground: the level of (x, y) may not change. */
  holdsLevel(x: number, y: number) {
    return (
      this.needsLevel(x + 1, y) ||
      this.needsLevel(x - 1, y) ||
      this.needsLevel(x, y + 1) ||
      this.needsLevel(x, y - 1)
    );
  }
  /** Why the refused tile (x, y) of a raise or lower may not move. */
  private groundRefusal({ x, y }: { x: number; y: number }, delta: 1 | -1): string {
    if (!inBounds(this.map, x, y)) return STR.build.offMap;
    if (!this.unlocked(x, y)) return this.lockedReason(x, y);
    if (terrainAt(this.map, x, y) === Terrain.Water) return STR.build.groundMovesWater;
    if (this.deckOn(x, y)) return STR.build.underBridge;
    if (this.groundTaken(x, y)) return STR.build.occupied;
    if (delta < 0 && touchesWater(this.map, x, y)) return STR.build.groundBesideWater;
    if (this.holdsLevel(x, y)) return STR.build.groundBesideLevel;
    return STR.build.groundLimit;
  }
  /**
   * What Raise (`delta` 1) or Lower (-1) of `tiles` would move and cost. The action is whole: any
   * tile it would move that may not refuses it. A tile with anything on it stays, a tile touching
   * water stays on a lower so a raised lake cannot run out, a tile beside a piece that needs level
   * ground stays, and a tile may not fall under the cover of a dug tile. A tile that only keeps its
   * level (`moved` in `Reshape`) is free, and asks none of this.
   */
  checkGround(tiles: readonly { x: number; y: number }[], delta: 1 | -1): GroundCheck {
    const levels = tileLevels(this.map);
    const { moved, refused } = reshape(
      this.map,
      levels,
      tiles,
      delta,
      (x, y) =>
        !this.unlocked(x, y) ||
        this.groundTaken(x, y) ||
        (delta < 0 && touchesWater(this.map, x, y)) ||
        this.holdsLevel(x, y),
      (x, y) => {
        const floor = this.underground.floorAt(x, y);
        return floor === undefined ? 0 : floor + TUNNEL_COVER;
      },
    );
    if (refused.length)
      return {
        ok: false,
        cost: {},
        reason: this.groundRefusal(refused[0], delta),
        moved,
        refused,
      };
    let steps = 0;
    for (const m of moved) steps += Math.abs(m.to - levels[this.key(m.x, m.y)]);
    const cost = this.priced({ money: rules.groundCost * steps }, 1);
    if (hasPrice(cost) && !this.economy.canAfford(cost.money))
      return { ok: false, cost, reason: STR.build.funds, moved, refused };
    return { ok: true, cost, moved, refused };
  }
  /**
   * Raise or lower `tiles` by one level and pay for it; false, with nothing moved or paid, when
   * `checkGround` refuses. Every tile of `moved` is written, so the plane holds settled levels;
   * stone that comes down to level 0 turns to Grass, so a lowered mountain is ground that can be
   * built on. It goes in the build log, with what was paid, as one change (`setGround`).
   */
  reshapeGround(tiles: readonly { x: number; y: number }[], delta: 1 | -1): boolean {
    const c = this.checkGround(tiles, delta);
    if (!c.ok || !c.moved.length) return false;
    const paid = c.cost.money ?? 0;
    if (paid > 0 && !this.economy.spend(paid)) return false;
    const { map } = this;
    const changes = c.moved.map((m): GroundChange => {
      const k = this.key(m.x, m.y),
        terrain = map.terrain[k] as Terrain,
        turns = m.to === 0 && levelAt(map, m.x, m.y) !== 0 && stone(terrain);
      return {
        x: m.x,
        y: m.y,
        was: map.groundLevel?.[k] ?? NO_LEVEL,
        now: m.to,
        held: m.to === levelAt(map, m.x, m.y),
        terrainWas: terrain,
        terrainNow: turns ? Terrain.Grass : terrain,
      };
    });
    this.log?.ground(changes, paid);
    this.setGround(changes, true);
    sfx('build.place');
    return true;
  }
  /**
   * Write `changes` forward, or back as an undo does. A tile that changes terrain changes what the
   * stations round it harvest.
   */
  setGround(changes: readonly GroundChange[], forward: boolean) {
    const { map } = this;
    const plane = (map.groundLevel ??= new Uint8Array(map.w * map.h).fill(NO_LEVEL));
    let turned = false;
    for (const c of changes) {
      const k = this.key(c.x, c.y),
        terrain = forward ? c.terrainNow : c.terrainWas;
      plane[k] = forward ? c.now : c.was;
      if (map.terrain[k] !== terrain) {
        turned = true;
        this.terrainEdits.set(k, terrain);
      }
      map.terrain[k] = terrain;
    }
    if (turned) this.refreshHarvest();
    this.builtStamp++;
    this.onGroundChanged?.(changes);
  }

  // ------------------------------------------------------------------ the Drill
  /**
   * What the Drill would do with the drag `tiles` (`Underground.plan`), at the build price. The
   * plan asks `surfaceTaken` of each tile it would write and of each the ground would lift, so rail
   * on the surface refuses the drag and rail inside a dug tile does not; it asks `railOnly` of the
   * tile each new portal looks at. Short of money, the check refuses with the plan's lists full, for
   * the ghost (`DigPlan`).
   */
  checkDig(tiles: readonly { x: number; y: number }[], floor = 0): DigPlan {
    const plan = this.underground.plan(
      this.map,
      tileLevels(this.map),
      tiles,
      (x, y) => this.unlocked(x, y) && !this.surfaceTaken(x, y) && !this.boreOn(x, y),
      (x, y) => this.railOnly(x, y),
      (x, y) => this.holdsLevel(x, y),
      floor,
    );
    if (!plan.ok) {
      const [t] = plan.refused;
      if (this.boreOn(t.x, t.y)) return { ...plan, reason: this.boreReason(t.x, t.y) };
      const uncharted = inBounds(this.map, t.x, t.y) && !this.unlocked(t.x, t.y);
      return uncharted ? { ...plan, reason: this.lockedReason(t.x, t.y) } : plan;
    }
    const cost = this.priced(plan.cost, 1),
      stone = this.free ? 0 : plan.stone;
    if (hasPrice(cost) && !this.economy.canAfford(cost.money))
      return { ...plan, ok: false, cost, stone, reason: STR.build.funds };
    return { ...plan, cost, stone };
  }
  /**
   * Dig the drag `tiles` and pay for it; false, with nothing dug or paid, when `checkDig` refuses
   * or there is nothing to dig. The raise is written in full, as `reshapeGround` writes its own,
   * and a tile of the drag that really comes up turns to Rock, the ridge the tunnel makes; the slope
   * round it keeps its ground. Stone goes to the store that takes in goods from the dug tile with
   * the lowest key, so it does not hang on which way the drag ran.
   * It goes in the build log, with what was paid, as one change (`setDug`).
   */
  dig(tiles: readonly { x: number; y: number }[], floor = 0): boolean {
    const c = this.checkDig(tiles, floor);
    if (!c.ok || !(c.dig.length || c.cut.length || c.portals.length)) return false;
    return this.carryOut(c);
  }
  /**
   * What a ramp from the room tile `from`, `RAMP_LENGTH` tiles along `dir` and up a floor (`rise`
   * 1) or down one (-1), would do (`Underground.planRamp`), at the build price, with `checkDig`'s
   * rules on what is unlocked and what the stock can pay.
   */
  checkRamp(from: { x: number; y: number }, dir: Dir, rise: 1 | -1 = 1): DigPlan {
    const run = Array.from({ length: RAMP_LENGTH }, (_, i) => ({
      x: from.x + DIR_DX[dir] * i,
      y: from.y + DIR_DY[dir] * i,
    }));
    const plan = this.underground.planRamp(
      this.map,
      tileLevels(this.map),
      run,
      rise,
      (x, y) => this.unlocked(x, y) && !this.surfaceTaken(x, y) && !this.boreOn(x, y),
      (x, y) => this.holdsLevel(x, y),
    );
    if (!plan.ok) {
      const [t] = plan.refused;
      if (this.boreOn(t.x, t.y)) return { ...plan, reason: this.boreReason(t.x, t.y) };
      const uncharted = inBounds(this.map, t.x, t.y) && !this.unlocked(t.x, t.y);
      return uncharted ? { ...plan, reason: this.lockedReason(t.x, t.y) } : plan;
    }
    const cost = this.priced(plan.cost, 1),
      stone = this.free ? 0 : plan.stone;
    if (hasPrice(cost) && !this.economy.canAfford(cost.money))
      return { ...plan, ok: false, cost, stone, reason: STR.build.funds };
    return { ...plan, cost, stone };
  }
  /**
   * Dig a ramp and pay for it, as `dig` does; false, with nothing dug or paid, when `checkRamp`
   * refuses or every tile of it is dug already.
   */
  ramp(from: { x: number; y: number }, dir: Dir, rise: 1 | -1 = 1): boolean {
    const c = this.checkRamp(from, dir, rise);
    return c.ok && c.dig.length > 0 && this.carryOut(c);
  }
  /** Pay for a dig its check let through and write it, with the ground it raised and its stone. */
  private carryOut(c: DigPlan): boolean {
    const paid = c.cost.money ?? 0;
    if (paid > 0 && !this.economy.spend(paid)) return false;
    const { map } = this,
      digging = new Set(c.dig.map((t) => this.key(t.x, t.y)));
    const changes = c.raise.map((m): GroundChange => {
      const k = this.key(m.x, m.y),
        terrain = map.terrain[k] as Terrain,
        ridge = digging.has(k) && m.to > levelAt(map, m.x, m.y) && !stone(terrain);
      return {
        x: m.x,
        y: m.y,
        was: map.groundLevel?.[k] ?? NO_LEVEL,
        now: m.to,
        held: m.to === levelAt(map, m.x, m.y),
        terrainWas: terrain,
        terrainNow: ridge ? Terrain.Rock : terrain,
      };
    });
    this.log?.dig(c, changes, paid);
    this.sweeping(() => this.setDug(c, changes, true));
    if (c.stone > 0) this.stoneStore(c)?.add('stone', c.stone, false, true);
    sfx('build.place');
    return true;
  }
  /**
   * Back-fill a dug or cut tile with no track on it and refund the refund share of what it cost,
   * with each portal it takes: those on it, and the one that looks out at a cut. The ground stays
   * as the dig left it, and the stone stays in the stock. False, with nothing changed, for any
   * other tile.
   */
  fillDug(x: number, y: number): boolean {
    return this.sweeping(() => this.fillDugNow(x, y));
  }
  private fillDugNow(x: number, y: number): boolean {
    const back = this.fillRefund(x, y);
    if (back === null) return false;
    const { underground: under } = this,
      // a ramp goes whole, its own tiles with it; any other tile goes alone
      ramp = under.rampAt(x, y),
      tiles = ramp ? ramp.tiles : [{ x, y }];
    // read every tile before the first goes: a back-fill moves the store
    const filled = tiles.map((t): FilledTile => ({
      x: t.x,
      y: t.y,
      floor: under.floorAt(t.x, t.y),
      portals: under.portalsOf(t.x, t.y),
    }));
    const each = back / tiles.length;
    for (const tile of filled) {
      this.log?.fill(tile, -each);
      this.setFilled(tile, true);
    }
    // it comes back as it went: it was never earned
    this.economy.refund(back);
    sfx('build.remove');
    return true;
  }
  /**
   * What a back-fill of (x, y) gives back, in money; null where `fillDug` would do nothing. A ramp
   * tile gives back the whole ramp's, and is null while any tile of the ramp has track on it. A
   * room tile a ramp ends on is null while the ramp stands.
   */
  fillRefund(x: number, y: number): number | null {
    const { underground: under } = this;
    // a works that stands in the room keeps it: it comes down first
    if (
      (under.floorAt(x, y) === undefined && !under.isCut(x, y)) ||
      this.track.has(x, y) ||
      this.buildingAt(x, y)
    )
      return null;
    const ramp = under.rampAt(x, y);
    if (ramp && ramp.tiles.some((t) => this.track.has(t.x, t.y))) return null;
    // a room a ramp ends on stays while the ramp does: filling it would leave the ramp a stub
    if (under.rampsEndingAt(x, y).length) return null;
    const price = {
      money: (ramp ? ramp.tiles : [{ x, y }]).reduce(
        (sum, t) => sum + rules.drillCost + rules.portalCost * under.portalsOf(t.x, t.y).length,
        0,
      ),
    };
    return this.priced(price, rules.refundRate).money ?? 0;
  }
  /** Write a dig forward, or back as an undo does. */
  setDug(work: DigWork, changes: readonly GroundChange[], forward: boolean) {
    if (forward) this.underground.apply(work);
    else this.underground.unapply(work);
    if (changes.length) this.setGround(changes, forward);
  }
  /** Write a back-fill forward, or back as an undo does. */
  setFilled(t: FilledTile, forward: boolean) {
    const { underground: under } = this;
    if (forward) {
      under.fill(t.x, t.y);
      return;
    }
    if (t.floor === undefined) under.cut(t.x, t.y);
    else under.dig(t.x, t.y, t.floor);
    for (const p of t.portals) under.addPortal(p);
  }

  // ------------------------------------------------------------------ electrification
  checkSupply(x: number, y: number, kind: SupplyKind): PlacementCheck {
    if (!inBounds(this.map, x, y)) return { ok: false, cost: {}, reason: STR.build.offMap };
    if (!this.unlocked(x, y)) return { ok: false, cost: {}, reason: this.lockedReason(x, y) };
    const shut = this.shut(`supply:${kind}`);
    if (shut) return { ok: false, cost: {}, reason: shut };
    if (!this.track.has(x, y)) return { ok: false, cost: {}, reason: STR.build.needTrackHere };
    // the tube carries its pods: no wire is strung in it
    const piece = this.track.get(x, y)!;
    if (piece.cls === 'hyperloop' && piece.kind !== 'crossing')
      return { ok: false, cost: {}, reason: STR.build.tubeNoWire };
    // wire goes where the rail does: on a dug tile with the Drill on, else on the surface
    const inside = this.insideRefusal([{ x, y }]);
    if (inside) return { ok: false, cost: {}, reason: inside };
    if (this.catenary?.supplyAt(x, y) === kind)
      return { ok: false, cost: {}, reason: STR.build.sameSupply };
    return this.affordable(this.priced(SUPPLY_DEFS[kind].cost, 1), x, y);
  }
  placeSupply(x: number, y: number, kind: SupplyKind): boolean {
    if (!this.catenary) return false;
    const c = this.checkSupply(x, y, kind);
    if (!c.ok || !this.pay(c, x, y)) return false;
    const old = this.catenary.supplyAt(x, y);
    if (old) this.refund(SUPPLY_DEFS[old].cost, x, y);
    this.setSupplyLogged(x, y, kind);
    sfx('build.place');
    return true;
  }
  private setSupplyLogged(x: number, y: number, kind: SupplyKind) {
    this.log?.supply(x, y, kind);
    this.setSupply(x, y, kind);
  }
  removeSupply(x: number, y: number): boolean {
    const old = this.catenary?.supplyAt(x, y);
    if (!old || !this.catenary) return false;
    this.log?.supply(x, y, null);
    this.catenary.remove(x, y);
    this.refund(SUPPLY_DEFS[old].cost, x, y);
    this.onSupplyChanged?.(x, y);
    sfx('build.remove');
    return true;
  }
  /**
   * Place a works turned to `rot`, one of the four rotations (`BUILDING_ROTATIONS`). A works with
   * a crew gets its spur to the roads, free (`connectPlace`); a bridge platform has no door.
   */
  placeBuilding(x: number, y: number, defId: string, rot = 0): Building | null {
    return this.sweeping(() => this.placeBuildingNow(x, y, defId, rot));
  }
  private placeBuildingNow(x: number, y: number, defId: string, rot: number): Building | null {
    const turn = wrapRotation(rot);
    const c = this.checkBuilding(x, y, defId, turn);
    if (!c.ok || !this.pay(c, x, y)) return null;
    const old = this.weakerPlatform(x, y, defId);
    if (old) {
      this.refund(buildingDef(old.id).cost, x, y);
      sfx('build.place');
      return this.relayPlatform(old, defId);
    }
    const b = this.layBuilding(x, y, defId, turn, c.site ? startSite(1, c.cost) : undefined);
    if (c.site) this.log?.sited(c.cost);
    this.connectPlace(buildingPlace(b));
    sfx('build.place');
    return b;
  }
  /** Raise a works or a platform its check let through: no price, no sound. */
  private layBuilding(x: number, y: number, defId: string, rot: number, work?: Work): Building {
    const b: Building = { id: defId, x, y, acc: 0, rot, active: false, rate: 0 };
    if (work) b.work = work;
    // A platform beside a raised deck carries the bridge on at that height.
    if (buildingDef(defId).bridge) {
      const beside = DIRS.map((d) => this.deckAt(x + DIR_DX[d], y + DIR_DY[d]) ?? -1),
        deck = Math.max(...beside);
      if (deck >= 0) b.deck = Math.max(deck, levelAt(this.map, x, y));
    }
    this.log?.building(b, true);
    this.standBuilding(b);
    if (buildingDef(defId).bridge) this.builtUnder(x, y);
    this.onIndustryPlaced?.(x, y);
    return b;
  }
  buildingRefund(b: Building): Cost {
    return this.free
      ? {}
      : scaleCost(buildingDef(b.id).cost, rules.buildCostMul * rules.refundRate);
  }
  /** Take down the works that covers (x, y), whichever tile of its footprint that is: all of it goes. */
  removeBuilding(x: number, y: number): boolean {
    return this.sweeping(() => this.removeBuildingNow(x, y));
  }
  private removeBuildingNow(x: number, y: number): boolean {
    const b = this.buildingAt(x, y);
    // a platform goes only with nothing on it: its rail or its road comes off first
    if (!b || (buildingDef(b.id).bridge && (this.track.has(x, y) || this.roads.has(x, y))))
      return false;
    this.log?.building(b, false);
    const unbuilt = b.work && isSite(b.work) && b.work.to <= buildingLevel(b);
    this.dropSite(b.work, b.x, b.y);
    if (!unbuilt) this.refund(buildingDef(b.id).cost, b.x, b.y);
    this.dropBuilding(b);
    sfx('build.remove');
    return true;
  }

  // ------------------------------------------------------------------ roads
  /**
   * Whether a road may be laid on (x, y), and its price: on owned buildable land (not water, rock
   * or a mountain) with no road on it yet, off every station's footprint and works and off the
   * tile of decor that stands off the rails (a house, a tower), as a road meets a building only at
   * a street door, from the tile outside it (#408); a signal or a pole may share its tile. On track
   * it is a level crossing, which only a plain straight of a line with level crossings takes, the road
   * across it (`Roads.trackRefusal`). A bridge platform carries a road where it carries no rail,
   * on water as on land: one tile holds rail or road, never both, so a platform with rail on it
   * refuses the road (#493). Each tile costs `roadCost`, scaled by the build cost tuning, whatever
   * the ground.
   */
  checkRoad(x: number, y: number): PlacementCheck {
    const reason = this.roadRules(x, y);
    if (reason) return { ok: false, cost: {}, reason };
    return this.affordable(this.priced(roadCost(), 1), x, y);
  }
  /** `checkRoad`'s rules without the price, against `roads`: this builder's, or a copy. */
  private roadRules(x: number, y: number, roads = this.roads): string | null {
    if (!inBounds(this.map, x, y)) return STR.build.offMap;
    if (!this.unlocked(x, y)) return this.lockedReason(x, y);
    if (this.landmarks?.occupies(x, y)) return STR.build.landmark;
    if (roads.has(x, y)) return STR.build.roadHere;
    if (this.track.get(x, y)?.bore) return STR.build.boreRamp;
    const drilled = this.railsOnly(x, y);
    if (drilled) return drilled;
    const low = this.underDeck(x, y, LOWER_TOPS.road);
    if (low) return low;
    const deck = this.bridgeAt(x, y);
    const bad = unbuildable(terrainAt(this.map, x, y));
    // a platform stands on water or on land, never on rock or a mountain (`buildingRules`)
    if (bad && !deck) return bad;
    // a road goes under a straight that stands on piers, which the platform does not carry
    const overhead = this.track.get(x, y)?.kind === 'straight' && this.onPiersAt(x, y);
    if (deck && this.track.has(x, y) && !overhead) return STR.build.bridgeCarriesRail;
    if (deck?.deck !== undefined) return STR.build.raise.roadOnRaised;
    const dec = this.decorAt(x, y);
    if (
      this.stationAt(x, y) ||
      (this.buildingAt(x, y) && !deck) ||
      (dec && !decorDef(dec.id).onTrack)
    )
      return STR.build.roadOnBuilding;
    return roads.trackRefusal(x, y) ?? this.underRefusal(x, y, roads);
  }
  /**
   * Lay a road on (x, y) and pay for it; false, with nothing paid, when `checkRoad` refuses. A
   * street door near it with no road gets its spur, free (`connectNear`).
   */
  placeRoad(x: number, y: number): boolean {
    return this.placeRoads([{ x, y }], { x, y }).length === 1;
  }
  /**
   * Lay a stroke of road (#328), its tiles in order, the whole stroke paid by one store: the one
   * that pays it from `from`, the stroke's first tile (`affordable`). Each tile is judged by
   * `checkRoad`'s rules with the tiles before it laid, and laid while that store still pays for
   * the stroke so far with it; a tile refused is left out and costs nothing. Each tile laid gets
   * the spurs it brings (`connectNear`). Returns the tiles laid.
   */
  placeRoads(tiles: readonly { x: number; y: number }[], from: { x: number; y: number }) {
    const laid: { x: number; y: number }[] = [];
    let cost: Cost = {};
    for (const t of tiles) {
      if (this.roadRules(t.x, t.y)) continue;
      const more: Cost = { ...cost };
      for (const [k, v] of Object.entries(this.priced(roadCost(), 1))) more[k] = (more[k] ?? 0) + v;
      if (!this.affordable(more, from.x, from.y).ok) continue;
      cost = more;
      this.sweeping(() => this.layRoad(t.x, t.y));
      this.connectNear(t.x, t.y);
      sfx('build.place');
      laid.push(t);
    }
    // nothing was paid while laying, so the store that took the last tile pays the whole
    if (laid.length) this.pay(this.affordable(cost, from.x, from.y), from.x, from.y);
    return laid;
  }
  /** What `removeRoad` gives back: the refund share of a road's cost, each part rounded down. */
  roadRefund(): Cost {
    const out: Cost = {};
    if (this.free) return out;
    for (const [k, v] of Object.entries(roadCost())) out[k] = Math.floor(v * rules.refundRate);
    return out;
  }
  /**
   * Take the road off (x, y) for its refund; the track of a level crossing stays. A spur is a road
   * like any other: it comes up the same way, for the same refund.
   */
  removeRoad(x: number, y: number): boolean {
    return this.sweeping(() => this.removeRoadNow(x, y));
  }
  private removeRoadNow(x: number, y: number): boolean {
    if (!this.roads.has(x, y)) return false;
    this.log?.road(x, y, false);
    this.roads.remove(x, y);
    this.refund(roadCost(), x, y);
    this.onRoadChanged?.(x, y);
    sfx('build.remove');
    return true;
  }

  // ------------------------------------------------------------------ doors and spurs (#408)
  /**
   * Every place built that has doors (`hasDoors`), where it stands: each station, works with a
   * crew, house and service stop, in that order. One closed for its upgrade keeps its doors.
   */
  doorPlaces(): PlaceAt[] {
    const out: PlaceAt[] = this.stations.map(stationPlace);
    for (const b of this.buildings.values()) out.push(buildingPlace(b));
    for (const d of this.decor.values()) out.push(decorPlace(d));
    return out.filter((p) => hasDoors(p.def));
  }
  /** The street doors of every place built (`doorPlaces`), in that order. */
  streetDoors(): Door[] {
    return this.doorPlaces().flatMap(streetDoors);
  }
  /**
   * What the road on (x, y) joins (`roadLinks`): the roads beside it, and the street doors of the
   * places built that face it. A caller asking about many tiles reads `streetDoors` once.
   */
  roadLinks(x: number, y: number, doors: readonly Door[] = this.streetDoors()): RoadLinks {
    return roadLinks(this.roads, doors, x, y);
  }
  /** A road stands on the reach tile of one of the place's street doors (`roadServes`). */
  roadServes(place: PlaceAt): boolean {
    return roadServes(this.roads, place);
  }
  /**
   * A place was placed: each of its street doors gets its spur (`laySpur`) where a road of the
   * network is near enough, and no road tile otherwise; a road laid near the door later brings it
   * its spur (`connectNear`). Nothing for what has no door. A place is turned by placing it anew:
   * it gets the spur of its door where it faces now, and the spur it had stays, a road like any
   * other.
   */
  private connectPlace(p: PlaceAt) {
    if (!hasDoors(p.def)) return;
    const site = this.spurSite();
    for (const d of streetDoors(p)) this.laySpur(d, site);
  }
  /**
   * A road was laid on (x, y): each street door with no road on its reach tile within SPUR_REACH
   * tiles of it (|dx| + |dy|) gets its spur, when a road is near enough: a door of a place from
   * before spurs, or one whose reach tile took no road when it was placed.
   */
  private connectNear(x: number, y: number) {
    const near = this.streetDoors().filter(
      (d) =>
        Math.abs(d.reach.x - x) + Math.abs(d.reach.y - y) <= SPUR_REACH &&
        !this.roads.has(d.reach.x, d.reach.y),
    );
    if (!near.length) return;
    const site = this.spurSite();
    for (const d of near) this.laySpur(d, site);
  }
  /**
   * What every spur laid now is judged against. `platforms`: the keys of the tiles a spur keeps
   * off, every station's platform (`platformTiles`, its gate tiles that hold track) and every
   * depot's gates, track or none, where its gate track goes. `reaches`: the keys of every street
   * door's reach tile.
   */
  private spurSite(): { platforms: Set<number>; reaches: Set<number> } {
    const platforms = new Set<number>();
    for (const s of this.stations)
      for (const g of s.def.depot ? s.gateTiles() : this.platformTiles(s))
        platforms.add(this.key(g.x, g.y));
    const reaches = new Set(this.streetDoors().map((d) => this.key(d.reach.x, d.reach.y)));
    return { platforms, reaches };
  }
  /**
   * Whether the road on a tile belongs to the road network a spur joins: its road runs on, tile to
   * side-sharing tile, to a tile that is no street door's reach (`reaches`). A door's reach tile
   * laid alone, or a few side by side, is no network: two places near each other are not joined
   * by roads the player never laid. Worked out once for each run of road asked about.
   */
  private network(reaches: Set<number>): (x: number, y: number) => boolean {
    const known = new Map<number, boolean>();
    return (x, y) => {
      if (!this.roads.has(x, y)) return false;
      const start = this.key(x, y);
      const seen = known.get(start);
      if (seen !== undefined) return seen;
      const run = [start];
      const inRun = new Set(run);
      let joins = false;
      for (let i = 0; i < run.length; i++) {
        const k = run[i];
        if (!reaches.has(k)) joins = true;
        const kx = k % this.map.w;
        const ky = Math.floor(k / this.map.w);
        for (const d of DIRS) {
          const nx = kx + DIR_DX[d];
          const ny = ky + DIR_DY[d];
          const nk = this.key(nx, ny);
          if (this.roads.has(nx, ny) && !inRun.has(nk)) {
            inRun.add(nk);
            run.push(nk);
          }
        }
      }
      for (const k of run) known.set(k, joins);
      return joins;
    };
  }
  /**
   * Lay the road from a street door to the road network, free (D2, the author on 2026-10-14): the
   * spur `findSpur` finds from the door's reach tile to the nearest road of the network
   * (`network`), the fewest tiles that keep every rule below, at most SPUR_REACH of them. Every
   * tile of it is one a road could be laid on (`checkRoad`'s rules, judged tile by tile as if the
   * tiles before it stood, the stock aside), on land the player owns even where the builder lifts
   * the lock, off every station's platform and depot's gates (`spurSite`), which a road to a
   * door never touches (#406 D1), and off every bridge platform, which carries a road only where
   * the player lays one (#493). With no road that near, or none a spur keeping to those rules
   * reaches, nothing is laid: a lone road tile at a door would be one the player can neither see
   * nor remove until roads are drawn (#329) and can be removed (#409). Nothing either when the
   * reach tile holds a road already or can take none. Each tile laid is told (`onRoadChanged`);
   * nothing is paid. The tiles laid, the reach tile first.
   */
  private laySpur(
    door: Door,
    site: { platforms: Set<number>; reaches: Set<number> },
  ): { x: number; y: number }[] {
    const open = (x: number, y: number, roads = this.roads) =>
      !this.roadRules(x, y, roads) &&
      !this.bridgeAt(x, y) &&
      this.regions.isTileUnlocked(x, y) &&
      !site.platforms.has(this.key(x, y));
    const { reach } = door;
    if (!open(reach.x, reach.y)) return [];
    let tiles = findSpur(this.roads, reach, open, this.network(site.reaches));
    if (tiles) {
      // judged whole once more, by `checkRoad`'s rules: `findSpur` already keeps every tile off
      // the rails of the spur's own crossings, the one rule a tile of it could break for another
      const tried = this.roads.copy();
      for (const t of tiles) {
        if (!open(t.x, t.y, tried)) {
          tiles = null;
          break;
        }
        tried.add(t.x, t.y);
      }
    }
    if (!tiles) return [];
    this.sweeping(() => {
      for (const t of tiles!) {
        this.log?.road(t.x, t.y, true, true);
        this.roads.add(t.x, t.y);
        this.onRoadChanged?.(t.x, t.y);
      }
    });
    return tiles;
  }

  // ------------------------------------------------------------------ undo and redo
  // What a step does to the world, piece by piece (src/sim/buildLog.ts): no rule is asked and
  // nothing is paid, as the step has checked it and moves the goods itself, and every change is
  // told the way placing and removing tell it, so all that is derived from the world follows.

  /** Lay `piece` with its anchor at (x, y), over what stands there; null lifts what stands there. */
  setTrack(x: number, y: number, piece: PieceSpec | null) {
    const tiles = piece
      ? this.track.place(x, y, piece.kind, piece.rot, piece.cls, piece.cls2, piece.form ?? 'turn')
      : this.track.removeAt(x, y);
    // a piece that comes back as it stood comes back as worn as it was
    if (piece?.health !== undefined) this.wear.setHealth(x, y, piece.health);
    if (piece?.salvage !== undefined) this.track.get(x, y)!.wear.salvage = piece.salvage;
    if (piece?.eased) this.track.ease(x, y);
    this.trackChanged(tiles);
  }
  setSupply(x: number, y: number, kind: SupplyKind | null) {
    if (kind) this.catenary?.set(x, y, kind);
    else this.catenary?.remove(x, y);
    this.onSupplyChanged?.(x, y);
  }
  /** The bridge of the platform on (x, y) stands one height higher, with what follows from it. */
  private liftSpan(x: number, y: number) {
    const span = connectedPlatforms(this, this.platformAt(x, y)!),
      deck = spanLevel(this, span) + 1;
    for (const p of span) {
      this.log?.deck(p);
      this.setDeck(p, deck);
      this.builtUnder(p.x, p.y);
    }
  }
  /** A copy of this world with the bridge on (x, y) raised, as `raiseSpan` would leave it. */
  previewRaised(x: number, y: number): Builder {
    const after = this.probe();
    // platforms of its own: raising one of the copy's must not touch this world's
    for (const [k, w] of after.buildings) after.buildings.set(k, { ...w });
    after.liftSpan(x, y);
    return after;
  }
  /** One tile of road goes down, with all that follows from it for what passes over. */
  private layRoad(x: number, y: number) {
    this.log?.road(x, y, true);
    this.roads.add(x, y);
    this.onRoadChanged?.(x, y);
    this.builtUnder(x, y);
  }
  /**
   * A copy of this world with these roads and platforms in hand built, as building them would leave
   * it: what a ghost shows of the lines that would rise over them is read from it.
   */
  previewBuiltUnder(
    roads: readonly { x: number; y: number }[],
    platforms: readonly { x: number; y: number; defId: string }[] = [],
  ): Builder {
    const after = this.probe(this.roads.copy());
    for (const p of platforms)
      if (!after.buildingAt(p.x, p.y)) after.layBuilding(p.x, p.y, p.defId, 0);
    for (const t of roads) after.layRoad(t.x, t.y);
    return after;
  }
  /**
   * The player has built under the guideway on (x, y): a hump it rises by there takes the ramps of
   * a bridge where there is room (`planOverpasses`). One no such building touched keeps its own, as
   * an older save has it. Where the longer ramps would bring a lifted line down, the mark is left
   * off.
   */
  private builtUnder(x: number, y: number) {
    const p = this.track.get(x, y);
    const lifts = (c: TrackClass | undefined) => c === 'maglev' || c === 'hyperloop';
    if (!p || p.eased || p.bore || p.unit || !(lifts(p.cls) || lifts(p.cls2))) return;
    const { health, salvage } = p.wear,
      was = {
        kind: p.kind,
        rot: p.rot,
        cls: p.cls,
        cls2: p.cls2,
        form: p.form,
        health,
        ...(salvage !== undefined && { salvage }),
      },
      // where the longer ramps would run into a wire the line would stay down (`clearOfWires`)
      before = this.overpasses().raised;
    this.track.ease(x, y);
    const after = this.overpasses().raised,
      fits = [...before].every((k) => after.has(k));
    this.track.ease(x, y, false);
    if (!fits) return;
    this.log?.track(x, y, { ...was, eased: true }, undefined, true);
    this.track.ease(x, y);
    this.trackChanged([{ x, y }]);
  }
  setRoad(x: number, y: number, laid: boolean) {
    if (laid) this.roads.add(x, y);
    else this.roads.remove(x, y);
    this.onRoadChanged?.(x, y);
  }
  /** A station back in the place it had in the list; `warn`: it says so if it has no platform. */
  standStation(s: Station, index: number, warn: boolean) {
    this.stations.splice(index, 0, s);
    this.refreshStationBoosts();
    this.stationChanged(s, false);
    if (warn) this.onStationOrphaned?.(s, this.isOrphaned(s));
  }
  dropStation(s: Station) {
    this.stations.splice(this.stations.indexOf(s), 1);
    s.work = null;
    this.stationChanged(s, true);
  }
  standDecor(d: Decor) {
    this.builtStamp++;
    this.decor.set(this.key(d.x, d.y), d);
    this.onDecorChanged?.(d, false);
    this.refreshStationBoosts();
  }
  dropDecor(d: Decor) {
    this.builtStamp++;
    this.decor.delete(this.key(d.x, d.y));
    this.onDecorChanged?.(d, true);
    this.refreshStationBoosts();
  }
  standBuilding(b: Building) {
    this.buildings.set(this.key(b.x, b.y), b);
    this.buildingChanged(b, false);
  }
  dropBuilding(b: Building) {
    this.buildings.delete(this.key(b.x, b.y));
    // removed during its upgrade, it is gone for good: no level rises later
    delete b.work;
    this.buildingChanged(b, true);
  }
  setStationLevel(s: Station, level: number, work: Work | null) {
    s.level = level;
    s.work = work;
    this.stationChanged(s, false);
  }
  setWorksLevel(b: Building, level: number | undefined, work: Work | undefined) {
    b.level = level;
    if (work) b.work = work;
    else delete b.work;
    this.worksLevelChanged(b);
  }

  // ------------------------------------------------------------------ lines below
  // A stretch below (src/world/below.ts) is built, removed, undone and saved whole.

  /** The stretch that covers the column of (x, y), on either level of it. */
  boreAt(x: number, y: number): Bore | undefined {
    const row = surfaceY(y),
      here = this.bores.filter((b) =>
        boreColumns(b).some((tiles) => tiles.some((t) => t.x === x && t.y === row)),
      );
    // off the ground the level tells them apart; on it, the one whose ramp stands there
    if (isOff(y)) return here.find((b) => levelOfStretch(b) === levelOf(y));
    return (
      here.find((b) =>
        b.path.some(
          ([px, py], i) => px === x && py === row && onRampOf(i, b.path.length, rampOf(b)),
        ),
      ) ?? here[0]
    );
  }
  /**
   * Can the stretch `path` of line `cls` be built: a ramp of straight pieces down (`rampLength`),
   * at least one piece below, turning as its line's curves do, and a ramp up? Its ramps take free,
   * level, dry ground; the line below passes under anything but the Drill's work and another line
   * below.
   */
  checkBore(
    path: readonly BorePiece[],
    cls: TrackClass,
    way: 'over' | 'under' = 'under',
  ): BoreCheck {
    const wet = path.map(() => false);
    const no = (reason: string, at?: { x: number; y: number }): BoreCheck => ({
      ok: false,
      cost: {},
      reason,
      wet,
      at,
    });
    if (cls === 'narrow' && !rules.narrowUnlocked) return no(STR.build.narrowLocked);
    const shut = this.shut(trackKey({ cls }));
    if (shut) return no(shut);
    if (way === 'over') return this.checkBridge(path, cls);
    const n = path.length,
      ramp = rampLength(cls);
    if (n < ramp * 2 + 1) return no(STR.build.boreShort(ramp * 2 + 1 - n));
    const bore: Bore = {
      cls,
      way: 'under',
      path: path.map((p): BorePiece => [...p]),
      wet,
      ramp,
    };
    const columns = boreColumns(bore);
    const probe = this.boreProbe(bore, columns);
    if (!probe) return no(STR.build.boreShape);
    let total: Cost = {};
    for (let i = 0; i < n; i++) {
      const onRamp = onRampOf(i, n, ramp),
        kind = path[i][3];
      for (const t of columns[i]) {
        const why = onRamp
          ? (this.rampRefusal(t.x, t.y) ?? this.underDeck(t.x, t.y, [cls]))
          : this.belowRefusal(t.x, t.y);
        if (why) return no(why, { x: t.x, y: t.y });
        if (this.wetAt(t.x, t.y)) wet[i] = true;
      }
      const mul =
        (wet[i] ? BORE_PRICE.water : BORE_PRICE.ground) *
        (onRamp ? this.terrainMul(path[i][0], path[i][1], { cls }) : 1);
      total = addCost(total, pieceCost(kind, cls), mul);
    }
    // a ramp runs on one level
    for (const from of [0, n - ramp]) {
      const levels = path.slice(from, from + ramp).map(([x, y]) => levelAt(this.map, x, y));
      if (new Set(levels).size > 1) return no(STR.build.boreRampLevel);
    }
    const end = this.boreEndRefusal(bore, probe);
    if (end) return no(end);
    const c = this.affordable(this.priced(total, 1), path[0][0], path[0][1]);
    return { ...c, wet };
  }
  /** The stretch alone on a graph of its own, or null where it is no one line from end to end. */
  private boreProbe(bore: Bore, columns: { x: number; y: number }[][]): TrackGraph | null {
    const { path, cls } = bore,
      n = path.length,
      ramp = rampOf(bore);
    const flat = columns.flat();
    if (flat.some((t) => !inBounds(this.map, t.x, t.y))) return null;
    if (new Set(flat.map((t) => this.key(t.x, t.y))).size !== flat.length) return null;
    for (let i = 0; i < n; i++) {
      const kind = path[i][3];
      if (kind === 'curve' && !onRampOf(i, n, ramp) && LINES[cls].curves) continue;
      if (kind !== 'straight') return null;
    }
    // the ramps: straights in one row, turned along it
    for (const from of [0, n - ramp]) {
      const [x, y] = path[from],
        dx = path[from + 1][0] - x,
        dy = path[from + 1][1] - y;
      if (Math.abs(dx) + Math.abs(dy) !== 1) return null;
      for (let i = 0; i < ramp; i++) {
        const p = path[from + i];
        if (p[0] !== x + dx * i || p[1] !== y + dy * i || p[2] % 2 !== (dx ? 1 : 0)) return null;
      }
    }
    const track = new TrackGraph(this.map.w, this.map.h);
    track.layBore(bore);
    // one walk from end to end goes through every piece
    let [x, y] = path[0];
    let entry = opposite(
      DIRS.find((d) => x + DIR_DX[d] === path[1][0] && y + DIR_DY[d] === path[1][1])!,
    );
    const seen = new Set<number>();
    for (let steps = 0; steps <= flat.length; steps++) {
      const a = track.anchorOf(x, y);
      seen.add(a.y * track.w + a.x);
      const [out] = track.exits(x, y, entry);
      if (out === undefined || !track.connected(x, y, out)) break;
      ({ x, y } = track.next(x, y, out));
      entry = opposite(out);
    }
    const [lx, ly] = path[n - 1];
    return seen.size === n && x === lx && y === ly ? track : null;
  }
  // ------------------------------------------------------------------ bridges

  /** The level a bridge's deck stands at: its ramps' feet and its rise. */
  deckLevel(bore: Bore): number {
    return levelAt(this.map, bore.path[0][0], bore.path[0][1]) + (bore.rise ?? STANDARD_RISE);
  }
  /** The bridges whose deck runs over the column of (x, y), of any height. */
  decksOver(x: number, y: number): { bore: Bore; level: number; tier: number }[] {
    const out: { bore: Bore; level: number; tier: number }[] = [];
    if (!this.track.tiered) return out;
    for (const tier of [1, 2])
      if (this.track.has(x, y + ABOVE * tier)) {
        const bore = this.bores.find(
          (b) =>
            b.way === 'over' &&
            (b.tier ?? 1) === tier &&
            boreColumns(b).some(
              (tiles, i) =>
                !onRampOf(i, b.path.length, rampOf(b)) && tiles.some((t) => t.x === x && t.y === y),
            ),
        );
        if (bore) out.push({ bore, level: this.deckLevel(bore), tier });
      }
    return out;
  }
  /** Why something `top` tiles high may not stand on (x, y) for the bridges over it, or null. */
  underDeck(x: number, y: number, what: number | readonly Lower[]): string | null {
    const base = levelAt(this.map, x, y);
    const top = (over: TrackClass) =>
      typeof what === 'number' ? what : Math.max(...what.map((l) => topUnderDeck(over, l)));
    return this.decksOver(x, y).some((d) => !fitsUnder(d.bore.cls, d.level, top(d.bore.cls), base))
      ? STR.build.underBridge
      : null;
  }
  /**
   * Can the bridge `path` of line `cls` be built? It goes over everything in its way at the least
   * height that clears, its ramps as long as that height asks (`rampLength`): free, level, dry
   * ground for the ramps, both feet on one level. Refused with the true reason, and where ramps
   * lack room with the number of tiles missing.
   */
  private checkBridge(path: readonly BorePiece[], cls: TrackClass): BoreCheck {
    const wet = path.map(() => false),
      n = path.length;
    const no = (reason: string, at?: { x: number; y: number }): BoreCheck => ({
      ok: false,
      cost: {},
      reason,
      wet,
      at,
    });
    if (!n) return no(STR.build.boreShape);
    const [first, last] = [path[0], path[n - 1]];
    if ([first, last].some(([x, y]) => !inBounds(this.map, x, y))) return no(STR.build.offMap);
    const foot = levelAt(this.map, first[0], first[1]);
    if (levelAt(this.map, last[0], last[1]) !== foot) return no(STR.build.boreEnds);
    // what made the bridge go higher, which the refusal for want of room points at
    let under: { x: number; y: number } | undefined;
    for (let rise = minRise(cls); rise <= MAX_RISE; rise++) {
      const ramp = rampLength(cls, rise);
      if (n < ramp * 2 + 1) return no(STR.build.bridgeShort(ramp * 2 + 1 - n), under);
      const bore: Bore = {
        cls,
        way: 'over',
        path: path.map((p): BorePiece => [...p]),
        wet,
        ramp,
        rise,
      };
      const columns = boreColumns(bore);
      if (!this.boreProbe(bore, columns)) return no(STR.build.boreShape);
      let tier: 1 | 2 = 1,
        low = false,
        blocker: { x: number; y: number } | undefined;
      for (let i = 0; i < n; i++)
        for (const t of columns[i]) {
          if (onRampOf(i, n, ramp)) {
            const why =
              this.rampRefusal(t.x, t.y) ??
              (this.decksOver(t.x, t.y).length ? STR.build.underBridge : null) ??
              (levelAt(this.map, t.x, t.y) === foot ? null : STR.build.boreRampLevel);
            // the tiles the way would have to set off earlier for its ramp to clear this one
            const missing = i < ramp ? ramp - i : ramp - (n - 1 - i);
            if (why) return no(STR.build.boreRampNeeds(why, missing), t);
            continue;
          }
          const found = this.deckObstacle(t.x, t.y, cls);
          if (typeof found === 'string') return no(found, t);
          if (this.wetAt(t.x, t.y)) wet[i] = true;
          if (found.tier) tier = 2;
          // what no rise clears is named at once, at its own tile
          const never = found.tops.find((o) => !fitsUnder(cls, foot + MAX_RISE, o.top, o.base));
          if (never) {
            let need = MAX_RISE + 1;
            while (need < 4 * MAX_RISE && !fitsUnder(cls, foot + need, never.top, never.base))
              need++;
            return no(never.why ?? STR.build.levelsNeeded(need, MAX_RISE), t);
          }
          if (found.tops.some((o) => !fitsUnder(cls, foot + rise, o.top, o.base))) {
            low = true;
            blocker ??= { x: t.x, y: t.y };
          }
        }
      if (low) {
        under = blocker;
        continue;
      }
      const end = this.boreEndRefusal(bore, this.boreProbe(bore, columns)!);
      if (end) return no(end);
      const wires = this.wiresRefusal(
        this.track,
        this.overpasses(),
        powerLinksOf(this.decor.values(), this.buildings.values()),
        columns
          .filter((_, i) => !onRampOf(i, n, ramp))
          .flat()
          .map((t) => ({ ...t, cls, level: foot + rise })),
      );
      if (wires) return no(wires);
      let total: Cost = {};
      for (let i = 0; i < n; i++) {
        const mul =
          BORE_PRICE.ground *
          (onRampOf(i, n, ramp) ? this.terrainMul(path[i][0], path[i][1], { cls }) : 1);
        total = addCost(total, pieceCost(path[i][3], cls), mul);
      }
      const c = this.affordable(this.priced(total, 1), first[0], first[1]);
      return { ...c, wet, rise, tier };
    }
    return no(STR.build.tooHigh, under);
  }
  /**
   * What a bridge's deck over (x, y) has to clear, each thing as its top and the level it stands
   * on, and whether a bridge runs there already; or why none may pass over the tile at all.
   */
  private deckObstacle(
    x: number,
    y: number,
    cls: TrackClass,
  ): { tops: DeckTop[]; tier: boolean } | string {
    if (!this.free && !this.regions.isTileUnlocked(x, y)) return STR.build.locked;
    if (this.landmarks?.occupies(x, y)) return STR.build.landmark;
    if (this.stationAt(x, y) || this.stationForTrackTile(x, y)) return STR.build.bridgeStation;
    if (this.underground.isCut(x, y)) return STR.build.bridgeCutting;
    const ground = levelAt(this.map, x, y),
      tops: DeckTop[] = [{ top: 0, base: ground }];
    const piece = this.track.get(x, y);
    if (piece) {
      const top = Math.max(
        topUnderDeck(cls, piece.cls),
        topUnderDeck(cls, piece.cls2 ?? piece.cls),
      );
      let base = this.deckAt(x, y) ?? this.overpasses().decks.get(this.key(x, y)) ?? ground;
      // over another bridge's ramp: as high as that bridge
      const bridge = piece.bore && this.boreAt(x, y);
      const under = bridge && bridge.way === 'over' ? bridge : undefined;
      if (under) base = this.deckLevel(under);
      tops.push({
        top,
        base,
        why: under && (under.tier ?? 1) > 1 ? STR.build.boreThird : undefined,
      });
    }
    if (this.roads.has(x, y))
      tops.push({ top: LOWER_TOPS.road, base: this.deckAt(x, y) ?? ground });
    const decor = this.decorAt(x, y);
    if (decor) {
      const def = decorDef(decor.id);
      // no mast stands under a line that passes overhead: one with no wire on it goes, as a tree
      if (def.power || def.highVoltage) {
        if (def.highVoltage || this.wiredPoles().has(this.key(x, y))) return STR.build.poleBridge;
      } else {
        // a house with a storey under way is measured as it will stand
        const level = this.houseWorks?.level(x, y),
          to = this.houseWorks?.at(x, y)?.to;
        tops.push({
          top: structureTop(decor.id, to === undefined ? level : Math.max(to, level ?? 1)),
          base: ground,
          why: STR.build.tooTall(def.name),
        });
      }
    }
    const works = this.buildingAt(x, y);
    if (works && !buildingDef(works.id).bridge)
      tops.push({
        top: structureTop(works.id),
        base: ground,
        why: STR.build.tooTall(buildingDef(works.id).name),
      });
    const decks = this.decksOver(x, y);
    if (decks.some((d) => d.tier > 1)) return STR.build.boreThird;
    for (const d of decks) tops.push({ top: topUnderDeck(cls, d.bore.cls), base: d.level });
    return { tops, tier: decks.length > 0 };
  }

  /** Why no ramp may stand on (x, y), or null: it takes free, level, dry ground. */
  private rampRefusal(x: number, y: number): string | null {
    if (!this.unlocked(x, y)) return this.lockedReason(x, y);
    // the line itself passes under all of these: only its ramp cannot
    const inWay = STR.build.boreRampInWay;
    if (this.landmarks?.occupies(x, y)) return inWay(STR.build.landmark);
    const t = terrainAt(this.map, x, y);
    if (t === Terrain.Ice) return STR.build.nothingOn.ice;
    if (stone(t)) return STR.build.boreRampRock;
    if (this.wetAt(x, y)) return STR.build.boreRampWater;
    const drilled = this.railsOnly(x, y);
    if (drilled) return drilled;
    const p = this.track.get(x, y);
    if (p?.bore) return inWay(STR.build.rampThere);
    if (this.track.has(x, y + BELOW)) return inWay(STR.build.boreHere);
    if (this.stationAt(x, y) || this.stationForTrackTile(x, y))
      return inWay(STR.build.stationThere);
    if (p) return inWay(STR.build.trackInWay);
    if (this.roads.has(x, y)) return inWay(STR.build.roadInWay);
    if (this.decorAt(x, y) || this.buildingAt(x, y) || this.catenary?.supplyAt(x, y))
      return inWay(STR.build.occupied);
    if (this.groundCheck && !this.groundCheck(x, y, 'level')) return STR.build.boreRampLevel;
    return null;
  }
  /** Why the line below may not run under (x, y), or null. */
  private belowRefusal(x: number, y: number): string | null {
    // the sea may lie over it, unlike anything built on the surface
    if (!this.free && !this.regions.isTileUnlocked(x, y)) return STR.build.locked;
    const drilled = this.drilled(x, y);
    if (drilled) return drilled;
    if (this.track.has(x, y + BELOW)) return STR.build.boreCross;
    if (this.track.get(x, y)?.bore) return STR.build.rampThere;
    return null;
  }
  private wetAt(x: number, y: number) {
    return terrainAt(this.map, x, y) === Terrain.Water || !!this.underSea?.(x, y);
  }
  /** What an end of the stretch would do to the surface line it meets, or to one that rises. */
  private boreEndRefusal(bore: Bore, probe: TrackGraph): string | null {
    const { path, cls } = bore,
      n = path.length;
    for (const [at, inner] of [
      [0, 1],
      [n - 1, n - 2],
    ]) {
      const [x, y] = path[at];
      const out = DIRS.find(
        (d) => x - DIR_DX[d] === path[inner][0] && y - DIR_DY[d] === path[inner][1],
      )!;
      const nx = x + DIR_DX[out],
        ny = y + DIR_DY[out],
        q = this.track.get(nx, ny),
        back = opposite(out);
      if (!q || q.mouth === back || !this.track.opensTo(nx, ny, back)) continue;
      if (!classesJoin(cls, portClass(q, back))) return STR.build.gaugeBreak;
      if (this.groundCheck && this.cliffAt({ x, y }, nx, ny)) return STR.build.tooSteep;
    }
    const ramps = boreColumns(bore)
      .filter((_, i) => onRampOf(i, n, rampOf(bore)))
      .flat();
    if (this.onRamp(ramps, probe)) return STR.build.onRamp;
    const after = new TrackGraph(this.map.w, this.map.h);
    after.copyFrom(this.track);
    after.layBore(bore);
    const plan = planOverpasses(this.map, after, this.overpassGround(after));
    for (const k of this.overpasses().decks.keys())
      if (!plan.decks.has(k)) return STR.build.intoRamp;
    // the tube's ramp comes up to the tube's own height: wires have to clear it
    return this.wiresRefusal(
      after,
      plan,
      powerLinksOf(this.decor.values(), this.buildings.values()),
    );
  }
  /** Build a stretch below and pay for it; false, with nothing done, when `checkBore` refuses. */
  placeBore(path: readonly BorePiece[], cls: TrackClass, way: 'over' | 'under' = 'under'): boolean {
    return this.sweeping(() => this.placeBoreNow(path, cls, way));
  }
  private placeBoreNow(
    path: readonly BorePiece[],
    cls: TrackClass,
    way: 'over' | 'under',
  ): boolean {
    const c = this.checkBore(path, cls, way);
    if (!c.ok || !this.pay(c, path[0][0], path[0][1])) return false;
    const bore: Bore = {
      cls,
      way,
      path: path.map((p): BorePiece => [...p]),
      wet: c.wet,
      ramp: rampLength(cls, c.rise),
      ...(way === 'over' && { rise: c.rise, tier: c.tier }),
    };
    this.log?.bore(bore, true);
    this.standBore(bore);
    sfx('build.place');
    return true;
  }
  /** Why the stretch cannot be taken up now, or null. */
  boreHeld(bore: Bore): string | null {
    const held = this.stretchTiles(bore).some((t) => this.busy?.(t.x, t.y));
    return held ? STR.build.boreTrain : null;
  }
  /**
   * Take up the whole stretch over or under (x, y), for the share of what was paid for it that
   * track gives back. Refused while a train is in it.
   */
  removeBore(x: number, y: number): boolean {
    const bore = this.boreAt(x, y);
    if (!bore || this.boreHeld(bore)) return false;
    const back = this.boreRefund(bore);
    this.clearRailside(this.stretchTiles(bore).filter((t) => !isOff(t.y)));
    this.log?.bore(bore, false);
    this.dropBore(bore);
    const [px, py] = bore.path[0];
    this.intakeAt(px, py)?.refund(back, 1, true);
    sfx('build.remove');
    return true;
  }
  /** Every tile a stretch stands on, on the level it stands on there. */
  stretchTiles(bore: Bore): { x: number; y: number }[] {
    const n = bore.path.length,
      off = offsetOf(levelOfStretch(bore));
    return boreColumns(bore).flatMap((tiles, i) =>
      onRampOf(i, n, rampOf(bore)) ? tiles : tiles.map((t) => ({ x: t.x, y: t.y + off })),
    );
  }
  /**
   * What taking up the whole stretch gives back: of each piece's list price, twice it or three
   * times under water, the share a piece of track gives back, and never more than was paid.
   */
  boreRefund(bore: Bore): Cost {
    if (this.free) return {};
    const n = bore.path.length,
      off = offsetOf(levelOfStretch(bore)),
      most = Math.min(1, rules.buildCostMul);
    let back: Cost = {};
    bore.path.forEach(([x, y, , kind], i) => {
      const piece = this.track.get(x, onRampOf(i, n, rampOf(bore)) ? y : y + off);
      if (!piece) return;
      const factor = bore.wet[i] && bore.way === 'under' ? BORE_PRICE.water : BORE_PRICE.ground;
      back = addCost(
        back,
        pieceCost(kind, bore.cls),
        factor * Math.min(this.trackRefundRate(piece), most),
      );
    });
    return Object.fromEntries(Object.entries(back).map(([k, v]) => [k, Math.floor(v + 1e-9)]));
  }
  /** The health of each piece of a standing stretch, or nothing where all are whole. */
  private healthOf(bore: Bore): number[] | undefined {
    const n = bore.path.length,
      off = offsetOf(levelOfStretch(bore)),
      health = bore.path.map(([x, y], i) => {
        const p = this.track.get(x, onRampOf(i, n, rampOf(bore)) ? y : y + off);
        return Math.round((p?.wear.health ?? 1) * 1e4) / 1e4;
      });
    return health.some((h) => h < 1) ? health : undefined;
  }
  /**
   * The tile a tile's wire and current are asked of: itself on the ground. Off it, the ramp's tile
   * at a mouth of the stretch, the wired one if only one is: the supply goes along a stretch as
   * along track.
   */
  feedTile(x: number, y: number): { x: number; y: number } {
    const piece = isOff(y) ? this.track.get(x, y) : undefined;
    if (!piece?.bore) return { x, y };
    const row = surfaceY(y),
      level = levelOf(y),
      bore = this.bores.find(
        (b) =>
          levelOfStretch(b) === level &&
          boreColumns(b).some(
            (tiles, i) =>
              !onRampOf(i, b.path.length, rampOf(b)) && tiles.some((t) => t.x === x && t.y === row),
          ),
      );
    if (!bore) return { x, y };
    const mouths = [rampOf(bore) - 1, bore.path.length - rampOf(bore)].map((i) => ({
      x: bore.path[i][0],
      y: bore.path[i][1],
    }));
    return mouths.find((m) => this.catenary?.supplyAt(m.x, m.y)) ?? mouths[0];
  }
  boresToJSON(): Bore[] {
    return this.bores.map((b) => {
      const health = this.healthOf(b);
      return { ...copyBore(b), ...(health && { health }) };
    });
  }
  /**
   * The stretches of a save, after its track is laid. An entry that is no stretch, or whose
   * columns are taken, is left out.
   */
  loadBores(saved: unknown) {
    for (const entry of Array.isArray(saved) ? (saved as unknown[]) : []) {
      if (!isBore(entry)) continue;
      const bore = { ...copyBore(entry), health: entry.health },
        n = bore.path.length,
        columns = boreColumns(bore);
      if (!this.boreProbe(bore, columns)) continue;
      const off = offsetOf(levelOfStretch(bore));
      const taken = columns.some((tiles, i) =>
        tiles.some((t) => {
          if (!onRampOf(i, n, rampOf(bore)))
            return this.track.has(t.x, t.y + off) || this.track.get(t.x, t.y)?.bore === 'ramp';
          // a ramp rises or sinks through its column: nothing of another stretch is in it
          return (
            this.track.has(t.x, t.y) ||
            this.track.has(t.x, t.y + ABOVE) ||
            this.track.has(t.x, t.y + 2 * ABOVE) ||
            (bore.way === 'under' && this.track.has(t.x, t.y + BELOW))
          );
        }),
      );
      if (!taken) this.standBore(bore);
    }
  }
  /** Lay a stretch with no rule asked and nothing paid: a redo, an undone removal, a load. */
  standBore(bore: Bore) {
    this.bores.push(bore);
    const tiles = this.track.layBore(bore),
      n = bore.path.length,
      off = offsetOf(levelOfStretch(bore));
    // it comes back as worn as it was
    const health = bore.health;
    delete bore.health;
    bore.path.forEach(([x, y], i) => {
      const h = health?.[i];
      if (h !== undefined && h < 1)
        this.wear.setHealth(x, onRampOf(i, n, rampOf(bore)) ? y : y + off, h);
    });
    this.boreChanged(tiles);
  }
  dropBore(bore: Bore) {
    bore.health = this.healthOf(bore);
    this.bores.splice(this.bores.indexOf(bore), 1);
    this.boreChanged(this.track.liftBore(bore));
  }
  /** Everything that follows from a change of track, told by column: what listens knows the map. */
  private boreChanged(tiles: { x: number; y: number }[]) {
    this.trackChanged(tiles.map((t) => ({ x: t.x, y: surfaceY(t.y) })));
  }
}

function copyBore({ cls, path, wet, way, rise, tier, ramp }: Bore): Bore {
  return {
    cls,
    // one saved before there were bridges says no way: it runs below
    way: way ?? 'under',
    path: path.map((p): BorePiece => [...p]),
    wet: path.map((_, i) => !!wet?.[i]),
    ...(rise !== undefined && { rise }),
    ...(tier !== undefined && { tier }),
    ...(ramp !== undefined && { ramp }),
  };
}
/** Is `v`, read from a file, a stretch in shape? Its pieces are judged by `boreProbe`. */
function isBore(v: unknown): v is Bore {
  if (typeof v !== 'object' || v === null) return false;
  const { cls, path, ramp, way, rise, tier } = v as Partial<Bore>;
  if (ramp !== undefined && !(Number.isInteger(ramp) && ramp > 0)) return false;
  // one saved before there were bridges says no way
  if (way !== undefined && way !== 'over' && way !== 'under') return false;
  if (rise !== undefined && !(Number.isInteger(rise) && rise > 0 && rise <= MAX_RISE)) return false;
  if (tier !== undefined && tier !== 1 && tier !== 2) return false;
  return (
    cls !== undefined &&
    cls in LINES &&
    Array.isArray(path) &&
    path.length >= (ramp ?? BORE_RAMP) * 2 + 1 &&
    path.every(
      (p) =>
        Array.isArray(p) &&
        [p[0], p[1], p[2]].every(Number.isInteger) &&
        (p[3] === 'straight' || p[3] === 'curve'),
    )
  );
}
/** The ramps of the stretches as track: what has to stand on ground that takes rail. */
export function boreRampTuples(bores: unknown): TrackTuple[] {
  return (Array.isArray(bores) ? (bores as unknown[]) : [])
    .filter(isBore)
    .flatMap(({ cls, path, ramp }) =>
      path
        .filter((_, i) => onRampOf(i, path.length, ramp ?? BORE_RAMP))
        .map(([x, y, rot]): TrackTuple => [x, y, 'straight', rot, cls]),
    );
}

/** `total` with `cost` added `mul` times over. */
function addCost(total: Cost, cost: Cost, mul: number): Cost {
  const out: Cost = { ...total };
  for (const [k, v] of Object.entries(cost)) out[k] = (out[k] ?? 0) + v * mul;
  return out;
}

/** What a piece of a stretch below costs, of a piece's price: under the ground, under water. */
export const BORE_PRICE = { ground: 2, water: 3 };

/** What `Builder.checkBore` says of a stretch. */
export interface BoreCheck extends PlacementCheck {
  /** per piece of the path, whether it goes over or under water */
  wet: boolean[];
  /** a bridge's: the levels it rises over its feet, and its tier */
  rise?: number;
  tier?: 1 | 2;
  /** the tile that refused, where one did */
  at?: { x: number; y: number };
}

/** A cost asks for something: any good above zero. */
function hasPrice(cost: Cost) {
  return Object.values(cost).some((v) => v > 0);
}
/** A station where it stands, as a place with doors (src/sim/doors.ts). */
export function stationPlace(s: Station): PlaceAt {
  return { def: s.def, x: s.x, y: s.y, rot: s.rot };
}
/** A works or a bridge platform where it stands (a platform has no door: `hasDoors`). */
export function buildingPlace(b: Building): PlaceAt {
  return { def: buildingDef(b.id), x: b.x, y: b.y, rot: b.rot ?? 0 };
}
/** The tile a building's front faces, turned to `rot`: S, W, N or E of it at 0 to 3. */
export function facedTile(x: number, y: number, rot: number): { x: number; y: number } {
  const side = rotateDir(Dir.S, wrapRotation(rot));
  return { x: x + DIR_DX[side], y: y + DIR_DY[side] };
}
/** Decor where it stands (only a house or a service stop has a door: `hasDoors`). */
export function decorPlace(d: Decor): PlaceAt {
  return { def: decorDef(d.id), x: d.x, y: d.y, rot: d.rot };
}
export { BUILDING_DEFS };
