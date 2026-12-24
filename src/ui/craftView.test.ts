import { describe, expect, it } from 'vitest';
import { emptyGoal } from '../sim/trainGoal';
import { splitRich, stripRich } from './resTokens';
import {
  ageBringingMore,
  defaultModel,
  goldAction,
  modelState,
  numberLine,
  stockLine,
  wantGoal,
  wantable,
} from './craftView';

const state = (over: Partial<Parameters<typeof modelState>[0]>) =>
  modelState({ owned: 0, known: false, runsNow: true, affordable: false, ...over });

describe("a model card's state", () => {
  it('says owned before anything else, even for a line not open yet', () => {
    expect(state({ owned: 2, known: true, runsNow: false })).toBe('owned');
  });

  it('says later for a model that cannot run yet, known or not', () => {
    expect(state({ runsNow: false })).toBe('later');
    expect(state({ runsNow: false, known: true, affordable: true })).toBe('later');
  });

  it('tells unknown, short of material and ready to build apart', () => {
    expect(state({})).toBe('unknown');
    expect(state({ known: true })).toBe('short');
    expect(state({ known: true, affordable: true })).toBe('ready');
  });

  it('can go on a train when one is owned or one can be built now', () => {
    expect(wantable({ owned: 1, known: false, runsNow: false })).toBe(true);
    expect(wantable({ owned: 0, known: true, runsNow: true })).toBe(true);
    expect(wantable({ owned: 0, known: true, runsNow: false })).toBe(false);
    expect(wantable({ owned: 0, known: false, runsNow: true })).toBe(false);
  });
});

describe('the number line against the best owned', () => {
  const better = { speedPct: 0, power: 0, capacity: 0 };
  const line = (over: Partial<typeof better>, first = false) =>
    numberLine({ first, better: { ...better, ...over } });

  it('says first of its kind with nothing to compare with', () => {
    expect(line({}, true)).toEqual({ tone: 'first', parts: [] });
  });

  it('leaves out what does not differ', () => {
    expect(line({ power: 10 })).toEqual({ tone: 'good', parts: [{ stat: 'power', n: 10 }] });
    expect(line({})).toEqual({ tone: 'same', parts: [] });
  });

  it('is good, bad or mixed by the signs', () => {
    expect(line({ speedPct: 11, power: 10 }).tone).toBe('good');
    expect(line({ speedPct: -8, power: -5 }).tone).toBe('bad');
    expect(line({ speedPct: 11, power: -5 }).tone).toBe('mixed');
  });
});

describe('the model the side starts on', () => {
  const m = (id: string, owned: number, known: boolean, kind: 'loco' | 'wagon' = 'loco') => ({
    id,
    kind,
    owned,
    known,
  });

  it('is one known and not owned, then the rarest owned, then the first', () => {
    expect(defaultModel([m('a', 1, true), m('b', 0, true)])).toBe('b');
    expect(defaultModel([m('a', 1, true), m('b', 1, true)])).toBe('b');
    expect(defaultModel([m('a', 0, false), m('b', 0, false)])).toBe('a');
    expect(defaultModel([])).toBeNull();
  });

  it('takes an owned engine before an owned wagon', () => {
    expect(defaultModel([m('a', 1, true), m('w', 2, true, 'wagon')])).toBe('a');
  });
});

describe('the one gold button', () => {
  const gold = (over: Partial<Parameters<typeof goldAction>[0]>) =>
    goldAction({ canDraw: true, canWant: true, picked: false, untried: false, ...over });

  it('is the draw in a new game, where only owned models are known', () => {
    expect(gold({})).toBe('draw');
  });

  it('is Put it on a train once a model is picked, waits to be built, or nothing can be drawn', () => {
    expect(gold({ picked: true })).toBe('want');
    expect(gold({ untried: true })).toBe('want');
    expect(gold({ canDraw: false })).toBe('want');
  });

  it('is the draw on a model that cannot go on a train, and none when neither can be done', () => {
    expect(gold({ canWant: false, picked: true })).toBe('draw');
    expect(gold({ canWant: false, canDraw: false })).toBeNull();
  });
});

describe('the age that brings more to draw', () => {
  const pools: Record<number, string[]> = { 0: ['a', 'big'], 1: ['d'], 2: ['e'] };
  const opens: Record<string, number> = { a: 0, big: 1, d: 1, e: 2 };
  const ask = (tier: number, known: string[]) =>
    ageBringingMore({
      tier,
      now: 0,
      ages: [0, 1, 2],
      pool: (t) => pools[t] ?? [],
      knows: (id) => known.includes(id),
      lineOpen: (id, age) => opens[id] <= age,
    });

  it('is the age that opens the line of a model of this pool', () => {
    expect(ask(0, ['a'])).toBe(1);
  });

  it('is the age whose own pool holds something new, when this pool is all known', () => {
    expect(ask(0, ['a', 'big', 'd'])).toBe(2);
    expect(ask(0, ['a', 'big', 'd', 'e'])).toBeNull();
  });
});

describe('the goal Put it on a train sets', () => {
  it('starts a goal when there is none', () => {
    expect(wantGoal(null, 'rocket')).toEqual({ ...emptyGoal(), locos: ['rocket'] });
  });

  it('adds to a goal of the same gauge, keeping its depot', () => {
    const goal = { ...emptyGoal(3), locos: ['rocket'] };
    expect(wantGoal(goal, 'mav490')).toEqual({ ...goal, locos: ['rocket', 'mav490'] });
  });

  it('holds one of a model however often it is pressed', () => {
    let goal = wantGoal(null, 'mav375');
    for (let i = 0; i < 3; i++) goal = wantGoal(goal, 'mav375');
    expect(goal.locos).toEqual(['mav375']);
  });

  it('starts a fresh goal for another gauge', () => {
    const goal = { ...emptyGoal(3), locos: ['rocket'] };
    expect(wantGoal(goal, 'water_cart')).toEqual({ ...emptyGoal(), wagons: ['water_cart'] });
  });
});

describe('the materials line', () => {
  it('names each resource with the whole units the store holds', () => {
    const have: Record<string, number> = { iron: 288.9, wood: 465, coal: 0.4 };
    const line = stockLine(['iron', 'wood', 'coal'], (k) => have[k]);
    expect(stripRich(line)).toBe('288 iron · 465 wood · 0 coal');
    // each amount is a chip with its icon, not words
    expect(splitRich(line).filter((p) => typeof p !== 'string')).toHaveLength(3);
    expect(stockLine([], () => 0)).toBe('');
  });
});
