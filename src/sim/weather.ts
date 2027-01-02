import type { Rng } from '../engine/rng';
import { STR } from '../strings';
import { hasResearch } from './researchEffects';
import { rules, daySeconds } from './rules';
import { windAt, windSeedOf, type WindState } from './wind';

export type WeatherKind = 'clear' | 'rain' | 'fog';
/** A situation's hold on the weather: plain data, saved by the situations part. */
export interface WeatherHold {
  kind: 'rain' | 'fog';
  intensity: number;
  /** game time (seconds) at which the hold ends */
  until: number;
}
/** default season length; the live value comes from rules.seasonDays */
export const SEASON_DAYS = 6;
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

/** Which season day 1 falls in (set from the player's calendar on a new game). */
let seasonOffset = 0;
export function setSeasonOffset(i: number) {
  seasonOffset = ((i % 4) + 4) % 4;
}
export function getSeasonOffset() {
  return seasonOffset;
}
/** Season of the real calendar: month-based, northern hemisphere; spring when unknown. */
export function seasonFromDate(d = new Date()): number {
  const m = d.getMonth();
  if (Number.isNaN(m)) return 0;
  return m >= 2 && m <= 4 ? 0 : m >= 5 && m <= 7 ? 1 : m >= 8 && m <= 10 ? 2 : 3;
}
export function seasonOf(day: number): Season {
  return SEASONS[(Math.floor((day - 1) / rules.seasonDays) + seasonOffset) % 4];
}
export function daysUntilNextSeason(day: number) {
  return rules.seasonDays - ((day - 1) % rules.seasonDays);
}

/** Multiply tints for ground / props and a production multiplier per station type. */
/** A season over the world: its colour on the ground and on what stands there, and its snow. */
export const SEASON_FX: Record<
  Season,
  { ground: number; props: number; snow: number; label: string }
> = {
  spring: {
    ground: 0xf4fff0,
    props: 0xffffff,
    snow: 0,
    get label() {
      return STR.placing.season.spring;
    },
  },
  summer: {
    ground: 0xfff4dc,
    props: 0xf8f2dc,
    snow: 0,
    get label() {
      return STR.placing.season.summer;
    },
  },
  autumn: {
    ground: 0xffe8c8,
    // the leaves have their own autumn (render/seasonCoat.ts)
    props: 0xfaeedc,
    snow: 0,
    get label() {
      return STR.placing.season.autumn;
    },
  },
  winter: {
    ground: 0xe4ebf4,
    props: 0xe6edf6,
    snow: 0.66,
    get label() {
      return STR.placing.season.winter;
    },
  },
};
const PRODUCTION: Record<string, [number, number, number, number]> = {
  farm: [1.0, 1.1, 1.35, 0.5],
  lumber: [1.0, 1.0, 1.0, 0.8],
  quarry: [1.0, 1.0, 1.0, 0.85],
};
export function productionMul(stationDefId: string, season: Season) {
  const row = PRODUCTION[stationDefId];
  if (!row) return 1;
  // the card: in winter the harvest comes in as it does in spring
  const at = season === 'winter' && hasResearch('winter_crops') ? 'spring' : season;
  return row[SEASONS.indexOf(at)];
}

/**
 * What a day of this weather does to the frost, which freezes the waters (ice.ts): a clear winter
 * day adds a little, falling snow nearly three times as much, and fog hardly anything, so in a dry
 * winter the large lakes keep open water and in a snowy one they close. The first cold nights come
 * on the last day of autumn. In the last quarter of winter the sun holds it where it is, and in
 * spring it goes in two or three days, sooner in the rain.
 */
export function frostADay(day: number, kind: WeatherKind, intensity: number): number {
  const wet = kind === 'rain' ? intensity : 0,
    left = daysUntilNextSeason(day) / rules.seasonDays,
    /** a season of six days sets the pace: a longer one takes as much longer to freeze */
    pace = SEASON_DAYS / rules.seasonDays;
  switch (seasonOf(day)) {
    case 'autumn':
      return left <= 1 / SEASON_DAYS ? 0.12 * pace : -0.5 * pace;
    case 'winter':
      if (left <= 0.25) return (kind === 'clear' ? -0.06 : 0.12 * wet) * pace;
      return (kind === 'fog' ? 0.06 : 0.14 + 0.26 * wet) * pace;
    case 'spring':
      return -(kind === 'fog' ? 0.3 : 0.42 + 0.5 * wet) * pace;
    default:
      return -1.5 * pace;
  }
}

export interface WeatherJSON {
  kind: WeatherKind;
  intensity: number;
  nextChangeAt: number;
  rng: number;
  /** left out at 0 */
  frost?: number;
}

/** Slow-changing weather driven by a seeded RNG; the season biases the odds. */
export class Weather {
  /** what the weather's own stream rolled; it advances the same with or without a hold */
  private ownKind: WeatherKind = 'clear';
  private ownIntensity = 0;
  private held: WeatherHold | null = null;
  /** The weather in force: the held kind while a hold lasts, else the stream's own. */
  get kind(): WeatherKind {
    return this.held ? this.held.kind : this.ownKind;
  }
  /** sets the stream's own weather (scenes and dev tools); a hold in force still shows over it */
  set kind(k: WeatherKind) {
    this.ownKind = k;
  }
  /** 0..1 target strength of the weather in force */
  get intensity() {
    return this.held ? this.held.intensity : this.ownIntensity;
  }
  set intensity(v: number) {
    this.ownIntensity = v;
  }
  /**
   * Hold the weather at `kind` and `intensity` until game time `until`, replacing any hold. This
   * is an overlay: the RNG and `nextChangeAt` are not touched, so the stream's own weather shows
   * again when the hold ends. The wind follows the held rain or fog by its usual rule.
   */
  hold(kind: 'rain' | 'fog', intensity: number, until: number) {
    this.held = { kind, intensity: Math.max(0, Math.min(1, intensity)), until };
  }
  release() {
    this.held = null;
  }
  holding(): WeatherHold | null {
    return this.held ? { ...this.held } : null;
  }
  /** the hold as plain data, or null; the situations part saves it */
  holdToJSON(): WeatherHold | null {
    return this.holding();
  }
  loadHold(j: WeatherHold | null | undefined) {
    this.held = j ? { ...j } : null;
  }
  /** smoothed strength used by renderers */
  visible = 0;
  private nextChangeAt = 0;
  /** How hard it has frozen, 0 to 1: what the waters' ice goes by (ice.ts). */
  frost = 0;
  /**
   * The wind goes with the weather (wind.ts): a function of the world, the time and the rain and
   * fog showing, evaluated each tick and kept here for the renderers. None of it is saved; the
   * seed comes from the RNG's start, which the world's seed fixes, before a load moves the RNG.
   */
  readonly windSeed: number;
  wind: WindState;
  /** eased shares of the target that rain and fog show, which the wind follows (not saved) */
  private rainShown = 0;
  private fogShown = 0;
  constructor(readonly rng: Rng) {
    this.windSeed = windSeedOf(rng.state);
    this.wind = windAt(this.windSeed, 0);
  }

  /**
   * Bring `wind` to game time `now`. The weather setting being off stills the rain and fog, not
   * the wind, so Step calls this with `withWeather` false then and the wind blows without them.
   */
  updateWind(now: number, withWeather = true) {
    this.wind = windAt(
      this.windSeed,
      now,
      withWeather ? { rain: this.rainShown, fog: this.fogShown } : undefined,
    );
  }

  /**
   * `dt` is game seconds, so the eased strength, and the train speed it feeds, follow game time
   * the same way at every game speed.
   */
  tick(now: number, day: number, dt: number) {
    if (this.held && now >= this.held.until) this.held = null;
    this.frost = Math.max(
      0,
      Math.min(1, this.frost + (frostADay(day, this.kind, this.visible) * dt) / daySeconds()),
    );
    if (now >= this.nextChangeAt) {
      const s = seasonOf(day);
      const r = this.rng.next();
      const rainP = (s === 'summer' ? 0.18 : s === 'winter' ? 0.22 : 0.3) * rules.rainChanceMul;
      const fogP = (s === 'autumn' ? 0.28 : s === 'winter' ? 0.22 : 0.1) * rules.fogChanceMul;
      if (r < rainP) {
        this.ownKind = 'rain';
        this.ownIntensity = 0.4 + this.rng.next() * 0.6;
      } else if (r < rainP + fogP) {
        this.ownKind = 'fog';
        this.ownIntensity = 0.35 + this.rng.next() * 0.5;
      } else {
        this.ownKind = 'clear';
        this.ownIntensity = 0;
      }
      this.nextChangeAt = now + (0.25 + this.rng.next() * 1.0) * daySeconds();
    }
    // ease the visible strength towards the target
    const ease = Math.min(1, dt * 0.6);
    this.visible += (this.intensity - this.visible) * ease;
    // the same easing split by kind, so a change of kind lets the old one fade rather than cut
    this.rainShown += ((this.kind === 'rain' ? this.intensity : 0) - this.rainShown) * ease;
    this.fogShown += ((this.kind === 'fog' ? this.intensity : 0) - this.fogShown) * ease;
    this.updateWind(now);
  }
  /** Train speed multiplier from the weather. */
  speedFactor() {
    if (hasResearch('ballast')) return 1;
    if (this.kind === 'rain') return 1 - 0.12 * this.visible;
    if (this.kind === 'fog') return 1 - 0.06 * this.visible;
    return 1;
  }
  /** What the sky does, in words: in winter what falls is snow. */
  label(season?: Season | null) {
    return STR.hud.sky[this.kind === 'rain' && season === 'winter' ? 'snow' : this.kind];
  }
  toJSON(): WeatherJSON {
    return {
      kind: this.ownKind,
      intensity: this.ownIntensity,
      nextChangeAt: this.nextChangeAt,
      rng: this.rng.state,
      // only while it freezes; a save from before the ice has none, and its winter begins to freeze
      ...(this.frost > 0 && { frost: Math.round(this.frost * 1e4) / 1e4 }),
    };
  }
  load(j: WeatherJSON) {
    this.frost = Math.max(0, Math.min(1, j.frost ?? 0));
    this.ownKind = j.kind;
    this.ownIntensity = j.intensity;
    this.visible = j.intensity;
    this.rainShown = j.kind === 'rain' ? j.intensity : 0;
    this.fogShown = j.kind === 'fog' ? j.intensity : 0;
    this.nextChangeAt = j.nextChangeAt;
    this.rng.state = j.rng;
  }
}
