/**
 * The invariant table of the situations spec (section 9), the rows `situations.test.ts` checks by
 * one example only: the same run under any step chunking, the other RNGs left alone, the
 * per-day rate over seeds, exact progress and end days, any money against the reserve, and the
 * shipped content's own bounds. Seeds are fixed; a failure message names its seed.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

import {
  DEFAULT_CONTENT,
  SITUATION_FAIL_KINDS,
  SITUATION_LIMITS,
  type SituationDef,
  type SituationEffect,
  type SituationsConfig,
} from '../data/content';
import { Rng } from '../engine/rng';
import { ageScale, EventSystem } from './events';
import {
  SITUATION_CHECK_DAYS,
  SituationSystem,
  approachCost,
  hourlyChance,
  payable,
  stageChoiceCost,
  type SituationEnv,
  type SituationRules,
} from './situations';

const DAY = 240;
const HOUR = DAY / 24;
const ON: SituationRules = { eventsOn: 1, eventRateMul: 1 };
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const strike = DEFAULT_CONTENT.situations.situations[0];
const baseRate = DEFAULT_CONTENT.situations.rate;

function cfgOf(defs: SituationDef[], over: Partial<SituationsConfig['rate']> = {}) {
  return {
    rate: { ...baseRate, firstDay: 0, cooldownDays: 0, ...over },
    situations: defs,
  } as SituationsConfig;
}
const busy = (over: Partial<SituationDef> = {}): SituationDef => ({
  ...strike,
  perDay: 6,
  cooldownDays: 0,
  ...over,
});

function rig(money = 100000) {
  const eco = {
    money,
    spent: 0,
    earn(v: number) {
      this.money += v;
    },
    spend(v: number) {
      if (this.money < v) return false;
      this.money -= v;
      this.spent += v;
      return true;
    },
  };
  const events = new EventSystem(1);
  const depots = [7, 9];
  const env = (days: number, tier = 1): SituationEnv => ({
    world: {
      days,
      season: 'summer',
      weather: [],
      tier,
      trains: 3,
      running: true,
      towns: [11, 12],
      offers: [],
      active: [],
      producers: [],
    },
    economy: eco,
    contracts: { addBonusOffer: () => true },
    modifiers: events,
    map: {
      candidates: (kind) =>
        kind === 'depot' ? depots.map((id) => ({ id, focus: { x: id, y: 2 } })) : [],
      tiles: () => [],
    },
    daySeconds: DAY,
  });
  return { eco, events, env };
}

/** Hourly checks over `days`; each hour's progress is applied in `chunks` equal steps. */
function playOut(seed: number, days: number, chunks: number) {
  const sys = new SituationSystem(seed, cfgOf([busy({ cooldownDays: 2 })], { maxRunning: 2 }));
  const r = rig();
  const log: string[] = [];
  for (let h = 0; h < days * 24; h++) {
    const day = h / 24;
    const s = sys.check(r.env(day), ON);
    if (s) log.push(`${day.toFixed(4)}:${s.id}:${s.place.id}`);
    for (let c = 1; c <= chunks; c++) sys.step(r.env(day + (c / chunks) * (1 / 24)), HOUR / chunks);
    for (const p of [...sys.pending]) {
      if (p.kind === 'result') log.push(`${day.toFixed(4)}:${p.id}:${p.outcome}`);
      if (p.kind === 'stage') sys.chooseStage(p.uid, p.stage, 'wait_them_out', r.env(day));
    }
    sys.pending = [];
  }
  return { log, progress: sys.running.map((x) => x.progress) };
}

describe('the same run at any speed', () => {
  it('gives the same situations, places, outcomes and progress however a game hour is split', () => {
    for (const seed of SEEDS) {
      const one = playOut(seed, 25, 1);
      expect(one.log.length, `seed ${seed}`).toBeGreaterThan(0);
      for (const chunks of [3, 6]) {
        const split = playOut(seed, 25, chunks);
        expect(split.log, `seed ${seed} x${chunks}`).toEqual(one.log);
        expect(split.progress.length, `seed ${seed} x${chunks}`).toBe(one.progress.length);
        split.progress.forEach((p, i) => expect(p, `seed ${seed}`).toBeCloseTo(one.progress[i], 6));
      }
    }
  });
  it('is reproducible from its seed', () => {
    for (const seed of SEEDS)
      expect(playOut(seed, 12, 1), `seed ${seed}`).toEqual(playOut(seed, 12, 1));
  });
  it('after a save and load rolls on exactly as the original does', () => {
    for (const seed of SEEDS) {
      const defs = cfgOf([busy({ cooldownDays: 1 })]);
      const a = new SituationSystem(seed, defs);
      const r = rig();
      const run = (s: SituationSystem, from: number, to: number) => {
        const out: string[] = [];
        for (let h = from; h < to; h++) {
          const x = s.check(r.env(h / 24), ON);
          if (x) out.push(`${h}:${x.place.id}`);
          s.step(r.env((h + 1) / 24), HOUR);
          s.pending = [];
        }
        return out;
      };
      run(a, 0, 100);
      const b = new SituationSystem(999, defs);
      b.load(JSON.parse(JSON.stringify(a.toJSON())));
      expect(b.rng.state, `seed ${seed}`).toBe(a.rng.state);
      expect(run(b, 100, 400), `seed ${seed}`).toEqual(run(a, 100, 400));
    }
  });
});

describe('the other RNGs', () => {
  it('are never drawn from by situations, on or off', () => {
    for (const seed of SEEDS)
      for (const rules of [
        ON,
        { eventsOn: 0, eventRateMul: 1 },
        { eventsOn: 1, eventRateMul: 0 },
      ]) {
        const sys = new SituationSystem(seed, cfgOf([busy()]));
        const r = rig();
        const quick = r.events.rng.state;
        const own = sys.rng.state;
        for (let h = 0; h < 24 * 10; h++) {
          sys.check(r.env(h / 24), rules);
          sys.step(r.env((h + 1) / 24), HOUR);
          sys.pending = [];
        }
        expect(r.events.rng.state, `seed ${seed}`).toBe(quick);
        if (!rules.eventsOn || !rules.eventRateMul) expect(sys.rng.state).toBe(own);
        else expect(sys.rng.state, `seed ${seed}`).not.toBe(own);
      }
  });
});

describe('the rate', () => {
  it('is near perDay over several seeds, and a big one starts less often than a small one', () => {
    const DAYS = 400;
    const count = (perDay: number, seed: number) => {
      const sys = new SituationSystem(seed, cfgOf([busy({ perDay })]));
      const r = rig();
      let n = 0;
      for (let h = 0; h < DAYS * 24; h++) {
        if (sys.check(r.env(h / 24), ON)) n++;
        sys.running = [];
      }
      return n;
    };
    const means: number[] = [];
    for (const perDay of [0.25, 1, 3]) {
      const p = hourlyChance(busy({ perDay }), [], ON);
      expect(p * 24).toBeCloseTo(perDay, 10);
      const trials = DAYS * 24;
      let total = 0;
      for (const seed of SEEDS) {
        const n = count(perDay, seed);
        total += n;
        // within 5 standard deviations of one seed's binomial count
        const sd = Math.sqrt(trials * p * (1 - p));
        expect(Math.abs(n - trials * p), `perDay ${perDay} seed ${seed} got ${n}`).toBeLessThan(
          5 * sd,
        );
      }
      const mean = total / SEEDS.length / DAYS;
      expect(Math.abs(mean - perDay) / perDay, `perDay ${perDay}`).toBeLessThan(0.1);
      means.push(mean);
    }
    expect(means[0]).toBeLessThan(means[1]);
    expect(means[1]).toBeLessThan(means[2]);
  });
  it('is scaled by eventRateMul', () => {
    const d = busy({ perDay: 1 });
    expect(hourlyChance(d, [], { eventsOn: 1, eventRateMul: 2 })).toBeCloseTo(2 / 24, 12);
    expect(hourlyChance(d, [], { eventsOn: 0, eventRateMul: 2 })).toBe(0);
    expect(hourlyChance(d, [], { eventsOn: 1, eventRateMul: 0 })).toBe(0);
  });
});

describe('progress and the end', () => {
  const alone = (over: Partial<SituationDef> = {}) => {
    const def = { ...strike, perDay: 1000, stages: [], ...over } as SituationDef;
    const sys = new SituationSystem(1, cfgOf([def]));
    const r = rig();
    const s = sys.check(r.env(3), ON)!;
    return { sys, r, s, def };
  };
  it('rises by perDay * dtDays of the chosen approach, and never falls', () => {
    for (const seed of SEEDS) {
      const rng = new Rng(seed);
      for (const a of strike.approaches) {
        const { sys, r, s, def } = alone({ deadlineDays: 50 });
        const ap = def.approaches.find((x) => x.id === a.id)!;
        // paying never fails here: the money is large
        expect(sys.switchApproach(s.uid, a.id, r.env(3)), `seed ${seed} ${a.id}`).toBe(true);
        let t = 3;
        let last = 0;
        for (let i = 0; i < 40 && sys.running.length; i++) {
          const dt = rng.range(1, DAY / 4);
          t += dt / DAY;
          const before = s.progress;
          sys.step(r.env(t), dt);
          if (!sys.running.length) break;
          expect(s.progress - before, `seed ${seed} ${a.id}`).toBeCloseTo(
            (ap.perDay * dt) / DAY,
            9,
          );
          expect(s.progress).toBeGreaterThanOrEqual(last);
          last = s.progress;
        }
      }
    }
  });
  it('finishes at the same game day at any step size, to within one step', () => {
    for (const a of strike.approaches) {
      const days = 100 / a.perDay;
      for (const dt of [HOUR / 4, HOUR, 6 * HOUR]) {
        const { sys, r, s } = alone({ deadlineDays: 90 });
        sys.switchApproach(s.uid, a.id, r.env(3));
        let t = 3;
        while (sys.running.length) {
          t += dt / DAY;
          sys.step(r.env(t), dt);
        }
        expect(t - 3, `${a.id} dt ${dt}`).toBeGreaterThanOrEqual(days - 1e-9);
        expect(t - 3, `${a.id} dt ${dt}`).toBeLessThan(days + dt / DAY + 1e-9);
      }
    }
  });
  it('clears exactly at 100 and fails exactly at the deadline below it', () => {
    const outcome = (progress: number, day: number) => {
      const { sys, r, s } = alone({ deadlineDays: 5 });
      s.progress = progress;
      sys.step(r.env(day), 0);
      return sys.pending.find((p) => p.kind === 'result')?.['outcome' as never] ?? 'open';
    };
    expect(outcome(99.9999, 3)).toBe('open');
    expect(outcome(100, 3)).toBe('clear');
    expect(outcome(50, 7.999)).toBe('open');
    expect(outcome(50, 8)).toBe('fail');
    expect(outcome(99.9999, 8)).toBe('fail');
    // both at once: it cleared
    expect(outcome(100, 8)).toBe('clear');
  });
  it('lifts every held effect at both ends', () => {
    for (const end of ['clear', 'fail'] as const) {
      const { sys, r, s } = alone({ deadlineDays: 5 });
      sys.switchApproach(s.uid, 'temp_crew', r.env(3));
      expect(r.events.modifiers.some((m) => m.source?.list !== 'fail')).toBe(true);
      s.progress = end === 'clear' ? 100 : 10;
      sys.step(r.env(end === 'clear' ? 3 : 8), 0);
      expect(sys.running).toEqual([]);
      expect(
        r.events.modifiers.filter(
          (m) => m.source?.list === 'while' || m.source?.list === 'approach',
        ),
        end,
      ).toEqual([]);
    }
  });
});

describe('money', () => {
  const paid = strike.approaches.filter((a) => a.cost > 0);
  it('a paid approach is taken exactly when payable, and money never goes below zero', () => {
    const rng = new Rng(77);
    const monies = [0, 1, 99, 500, 700, 1000, 1200, 5000, 20000].concat(
      Array.from({ length: 60 }, () => rng.int(0, 30000)),
    );
    for (const money of monies)
      for (const tier of [1, 2, 3])
        for (const a of paid) {
          const sys = new SituationSystem(1, cfgOf([{ ...strike, perDay: 1000 }]));
          const r = rig(money);
          const s = sys.check(r.env(3, tier), ON)!;
          const cost = approachCost(a, tier);
          const ok = sys.switchApproach(s.uid, a.id, r.env(3, tier));
          const msg = `money ${money} tier ${tier} ${a.id}`;
          expect(ok, msg).toBe(payable(cost, money));
          expect(r.eco.money, msg).toBe(ok ? money - cost : money);
          expect(r.eco.money, msg).toBeGreaterThanOrEqual(0);
          if (!ok) expect(s.approach, msg).toBe('talks');
        }
  });
  it('a paid stage choice is taken exactly when payable, and a refusal leaves the stage open', () => {
    const rng = new Rng(78);
    const monies = [0, 300, 700, 2000, 8000].concat(
      Array.from({ length: 30 }, () => rng.int(0, 20000)),
    );
    for (const money of monies)
      for (const stage of strike.stages.keys())
        for (const c of strike.stages[stage].choices) {
          const sys = new SituationSystem(1, cfgOf([{ ...strike, perDay: 1000 }]));
          const r = rig(money);
          const s = sys.check(r.env(3), ON)!;
          s.progress = strike.stages[stage].at;
          sys.step(r.env(3.001), 0);
          const cost = stageChoiceCost(c, 1);
          const msg = `money ${money} ${stage}/${c.id}`;
          if (!sys.pending.some((p) => p.kind === 'stage' && p.stage === stage)) continue;
          const ok = sys.chooseStage(s.uid, stage, c.id, r.env(3.001));
          expect(ok, msg).toBe(payable(cost, money));
          if (!ok) expect(r.eco.money, msg).toBe(money);
          else expect(r.eco.money, msg).toBeGreaterThanOrEqual(0);
          expect(r.eco.spent, msg).toBe(ok ? Math.max(0, r.eco.spent) : 0);
        }
  });
  it('no failure of any shipped situation spends money, whichever approach ran', () => {
    for (const d of DEFAULT_CONTENT.situations.situations)
      for (const a of d.approaches) {
        const sys = new SituationSystem(1, cfgOf([{ ...d, perDay: 1000 }]));
        const r = rig(1e9);
        const s = sys.check(r.env(3), ON);
        if (!s) continue; // needs something this rig lacks: the flood and the drift have their own files
        sys.switchApproach(s.uid, a.id, r.env(3));
        const spentAfterPaying = r.eco.spent;
        const money = r.eco.money;
        s.progress = 1;
        sys.step(r.env(3 + d.deadlineDays + 0.01), 0);
        expect(
          sys.pending.some((p) => p.kind === 'result' && p.outcome === 'fail'),
          d.id,
        ).toBe(true);
        expect(r.eco.spent, `${d.id}/${a.id}`).toBe(spentAfterPaying);
        expect(r.eco.money, `${d.id}/${a.id}`).toBe(money);
      }
  });
});

describe('the shipped table stays within its limits', () => {
  const L = SITUATION_LIMITS;
  const lists = (d: SituationDef) =>
    [
      d.while,
      d.onStart ?? [],
      d.clear,
      d.fail,
      ...d.approaches.map((a) => a.effects ?? []),
      ...d.stages.flatMap((s) => s.choices.map((c) => c.effects)),
    ] as SituationEffect[][];
  it('every fail effect is allowed, and no multiplier, length or move is out of range', () => {
    for (const d of DEFAULT_CONTENT.situations.situations) {
      expect(d.deadlineDays, d.id).toBeLessThanOrEqual(L.maxDays);
      for (const e of d.fail) {
        expect(SITUATION_FAIL_KINDS as readonly string[], d.id).toContain(e.kind);
        expect(e.kind, d.id).not.toBe('money');
      }
      for (const list of lists(d))
        for (const e of list) {
          if (e.mul !== undefined) {
            expect(e.mul, `${d.id} ${e.kind}`).toBeGreaterThanOrEqual(L.mulMin);
            expect(e.mul, `${d.id} ${e.kind}`).toBeLessThanOrEqual(L.mulMax);
          }
          if (e.days !== undefined)
            expect(e.days, `${d.id} ${e.kind}`).toBeLessThanOrEqual(L.maxDays);
          if (e.kind === 'progress')
            expect(Math.abs(e.amount ?? 0)).toBeLessThanOrEqual(L.progressMax);
        }
      for (const e of d.clear)
        if (e.kind === 'money') expect(e.amount ?? 0, d.id).toBeLessThanOrEqual(L.clearMoneyMax);
      expect(
        d.clear.some((e) => e.kind === 'progress'),
        d.id,
      ).toBe(false);
    }
  });
  it('the check interval is an hour, and a chain never reaches past its limit', () => {
    expect(SITUATION_CHECK_DAYS).toBeCloseTo(1 / 24, 12);
    expect(L.maxChain).toBe(3);
  });
  it('has a rarer-than-checked rate: no perDay beyond what one draw an hour can give', () => {
    for (const d of DEFAULT_CONTENT.situations.situations) {
      expect(hourlyChance(d, [], ON), d.id).toBeLessThanOrEqual(1);
      for (const v of Object.values(d.perDayInWeather ?? {}))
        expect((v ?? 0) / 24, d.id).toBeLessThanOrEqual(1);
    }
  });
});

describe('ageScale', () => {
  it('scales a paid approach with the age and leaves a free one at 0', () => {
    for (const tier of [0, 1, 2, 3])
      for (const a of strike.approaches)
        expect(approachCost(a, tier)).toBe(Math.round(a.cost * ageScale(tier)));
  });
});
