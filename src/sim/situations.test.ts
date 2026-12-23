import { describe, expect, it, vi } from 'vitest';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

import {
  DEFAULT_CONTENT,
  SITUATION_EFFECT_KINDS,
  SITUATION_FAIL_KINDS,
  SITUATION_LIMITS,
  validateContent,
  type ContentBundle,
  type SituationDef,
  type SituationsConfig,
} from '../data/content';
import { ageScale, EventSystem } from './events';
import {
  SituationSystem,
  freeApproach,
  freeStageChoice,
  hourlyChance,
  pickPlace,
  type SituationEnv,
  type SituationMap,
  type SituationRules,
  type SituationWorld,
  savedWeatherHold,
} from './situations';
import { Rng } from '../engine/rng';

const DAY = 240;
const ON: SituationRules = { eventsOn: 1, eventRateMul: 1 };
const strike = DEFAULT_CONTENT.situations.situations[0];
const rate = DEFAULT_CONTENT.situations.rate;

function map(depots = [7]): SituationMap & { depots: number[] } {
  return {
    depots,
    candidates: (kind) =>
      kind === 'depot' ? depots.map((id) => ({ id, focus: { x: id, y: 2 } })) : [],
    tiles: () => [],
  };
}
function world(days: number, over: Partial<SituationWorld> = {}): SituationWorld {
  return {
    days,
    season: 'summer',
    weather: [],
    tier: 1,
    trains: 3,
    running: true,
    towns: [11, 12],
    offers: [],
    active: [],
    producers: [],
    ...over,
  };
}
interface Rig {
  env: SituationEnv;
  events: EventSystem;
  eco: { money: number; earn(v: number): void; spend(v: number): boolean; spent: number };
  m: ReturnType<typeof map>;
  at(days: number): SituationEnv;
}
function rig(money = 100000, cfgDepots = [7]): Rig {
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
  const m = map(cfgDepots);
  const make = (days: number): SituationEnv => ({
    world: world(days),
    economy: eco,
    contracts: { addBonusOffer: () => true },
    modifiers: events,
    map: m,
    daySeconds: DAY,
  });
  return { env: make(0), events, eco, m, at: make };
}

/** Run a situation from `startDay` in steps of `dt` seconds, answering stages with `pick`. */
function drive(
  sys: SituationSystem,
  r: Rig,
  startDay: number,
  dt: number,
  pick: (choices: SituationDef['stages'][number]['choices']) => string,
  until = 20,
) {
  let t = startDay * DAY;
  const log: string[] = [];
  while (t / DAY < startDay + until && sys.running.length) {
    t += dt;
    const env = r.at(t / DAY);
    sys.step(env, dt);
    for (const p of [...sys.pending]) {
      if (p.kind !== 'stage') continue;
      const run = sys.running.find((x) => x.uid === p.uid);
      const d = run && sys.def(run.id);
      if (run && d) sys.chooseStage(p.uid, p.stage, pick(d.stages[p.stage].choices), env);
    }
    for (const p of sys.pending) if (p.kind === 'result') log.push(`${p.id}:${p.outcome}`);
    sys.pending = sys.pending.filter((p) => p.kind !== 'result');
  }
  return { log, days: t / DAY - startDay };
}
const bestFree = (c: SituationDef['stages'][number]['choices']) => {
  const free = c.filter((x) => !x.effects.some((e) => e.kind === 'money' && (e.amount ?? 0) < 0));
  const prog = (x: (typeof c)[number]) =>
    x.effects.reduce((s, e) => s + (e.kind === 'progress' ? (e.amount ?? 0) : 0), 0);
  return free.sort((a, b) => prog(b) - prog(a))[0].id;
};

function cfgOf(defs: SituationDef[]): SituationsConfig {
  return { rate: { ...rate, firstDay: 0.1, cooldownDays: 0.1 }, situations: defs };
}
const busy = (over: Partial<SituationDef> = {}): SituationDef => ({
  ...strike,
  perDay: 6,
  ...over,
});

describe('the roll', () => {
  const run = (seed: number) => {
    const sys = new SituationSystem(seed, cfgOf([busy({ cooldownDays: 3 })]));
    const r = rig();
    const out: string[] = [];
    for (let h = 0; h < 24 * 30; h++) {
      const day = h / 24;
      const env = r.at(day);
      const s = sys.check(env, ON);
      if (s) out.push(`${day.toFixed(3)}:${s.id}:${s.place.id}`);
      sys.step(env, DAY / 24);
      sys.pending = [];
    }
    return out;
  };
  it('is reproducible from a seed and differs between seeds', () => {
    expect(run(5)).toEqual(run(5));
    expect(run(5).length).toBeGreaterThan(0);
    expect(run(5)).not.toEqual(run(6));
  });

  it('draws nothing with events off or the rate at 0', () => {
    const sys = new SituationSystem(3, cfgOf([busy()]));
    const before = sys.rng.state;
    const r = rig();
    for (const rules of [
      { eventsOn: 0, eventRateMul: 1 },
      { eventsOn: 1, eventRateMul: 0 },
    ])
      for (let h = 0; h < 200; h++) expect(sys.check(r.at(5 + h / 24), rules)).toBeNull();
    expect(sys.rng.state).toBe(before);
  });

  it('respects firstDay, cooldowns, maxRunning, one of an id, and the needs', () => {
    const cfg = cfgOf([busy({ cooldownDays: 6 })]);
    cfg.rate = { firstDay: 2, cooldownDays: 0.1, maxRunning: 2 };
    const sys = new SituationSystem(9, cfg);
    const r = rig();
    const starts: number[] = [];
    for (let h = 0; h < 24 * 30; h++) {
      const day = h / 24;
      if (sys.check(r.at(day), ON)) starts.push(day);
      expect(sys.running.length).toBeLessThanOrEqual(2);
      expect(new Set(sys.running.map((x) => x.id)).size).toBe(sys.running.length);
      sys.running = [];
    }
    expect(starts.length).toBeGreaterThan(2);
    expect(starts[0]).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < starts.length; i++)
      expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(6);
    // no depot, too few trains or too early an age: not eligible
    for (const w of [world(5, { trains: 2 }), world(5, { tier: 0 })]) {
      const s2 = new SituationSystem(9, cfgOf([busy()]));
      for (let h = 0; h < 100; h++)
        expect(s2.check({ ...r.at(5 + h / 24), world: w }, ON)).toBeNull();
    }
    const none = rig(1000, []);
    const s3 = new SituationSystem(9, cfgOf([busy()]));
    for (let h = 0; h < 100; h++) expect(s3.check(none.at(5 + h / 24), ON)).toBeNull();
  });

  it('starts a rarer situation less often than a common one, and storm weather raises it', () => {
    const count = (perDay: number, weather: string[], seed: number) => {
      const small = { ...busy({ perDay, cooldownDays: 0.1 }), perDayInWeather: { storm: 6 } };
      const sys = new SituationSystem(seed, cfgOf([small as SituationDef]));
      const r = rig();
      let n = 0;
      for (let h = 0; h < 24 * 60; h++) {
        const env = { ...r.at(h / 24), world: world(h / 24, { weather }) };
        if (sys.check(env, ON)) n++;
        sys.running = [];
      }
      return n;
    };
    let rareLess = 0;
    for (let seed = 1; seed <= 6; seed++)
      if (count(0.08, [], seed) < count(0.5, [], seed)) rareLess++;
    expect(rareLess).toBe(6);
    expect(
      hourlyChance(busy({ perDay: 0.08, perDayInWeather: { storm: 0.25 } }), ['storm'], ON),
    ).toBeCloseTo(0.25 / 24);
  });
});

describe('progress, stages and ends', () => {
  const start = () => {
    const sys = new SituationSystem(1, cfgOf([{ ...strike, perDay: 1000 }]));
    const r = rig();
    const s = sys.check(r.at(3), ON);
    return { sys, r, s: s! };
  };
  it('follows game time, not the number of steps', () => {
    const progressAfter = (dt: number) => {
      const { sys, r, s } = start();
      for (let t = 0; t < 2 * DAY - 1e-9; t += dt) sys.step(r.at(3 + (t + dt) / DAY), dt);
      return s.progress;
    };
    const slow = progressAfter(DAY / 240);
    expect(slow).toBeCloseTo(35, 5);
    expect(progressAfter(DAY / 8)).toBeCloseTo(slow, 6);
    expect(progressAfter(DAY / 2)).toBeCloseTo(slow, 6);
  });

  it('fires each stage once, in order, even when one step passes both', () => {
    const { sys, r } = start();
    sys.running[0].progress = 99.9;
    sys.running[0].progress = 80;
    sys.step(r.at(3.1), 1);
    const stages = sys.pending.filter((p) => p.kind === 'stage');
    expect(stages.map((p) => (p.kind === 'stage' ? p.stage : -1))).toEqual([0, 1]);
    sys.step(r.at(3.2), 1);
    expect(sys.pending.filter((p) => p.kind === 'stage')).toHaveLength(2);
  });

  it('the free approach alone needs 1.05 to 1.2 times the deadline and fails by a little', () => {
    const free = strike.approaches.find((a) => a.cost === 0)!;
    const own = 100 / free.perDay / strike.deadlineDays;
    expect(own).toBeGreaterThanOrEqual(1.05);
    expect(own).toBeLessThanOrEqual(1.2);
    const { sys, r } = start();
    const out = drive(sys, r, 3, DAY / 48, (c) =>
      c[1].id === 'stand_firm' ? 'stand_firm' : 'wait_them_out',
    );
    expect(out.log).toEqual(['depot_strike:fail']);
    expect(out.days).toBeCloseTo(strike.deadlineDays, 1);
    expect(r.eco.spent).toBe(0);
  });

  it('clears in time with the money-free stage progress added', () => {
    for (const dt of [DAY / 48, DAY / 12]) {
      const { sys, r } = start();
      const out = drive(sys, r, 3, dt, bestFree);
      expect(out.log).toEqual(['depot_strike:clear']);
      expect(out.days).toBeLessThan(strike.deadlineDays);
      expect(r.eco.spent).toBe(0);
      expect(r.eco.money).toBe(100000 + Math.round(400 * ageScale(1)));
    }
  });

  it('a failure holds no money, and lifts the while effects in both ends', () => {
    for (const d of DEFAULT_CONTENT.situations.situations)
      for (const e of d.fail) {
        expect(SITUATION_FAIL_KINDS as readonly string[]).toContain(e.kind);
        expect(e.kind).not.toBe('money');
      }
    const { sys, r } = start();
    expect(r.events.speedMul(3.01)).toBeCloseTo(0.9, 10);
    const out = drive(sys, r, 3, DAY / 24, () => 'wait_them_out');
    expect(out.log).toEqual(['depot_strike:fail']);
    expect(r.eco.money).toBe(100000);
    // the while 0.9 is gone; the fail 0.85 holds for its days
    expect(r.events.modifiers.map((m) => m.source?.list)).toEqual(['fail', 'fail']);
    expect(r.events.speedMul(8.1)).toBeCloseTo(0.85, 10);
    expect(r.events.speedMul(11)).toBe(1);
  });

  it('a fail effect that spends money is not run', () => {
    const bad = { ...strike, fail: [{ kind: 'money', amount: -100 }] } as unknown as SituationDef;
    const sys = new SituationSystem(1, cfgOf([bad]));
    const r = rig();
    sys.check(r.at(3), ON);
    drive(sys, r, 3, DAY / 24, () => 'wait_them_out');
    expect(r.eco.spent).toBe(0);
  });

  it('refuses a paid approach or choice below the reserve, and never goes below zero', () => {
    const r = rig(700);
    const sys = new SituationSystem(1, cfgOf([{ ...strike, perDay: 1000 }]));
    const s = sys.check(r.at(3), ON)!;
    // 600 x 1.x leaves less than the reserve of 700 * 0.1 or 500
    expect(sys.switchApproach(s.uid, 'raise', r.at(3))).toBe(false);
    expect(s.approach).toBe('talks');
    expect(r.eco.money).toBe(700);
    s.progress = 70;
    sys.step(r.at(3.01), 1);
    const stage = sys.pending.find((p) => p.kind === 'stage' && p.stage === 1)!;
    expect(stage.kind === 'stage' && sys.chooseStage(s.uid, 1, 'offer_bonus', r.at(3.01))).toBe(
      false,
    );
    expect(sys.chooseStage(s.uid, 1, 'wait_them_out', r.at(3.01))).toBe(true);
    expect(r.eco.money).toBeGreaterThanOrEqual(0);
  });

  it('switching back to an approach already paid for is free, with no refund', () => {
    const { sys, r, s } = start();
    const cost = Math.round(600 * ageScale(1));
    expect(sys.switchApproach(s.uid, 'raise', r.at(3))).toBe(true);
    expect(r.eco.money).toBe(100000 - cost);
    expect(sys.switchApproach(s.uid, 'talks', r.at(3))).toBe(true);
    expect(sys.switchApproach(s.uid, 'raise', r.at(3))).toBe(true);
    expect(r.eco.money).toBe(100000 - cost);
    expect(s.paid).toEqual(['talks', 'raise']);
  });

  it("holds an approach's effects only while it is chosen", () => {
    const { sys, r, s } = start();
    sys.switchApproach(s.uid, 'temp_crew', r.at(3));
    expect(r.events.speedMul(3.1)).toBeCloseTo(0.9 * 1.03, 10);
    sys.switchApproach(s.uid, 'talks', r.at(3));
    expect(r.events.speedMul(3.1)).toBeCloseTo(0.9, 10);
  });

  it('a stage progress effect can clear it at once; a vanished place ends it with no reward', () => {
    const { sys, r, s } = start();
    s.progress = 95;
    sys.step(r.at(3.001), 1);
    sys.running[0].progress = 99;
    const w = r.at(3.002);
    sys.pending.push({ kind: 'stage', uid: s.uid, stage: 1 });
    sys.running[0].stagesDone = 2;
    expect(sys.chooseStage(s.uid, 1, 'offer_bonus', w)).toBe(true);
    expect(sys.running).toHaveLength(0);

    const v = start();
    v.r.m.depots.length = 0;
    const before = v.r.eco.money;
    v.sys.step(v.r.at(3.5), 1);
    expect(v.sys.running).toHaveLength(0);
    expect(v.sys.pending.at(-1)).toMatchObject({ kind: 'result', outcome: 'vanished' });
    expect(v.r.eco.money).toBe(before);
    expect(v.r.events.modifiers).toEqual([]);
  });
});

describe('chains', () => {
  const link = (id: string, next?: string): SituationDef =>
    busy({
      id,
      perDay: 1000,
      approaches: [
        { id: 'a', cost: 0, perDay: 500 },
        { id: 'b', cost: 10, perDay: 600 },
      ],
      stages: [],
      clear: [],
      fail: [],
      next: next ? [{ id: next, on: 'any', chance: 1, delayDays: 1 }] : [],
    });
  it('schedule after the delay, stop at three links and never start a running id', () => {
    const defs = [
      link('s0', 's1'),
      link('s1', 's2'),
      link('s2', 's3'),
      link('s3', 's4'),
      link('s4'),
    ];
    const sys = new SituationSystem(1, cfgOf(defs));
    const r = rig();
    sys.running = [];
    expect(sys.check(r.at(3), ON)?.id).toBe('s0');
    const depths: number[] = [];
    const seen: string[] = [];
    for (let h = 0; h < 24 * 12; h++) {
      const env = r.at(3 + h / 24);
      for (const run of sys.running) if (!seen.includes(run.id)) seen.push(run.id);
      sys.step(env, DAY / 24);
      for (const run of sys.running) depths.push(run.chainDepth);
      sys.pending = [];
    }
    expect(seen).toEqual(['s0', 's1', 's2', 's3']);
    expect(Math.max(...depths)).toBe(SITUATION_LIMITS.maxChain);
    expect(sys.chained).toEqual([]);
  });
  it('records the cause and waits for its delay', () => {
    const sys = new SituationSystem(1, cfgOf([link('s0', 's1'), link('s1')]));
    const r = rig();
    sys.check(r.at(3), ON);
    sys.step(r.at(3.3), DAY * 0.3);
    expect(sys.running).toHaveLength(0);
    expect(sys.chained).toHaveLength(1);
    expect(sys.chained[0]).toMatchObject({ id: 's1', cause: 's0', depth: 1 });
    sys.step(r.at(3.5), 1);
    expect(sys.running).toHaveLength(0);
    sys.step(r.at(4.4), 1);
    expect(sys.running[0]).toMatchObject({ id: 's1', cause: 's0', chainDepth: 1 });
  });
});

describe('modifiers of several sources', () => {
  const mod = (uid: number, mul: number, list: 'while' | 'fail' = 'while') => ({
    kind: 'trainSpeed' as const,
    target: 0,
    mul,
    until: 10,
    source: { uid, list },
  });
  it('multiply, replace within one source, and keep the train-speed product in bounds', () => {
    const ev = new EventSystem(1);
    ev.setModifier(mod(1, 0.9));
    ev.setModifier({ ...mod(2, 1.03), source: { uid: 2, list: 'approach' } });
    expect(ev.speedMul(1)).toBeCloseTo(0.927, 10);
    ev.setModifier(mod(1, 0.8));
    expect(ev.modifiers).toHaveLength(2);
    expect(ev.speedMul(1)).toBeCloseTo(0.8 * 1.03, 10);
    for (let u = 10; u < 14; u++) ev.setModifier(mod(u, 0.4));
    expect(ev.speedMul(1)).toBe(SITUATION_LIMITS.speedMin);
    const hi = new EventSystem(1);
    for (let u = 1; u < 5; u++) hi.setModifier(mod(u, 1.5));
    expect(hi.speedMul(1)).toBe(SITUATION_LIMITS.speedMax);
    ev.lift(1, ['while', 'approach']);
    expect(ev.modifiers.some((m) => m.source?.uid === 1)).toBe(false);
  });
  it("a quick event's modifier has no source and is replaced only by another quick one", () => {
    const ev = new EventSystem(1);
    ev.setModifier({ kind: 'trainSpeed', target: 0, mul: 0.8, until: 10 });
    ev.setModifier(mod(1, 0.9));
    ev.setModifier({ kind: 'trainSpeed', target: 0, mul: 0.85, until: 10 });
    expect(ev.modifiers).toHaveLength(2);
    const back = new EventSystem(1);
    back.load(JSON.parse(JSON.stringify(ev.toJSON())));
    expect(back.modifiers).toEqual(ev.modifiers);
    expect(back.modifiers.filter((m) => m.source)).toHaveLength(1);
  });
});

describe('place picking and the save', () => {
  it('is deterministic and picks only existing candidates', () => {
    const m = map([3, 5, 9]);
    const a = Array.from({ length: 20 }, (_, i) => pickPlace(strike, m, new Rng(i))?.id);
    const b = Array.from({ length: 20 }, (_, i) => pickPlace(strike, m, new Rng(i))?.id);
    expect(a).toEqual(b);
    for (const id of a) expect([3, 5, 9]).toContain(id);
    expect(pickPlace(strike, map([]), new Rng(1))).toBeNull();
  });
  it('keeps its state across toJSON and load', () => {
    const sys = new SituationSystem(1, cfgOf([strike]));
    const r = rig();
    sys.check(r.at(3), ON);
    sys.step(r.at(3.5), DAY / 2);
    sys.chained.push({ id: 'depot_strike', startDay: 9, depth: 1, cause: 'depot_strike' });
    const json = JSON.parse(JSON.stringify(sys.toJSON()));
    const back = new SituationSystem(2, cfgOf([strike]));
    back.load(json);
    expect(back.toJSON()).toEqual(sys.toJSON());
    back.load({ running: [{ ...json.running[0], id: 'gone' }], pending: json.pending });
    expect(back.running).toEqual([]);
    expect(back.pending).toEqual([]);
  });
});

describe('the save part', () => {
  const hold = { kind: 'rain' as const, intensity: 0.7, until: 123.5 };
  function busySystem() {
    const sys = new SituationSystem(1, cfgOf([{ ...strike, perDay: 1000 }]));
    const r = rig();
    sys.check(r.at(3), ON);
    sys.step(r.at(3.5), DAY / 2);
    sys.chained.push({ id: 'depot_strike', startDay: 9, depth: 1, cause: 'depot_strike' });
    sys.lingering.push({ mul: 0.5, until: 12, tiles: [4, 5] });
    return sys;
  }
  it('round trips a running, pending, chained and lingering state and the hold', () => {
    const sys = busySystem();
    expect(sys.running.length).toBeGreaterThan(0);
    expect(sys.pending.length).toBeGreaterThan(0);
    const json = JSON.parse(JSON.stringify(sys.toJSON(hold)));
    const back = new SituationSystem(2, cfgOf([strike]));
    back.load(json);
    expect(JSON.parse(JSON.stringify(back.toJSON(savedWeatherHold(json))))).toEqual(json);
    expect(savedWeatherHold(json)).toEqual(hold);
  });
  it('writes no hold by default and reads a malformed one as none', () => {
    const j = busySystem().toJSON();
    expect(j.weatherHold).toBeNull();
    expect(savedWeatherHold(j)).toBeNull();
    expect(savedWeatherHold(undefined)).toBeNull();
    for (const bad of [
      { kind: 'snow', intensity: 1, until: 1 },
      { kind: 'rain', intensity: 'x', until: 1 },
      { kind: 'fog', intensity: 1, until: NaN },
      7,
    ])
      expect(savedWeatherHold({ weatherHold: bad as never })).toBeNull();
    expect(savedWeatherHold({ weatherHold: { ...hold, intensity: 9 } })?.intensity).toBe(1);
  });
  it('keeps fresh values for malformed fields and drops unknown ids', () => {
    const json = JSON.parse(JSON.stringify(busySystem().toJSON(hold)));
    const back = new SituationSystem(2, cfgOf([strike]));
    back.load({
      ...json,
      rng: 'x',
      nextCheck: null,
      lastAny: 'y',
      lastStarted: { depot_strike: 4, gone: 5, bad: 'z' },
      running: [
        { ...json.running[0], id: 'gone' },
        { ...json.running[0], progress: 'p' },
      ],
      pending: json.pending,
      chained: [{ id: 'gone', startDay: 1, depth: 1, cause: 'a' }, 'junk'],
      lingering: [{ mul: 'q', until: 1, tiles: [] }, 3],
    });
    expect(back.nextCheck).toBe(0);
    expect(back.lastAny).toBeNull();
    expect(back.lastStarted).toEqual({ depot_strike: 4 });
    expect(back.running).toEqual([]);
    expect(back.pending).toEqual([]);
    expect(back.chained).toEqual([]);
    expect(back.lingering).toEqual([]);
  });
});

describe('the table', () => {
  const bundle = (sit: unknown) =>
    ({ ...DEFAULT_CONTENT, situations: sit }) as unknown as ContentBundle;
  const edit = (f: (d: SituationDef) => void) => {
    const c = structuredClone(DEFAULT_CONTENT.situations);
    f(c.situations[0]);
    return validateContent(bundle(c));
  };
  it('ships valid', () => {
    expect(validateContent(DEFAULT_CONTENT)).toEqual([]);
  });
  it('rejects a situation with no free approach, or a fail that costs money', () => {
    expect(edit((d) => d.approaches.forEach((a) => (a.cost = Math.max(a.cost, 100))))).not.toEqual(
      [],
    );
    expect(edit((d) => d.fail.push({ kind: 'money', amount: -50 }))).not.toEqual([]);
    expect(edit((d) => (d.approaches = d.approaches.slice(0, 1)))).not.toEqual([]);
    expect(
      edit((d) =>
        d.stages[0].choices.forEach((c) => c.effects.push({ kind: 'money', amount: -5 })),
      ),
    ).not.toEqual([]);
    expect(edit((d) => d.while.push({ kind: 'trainSpeed', mul: 0.1 }))).not.toEqual([]);
    expect(edit((d) => d.clear.push({ kind: 'money', amount: 5000 }))).not.toEqual([]);
    expect(
      edit((d) => d.next.push({ id: 'nope', on: 'any', chance: 1, delayDays: 0 })),
    ).not.toEqual([]);
  });
  it('pins the effect kinds, none of which destroys anything', () => {
    expect([...SITUATION_EFFECT_KINDS]).toEqual([
      'money',
      'offerContract',
      'townPassengers',
      'trainSpeed',
      'note',
      'lineSlow',
      'setWeather',
      'progress',
    ]);
  });
  it('gives every shipped situation a free approach that clears with the free stage progress', () => {
    for (const d of DEFAULT_CONTENT.situations.situations) {
      expect(d.approaches.length).toBeGreaterThanOrEqual(2);
      const free = d.approaches.filter((a) => a.cost === 0);
      expect(free.length).toBeGreaterThan(0);
      const bonus = d.stages.reduce(
        (s, st) =>
          s +
          Math.max(
            0,
            ...st.choices
              .filter(
                (c) =>
                  c === freeStageChoice(st.choices) ||
                  !c.effects.some((e) => e.kind === 'money' && (e.amount ?? 0) < 0),
              )
              .map((c) =>
                c.effects.reduce((n, e) => n + (e.kind === 'progress' ? (e.amount ?? 0) : 0), 0),
              ),
          ),
        0,
      );
      for (const a of free) {
        const own = 100 / a.perDay / d.deadlineDays;
        expect(own, d.id).toBeGreaterThanOrEqual(1.05);
        expect(own, d.id).toBeLessThanOrEqual(1.2);
        expect((100 - bonus) / a.perDay, d.id).toBeLessThan(d.deadlineDays);
      }
    }
  });
});

describe('lineSlow, tileMul and lingering', () => {
  const W = 64;
  const key = (x: number, y: number) => y * W + x;
  const TILES = [key(10, 5), key(11, 5), key(12, 5)];
  const slowDef = (id: string, over: Partial<SituationDef> = {}): SituationDef => ({
    ...busy(),
    id,
    place: { kind: 'line' },
    while: [{ kind: 'lineSlow', mul: 0.5 }],
    clear: [],
    fail: [],
    next: [],
    ...over,
  });
  const lineMap = (): SituationMap => ({
    width: W,
    candidates: (kind) => (kind === 'line' ? [{ id: 1, focus: { x: 10, y: 5 } }] : []),
    tiles: () => TILES,
  });
  const setup = (defs: SituationDef[]) => {
    const sys = new SituationSystem(1, cfgOf(defs));
    const r = rig();
    r.env.map = lineMap();
    const at = (d: number): SituationEnv => ({ ...r.at(d), map: lineMap() });
    return { sys, at };
  };
  /** start a situation by id, bypassing the roll */
  const begin = (sys: SituationSystem, id: string, env: SituationEnv) =>
    (
      sys as unknown as { start(d: SituationDef, e: SituationEnv, n: number, c: null): unknown }
    ).start(sys.def(id)!, env, 0, null);
  it('is 1 with nothing running and off the place, and the mul on it', () => {
    const { sys, at } = setup([slowDef('a')]);
    expect(sys.tileMul(10, 5)).toBe(1);
    begin(sys, 'a', at(3));
    sys.step(at(3.01), 1);
    expect(sys.running.length).toBe(1);
    expect(sys.tileMul(11, 5)).toBe(0.5);
    expect(sys.tileMul(11, 6)).toBe(1);
    expect(sys.tileMul(0, 0)).toBe(1);
  });
  it('multiplies two situations on one tile and keeps the product within the limits', () => {
    const { sys, at } = setup([
      slowDef('a'),
      slowDef('b', { while: [{ kind: 'lineSlow', mul: 0.6 }] }),
      slowDef('c', { while: [{ kind: 'lineSlow', mul: 0.25 }] }),
    ]);
    begin(sys, 'a', at(3));
    sys.step(at(3.01), 1);
    // `check` starts one situation at a time; start the others by loading their runs
    const base = sys.toJSON();
    const mk = (id: string, uid: number) => ({ ...base.running[0], id, uid });
    sys.load({ ...base, running: [mk('a', 1), mk('b', 2)] });
    expect(sys.tileMul(10, 5)).toBeCloseTo(0.3);
    sys.load({ ...base, running: [mk('a', 1), mk('b', 2), mk('c', 3)] });
    expect(sys.tileMul(10, 5)).toBe(SITUATION_LIMITS.mulMin);
    expect(sys.tileMul(30, 5)).toBe(1);
  });
  it('slows nothing after a load until it knows the width, then the loaded place', () => {
    const { sys, at } = setup([slowDef('a')]);
    begin(sys, 'a', at(3));
    const saved = sys.toJSON();
    const fresh = new SituationSystem(1, cfgOf([slowDef('a')]));
    fresh.load(saved);
    expect(fresh.running.length).toBe(1);
    // with no width a key would be `x`: no tile is slowed rather than the wrong one
    expect(fresh.tileMul(10, 5)).toBe(1);
    expect(fresh.tileMul(key(10, 5), 0)).toBe(1);
    fresh.setWidth(W);
    expect(fresh.tileMul(10, 5)).toBe(0.5);
    expect(fresh.tileMul(10, 6)).toBe(1);
  });
  it('clamps an out of range mul', () => {
    const { sys, at } = setup([slowDef('a', { while: [{ kind: 'lineSlow', mul: 0.01 }] })]);
    begin(sys, 'a', at(3));
    expect(sys.tileMul(10, 5)).toBe(SITUATION_LIMITS.mulMin);
  });
  it('slows only for the chosen approach and while the run lasts', () => {
    const def = slowDef('a', {
      while: [],
      approaches: [
        { id: 'free', cost: 0, perDay: 6 },
        { id: 'slow', cost: 0, perDay: 6, effects: [{ kind: 'lineSlow', mul: 0.8 }] },
      ],
    });
    const { sys, at } = setup([def]);
    begin(sys, 'a', at(3));
    expect(sys.tileMul(10, 5)).toBe(1);
    expect(sys.switchApproach(sys.running[0].uid, 'slow', at(3))).toBe(true);
    expect(sys.tileMul(10, 5)).toBe(0.8);
    sys.running = [];
    expect(sys.tileMul(10, 5)).toBe(1);
  });
  it('lets a fail or clear lineSlow linger on its own tiles for its days, then forgets it', () => {
    const def = slowDef('a', {
      while: [{ kind: 'lineSlow', mul: 0.9 }],
      fail: [{ kind: 'lineSlow', mul: 0.25, days: 2 }],
      deadlineDays: 1,
    });
    const { sys, at } = setup([def]);
    begin(sys, 'a', at(3));
    sys.step(at(3.5), DAY / 2);
    expect(sys.tileMul(10, 5)).toBe(0.9);
    const endDay = 3 + def.deadlineDays;
    sys.step(at(endDay + 0.01), 1);
    expect(sys.running).toEqual([]);
    expect(sys.lingering).toHaveLength(1);
    expect(sys.tileMul(10, 5)).toBe(0.25);
    expect(sys.tileMul(10, 6)).toBe(1);
    sys.step(at(endDay + 1.5), 1);
    expect(sys.tileMul(10, 5)).toBe(0.25);
    // the copy survives a save
    const back = new SituationSystem(2, cfgOf([def]));
    back.load(JSON.parse(JSON.stringify(sys.toJSON())));
    expect(back.lingering).toEqual(sys.lingering);
    sys.step(at(endDay + 2.5), 1);
    expect(sys.lingering).toEqual([]);
    expect(sys.tileMul(10, 5)).toBe(1);
  });
  it('ends a lingering slow at its `until` when given the day, not at the next hourly step', () => {
    const def = slowDef('a', {
      while: [{ kind: 'lineSlow', mul: 0.9 }],
      fail: [{ kind: 'lineSlow', mul: 0.25, days: 2 }],
      deadlineDays: 1,
    });
    const { sys, at } = setup([def]);
    begin(sys, 'a', at(3));
    sys.step(at(4.01), 1);
    const until = sys.lingering[0].until;
    // no step since the end: the slow still holds just before `until` and is gone just after it
    expect(sys.tileMul(10, 5, until - 0.001)).toBe(0.25);
    expect(sys.tileMul(10, 5, until + 0.001)).toBe(1);
    // without a day, the last step's day is read, as before
    expect(sys.tileMul(10, 5)).toBe(0.25);
  });
});

describe('free approach and stale stages', () => {
  const approach = (id: string, cost: number, minAge?: number) =>
    ({ ...strike.approaches[0], id, cost, minAge }) as SituationDef['approaches'][number];
  it('the muted choice skips a free approach the age has not reached', () => {
    const d: SituationDef = {
      ...strike,
      approaches: [approach('late', 0, 3), approach('paid', 50), approach('early', 0, 1)],
    };
    expect(freeApproach(d, 1).id).toBe('early');
    expect(freeApproach(d, 3).id).toBe('late');
    const locked: SituationDef = { ...strike, approaches: [approach('a', 0, 5), approach('b', 9)] };
    expect(freeApproach(locked, 0).id).toBe('a');
  });
  it('a saved stage pop-up whose stage is out of range is dropped on load', () => {
    const cfg = cfgOf([busy()]);
    const sys = new SituationSystem(1, cfg);
    const r = rig();
    const s = (
      sys as unknown as {
        start(d: SituationDef, e: SituationEnv, n: number, c: null): { uid: number };
      }
    ).start(sys.def(strike.id)!, r.at(1), 0, null);
    const j = sys.toJSON();
    const n = strike.stages.length;
    j.pending = [
      { kind: 'stage', uid: s.uid, stage: n },
      { kind: 'stage', uid: s.uid, stage: -1 },
      { kind: 'stage', uid: s.uid, stage: 0 },
    ];
    const back = new SituationSystem(1, cfg);
    expect(() => back.load(j)).not.toThrow();
    expect(back.pending).toEqual([{ kind: 'stage', uid: s.uid, stage: 0 }]);
  });
});

describe('the last results', () => {
  const rec = (day: number, outcome: 'clear' | 'fail' | 'vanished' = 'clear') => ({
    id: strike.id,
    outcome,
    day,
  });
  const fresh = () => new SituationSystem(1, cfgOf([strike]));

  it('records an ended situation, newest first, even when nobody dismisses the pop-up', () => {
    const sys = new SituationSystem(1, cfgOf([{ ...strike, perDay: 1000 }]));
    const r = rig();
    sys.check(r.at(3), ON);
    drive(sys, r, 3, DAY / 48, (c) => (c[1].id === 'stand_firm' ? 'stand_firm' : 'wait_them_out'));
    expect(sys.results.length).toBeGreaterThan(0);
    expect(sys.results[0].id).toBe(strike.id);
    expect(Number.isFinite(sys.results[0].day)).toBe(true);
  });

  it('comes back from the save in the same order', () => {
    const sys = fresh();
    sys.results = [rec(9, 'fail'), rec(5), rec(2, 'vanished')];
    const back = fresh();
    back.load(JSON.parse(JSON.stringify(sys.toJSON())));
    expect(back.results).toEqual(sys.results);
  });

  it('keeps at most five, the newest', () => {
    const sys = fresh();
    sys.load({ results: [1, 2, 3, 4, 5, 6, 7].map((d) => rec(d)) });
    expect(sys.results.map((r) => r.day)).toEqual([1, 2, 3, 4, 5]);
  });

  it('a save without the field loads an empty list', () => {
    const sys = fresh();
    sys.results = [rec(1)];
    const j = JSON.parse(JSON.stringify(busyJson()));
    delete j.results;
    sys.load(j);
    expect(sys.results).toEqual([]);
  });

  it('skips malformed rows and keeps the good ones in order', () => {
    const sys = fresh();
    const bad: unknown[] = [
      null,
      'x',
      7,
      { id: 'gone', outcome: 'clear', day: 1 },
      { id: strike.id, outcome: 'win', day: 1 },
      { id: strike.id, outcome: 'clear', day: Number.NaN },
      { id: strike.id, outcome: 'clear', day: '3' },
      { id: strike.id, outcome: 'fail' },
    ];
    sys.load({ results: [bad[0], rec(8), ...bad, rec(4, 'fail')] as never });
    expect(sys.results).toEqual([rec(8), rec(4, 'fail')]);
    sys.load({ results: 'nope' as never });
    expect(sys.results).toEqual([]);
  });

  function busyJson() {
    const sys = fresh();
    sys.results = [rec(3)];
    return sys.toJSON();
  }
});

describe('what the difficulty makes of a situation (rules.eventLossMul, rules.eventFailFine)', () => {
  const lossRig = (loss: { mul: number; fine: number } | undefined, money = 100000) => {
    const r = rig(money);
    return { ...r, at: (d: number): SituationEnv => ({ ...r.at(d), loss }) } as Rig;
  };
  const begin = (loss: { mul: number; fine: number } | undefined, money?: number) => {
    const sys = new SituationSystem(1, cfgOf([{ ...strike, perDay: 1000 }]));
    const r = lossRig(loss, money);
    sys.check(r.at(3), ON);
    sys.step(r.at(3.01), 1);
    return { sys, r };
  };
  const held = strike.while.find((e) => e.kind === 'trainSpeed' || e.kind === 'lineSlow');

  it('slows by the data at 1, not at all at 0, and by more the higher it is', () => {
    expect(held?.mul).toBeLessThan(1);
    const at = (loss?: { mul: number; fine: number }) => begin(loss).r.events.speedMul(3.02);
    const none = at({ mul: 0, fine: 0 });
    const data = at(undefined);
    const as1 = at({ mul: 1, fine: 0 });
    const hard = at({ mul: 1.5, fine: 0 });
    expect(none).toBe(1);
    expect(as1).toBeCloseTo(data, 10);
    expect(hard).toBeLessThan(data);
    expect(hard).toBeGreaterThanOrEqual(SITUATION_LIMITS.speedMin);
  });

  it('never makes a slowing into a speed-up', () => {
    for (const mul of [0, 0.5, 1, 1.5, 3])
      expect(begin({ mul, fine: 0 }).r.events.speedMul(3.02)).toBeLessThanOrEqual(1);
  });

  it('takes a fine when a situation fails, never below the reserve, and says so in the result', () => {
    const fineOf = (money: number, fine: number) => {
      const { sys, r } = begin({ mul: 1, fine }, money);
      const out = drive(sys, r, 3, DAY / 24, () => 'wait_them_out');
      expect(out.log).toEqual(['depot_strike:fail']);
      return { took: money - r.eco.money, left: r.eco.money };
    };
    const fine = 600;
    const want = Math.round(fine * ageScale(1));
    expect(fineOf(100000, fine).took).toBe(want);
    expect(fineOf(100000, 0).took).toBe(0);
    // a poor game pays what it can without going under the reserve
    const poor = fineOf(900, fine);
    expect(poor.left).toBeGreaterThanOrEqual(0);
    expect(poor.took).toBeLessThanOrEqual(want);
  });

  it('takes no fine from a situation that is cleared', () => {
    const { sys, r } = begin({ mul: 1, fine: 600 });
    const out = drive(sys, r, 3, DAY / 48, bestFree);
    expect(out.log).toEqual(['depot_strike:clear']);
    expect(r.eco.spent).toBe(0);
  });
});
