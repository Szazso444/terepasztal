import { describe, expect, it, vi } from 'vitest';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

import { DEFAULT_CONTENT, validateContent, type SituationDef } from '../data/content';
import {
  SituationSystem,
  situationEligible,
  type SituationEnv,
  type SituationMap,
  type SituationWorld,
} from './situations';
import { EventSystem } from './events';

const DAY = 240;
const W = 64;
const key = (x: number, y: number) => y * W + x;
const LINE = [key(10, 5), key(11, 5), key(12, 5)];
const BRIDGE = [key(20, 8), key(21, 8)];
const snow = DEFAULT_CONTENT.situations.situations.find(
  (s) => s.id === 'snowdrift',
) as SituationDef;
const flood = DEFAULT_CONTENT.situations.situations.find((s) => s.id === 'flood') as SituationDef;

const map = (bridge = true): SituationMap => ({
  width: W,
  candidates: (kind) =>
    kind === 'line'
      ? [{ id: 1, focus: { x: 11, y: 5 } }]
      : kind === 'bridge' && bridge
        ? [{ id: 2, focus: { x: 20, y: 8 } }]
        : [],
  tiles: (kind) => (kind === 'line' ? LINE : BRIDGE),
});
const world = (days: number, over: Partial<SituationWorld> = {}): SituationWorld => ({
  days,
  season: 'winter',
  weather: [],
  tier: 1,
  trains: 1,
  running: true,
  towns: [11],
  offers: [],
  active: [],
  producers: [],
  ...over,
});

type Start = (d: SituationDef, e: SituationEnv, n: number, c: string | null) => unknown;

function rig(defs: SituationDef[] = [snow, flood], over: Partial<SituationWorld> = {}, seed = 1) {
  const events = new EventSystem(1);
  const offers: number[] = [];
  const at = (days: number, bridge = true): SituationEnv => ({
    world: world(days, over),
    economy: { money: 100000, earn() {}, spend: () => true },
    contracts: { addBonusOffer: () => (offers.push(days), true) },
    modifiers: events,
    map: map(bridge),
    fx: { setWeather() {} },
    daySeconds: DAY,
  });
  const sys = new SituationSystem(seed, {
    rate: { ...DEFAULT_CONTENT.situations.rate, firstDay: 0.1, cooldownDays: 0.1 },
    situations: defs,
  });
  const begin = (env: SituationEnv, depth = 0) =>
    (sys as unknown as { start: Start }).start(defs[0], env, depth, null);
  return { sys, at, begin, offers };
}

/** Run a drift from day 10, answering stages with the named choices; returns the outcome. */
function run(pick: (stage: number) => string, sys0?: ReturnType<typeof rig>) {
  const r = sys0 ?? rig();
  r.begin(r.at(10));
  const dt = DAY / 96;
  let t = 10 * DAY;
  const log: string[] = [];
  while (r.sys.running.length && t / DAY < 20) {
    t += dt;
    const env = r.at(t / DAY);
    r.sys.step(env, dt);
    for (const p of [...r.sys.pending]) {
      if (p.kind === 'stage') r.sys.chooseStage(p.uid, p.stage, pick(p.stage), env);
      if (p.kind === 'result') log.push(p.outcome);
    }
    r.sys.pending = r.sys.pending.filter((p) => p.kind !== 'result');
  }
  return { ...r, log, days: t / DAY - 10, end: t / DAY };
}

describe('the snowdrift on the line', () => {
  it('is in the default content, which validates', () => {
    expect(snow).toBeDefined();
    expect(validateContent(DEFAULT_CONTENT)).toEqual([]);
    expect(snow.deadlineDays).toBe(5);
    expect(snow.place).toEqual({ kind: 'line', radius: 5 });
    expect(snow.approaches.map((a) => a.id)).toEqual(['shovel', 'salt', 'plow']);
  });

  it('is eligible in winter with a station and a train, and in no other season', () => {
    expect(situationEligible(snow, world(10), map())).toBe(true);
    for (const season of ['spring', 'summer', 'autumn'])
      expect(situationEligible(snow, world(10, { season }), map())).toBe(false);
    expect(situationEligible(snow, world(10, { trains: 0 }), map())).toBe(false);
  });

  it('needs no snow weather: any weather will do', () => {
    expect(snow.when.weather).toBeUndefined();
    for (const w of [[], ['rain'], ['fog']])
      expect(situationEligible(snow, world(10, { weather: w as never }), map())).toBe(true);
  });

  it('needs a station on the map', () => {
    const none: SituationMap = { ...map(), candidates: () => [] };
    expect(situationEligible(snow, world(10), none)).toBe(false);
  });

  it('the shovel alone needs 1.1 times the deadline and fails by a little', () => {
    const shovel = snow.approaches.find((a) => a.cost === 0)!;
    expect(shovel.perDay).toBe(18);
    expect(100 / shovel.perDay / snow.deadlineDays).toBeCloseTo(1.11, 2);
    const out = run(() => 'keep_pace');
    expect(out.log).toEqual(['fail']);
  });

  it('the shovel plus the money-free stage choices clears in about 4.7 days', () => {
    const out = run((i) => (i === 0 ? 'shift_by_hand' : 'locals_help'));
    expect(out.log).toEqual(['clear']);
    expect(out.days).toBeGreaterThan(4.6);
    expect(out.days).toBeLessThan(snow.deadlineDays);
  });

  it('slows its line while open and leaves 0.25 for 2 days on a fail', () => {
    const { sys, at, begin } = rig([snow]);
    begin(at(10));
    sys.step(at(10.01), 1);
    expect(sys.tileMul(11, 5)).toBe(0.7);
    expect(sys.tileMul(11, 6)).toBe(1);
    const end = 10 + snow.deadlineDays;
    sys.step(at(end + 0.01), 1);
    expect(sys.running).toEqual([]);
    expect(sys.tileMul(11, 5)).toBe(0.25);
    expect(sys.tileMul(11, 6)).toBe(1);
    sys.step(at(end + 2.5), 1);
    expect(sys.tileMul(11, 5)).toBe(1);
  });

  it('lifts the slow on a clear', () => {
    const out = run((i) => (i === 0 ? 'shift_by_hand' : 'locals_help'), rig([snow]));
    expect(out.log).toEqual(['clear']);
    expect(out.sys.tileMul(11, 5)).toBe(1);
    expect(out.offers).toHaveLength(1);
  });
});

describe('the chain from the snowdrift to the flood', () => {
  it('lists flood on clear (0.35) and on fail (0.7), one day later', () => {
    expect(snow.next).toEqual([
      { id: 'flood', on: 'clear', chance: 0.35, delayDays: 1 },
      { id: 'flood', on: 'fail', chance: 0.7, delayDays: 1 },
    ]);
  });

  const forced = (on: 'clear' | 'fail', chance: number): SituationDef => ({
    ...snow,
    next: [{ id: 'flood', on, chance, delayDays: 1 }],
  });

  it('a failed drift schedules a flood one day on, which then starts at a bridge', () => {
    const r = rig([forced('fail', 1), flood], { trains: 2 });
    const out = run(() => 'keep_pace', r);
    expect(out.log).toEqual(['fail']);
    expect(out.sys.chained).toHaveLength(1);
    expect(out.sys.chained[0]).toMatchObject({ id: 'flood', depth: 1, cause: 'snowdrift' });
    expect(out.sys.chained[0].startDay).toBeCloseTo(out.end + 1, 1);
    out.sys.step(out.at(out.end + 0.5), 1);
    expect(out.sys.running).toEqual([]);
    out.sys.step(out.at(out.end + 1.01), 1);
    expect(out.sys.running.map((x) => x.id)).toEqual(['flood']);
    expect(out.sys.running[0]).toMatchObject({ chainDepth: 1, cause: 'snowdrift' });
  });

  it('a chain matches only its outcome', () => {
    const out = run(() => 'keep_pace', rig([forced('clear', 1), flood]));
    expect(out.log).toEqual(['fail']);
    expect(out.sys.chained).toEqual([]);
    const ok = run(
      (i) => (i === 0 ? 'shift_by_hand' : 'locals_help'),
      rig([forced('clear', 1), flood]),
    );
    expect(ok.log).toEqual(['clear']);
    expect(ok.sys.chained).toHaveLength(1);
  });

  it('a chained flood ignores weather and perDay but still needs a bridge', () => {
    // clear weather, summer: a flood would never start by the hourly check
    const r = rig([forced('fail', 1), flood], { season: 'summer', trains: 2 });
    expect(flood.when.weather).toBeUndefined();
    const out = run(() => 'keep_pace', r);
    out.sys.step(out.at(out.end + 1.01), 1);
    expect(out.sys.running.map((x) => x.id)).toEqual(['flood']);
    // no bridge: the chain quietly ends
    const r2 = rig([forced('fail', 1), flood], { trains: 2 });
    const o2 = run(() => 'keep_pace', r2);
    o2.sys.step(o2.at(o2.end + 1.01, false), 1);
    expect(o2.sys.running).toEqual([]);
    expect(o2.sys.chained).toEqual([]);
  });

  it('rolls the chance on the situation RNG: about 0.7 after a fail, 0.35 after a clear', () => {
    const rate = (outcome: 'fail' | 'clear') => {
      let hits = 0;
      const n = 300;
      for (let seed = 1; seed <= n; seed++) {
        const r = rig([snow, flood], {}, seed);
        r.begin(r.at(10));
        const run0 = r.sys.running[0];
        (r.sys as unknown as { end(...a: unknown[]): void }).end(run0, snow, outcome, r.at(11));
        hits += r.sys.chained.length;
      }
      return hits / n;
    };
    expect(Math.abs(rate('fail') - 0.7)).toBeLessThan(0.1);
    expect(Math.abs(rate('clear') - 0.35)).toBeLessThan(0.1);
  });

  it('chains no further past the depth limit', () => {
    const r = rig([forced('fail', 1), flood]);
    r.begin(r.at(10), 3);
    const run0 = r.sys.running[0];
    (r.sys as unknown as { end(...a: unknown[]): void }).end(run0, snow, 'fail', r.at(11));
    expect(r.sys.chained).toEqual([]);
    const r2 = rig([forced('fail', 1), flood]);
    r2.begin(r2.at(10), 2);
    (r2.sys as unknown as { end(...a: unknown[]): void }).end(
      r2.sys.running[0],
      snow,
      'fail',
      r2.at(11),
    );
    expect(r2.sys.chained[0].depth).toBe(3);
  });
});
