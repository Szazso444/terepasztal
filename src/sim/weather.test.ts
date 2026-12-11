import { describe, it, expect, beforeEach } from 'vitest';
import { Weather, setSeasonOffset } from './weather';
import { rules, DEFAULT_RULES, daySeconds } from './rules';
import { SIM_STEP } from './time';
import { Rng } from '../engine/rng';
import { forAll } from '../testing/property';

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSeasonOffset(0);
});

/** Share of the gap to the target the visible strength closes per game second of `dt`. */
const EASE_PER_SECOND = 0.6;

describe('Weather eases by the game seconds it is given', () => {
  it('each tick of dt closes min(1, 0.6 dt) of the gap to the target, and never passes it', () => {
    let eased = 0;
    forAll(
      (rng) => ({
        seed: rng.int(1, 2 ** 31 - 1),
        season: rng.int(0, 3),
        dt: rng.pick([SIM_STEP, 0.01, 0.25, 1, 2]),
      }),
      ({ seed, season, dt }) => {
        setSeasonOffset(season);
        const weather = new Weather(new Rng(seed));
        const keep = 1 - Math.min(1, dt * EASE_PER_SECOND);
        // The closed form: `ticks` ticks after the target last changed, from where it stood then.
        let target = weather.intensity;
        let from = weather.visible;
        let ticks = 0;
        for (let k = 1; k * dt <= 2 * daySeconds(); k++) {
          const now = k * dt;
          const before = weather.visible;
          weather.tick(now, Math.floor(now / daySeconds()) + 1, dt);
          if (weather.intensity !== target) {
            target = weather.intensity;
            from = before;
            ticks = 0;
          }
          ticks++;
          const v = weather.visible;
          const expected = target + (from - target) * keep ** ticks;
          const where = `tick ${k} at ${now} s (${weather.kind} ${target})`;
          if (!(Math.abs(v - expected) <= 1e-9))
            throw new Error(`${where}: visible ${v}, closed form ${expected}`);
          if (v < Math.min(before, target) || v > Math.max(before, target))
            throw new Error(`${where}: visible went from ${before} to ${v}, past its target`);
          const f = weather.speedFactor();
          if (!(f >= 0.88 && f <= 1)) throw new Error(`${where}: speedFactor ${f}`);
          if (target > 0 && Math.abs(v - before) > 0) eased++;
        }
      },
    );
    // Not vacuous: rain or fog came and the strength moved towards it.
    expect(eased).toBeGreaterThan(1000);
  }, 20_000);
});

describe('Weather.hold overlay', () => {
  const DAY = () => daySeconds();
  /** run a weather for `days` days of SIM_STEP-free coarse ticks, recording stream and reading */
  function run(seed: number, hold?: { from: number; until: number; kind: 'rain' | 'fog' }) {
    const w = new Weather(new Rng(seed));
    const log: { rng: unknown; next: number; kind: string; own: string; intensity: number }[] = [];
    const dt = DAY() / 40;
    for (let k = 1; k <= 40 * 8; k++) {
      const now = k * dt;
      if (hold && k === Math.round(hold.from / dt)) w.hold(hold.kind, 0.9, hold.until);
      w.tick(now, Math.floor(now / DAY()) + 1, dt);
      log.push({
        rng: w.rng.state,
        next: w.toJSON().nextChangeAt,
        kind: w.kind,
        own: w.toJSON().kind,
        intensity: w.intensity,
      });
    }
    return { w, log, dt };
  }

  it('leaves the RNG state and change schedule identical, and the reading is the held one', () => {
    forAll(
      (rng) => ({ seed: rng.int(1, 2 ** 31 - 1), kind: rng.pick(['rain', 'fog'] as const) }),
      ({ seed, kind }) => {
        const from = 2 * DAY();
        const until = 4 * DAY();
        const a = run(seed);
        const b = run(seed, { from, until, kind });
        const dt = a.dt;
        for (let i = 0; i < a.log.length; i++) {
          const now = (i + 1) * dt;
          expect(b.log[i].rng).toEqual(a.log[i].rng);
          expect(b.log[i].next).toBe(a.log[i].next);
          expect(b.log[i].own).toBe(a.log[i].own);
          if (now >= from && now < until) {
            expect(b.log[i].kind).toBe(kind);
            expect(b.log[i].intensity).toBe(0.9);
          } else {
            expect(b.log[i].kind).toBe(a.log[i].kind);
            expect(b.log[i].intensity).toBe(a.log[i].intensity);
          }
        }
        expect(b.w.holding()).toBeNull();
        expect(b.w.visible).toBeCloseTo(a.w.visible, 6);
      },
    );
  });

  it('a new hold replaces the one running, and release ends it', () => {
    const w = new Weather(new Rng(7));
    w.hold('rain', 0.8, 1000);
    w.hold('fog', 0.5, 2000);
    expect(w.kind).toBe('fog');
    expect(w.intensity).toBe(0.5);
    expect(w.holding()).toEqual({ kind: 'fog', intensity: 0.5, until: 2000 });
    w.release();
    expect(w.holding()).toBeNull();
  });

  it('the hold round-trips through plain JSON and leaves toJSON unchanged in shape', () => {
    const w = new Weather(new Rng(9));
    w.hold('rain', 0.7, 500);
    const keys = Object.keys(w.toJSON()).sort();
    const copy = new Weather(new Rng(9));
    copy.loadHold(JSON.parse(JSON.stringify(w.holdToJSON())));
    expect(copy.holding()).toEqual(w.holding());
    expect(copy.kind).toBe('rain');
    copy.loadHold(null);
    expect(copy.holding()).toBeNull();
    expect(keys).toEqual(['intensity', 'kind', 'nextChangeAt', 'rng']);
  });
});

describe('Weather kind and intensity setters', () => {
  it('set the stream own weather, which a hold still covers', () => {
    const w = new Weather(new Rng(7));
    w.kind = 'fog';
    w.intensity = 0.5;
    expect(w.toJSON()).toMatchObject({ kind: 'fog', intensity: 0.5 });
    w.hold('rain', 0.9, 100);
    expect(w.kind).toBe('rain');
    w.release();
    expect(w.kind).toBe('fog');
  });
});
