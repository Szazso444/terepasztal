import { describe, expect, it, vi } from 'vitest';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

import {
  DEFAULT_CONTENT,
  EVENT_EFFECT_KINDS,
  EVENT_LIMITS,
  validateContent,
  type EventDef,
  type EventEffect,
} from '../data/content';
import {
  CHECK_DAYS,
  EventSystem,
  eligible,
  type EventEnv,
  type EventRules,
  type EventWorld,
  type OpenEvent,
} from './events';
import { eventTexts } from '../ui/eventView';

const cfg = DEFAULT_CONTENT.events;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const ON: EventRules = { eventsOn: 1, eventRateMul: 1 };
const MOD_KINDS = new Set<string>(['townPassengers', 'stationRate', 'trainSpeed']);

/** A world that changes with the day, from nothing but the day (no RNG): conditions come and go. */
function worldAt(days: number): EventWorld {
  const hour = Math.round(days * 24);
  const day = Math.floor(days);
  const seasons = ['spring', 'summer', 'autumn', 'winter'];
  const weather = (['rain', 'fog', 'storm'] as const).filter((_, i) => (hour + day + i) % 3 === 0);
  return {
    days,
    season: seasons[Math.floor(day / 7) % 4],
    weather,
    tier: Math.floor(day / 30) % 4,
    trains: 1 + (day % 5),
    running: true,
    towns: day % 4 === 0 ? [] : [11, 12],
    offers: day % 3 === 0 ? [] : [1, 2],
    active: day % 5 === 0 ? [] : [3],
    producers: day % 6 === 0 ? [] : [21, 22],
  };
}

interface Fired {
  day: number;
  open: OpenEvent;
  world: EventWorld;
}
/** Hourly checks over `until` days; each event fired is closed `holdHours` checks later. */
function drive(seed: number, until: number, r: EventRules, holdHours = 1) {
  const sys = new EventSystem(seed);
  const fired: Fired[] = [];
  let closeAt = -1;
  let k = 0;
  for (let d = 0; d <= until; d += CHECK_DAYS, k++) {
    if (sys.open && k >= closeAt) sys.open = null;
    const w = worldAt(d);
    const o = sys.check(w, r);
    if (o) {
      fired.push({ day: d, open: { id: o.id, targets: { ...o.targets } }, world: w });
      closeAt = k + holdHours;
    }
  }
  return { sys, fired };
}

describe('events: determinism', () => {
  it('same seed and same hours give the same events, targets and RNG state', () => {
    for (const seed of SEEDS) {
      const a = drive(seed, 90, { eventsOn: 1, eventRateMul: 2 });
      const b = drive(seed, 90, { eventsOn: 1, eventRateMul: 2 });
      expect(b.fired, `seed ${seed}`).toEqual(a.fired);
      expect(b.sys.rng.state, `seed ${seed}`).toBe(a.sys.rng.state);
      expect(a.fired.length, `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it('different seeds do not all give the same events', () => {
    const runs = SEEDS.map((s) => JSON.stringify(drive(s, 90, ON).fired.map((f) => f.open)));
    expect(new Set(runs).size).toBeGreaterThan(1);
  });
});

describe('events: the rate', () => {
  it('eventsOn 0 and eventRateMul 0 never fire, and draw nothing, over a long run', () => {
    for (const seed of SEEDS)
      for (const r of [
        { eventsOn: 0, eventRateMul: 3 },
        { eventsOn: 1, eventRateMul: 0 },
        { eventsOn: 0, eventRateMul: 0 },
      ]) {
        const { sys, fired } = drive(seed, 300, r);
        expect(fired, `seed ${seed} ${JSON.stringify(r)}`).toEqual([]);
        expect(sys.rng.state, `seed ${seed}`).toBe(new EventSystem(seed).rng.state);
      }
  });

  it('the first event of a seed never comes later at a higher rate (streams aligned until it)', () => {
    // Each eligible check draws exactly one number until the first event, so the first draw below
    // the chance is the same draw or an earlier one when the chance is higher. Exact, not statistical.
    const first = (seed: number, mul: number) =>
      drive(seed, 200, { eventsOn: 1, eventRateMul: mul }).fired[0]?.day ?? Infinity;
    for (const seed of SEEDS) {
      let prev = Infinity;
      for (const mul of [0.25, 0.5, 1, 2, 4, 8]) {
        const d = first(seed, mul);
        expect(d, `seed ${seed} rate x${mul}`).toBeLessThanOrEqual(prev);
        prev = d;
      }
    }
  });

  it('over twelve fixed seeds and 300 days, a higher rate fires no fewer events in total', () => {
    // After the first event the streams diverge, so one seed is not strictly monotone; the total
    // over a fixed seed list is a fixed number, and it must not fall as the rate rises.
    let prev = -1;
    let lowest = -1;
    for (const mul of [0.25, 0.5, 1, 2, 4]) {
      const total = SEEDS.reduce(
        (s, seed) => s + drive(seed, 300, { eventsOn: 1, eventRateMul: mul }).fired.length,
        0,
      );
      expect(total, `rate x${mul}`).toBeGreaterThanOrEqual(prev);
      if (lowest < 0) lowest = total;
      prev = total;
    }
    expect(prev).toBeGreaterThan(0);
    // and the rate does something: sixteen times the rate fires clearly more
    expect(prev).toBeGreaterThan(lowest);
  });
});

describe('events: when one fires', () => {
  it('only while its condition holds, with targets taken from the world that rolled it', () => {
    for (const seed of SEEDS) {
      const { fired } = drive(seed, 200, { eventsOn: 1, eventRateMul: 4 });
      expect(fired.length, `seed ${seed}`).toBeGreaterThan(3);
      for (const f of fired) {
        const def = cfg.events.find((d) => d.id === f.open.id)!;
        const at = `seed ${seed} day ${f.day} ${f.open.id}`;
        expect(eligible(def, f.world), at).toBe(true);
        const t = f.open.targets;
        if (t.town !== undefined) expect(f.world.towns, at).toContain(t.town);
        if (t.station !== undefined) expect(f.world.producers, at).toContain(t.station);
        if (t.contract !== undefined)
          expect([...f.world.offers, ...f.world.active], at).toContain(t.contract);
        // every need of the event got its target
        for (const n of def.when.needs ?? []) {
          const target = n === 'townStation' ? t.town : n === 'producer' ? t.station : t.contract;
          expect(target, `${at} need ${n}`).toBeDefined();
        }
      }
    }
  });

  it('a world where nothing is eligible fires nothing', () => {
    const none = (d: number): EventWorld => ({
      ...worldAt(d),
      season: 'none',
      weather: [],
      tier: 0,
      trains: 0,
      towns: [],
      offers: [],
      active: [],
      producers: [],
    });
    for (const seed of SEEDS) {
      const sys = new EventSystem(seed);
      for (let d = 0; d < 100; d += CHECK_DAYS)
        expect(sys.check(none(d), { eventsOn: 1, eventRateMul: 8 }), `seed ${seed}`).toBeNull();
    }
  });

  it('at most one event is open: while one waits, no check opens another or replaces it', () => {
    for (const seed of SEEDS) {
      const sys = new EventSystem(seed);
      let first: OpenEvent | null = null;
      for (let d = 0; d < 150; d += CHECK_DAYS) {
        const o = sys.check(worldAt(d), { eventsOn: 1, eventRateMul: 8 });
        if (first) {
          expect(o, `seed ${seed} day ${d}`).toBeNull();
          expect(sys.open, `seed ${seed}`).toBe(first);
        } else if (o) first = o;
      }
      expect(first, `seed ${seed}`).not.toBeNull();
    }
  });

  it('an event held open for hours delays the next one by at least that long', () => {
    for (const seed of SEEDS) {
      const { fired } = drive(seed, 150, { eventsOn: 1, eventRateMul: 8 }, 30);
      fired.forEach((f, i) => {
        if (i)
          expect(f.day - fired[i - 1].day, `seed ${seed}`).toBeGreaterThanOrEqual(30 / 24 - 1e-9);
      });
    }
  });
});

describe('events: a timed modifier', () => {
  function envAt(days: number): EventEnv {
    return {
      world: { ...worldAt(0), days, tier: 0 },
      economy: { money: 1e6, earn() {}, spend: () => true },
      contracts: { get: () => undefined, addBonusOffer: () => true },
      notices: { note() {} },
      now: 0,
      daySeconds: 240,
    };
  }

  it('holds from its start until its end time and not at or after it, for every shipped choice', () => {
    let seen = 0;
    for (const def of cfg.events)
      for (const c of def.choices)
        for (const e of c.effects) {
          if (!MOD_KINDS.has(e.kind)) continue;
          for (const start of [0, 1.25, 17.5]) {
            const sys = new EventSystem(1);
            sys.open = { id: def.id, targets: { town: 11, station: 21, contract: 1 } };
            expect(sys.choose(c.id, envAt(start)), `${def.id}/${c.id}`).toBe(true);
            const m = sys.modifiers.find((x) => x.kind === e.kind)!;
            const at = `${def.id}/${c.id} ${e.kind} from ${start}`;
            expect(m, at).toBeDefined();
            expect(m.until - start, at).toBeCloseTo(Math.min(e.days ?? 0, EVENT_LIMITS.maxDays), 9);
            const mulAt = (d: number) =>
              e.kind === 'trainSpeed'
                ? sys.speedMul(d)
                : e.kind === 'stationRate'
                  ? sys.outputMul(d, m.target)
                  : sys.outputMul(d, 999, m.target);
            expect(mulAt(start), at).toBe(m.mul);
            expect(mulAt(m.until - 1e-6), at).toBe(m.mul);
            expect(mulAt(m.until), at).toBe(1);
            expect(mulAt(m.until + 5), at).toBe(1);
            sys.prune(m.until - 1e-6);
            expect(sys.modifiers, at).toHaveLength(1);
            sys.prune(m.until);
            expect(sys.modifiers, at).toEqual([]);
            seen++;
          }
        }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('events.json: the table', () => {
  const effects = (d: EventDef) => d.choices.flatMap((c) => c.effects);
  const known = new Set<string>(EVENT_EFFECT_KINDS);

  it('passes the content validation', () => {
    expect(validateContent(DEFAULT_CONTENT).filter((p) => p.includes('event'))).toEqual([]);
  });

  it('has unique event ids, and unique non-empty choice ids inside each event', () => {
    const ids = cfg.events.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of cfg.events) {
      const cids = d.choices.map((c) => c.id);
      expect(new Set(cids).size, d.id).toBe(cids.length);
      for (const id of [d.id, ...cids]) expect(id.trim(), d.id).not.toBe('');
    }
  });

  it('gives every choice a label and every event its texts for the pop-up', () => {
    for (const d of cfg.events) {
      const t = eventTexts(d.id);
      expect(t, d.id).toBeDefined();
      for (const c of d.choices) expect(t!.choices[c.id]?.trim(), `${d.id}/${c.id}`).toBeTruthy();
      for (const k of Object.keys(t!.choices))
        expect(
          d.choices.some((c) => c.id === k),
          `${d.id} stray label ${k}`,
        ).toBe(true);
    }
  });

  it('uses only effect kinds the system knows, with the numbers each kind reads', () => {
    for (const d of cfg.events)
      for (const e of effects(d)) {
        expect(known.has(e.kind), `${d.id} ${e.kind}`).toBe(true);
        const need = (k: keyof EventEffect) =>
          expect(typeof e[k], `${d.id} ${e.kind} ${k}`).toBe('number');
        if (e.kind === 'money') need('amount');
        if (e.kind === 'contractPayout') need('mul');
        if (e.kind === 'contractTime') need('days');
        if (e.kind === 'offerContract') need('payoutMul');
        if (MOD_KINDS.has(e.kind)) {
          need('mul');
          need('days');
        }
      }
  });

  it('every effect that needs a target is on an event that asks the world for one', () => {
    // an effect with no target is skipped silently by the system, so the player would pay for nothing
    const asks = (d: EventDef, ...n: string[]) =>
      n.some((x) => (d.when.needs ?? []).some((y) => y === x));
    for (const d of cfg.events)
      for (const e of effects(d)) {
        if (e.kind === 'townPassengers') expect(asks(d, 'townStation'), d.id).toBe(true);
        if (e.kind === 'stationRate') expect(asks(d, 'producer'), d.id).toBe(true);
        if (e.kind === 'contractPayout' || e.kind === 'contractTime')
          expect(asks(d, 'openOffer', 'openContract'), d.id).toBe(true);
      }
  });

  it('every event can fire in some world', () => {
    for (const d of cfg.events) {
      const world: EventWorld = {
        days: 50,
        season: d.when.season?.[0] ?? 'summer',
        weather: d.when.weather ?? [],
        tier: d.when.minAge ?? 0,
        trains: d.when.minTrains ?? 1,
        running: true,
        towns: [1],
        offers: [1],
        active: [1],
        producers: [1],
      };
      expect(eligible(d, world), d.id).toBe(true);
      expect(d.weight, d.id).toBeGreaterThan(0);
    }
  });
});
