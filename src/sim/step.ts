// One simulation step and the starting stock, with the numbers they apply. Free of the renderer
// and the page so Node tests drive the same tick order the game runs: the game calls
// `SimStep.run` once per fixed step (`GameClock.run`) and keeps the drawing, toasts and sounds in
// the hooks it passes in.

import { rules, daySeconds } from './rules';
import { gameMode } from './gameMode';
import { pieceCost, type TrackKind } from '../world/track';
import { tickBuildings, type Building } from './buildings';
import { AGE_CHECKS_PER_DAY, type AgeSnapshot } from './ages';
import type { GameClock } from './time';
import type { House, HouseRegistry } from './houses';
import type { TownCouncil } from './council';
import type { Builder } from './build';
import type { Station } from './stations';
import type { Fleet } from './fleet';
import type { PeopleSim } from './people';
import type { Weather } from './weather';
import type { ContractBoard } from './contracts';
import type { TradeDesk } from './trade';
import type { Economy } from './economy';
import type { Catenary } from './catenary';
import type { Roads } from './roads';
import { CrossingWatch } from './crossings';
import type { ResourceStore } from './stores';
import type { RegionState } from '../world/regions';

/**
 * Production multiplier of a station or works while the crews at its store starve (`Store.famine`,
 * set by `StoreRegistry.tickUpkeep`).
 */
export const FAMINE_PRODUCTION_MUL = 0.5;
/** Speed multiplier of a hungry train (`Train.hungry`), on top of the weather's. */
export { FAMINE_SPEED_MUL } from './trains';
/**
 * Reach of a passenger station in tiles, as Chebyshev distance from its anchor tile: the residents
 * of finished houses (`progress >= 1`) this close are its passengers.
 */
export const PASSENGER_CATCHMENT = 7;
/** Game seconds between two calls of the city hook (the game redraws its town tiles). */
export const CITY_CHECK_SECONDS = 10;
export { AGE_CHECKS_PER_DAY };

/**
 * Track pieces of the regular class the starting wood, stone and iron pay for (spec §16): about
 * fifty straights, a handful of curves and a switch. The order is the order they are summed in.
 */
export const START_TRACK: readonly (readonly [TrackKind, number])[] = [
  ['straight', 50],
  ['curve', 6],
  ['switch', 1],
];
/**
 * Straights paid for on top of START_TRACK on Normal: the first yards stand where their ground is,
 * so the first lines are longer. The author's call (2026-12-25), over "two small trains, not three".
 */
export const GROUND_STRAIGHTS = 50;
/** Wood, stone and iron on top of the track: the first stations and works, and two small trains. */
export const START_CRAFT = { wood: 120, stone: 90, iron: 5 } as const;
/**
 * Supplies a new game starts with, not scaled by `rules.startingResourceScale` (coal and water by
 * `rules.startSuppliesMul`).
 */
export const START_SUPPLIES = { water: 1200, wheat: 300, food: 600, coal: 400 } as const;

/**
 * Starting goods for a brand-new game, before `rules.startStock` scaling. Wood, stone and
 * iron are what START_TRACK (and on Normal GROUND_STRAIGHTS) costs at the current track prices plus
 * START_CRAFT, multiplied by `rules.startingResourceScale` and rounded; START_SUPPLIES follow as they are.
 */
export function startStock(): Record<string, number> {
  const sum = (k: keyof typeof START_CRAFT) => {
    let n = 0;
    for (const [kind, count] of START_TRACK) n += (pieceCost(kind, 'branch')[k] ?? 0) * count;
    if (gameMode() === 'normal') n += (pieceCost('straight', 'branch')[k] ?? 0) * GROUND_STRAIGHTS;
    return n + START_CRAFT[k];
  };
  const s = rules.startingResourceScale;
  // coal and water: `rules.startSuppliesMul` (Easy starts with twice as much)
  const supplies = Object.fromEntries(
    Object.entries(START_SUPPLIES).map(([k, n]) => [
      k,
      k === 'coal' || k === 'water' ? Math.round(n * rules.startSuppliesMul) : n,
    ]),
  );
  // Easy's farms hand their goods to the shared pile and the contract trains load from that pile:
  // the 300 wheat it would start with paid for a dozen contracts in the first three days (each worth
  // about five times the wheat's market price), so Easy starts without it. The other modes keep it.
  if (gameMode() === 'easy') supplies.wheat = 0;
  return {
    wood: Math.round(sum('wood') * s),
    stone: Math.round(sum('stone') * s),
    iron: Math.round(sum('iron') * s),
    ...supplies,
  };
}

/**
 * The domains one step reads and changes. The names are Game's fields (and the fixture's in
 * src/testing/simWorld.ts), so either can be passed as it is.
 */
export interface StepDomains {
  readonly clock: GameClock;
  readonly houses: HouseRegistry;
  /** the town councils; absent, towns grow only by the player's hand */
  readonly council?: TownCouncil;
  /** what is built, the roads and their level crossings among it (`builder.roads`) */
  readonly builder: Builder;
  readonly fleet: Fleet;
  readonly people: PeopleSim;
  readonly weather: Weather;
  readonly contracts: ContractBoard;
  readonly trade: TradeDesk;
  readonly economy: Economy;
  readonly catenary: Catenary;
  /** chunk ownership, read by the age goals only */
  readonly regions: RegionState;
}

/** The domains the age goals are measured in. */
export type AgeDomains = Pick<
  StepDomains,
  'builder' | 'houses' | 'economy' | 'catenary' | 'regions'
>;

/** The live numbers the age goals are measured against. */
export function ageSnapshot(d: AgeDomains): AgeSnapshot {
  let wires = 0;
  for (const e of d.catenary.entries()) if (d.catenary.isLive(e.x, e.y)) wires++;
  return {
    depots: d.builder.depotsOf('regular').length,
    population: d.houses.residentsTotal(),
    earned: d.economy.earned,
    substations: d.catenary.substations.filter((s) => s.powered).length,
    wires,
    chunks: d.regions.ownedCount(),
    served: d.houses.needs.servedByLevel(),
    start: { chunks: d.regions.startCount },
    goalMul: rules.ageGoalMul,
  };
}

/** What the game decides outside the simulation, read at every step. */
export interface StepContext {
  /** people walk and the age goals are checked in play mode only */
  readonly mode: 'play' | 'editor';
  /** the weather setting: off keeps the weather still and its speed factor at 1 */
  readonly weather: boolean;
}

/** The game's side of a step: drawing, toasts and sounds. Each one is optional. */
export interface StepHooks {
  /** every CITY_CHECK_SECONDS of game time, after the houses moved on */
  refreshCity?: () => void;
  /** every step after the weather: the game re-tints and sets production when the season turns */
  season?: () => void;
  /** once per in-game hour in play mode (a step that crosses several hours calls it for each) */
  eventHour?: () => void;
  /** once per in-game hour in play mode, on a clock of its own (situations' hourly check); absent = none */
  situationHour?: () => void;
  /** factor on every train's speed from the running events, beside the weather's; 1 when absent */
  trainSpeedMul?: () => number;
  /** factor on a train's speed from the tile its head is on (situations' `lineSlow`); 1 when absent */
  tileMul?: (x: number, y: number) => number;
  /** factor on a station's output from the running events; 1 when absent */
  stationOutputMul?: (station: Station) => number;
  /** a works that leaves its input to the player's next train for now; none when absent */
  worksRest?: (b: Building, store: ResourceStore) => boolean;
}

/**
 * Who eats at which store this step: the residents of every house at its town's store, the crews
 * of stations, works and services at the store that supplies their tile, each with what that store
 * draws on (`StoreRegistry.drawsFrom`). A house outside every town and a crew with no store in
 * reach eat nothing (and never starve). Train crews are not counted here: they owe their food and
 * pay it at the next store they fill up at (`Train.owed`).
 */
export function eaters(houses: HouseRegistry, builder: Builder): Map<ResourceStore, number> {
  const out = new Map<ResourceStore, number>();
  const eat = (at: ResourceStore | null, n: number) => {
    if (at && n > 0) out.set(at, (out.get(at) ?? 0) + n);
  };
  const stores = builder.stores;
  for (const h of houses.houses.values())
    eat(stores.drawsFrom(stores.townStore(h.x, h.y)), h.residents);
  for (const c of builder.crewSites()) eat(stores.drawsFrom(stores.supplierFor(c.x, c.y)), c.crew);
  return out;
}

/** Residents of finished houses within PASSENGER_CATCHMENT of the station's anchor. */
function catchment(houses: Iterable<House>, s: Station): number {
  let n = 0;
  for (const h of houses)
    if (
      h.progress >= 1 &&
      Math.max(Math.abs(h.x - s.x), Math.abs(h.y - s.y)) <= PASSENGER_CATCHMENT
    )
      n += h.residents;
  return n;
}

/**
 * One simulation step over every domain, in the order the game has always run them. It holds the
 * step's own clocks: `lastDay` travels with the save, the two check times start at 0 in a new
 * session.
 */
export class SimStep {
  /** the day the last step ran in */
  lastDay = 1;
  /** game time at or after which the next step calls the city hook */
  nextCityCheck = 0;
  /** game time at or after which the next step in play mode checks the age goals */
  nextAgeCheck = 0;
  /** game time at or after which the next step in play mode tells the events an hour passed */
  nextEventCheck = 0;
  /** the situations' hourly clock, apart from the events' so neither moves the other */
  nextSituationCheck = 0;
  /**
   * The level crossings of the builder's roads and which of them are closed to walkers, kept for
   * the roads they were read from: read again when the roads or the track change (their
   * `version`s), and a new watch for new roads. Not saved; null until the first step in play mode.
   */
  private crossingState: {
    roads: Roads;
    roadsVersion: number;
    trackVersion: number;
    keys: Set<number>;
    watch: CrossingWatch;
  } | null = null;

  /**
   * Call `fn` for every in-game hour that has passed since `next`, drift-free: the next hour is
   * counted from the last one, so a long step owes every hour in it. A clock a day or more behind
   * (a game loaded or started late) starts over from now, firing once. Returns the new clock.
   */
  private hourly(next: number, fn: () => void): number {
    const time = this.d.clock.time;
    const hour = daySeconds() / 24;
    if (time - next >= daySeconds()) next = time;
    while (time >= next) {
      next += hour;
      fn();
    }
    return next;
  }

  /**
   * Reads none of the domains yet: the game makes its step before it has made them
   * (`Game`'s field initializers run before `init`).
   */
  constructor(
    readonly d: StepDomains,
    readonly hooks: StepHooks = {},
  ) {}
  /** the calendar day, which the needs and the market read */
  private readonly today = () => this.d.clock.day;

  /** Which level crossings are closed to walkers, as of the last step in play mode. */
  get crossings(): CrossingWatch | null {
    return this.crossingState?.watch ?? null;
  }

  /** Move the crossing watch on by one step of `gdt` from where the trains stand now. */
  private watchCrossings(gdt: number): CrossingWatch {
    const roads = this.d.builder.roads;
    let c = this.crossingState;
    if (!c || c.roads !== roads)
      c = this.crossingState = {
        roads,
        roadsVersion: NaN,
        trackVersion: NaN,
        keys: new Set(),
        watch: new CrossingWatch(roads.w),
      };
    if (c.roadsVersion !== roads.version || c.trackVersion !== roads.track.version) {
      c.keys = roads.crossingKeys();
      c.roadsVersion = roads.version;
      c.trackVersion = roads.track.version;
    }
    c.watch.update(this.d.fleet.trains, c.keys, gdt);
    return c.watch;
  }

  /** Run one step of `gdt` game seconds; the clock already stands at the step's end. */
  run(gdt: number, ctx: StepContext): void {
    const { clock, houses, builder, fleet, people, weather, contracts, trade, economy } = this.d;
    const play = ctx.mode === 'play';
    houses.needs.dayOf = this.today;
    trade.dayOf = this.today;
    // upgrades follow game time: the works under way advance first, so the rest of the step sees
    // which buildings are closed and which have just opened at their new level
    builder.tickWorks(gdt);
    houses.tickWorks(gdt);
    const stores = builder.stores;
    stores.tickUpkeep(gdt, eaters(houses, builder));
    if (play) houses.needs.tick(gdt, clock.time, economy);
    houses.tick(gdt, clock.time, play);
    if (play) this.d.council?.tick(clock.time);
    if (clock.time >= this.nextCityCheck) {
      this.nextCityCheck = clock.time + CITY_CHECK_SECONDS;
      this.hooks.refreshCity?.();
    }
    // walkers wait at the level crossings the trains close, and walk round those only trains out
    // of fuel or power close, read where the trains stood at the end of the last step: they move
    // before the trains do
    if (play) {
      const crossings = this.watchCrossings(gdt);
      people.tick(
        gdt,
        builder.crewTotal() + houses.residentsTotal(),
        clock.dayFraction,
        crossings.size ? crossings.closed : null,
        crossings.size ? crossings : null,
      );
    }
    // a station makes less while the crews at the store that supplies it starve
    for (const s of builder.stations) {
      if (s.def.id === 'station') s.passengerPopulation = catchment(houses.houses.values(), s);
      const famine = stores.drawsFrom(stores.supplierFor(s.x, s.y))?.famine;
      const made = gdt * (famine ? FAMINE_PRODUCTION_MUL : 1);
      const out = this.hooks.stationOutputMul;
      s.tick(out ? made * out(s) : made);
    }
    tickBuildings(
      builder.buildings.values(),
      (b) => stores.worksStore(b),
      gdt,
      this.hooks.worksRest,
    );
    if (ctx.weather) weather.tick(clock.time, clock.day, gdt);
    else weather.updateWind(clock.time, false);
    this.hooks.season?.();
    const weatherSpeed = ctx.weather ? weather.speedFactor() : 1;
    const eventSpeed = this.hooks.trainSpeedMul;
    const speed = eventSpeed ? weatherSpeed * eventSpeed() : weatherSpeed;
    fleet.market = trade;
    fleet.tick(gdt, clock.time, speed, this.hooks.tileMul);
    contracts.tick(clock.time);
    trade.tick(clock.time, stores, economy);
    if (play && clock.time >= this.nextAgeCheck) {
      this.nextAgeCheck = clock.time + daySeconds() / AGE_CHECKS_PER_DAY;
      economy.checkAge(ageSnapshot(this.d));
    }
    if (play && this.hooks.eventHour)
      this.nextEventCheck = this.hourly(this.nextEventCheck, this.hooks.eventHour);
    if (play && this.hooks.situationHour)
      this.nextSituationCheck = this.hourly(this.nextSituationCheck, this.hooks.situationHour);
    if (clock.day !== this.lastDay) {
      this.lastDay = clock.day;
      builder.wear.daily();
      // a piece that failed of time closes now, not at the next train's hit
      builder.wear.flush();
    }
  }
}
