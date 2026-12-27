/**
 * The arithmetic of the sound: voice budget, spacing, reward streaks, pan and gain from a position,
 * the level table, train rhythms and horn rules. Pure, so Node tests read the invariants and the
 * synthesizer (`synth.ts`) and the bus (`audio.ts`) only apply them. Nothing here touches Web Audio.
 */
import type { SoundEvent } from './audio';

/** What an event can tell the sound about itself. Every field is optional; UI sounds give none. */
export interface SfxOpts {
  /** where it happened, in tile coordinates: the sound is panned, hushed by distance and zoom */
  pos?: { x: number; y: number };
  /** the train it belongs to */
  trainId?: number;
  /** it comes from under the ground (`underground`) */
  below?: boolean;
  /** the locomotive's traction, for its voice */
  variant?: Traction;
  /** money, for the size of a payout */
  amount?: number;
  /** the pitch multiplier of the `n`th tile of a drag-laid line */
  pitch?: number;
  /** a delivery's place in the run (`streakAfter`), 1 for the first */
  streak?: number;
  /** a horn: the short toot of a departure or the long whistle of an arrival */
  mode?: HornMode;
  /** how big the payout is for the player, 0..1 (`payoutSize`); the bus fills it in */
  size?: number;
  /** a contract's payout: always among the biggest sounds of the money */
  payout?: boolean;
  /** the player's recent income, for the size of a payout (`payoutSize`) */
  ref?: number;
  /** seconds to hold the sound back */
  delay?: number;
  /** which first it is (`milestone.first`): 0 delivery, 1 income, 2 contract, 3 purchase */
  kind?: number;
}

// ------------------------------------------------------------------ small helpers

/** `x` moved by up to +-`pct` (0.03 is 3 %) of itself; `rand` is a 0..1 source. */
export function jitter(rand: () => number, x: number, pct: number): number {
  return x * (1 + (rand() * 2 - 1) * pct);
}

/** A random offset of +-`sec` seconds, for a start time. */
export function timeJitter(rand: () => number, sec: number): number {
  return (rand() * 2 - 1) * sec;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Decibels to a linear gain. */
export const dbToGain = (db: number) => Math.pow(10, db / 20);

// ------------------------------------------------------------------ the key: D Dorian

/** The score's tonic: D. Every reward and stinger is built from D F A C E. */
export const D5 = 587.33;

/** Frequency of a semitone offset from D5. */
export const fromD5 = (semitones: number) => D5 * Math.pow(2, semitones / 12);

/**
 * `milestone.first` kinds from here up are an age that is ready: the game adds the age, so each age
 * has its own once (the session remembers a kind), and all play one figure.
 */
export const AGE_READY_KIND = 20;

/** Semitones above D5 of the rising steps of a delivery streak: D5 E5 F5 A5 C6 D6. */
export const STREAK_STEPS = [0, 2, 3, 7, 10, 12] as const;

// ------------------------------------------------------------------ reward streak

/** Seconds between two deliveries that still count as one run. */
export const STREAK_WINDOW_S = 20;

export interface Streak {
  /** deliveries in the run so far, 0 before the first */
  count: number;
  /** seconds, on the caller's clock, of the last delivery */
  at: number;
}

/** The streak after a delivery at `now`: it goes on inside the window, and starts again after it. */
export function streakAfter(prev: Streak, now: number): Streak {
  const continues = prev.count > 0 && now - prev.at <= STREAK_WINDOW_S && now >= prev.at;
  return { count: continues ? prev.count + 1 : 1, at: now };
}

/** The rung of the ladder a streak sits on: 0 for the first delivery, capped at the top. */
export function streakStep(count: number): number {
  return clamp(count - 1, 0, STREAK_STEPS.length - 1);
}

/** The pitch of the bell for the `count`th delivery of a run. */
export function streakFreq(count: number): number {
  return fromD5(STREAK_STEPS[streakStep(count)]);
}

/** A third voice a fifth above joins from the fourth delivery of a run. */
export const streakHasFifth = (count: number) => count >= 4;

/** 0 under 500, 1 from 500, 2 from 5000: how big the payout sounds. */
export function payoutTier(amount: number): 0 | 1 | 2 {
  return amount >= 5000 ? 2 : amount >= 500 ? 1 : 0;
}

/** What a payout is measured against when the player has earned nothing yet. */
export const PAYOUT_REF_START = 120;
/** The smallest income a payout is measured against, so a poor start does not make $20 a feast. */
export const PAYOUT_REF_FLOOR = 60;

/**
 * How big a payout sounds, 0 to 1, continuous and never falling as the amount grows: a blend of
 * its size on the fixed scale ($20 is 0, about $200,000 is 1) and its size against what the player
 * has been earning lately `ref` (sixteen times the recent income, or more, is 1), so the same
 * amount is smaller later in the game. A contract's payout is never below 0.8: it is the biggest
 * money moment there is.
 */
export function payoutSize(amount: number, ref = PAYOUT_REF_START, payout = false): number {
  const a = Math.max(1, amount);
  const abs = clamp(Math.log10(a / 20) / 4.0, 0, 1);
  const rel = clamp(0.5 + (0.5 * Math.log10(a / Math.max(PAYOUT_REF_FLOOR, ref))) / 1.2, 0, 1);
  const size = 0.55 * abs + 0.45 * rel;
  return payout ? Math.max(0.8, size) : size;
}

/** The player's recent income, as a running mean of payouts: each one moves it a fifth of the way. */
export function nextPayoutRef(ref: number | null, amount: number): number {
  const a = Math.max(1, amount);
  return ref === null ? Math.max(PAYOUT_REF_FLOOR, a) : ref + 0.2 * (a - ref);
}

/** A smooth 0..1 ramp from `lo` to `hi`: the way a voice fades in as the size grows. */
export function ramp(x: number, lo: number, hi: number): number {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Twenty deliveries in a minute must stay pleasant: each payout heard in the last few seconds
 * takes a little off the next one, down to a floor, and a quiet spell restores it.
 */
export const CROWD_WINDOW_S = 3;
export function crowdGain(recent: number): number {
  return Math.max(0.4, 1 - 0.09 * Math.max(0, recent));
}

// ------------------------------------------------------------------ voice budget

/** Who wins when the budget is full: the bigger number. */
export const PRIORITY = { train: 1, build: 2, reward: 3, ui: 4 } as const;
export type Priority = (typeof PRIORITY)[keyof typeof PRIORITY];

/** What the budget needs to know about one sound. */
export interface VoiceSpec {
  /** sounds of one category keep `gapMs` between them */
  category: string;
  priority: Priority;
  /** least milliseconds between two sounds of the category */
  gapMs: number;
  /** how long the sound holds a voice, in milliseconds */
  lengthMs: number;
}

/** The most sounds that may ring at once. */
export const VOICE_CAP = 10;

/**
 * A global voice budget. A sound is let in when its category has been quiet for `gapMs` and a voice
 * is free; with every voice taken it is let in only if it outranks the lowest-priority sound
 * ringing, which gives its voice up. Times are milliseconds on the caller's clock.
 */
export class VoiceBudget {
  private active: { end: number; priority: number }[] = [];
  private lastByCategory = new Map<string, number>();
  /** most voices that rang at once, since `resetPeak` */
  peak = 0;
  /** sounds turned away, by the gap or by a full budget */
  denied = 0;

  constructor(readonly cap = VOICE_CAP) {}

  /** Voices ringing at `now`. */
  count(now: number): number {
    return this.active.filter((v) => v.end > now).length;
  }

  request(now: number, spec: VoiceSpec): boolean {
    const last = this.lastByCategory.get(spec.category);
    if (last !== undefined && now >= last && now - last < spec.gapMs) {
      this.denied++;
      return false;
    }
    this.active = this.active.filter((v) => v.end > now);
    if (this.active.length >= this.cap) {
      let lowest = 0;
      for (let i = 1; i < this.active.length; i++)
        if (this.active[i].priority < this.active[lowest].priority) lowest = i;
      if (this.active[lowest].priority >= spec.priority) {
        this.denied++;
        return false;
      }
      this.active.splice(lowest, 1);
    }
    this.active.push({ end: now + spec.lengthMs, priority: spec.priority });
    this.lastByCategory.set(spec.category, now);
    this.peak = Math.max(this.peak, this.active.length);
    return true;
  }

  resetPeak() {
    this.peak = this.active.length;
    this.denied = 0;
  }
}

/** The budget's entry for each event: its category, rank, spacing and how long it rings. */
export const VOICE_SPECS: Record<SoundEvent, VoiceSpec> = {
  'ui.click': { category: 'ui', priority: 4, gapMs: 30, lengthMs: 80 },
  'ui.tool': { category: 'ui', priority: 4, gapMs: 30, lengthMs: 80 },
  'ui.open': { category: 'ui.screen', priority: 4, gapMs: 60, lengthMs: 200 },
  'ui.close': { category: 'ui.screen', priority: 4, gapMs: 60, lengthMs: 200 },
  'ui.lowfunds': { category: 'ui.alert', priority: 4, gapMs: 2500, lengthMs: 400 },
  'build.place': { category: 'build.place', priority: 2, gapMs: 90, lengthMs: 200 },
  'build.remove': { category: 'build.remove', priority: 2, gapMs: 90, lengthMs: 250 },
  'build.invalid': { category: 'refuse', priority: 4, gapMs: 140, lengthMs: 250 },
  'station.upgrade': { category: 'upgrade', priority: 3, gapMs: 250, lengthMs: 700 },
  'upgrade.done': { category: 'upgrade', priority: 3, gapMs: 250, lengthMs: 1100 },
  'train.dispatch': { category: 'train.depart', priority: 1, gapMs: 250, lengthMs: 400 },
  'train.whistle': { category: 'train.horn', priority: 1, gapMs: 400, lengthMs: 1200 },
  'train.arrive': { category: 'train.arrive', priority: 1, gapMs: 250, lengthMs: 1200 },
  'train.load': { category: 'train.load', priority: 1, gapMs: 140, lengthMs: 300 },
  'train.deliver': { category: 'train.deliver', priority: 2, gapMs: 160, lengthMs: 600 },
  'cash.earn': { category: 'cash', priority: 3, gapMs: 110, lengthMs: 1100 },
  'contract.accept': { category: 'contract', priority: 3, gapMs: 250, lengthMs: 400 },
  'contract.done': { category: 'contract', priority: 3, gapMs: 250, lengthMs: 1600 },
  'contract.fail': { category: 'contract', priority: 3, gapMs: 250, lengthMs: 900 },
  'gacha.pull': { category: 'gacha', priority: 3, gapMs: 100, lengthMs: 500 },
  'gacha.reveal': { category: 'gacha', priority: 3, gapMs: 100, lengthMs: 300 },
  'gacha.ssr': { category: 'gacha', priority: 3, gapMs: 100, lengthMs: 1600 },
  'tier.up': { category: 'stinger', priority: 4, gapMs: 1500, lengthMs: 3500 },
  'land.buy': { category: 'stinger', priority: 4, gapMs: 1500, lengthMs: 1500 },
  'game.bankrupt': { category: 'stinger', priority: 4, gapMs: 1500, lengthMs: 3000 },
  'contract.offer': { category: 'offer', priority: 3, gapMs: 1500, lengthMs: 700 },
  'train.stuck': { category: 'train.stuck', priority: 1, gapMs: 2000, lengthMs: 800 },
  'day.break': { category: 'day.break', priority: 1, gapMs: 300000, lengthMs: 3000 },
  'train.goods': { category: 'train.goods', priority: 1, gapMs: 3000, lengthMs: 800 },
  'milestone.first': { category: 'first', priority: 4, gapMs: 500, lengthMs: 2000 },
};

// ------------------------------------------------------------------ the level table

/**
 * What each sound should measure at the default volume, in dBFS RMS over its audible span. Routine
 * sounds sit at or under -29 and a reward at -27 or over, so the sound heard most is never the
 * loudest. `synth.ts` trims each recipe to its row (`SYNTH_TRIM_DB`); `levels.test.ts` of the audit
 * measures it offline.
 */
export const TARGET_RMS_DB: Record<SoundEvent, number> = {
  'ui.click': -29,
  'ui.tool': -29,
  'ui.open': -30,
  'ui.close': -31,
  'ui.lowfunds': -31,
  'build.place': -29,
  'build.remove': -30,
  'build.invalid': -29,
  'station.upgrade': -29,
  'upgrade.done': -27,
  'train.dispatch': -29,
  'train.whistle': -30,
  'train.arrive': -31,
  'train.load': -30,
  'train.deliver': -31,
  'cash.earn': -28,
  'contract.accept': -29,
  'contract.done': -25,
  'contract.fail': -29,
  'gacha.pull': -33,
  'gacha.reveal': -31,
  'gacha.ssr': -26,
  'tier.up': -20.5,
  'land.buy': -27,
  'game.bankrupt': -29,
  'contract.offer': -31,
  'train.stuck': -31,
  'day.break': -31,
  'milestone.first': -25,
  'train.goods': -31,
};

/** The events that are a reward or a milestone: never quieter than a routine sound. */
export const REWARD_EVENTS: readonly SoundEvent[] = [
  'cash.earn',
  'contract.done',
  'upgrade.done',
  'gacha.ssr',
  'tier.up',
  'land.buy',
  'milestone.first',
];

/** The loudest a routine (non-reward) sound may be, dBFS RMS. */
export const ROUTINE_CEILING_DB = -29;

// ------------------------------------------------------------------ position, zoom, distance

/** What the camera looks like to the ear. */
export interface ListenerView {
  /** viewport size in screen pixels */
  w: number;
  h: number;
  zoom: number;
}

export interface Spatial {
  /** -0.7 (left) to 0.7 (right) */
  pan: number;
  /** linear gain, 0 for a sound too far to hear */
  gain: number;
  /** a lowpass cutoff in Hz for a sound beyond the screen's edge, or 0 for none */
  muffle: number;
  audible: boolean;
}

/** What is left of a sound from under the ground, and the lowpass it comes through, Hz. */
export const BELOW_GAIN = 0.4;
export const BELOW_CUTOFF = 700;

/** A sound from under the ground: quieter, and dull. */
export function underground(sp: Spatial): Spatial {
  return {
    ...sp,
    gain: sp.gain * BELOW_GAIN,
    muffle: Math.min(sp.muffle || BELOW_CUTOFF, BELOW_CUTOFF),
  };
}

/** The stereo position of a screen x. */
export function panFromScreen(sx: number, w: number): number {
  if (w <= 0) return 0;
  return clamp(((sx - w / 2) / (w / 2)) * 0.7, -0.7, 0.7);
}

/** Zoomed out, the world is further away: 0.45 at the widest zoom, 1 at 2x and closer. */
export function zoomFactor(zoom: number): number {
  return clamp(0.35 + (0.65 * zoom) / 2, 0.45, 1);
}

/** How far a screen point lies from the centre, in half-screens (the edge's midpoint is 1). */
export function screenDistance(sx: number, sy: number, w: number, h: number): number {
  const dx = (sx - w / 2) / Math.max(1, w / 2);
  const dy = (sy - h / 2) / Math.max(1, h / 2);
  return Math.hypot(dx, dy);
}

/** Past this a sound is off screen and heard through a wall. */
export const OFFSCREEN_DISTANCE = 1.2;
/** Past this it is not heard at all. */
export const FAR_DISTANCE = 3;

/** Pan, gain and muffling of a sound at screen position (`sx`, `sy`). */
export function spatialize(sx: number, sy: number, view: ListenerView): Spatial {
  const d = screenDistance(sx, sy, view.w, view.h);
  const pan = panFromScreen(sx, view.w);
  if (d >= FAR_DISTANCE) return { pan, gain: 0, muffle: 0, audible: false };
  const near = d <= OFFSCREEN_DISTANCE;
  // on screen: a gentle slope from 1 at the centre; beyond the edge it falls to nothing
  const slope = near
    ? 1 - 0.3 * (d / OFFSCREEN_DISTANCE)
    : 0.7 * Math.pow(1 - (d - OFFSCREEN_DISTANCE) / (FAR_DISTANCE - OFFSCREEN_DISTANCE), 1.5);
  const gain = slope * zoomFactor(view.zoom);
  return { pan, gain, muffle: near ? 0 : 900, audible: gain > 0.02 };
}

// ------------------------------------------------------------------ drag-laying

/** A tile laid within this of the last belongs to the same drag, milliseconds. */
export const DRAG_GAP_MS = 450;

/** The pitch multiplier of the `n`th tile of a drag (0 for the first): +2 % a tile, up to +30 %. */
export function dragPitch(n: number): number {
  return 1 + Math.min(0.3, 0.02 * Math.max(0, n));
}

// ------------------------------------------------------------------ the trains

export type Traction = 'steam' | 'diesel' | 'electric' | 'magnetic';

/** At most this many trains have a voice of their own. */
export const TRAIN_VOICE_CAP = 6;

/** The game's clock speed as the ear takes it: 3x sounds a little brisker, never a machine gun. */
export function clockFeel(clockSpeed: number): number {
  return Math.pow(clamp(clockSpeed, 0, 3), 0.55);
}

/** Chuffs per second of a steam engine at `speed` tiles per second. */
export function chuffRate(speed: number, clockSpeed: number): number {
  if (speed < 0.04 || clockSpeed <= 0) return 0;
  return Math.min(7, (1.8 + 2.6 * speed) * clockFeel(clockSpeed));
}

/** Rail-joint clacks per second. */
export function clackRate(speed: number, clockSpeed: number): number {
  if (speed < 0.04 || clockSpeed <= 0) return 0;
  return Math.min(8, 2.2 * speed * clockFeel(clockSpeed));
}

/** Pitch of the electric whine and the magnetic hum: 0 at a standstill to 1 at `topSpeed`. */
export const speedShare = (speed: number, topSpeed = 2.5) => clamp(speed / topSpeed, 0, 1);

/**
 * The `cap` voices nearest the centre among the candidates that are audible, nearest first. A
 * candidate with `d` of `Infinity` is out of range.
 */
export function pickNearest<T extends { d: number }>(cands: readonly T[], cap: number): T[] {
  return cands
    .filter((c) => Number.isFinite(c.d))
    .sort((a, b) => a.d - b.d)
    .slice(0, cap);
}

/**
 * Which trains keep, lose and gain a voice. A train that has one and is still wanted keeps it
 * (so a voice never hops between two trains of equal distance); the others are dropped and the
 * wanted ones that have none are added, never past `cap` in all.
 */
export function planVoices(
  current: readonly number[],
  wanted: readonly number[],
  cap: number,
): { keep: number[]; drop: number[]; add: number[] } {
  const want = new Set(wanted.slice(0, cap));
  const keep = current.filter((id) => want.has(id));
  const drop = current.filter((id) => !want.has(id));
  const add = wanted.filter((id) => want.has(id) && !keep.includes(id)).slice(0, cap - keep.length);
  return { keep, drop, add };
}

/** The horn of a locomotive: steam chime whistle, diesel two-tone, electric, or the maglev's hum. */
export function tractionOf(type: 'steam' | 'diesel' | 'electric', maglev: boolean): Traction {
  return maglev ? 'magnetic' : type;
}

export type HornMode = 'depart' | 'arrive';

/** Seconds one train waits between two horns. */
export const HORN_PER_TRAIN_S = 8;
/** Seconds before a train's arrival may sound again, or its departure toot follow it. */
export const ARRIVE_SPACING_S = 3;
/** Seconds the focused train's long arrival whistle is held back after the squeal. */
export const ARRIVE_WHISTLE_DELAY_S = 1.1;
/** Milliseconds between any two horns on the map. */
export const HORN_GLOBAL_MS = 400;

/**
 * When a train may sound its horn: a departure toot only where it is heard, the long arrival
 * whistle only for the train the player follows or has selected, and no train twice within 8 s.
 */
export class HornGate {
  private lastByTrain = new Map<number, number>();
  private lastArrive = new Map<number, number>();
  private lastAny = -Infinity;

  /**
   * A train came in at `now` (ms): true when its arrival may sound, false when it sounded less
   * than ARRIVE_SPACING_S ago (an end-stop reverse looks like a second arrival).
   */
  arrival(trainId: number, now: number): boolean {
    const last = this.lastArrive.get(trainId);
    if (last !== undefined && now >= last && now - last < ARRIVE_SPACING_S * 1000) return false;
    this.lastArrive.set(trainId, now);
    return true;
  }

  /** `now` in milliseconds. */
  allow(
    trainId: number,
    mode: HornMode,
    now: number,
    ctx: { focused: boolean; audible: boolean },
  ): boolean {
    if (!ctx.audible) return false;
    if (mode === 'arrive' && !ctx.focused) return false;
    // a departure toot right after the arrival squeal is the same trip said twice
    const came = this.lastArrive.get(trainId);
    if (
      mode === 'depart' &&
      came !== undefined &&
      now >= came &&
      now - came < ARRIVE_SPACING_S * 1000
    )
      return false;
    const last = this.lastByTrain.get(trainId);
    if (last !== undefined && now >= last && now - last < HORN_PER_TRAIN_S * 1000) return false;
    if (now >= this.lastAny && now - this.lastAny < HORN_GLOBAL_MS) return false;
    this.lastByTrain.set(trainId, now);
    this.lastAny = now;
    return true;
  }

  forget(trainId: number) {
    this.lastByTrain.delete(trainId);
    this.lastArrive.delete(trainId);
  }
}

// ------------------------------------------------------------------ pre-rendered one-shots

/**
 * One steam chuff as samples: pink-ish noise through a bandpass that falls from 600 to 300 Hz, a
 * soft 5 ms attack and a 60 ms decay, with a 55 Hz body under it. `rand` varies each variant.
 */
export function renderChuff(sampleRate: number, rand: () => number, lengthS = 0.13): Float32Array {
  const n = Math.max(8, Math.floor(sampleRate * lengthS));
  const out = new Float32Array(n);
  // a state-variable bandpass run by hand, so the sample buffer is made once at start-up
  let low = 0;
  let band = 0;
  let pink = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const white = rand() * 2 - 1;
    pink = 0.97 * pink + 0.22 * white;
    const f = 600 * Math.pow(0.5, Math.min(1, t / 0.07));
    const k = 2 * Math.sin((Math.PI * f) / sampleRate);
    low += k * band;
    const high = pink - low - 0.9 * band;
    band += k * high;
    const attack = Math.min(1, t / 0.005);
    const env = attack * Math.exp(-t / 0.028);
    const body = Math.sin(2 * Math.PI * 55 * t) * Math.exp(-t / 0.03) * 0.3;
    out[i] = (band * 2.2 * env + body * env) * 0.9;
  }
  return normalizePeak(out, 0.8);
}

/** One rail-joint clack: 2 ms of bandpassed noise and 35 ms of a 140 Hz sine. */
export function renderClack(sampleRate: number, rand: () => number, lengthS = 0.06): Float32Array {
  const n = Math.max(8, Math.floor(sampleRate * lengthS));
  const out = new Float32Array(n);
  let low = 0;
  let band = 0;
  const k = 2 * Math.sin((Math.PI * 1800) / sampleRate);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const white = rand() * 2 - 1;
    low += k * band;
    const high = white - low - 0.3 * band;
    band += k * high;
    const tick = band * Math.exp(-t / 0.0012) * Math.min(1, t / 0.0004);
    const thump = Math.sin(2 * Math.PI * 140 * t) * Math.exp(-t / 0.012) * Math.min(1, t / 0.002);
    out[i] = tick * 0.9 + thump * 0.8;
  }
  return normalizePeak(out, 0.8);
}

function normalizePeak(buf: Float32Array, target: number): Float32Array {
  let peak = 0;
  for (const x of buf) peak = Math.max(peak, Math.abs(x));
  if (peak > 0) for (let i = 0; i < buf.length; i++) buf[i] *= target / peak;
  return buf;
}

/**
 * A reverb impulse, stereo: noise under `(1 - t/T)^3.5`, lowpassed by a one-pole filter whose
 * cutoff falls from 5 kHz to 2 kHz across the tail, so the room is warm and closes in. The two
 * channels are different noise, which is the width.
 */
export function renderImpulse(
  sampleRate: number,
  rand: () => number,
  seconds = 1.4,
): [Float32Array, Float32Array] {
  const n = Math.max(8, Math.floor(sampleRate * seconds));
  const make = () => {
    const out = new Float32Array(n);
    let y = 0;
    for (let i = 0; i < n; i++) {
      const p = i / n;
      const fc = 5000 - 3000 * p;
      const a = 1 - Math.exp((-2 * Math.PI * fc) / sampleRate);
      y += a * (rand() * 2 - 1 - y);
      out[i] = y * Math.pow(1 - p, 3.5);
    }
    return out;
  };
  const l = make();
  const r = make();
  // roughly unit energy, so a send of 0.2 is a fifth of the dry signal's body
  let e = 0;
  for (let i = 0; i < n; i++) e += l[i] * l[i] + r[i] * r[i];
  const k = e > 0 ? 1 / Math.sqrt(e / 2) : 1;
  for (let i = 0; i < n; i++) {
    l[i] *= k * 0.25;
    r[i] *= k * 0.25;
  }
  return [l, r];
}

/** Paul Kellet's pink filter over white noise, `n` samples. */
export function renderPink(n: number, rand: () => number): Float32Array {
  const out = new Float32Array(n);
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return out;
}

/**
 * The money stingers (`milestone.first` kinds): the first money, the first and the fifth contract,
 * and the earned round numbers. Several can land in one moment (a first payout is all of the first
 * contract, the first money and 1,000 earned); exactly one plays, the biggest of them. Listed by
 * rank, biggest first.
 */
export const MONEY_STINGER_RANK = [8, 7, 9, 2, 6, 1] as const;

/** The one stinger of those that landed together, or null when none did. */
export function pickStinger(kinds: readonly number[]): number | null {
  for (const k of MONEY_STINGER_RANK) if (kinds.includes(k)) return k;
  return null;
}
