/**
 * Content store. Every data table ships as JSON in this folder; the in-client content editor can
 * replace any table with an edited copy stored in localStorage. Each stored table carries a stamp
 * of the shipped table it was made from and applies only while that table is unchanged, so an
 * override never masks a later shipped change. A stale or malformed table is set aside with a
 * console warning and the shipped one loads in its place. An override stored before stamps, in
 * the old whole-bundle format, holds every table of the bundle, edited or not. At load a table of
 * it that is today's shipped table or any past shipped version of it (`PAST_SHIPPED`) is an
 * untouched copy and is dropped without a word; only a table the player edited is converted:
 * stamped with today's table, checked like any other and stored in the per-table format, which is
 * how the conversion runs once. A stored contracts table made from the last table that paid
 * tickets loses their fields and applies, until that table next changes (`ticketedEdit`). Overrides
 * are applied once, here, at module load so every consumer sees one consistent bundle for the
 * session. Editing content therefore takes effect on
 * the next page load (the editor reloads for you).
 */
import locoJson from './locomotives.json';
import gearJson from './gear.json';
import locoFitJson from './locoFit.json';
import type { Gear } from '../sim/gear';
import wagonJson from './wagons.json';
import cargoJson from './cargo.json';
import stationJson from './stations.json';
import contractJson from './contracts.json';
import eventJson from './events.json';
import situationJson from './situations.json';
import decorJson from './decor.json';
import trackJson from './track.json';
import buildingJson from './buildings.json';
import craftingJson from './crafting.json';
import houseJson from './houses.json';
import landmarkJson from './landmarks.json';
import biomeJson from './biomes.json';
import cargoFullJson from './cargo_full.json';
import stationFullJson from './stations_full.json';
import buildingFullJson from './buildings_full.json';
import { HU_NAMES } from './names.hu';
import { PAST_SHIPPED } from './pastShipped';
import { language, onLanguage, wordsFrom } from '../strings';
import type { SupplyMode } from '../sim/supply';
import { OWN_LENGTH, type PartKind } from '../sim/body';
import { MAX_LEVEL } from '../sim/levels';
import { doorProblems, spanProblems } from '../sim/doors';
export type { SupplyMode };

export type Rarity = 'N' | 'R' | 'SR' | 'SSR';
/** Resource amounts, e.g. { wood: 30, stone: 10 }. */
export type Cost = Record<string, number>;
export type CargoClass = 'liquid' | 'mineral' | 'bulk' | 'people';
export type LocoType = 'steam' | 'diesel' | 'electric';
export type VehicleSize = 'tiny' | 'small' | 'medium' | 'large';
/** Track gauge: narrow stock runs on narrow track only, regular stock never does. */
export type Gauge = 'regular' | 'narrow' | 'maglev' | 'hyperloop';
/**
 * Train class: the smallest track line a vehicle runs on (specs/track-classes.md). Corvette on
 * Narrow Gauge; Frigate, Destroyer and Cruiser on Branch, Main and Trunk Line and every bigger one
 * of those; Carrier (nuclear trains) like a Cruiser; Hydrofoil on Maglev, Submarine in Hyperloop.
 */
export type TrainClass =
  'corvette' | 'frigate' | 'destroyer' | 'cruiser' | 'carrier' | 'hydrofoil' | 'submarine';
export type BodyPlan = 'rigid' | 'tender' | 'garratt' | 'meyer';
/**
 * Bogie sprites under a vehicle: one style for every bogie, or one per body part. A list goes over
 * that part's bogies from its own front (a steam engine's leading truck, then its drivers); "none"
 * draws no bogie there (a Garratt's cradle hangs between its engine units). A style names the
 * sprite rolling/bogie_<style>_f<n>; without it the generic truck of the bogie's kind draws.
 */
export type BogieStyle = string | Partial<Record<PartKind, string | string[]>>;
export type Collector = 'shoe' | 'pantograph' | 'hv' | 'multi';

/**
 * A vehicle drawn from a rendered 3D model (engines and wagons alike): its own running gear and
 * length (src/data/gear.json, locoFit.json, keyed by the vehicle's id) replace the size's length and
 * the plan's segments. Filled in at load, not written in locomotives.json / wagons.json.
 */
export interface RenderedModelFields {
  gear?: Gear;
  lengthTiles?: number;
  /** its sprite is a rendered model: the generic bogies are not drawn under it */
  spriteGear?: boolean;
  /** trucks rendered as sprites of their own, by part (indices in the gear table) */
  truckSprites?: Record<string, number[]>;
  /** Sprite origin behind the measured axle-centre pivot, in tiles along its own heading. */
  truckOffsets?: Record<string, number>;
  /**
   * Wheel layers that turn, by sprite set (`engine`, `engine-t0`, ...): frames per cycle and tiles
   * of track per cycle. `integrated`: the set's own frames turn (`<set>_w<p>_f<n>`, body and
   * wheels in one picture); `layer`: its wheels (and rods) are a sprite set of their own
   * (`<layer>_w<p>_f<n>`, holding only what shows of them over the body), drawn right over it.
   */
  wheels?: Record<string, WheelFit>;
  /** Number of directly rendered headings when a vehicle supplies a denser atlas. */
  spriteFacings?: number;
  /**
   * The box each of its sprite sets fills (`engine`, `engine-t0`, ...), tiles from the set's anchor on
   * the rail: rear end, front end, half width, height. Its pictures are swung between two facings as
   * that box (body.ts swingMesh).
   */
  boxes?: Record<string, [number, number, number, number]>;
  /** Where its cargo overlay sits on its own model (`LoadFit`); a wagon without one carries the generic placement. */
  load?: LoadFit;
  /** where smoke leaves it: the part, tiles ahead of that part's centre, pixels above the rail */
  smoke?: { part: PartKind; along: number; up: number }[];
  /** its headlamps: the part, tiles ahead of and to the left of that part's centre, pixels above the rail */
  lamps?: { part: PartKind; along: number; across: number; up: number }[];
}

/** What a maintenance machine does that no other does (`src/sim/mendSkills.ts`). */
export type MendSkill =
  // wagons: at home on switches and crossings, on unusable pieces, under the wire
  | 'junctions'
  | 'broken'
  | 'wire'
  // wagons: leaves fresh ballast, mends the pieces beside its job, looks for work early, works cheap
  | 'bedding'
  | 'neighbours'
  | 'early'
  | 'cheap'
  // locomotives: burns less on the mode, keeps its speed on worn track
  | 'thrifty'
  | 'steady';

export interface LocoDef extends RenderedModelFields {
  id: string;
  name: string;
  rarity: Rarity;
  type: LocoType;
  /** a maintenance locomotive: what it does for a train on the Maintenance mode */
  mendSkill?: MendSkill;
  era: string;
  body: string;
  paint: string;
  /** tiles per second */
  speed: number;
  /** tonnes the engine can haul (wagons plus payload) */
  power: number;
  /** tonnes */
  weight: number;
  crew: number;
  /** steam and diesel: fuel tank in units of coal / oil; wood burns at half value */
  fuelCap?: number;
  fuelPerTile?: number;
  /** steam only */
  waterCap?: number;
  waterPerTile?: number;
  /** electric only: power units per tile */
  powerPerTile?: number;
  /**
   * an atomic engine (`src/sim/atomic.ts`): fuel rods it uses a week, in place of the wire and
   * of any tank
   */
  rodsPerWeek?: number;
  starter?: boolean;
  /**
   * Withdrawn from the game: neither the starter kit nor the workshop hands out a new one. The
   * entry stays in the table so copies a player already owns keep loading and running.
   */
  retired?: boolean;
  /**
   * body class: 0.5, 1, 2 or 3 tiles long (default small). It also sets the plans the body may
   * take, its default pivots and bogies, and its craft cost.
   */
  size?: VehicleSize;
  /**
   * the engine's own length over the buffers, as its model is built: 0.3 to 3.5 tiles. Without
   * it the engine is as long as its size.
   */
  length?: number;
  /** rigid body, engine + tender, Garratt (engine, cradle, engine) or Meyer (frame on two engine units) */
  plan?: BodyPlan;
  /** pivot spacing as a fraction of body length (default 0.7) */
  pivotRatio?: number;
  bogieStyle?: BogieStyle;
  /** bogies under a rigid body (3 for the Bo-Bo-Bo large body) */
  bogies?: number;
  /** axles per bogie: 2 (default) or 3 (Co-Co and the like) */
  bogieAxles?: number;
  /** how far the centre bogie may sit off its socket before the model fails a curve */
  maxLateralPlay?: number;
  /** diesel and electric: units of the same control class work in multiple */
  controlClass?: string;
  /** electric: which supply it can draw from */
  collector?: Collector;
  /**
   * its own ceiling of acceleration and its own braking, tiles per second per second, and how many
   * times a station's loading rate its train loads and unloads at (missing: those of every train)
   */
  accel?: number;
  brake?: number;
  loadMul?: number;
  /** fitted with in-cab signalling equipment (runs at in-cab headway where the level has it) */
  inCab?: boolean;
  /**
   * a push-pull set: the same end car closes the train at its tail, turned round, and the set runs
   * as fast with either end ahead. The tail is part of this engine, not a vehicle of its own.
   */
  pushPull?: boolean;
  /** train class: the smallest line it runs on (missing: Corvette on narrow gauge, else Frigate) */
  class?: TrainClass;
  /** track gauge (default regular) */
  gauge?: Gauge;
  /** the age it belongs to, where that is not its traction's (a maglev set: 4, magnetic) */
  tier?: number;
}
export interface WagonDef extends RenderedModelFields {
  id: string;
  name: string;
  rarity: Rarity;
  era: string;
  body: 'box' | 'hopper' | 'flat' | 'tank' | 'coach' | 'van' | 'cart';
  paint: string;
  /** which cargo class the wagon carries; `accepts` is derived from it at load */
  carries: CargoClass;
  /** of its class, the only cargo it takes (missing: all of the class) */
  only?: string[];
  accepts?: string[];
  capacity: number;
  weight: number;
  starter?: boolean;
  /** withdrawn from the game: owned copies keep working, nothing hands out a new one */
  retired?: boolean;
  size?: VehicleSize;
  /** axles per bogie: 2 (default), 3 or 4 */
  bogieAxles?: number;
  bogieStyle?: BogieStyle;
  /** age the wagon belongs to: 0 steam, 1 diesel, 2 electric */
  tier?: number;
  /** speed ceiling, tiles per second (default above every locomotive) */
  vmax?: number;
  /** refuelling wagons: what they carry for the locomotive */
  service?: 'coal' | 'fuel' | 'battery';
  /** refuelling wagons: units of that fuel (or power) the cart adds to the consist's tanks */
  serviceCap?: number;
  /** a maintenance wagon: a train hauling one may take the Maintenance routing mode */
  maintenance?: boolean;
  /** a maintenance wagon: how many times the plain wagon's repair rate it works at (default 1) */
  mendSpeed?: number;
  /** a maintenance wagon: what it does that no other does */
  mendSkill?: MendSkill;
  /** train class: the smallest line it runs on (missing: Corvette on narrow gauge, else Frigate) */
  class?: TrainClass;
  /** track gauge (default regular) */
  gauge?: Gauge;
}
export interface CargoDef {
  id: string;
  name: string;
  class: CargoClass;
  basic: boolean;
  /** age the cargo belongs to (display only) */
  tier: number;
  price: number;
  color: string;
  weight: number;
  /** only exists in this production-chain mode (missing: both) */
  supply?: SupplyMode;
}
/**
 * The ground a station may be held to (`StationDef.standOn`): the terrains something can be
 * built on, by their `TERRAIN_NAMES`.
 */
export const STAND_ON = ['grass', 'forest', 'hill', 'sand'] as const;
export type StandOn = (typeof STAND_ON)[number];
/**
 * What a door is for: a street door is where walkers come and go and where a road to the place
 * ends; a platform door gives on a station's platform track.
 */
export type DoorKind = 'street' | 'platform';
/** The side of its tile a door faces, as `Dir` names it (src/engine/iso.ts). */
export type DoorSide = 'N' | 'E' | 'S' | 'W';
/**
 * A door of a place (a station, a works, a house or a service stop) as its def holds it, for
 * rotation 0; src/sim/doors.ts turns it with the place.
 */
export interface DoorDef {
  kind: DoorKind;
  /** the tile it is in, as [dx, dy] from the corner of the footprint at rotation 0 */
  tile: [number, number];
  /** the side of that tile it faces: an edge of the footprint, the tile beyond lies outside it */
  side: DoorSide;
}
export interface StationDef {
  id: string;
  name: string;
  flavor: string;
  cost: Cost;
  /** age required to build it (0 steam, 1 diesel, 2 electric) */
  tier: number;
  /** the last age in which it is upgraded and gets a new model (missing: every age) */
  lastTier?: number;
  /** only placeable in this production-chain mode (missing: both) */
  supply?: SupplyMode;
  produces: { cargo: string; level: number }[];
  /**
   * makes food or passengers, which keep their own pace (`StationLevels.staple`) rather than the
   * harvest of building materials
   */
  staple?: boolean;
  accepts: string[];
  /** which station sprite family to draw */
  art?: string;
  /** terrain the station harvests; output scales with how much of it lies nearby */
  terrain?: 'grass' | 'forest' | 'rock' | 'water' | 'sand';
  /**
   * the only terrains it is placed on (missing: any ground something can be built on); where it
   * stands, not what it harvests, which is `terrain`
   */
  standOn?: StandOn[];
  /** placed only with water on one of its four sides, of any biome (pumps) */
  needsWater?: boolean;
  /**
   * a harbour: how many tiles its jetty runs out over the water behind it. The water on the side
   * away from its platform, as wide as its footprint and this deep, is kept free
   * (`jettyTiles` in src/sim/harbour.ts), and its boats lie there. Its street door is at one end.
   */
  jetty?: number;
  /** the Space Elevator (sim/elevator.ts): one to a map, never upgraded, its picture by stage */
  elevator?: boolean;
  /** local store: holds anything trains bring, per level */
  stockpile?: boolean;
  /** deliveries here enter the depot's store */
  pool?: boolean;
  /** engine shed: trains are built here; limited by owned chunks; two gates on two sides */
  depot?: boolean;
  /** footprint side in tiles (default 1) */
  size?: number;
  /** 1×2 footprint along its axis (rotation 0: x, rotation 1: y) */
  long?: boolean;
  /**
   * footprint in tiles at rotation 0, width along x and depth along y, whole tiles, 1 to 4 each
   * (missing: `long`, then `size`; `placeSpan` in src/sim/doors.ts). A turn of an odd rotation
   * swaps them. Unlike `long` it makes no shed: its gates are every side of the footprint.
   */
  span?: { w: number; h: number };
  /**
   * a depot with a `span`: the rows of its footprint at rotation 0 (0 is the back row, lowest y)
   * that a track runs through, one gate at each end of each; no track lies on its other rows
   * (a platform beside the line). Missing: every row (a shed).
   */
  trackRows?: number[];
  /** depot of this gauge: builds and serves only trains of it (default regular) */
  gauge?: Gauge;
  /** trains refuel coal / wood / oil here */
  fuel?: boolean;
  /** trains refill water here */
  water?: boolean;
  /** false: never a contract endpoint */
  contracts?: boolean;
  /**
   * its doors at rotation 0: a platform door on its front and a street door on the side away
   * from it, a depot one street door on a side no track runs through (missing: those of its kind,
   * `defDoors` in src/sim/doors.ts)
   */
  doors?: DoorDef[];
}
export interface BuildingDef {
  /**
   * A bridge platform. `maxLine` is the heaviest line of the standard network it carries, by its
   * `TrackClass` id (`branch`, `main` or `trunk`): a heavier line cannot be laid on it. Missing,
   * it carries every line, and the lines of the other networks are not limited by it.
   */
  bridge?: { material: 'wood' | 'stone'; capacity: number; maxLine?: string };
  id: string;
  name: string;
  flavor: string;
  cost: Cost;
  crew: number;
  /** age required to build it (0 steam, 1 diesel, 2 electric) */
  tier: number;
  /** the last age in which it is upgraded and gets a new model (missing: every age) */
  lastTier?: number;
  /** only placeable in this production-chain mode (missing: both) */
  supply?: SupplyMode;
  /** needs a deposit of this kind (a map prop, e.g. `coal` or `oil`) on the tile */
  deposit?: string;
  recipe: Recipe;
  /** what it runs in the simple chain in place of `recipe` (`buildingRecipe`); missing: `recipe` */
  simpleRecipe?: Recipe;
  /** other recipes the player may pick, each from a level of the works (`buildingSwitches`) */
  switches?: RecipeSwitch[];
  /** alternative inputs used when the primary ones run short */
  altIn?: Cost;
  /** recipe batches per in-game week */
  perWeek: number;
  /** feeds the power network */
  power?: boolean;
  /** must stand next to water (hydro plants) */
  needsWater?: boolean;
  /** terrain the building must stand on (collieries on hills) */
  terrain?: 'hill' | 'grass' | 'sand' | 'forest';
  /** taps the pole grid and makes electrified track within `radius` live, passing `throughput` units per second */
  substation?: { radius: number; throughput: number };
  /** takes in the goods of the research at work from the stations around it (`src/sim/research.ts`) */
  laboratory?: boolean;
  /**
   * footprint in tiles at rotation 0, width along x and depth along y, whole tiles, 1 to 3 each
   * (missing: one tile; `placeSpan` in src/sim/doors.ts). A turn of an odd rotation swaps them. It
   * is the room the works takes on the map, not the size of its model. Its site rules (`terrain`,
   * `deposit`, `needsWater`) are met by any tile of it (`Builder.checkBuilding`).
   */
  span?: { w: number; h: number };
  /** doors at rotation 0 (missing: a street door on its front, `defDoors` in src/sim/doors.ts) */
  doors?: DoorDef[];
}
/** What one batch of a works takes in and gives out. */
export interface Recipe {
  in: Cost;
  out: Cost;
}
/** A second recipe the player may pick in a works (`Builder.setRecipe`) and leave again. */
export interface RecipeSwitch extends Recipe {
  /** unique within the works; a save holds it */
  id: string;
  /** the level of the works from which it is offered */
  fromLevel: number;
  /** what it takes and gives in the simple chain; missing: the same; false: not offered there */
  simple?: Recipe | false;
}
/**
 * Station tables with one value per level, levels 1 to `MAX_LEVEL` (src/sim/levels.ts). How
 * far a station may rise in an age is a rule, not data: one level per age from the age it appears
 * in (`levelCap`).
 */
export interface StationLevels {
  capacity: number[];
  loadRate: number[];
  platforms: number[];
  production: number[];
  /** units a week of a `staple` station */
  staple: number[];
  /** share of the station's build cost that lifts it to this level (the first is never paid) */
  upgradeCostMul: number[];
  /** the picture each level draws: levels above today's highest picture repeat it */
  spriteByLevel: number[];
  crew: number[];
}
export interface ContractTemplate {
  id: string;
  name: string;
  minTier: number;
  weight: number;
  amount: [number, number];
  baseDays: number;
  daysPerTile: number;
  payoutMul: number;
  /** the rarity's deadline multiplier applies (rush orders get tighter with rarity) */
  rarityDeadline?: boolean;
}
/** Multiplier layer over the templates: any template can roll at any rarity. */
export interface ContractRarityDef {
  id: string;
  name: string;
  weight: number;
  /** payout multiplier */
  rewardMul: number;
  /** amount multiplier: higher rarities ask for more */
  amountMul: number;
  /** deadline multiplier for templates flagged `rarityDeadline` */
  deadlineMul: number;
  /** at most this many open offers of the rarity at a time */
  maxOpen?: number;
}
/** What an event can do; a closed set, none of which removes or damages anything (`src/sim/events.ts`). */
export const EVENT_EFFECT_KINDS = [
  'money',
  'contractPayout',
  'contractTime',
  'offerContract',
  'townPassengers',
  'stationRate',
  'trainSpeed',
  'note',
] as const;
export type EventEffectKind = (typeof EVENT_EFFECT_KINDS)[number];
/** Bounds an effect's numbers stay within; the validation and the system both read them. */
export const EVENT_LIMITS = {
  /** a timed modifier's multiplier */
  mulMin: 0.7,
  mulMax: 1.5,
  /** a timed modifier's length in game days */
  maxDays: 3,
  /** a contract's payout multiplier */
  payoutMin: 0.8,
  payoutMax: 1.4,
  /** a contract's deadline shift in days: most taken, most added */
  timeMin: -1,
  timeMax: 2,
  /** the bonus offer's payout multiplier over the usual */
  bonusMax: 1.5,
} as const;
export const EVENT_NEEDS = [
  'townStation',
  'openContract',
  'openOffer',
  'producer',
  // situations only (`src/sim/situations.ts`): a place of that kind exists
  'station',
  'bridge',
  'depot',
] as const;
/** The needs only a situation may use; the events validation rejects them. */
export const SITUATION_NEEDS = ['station', 'bridge', 'depot'] as const;
export type EventNeed = (typeof EVENT_NEEDS)[number];
export const EVENT_WEATHER = ['rain', 'fog', 'storm'] as const;
export interface EventEffect {
  kind: EventEffectKind;
  /** money: gain (positive) or pay (negative), in first-age money */
  amount?: number;
  /** townPassengers, stationRate, trainSpeed, contractPayout */
  mul?: number;
  /** townPassengers, stationRate, trainSpeed: length; contractTime: shift */
  days?: number;
  /** offerContract: the bonus offer's payout over the usual */
  payoutMul?: number;
  /** trainSpeed: the weather's doing, so a train below the ground does not feel it */
  surface?: boolean;
}
export interface EventChoiceDef {
  id: string;
  effects: EventEffect[];
}
export interface EventWhen {
  needs?: EventNeed[];
  season?: string[];
  weather?: (typeof EVENT_WEATHER)[number][];
  minAge?: number;
  minTrains?: number;
}
export interface EventDef {
  id: string;
  weight: number;
  cooldownDays?: number;
  when: EventWhen;
  choices: EventChoiceDef[];
}
export interface EventsConfig {
  rate: { perDay: number; firstDay: number; cooldownDays: number };
  events: EventDef[];
}

/**
 * What a situation's effect can do (`docs/superpowers/specs/2026-12-11-event-situations-design.md`
 * section 5): the events' kinds but the contract edits, and three new ones. A closed set, none of
 * which removes or damages anything.
 */
export const SITUATION_EFFECT_KINDS = [
  'money',
  'offerContract',
  'townPassengers',
  'trainSpeed',
  'note',
  'lineSlow',
  'setWeather',
  'progress',
] as const;
export type SituationEffectKind = (typeof SITUATION_EFFECT_KINDS)[number];
/** The only kinds a `fail` list may hold: a nuisance, never a bill. */
export const SITUATION_FAIL_KINDS = [
  'lineSlow',
  'trainSpeed',
  'townPassengers',
  'setWeather',
  'note',
] as const;
export const SITUATION_PLACES = ['line', 'bridge', 'depot'] as const;
export type SituationPlaceKind = (typeof SITUATION_PLACES)[number];
/** Bounds a situation's numbers stay within; the validation and the system both read them. */
export const SITUATION_LIMITS = {
  /** a modifier's or `lineSlow`'s multiplier (events keep 0.7 to 1.5) */
  mulMin: 0.25,
  mulMax: 1.5,
  /** a timed effect's length, and the longest a situation may stay open, in game days */
  maxDays: 5,
  /** a `progress` effect moves the bar at most this far either way */
  progressMax: 15,
  /** a `clear` money reward, in first-age money */
  clearMoneyMax: 2000,
  /** the bonus offer's payout multiplier over the usual */
  bonusMax: 1.5,
  /** a chain has at most this many links after the situation the check started */
  maxChain: 3,
  /** a chain may take this many slots beyond `rate.maxRunning` */
  chainExtraSlots: 1,
  /** the product of all train-speed factors stays within these */
  speedMin: 0.25,
  speedMax: 1.5,
} as const;
export interface SituationEffect {
  kind: SituationEffectKind;
  /** money: gain (positive) or pay (negative); progress: the bar's move */
  amount?: number;
  /** townPassengers, trainSpeed, lineSlow */
  mul?: number;
  /** a timed effect's length; absent on a held one (`while`, an approach's effects) */
  days?: number;
  /** offerContract */
  payoutMul?: number;
  /** setWeather: only rain and fog can be held, and its strength from 0 to 1 */
  weather?: 'rain' | 'fog';
  intensity?: number;
  /** trainSpeed: the weather's doing, so a train below the ground does not feel it */
  surface?: boolean;
}
export interface SituationChoiceDef {
  id: string;
  effects: SituationEffect[];
}
export interface SituationApproachDef {
  id: string;
  /** paid once, when the player switches to it, in first-age money */
  cost: number;
  /** progress points per game day */
  perDay: number;
  minAge?: number;
  /** held while it is the chosen approach */
  effects?: SituationEffect[];
}
export interface SituationStageDef {
  /** progress mark, 1 to 99 */
  at: number;
  choices: SituationChoiceDef[];
}
export interface SituationNextDef {
  id: string;
  on: 'clear' | 'fail' | 'any';
  chance: number;
  delayDays: number;
}
export interface SituationDef {
  id: string;
  perDay: number;
  /** replaces `perDay` while that weather holds (the largest that does) */
  perDayInWeather?: Partial<Record<(typeof EVENT_WEATHER)[number], number>>;
  cooldownDays: number;
  deadlineDays: number;
  when: EventWhen;
  place: { kind: SituationPlaceKind; radius?: number };
  /** effects that run once at the start */
  onStart?: SituationEffect[];
  /** held while it is open and lifted when it ends */
  while: SituationEffect[];
  approaches: SituationApproachDef[];
  stages: SituationStageDef[];
  clear: SituationEffect[];
  fail: SituationEffect[];
  next: SituationNextDef[];
}
export interface SituationsConfig {
  rate: { firstDay: number; cooldownDays: number; maxRunning: number };
  situations: SituationDef[];
}

export interface ContractConfig {
  offerCount: number;
  offerLifetimeDays: number;
  refreshIntervalDays: number;
  templates: ContractTemplate[];
  rarities: ContractRarityDef[];
  /** share of the missed-deadline fine charged for cancelling an active contract (0.5: half) */
  cancelFineShare: number;
  /** fraction of the payout charged when the deadline is missed */
  failFine: number;
}
export interface DecorDef {
  id: string;
  name: string;
  flavor: string;
  cost: Cost;
  crew: number;
  onTrack: boolean;
  /** may also stand on plain buildable tiles (power lines) */
  anyTile?: boolean;
  rotations: number;
  radius?: number;
  loadBoost?: number;
  water?: boolean;
  /** fills steam engines' coal: the Coaling Stage */
  fuel?: boolean;
  /** fills diesel engines' oil or diesel: the Fuel Pump */
  liquidFuel?: boolean;
  /**
   * Must stand with its front (the spout, chute or hose) on track: refused at any other rotation
   * (`Builder.canPlaceDecor`), and a train leaving its route to refuel stops at that tile.
   */
  facesTrack?: boolean;
  /** the age it opens in, for the build bar; missing: from the start */
  tier?: number;
  power?: boolean;
  /** a high-voltage pylon (src/sim/power.ts) */
  highVoltage?: boolean;
  /**
   * Marks a townhouse: people live here and the house registry tracks how many. The number is
   * what a house from an old save starts with.
   */
  residents?: number;
  /** doors at rotation 0 (missing: a street door on its front, `defDoors` in src/sim/doors.ts) */
  doors?: DoorDef[];
}
/** Townhouse growth rules: capacity per level, how fast people arrive, when towns build more. */
export interface HouseConfig {
  /** residents a house holds at each level, from level 1 */
  capacity: number[];
  /** people who move in the day a house is finished */
  startResidents: number;
  /** in-game days from foundations to a finished house */
  constructionDays: number;
  /** Days per new resident per house while food and housing capacity are available. */
  growthDays: number;
  /** days a full house waits before it grows a storey on its own */
  autoUpgradeDays: number;
  /** what the player pays to lift a house to each level, from level 2 */
  upgradeCost: Cost[];
  /** a town builds a new house once residents reach this share of its housing */
  spawnAt: number;
  /** the spawn multiplier never exceeds this */
  spawnMulCap: number;
  /** train arrivals in the traffic window per +1 on the spawn multiplier */
  trafficPerMul: number;
  /** arrivals older than this many days no longer count as traffic */
  trafficWindowDays: number;
  /** newcomers when a producing station or works is built in the town */
  bonusIndustry: number;
  /** newcomers when the first train reaches the town */
  bonusFirstTrain: number;
}
export interface TrackConfig {
  pieces: Record<string, { name: string; cost: Cost; rotations: number }>;
  terrainCost: Record<string, number>;
  /** a road tile the player lays (src/sim/roads.ts), before the build cost tuning */
  road: { cost: Cost };
  refund: number;
  curveSpeed: number;
  switchSpeed: number;
  bridgeSpeed: number;
  /** consist physics */
  physics: {
    /** tractive effort per tonne of haul rating (effort / mass gives tiles/s²) */
    effortPerTonne: number;
    /** acceleration ceiling, tiles/s² */
    maxAccel: number;
    /** speed ceiling of a wagon without one of its own, tiles/s */
    wagonVmax: number;
    /** share of the summed effort a double-headed consist delivers */
    doubleHeadEfficiency: number;
    /** consumption cut per matching refuelling cart, and the most the carts cut together */
    cartSaving: number;
    cartSavingCap: number;
    /** power units a battery cart takes from its store per tile on live track */
    batteryChargePerTile: number;
  };
}
/**
 * The terrain a landmark needs around its footprint: a small closed set of kinds, which the world's
 * placement reads through its own `LandmarkSite` type. "Within r" is the footprint grown by r tiles
 * on every side.
 */
export type SiteRule =
  /** every footprint tile is of this climate */
  | { kind: 'climateAll'; climate: string }
  /** this kind of ground lies within r */
  | { kind: 'near'; what: NearKind; r: number }
  /** at least n forest tiles within r */
  | { kind: 'forestCount'; n: number; r: number }
  /** the footprint stands at level n or higher */
  | { kind: 'levelAtLeast'; n: number }
  /** a tile this many levels higher lies within r */
  | { kind: 'cliff'; levels: number; r: number }
  /** all of these climates lie within r */
  | { kind: 'fourClimates'; climates: string[]; r: number }
  | { kind: 'none' };
export type NearKind = 'fresh water' | 'lake' | 'desert' | 'rock';
/** What a landmark path gives. Cargo goes into a store, per-day amounts run per game day. */
export type LandmarkEffect =
  | { kind: 'grant'; money?: number; cargo?: Cost }
  | {
      kind: 'produce';
      cargo: string;
      perDay: number;
      consumes?: { cargo: string; perDay: number };
    }
  | { kind: 'attraction'; perDay: number }
  | { kind: 'boost'; strength: number };
export type LandmarkCondition = 'night' | 'storm';
export interface LandmarkDef {
  id: string;
  /** footprint in tiles: w along the map's +x axis, d along +y */
  w: number;
  d: number;
  /** appearances wanted per 3x3-chunk region (what the roll is calibrated to) */
  target: number;
  /** width of its band in the one roll per region; absent for a site-led landmark */
  roll?: number;
  /** a site-led landmark: the chance a chunk with a legal site places it */
  siteChance?: number;
  rule: SiteRule;
  /** the instant, one-time path */
  salvage: { effect: LandmarkEffect };
  /** the delivery path: what it needs, the condition to finish, and its lasting effect or a pick */
  restore: {
    needs: Cost;
    condition?: LandmarkCondition;
    effect?: LandmarkEffect;
    pick?: LandmarkEffect[];
  };
}
/** Model quality tiers the crafting tables are keyed by: the shipped rarities plus a reserved 'L'. */
export type CraftRarity = Rarity | 'L';
export type CraftKind = 'loco' | 'wagon';
/**
 * Crafting: recipes are unlocked with money (three cards per draw, keep one), instances are built
 * from stored resources with a rarity-dependent failure chance.
 */
export interface CraftingConfig {
  /** money per age (0 steam, 1 diesel, 2 electric), per vehicle kind */
  unlockPrice: Record<CraftKind, number[]>;
  /** cards offered per paid draw */
  cardsPerDraw: number;
  /** draw weight per rarity */
  rarityWeight: Record<CraftRarity, number>;
  /** weight multiplier for recipes the player already owns */
  ownedWeight: number;
  /** resources returned when the chosen card is a recipe already owned */
  ownedRefund: Cost;
  /** base resource cost per kind and body size */
  instanceCost: Record<CraftKind, Record<VehicleSize, Cost>>;
  /** instance cost multiplier per rarity */
  rarityCostMul: Record<CraftRarity, number>;
  /** chance a craft fails, per rarity */
  failChance: Record<CraftRarity, number>;
  /** share of the materials returned after a failed craft */
  failRefund: number;
  /** copies of each starter model a new game begins with */
  starterCopies: Record<CraftKind, number>;
}
export interface ContentBundle {
  locomotives: LocoDef[];
  wagons: WagonDef[];
  cargo: CargoDef[];
  stations: { levels: StationLevels; defs: StationDef[] };
  contracts: ContractConfig;
  events: EventsConfig;
  situations: SituationsConfig;
  decor: DecorDef[];
  buildings: BuildingDef[];
  track: TrackConfig;
  crafting: CraftingConfig;
  houses: HouseConfig;
  landmarks: LandmarkDef[];
}
export type ContentKey = keyof ContentBundle;
export const CONTENT_KEYS: ContentKey[] = [
  'locomotives',
  'wagons',
  'cargo',
  'stations',
  'contracts',
  'events',
  'situations',
  'decor',
  'buildings',
  'track',
  'crafting',
  'houses',
  'landmarks',
];

export const CONTENT_KEY = 'terepasztal.content';
/** Shape of the stored overrides: `{ format, tables: { <key>: { stamp, data } } }`. */
const CONTENT_FORMAT = 2;

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Each table as its JSON files compose it, before anything is derived from it. The full
 * production-chain mode ships as a second data set (`*_full.json`, every entry marked
 * `supply: "full"`) appended to the plain tables.
 */
const SHIPPED: Record<ContentKey, () => unknown> = {
  locomotives: () => locoJson,
  wagons: () => wagonJson,
  cargo: () => [...cargoJson, ...cargoFullJson],
  stations: () => ({
    levels: stationJson.levels,
    defs: [...stationJson.defs, ...stationFullJson],
  }),
  contracts: () => contractJson,
  events: () => eventJson,
  situations: () => situationJson,
  decor: () => decorJson,
  buildings: () => [...buildingJson, ...buildingFullJson],
  track: () => trackJson,
  crafting: () => craftingJson,
  houses: () => houseJson,
  landmarks: () => landmarkJson,
};

/** Pristine copy of the shipped data; the wagon accept lists are filled in at load, below. */
export const DEFAULT_CONTENT = Object.fromEntries(
  CONTENT_KEYS.map((k) => [k, clone(SHIPPED[k]())]),
) as unknown as ContentBundle;

/** JSON with every object's keys sorted, so equal data always reads the same. */
function canonical(v: unknown): string {
  const sortKeys = (_k: string, x: unknown) => {
    if (!isObj(x)) return x;
    const keys = Object.keys(x).sort();
    return Object.fromEntries(keys.map((k) => [k, x[k]]));
  };
  return JSON.stringify(v, sortKeys) ?? 'undefined';
}

/** 32-bit FNV-1a over the string's code units, as eight hex digits. */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The fields `fillModels` lays on a vehicle from gear.json and locoFit.json, never stored in its table. */
const MODEL_FIELDS: (keyof RenderedModelFields)[] = [
  'gear',
  'lengthTiles',
  'spriteGear',
  'truckSprites',
  'truckOffsets',
  'wheels',
  'spriteFacings',
  'boxes',
  'load',
  'smoke',
  'lamps',
];

/** A table without the fields `finalize` derives at load (wagon accept lists, rendered models). */
function withoutDerived(key: ContentKey, data: unknown): unknown {
  if ((key !== 'wagons' && key !== 'locomotives') || !Array.isArray(data)) return data;
  return data.map((v: unknown) => {
    if (!isObj(v)) return v;
    const rest = { ...v };
    for (const f of MODEL_FIELDS) delete rest[f];
    if (key === 'wagons') delete rest.accepts;
    return rest;
  });
}

/** A table in the form tables are compared in: sorted keys, derived fields left out. */
function plain(key: ContentKey, data: unknown): string {
  return canonical(withoutDerived(key, data));
}

/**
 * The eight-digit hash of a table in the form tables are compared in. This is the one recipe
 * behind the stamps and the list of past shipped tables (`PAST_SHIPPED`): the stamp of a shipped
 * table is its hash, and an old stored table is an untouched copy when its hash is in the list.
 */
export function tableHash(key: ContentKey, data: unknown): string {
  return fnv1a(plain(key, data));
}

/** Stamps of the shipped tables, taken from the JSON files themselves, never from a live bundle. */
const STAMP = Object.fromEntries(
  CONTENT_KEYS.map((k) => [k, tableHash(k, SHIPPED[k]())]),
) as Record<ContentKey, string>;
/** The shipped tables in the form edited tables are compared against. */
const SHIPPED_PLAIN = Object.fromEntries(
  CONTENT_KEYS.map((k) => [k, plain(k, SHIPPED[k]())]),
) as Record<ContentKey, string>;

/**
 * Stamp of a shipped table: a hash of it as its JSON files compose it. An override is stored with
 * the stamp of the table it was made from and applies only while the shipped table still has it,
 * so an override never masks a later change to the shipped data.
 */
export function contentStamp(key: ContentKey): string {
  return STAMP[key];
}

function sameAsShipped(key: ContentKey, data: unknown) {
  return plain(key, data) === SHIPPED_PLAIN[key];
}

/**
 * True when an old whole-bundle table is an untouched copy: today's shipped table or any version
 * of it a build that wrote the old format ever shipped. Anything else was edited by the player.
 */
function isUntouchedCopy(key: ContentKey, data: unknown) {
  return sameAsShipped(key, data) || PAST_SHIPPED[key].includes(tableHash(key, data));
}

/**
 * The stamps of the contracts table on either side of the tickets leaving: the last table with
 * their fields, and the first without, which differs from it by those fields alone. A table stored
 * with the first stamp is an edit of the second once they are gone (`withoutTicketFields`), and is
 * not stale. That holds only while the second is what ships: the next change to the table makes
 * such an edit stale like any other (`contentStamp`).
 */
const TICKETED_CONTRACTS = '39fa427f';
const UNTICKETED_CONTRACTS = 'd458f41d';

/** Was this stored contracts table made from the table that ships today, ticket fields aside? */
function ticketedEdit(key: ContentKey, stamp: string) {
  return key === 'contracts' && stamp === TICKETED_CONTRACTS && STAMP[key] === UNTICKETED_CONTRACTS;
}

/** A contracts table without the ticket fields of its templates and rarities. */
export function withoutTicketFields(data: unknown): unknown {
  if (!isObj(data)) return data;
  const without = (list: unknown, field: string): unknown =>
    Array.isArray(list)
      ? list.map((row: unknown) => {
          if (!isObj(row)) return row;
          const rest = { ...row };
          delete rest[field];
          return rest;
        })
      : list;
  return {
    ...data,
    templates: without(data.templates, 'tickets'),
    rarities: without(data.rarities, 'ticketMul'),
  };
}

/** The tables of `b` that differ from the shipped ones (derived fields aside). */
export function changedTables(b: ContentBundle): Partial<ContentBundle> {
  const out: Partial<Record<ContentKey, unknown>> = {};
  for (const k of CONTENT_KEYS) if (b[k] !== undefined && !sameAsShipped(k, b[k])) out[k] = b[k];
  return out as Partial<ContentBundle>;
}

/** What became of the stored overrides when the content loaded. */
export interface ContentOverrideReport {
  /** stored tables this session runs on */
  applied: ContentKey[];
  /**
   * stored tables this session ignores: `stale` when the shipped table changed since the override
   * was made, `invalid` when it is malformed or fails validation
   */
  setAside: { key: ContentKey; reason: 'stale' | 'invalid'; problems: string[] }[];
}

function readStored(): string | null {
  try {
    return localStorage.getItem(CONTENT_KEY);
  } catch {
    return null;
  }
}
function parseStored(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const j: unknown = JSON.parse(raw);
    return isObj(j) ? j : null;
  } catch {
    return null;
  }
}

/** The tables the editor stored, applied or not (`contentOverrideReport` says which applied). */
export function readContentOverrides(): Partial<ContentBundle> | null {
  const s = parseStored(readStored());
  if (!s) return null;
  const legacy = s.format === undefined;
  const tables = legacy ? s : isObj(s.tables) ? s.tables : {};
  const out: Partial<Record<ContentKey, unknown>> = {};
  for (const k of CONTENT_KEYS) {
    const e = tables[k];
    const data = legacy ? e : isObj(e) ? e.data : undefined;
    if (data !== undefined) out[k] = data;
  }
  return Object.keys(out).length ? (out as Partial<ContentBundle>) : null;
}
/**
 * Store edited tables, each with the stamp of the shipped table it was made from. Tables equal to
 * the shipped ones are left out, and the stored set is replaced as a whole: a table not given is
 * no longer overridden. Takes effect on the next load.
 */
export function writeContentOverrides(tables: Partial<ContentBundle>) {
  const stored: Partial<Record<ContentKey, { stamp: string; data: unknown }>> = {};
  for (const k of CONTENT_KEYS) {
    const data = tables[k];
    if (data !== undefined && !sameAsShipped(k, data)) stored[k] = { stamp: STAMP[k], data };
  }
  try {
    if (Object.keys(stored).length)
      localStorage.setItem(CONTENT_KEY, JSON.stringify({ format: CONTENT_FORMAT, tables: stored }));
    else localStorage.removeItem(CONTENT_KEY);
    return true;
  } catch {
    return false;
  }
}
export function clearContentOverrides() {
  try {
    localStorage.removeItem(CONTENT_KEY);
  } catch {
    /* ignore */
  }
}

const ID = /^[a-z0-9_]+$/;
const CARGO_CLASSES: string[] = ['liquid', 'mineral', 'bulk', 'people'];
const LOCO_TYPES: string[] = ['steam', 'diesel', 'electric'];
/** station level tables with one value per level */
const PER_LEVEL = [
  'capacity',
  'loadRate',
  'platforms',
  'production',
  'staple',
  'upgradeCostMul',
  'spriteByLevel',
  'crew',
] as const;
const RARITY_NUMBERS = ['weight', 'rewardMul', 'amountMul', 'deadlineMul'] as const;

function isCost(c: unknown) {
  return isObj(c) && Object.values(c).every((v) => typeof v === 'number' && v >= 0);
}
/** The entries of a list table; a problem when it is not a list of objects. */
function rows<T>(v: unknown, what: string, out: string[]): T[] {
  if (!Array.isArray(v)) {
    out.push(`${what}: must be a list`);
    return [];
  }
  const ok = v.filter(isObj);
  if (ok.length < v.length) out.push(`${what}: every entry must be an object`);
  return ok as T[];
}
/**
 * A vehicle's own length, which `vehicleSpec` takes over its size's: absent, or a number of tiles
 * within `OWN_LENGTH`.
 */
function checkLength(v: { id: unknown; length?: unknown }, what: string, out: string[]) {
  const n = v.length;
  if (n === undefined || (typeof n === 'number' && n >= OWN_LENGTH.min && n <= OWN_LENGTH.max))
    return;
  const got = typeof n === 'number' ? String(n) : JSON.stringify(n);
  out.push(
    `${what} ${String(v.id)}: length must be between ${OWN_LENGTH.min} and ${OWN_LENGTH.max} tiles, not ${got}`,
  );
}
function checkIds(list: { id: unknown }[], what: string, out: string[]) {
  const seen = new Set<unknown>();
  for (const x of list) {
    if (typeof x.id !== 'string' || !ID.test(x.id)) out.push(`${what}: bad id "${String(x.id)}"`);
    if (seen.has(x.id)) out.push(`${what}: duplicate id "${String(x.id)}"`);
    seen.add(x.id);
  }
}
/** Ids a list table offers the tables that refer to it (none when it is malformed). */
function idSet(v: unknown) {
  const out = new Set<string>();
  if (Array.isArray(v)) for (const x of v) if (isObj(x) && typeof x.id === 'string') out.add(x.id);
  return out;
}

interface Refs {
  cargo: Set<string>;
}
/**
 * One table's checks. They take the table as unknown data and never assume its shape. A problem
 * about a reference belongs to the table that holds it, and tables refer only to tables before
 * them in `CONTENT_KEYS`.
 */
type Check = (t: unknown, ref: Refs, out: string[]) => void;

const NEAR_KINDS: string[] = ['fresh water', 'lake', 'desert', 'rock'];
const CONDITIONS: string[] = ['night', 'storm'];
const BIOME_IDS = new Set(biomeJson.map((b) => b.id));
const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const isChance = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1;
const isPositive = (v: unknown): v is number => typeof v === 'number' && v > 0;

/** A landmark's site rule: a known kind with the numbers and names its kind takes. */
function siteProblems(r: unknown): string[] {
  if (!isObj(r)) return ['rule must be an object'];
  const out: string[] = [];
  const reach = () => {
    if (!isInt(r.r, 0, 8)) out.push('rule: r must be a whole number from 0 to 8');
  };
  const climate = (c: unknown) => {
    if (typeof c !== 'string' || !BIOME_IDS.has(c))
      out.push(`rule: unknown climate "${String(c)}"`);
  };
  switch (r.kind) {
    case 'climateAll':
      climate(r.climate);
      break;
    case 'near':
      if (typeof r.what !== 'string' || !NEAR_KINDS.includes(r.what))
        out.push(`rule: near needs one of ${NEAR_KINDS.join(', ')}`);
      reach();
      break;
    case 'forestCount':
      if (!isInt(r.n, 1, 81)) out.push('rule: n must be a whole number from 1 to 81');
      reach();
      break;
    case 'levelAtLeast':
      if (!isInt(r.n, 1, MAX_LEVEL))
        out.push(`rule: n must be a whole number from 1 to ${MAX_LEVEL}`);
      break;
    case 'cliff':
      if (!isInt(r.levels, 1, MAX_LEVEL))
        out.push(`rule: levels must be a whole number from 1 to ${MAX_LEVEL}`);
      reach();
      break;
    case 'fourClimates':
      if (!Array.isArray(r.climates) || !r.climates.length) out.push('rule: climates needs a list');
      else r.climates.forEach(climate);
      reach();
      break;
    case 'none':
      break;
    default:
      out.push(`unknown site rule kind "${String(r.kind)}"`);
  }
  return out;
}

/** An amount map that names only known cargo. */
function cargoMapProblems(c: unknown, what: string, ref: Refs): string[] {
  if (!isCost(c)) return [`${what} must be a resource map`];
  return Object.keys(c as Cost)
    .filter((k) => !ref.cargo.has(k))
    .map((k) => `unknown cargo "${k}" in ${what}`);
}

/** One landmark effect: a known kind with its amounts and cargo. */
function effectProblems(e: unknown, ref: Refs): string[] {
  if (!isObj(e)) return ['effect must be an object'];
  const out: string[] = [];
  const cargo = (c: unknown, what: string) => {
    if (typeof c !== 'string' || !ref.cargo.has(c))
      out.push(`unknown cargo "${String(c)}" in ${what}`);
  };
  switch (e.kind) {
    case 'grant':
      if (e.money === undefined && e.cargo === undefined) out.push('grant needs money or cargo');
      if (e.money !== undefined && !isPositive(e.money)) out.push('grant: money must be positive');
      if (e.cargo !== undefined) out.push(...cargoMapProblems(e.cargo, 'grant cargo', ref));
      break;
    case 'produce': {
      cargo(e.cargo, 'produce');
      if (!isPositive(e.perDay)) out.push('produce: perDay must be positive');
      const c = e.consumes;
      if (c !== undefined) {
        if (!isObj(c)) out.push('produce: consumes needs a cargo and perDay');
        else {
          cargo(c.cargo, 'produce consumes');
          if (!isPositive(c.perDay)) out.push('produce: consumes perDay must be positive');
        }
      }
      break;
    }
    case 'attraction':
      if (!isPositive(e.perDay)) out.push('attraction: perDay must be positive');
      break;
    case 'boost':
      if (!isPositive(e.strength)) out.push('boost: strength must be positive');
      break;
    default:
      out.push(`unknown effect kind "${String(e.kind)}"`);
  }
  return out;
}

const CHECKS: Record<ContentKey, Check> = {
  locomotives(t, _ref, out) {
    const locos = rows<LocoDef>(t, 'locomotives', out);
    checkIds(locos, 'locomotive', out);
    for (const l of locos) {
      if (!LOCO_TYPES.includes(l.type)) out.push(`locomotive ${l.id}: bad type "${l.type}"`);
      if (l.type !== 'electric' && !(l.fuelCap && l.fuelPerTile))
        out.push(`locomotive ${l.id}: needs fuelCap and fuelPerTile`);
      if (l.type === 'steam' && !(l.waterCap && l.waterPerTile))
        out.push(`locomotive ${l.id}: needs waterCap and waterPerTile`);
      if (l.type === 'electric' && !l.powerPerTile && !l.rodsPerWeek)
        out.push(`locomotive ${l.id}: needs powerPerTile`);
      checkLength(l, 'locomotive', out);
    }
    // a retired model is never handed out, so it cannot be the one a new game starts with
    if (!locos.some((l) => l.starter && l.retired !== true)) out.push('no starter locomotive');
  },
  wagons(t, _ref, out) {
    const wagons = rows<WagonDef>(t, 'wagons', out);
    checkIds(wagons, 'wagon', out);
    for (const w of wagons) {
      if (!CARGO_CLASSES.includes(w.carries)) out.push(`wagon ${w.id}: bad class "${w.carries}"`);
      // the body geometry is shared, so a wagon that carries a length is held to the same range
      checkLength(w, 'wagon', out);
    }
    if (!wagons.some((w) => w.starter && w.retired !== true)) out.push('no starter wagon');
  },
  cargo(t, _ref, out) {
    checkIds(rows<CargoDef>(t, 'cargo', out), 'cargo', out);
  },
  stations(t, ref, out) {
    if (!isObj(t)) {
      out.push('stations: needs levels and defs');
      return;
    }
    const defs = rows<StationDef>(t.defs, 'stations', out);
    checkIds(defs, 'station', out);
    for (const s of defs) {
      if (!isCost(s.cost)) out.push(`station ${s.id}: cost must be a resource map`);
      if (!Array.isArray(s.accepts)) out.push(`station ${s.id}: accepts must be a list`);
      else
        for (const c of s.accepts)
          if (!ref.cargo.has(c)) out.push(`station ${s.id}: unknown cargo "${c}"`);
      if (!Array.isArray(s.produces)) out.push(`station ${s.id}: produces must be a list`);
      else
        for (const p of s.produces as unknown[]) {
          const c = isObj(p) ? p.cargo : undefined;
          if (typeof c !== 'string' || !ref.cargo.has(c))
            out.push(`station ${s.id}: unknown cargo "${String(c)}"`);
        }
      const ground: unknown = s.standOn;
      if (
        ground !== undefined &&
        !(
          Array.isArray(ground) &&
          ground.length &&
          ground.every((t) => (STAND_ON as readonly unknown[]).includes(t))
        )
      )
        out.push(`station ${s.id}: standOn must list some of ${STAND_ON.join(', ')}`);
      if (s.staple !== undefined && typeof s.staple !== 'boolean')
        out.push(`station ${s.id}: staple must be true or false`);
      if (s.needsWater !== undefined && typeof s.needsWater !== 'boolean')
        out.push(`station ${s.id}: needsWater must be true or false`);
      if (s.jetty !== undefined && !(Number.isInteger(s.jetty) && (s.jetty as number) >= 1))
        out.push(`station ${s.id}: jetty must be a whole number of tiles, 1 or more`);
      for (const p of spanProblems(s)) out.push(`station ${s.id}: ${p}`);
      for (const p of doorProblems(s)) out.push(`station ${s.id}: ${p}`);
    }
    const lv = t.levels;
    if (!isObj(lv)) {
      out.push('station levels: missing');
      return;
    }
    for (const k of PER_LEVEL) {
      const v = lv[k];
      if (
        !Array.isArray(v) ||
        v.length !== MAX_LEVEL ||
        v.some((x) => typeof x !== 'number' || !Number.isFinite(x))
      )
        out.push(`station levels: ${k} needs ${MAX_LEVEL} values`);
    }
  },
  events(t, _ref, out) {
    if (!isObj(t)) {
      out.push('events: missing configuration');
      return;
    }
    const rate: unknown = t.rate;
    if (!isObj(rate) || !isPositive(rate.perDay)) out.push('events: rate.perDay must be positive');
    else if (!isPositive(rate.firstDay) || !isPositive(rate.cooldownDays))
      out.push('events: rate.firstDay and rate.cooldownDays must be positive');
    const list = rows<EventDef>(t.events, 'events', out);
    checkIds(list, 'event', out);
    const L = EVENT_LIMITS;
    const within = (v: unknown, lo: number, hi: number) =>
      typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
    for (const ev of list) {
      const at = (p: string) => out.push(`event ${ev.id}: ${p}`);
      if (!isPositive(ev.weight)) at('weight must be positive');
      if (ev.cooldownDays !== undefined && !isPositive(ev.cooldownDays))
        at('cooldownDays must be positive');
      const when: Record<string, unknown> = isObj(ev.when) ? ev.when : {};
      if (!isObj(ev.when)) at('needs a when');
      const needs = Array.isArray(when.needs) ? (when.needs as string[]) : [];
      for (const n of needs)
        if (
          !(EVENT_NEEDS as readonly string[]).includes(n) ||
          (SITUATION_NEEDS as readonly string[]).includes(n)
        )
          at(`unknown need "${n}"`);
      for (const w of (when.weather as string[] | undefined) ?? [])
        if (!(EVENT_WEATHER as readonly string[]).includes(w)) at(`unknown weather "${w}"`);
      if (!Array.isArray(ev.choices) || ev.choices.length < 2 || ev.choices.length > 3) {
        at('needs two or three choices');
        continue;
      }
      const free = (c: EventChoiceDef) =>
        Array.isArray(c.effects) &&
        !c.effects.some((e) => e.kind === 'money' && (e.amount ?? 0) < 0);
      if (!ev.choices.some(free)) at('needs a choice that costs nothing');
      checkIds(ev.choices, `event ${ev.id} choice`, out);
      for (const c of ev.choices) {
        if (!Array.isArray(c.effects)) {
          at(`choice ${c.id} needs a list of effects`);
          continue;
        }
        for (const e of c.effects) {
          const bad = (p: string) => at(`choice ${c.id}: ${e.kind}: ${p}`);
          const needsOf = (...k: EventNeed[]) => k.some((x) => needs.includes(x));
          switch (e.kind) {
            case 'money':
              if (!within(e.amount, -100000, 100000) || !e.amount)
                bad('amount must be a non-zero number');
              break;
            case 'contractPayout':
              if (!within(e.mul, L.payoutMin, L.payoutMax)) bad('mul out of bounds');
              if (!needsOf('openOffer', 'openContract')) bad('needs openOffer or openContract');
              break;
            case 'contractTime':
              if (!within(e.days, L.timeMin, L.timeMax)) bad('days out of bounds');
              if (!needsOf('openOffer', 'openContract')) bad('needs openOffer or openContract');
              break;
            case 'offerContract':
              if (!within(e.payoutMul, 1, L.bonusMax)) bad('payoutMul out of bounds');
              break;
            case 'townPassengers':
            case 'stationRate':
            case 'trainSpeed':
              if (!within(e.mul, L.mulMin, L.mulMax)) bad('mul out of bounds');
              if (!within(e.days, 0.1, L.maxDays)) bad('days out of bounds');
              if (e.kind === 'townPassengers' && !needsOf('townStation')) bad('needs townStation');
              if (e.kind === 'stationRate' && !needsOf('producer')) bad('needs producer');
              break;
            case 'note':
              break;
            default:
              bad('unknown effect kind');
          }
        }
      }
    }
  },
  situations(t, _ref, out) {
    if (!isObj(t)) {
      out.push('situations: missing configuration');
      return;
    }
    const rate: unknown = t.rate;
    if (!isObj(rate) || !isPositive(rate.firstDay) || !isPositive(rate.cooldownDays))
      out.push('situations: rate.firstDay and rate.cooldownDays must be positive');
    else if (!isInt(rate.maxRunning, 1, 3))
      out.push('situations: rate.maxRunning must be a whole number from 1 to 3');
    const list = rows<SituationDef>(t.situations, 'situations', out);
    checkIds(list, 'situation', out);
    const ids = new Set(list.map((d) => d.id));
    const L = SITUATION_LIMITS;
    /** a nested list's object rows; a non-object row is reported and skipped, never read */
    const objs = <T>(v: unknown, what: string): T[] => {
      if (!Array.isArray(v)) return [];
      const ok = v.filter(isObj);
      if (ok.length < v.length) out.push(`${what}: every entry must be an object`);
      return ok as T[];
    };
    const within = (v: unknown, lo: number, hi: number) =>
      typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
    const NEED_OF: Record<string, string> = { line: 'station', bridge: 'bridge', depot: 'depot' };
    /** the effect kinds each list may hold, and whether they are held (no `days`) or timed */
    const KINDS: Record<string, { kinds: readonly string[]; held: boolean }> = {
      while: { kinds: ['trainSpeed', 'lineSlow', 'townPassengers'], held: true },
      approach: { kinds: ['trainSpeed', 'lineSlow', 'townPassengers'], held: true },
      onStart: { kinds: ['setWeather', 'trainSpeed', 'townPassengers', 'note'], held: false },
      stage: { kinds: SITUATION_EFFECT_KINDS, held: false },
      clear: { kinds: SITUATION_EFFECT_KINDS.filter((k) => k !== 'progress'), held: false },
      fail: { kinds: SITUATION_FAIL_KINDS, held: false },
    };
    for (const d of list) {
      const at = (p: string) => out.push(`situation ${d.id}: ${p}`);
      if (!isPositive(d.perDay)) at('perDay must be positive');
      if (!isPositive(d.cooldownDays)) at('cooldownDays must be positive');
      if (!within(d.deadlineDays, 0.5, L.maxDays))
        at(`deadlineDays must be from 0.5 to ${L.maxDays}`);
      for (const [w, v] of Object.entries(d.perDayInWeather ?? {})) {
        if (!(EVENT_WEATHER as readonly string[]).includes(w)) at(`unknown weather "${w}"`);
        if (!isPositive(v)) at(`perDayInWeather ${w} must be positive`);
      }
      const when: Record<string, unknown> = isObj(d.when) ? d.when : {};
      if (!isObj(d.when)) at('needs a when');
      const needs = Array.isArray(when.needs) ? (when.needs as string[]) : [];
      for (const n of needs)
        if (!(EVENT_NEEDS as readonly string[]).includes(n)) at(`unknown need "${n}"`);
      for (const w of (when.weather as string[] | undefined) ?? [])
        if (!(EVENT_WEATHER as readonly string[]).includes(w)) at(`unknown weather "${w}"`);
      const place: Record<string, unknown> = isObj(d.place) ? d.place : {};
      const pk = place.kind;
      if (typeof pk !== 'string' || !(SITUATION_PLACES as readonly string[]).includes(pk))
        at(`place.kind must be one of ${SITUATION_PLACES.join(', ')}`);
      else if (!needs.includes(NEED_OF[pk] as EventNeed)) at(`place ${pk} needs "${NEED_OF[pk]}"`);
      if (place.radius !== undefined && !isInt(place.radius, 1, 20))
        at('place.radius must be a whole number from 1 to 20');
      const effects = (list_: unknown, name: string, where: string, choice = false) => {
        const rule = KINDS[name];
        if (!Array.isArray(list_)) {
          at(`${where} needs a list of effects`);
          return;
        }
        for (const e of list_ as SituationEffect[]) {
          const bad = (p: string) => at(`${where}: ${String(e?.kind)}: ${p}`);
          if (!isObj(e) || !rule.kinds.includes(e.kind)) {
            bad('not allowed here');
            continue;
          }
          const timed = () => {
            if (rule.held) {
              if (e.days !== undefined) bad('a held effect has no days');
            } else if (!within(e.days, 0.1, L.maxDays)) bad('days out of bounds');
          };
          switch (e.kind) {
            case 'money':
              if (name === 'clear') {
                if (!within(e.amount, 1, L.clearMoneyMax))
                  bad(`amount must be 1 to ${L.clearMoneyMax}`);
              } else if (!within(e.amount, -100000, 100000) || !e.amount)
                bad('amount must be a non-zero number');
              break;
            case 'offerContract':
              if (!within(e.payoutMul, 1, L.bonusMax)) bad('payoutMul out of bounds');
              break;
            case 'townPassengers':
            case 'trainSpeed':
            case 'lineSlow':
              if (!within(e.mul, L.mulMin, L.mulMax)) bad('mul out of bounds');
              timed();
              if (e.kind === 'lineSlow' && pk === 'depot') bad('a depot has no line to slow');
              break;
            case 'setWeather':
              if (e.weather !== 'rain' && e.weather !== 'fog') bad('weather must be rain or fog');
              if (!within(e.intensity, 0.05, 1)) bad('intensity must be from 0.05 to 1');
              if (!within(e.days, 0.1, L.maxDays)) bad('days out of bounds');
              break;
            case 'progress':
              if (!within(e.amount, -L.progressMax, L.progressMax) || !e.amount)
                bad(`amount must be a non-zero number within ${L.progressMax}`);
              break;
            case 'note':
              break;
          }
        }
        void choice;
      };
      effects(d.while, 'while', 'while');
      effects(d.onStart ?? [], 'onStart', 'onStart');
      effects(d.clear, 'clear', 'clear');
      effects(d.fail, 'fail', 'fail');
      const apps = objs<SituationApproachDef>(d.approaches, `situation ${d.id} approaches`);
      if (apps.length < 2 || apps.length > 3) at('needs two or three approaches');
      checkIds(apps, `situation ${d.id} approach`, out);
      for (const a of apps) {
        if (!(typeof a.cost === 'number' && a.cost >= 0)) at(`approach ${a.id}: cost must be >= 0`);
        if (!isPositive(a.perDay)) at(`approach ${a.id}: perDay must be positive`);
        if (a.minAge !== undefined && !isInt(a.minAge, 0, 10))
          at(`approach ${a.id}: minAge must be a whole number`);
        effects(a.effects ?? [], 'approach', `approach ${a.id}`);
      }
      if (!apps.some((a) => a.cost === 0)) at('needs an approach that costs nothing');
      const stages = objs<SituationStageDef>(d.stages, `situation ${d.id} stages`);
      if (!Array.isArray(d.stages)) at('stages must be a list');
      let prev = 0;
      for (const [i, st] of stages.entries()) {
        const sat = (p: string) => at(`stage ${i + 1}: ${p}`);
        if (!isInt(st.at, 1, 99) || st.at <= prev) sat('at must rise, whole numbers from 1 to 99');
        prev = st.at;
        const ch = objs<SituationChoiceDef>(st.choices, `situation ${d.id} stage ${i + 1} choices`);
        if (ch.length < 2 || ch.length > 3) sat('needs two or three choices');
        checkIds(ch, `situation ${d.id} stage ${i + 1} choice`, out);
        const free = (c: SituationChoiceDef) =>
          Array.isArray(c.effects) &&
          !c.effects.some((e) => e.kind === 'money' && (e.amount ?? 0) < 0);
        if (!ch.some(free)) sat('needs a choice that costs nothing');
        for (const c of ch) effects(c.effects, 'stage', `stage ${i + 1} choice ${c.id}`, true);
      }
      for (const n of objs<SituationNextDef>(d.next, `situation ${d.id} next`)) {
        if (!ids.has(n.id)) at(`next: unknown situation "${n.id}"`);
        if (n.on !== 'clear' && n.on !== 'fail' && n.on !== 'any')
          at(`next ${n.id}: on must be clear, fail or any`);
        if (!within(n.chance, 0.001, 1)) at(`next ${n.id}: chance must be above 0, at most 1`);
        if (!within(n.delayDays, 0, L.maxDays)) at(`next ${n.id}: delayDays out of bounds`);
      }
      if (!Array.isArray(d.next)) at('next must be a list');
    }
  },
  contracts(t, _ref, out) {
    if (!isObj(t)) {
      out.push('contracts: missing configuration');
      return;
    }
    checkIds(
      rows<ContractTemplate>(t.templates, 'contract templates', out),
      'contract template',
      out,
    );
    const rarities = rows<ContractRarityDef>(t.rarities, 'contract rarities', out);
    checkIds(rarities, 'contract rarity', out);
    for (const r of rarities)
      for (const k of RARITY_NUMBERS)
        if (!(typeof r[k] === 'number' && r[k] >= 0))
          out.push(`contract rarity ${r.id}: ${k} must be >= 0`);
  },
  decor(t, _ref, out) {
    const decor = rows<DecorDef>(t, 'decor', out);
    checkIds(decor, 'decor', out);
    for (const d of decor) {
      if (!isCost(d.cost)) out.push(`decor ${d.id}: cost must be a resource map`);
      for (const p of doorProblems(d)) out.push(`decor ${d.id}: ${p}`);
    }
  },
  buildings(t, ref, out) {
    const list = rows<BuildingDef>(t, 'buildings', out);
    checkIds(list, 'building', out);
    for (const bd of list) {
      if (!Number.isFinite(bd.perWeek) || bd.perWeek < 0)
        out.push(`building ${bd.id}: perWeek must be non-negative`);
      if (!isCost(bd.cost)) out.push(`building ${bd.id}: cost must be a resource map`);
      for (const p of spanProblems(bd)) out.push(`building ${bd.id}: ${p}`);
      for (const p of doorProblems(bd)) out.push(`building ${bd.id}: ${p}`);
      if (bd.bridge?.maxLine !== undefined && typeof bd.bridge.maxLine !== 'string')
        out.push(`building ${bd.id}: bridge maxLine must be a line id`);
      const recipe = (r: unknown, what: string) => {
        if (!isObj(r) || !isObj(r.in) || !isObj(r.out)) {
          out.push(`building ${bd.id}: ${what} needs in and out`);
          return;
        }
        for (const k of Object.keys(r.in))
          if (!ref.cargo.has(k) && k !== 'power')
            out.push(`building ${bd.id}: unknown input "${k}"`);
        for (const k of Object.keys(r.out))
          if (!ref.cargo.has(k) && k !== 'power')
            out.push(`building ${bd.id}: unknown output "${k}"`);
      };
      recipe(bd.recipe, 'recipe');
      if (bd.simpleRecipe !== undefined) recipe(bd.simpleRecipe, 'simpleRecipe');
      if (bd.switches === undefined) continue;
      if (!Array.isArray(bd.switches) || !bd.switches.every(isObj)) {
        out.push(`building ${bd.id}: switches must be a list of recipes`);
        continue;
      }
      checkIds(bd.switches, `building ${bd.id} switch`, out);
      for (const sw of bd.switches) {
        recipe(sw, `switch ${sw.id}`);
        if (sw.simple !== undefined && sw.simple !== false)
          recipe(sw.simple, `switch ${sw.id} simple`);
        if (!isInt(sw.fromLevel, 1, MAX_LEVEL))
          out.push(
            `building ${bd.id}: switch ${sw.id} fromLevel must be a whole number from 1 to ${MAX_LEVEL}`,
          );
      }
    }
  },
  track(t, _ref, out) {
    const pieces = isObj(t) ? t.pieces : undefined;
    if (!isObj(pieces)) {
      out.push('track: missing pieces');
      return;
    }
    for (const [k, p] of Object.entries(pieces))
      if (!isObj(p) || !isCost(p.cost)) out.push(`track ${k}: cost must be a resource map`);
    for (const k of Object.keys(trackJson.pieces))
      if (!pieces[k]) out.push(`track: missing piece "${k}"`);
    const road = isObj(t) ? t.road : undefined;
    if (!isObj(road) || !isCost(road.cost)) out.push('track: road cost must be a resource map');
  },
  crafting(t, ref, out) {
    if (!isObj(t)) {
      out.push('crafting: missing configuration');
      return;
    }
    const cr = t as unknown as CraftingConfig;
    const kinds: CraftKind[] = ['loco', 'wagon'];
    const sizes: VehicleSize[] = ['small', 'medium', 'large'];
    const craftRarities: CraftRarity[] = ['N', 'R', 'SR', 'SSR', 'L'];
    for (const k of kinds) {
      const prices = cr.unlockPrice?.[k];
      if (!Array.isArray(prices) || prices.length < 3 || prices.some((p) => !(p >= 0)))
        out.push(`crafting: unlockPrice.${k} needs three non-negative prices`);
      for (const s of sizes)
        if (!isCost(cr.instanceCost?.[k]?.[s]))
          out.push(`crafting: instanceCost.${k}.${s} must be a resource map`);
      if (!(cr.starterCopies?.[k] >= 0)) out.push(`crafting: starterCopies.${k} must be >= 0`);
    }
    for (const r of craftRarities) {
      if (!(cr.rarityWeight?.[r] >= 0)) out.push(`crafting: rarityWeight.${r} must be >= 0`);
      if (!(cr.rarityCostMul?.[r] >= 0)) out.push(`crafting: rarityCostMul.${r} must be >= 0`);
      const f = cr.failChance?.[r];
      if (!(f >= 0 && f <= 1)) out.push(`crafting: failChance.${r} must be between 0 and 1`);
    }
    if (!(cr.cardsPerDraw >= 1)) out.push('crafting: cardsPerDraw must be at least 1');
    if (!(cr.ownedWeight >= 0)) out.push('crafting: ownedWeight must be >= 0');
    if (!(cr.failRefund >= 0 && cr.failRefund <= 1))
      out.push('crafting: failRefund must be between 0 and 1');
    if (!isCost(cr.ownedRefund)) out.push('crafting: ownedRefund must be a resource map');
    else
      for (const k of Object.keys(cr.ownedRefund))
        if (!ref.cargo.has(k)) out.push(`crafting: unknown refund resource "${k}"`);
  },
  houses(t, _ref, out) {
    const hc = t as HouseConfig;
    if (
      !isObj(hc) ||
      !Array.isArray(hc.capacity) ||
      !hc.capacity.length ||
      hc.capacity.some((v) => !(v > 0))
    )
      out.push('houses: capacity needs one positive value per level');
    else if (!Array.isArray(hc.upgradeCost) || hc.upgradeCost.length < hc.capacity.length - 1)
      out.push('houses: upgradeCost needs one entry per level above the first');
    else {
      for (const c of hc.upgradeCost)
        if (!isCost(c)) out.push('houses: upgradeCost must be resource maps');
      for (const k of ['constructionDays', 'growthDays', 'autoUpgradeDays'] as const)
        if (!(hc[k] > 0)) out.push(`houses: ${k} must be positive`);
    }
  },
  landmarks(t, ref, out) {
    const list = rows<LandmarkDef>(t, 'landmarks', out);
    checkIds(list, 'landmark', out);
    let bands = 0;
    for (const lm of list) {
      const at = (p: string) => out.push(`landmark ${lm.id}: ${p}`);
      if (!isInt(lm.w, 1, 5) || !isInt(lm.d, 1, 5))
        at('footprint sides must be whole numbers from 1 to 5');
      if (!isChance(lm.target)) at('target must be between 0 and 1');
      const roll: unknown = lm.roll;
      const site: unknown = lm.siteChance;
      if ((roll === undefined) === (site === undefined))
        at('needs a roll or a siteChance, and not both');
      if (roll !== undefined && !isChance(roll)) at('roll must be between 0 and 1');
      else if (typeof roll === 'number') bands += roll;
      if (site !== undefined && !isChance(site)) at('siteChance must be between 0 and 1');
      for (const p of siteProblems(lm.rule)) at(p);
      const sv: unknown = lm.salvage;
      if (!isObj(sv)) at('salvage needs an effect');
      else {
        for (const p of effectProblems(sv.effect, ref)) at(`salvage ${p}`);
        // Salvage is one-time: only a grant runs there, the other kinds only run once restored.
        if (
          isObj(sv.effect) &&
          ['boost', 'attraction', 'produce'].includes(sv.effect.kind as string)
        )
          at('salvage effect must be a grant');
      }
      const rs: unknown = lm.restore;
      if (!isObj(rs)) {
        at('restore needs requirements and an effect');
        continue;
      }
      for (const p of cargoMapProblems(rs.needs, 'restore needs', ref)) at(p);
      if (isObj(rs.needs) && !Object.keys(rs.needs).length) at('restore needs something');
      if (rs.condition !== undefined && !CONDITIONS.includes(rs.condition as string))
        at(`unknown condition "${String(rs.condition)}"`);
      if ((rs.effect === undefined) === (rs.pick === undefined))
        at('restore needs an effect or a pick, and not both');
      if (rs.effect !== undefined)
        for (const p of effectProblems(rs.effect, ref)) at(`restore ${p}`);
      if (rs.pick !== undefined) {
        if (!Array.isArray(rs.pick) || rs.pick.length < 2)
          at('restore pick needs two or more effects');
        else {
          for (const e of rs.pick) for (const p of effectProblems(e, ref)) at(`restore ${p}`);
          // The player names a pick by its key (`pickKey` in the sim), so two alike cannot be told apart.
          const keys = rs.pick.map((e: unknown) =>
            isObj(e) && e.kind === 'produce'
              ? `produce:${String(e.cargo)}`
              : String(isObj(e) && e.kind),
          );
          if (new Set(keys).size < keys.length) at('restore pick has two effects alike');
        }
      }
    }
    if (bands > 1) out.push(`landmarks: roll bands add up to ${bands.toFixed(4)}, more than 1`);
  },
};

function failure(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

/** Problems per table; a check that throws becomes a problem of its own table. */
function tableProblems(b: ContentBundle): Map<ContentKey, string[]> {
  const ref: Refs = { cargo: idSet(b.cargo) };
  const found = new Map<ContentKey, string[]>();
  for (const k of CONTENT_KEYS) {
    const out: string[] = [];
    try {
      CHECKS[k](b[k], ref, out);
    } catch (e) {
      out.push(`${k}: check failed (${failure(e)})`);
    }
    if (out.length) found.set(k, out);
  }
  return found;
}

/**
 * Problems that would break the game if this bundle were applied. Empty means valid. Never
 * throws: a table of the wrong shape is reported, not dereferenced.
 */
export function validateContent(b: ContentBundle): string[] {
  try {
    if (!isObj(b)) return ['content: not a bundle'];
    return [...tableProblems(b).values()].flat();
  } catch (e) {
    return [`content: check failed (${failure(e)})`];
  }
}

type SetAsideEntry = ContentOverrideReport['setAside'][number];

/**
 * Replace an override read in the old whole-bundle format by what survives of it: the tables the
 * player edited, each stamped with today's shipped table and stored in the per-table format.
 * Edited tables that are set aside as invalid are kept like the others; the untouched copies of
 * shipped tables are gone, and when nothing else is left the stored value is removed. When the
 * write fails the old value stays stored, the session runs on the converted tables all the same
 * and the next load converts again.
 */
function rewriteLegacy(edited: Map<ContentKey, unknown>, untouched: ContentKey[]) {
  if (writeContentOverrides(Object.fromEntries(edited) as Partial<ContentBundle>))
    console.info(
      `[content] stored overrides converted from the old whole-bundle format: ${
        edited.size ? [...edited.keys()].join(', ') : 'no table was edited'
      } (${untouched.length} untouched ${untouched.length === 1 ? 'copy' : 'copies'} of shipped tables dropped)`,
    );
  else
    console.warn(
      '[content] stored overrides in the old whole-bundle format could not be rewritten; the old value stays stored and converts again next load',
    );
}

/**
 * The shipped bundle with every stored table that may apply: one stamped with the current shipped
 * table, that validates together with the others. A table stored in the old whole-bundle format
 * is first told apart by its hash: an untouched copy of the shipped table or of a past shipped
 * version (`PAST_SHIPPED`) is dropped, and only an edited table counts as stamped with today's
 * table. The stored value is then rewritten in the per-table format, with the edited tables
 * alone. A stored table of no table the bundle has (the gacha's) is passed over without a word.
 * Everything else is set aside, with a warning, and stays in storage until the editor next writes
 * or resets.
 */
function buildContent(): { bundle: ContentBundle; report: ContentOverrideReport } {
  const base = clone(DEFAULT_CONTENT);
  const report: ContentOverrideReport = { applied: [], setAside: [] };
  const raw = readStored();
  if (!raw) return { bundle: base, report };
  const stored = parseStored(raw);
  if (!stored) {
    console.warn('[content] stored overrides are unreadable; the shipped tables load');
    return { bundle: base, report };
  }

  const notes = new Map<ContentKey, string>();
  const setAside = (
    key: ContentKey,
    reason: SetAsideEntry['reason'],
    problems: string[],
    why: string,
  ) => {
    report.setAside.push({ key, reason, problems });
    notes.set(key, why);
  };
  const candidates = new Map<ContentKey, unknown>();
  /** A table stored while contracts paid tickets: one that only changed those is no edit now. */
  const fromTicketedBuild = (k: ContentKey, data: unknown) => {
    const table = k === 'contracts' ? withoutTicketFields(data) : data;
    if (!sameAsShipped(k, table)) candidates.set(k, table);
  };
  // The old whole-bundle format holds every table the editor saved, edited or not; only the
  // edited ones are candidates, the untouched copies of shipped tables are dropped.
  const legacy =
    stored.format === undefined ? CONTENT_KEYS.filter((k) => stored[k] !== undefined) : [];
  const untouched = legacy.filter((k) => isUntouchedCopy(k, stored[k]));
  if (stored.format === undefined) {
    for (const k of legacy) if (!untouched.includes(k)) fromTicketedBuild(k, stored[k]);
  } else if (stored.format !== CONTENT_FORMAT) {
    const tables = isObj(stored.tables) ? stored.tables : {};
    const problem = `unknown storage format ${JSON.stringify(stored.format)}`;
    for (const k of CONTENT_KEYS)
      if (tables[k] !== undefined) setAside(k, 'invalid', [problem], problem);
    if (!report.setAside.length)
      console.warn(
        `[content] stored overrides are unreadable (${problem}); the shipped tables load`,
      );
  } else if (!isObj(stored.tables)) {
    console.warn('[content] stored overrides hold no tables; the shipped tables load');
  } else {
    for (const k of CONTENT_KEYS) {
      const e = stored.tables[k];
      if (e === undefined) continue;
      if (!isObj(e) || typeof e.stamp !== 'string' || e.data === undefined) {
        const problem = `${k}: stored entry needs a stamp and data`;
        setAside(k, 'invalid', [problem], problem);
      } else if (ticketedEdit(k, e.stamp)) fromTicketedBuild(k, e.data);
      else if (e.stamp !== STAMP[k])
        setAside(k, 'stale', [], `made for shipped table ${e.stamp}, which is now ${STAMP[k]}`);
      else candidates.set(k, e.data);
    }
  }

  const order = (keys: ContentKey[]) => CONTENT_KEYS.filter((k) => keys.includes(k));
  const problemsWith = (keys: ContentKey[]) => {
    const b: Record<string, unknown> = { ...base };
    for (const k of keys) b[k] = candidates.get(k);
    return tableProblems(b as unknown as ContentBundle);
  };
  let applied = [...candidates.keys()];
  const invalid = new Map<ContentKey, string[]>();
  while (applied.length) {
    const found = problemsWith(applied);
    if (!found.size) break;
    // The first stored table with problems of its own: tables refer only to earlier ones, so a
    // broken table is caught before the tables that refer to it.
    let culprit = applied.find((k) => found.has(k));
    let problems = culprit ? found.get(culprit)! : [];
    if (!culprit) {
      // The problems sit in shipped tables: blame the stored table whose absence leaves fewest.
      const all = [...found.values()].flat();
      let fewest = Infinity;
      for (const k of applied) {
        const rest = [...problemsWith(applied.filter((x) => x !== k)).values()].flat();
        if (rest.length >= fewest) continue;
        fewest = rest.length;
        culprit = k;
        problems = all.filter((p) => !rest.includes(p));
      }
      if (!problems.length) problems = all;
    }
    invalid.set(culprit!, problems);
    applied = applied.filter((k) => k !== culprit);
  }
  // Give back every table that was caught only through another one.
  let gaveBack = true;
  while (gaveBack) {
    gaveBack = false;
    for (const k of order([...invalid.keys()])) {
      if (problemsWith([...applied, k]).size) continue;
      applied = order([...applied, k]);
      invalid.delete(k);
      gaveBack = true;
    }
  }
  for (const [k, problems] of invalid) setAside(k, 'invalid', problems, 'fails validation');
  if (legacy.length) rewriteLegacy(candidates, untouched);

  report.applied = order(applied);
  for (const k of report.applied)
    (base as unknown as Record<string, unknown>)[k] = candidates.get(k);
  report.setAside.sort((a, b) => CONTENT_KEYS.indexOf(a.key) - CONTENT_KEYS.indexOf(b.key));
  for (const s of report.setAside)
    console.warn(
      `[content] stored "${s.key}" override set aside (${s.reason}): ${notes.get(s.key)}`,
      ...(s.problems.length ? [s.problems] : []),
    );
  return { bundle: base, report };
}

/** Fill derived fields (wagon accept lists from cargo classes). */
/** A sprite set's turning wheels (LocoFit.wheels). */
export interface WheelFit {
  phases: number;
  cycle: number;
  integrated?: boolean;
  layer?: string;
}
/**
 * How a wagon's cargo overlay sits on its rendered model. The overlay is one heap, stack or set of logs
 * with a fixed footprint and floor height, drawn over the body: a deep wagon's heap would stand in front
 * of its wall and a long one would show a handful in its middle.
 */
export interface LoadFit {
  /** the model is closed on top (a covered hopper): no overlay, as under a roof it would float */
  none?: boolean;
  /** the heap is a picture of its own, made to this wagon's opening (`loadFrame`) */
  own?: boolean;
  /** world px the overlay is raised over a flat wagon's deck; negative in a well */
  lift?: number;
  /** how many overlays are laid along the body, `spacing` tiles apart centre to centre (default 1) */
  copies?: number;
  spacing?: number;
}
/** One vehicle's fit (engines and wagons): its length in tiles, whether its sprite is a rendered model, its smoke outlets. */
export interface LocoFit {
  tiles: number;
  sprite?: boolean;
  smoke?: { part: PartKind; along: number; up: number }[];
  lamps?: { part: PartKind; along: number; across: number; up: number }[];
  trucks?: Record<string, number[]>;
  truckOffsets?: Record<string, number>;
  wheels?: Record<string, WheelFit>;
  spriteFacings?: number;
  boxes?: Record<string, [number, number, number, number]>;
  load?: LoadFit;
}
/**
 * Fill each vehicle's rendered-model fields from the measured gear and fit tables (one table for
 * engines and wagons, keyed by id; the validator keeps the two id sets disjoint). A vehicle needs
 * both entries; without them it stays as its definition draws it (procedural sprite, size length).
 */
export function fillModels(
  b: Pick<ContentBundle, 'locomotives' | 'wagons'>,
  gears: Record<string, Gear>,
  fits: Record<string, LocoFit>,
) {
  // a fit that leaves a field out leaves no key behind: a row stays the same through JSON
  const set = <K extends keyof RenderedModelFields>(
    d: RenderedModelFields,
    field: K,
    value: RenderedModelFields[K],
  ) => {
    if (value !== undefined) d[field] = value;
  };
  const fill = (d: RenderedModelFields & { id: string }) => {
    const g = gears[d.id],
      f = fits[d.id];
    if (!g || !f) return null;
    d.gear = g;
    d.lengthTiles = f.tiles;
    d.spriteGear = f.sprite === true;
    set(d, 'truckSprites', f.trucks);
    set(d, 'truckOffsets', f.truckOffsets);
    set(d, 'wheels', f.wheels);
    set(d, 'spriteFacings', f.spriteFacings);
    set(d, 'boxes', f.boxes);
    set(d, 'load', f.load);
    return f;
  };
  for (const d of b.locomotives) {
    const f = fill(d);
    if (!f) continue;
    set(d, 'smoke', f.smoke);
    set(d, 'lamps', f.lamps);
  }
  for (const w of b.wagons) fill(w);
}
function finalize(b: ContentBundle): ContentBundle {
  // each vehicle's own running gear and length, where both are measured
  fillModels(
    b,
    gearJson as unknown as Record<string, Gear>,
    locoFitJson as unknown as Record<string, LocoFit>,
  );
  for (const w of b.wagons)
    w.accepts = b.cargo
      .filter((c) => c.class === w.carries && (!w.only || w.only.includes(c.id)))
      .map((c) => c.id);
  return b;
}

/** The name each translated entry has in the data; every other entry's name is its own. */
const DATA_NAME = new WeakMap<object, string>();
/** Each entry the language was laid over, with the fields as the data has them (`untranslate`). */
const LAID_OVER = new Map<object, Map<string, unknown>>();
/**
 * The name the data gives an entry, in English whatever the language on screen. What the world
 * keeps is made from this one (a station's default name, a contract's), and what depends on an
 * order does not move with the language (`Crafting.known`).
 */
export function dataName(def: { name: string }): string {
  return DATA_NAME.get(def) ?? def.name;
}
/** Lay a text over an entry, field by field: `keep` says which of the fields stay as they are. */
function translate(
  entry: object,
  text: Partial<Record<string, string>> | undefined,
  keep: (field: string) => boolean,
) {
  const row = entry as Record<string, unknown>;
  for (const [field, value] of Object.entries(text ?? {})) {
    if (value === undefined || keep(field)) continue;
    if (field === 'name' && !DATA_NAME.has(row)) DATA_NAME.set(row, row.name as string);
    let was = LAID_OVER.get(row);
    if (!was) LAID_OVER.set(row, (was = new Map()));
    if (!was.has(field)) was.set(field, row[field]);
    row[field] = value;
  }
}
type Texts = Partial<Record<string, Partial<Record<string, string>>>>;
/** A table outside the bundle, in the language on screen, by id (the biomes). */
export function translateRows(rows: { id: string }[], texts: Texts) {
  OUTSIDE_TABLES.push([rows, texts]);
  if (language() === 'hu') for (const r of rows) translate(r, texts[r.id], () => false);
}
/** The tables `translateRows` was given, to put the language on again. */
const OUTSIDE_TABLES: [{ id: string }[], Texts][] = [];
/** Take the language off every entry it was laid over: the data's own text is back. */
function untranslate() {
  for (const [row, was] of LAID_OVER)
    for (const [field, value] of was) (row as Record<string, unknown>)[field] = value;
  LAID_OVER.clear();
}
/**
 * Put the bundle in the language on screen, once, as the overrides were: every consumer sees one
 * consistent bundle for the session. A text an override changed stays the player's own, and an
 * entry the data does not know has no text here.
 */
function translated(b: ContentBundle): ContentBundle {
  if (language() !== 'hu') return b;
  const over = <T extends { id: string }>(rows: T[], shipped: T[], texts: Texts) => {
    const was = new Map(shipped.map((r) => [r.id, r as unknown as Record<string, unknown>]));
    for (const r of rows) {
      const old = was.get(r.id);
      if (!old) continue;
      const row = r as unknown as Record<string, unknown>;
      translate(r, texts[r.id], (field) => row[field] !== old[field]);
    }
  };
  const d = DEFAULT_CONTENT;
  over(b.locomotives, d.locomotives, HU_NAMES.locomotives);
  over(b.wagons, d.wagons, HU_NAMES.wagons);
  over(b.cargo, d.cargo, HU_NAMES.cargo);
  over(b.stations.defs, d.stations.defs, HU_NAMES.stations);
  over(b.buildings, d.buildings, HU_NAMES.buildings);
  over(b.decor, d.decor, HU_NAMES.decor);
  over(b.contracts.templates, d.contracts.templates, HU_NAMES.contractTemplates);
  over(b.contracts.rarities, d.contracts.rarities, HU_NAMES.contractRarities);
  const pieces: Texts = HU_NAMES.trackPieces;
  for (const [id, piece] of Object.entries(b.track.pieces)) {
    const old = d.track.pieces[id];
    if (old) translate(piece, pieces[id], () => piece.name !== old.name);
  }
  return b;
}

const loaded = buildContent();
const bundle = finalize(loaded.bundle);
finalize(DEFAULT_CONTENT);
/** The bundle as the data has it, in English: what the content editor edits and stores. */
export const sourceContent: ContentBundle = clone(bundle);
/** The live bundle every module reads from, in the language on screen. */
export const content: ContentBundle = translated(bundle);
// the names a text said before a language change is said again with (`retranslate`)
wordsFrom(() => [
  ...bundle.locomotives,
  ...bundle.wagons,
  ...bundle.cargo,
  ...bundle.stations.defs,
  ...bundle.buildings,
  ...bundle.decor,
  ...bundle.contracts.templates,
  ...bundle.contracts.rarities,
  ...Object.values(bundle.track.pieces),
]);
// the language changed: the same bundle, and the tables outside it, in the other language
onLanguage(() => {
  untranslate();
  translated(bundle);
  if (language() === 'hu')
    for (const [rows, texts] of OUTSIDE_TABLES)
      for (const r of rows) translate(r, texts[r.id], () => false);
});

/**
 * The landmark with this id, or undefined for one the content does not have. Never throws, so a
 * stored landmark of a kind the content dropped is simply not found.
 */
export function landmarkDef(id: string): LandmarkDef | undefined {
  return content.landmarks.find((l) => l.id === id);
}

/** What became of the stored overrides at load: which tables apply, which were set aside and why. */
export function contentOverrideReport(): ContentOverrideReport {
  return clone(loaded.report);
}
/** True when this session runs on at least one stored table. */
export function contentIsCustom() {
  return loaded.report.applied.length > 0;
}
