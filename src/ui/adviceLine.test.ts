import { describe, expect, it } from 'vitest';
import { adviceWords, fixButton, placeWords, supplyRows } from './adviceLine';
import { blockText } from './tooltipDoc';
import type { Fix, Maker, SupplyAdvice } from '../sim/supplyAdvice';

const works: Maker = {
  kind: 'works',
  id: 7,
  x: 3,
  y: 4,
  name: 'Stone Grinder',
  state: 'input',
  perDay: 0,
};
const advice = (fix: Fix, makers: Maker[] = []): SupplyAdvice => ({
  good: 'iron',
  have: 3,
  perDay: 0,
  daysLeft: null,
  makers,
  fix,
});

const FIXES: Fix[] = [
  { kind: 'standing', at: works, why: 'input', good: 'stone' },
  { kind: 'standing', at: works, why: 'full' },
  { kind: 'standing', at: works, why: 'noStore' },
  { kind: 'standing', at: works, why: 'paused' },
  { kind: 'haul', at: { id: 2, x: 1, y: 1, name: 'Quarry' } },
  { kind: 'build', maker: 'works', defId: 'grinder' },
  { kind: 'more', maker: 'works', defId: 'grinder' },
  { kind: 'buy', good: 'iron', units: 31, money: 6944 },
  { kind: 'wait', days: 1.5 },
  { kind: 'wait', days: null },
  { kind: 'sell', good: 'wood', units: 5, money: 50 },
  { kind: 'serve', at: { id: 2, x: 1, y: 1, name: 'Quarry' }, train: 3, name: 'MÁV 490 1' },
  { kind: 'refuel', trains: [1, 2] },
  {
    kind: 'fuel',
    good: 'coal',
    trains: [1, 2],
    next: { kind: 'refuel', trains: [1, 2] },
  },
];

describe('adviceWords', () => {
  it('has a sentence for every fix, and a button for all but waiting', () => {
    for (const fix of FIXES) {
      const w = adviceWords(advice(fix));
      expect(w.text, fix.kind).toBeTruthy();
      expect(w.text).not.toMatch(/undefined|week/);
      expect(!!w.button, fix.kind).toBe(fix.kind !== 'wait');
    }
  });
  it('offers buying as the quiet second way beside a long one', () => {
    const w = adviceWords({
      ...advice({ kind: 'build', maker: 'works', defId: 'grinder' }),
      alternative: { kind: 'buy', good: 'iron', units: 12, money: 1340 },
    });
    expect(w.button?.act.kind).toBe('build');
    expect(w.second?.act).toEqual({ kind: 'buy', good: 'iron', units: 12 });
  });
  it('counts the trains that stand dry and fills them with one press', () => {
    const fix: Fix = {
      kind: 'fuel',
      good: 'coal',
      trains: [1, 2],
      next: { kind: 'refuel', trains: [1, 2] },
    };
    const w = adviceWords(advice(fix));
    expect(w.text).toContain('2');
    expect(w.button?.act).toEqual({ kind: 'refuel' });
  });
  it('presses the fix of the input a standing works lacks', () => {
    const next: Fix = { kind: 'buy', good: 'stone', units: 10, money: 90 };
    const button = fixButton({ kind: 'standing', at: works, why: 'input', good: 'stone', next });
    expect(button?.act).toEqual({ kind: 'buy', good: 'stone', units: 10 });
  });
  it('shows the works that stands when nothing else would start it', () => {
    const button = fixButton({ kind: 'standing', at: works, why: 'input', good: 'stone' });
    expect(button?.act).toEqual({ kind: 'show', maker: 'works', id: 7, x: 3, y: 4 });
  });
});

describe('placeWords', () => {
  const short = [{ id: 'iron', need: 34, short: 31 }];
  const say = (a: SupplyAdvice, id = 7, kind: 'works' | 'station' = 'works') =>
    placeWords({ kind, id }, short, () => a);

  it('is silent where the goal has nothing to do with the place', () => {
    const a = advice({ kind: 'wait', days: 2 }, [works]);
    expect(say(a, 8)).toBeNull();
    expect(placeWords({ kind: 'works', id: 7 }, [], () => a)).toBeNull();
  });
  it('says the place holds the goal back, without a button to look at itself', () => {
    const w = say(advice({ kind: 'standing', at: works, why: 'input', good: 'stone' }, [works]));
    expect(w?.tone).toBe('short');
    expect(w?.text).toContain('31');
    expect(w?.button).toBeUndefined();
  });
  it('says a running maker helps', () => {
    const running = { ...works, state: 'running' as const, perDay: 2 };
    expect(say(advice({ kind: 'wait', days: 2 }, [running]))?.tone).toBe('good');
  });
  it('offers a train at the station where goods wait', () => {
    const at = { id: 2, x: 1, y: 1, name: 'Quarry' };
    const w = say(advice({ kind: 'haul', at }), 2, 'station');
    expect(w?.button?.act).toEqual({ kind: 'depot' });
  });
});

describe('supplyRows', () => {
  it('names the makers with what they make a day, and the goal only when a rate is known', () => {
    const running = { ...works, state: 'running' as const, perDay: 2 };
    const rows = supplyRows(advice({ kind: 'wait', days: 3 }, [running, running]), true);
    const text = rows.map(blockText).join('\n');
    expect(text).toContain('Stone Grinder ×2');
    expect(text).toContain('4.0');
    expect(rows).toHaveLength(2);
    expect(supplyRows(advice({ kind: 'wait', days: null }, [works]), true)).toHaveLength(1);
  });
});
