/**
 * Small events with choices (`docs/superpowers/specs/2026-12-08-events-design.md`). The logic is
 * plain functions over small interfaces, so it runs without the game; `EventSystem` holds the
 * state (all plain data) and the game wires it in later. Times here are game days.
 */
import { Rng } from '../engine/rng';
import {
  DEFAULT_CONTENT,
  EVENT_LIMITS,
  SITUATION_LIMITS,
  type EventChoiceDef,
  type EventDef,
  type EventEffect,
  type EventWhen,
  type EventsConfig,
} from '../data/content';
import { PAY_PER_AGE } from './contracts';

/** Seed constant of the events RNG: `new Rng(seed ^ EVENTS_SEED)`, apart from the weather's 0x77ea. */
export const EVENTS_SEED = 0x3e7e;
/** A check runs once per game hour. */
export const CHECK_DAYS = 1 / 24;
/** Money an event never takes the player below: the larger of this and a tenth of what they hold. */
export const RESERVE_MIN = 500;
export const RESERVE_SHARE = 0.1;
/** A contract keeps at least this much time after a deadline cut, in days. */
export const MIN_CONTRACT_DAYS = 0.5;

/** What the game tells the system about itself; the game satisfies it later. */
export interface EventWorld {
  /** game time in days since the start (fractional) */
  days: number;
  season: string;
  /** which of 'rain', 'fog', 'storm' hold now */
  weather: readonly string[];
  tier: number;
  trains: number;
  /** the player owns a station and a train is running */
  running: boolean;
  /** towns whose station is open */
  towns: readonly number[];
  offers: readonly number[];
  active: readonly number[];
  /** open stations that make goods */
  producers: readonly number[];
  /** how many places of a kind exist, for the needs only situations use */
  places?: Partial<Record<'station' | 'bridge' | 'depot', number>>;
}

/** The rule numbers the roll reads. */
export interface EventRules {
  eventsOn: number;
  eventRateMul: number;
}

export interface EventTargets {
  town?: number;
  contract?: number;
  station?: number;
}
export interface OpenEvent {
  id: string;
  targets: EventTargets;
}
export type ModifierKind = 'townPassengers' | 'stationRate' | 'trainSpeed';
/** Which list of a running situation set a modifier (`src/sim/situations.ts`). */
export const MODIFIER_LISTS = ['while', 'approach', 'stage', 'clear', 'fail'] as const;
export type ModifierList = (typeof MODIFIER_LISTS)[number];
export interface ModifierSource {
  /** the running situation's uid */
  uid: number;
  list: ModifierList;
}
export interface Modifier {
  kind: ModifierKind;
  /** town or station id; for trainSpeed 0, or `SURFACE_ONLY` */
  target: number;
  mul: number;
  /** game day it ends */
  until: number;
  /** the situation that set it; absent on a quick event's, which reads as its own source */
  source?: ModifierSource;
}
const sameSource = (a?: ModifierSource, b?: ModifierSource) =>
  a === b || (!!a && !!b && a.uid === b.uid && a.list === b.list);

/** The target of a trainSpeed modifier of the weather's, which holds on the surface alone. */
export const SURFACE_ONLY = 1;

export interface EventEconomy {
  money: number;
  earn(v: number, source?: 'event'): void;
  spend(v: number, kind?: 'event' | 'fine'): boolean;
}
export interface EventContract {
  payout: number;
  expires: number;
  status: string;
}
export interface EventContracts {
  /** the contract, or undefined when it is gone */
  get(id: number): EventContract | undefined;
  /** add a bonus offer paying `payoutMul` times the usual; false when none could be made */
  addBonusOffer(payoutMul: number): boolean;
}
export interface EventNotices {
  /** a toast line about what happened; the text is the UI's */
  note(eventId: string, choiceId: string): void;
}
export interface EventEnv {
  world: EventWorld;
  economy: EventEconomy;
  contracts: EventContracts;
  notices: EventNotices;
  /** game time in seconds, and seconds per game day, the units a contract's `expires` is in */
  now: number;
  daySeconds: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Money scale of an age, as contracts pay. */
export const ageScale = (tier: number) => 1 + tier * PAY_PER_AGE;
export const reserveOf = (money: number) => Math.max(RESERVE_MIN, money * RESERVE_SHARE);
/** What a choice costs the player now, in this age's money (0 for a free one). */
export function choiceCost(choice: EventChoiceDef, tier: number): number {
  let c = 0;
  for (const e of choice.effects)
    if (e.kind === 'money' && (e.amount ?? 0) < 0)
      c -= Math.round((e.amount ?? 0) * ageScale(tier));
  return c;
}
/** A choice is offered when it is free, or the player can pay it with the reserve kept. */
export function choiceAvailable(choice: EventChoiceDef, money: number, tier: number): boolean {
  const cost = choiceCost(choice, tier);
  return cost === 0 || money - cost >= reserveOf(money);
}
/** The choice that costs nothing (the first such), the one a muted event takes. */
export function freeChoice(def: EventDef): EventChoiceDef {
  return def.choices.find((c) => choiceCost(c, 0) === 0) ?? def.choices[0];
}

/** Does the event's `when` hold in this world? */
export function eligible(def: EventDef, w: EventWorld): boolean {
  return whenHolds(def.when, w);
}
/** Does a `when` hold in this world? `ignoreWeather` is for a chained situation. */
export function whenHolds(when: EventWhen, w: EventWorld, ignoreWeather = false): boolean {
  for (const n of when.needs ?? []) {
    const have =
      n === 'townStation'
        ? w.towns.length
        : n === 'openContract'
          ? w.active.length
          : n === 'openOffer'
            ? w.offers.length
            : n === 'producer'
              ? w.producers.length
              : (w.places?.[n] ?? 0);
    if (!have) return false;
  }
  if (when.season && !when.season.includes(w.season)) return false;
  if (!ignoreWeather && when.weather && !when.weather.some((k) => w.weather.includes(k)))
    return false;
  if (when.minAge !== undefined && w.tier < when.minAge) return false;
  if (when.minTrains !== undefined && w.trains < when.minTrains) return false;
  return true;
}

/** Chance that one hourly check fires an event. */
export function hourlyChance(cfg: EventsConfig, r: EventRules): number {
  if (!r.eventsOn || !(r.eventRateMul > 0)) return 0;
  return (cfg.rate.perDay * r.eventRateMul) / 24;
}

/** Effects of a choice that set a timed modifier, with the target they need from the context. */
function modifierOf(e: EventEffect, t: EventTargets, now: number): Modifier | null {
  const L = EVENT_LIMITS;
  if (e.kind !== 'townPassengers' && e.kind !== 'stationRate' && e.kind !== 'trainSpeed')
    return null;
  const speed = e.surface ? SURFACE_ONLY : 0,
    target = e.kind === 'townPassengers' ? t.town : e.kind === 'stationRate' ? t.station : speed;
  if (target === undefined) return null;
  const days = clamp(e.days ?? 0, 0, L.maxDays);
  if (days <= 0) return null;
  return {
    kind: e.kind,
    target,
    mul: clamp(e.mul ?? 1, L.mulMin, L.mulMax),
    until: now + days,
  };
}

/** What the save holds of the system: ids and numbers only. `rng` absent keeps the seeded stream. */
export interface EventsJSON {
  rng?: number;
  nextCheck: number;
  lastFired: Record<string, number>;
  lastAny: number | null;
  open: OpenEvent | null;
  modifiers: Modifier[];
}

const MODIFIER_KINDS: readonly string[] = ['townPassengers', 'stationRate', 'trainSpeed'];
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export class EventSystem {
  rng: Rng;
  /** game day of the next hourly check */
  nextEventCheck = 0;
  /** game day each event id last fired */
  lastFired: Record<string, number> = {};
  /** game day of the last event of any id; null before the first */
  lastAny: number | null = null;
  open: OpenEvent | null = null;
  modifiers: Modifier[] = [];

  constructor(
    seed: number,
    private cfg: EventsConfig = DEFAULT_CONTENT.events,
  ) {
    this.rng = new Rng(seed ^ EVENTS_SEED);
  }

  /**
   * The hourly check. Returns the event it opened, or null. Draws from the RNG only when a roll
   * is allowed: events on, a rate above 0, no event open, past the first-event day and the
   * cooldown, with a station and a running train.
   */
  check(world: EventWorld, r: EventRules): OpenEvent | null {
    const days = world.days;
    if (days < this.nextEventCheck) return null;
    while (this.nextEventCheck <= days) this.nextEventCheck += CHECK_DAYS;
    const chance = hourlyChance(this.cfg, r);
    if (chance <= 0 || this.open || !world.running) return null;
    const rate = this.cfg.rate;
    if (days < rate.firstDay) return null;
    if (this.lastAny !== null && days - this.lastAny < rate.cooldownDays) return null;
    if (!this.rng.chance(chance)) return null;
    const pool = this.cfg.events.filter((d) => {
      const last = this.lastFired[d.id];
      if (last !== undefined && days - last < Math.max(8, d.cooldownDays ?? 0)) return false;
      return eligible(d, world);
    });
    if (!pool.length) return null;
    let roll = this.rng.next() * pool.reduce((s, d) => s + d.weight, 0);
    let def = pool[pool.length - 1];
    for (const d of pool) {
      roll -= d.weight;
      if (roll < 0) {
        def = d;
        break;
      }
    }
    const targets: EventTargets = {};
    for (const n of def.when.needs ?? []) {
      if (n === 'townStation') targets.town = this.rng.pick(world.towns);
      else if (n === 'openOffer') targets.contract = this.rng.pick(world.offers);
      else if (n === 'openContract') targets.contract = this.rng.pick(world.active);
      else targets.station = this.rng.pick(world.producers);
    }
    this.lastFired[def.id] = days;
    this.lastAny = days;
    this.open = { id: def.id, targets };
    return this.open;
  }

  /**
   * Apply the open event's choice and close it. False (and still open) when the choice is
   * unknown or the player cannot pay it with the reserve kept.
   */
  choose(choiceId: string, env: EventEnv): boolean {
    const open = this.open;
    const def = open && this.cfg.events.find((d) => d.id === open.id);
    const choice = def?.choices.find((c) => c.id === choiceId);
    if (!open || !def || !choice) return false;
    const tier = env.world.tier;
    if (!choiceAvailable(choice, env.economy.money, tier)) return false;
    for (const e of choice.effects) this.apply(e, open, env);
    env.notices.note(open.id, choice.id);
    this.open = null;
    return true;
  }

  private apply(e: EventEffect, open: OpenEvent, env: EventEnv) {
    const L = EVENT_LIMITS;
    const { economy: eco, contracts } = env;
    switch (e.kind) {
      case 'money': {
        const amount = Math.round((e.amount ?? 0) * ageScale(env.world.tier));
        if (amount > 0) eco.earn(amount, 'event');
        else if (amount < 0) eco.spend(-amount, 'event');
        break;
      }
      case 'contractPayout':
      case 'contractTime': {
        const c =
          open.targets.contract === undefined ? undefined : contracts.get(open.targets.contract);
        if (!c || (c.status !== 'offer' && c.status !== 'active')) break;
        if (e.kind === 'contractPayout') {
          c.payout = Math.round(c.payout * clamp(e.mul ?? 1, L.payoutMin, L.payoutMax));
        } else {
          const d = clamp(e.days ?? 0, L.timeMin, L.timeMax) * env.daySeconds;
          const floor = Math.min(c.expires, env.now + MIN_CONTRACT_DAYS * env.daySeconds);
          c.expires = Math.max(c.expires + d, floor);
        }
        break;
      }
      case 'offerContract':
        contracts.addBonusOffer(clamp(e.payoutMul ?? 1, 1, L.bonusMax));
        break;
      case 'townPassengers':
      case 'stationRate':
      case 'trainSpeed': {
        const m = modifierOf(e, open.targets, env.world.days);
        if (m) this.setModifier(m);
        break;
      }
      case 'note':
        break;
    }
  }

  toJSON(): EventsJSON {
    return {
      rng: this.rng.state,
      nextCheck: this.nextEventCheck,
      lastFired: { ...this.lastFired },
      lastAny: this.lastAny,
      open: this.open ? { id: this.open.id, targets: { ...this.open.targets } } : null,
      modifiers: this.modifiers.map((m) => ({
        ...m,
        ...(m.source ? { source: { ...m.source } } : {}),
      })),
    };
  }

  /**
   * Restore from a save. An event id this build does not know is dropped (an open one closes, a
   * `lastFired` entry goes); a malformed field keeps its fresh value.
   */
  load(j: Partial<EventsJSON> | undefined | null) {
    if (!j || typeof j !== 'object') return;
    const known = new Set(this.cfg.events.map((d) => d.id));
    if (finite(j.rng)) this.rng.state = j.rng;
    if (finite(j.nextCheck)) this.nextEventCheck = j.nextCheck;
    this.lastFired = {};
    if (j.lastFired && typeof j.lastFired === 'object')
      for (const [id, d] of Object.entries(j.lastFired))
        if (known.has(id) && finite(d)) this.lastFired[id] = d;
    this.lastAny = finite(j.lastAny) ? j.lastAny : null;
    this.open = null;
    const o = j.open;
    if (o && typeof o.id === 'string' && known.has(o.id)) {
      const targets: EventTargets = {};
      const t = (o.targets ?? {}) as Record<string, unknown>;
      for (const k of ['town', 'contract', 'station'] as const) if (finite(t[k])) targets[k] = t[k];
      this.open = { id: o.id, targets };
    }
    this.modifiers = [];
    for (const m of Array.isArray(j.modifiers) ? j.modifiers : [])
      if (
        m &&
        MODIFIER_KINDS.includes(m.kind) &&
        finite(m.target) &&
        finite(m.mul) &&
        finite(m.until)
      ) {
        const src = m.source;
        const ok =
          src && finite(src.uid) && (MODIFIER_LISTS as readonly string[]).includes(src.list);
        this.modifiers.push({
          kind: m.kind,
          target: m.target,
          mul: m.mul,
          until: m.until,
          ...(ok ? { source: { uid: src.uid, list: src.list } } : {}),
        });
      }
  }

  /** Add a modifier; the newer of one kind, target and source replaces the older. */
  setModifier(m: Modifier) {
    this.modifiers = this.modifiers.filter(
      (o) => o.kind !== m.kind || o.target !== m.target || !sameSource(o.source, m.source),
    );
    this.modifiers.push(m);
  }
  /** Lift what the situation `uid` set from the given lists (`while` and `approach` at its end). */
  lift(uid: number, lists: readonly ModifierList[]) {
    this.modifiers = this.modifiers.filter(
      (m) => !m.source || m.source.uid !== uid || !lists.includes(m.source.list),
    );
  }

  /** Drop modifiers that have ended. */
  prune(days: number) {
    this.modifiers = this.modifiers.filter((m) => m.until > days);
  }

  /** The product of the live modifiers of one kind and target: one per source multiply. */
  private mulOf(kind: ModifierKind, target: number, days: number): number {
    let mul = 1;
    for (const m of this.modifiers)
      if (m.kind === kind && m.target === target && m.until > days) mul *= m.mul;
    return mul;
  }
  /**
   * Factor on every train's speed, beside the weather's; the product stays within the limits. A
   * train `below` the ground is spared what is the weather's doing.
   */
  speedMul(days: number, below = false): number {
    const L = SITUATION_LIMITS,
      surface = below ? 1 : this.mulOf('trainSpeed', SURFACE_ONLY, days);
    return clamp(this.mulOf('trainSpeed', 0, days) * surface, L.speedMin, L.speedMax);
  }
  /** Factor on a station's output; `townId` is the town it belongs to, when it does. */
  outputMul(days: number, stationId: number, townId?: number): number {
    const s = this.mulOf('stationRate', stationId, days);
    return townId === undefined ? s : s * this.mulOf('townPassengers', townId, days);
  }
}
