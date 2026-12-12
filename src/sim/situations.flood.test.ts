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
const TILES = [key(10, 5), key(11, 5), key(12, 5)];
const flood = DEFAULT_CONTENT.situations.situations.find((s) => s.id === 'flood') as SituationDef;

const bridgeMap = (has = true): SituationMap => ({
  width: W,
  candidates: (kind) => (kind === 'bridge' && has ? [{ id: 1, focus: { x: 11, y: 5 } }] : []),
  tiles: () => TILES,
});
const world = (days: number, trains = 3): SituationWorld => ({
  days,
  season: 'summer',
  weather: [],
  tier: 1,
  trains,
  running: true,
  towns: [11],
  offers: [],
  active: [],
  producers: [],
});

function rig() {
  const holds: { weather: string; intensity: number; until: number }[] = [];
  const events = new EventSystem(1);
  const at = (days: number): SituationEnv => ({
    world: world(days),
    economy: { money: 100000, earn() {}, spend: () => true },
    contracts: { addBonusOffer: () => true },
    modifiers: events,
    map: bridgeMap(),
    fx: { setWeather: (weather, intensity, until) => holds.push({ weather, intensity, until }) },
    daySeconds: DAY,
  });
  const sys = new SituationSystem(1, {
    rate: { ...DEFAULT_CONTENT.situations.rate, firstDay: 0.1, cooldownDays: 0.1 },
    situations: [flood],
  });
  const begin = (env: SituationEnv) =>
    (
      sys as unknown as { start(d: SituationDef, e: SituationEnv, n: number, c: null): unknown }
    ).start(flood, env, 0, null);
  return { sys, at, holds, begin };
}

/** Run from day 3, answering the two stages with the given choice ids; returns the outcome and days. */
function run(volunteers: boolean) {
  const { sys, at, begin } = rig();
  begin(at(3));
  const dt = DAY / 96;
  let t = 3 * DAY;
  const log: string[] = [];
  while (sys.running.length && t / DAY < 12) {
    t += dt;
    const env = at(t / DAY);
    sys.step(env, dt);
    for (const p of [...sys.pending]) {
      if (p.kind === 'stage') {
        const pick =
          p.stage === 0 && volunteers ? 'volunteers' : flood.stages[p.stage].choices[1].id;
        sys.chooseStage(p.uid, p.stage, pick, env);
      }
      if (p.kind === 'result') log.push(p.outcome);
    }
    sys.pending = sys.pending.filter((p) => p.kind !== 'result');
  }
  return { sys, log, days: t / DAY - 3, at };
}

describe('the flood at the bridge', () => {
  it('is in the default content, which validates', () => {
    expect(flood).toBeDefined();
    expect(validateContent(DEFAULT_CONTENT)).toEqual([]);
    expect(flood.deadlineDays).toBe(4);
    expect(flood.perDayInWeather).toEqual({ storm: 0.25 });
  });

  it('happens at a bridge and is not eligible without one, or with fewer than 2 trains', () => {
    expect(flood.place.kind).toBe('bridge');
    expect(situationEligible(flood, world(5), bridgeMap(true))).toBe(true);
    expect(situationEligible(flood, world(5), bridgeMap(false))).toBe(false);
    expect(situationEligible(flood, world(5, 1), bridgeMap(true))).toBe(false);
  });

  it('the free approach alone fails by a little', () => {
    const pumps = flood.approaches.find((a) => a.cost === 0)!;
    expect(pumps.perDay).toBe(23);
    expect(100 / pumps.perDay).toBeCloseTo(4.35, 2);
    const out = run(false);
    expect(out.log).toEqual(['fail']);
  });

  it('pumps plus the free volunteers choice clear in time', () => {
    const out = run(true);
    expect(out.log).toEqual(['clear']);
    expect(out.days).toBeGreaterThan(3.8);
    expect(out.days).toBeLessThan(flood.deadlineDays);
  });

  it('holds rain on start', () => {
    const { sys, at, holds, begin } = rig();
    begin(at(3));
    expect(sys.running).toHaveLength(1);
    expect(holds).toEqual([{ weather: 'rain', intensity: 0.8, until: 5 }]);
  });

  it('slows its bridge while it runs and leaves a 0.25 slow for 2 days on a fail', () => {
    const { sys, at, begin } = rig();
    begin(at(3));
    sys.step(at(3.01), 1);
    expect(sys.tileMul(11, 5)).toBe(0.5);
    expect(sys.tileMul(11, 6)).toBe(1);
    const end = 3 + flood.deadlineDays;
    sys.step(at(end + 0.01), 1);
    expect(sys.running).toEqual([]);
    expect(sys.lingering).toHaveLength(1);
    expect(sys.lingering[0].mul).toBe(0.25);
    expect(sys.lingering[0].until).toBeCloseTo(end + 0.01 + 2, 1);
    expect(sys.tileMul(11, 5)).toBe(0.25);
    sys.step(at(end + 1.9), 1);
    expect(sys.tileMul(11, 5)).toBe(0.25);
    sys.step(at(end + 2.5), 1);
    expect(sys.tileMul(11, 5)).toBe(1);
  });
});
