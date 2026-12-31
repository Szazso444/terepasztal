import { describe, expect, it } from 'vitest';
import {
  MAX_ROWS,
  REWARD_MS,
  REWARD_SHORT_MS,
  blockerWords,
  cardStep,
  consistCells,
  deliveries,
  goalKey,
  materials,
  rewardView,
  swapGain,
  type CardInput,
  putAway,
} from './goalCardView';
import type { AdviceWords } from './adviceLine';
import type { Blocker, GoalRow, TrainGoal } from '../sim/trainGoal';

const row = (id: string, have: number, need: number): GoalRow => ({
  id,
  have,
  need,
  short: Math.max(0, need - have),
});
const goal: TrainGoal = {
  locos: ['mav375'],
  wagons: ['flatbed', 'flatbed', 'flatbed'],
  depotId: null,
};
const names = {
  age: (t: number) => `age ${t}`,
  station: () => ({ name: 'Yard', x: 1, y: 2 }),
  recipe: () => ({ off: null, price: 100, free: false }),
  stop: () => ({ defId: 'farm', name: 'Farm Halt' }),
  line: () => 'Branch Line',
};

describe('consistCells', () => {
  it('keeps every vehicle, the owned copies of a model before the ones to build', () => {
    const cells = consistCells(goal, ['flatbed', 'mav375']);
    expect(cells).toEqual([
      { defId: 'mav375', ghost: true, count: 1 },
      { defId: 'flatbed', ghost: false, count: 2 },
      { defId: 'flatbed', ghost: true, count: 1 },
    ]);
  });
});

describe('materials', () => {
  it('lists at most four short ones and folds the rest and the met', () => {
    const rows = [1, 2, 3, 4, 5].map((n) => row(`g${n}`, 0, n));
    const m = materials({ rows: [...rows, row('coal', 9, 5)] });
    expect(m.rows).toHaveLength(MAX_ROWS);
    expect(m.more).toBe(1);
    expect(m.done.map((r) => r.id)).toEqual(['coal']);
  });
});

describe('deliveries', () => {
  it('tells what came in for what was short, and when a row fills', () => {
    const before = new Map([
      ['iron', 34],
      ['wood', 90],
      ['coal', 50],
    ]);
    const after = [
      row('iron', 40.6, 70),
      row('wood', 100, 100),
      // there already: more of it is no news
      row('coal', 60, 15),
      // not seen before
      row('stone', 5, 10),
    ];
    expect(deliveries(before, after)).toEqual([
      { id: 'iron', added: 6, filled: false },
      { id: 'wood', added: 10, filled: true },
    ]);
  });
  it('says nothing of goods spent or of a fraction', () => {
    const before = new Map([['iron', 34]]);
    expect(deliveries(before, [row('iron', 34.4, 70)])).toEqual([]);
    expect(deliveries(before, [row('iron', 2, 70)])).toEqual([]);
  });
});

describe('goalKey', () => {
  it('is the vehicles, whatever their order or depot', () => {
    expect(goalKey(goal)).toBe(goalKey({ ...goal, depotId: 3, wagons: [...goal.wagons] }));
    expect(goalKey(goal)).not.toBe(goalKey({ ...goal, wagons: ['flatbed'] }));
  });
});

describe('blockerWords', () => {
  const words = (blockers: Blocker[], g = goal) => blockerWords(g, { blockers }, names);
  it('is silent when nothing stands in the way', () => {
    expect(words([])).toBeNull();
  });
  it('asks for track before a station while every line has its train', () => {
    const own: Blocker = { kind: 'stop', depotId: 4, own: true };
    const full = blockerWords(goal, { blockers: [own] }, { ...names, needsTrack: () => true });
    expect(full?.button?.act.kind).toBe('track');
    expect(words([own])?.button?.act.kind).toBe('build');
  });
  it('asks for an engine', () => {
    expect(words([], { ...goal, locos: [] })?.button?.act.kind).toBe('depot');
  });
  it('names one step, a missing recipe before a missing depot', () => {
    const w = words([
      { kind: 'depot', gauge: 'regular' },
      { kind: 'recipe', defId: 'mav375' },
    ]);
    expect(w?.button?.act).toEqual({ kind: 'draw', defId: 'mav375' });
  });
  it('offers the depot of the gauge to build, and the gate to look at', () => {
    const depot = words([{ kind: 'depot', gauge: 'narrow' }])?.button?.act;
    expect(depot).toMatchObject({ kind: 'build', maker: 'station', defId: 'narrow_depot' });
    const gate = words([{ kind: 'gate', depotId: 4 }])?.button?.act;
    expect(gate).toMatchObject({ kind: 'track', depotId: 4 });
  });
});

describe('rewardView', () => {
  const reward = {
    units: { wood: 48.7, wheat: 0.3 },
    money: 120,
    perDayBefore: 100,
    perDayAfter: 250,
  };
  it('gives whole units and the taller of the two days as the measure', () => {
    const v = rewardView(reward, 0);
    expect(v.units).toEqual({ wood: 48 });
    expect(v.top).toBe(250);
    expect(v.ms).toBe(REWARD_MS);
  });
  it('is shorter from the third train on', () => {
    expect(rewardView(reward, 1).short).toBe(false);
    expect(rewardView(reward, 2)).toMatchObject({ short: true, ms: REWARD_SHORT_MS });
  });
});

describe('cardStep', () => {
  const step = (more: Partial<CardInput>) =>
    cardStep({
      trouble: null,
      blocked: null,
      ready: false,
      send: null,
      offer: null,
      crowded: false,
      advice: null,
      stop: { defId: 'farm', name: 'Farm Halt' },
      swap: false,
      ...more,
    });
  const buy: AdviceWords = {
    text: 'Iron can be bought.',
    tone: 'short',
    button: { label: 'Buy 3', act: { kind: 'buy', good: 'iron', units: 3 } },
  };
  const coal: AdviceWords = {
    text: '2 trains stand without coal.',
    tone: 'short',
    button: { label: 'Fill them up', act: { kind: 'refuel' } },
  };
  const send = (kind: 'ready' | 'jam') => ({
    kind,
    depot: { id: 1, name: 'Depot' } as never,
    insteadOf: null,
    other: null,
    cls: 'branch',
    report: null,
  });

  it('says the fuel before anything of the goal, with the send one small press away', () => {
    const s = step({ trouble: coal, advice: buy, ready: true, send: send('ready') });
    expect(s?.text).toBe(coal.text);
    expect(s?.second?.press).toBe('send');
    expect(step({ trouble: coal, advice: buy })?.second).toBeUndefined();
  });
  it('has one gold button: build, or swap when a train is replaced', () => {
    const go = step({ ready: true, send: send('ready') });
    expect(go?.button?.press).toBe('send');
    expect(go?.second).toBeUndefined();
    const swap = step({ ready: true, send: send('ready'), swap: true });
    expect(swap?.button?.label).not.toBe(go?.button?.label);
  });
  it('never makes a send into a jam the gold button', () => {
    const offer = { cost: { iron: 2 }, affordable: true };
    const s = step({ ready: true, send: send('jam'), offer });
    expect(s?.button?.press).toBe('layLoop');
    expect(s?.second?.press).toBe('send');
  });
  it('falls back to the advice, and to nothing', () => {
    expect(step({ advice: buy })?.button?.label).toBe('Buy 3');
    expect(step({})).toBeNull();
  });
});

describe('swapGain', () => {
  const old = { capacity: 100, speed: 4, power: 80 };
  it('names what is better, the load first', () => {
    expect(swapGain(old, { capacity: 138, speed: 8, power: 90 })).toContain('38%');
    expect(swapGain(old, { capacity: 100, speed: 5, power: 80 })).toContain('25%');
    expect(swapGain(old, old)).toBeTruthy();
  });
  it('keys a goal by whose place it takes', () => {
    const goal = { locos: ['mav375'], wagons: [], depotId: null };
    expect(goalKey({ ...goal, replaces: 4 } as TrainGoal)).not.toBe(goalKey(goal));
  });
});

describe('proposals put away with "not now"', () => {
  const DAY = 240;
  it('stay away for a game day and then come back', () => {
    expect(putAway(null, 500, DAY)).toBe(false);
    expect(putAway(500, 500, DAY)).toBe(true);
    expect(putAway(500, 739, DAY)).toBe(true);
    expect(putAway(500, 740, DAY)).toBe(false);
  });
  it('do not carry into a game whose clock is behind', () => {
    expect(putAway(5000, 120, DAY)).toBe(false);
  });
});
