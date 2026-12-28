import { describe, expect, it, vi } from 'vitest';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

import { DEFAULT_CONTENT, EVENT_EFFECT_KINDS, EVENT_LIMITS } from '../data/content';
import {
  CHECK_DAYS,
  EventSystem,
  choiceAvailable,
  choiceCost,
  eligible,
  freeChoice,
  hourlyChance,
  reserveOf,
  type EventContract,
  type EventEnv,
  type EventWorld,
  SURFACE_ONLY,
} from './events';
import { DEFAULT_RULES, RULE_META } from './rules';

const cfg = DEFAULT_CONTENT.events;
const ON = { eventsOn: 1, eventRateMul: 1 };

function world(over: Partial<EventWorld> = {}): EventWorld {
  return {
    days: 0,
    season: 'summer',
    weather: ['storm', 'fog'],
    tier: 1,
    trains: 3,
    running: true,
    towns: [11, 12],
    offers: [1, 2],
    active: [3],
    producers: [21],
    ...over,
  };
}

interface Fake {
  env: EventEnv;
  contracts: Record<number, EventContract>;
  bonus: number[];
  notes: string[];
}
function fake(money: number, w: EventWorld = world()): Fake {
  const contracts: Record<number, EventContract> = {};
  for (const id of [1, 2, 3])
    contracts[id] = { payout: 1000, expires: 10000, status: id === 3 ? 'active' : 'offer' };
  const bonus: number[] = [];
  const notes: string[] = [];
  const economy = {
    money,
    earn(v: number) {
      this.money += v;
    },
    spend(v: number) {
      if (this.money < v) return false;
      this.money -= v;
      return true;
    },
  };
  return {
    contracts,
    bonus,
    notes,
    env: {
      world: w,
      economy,
      contracts: {
        get: (id) => contracts[id],
        addBonusOffer: (m) => (bonus.push(m), true),
      },
      notices: { note: (e, c) => void notes.push(`${e}:${c}`) },
      now: 1000,
      daySeconds: 240,
    },
  };
}

/** Hourly checks from day 0 to `until`; returns the day and id of every event fired (and closed). */
function run(seed: number, until: number, r = ON, w: Partial<EventWorld> = {}) {
  const sys = new EventSystem(seed);
  const fired: { day: number; id: string; open: boolean }[] = [];
  for (let d = 0; d <= until; d += CHECK_DAYS) {
    const wd = world({ days: d, ...w });
    const o = sys.check(wd, r);
    if (o) {
      fired.push({ day: d, id: o.id, open: true });
      // close it after a random-free fixed pause: next check
      sys.open = null;
    }
  }
  return { sys, fired };
}

describe('the roll', () => {
  it('same seed gives the same events and targets', () => {
    const a = run(5, 60);
    const b = run(5, 60);
    expect(b.fired).toEqual(a.fired);
    expect(a.sys.rng.state).toBe(b.sys.rng.state);
    expect(a.fired.length).toBeGreaterThan(0);
  });

  it('eventsOn 0 or rate 0 fires nothing and draws nothing', () => {
    for (const r of [
      { eventsOn: 0, eventRateMul: 1 },
      { eventsOn: 1, eventRateMul: 0 },
    ]) {
      const { sys, fired } = run(3, 80, r);
      expect(fired).toEqual([]);
      expect(sys.rng.state).toBe(new EventSystem(3).rng.state);
    }
  });

  it('never before day 2.5, within the cooldown, nor with an id inside its cooldown', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { fired } = run(seed, 120, { eventsOn: 1, eventRateMul: 3 });
      expect(fired[0].day, `seed ${seed}`).toBeGreaterThanOrEqual(cfg.rate.firstDay);
      const last: Record<string, number> = {};
      fired.forEach((f, i) => {
        if (i) expect(f.day - fired[i - 1].day, `seed ${seed}`).toBeGreaterThanOrEqual(1 - 1e-9);
        const def = cfg.events.find((d) => d.id === f.id)!;
        if (f.id in last)
          expect(f.day - last[f.id], `seed ${seed} ${f.id}`).toBeGreaterThanOrEqual(
            Math.max(8, def.cooldownDays ?? 0) - 1e-9,
          );
        last[f.id] = f.day;
      });
    }
  });

  it('waits for a station and a running train, and for the open event to close', () => {
    expect(run(2, 40, ON, { running: false }).fired).toEqual([]);
    const sys = new EventSystem(4);
    let n = 0;
    for (let d = 0; d < 80; d += CHECK_DAYS)
      if (sys.check(world({ days: d }), { ...ON, eventRateMul: 3 })) n++;
    expect(n).toBe(1);
  });

  it('fires about eventsPerDay on average', () => {
    const days = 100;
    let total = 0;
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    for (const seed of seeds) {
      const n = run(seed, days).fired.length;
      total += n;
      // a single seed strays, but never wildly (failing seed is in the message)
      expect(n / days, `seed ${seed}`).toBeGreaterThan(0.15);
      expect(n / days, `seed ${seed}`).toBeLessThan(0.5);
    }
    const mean = total / seeds.length / days;
    expect(mean, `mean ${mean}`).toBeGreaterThan(0.25);
    expect(mean, `mean ${mean}`).toBeLessThan(0.42);
  });

  it('hourlyChance follows the rules', () => {
    expect(hourlyChance(cfg, ON)).toBeCloseTo(0.4 / 24);
    expect(hourlyChance(cfg, { eventsOn: 1, eventRateMul: 2 })).toBeCloseTo(0.8 / 24);
    expect(hourlyChance(cfg, { eventsOn: 0, eventRateMul: 2 })).toBe(0);
  });
});

describe('eligibility', () => {
  const by = (id: string) => cfg.events.find((d) => d.id === id)!;
  it('reads each condition from the world', () => {
    expect(eligible(by('festival'), world())).toBe(true);
    expect(eligible(by('festival'), world({ season: 'winter' }))).toBe(false);
    expect(eligible(by('festival'), world({ towns: [] }))).toBe(false);
    expect(eligible(by('storm_line'), world({ weather: ['rain'] }))).toBe(false);
    expect(eligible(by('rush_order'), world({ offers: [] }))).toBe(false);
    expect(eligible(by('late_contract'), world({ active: [] }))).toBe(false);
    expect(eligible(by('farmers_market'), world({ producers: [] }))).toBe(false);
    expect(eligible(by('scrap_buyer'), world({ tier: 0 }))).toBe(false);
    expect(eligible(by('inspector'), world({ trains: 2 }))).toBe(false);
  });
});

describe('effects', () => {
  function open(id: string, targets = {}) {
    const sys = new EventSystem(1);
    sys.open = { id, targets };
    return sys;
  }

  it('no choice takes money below the reserve, from any money', () => {
    for (let money = 0; money <= 20000; money += 137) {
      for (const def of cfg.events)
        for (const c of def.choices) {
          const f = fake(money);
          const sys = open(def.id, { town: 11, contract: 1, station: 21 });
          const ok = sys.choose(c.id, f.env);
          if (!choiceAvailable(c, money, 1)) {
            expect(ok).toBe(false);
            expect(f.env.economy.money).toBe(money);
          } else if (choiceCost(c, 1) > 0) {
            expect(f.env.economy.money).toBe(money - choiceCost(c, 1));
            expect(f.env.economy.money).toBeGreaterThanOrEqual(reserveOf(money));
          }
          expect(f.env.economy.money).toBeGreaterThanOrEqual(0);
        }
    }
  });

  it('every event has a choice that is always available, even with no money', () => {
    for (const def of cfg.events) expect(choiceAvailable(freeChoice(def), 0, 5), def.id).toBe(true);
  });

  it('costs grow with the age', () => {
    const c = cfg.events[0].choices[0];
    expect(choiceCost(c, 3)).toBeGreaterThan(choiceCost(c, 0));
  });

  it('modifiers stay within bounds and replace their kind and target', () => {
    const sys = open('x', { town: 11 });
    (sys as unknown as { cfg: unknown }).cfg = {
      ...cfg,
      events: [
        {
          id: 'x',
          weight: 1,
          when: {},
          choices: [
            { id: 'a', effects: [{ kind: 'trainSpeed', mul: 9, days: 30 }] },
            { id: 'b', effects: [{ kind: 'trainSpeed', mul: 0.1, days: 1 }] },
          ],
        },
      ],
    };
    const f = fake(0, world({ days: 5 }));
    sys.choose('a', f.env);
    expect(sys.modifiers).toHaveLength(1);
    expect(sys.modifiers[0].mul).toBe(EVENT_LIMITS.mulMax);
    expect(sys.modifiers[0].until - 5).toBe(EVENT_LIMITS.maxDays);
    sys.open = { id: 'x', targets: {} };
    sys.choose('b', f.env);
    expect(sys.modifiers).toHaveLength(1);
    expect(sys.modifiers[0].mul).toBe(EVENT_LIMITS.mulMin);
    expect(sys.speedMul(5.5)).toBe(EVENT_LIMITS.mulMin);
    expect(sys.speedMul(6.5)).toBe(1);
    sys.prune(7);
    expect(sys.modifiers).toEqual([]);
  });

  it('town and station modifiers feed outputMul', () => {
    const sys = open('festival', { town: 11 });
    sys.choose('extra', fake(9000, world({ days: 1 })).env);
    expect(sys.outputMul(2, 99, 11)).toBe(1.5);
    expect(sys.outputMul(2, 99, 12)).toBe(1);
    expect(sys.outputMul(5, 99, 11)).toBe(1);
  });

  it('contract effects stay fair, keep half a day, and skip contracts that are not live', () => {
    const f = fake(0);
    open('rush_order', { contract: 1 }).choose('rush', f.env);
    expect(f.contracts[1].payout).toBe(1350);
    expect(f.contracts[1].expires).toBe(10000 - 240);
    // a deadline nearly due is not cut below half a day from now
    f.contracts[2].expires = f.env.now + 100;
    open('rush_order', { contract: 2 }).choose('rush', f.env);
    expect(f.contracts[2].expires).toBe(f.env.now + 100);
    f.contracts[2].expires = f.env.now + 300;
    open('rush_order', { contract: 2 }).choose('rush', f.env);
    expect(f.contracts[2].expires).toBe(f.env.now + 120);
    open('late_contract', { contract: 3 }).choose('grant', f.env);
    expect(f.contracts[3].payout).toBe(850);
    expect(f.contracts[3].expires).toBe(10000 + 480);
    f.contracts[3].status = 'done';
    open('late_contract', { contract: 3 }).choose('grant', f.env);
    expect(f.contracts[3].payout).toBe(850);
  });

  it('a bonus offer goes through the contracts, and the toast is told', () => {
    const f = fake(0);
    open('scrap_buyer').choose('keep', f.env);
    expect(f.bonus).toEqual([1.25]);
    expect(f.notes).toEqual(['scrap_buyer:keep']);
  });

  it('pins the effect kinds', () => {
    expect([...EVENT_EFFECT_KINDS]).toEqual([
      'money',
      'contractPayout',
      'contractTime',
      'offerContract',
      'townPassengers',
      'stationRate',
      'trainSpeed',
      'note',
    ]);
  });
});

describe('the weather and a train below the ground', () => {
  it("spares it the weather events' slowing, and no other", () => {
    const sys = new EventSystem(1);
    sys.setModifier({ kind: 'trainSpeed', target: SURFACE_ONLY, mul: 0.85, until: 9 });
    expect(sys.speedMul(1)).toBeCloseTo(0.85);
    expect(sys.speedMul(1, true)).toBe(1);
    sys.setModifier({ kind: 'trainSpeed', target: 0, mul: 0.95, until: 9 });
    expect(sys.speedMul(1)).toBeCloseTo(0.85 * 0.95);
    expect(sys.speedMul(1, true)).toBeCloseTo(0.95);
  });

  it('marks what is the weather in the shipped events', () => {
    const marked = cfg.events.filter((e) =>
      e.choices.some((c) => c.effects.some((x) => x.surface)),
    );
    expect(marked.map((e) => e.id).sort()).toEqual(['fog_morning', 'snow_day', 'storm_line']);
  });
});

describe('the shipped table', () => {
  it('has the ten events, two or three choices each, one of them free', () => {
    expect(cfg.events).toHaveLength(10);
    for (const d of cfg.events) {
      expect(d.choices.length, d.id).toBeGreaterThanOrEqual(2);
      expect(d.choices.length, d.id).toBeLessThanOrEqual(3);
      expect(
        d.choices.some((c) => choiceCost(c, 0) === 0),
        d.id,
      ).toBe(true);
    }
  });
});

describe('the rules', () => {
  it('eventsOn and eventRateMul are tunable with ranges that hold their defaults', () => {
    for (const key of ['eventsOn', 'eventRateMul'] as const) {
      const m = RULE_META.find((x) => x.key === key)!;
      expect(m, key).toBeDefined();
      expect(DEFAULT_RULES[key]).toBeGreaterThanOrEqual(m.min);
      expect(DEFAULT_RULES[key]).toBeLessThanOrEqual(m.max);
    }
  });
});

describe('save round trip', () => {
  const ids = cfg.events.map((d) => d.id);
  function busy() {
    const a = new EventSystem(42);
    a.rng.next();
    a.nextEventCheck = 7.5;
    a.lastFired = { [ids[0]]: 3 };
    a.lastAny = 3;
    a.open = { id: ids[0], targets: { town: 11, contract: 2 } };
    a.modifiers = [
      { kind: 'trainSpeed', target: 0, mul: 1.2, until: 9 },
      { kind: 'stationRate', target: 21, mul: 0.8, until: 8 },
    ];
    return a;
  }

  it('keeps the clock, open event, modifiers and the next draws', () => {
    const a = busy();
    const b = new EventSystem(1);
    b.load(JSON.parse(JSON.stringify(a.toJSON())));
    expect(b.nextEventCheck).toBe(a.nextEventCheck);
    expect(b.lastFired).toEqual(a.lastFired);
    expect(b.lastAny).toBe(a.lastAny);
    expect(b.open).toEqual(a.open);
    expect(b.modifiers).toEqual(a.modifiers);
    for (let i = 0; i < 5; i++) expect(b.rng.next()).toBe(a.rng.next());
  });

  it('drops an unknown event id instead of failing', () => {
    const j = busy().toJSON();
    j.open = { id: 'no_such_event', targets: {} };
    j.lastFired = { no_such_event: 1, [ids[0]]: 2 };
    const b = new EventSystem(1);
    b.load(j);
    expect(b.open).toBeNull();
    expect(b.lastFired).toEqual({ [ids[0]]: 2 });
  });

  it('a load of the defaults leaves the system as freshly made', () => {
    const fresh = new EventSystem(5);
    const b = new EventSystem(5);
    b.load({ nextCheck: 0, lastFired: {}, lastAny: null, open: null, modifiers: [] });
    expect(b.toJSON()).toEqual(fresh.toJSON());
    b.load(undefined);
    expect(b.toJSON()).toEqual(fresh.toJSON());
  });
});
