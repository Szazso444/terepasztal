/**
 * Situations: events that run for days (`docs/superpowers/specs/2026-12-11-event-situations-design.md`).
 * Plain functions over small interfaces, as `events.ts`, so the system runs without the game;
 * `SituationSystem` holds the state (all plain data) and the game wires it in later. Times here
 * are game days; `dtSeconds` over `daySeconds` turns a step into days, so progress follows game
 * time and is the same at every game speed.
 */
import { Rng } from '../engine/rng';
import type { WeatherHold } from './weather';
import {
  DEFAULT_CONTENT,
  SITUATION_FAIL_KINDS,
  SITUATION_LIMITS,
  type SituationApproachDef,
  type SituationChoiceDef,
  type SituationDef,
  type SituationEffect,
  type SituationPlaceKind,
  type SituationsConfig,
} from '../data/content';
import {
  ageScale,
  reserveOf,
  whenHolds,
  type EventEconomy,
  type EventWorld,
  type Modifier,
  type ModifierList,
  SURFACE_ONLY,
} from './events';

/** Seed constant of the situations RNG, apart from `EVENTS_SEED` 0x3e7e and the weather's 0x77ea. */
export const SITUATIONS_SEED = 0x51d7;
/** A check runs once per game hour. */
export const SITUATION_CHECK_DAYS = 1 / 24;
/** The default track radius of a `line` place, in path steps. */
export const DEFAULT_LINE_RADIUS = 5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The rule numbers the roll reads. */
export interface SituationRules {
  eventsOn: number;
  eventRateMul: number;
}

export interface Tile {
  x: number;
  y: number;
}
/** Something a situation can happen at: a station, a bridge run or a depot. */
export interface PlaceCandidate {
  id: number;
  /** the tile the "Go there" button centres */
  focus: Tile;
}
/** What the world tells place picking; the game satisfies it from the track graph later. */
export interface SituationMap {
  /** open stations with track (`line`), connected bridge runs (`bridge`), depot stations (`depot`) */
  candidates(kind: SituationPlaceKind): readonly PlaceCandidate[];
  /** is a place picked earlier still there; without it, it is while `candidates` lists it */
  exists?(kind: SituationPlaceKind, id: number): boolean;
  /** the track tile keys (`y * width + x`) of a candidate: within `radius` path steps for a line, the
   * run plus its approach for a bridge, none for a depot */
  tiles(kind: SituationPlaceKind, id: number, radius: number): readonly number[];
  /** the map's width, the `width` of a tile key; `tileMul` needs it (set by the game) */
  width?: number;
}
/** The picked place, stored in the running state so a load gives the same tiles. */
export interface Place {
  kind: SituationPlaceKind;
  id: number;
  focus: Tile;
  tiles: number[];
}

/** What the game tells the system about itself. */
export interface SituationWorld extends EventWorld {
  /** the weather held now, for `perDayInWeather` (`storm` is the same list as `weather`) */
  weather: readonly string[];
}

export interface RunningSituation {
  uid: number;
  id: string;
  startedDay: number;
  /** 0 to 100 */
  progress: number;
  /** the chosen approach id */
  approach: string;
  /** approach ids already paid for in this situation, so a switch back is free */
  paid: string[];
  stagesDone: number;
  place: Place;
  targets: { town?: number };
  /** 0 for a situation the check started, the link number for a chained one */
  chainDepth: number;
  /** the id of the situation that chained this one, or null */
  cause: string | null;
}
export type Pending =
  | { kind: 'start'; uid: number }
  | { kind: 'stage'; uid: number; stage: number }
  | {
      kind: 'result';
      uid: number;
      id: string;
      outcome: 'clear' | 'fail' | 'vanished';
      /** money a failure took (`SituationEnv.loss`), in the game's money, when it took any */
      fine?: number;
    };
export interface ChainedStart {
  id: string;
  startDay: number;
  depth: number;
  cause: string;
}

/** The modifier list, as `EventSystem` keeps it, so there is one list. */
export interface ModifierSink {
  setModifier(m: Modifier): void;
  lift(uid: number, lists: readonly ModifierList[]): void;
}
/** A `lineSlow` of a `fail` or `clear` that outlives its situation, with its own copy of the tiles. */
export interface Lingering {
  mul: number;
  /** game day it ends */
  until: number;
  tiles: number[];
}
/** `setWeather` (an overlay on `Weather`); optional: absent, it is a no-op. */
export interface SituationFx {
  setWeather?(weather: 'rain' | 'fog', intensity: number, untilDay: number): void;
}
export interface SituationEnv {
  world: SituationWorld;
  economy: EventEconomy;
  /** add a bonus offer paying `payoutMul` times the usual; false when none could be made */
  contracts: { addBonusOffer(payoutMul: number): boolean };
  modifiers: ModifierSink;
  map: SituationMap;
  /**
   * What the game's difficulty makes of the harm a situation does (`rules.eventLossMul`,
   * `rules.eventFailFine`); absent: as the data says, and no fine.
   */
  loss?: { mul: number; fine: number };
  fx?: SituationFx;
  /** a toast line about what happened; the text is the UI's */
  note?(situationId: string, what: string): void;
  daySeconds: number;
}

/** Money an approach or a choice costs the player now, in this age's money (0 when free). */
function costOf(effects: readonly SituationEffect[] | undefined, tier: number): number {
  let c = 0;
  for (const e of effects ?? [])
    if (e.kind === 'money' && (e.amount ?? 0) < 0)
      c -= Math.round((e.amount ?? 0) * ageScale(tier));
  return c;
}
export const approachCost = (a: SituationApproachDef, tier: number) =>
  Math.round(a.cost * ageScale(tier));
/** Payable with the reserve kept, as an event's choice is. */
export function payable(cost: number, money: number): boolean {
  return cost === 0 || money - cost >= reserveOf(money);
}
export const stageChoiceCost = (c: SituationChoiceDef, tier: number) => costOf(c.effects, tier);
/**
 * The approach that costs nothing and is open at this tier (the first such), the one a muted
 * pop-up takes. When none qualifies, the first free one, then the first.
 */
export function freeApproach(def: SituationDef, tier: number): SituationApproachDef {
  const free = def.approaches.filter((a) => a.cost === 0);
  return (
    free.find((a) => a.minAge === undefined || tier >= a.minAge) ?? free[0] ?? def.approaches[0]
  );
}
/** The stage choice that costs nothing (the first such). */
export function freeStageChoice(choices: readonly SituationChoiceDef[]): SituationChoiceDef {
  return choices.find((c) => costOf(c.effects, 0) === 0) ?? choices[0];
}

/** Chance that one hourly draw starts this situation, in this weather. */
export function hourlyChance(def: SituationDef, weather: readonly string[], r: SituationRules) {
  if (!r.eventsOn || !(r.eventRateMul > 0)) return 0;
  let perDay = def.perDay;
  for (const [w, v] of Object.entries(def.perDayInWeather ?? {}))
    if (weather.includes(w) && (v ?? 0) > perDay) perDay = v ?? 0;
  return (perDay * r.eventRateMul) / 24;
}

/** Pick the place of a situation with the situation RNG, or null when no candidate exists. */
export function pickPlace(def: SituationDef, map: SituationMap, rng: Rng): Place | null {
  const kind = def.place.kind;
  const list = map.candidates(kind);
  if (!list.length) return null;
  const c = rng.pick(list);
  const radius = def.place.radius ?? DEFAULT_LINE_RADIUS;
  return { kind, id: c.id, focus: { ...c.focus }, tiles: [...map.tiles(kind, c.id, radius)] };
}

/** The `when` of a situation in this world, with the place counts the map answers. */
export function situationEligible(
  def: SituationDef,
  w: SituationWorld,
  map: SituationMap,
  ignoreWeather = false,
): boolean {
  const places = {
    station: map.candidates('line').length,
    bridge: map.candidates('bridge').length,
    depot: map.candidates('depot').length,
  };
  if (!map.candidates(def.place.kind).length) return false;
  return whenHolds(def.when, { ...w, places }, ignoreWeather);
}

/** How many finished situations the system remembers for the window's list. */
export const SITUATION_RESULTS_KEPT = 5;

/** One finished situation as the save keeps it: ids and numbers only. */
export interface SituationResultRecord {
  id: string;
  outcome: 'clear' | 'fail' | 'vanished';
  /** game day it ended */
  day: number;
}

/** What the save holds of the system: ids and numbers only. */
export interface SituationsJSON {
  rng?: number;
  nextCheck: number;
  lastStarted: Record<string, number>;
  lastAny: number | null;
  nextUid: number;
  running: RunningSituation[];
  pending: Pending[];
  chained: ChainedStart[];
  lingering?: Lingering[];
  /** the last results, newest first (at most `SITUATION_RESULTS_KEPT`) */
  results?: SituationResultRecord[];
  /** the weather's hold at save time (`Weather.holdToJSON`); the game re-applies it after a load */
  weatherHold?: WeatherHold | null;
}

/**
 * The weather hold a saved situations part carries, for `Weather.loadHold`: null when it holds
 * none or the field is malformed. Pure; the game applies it once the situations are loaded.
 */
export function savedWeatherHold(
  j: Partial<SituationsJSON> | undefined | null,
): WeatherHold | null {
  const h = j?.weatherHold;
  if (!h || typeof h !== 'object') return null;
  if ((h.kind !== 'rain' && h.kind !== 'fog') || !finite(h.intensity) || !finite(h.until))
    return null;
  return { kind: h.kind, intensity: clamp(h.intensity, 0, 1), until: h.until };
}

export class SituationSystem {
  rng: Rng;
  /** game day of the next hourly check */
  nextCheck = 0;
  lastStarted: Record<string, number> = {};
  lastAny: number | null = null;
  nextUid = 1;
  running: RunningSituation[] = [];
  /** pop-ups waiting to be shown, in arrival order; only the first is shown at a time */
  pending: Pending[] = [];
  /** the last results, newest first */
  results: SituationResultRecord[] = [];
  chained: ChainedStart[] = [];
  lingering: Lingering[] = [];
  /** the day and map width `tileMul` reads, kept from the last `step` */
  private today = 0;
  private width = 0;
  private tileSets = new WeakMap<readonly number[], Set<number>>();

  constructor(
    seed: number,
    private cfg: SituationsConfig = DEFAULT_CONTENT.situations,
  ) {
    this.rng = new Rng(seed ^ SITUATIONS_SEED);
  }

  /** How much harder (or softer) the harm of a situation is felt; set from the env at each step. */
  private lossMul = 1;
  private setLoss(env: SituationEnv) {
    this.lossMul = env.loss?.mul ?? 1;
  }
  /**
   * A slowing or a loss of passengers (`mul` below 1) that the situation did, not the player's
   * choice, as the game's difficulty has it: a Hard game slows `lossMul` times as much, an Easy
   * one not at all.
   */
  private harm(mul: number): number {
    const L = SITUATION_LIMITS;
    return mul >= 1 || this.lossMul === 1 ? mul : clamp(1 - (1 - mul) * this.lossMul, L.mulMin, 1);
  }

  def(id: string): SituationDef | undefined {
    return this.cfg.situations.find((d) => d.id === id);
  }

  /**
   * The hourly check. Returns the situation it started, or null. Draws from the RNG only when a
   * roll is allowed: situations on, a rate above 0, a station and a running train, past
   * `rate.firstDay`, fewer than `rate.maxRunning` running, and `rate.cooldownDays` since the last
   * start of any. Each eligible situation in table order gets one draw; the first success starts.
   */
  check(env: SituationEnv, r: SituationRules): RunningSituation | null {
    this.setLoss(env);
    const w = env.world;
    const days = w.days;
    if (days < this.nextCheck) return null;
    while (this.nextCheck <= days) this.nextCheck += SITUATION_CHECK_DAYS;
    const rate = this.cfg.rate;
    if (!r.eventsOn || !(r.eventRateMul > 0) || !w.running) return null;
    if (days < rate.firstDay || this.running.length >= rate.maxRunning) return null;
    if (this.lastAny !== null && days - this.lastAny < rate.cooldownDays) return null;
    for (const d of this.cfg.situations) {
      if (this.isRunning(d.id) || this.inCooldown(d, days)) continue;
      if (!situationEligible(d, w, env.map)) continue;
      if (!this.rng.chance(hourlyChance(d, w.weather, r))) continue;
      const run = this.start(d, env, 0, null);
      if (run) return run;
    }
    return null;
  }

  private isRunning(id: string) {
    return this.running.some((x) => x.id === id);
  }
  private inCooldown(d: SituationDef, days: number) {
    const last = this.lastStarted[d.id];
    return last !== undefined && days - last < d.cooldownDays;
  }

  /** Start a situation: pick its place, hold its effects and queue the start pop-up. */
  private start(
    d: SituationDef,
    env: SituationEnv,
    chainDepth: number,
    cause: string | null,
  ): RunningSituation | null {
    const place = pickPlace(d, env.map, this.rng);
    if (!place) return null;
    this.today = env.world.days;
    if (env.map.width) this.width = env.map.width;
    const usesTown = [
      d.while,
      d.onStart ?? [],
      d.clear,
      d.fail,
      ...d.stages.map((s) => s.choices.flatMap((c) => c.effects)),
    ]
      .flat()
      .some((e) => e.kind === 'townPassengers');
    const targets: { town?: number } = {};
    if (usesTown && env.world.towns.length) targets.town = this.rng.pick(env.world.towns);
    const first = freeApproach(d, env.world.tier);
    const run: RunningSituation = {
      uid: this.nextUid++,
      id: d.id,
      startedDay: env.world.days,
      progress: 0,
      approach: first.id,
      paid: [first.id],
      stagesDone: 0,
      place,
      targets,
      chainDepth,
      cause,
    };
    this.running.push(run);
    this.lastStarted[d.id] = env.world.days;
    this.lastAny = env.world.days;
    // a run's `onStart` effects are held under its `while` list, so they lift when it ends
    this.applyAll(d.onStart ?? [], run, 'while', env);
    this.applyAll(d.while, run, 'while', env);
    this.applyAll(first.effects ?? [], run, 'approach', env);
    this.pending.push({ kind: 'start', uid: run.uid });
    return run;
  }

  /**
   * One fixed step of `dtSeconds`: start chains that are due, add progress at the chosen approach's
   * rate, queue the stages passed, and end what cleared, ran out of days or lost its place.
   */
  step(env: SituationEnv, dtSeconds: number) {
    this.setLoss(env);
    const days = env.world.days;
    this.today = days;
    if (env.map.width) this.width = env.map.width;
    this.lingering = this.lingering.filter((l) => l.until > days);
    this.startChains(env);
    const dtDays = dtSeconds / env.daySeconds;
    for (const run of [...this.running]) {
      const d = this.def(run.id);
      if (!d) {
        this.drop(run, env);
        continue;
      }
      const { kind, id } = run.place;
      const there = env.map.exists
        ? env.map.exists(kind, id)
        : env.map.candidates(kind).some((c) => c.id === id);
      if (!there) {
        this.end(run, d, 'vanished', env);
        continue;
      }
      const a = d.approaches.find((x) => x.id === run.approach);
      run.progress = clamp(run.progress + (a?.perDay ?? 0) * dtDays, 0, 100);
      this.queueStages(run, d);
      this.settle(run, d, days, env);
    }
  }

  private queueStages(run: RunningSituation, d: SituationDef) {
    while (run.stagesDone < d.stages.length && run.progress >= d.stages[run.stagesDone].at) {
      this.pending.push({ kind: 'stage', uid: run.uid, stage: run.stagesDone });
      run.stagesDone++;
    }
  }

  /** Clear at 100, fail at the deadline below it. */
  private settle(run: RunningSituation, d: SituationDef, days: number, env: SituationEnv) {
    if (run.progress >= 100) this.end(run, d, 'clear', env);
    else if (days >= run.startedDay + d.deadlineDays) this.end(run, d, 'fail', env);
  }

  private startChains(env: SituationEnv) {
    const days = env.world.days;
    const L = SITUATION_LIMITS;
    const due = this.chained.filter((c) => c.startDay <= days);
    if (!due.length) return;
    this.chained = this.chained.filter((c) => c.startDay > days);
    for (const c of due) {
      const d = this.def(c.id);
      // a chain ignores perDay, firstDay, the global cooldown and the weather, and may take one
      // slot beyond maxRunning; it still needs its own `when`, a free id and its own cooldown
      if (!d || this.isRunning(d.id) || this.inCooldown(d, days)) continue;
      if (this.running.length >= this.cfg.rate.maxRunning + L.chainExtraSlots) continue;
      if (!situationEligible(d, env.world, env.map, true)) continue;
      this.start(d, env, c.depth, c.cause);
    }
  }

  /** End a run: lift its held effects, run `clear` or `fail`, queue the result and roll `next`. */
  private end(
    run: RunningSituation,
    d: SituationDef,
    outcome: 'clear' | 'fail' | 'vanished',
    env: SituationEnv,
  ) {
    this.lift(run, env);
    this.running = this.running.filter((x) => x !== run);
    this.pending = this.pending.filter((p) => !(p.kind !== 'result' && p.uid === run.uid));
    if (outcome === 'clear') this.applyAll(d.clear, run, 'clear', env);
    // a failure is a nuisance, never a bill: only the closed fail kinds run, and no money
    else if (outcome === 'fail')
      this.applyAll(
        d.fail.filter((e) => (SITUATION_FAIL_KINDS as readonly string[]).includes(e.kind)),
        run,
        'fail',
        env,
      );
    // the data's failures are never a bill; a difficulty may add one (`rules.eventFailFine`), which
    // takes what it can without going below the reserve an event never takes the player under
    let fine = 0;
    if (outcome === 'fail' && (env.loss?.fine ?? 0) > 0) {
      const money = env.economy.money;
      const want = Math.round(env.loss!.fine * ageScale(env.world.tier));
      fine = Math.max(0, Math.min(want, Math.floor(money - reserveOf(money))));
      if (fine > 0 && !env.economy.spend(fine, 'fine')) fine = 0;
    }
    this.pending.push({
      kind: 'result',
      uid: run.uid,
      id: run.id,
      outcome,
      ...(fine > 0 ? { fine } : {}),
    });
    this.results = [{ id: run.id, outcome, day: this.today }, ...this.results].slice(
      0,
      SITUATION_RESULTS_KEPT,
    );
    // a place that vanished is not the player's doing: cleared with no reward, and no chain
    if (outcome === 'vanished') return;
    if (run.chainDepth >= SITUATION_LIMITS.maxChain) return;
    for (const n of d.next) {
      if (n.on !== 'any' && n.on !== outcome) continue;
      if (!this.rng.chance(n.chance)) continue;
      if (this.isRunning(n.id) || this.chained.some((c) => c.id === n.id)) continue;
      this.chained.push({
        id: n.id,
        startDay: env.world.days + n.delayDays,
        depth: run.chainDepth + 1,
        cause: run.id,
      });
    }
  }

  private lift(run: RunningSituation, env: SituationEnv) {
    env.modifiers.lift(run.uid, ['while', 'approach']);
  }
  /** A run of an id the content no longer has: gone without result or effects. */
  private drop(run: RunningSituation, env: SituationEnv) {
    this.lift(run, env);
    this.running = this.running.filter((x) => x !== run);
    this.pending = this.pending.filter((p) => p.uid !== run.uid);
  }

  /**
   * Switch to an approach, in the start pop-up or at any time after. The cost is paid once, when
   * the player first switches to it, with the reserve kept; a switch back is free, without a refund.
   * False (nothing changes) when the approach is unknown, locked by age, or cannot be paid.
   */
  switchApproach(uid: number, approachId: string, env: SituationEnv): boolean {
    const run = this.running.find((x) => x.uid === uid);
    const d = run && this.def(run.id);
    const a = d?.approaches.find((x) => x.id === approachId);
    if (!run || !d || !a) return false;
    if (a.minAge !== undefined && env.world.tier < a.minAge) return false;
    if (run.approach !== a.id && !run.paid.includes(a.id)) {
      const cost = approachCost(a, env.world.tier);
      if (!payable(cost, env.economy.money)) return false;
      if (cost > 0 && !env.economy.spend(cost, 'event')) return false;
      run.paid.push(a.id);
    }
    if (run.approach !== a.id) {
      env.modifiers.lift(run.uid, ['approach']);
      run.approach = a.id;
      this.applyAll(a.effects ?? [], run, 'approach', env);
    }
    this.pending = this.pending.filter((p) => !(p.kind === 'start' && p.uid === uid));
    return true;
  }

  /** Answer the start pop-up with the approach already chosen (the free one a start picks). */
  acceptStart(uid: number) {
    this.pending = this.pending.filter((p) => !(p.kind === 'start' && p.uid === uid));
  }

  /**
   * Answer a stage pop-up. False (and still pending) when the choice is unknown or cannot be paid
   * with the reserve kept. A `progress` effect may clear the situation at once.
   */
  chooseStage(uid: number, stage: number, choiceId: string, env: SituationEnv): boolean {
    const run = this.running.find((x) => x.uid === uid);
    const d = run && this.def(run.id);
    const choice = d?.stages[stage]?.choices.find((c) => c.id === choiceId);
    if (!run || !d || !choice) return false;
    const at = this.pending.findIndex(
      (p) => p.kind === 'stage' && p.uid === uid && p.stage === stage,
    );
    if (at < 0) return false;
    if (!payable(stageChoiceCost(choice, env.world.tier), env.economy.money)) return false;
    this.pending.splice(at, 1);
    this.applyAll(choice.effects, run, 'stage', env);
    this.queueStages(run, d);
    this.settle(run, d, env.world.days, env);
    return true;
  }

  /** Drop the result pop-up of a run once it has been shown. */
  dismiss(p: Pending) {
    this.pending = this.pending.filter((x) => x !== p);
  }

  private applyAll(
    effects: readonly SituationEffect[],
    run: RunningSituation,
    list: ModifierList,
    env: SituationEnv,
  ) {
    for (const e of effects) this.apply(e, run, list, env);
  }

  private apply(e: SituationEffect, run: RunningSituation, list: ModifierList, env: SituationEnv) {
    const L = SITUATION_LIMITS;
    const d = this.def(run.id);
    const held = list === 'while' || list === 'approach';
    const endDay = run.startedDay + (d?.deadlineDays ?? 0);
    const untilOf = () =>
      held && e.days === undefined ? endDay : env.world.days + clamp(e.days ?? 0, 0, L.maxDays);
    switch (e.kind) {
      case 'money': {
        const amount = Math.round((e.amount ?? 0) * ageScale(env.world.tier));
        if (amount > 0) env.economy.earn(amount, 'event');
        else if (amount < 0) env.economy.spend(-amount, 'event');
        break;
      }
      case 'offerContract':
        env.contracts.addBonusOffer(clamp(e.payoutMul ?? 1, 1, L.bonusMax));
        break;
      case 'townPassengers':
      case 'trainSpeed': {
        const speed = e.surface ? SURFACE_ONLY : 0,
          target = e.kind === 'townPassengers' ? run.targets.town : speed;
        const until = untilOf();
        if (target === undefined || until <= env.world.days) break;
        // what the situation does by itself (while it runs, when it fails) is the difficulty's to scale
        const mul = list === 'while' || list === 'fail' ? this.harm(e.mul ?? 1) : (e.mul ?? 1);
        env.modifiers.setModifier({
          kind: e.kind,
          target,
          mul: clamp(mul, L.mulMin, L.mulMax),
          until,
          source: { uid: run.uid, list },
        });
        break;
      }
      case 'lineSlow': {
        // held ones are read live by `tileMul` while the run lasts; a clear or fail one outlives it
        const until = untilOf();
        if (!held && until > env.world.days)
          this.lingering.push({
            mul: clamp(list === 'fail' ? this.harm(e.mul ?? 1) : (e.mul ?? 1), L.mulMin, L.mulMax),
            until,
            tiles: [...run.place.tiles],
          });
        break;
      }
      case 'setWeather': {
        const days = clamp(e.days ?? 0, 0, L.maxDays);
        if (days > 0 && e.weather)
          env.fx?.setWeather?.(e.weather, clamp(e.intensity ?? 0, 0, 1), env.world.days + days);
        break;
      }
      case 'progress': {
        const amount = clamp(e.amount ?? 0, -L.progressMax, L.progressMax);
        run.progress = clamp(run.progress + amount, 0, 100);
        break;
      }
      case 'note':
        env.note?.(run.id, 'note');
        break;
    }
  }

  /** The map's width, the `width` of a tile key; the game sets it at once, `start` and `step` too. */
  setWidth(width: number) {
    if (width > 0) this.width = width;
  }

  private tileSet(tiles: readonly number[]): Set<number> {
    let set = this.tileSets.get(tiles);
    if (!set) this.tileSets.set(tiles, (set = new Set(tiles)));
    return set;
  }

  /**
   * The factor on a train's speed on tile (x, y): the product of the `lineSlow` of the running
   * situations whose place holds it (the last one of `while`, the last one of the chosen approach)
   * and of the lingering ones, kept within the limits; 1 off every place. `days` is the game's day
   * now: a lingering slow ends at its `until` exactly rather than at the next hourly `step`, which
   * would let it outlive its end by up to an hour. Without it, the day of the last `step` is used.
   */
  tileMul(x: number, y: number, days = this.today): number {
    // no width yet (a load before the first step): a key would be wrong, so nothing is slowed
    if (!this.width || (!this.running.length && !this.lingering.length)) return 1;
    const key = y * this.width + x;
    const L = SITUATION_LIMITS;
    let mul = 1;
    for (const run of this.running) {
      if (!this.tileSet(run.place.tiles).has(key)) continue;
      const d = this.def(run.id);
      if (!d) continue;
      const slow = (list: readonly SituationEffect[] | undefined) => {
        const e = list?.filter((x) => x.kind === 'lineSlow').pop();
        if (e)
          mul *= clamp(list === d.while ? this.harm(e.mul ?? 1) : (e.mul ?? 1), L.mulMin, L.mulMax);
      };
      slow(d.while);
      slow(d.approaches.find((a) => a.id === run.approach)?.effects);
    }
    for (const l of this.lingering)
      if (l.until > days && this.tileSet(l.tiles).has(key)) mul *= l.mul;
    return mul === 1 ? 1 : clamp(mul, L.mulMin, L.mulMax);
  }

  /** `hold` is the weather's own (`Weather.holdToJSON()`), which this system does not own */
  toJSON(hold: WeatherHold | null = null): SituationsJSON {
    return {
      rng: this.rng.state,
      nextCheck: this.nextCheck,
      lastStarted: { ...this.lastStarted },
      lastAny: this.lastAny,
      nextUid: this.nextUid,
      running: this.running.map((r) => ({
        ...r,
        paid: [...r.paid],
        place: { ...r.place, focus: { ...r.place.focus }, tiles: [...r.place.tiles] },
        targets: { ...r.targets },
      })),
      pending: this.pending.map((p) => ({ ...p })),
      chained: this.chained.map((c) => ({ ...c })),
      lingering: this.lingering.map((l) => ({ ...l, tiles: [...l.tiles] })),
      results: this.results.map((r) => ({ ...r })),
      weatherHold: hold ? { ...hold } : null,
    };
  }

  /**
   * Restore from a save. A situation id this build does not know is dropped with its pop-ups;
   * a malformed field keeps its fresh value.
   */
  load(j: Partial<SituationsJSON> | undefined | null) {
    if (!j || typeof j !== 'object') return;
    const known = new Set(this.cfg.situations.map((d) => d.id));
    if (finite(j.rng)) this.rng.state = j.rng;
    if (finite(j.nextCheck)) this.nextCheck = j.nextCheck;
    this.lastStarted = {};
    if (j.lastStarted && typeof j.lastStarted === 'object')
      for (const [id, d] of Object.entries(j.lastStarted))
        if (known.has(id) && finite(d)) this.lastStarted[id] = d;
    this.lastAny = finite(j.lastAny) ? j.lastAny : null;
    this.running = [];
    for (const r of Array.isArray(j.running) ? j.running : []) {
      const p = r?.place;
      if (
        !r ||
        !known.has(r.id) ||
        !finite(r.uid) ||
        !finite(r.startedDay) ||
        !finite(r.progress) ||
        typeof r.approach !== 'string' ||
        !p ||
        typeof p.kind !== 'string' ||
        !finite(p.id) ||
        !finite(p.focus?.x) ||
        !finite(p.focus?.y)
      )
        continue;
      const town = r.targets?.town;
      this.running.push({
        uid: r.uid,
        id: r.id,
        startedDay: r.startedDay,
        progress: clamp(r.progress, 0, 100),
        approach: r.approach,
        paid: Array.isArray(r.paid) ? r.paid.filter((x) => typeof x === 'string') : [r.approach],
        stagesDone: finite(r.stagesDone) ? r.stagesDone : 0,
        place: {
          kind: p.kind,
          id: p.id,
          focus: { x: p.focus.x, y: p.focus.y },
          tiles: Array.isArray(p.tiles) ? p.tiles.filter(finite) : [],
        },
        targets: finite(town) ? { town } : {},
        chainDepth: finite(r.chainDepth) ? r.chainDepth : 0,
        cause: typeof r.cause === 'string' ? r.cause : null,
      });
    }
    const uids = new Set(this.running.map((r) => r.uid));
    this.nextUid = Math.max(
      finite(j.nextUid) ? j.nextUid : 1,
      ...this.running.map((r) => r.uid + 1),
    );
    this.pending = [];
    for (const p of Array.isArray(j.pending) ? j.pending : []) {
      if (!p || !finite(p.uid)) continue;
      if (p.kind === 'start' && uids.has(p.uid)) this.pending.push({ kind: 'start', uid: p.uid });
      else if (
        p.kind === 'stage' &&
        uids.has(p.uid) &&
        finite(p.stage) &&
        Number.isInteger(p.stage) &&
        p.stage >= 0 &&
        p.stage < (this.def(this.running.find((r) => r.uid === p.uid)!.id)?.stages.length ?? 0)
      )
        this.pending.push({ kind: 'stage', uid: p.uid, stage: p.stage });
      else if (
        p.kind === 'result' &&
        known.has(p.id) &&
        (p.outcome === 'clear' || p.outcome === 'fail' || p.outcome === 'vanished')
      )
        this.pending.push({
          kind: 'result',
          uid: p.uid,
          id: p.id,
          outcome: p.outcome,
          ...(typeof p.fine === 'number' && p.fine > 0 ? { fine: p.fine } : {}),
        });
    }
    this.results = [];
    for (const r of Array.isArray(j.results) ? j.results : []) {
      if (this.results.length >= SITUATION_RESULTS_KEPT) break;
      if (
        r &&
        typeof r === 'object' &&
        known.has(r.id) &&
        (r.outcome === 'clear' || r.outcome === 'fail' || r.outcome === 'vanished') &&
        finite(r.day)
      )
        this.results.push({ id: r.id, outcome: r.outcome, day: r.day });
    }
    this.chained = [];
    for (const c of Array.isArray(j.chained) ? j.chained : [])
      if (
        c &&
        known.has(c.id) &&
        finite(c.startDay) &&
        finite(c.depth) &&
        typeof c.cause === 'string'
      )
        this.chained.push({ id: c.id, startDay: c.startDay, depth: c.depth, cause: c.cause });
    this.lingering = [];
    for (const l of Array.isArray(j.lingering) ? j.lingering : [])
      if (l && finite(l.mul) && finite(l.until) && Array.isArray(l.tiles))
        this.lingering.push({
          mul: clamp(l.mul, SITUATION_LIMITS.mulMin, SITUATION_LIMITS.mulMax),
          until: l.until,
          tiles: l.tiles.filter(finite),
        });
  }
}
