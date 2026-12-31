import { describe, expect, it, vi } from 'vitest';
import {
  DONE_NOTE_MS,
  GOAL_MIN_TRACK,
  GOAL_STEPS,
  depotNetwork,
  goalPoint,
  goalView,
  trackBeyondGates,
  firstTrainClock,
  holdsEvents,
  offersSale,
  stepsDone,
  type GoalState,
  type GoalWords,
} from './goalLine';
import { STR } from '../strings';
import { TrackGraph } from '../world/track';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const WORDS: GoalWords = {
  keys: {
    track: '1',
    works: '4',
    buildings: '2',
    depot: 'F',
    market: 'K',
    contracts: 'C',
    overview: 'M',
  },
  categories: { track: 'Track', works: 'Works', buildings: 'Buildings' },
  harvesterName: 'Farm Halt',
  townName: 'Town',
  cargoName: 'wheat',
  marketName: 'Market',
  contractsName: 'Contracts',
  dispatchLabel: 'Dispatch',
};
import type { GoalHandover } from './goalLine';
const NONE: GoalHandover = { tip: null, nextAge: null };
const FRESH: GoalState = {
  trackLaid: false,
  harvester: false,
  trainSent: false,
  delivered: false,
  earned: 0,
  contractPossible: false,
  offers: 0,
  contractTaken: false,
};
const view = (s: Partial<GoalState>, over = NONE) => goalView({ ...FRESH, ...s }, WORDS, over);

describe('the goal line follows what the game holds', () => {
  it('starts at the track, naming the key and the category', () => {
    const v = view({});
    expect(v.current).toBe('track');
    expect(v.done).toEqual([]);
    expect(v.text).toContain('1');
    expect(v.text).toContain('Track');
  });

  it('walks the six steps in order, each when its own condition is true', () => {
    const seq: [Partial<GoalState>, (typeof GOAL_STEPS)[number] | null][] = [
      [{ trackLaid: true }, 'station'],
      [{ trackLaid: true, harvester: true }, 'train'],
      [{ trackLaid: true, harvester: true, trainSent: true }, 'sell'],
      [{ trackLaid: true, harvester: true, trainSent: true, earned: 48 }, 'town'],
      [
        { trackLaid: true, harvester: true, trainSent: true, earned: 48, contractPossible: true },
        'contract',
      ],
      [
        {
          trackLaid: true,
          harvester: true,
          trainSent: true,
          earned: 48,
          contractPossible: true,
          contractTaken: true,
        },
        null,
      ],
    ];
    for (const [s, want] of seq) expect(view(s).current, JSON.stringify(s)).toBe(want);
  });

  it('counts a step as done when a later one is: a recalled train stays a train sent', () => {
    expect(stepsDone({ ...FRESH, earned: 10 })).toEqual(['track', 'station', 'train', 'sell']);
    expect(view({ earned: 10 }).current).toBe('town');
  });

  it('says what is useful at the sell step: wait for the goods, then sell them', () => {
    const wait = view({ trackLaid: true, harvester: true, trainSent: true });
    const now = view({ trackLaid: true, harvester: true, trainSent: true, delivered: true });
    expect(wait.text).toBe(STR.goal.sellWait('K', 'Market'));
    expect(now.text).toBe(STR.goal.sellNow('K', 'Market'));
    expect(wait.text).not.toBe(now.text);
  });

  it('at the contract step, waits for an offer and then points at the Contracts key', () => {
    const base = {
      trackLaid: true,
      harvester: true,
      trainSent: true,
      earned: 5,
      contractPossible: true,
    };
    expect(view(base).text).toBe(STR.goal.contractWait);
    expect(view({ ...base, offers: 1 }).text).toBe(STR.goal.contractOffer('C', 'Contracts'));
  });

  it('hands over to the advisor tip, else the next age, once every step is done', () => {
    const all: Partial<GoalState> = {
      trackLaid: true,
      harvester: true,
      trainSent: true,
      earned: 1,
      contractPossible: true,
      contractTaken: true,
    };
    expect(view(all, { tip: 'Do this', nextAge: { name: 'Diesel Age', percent: 20 } }).text).toBe(
      'Do this',
    );
    expect(view(all, { tip: null, nextAge: { name: 'Diesel Age', percent: 20 } }).text).toBe(
      STR.goal.nextAge('Diesel Age', 20),
    );
    expect(view(all).text).toBe('');
  });

  it('is decided by the state alone: the same state gives the same line, whatever the time', () => {
    expect(view({ trackLaid: true })).toEqual(view({ trackLaid: true }));
    expect(DONE_NOTE_MS).toBeGreaterThan(0);
  });
});

describe('the goal line speaks both languages', () => {
  it('has a sentence and a pip label for every step', () => {
    for (const id of GOAL_STEPS) {
      expect(STR.goal.pips[id], id).toBeTruthy();
      expect(STR.goal.didStep[id], id).toBeTruthy();
    }
  });
});

describe('the first-sale toast', () => {
  const base = { prompted: false, earned: 0, playing: true, price: 5 };
  it('is offered once, before any money was earned, for a good that sells', () => {
    expect(offersSale(base)).toBe(true);
    expect(offersSale({ ...base, prompted: true })).toBe(false);
    expect(offersSale({ ...base, earned: 1 })).toBe(false);
    expect(offersSale({ ...base, price: 0 })).toBe(false);
    expect(offersSale({ ...base, playing: false })).toBe(false);
  });
});

describe('the track step proves track joined to a depot, not any track', () => {
  const gate = { x: 5, y: 5 };
  const gates = new Set([5 * 20 + 5]);
  /** a 20 x 20 graph with the depot's gate rail and the given straights along the row */
  const graphWith = (xs: number[], row = 5) => {
    const g = new TrackGraph(20, 20);
    g.place(gate.x, gate.y, 'straight', 1, 'narrow');
    for (const x of xs) g.place(x, row, 'straight', 1, 'narrow');
    return g;
  };
  const laid = (g: TrackGraph) => trackBeyondGates(depotNetwork(g, [gate]), gates);

  it('a piece alone on open ground never ticks the step, near or far', () => {
    expect(laid(graphWith([]))).toBe(false);
    expect(laid(graphWith([10]))).toBe(false);
    expect(laid(graphWith([7]))).toBe(false); // one tile gap
    expect(laid(graphWith([10, 15]))).toBe(false);
    // a stretch long enough, but beside the depot's rails and not joined to them
    expect(laid(graphWith([10, 11, 12, 13], 9))).toBe(false);
  });

  it('a stretch joined to the gate and long enough ticks it', () => {
    expect(laid(graphWith([6, 7, 8]))).toBe(true);
    expect(laid(graphWith([6, 7, 8, 9, 10]))).toBe(true);
  });

  it('a stretch too short to hold a station beside it does not', () => {
    expect(laid(graphWith([6]))).toBe(false);
    expect(laid(graphWith([6, 7]))).toBe(GOAL_MIN_TRACK <= 2);
  });

  it('with no depot rails there is no network', () => {
    const g = new TrackGraph(20, 20);
    g.place(7, 5, 'straight', 1, 'narrow');
    expect(depotNetwork(g, [gate]).size).toBe(0);
  });
});

describe('the goal line carries on while a contract is active', () => {
  const ALL: Partial<GoalState> = {
    trackLaid: true,
    harvester: true,
    trainSent: true,
    earned: 48,
    contractPossible: true,
    contractTaken: true,
  };
  const contract = (o: Partial<NonNullable<GoalState['contract']>> = {}) => ({
    amount: 52,
    delivered: 12.6,
    cargo: 'wheat',
    from: 'Farm Halt',
    to: 'Szilpatak Townhouse',
    payout: '$1,136',
    daysLeft: 2.4,
    train: 'MAV 490 No. 1' as string | null,
    ...o,
  });

  it('is one short line: how far, what, where to, how long, what it pays', () => {
    const v = view({ ...ALL, contract: contract() });
    for (const part of ['12 / 52', 'wheat', 'Szilpatak Townhouse', 'about 2 days', '$1,136'])
      expect(v.text, part).toContain(part);
    expect(v.text.length).toBeLessThan(90);
    expect(v.text).not.toMatch(/\d\.\d/);
  });

  it('carries the bar and the full sentence in the tooltip', () => {
    const v = view({ ...ALL, contract: contract() });
    expect(v.progress).toBeCloseTo(12.6 / 52, 5);
    for (const part of [
      'Farm Halt',
      'Szilpatak Townhouse',
      '12 of 52',
      'about 2 days',
      '$1,136',
      'MAV 490 No. 1',
    ])
      expect(v.detail, part).toContain(part);
  });

  it('says how to send a train only when none holds the contract', () => {
    const none = view({ ...ALL, contract: contract({ train: null }) });
    expect(none.text).toContain('F');
    expect(none.text).toContain('Dispatch');
    expect(none.detail).toContain('Dispatch');
    const on = view({ ...ALL, contract: contract() });
    expect(on.text).not.toContain('Dispatch');
    expect(on.text).not.toContain('No train');
    // once goods have come in it is under way, not waiting on its current stop
    const going = view({ ...ALL, contract: contract({ delivered: 6 }) });
    expect(going.detail).toContain('MAV 490 No. 1');
    expect(going.detail).not.toContain('current stop');
  });

  it('leaves the next-age handover to the age part while it runs, and gives it back when the contract is gone', () => {
    const over = { tip: null, nextAge: { name: 'Steam Age', percent: 40 } };
    expect(view({ ...ALL, contract: contract() }, over).text).toContain('Contract');
    expect(view({ ...ALL, contract: null }, over).text).toContain('Steam Age');
    expect(view({ ...ALL, contract: null }, over).progress).toBeUndefined();
  });

  it('never claims more delivered than needed, nor a negative time, and the bar stays in 0..1', () => {
    const v = view({ ...ALL, contract: contract({ delivered: 90, daysLeft: -1 }) });
    expect(v.progress).toBe(1);
    expect(v.text).not.toMatch(/-\d/);
  });
});

describe('the first train starts the clock', () => {
  const base = { armed: true, trains: 1, playing: true, held: false, speed: 0, heldSpeed: 0 };
  it('sets 1x on a stopped clock', () => {
    expect(firstTrainClock(base)).toMatchObject({ armed: false, speed: 1, note: true });
  });
  it('sets the speed a held screen gives back, so closing the Depot keeps it running', () => {
    const r = firstTrainClock({ ...base, held: true });
    expect(r).toMatchObject({ armed: false, speed: 0, heldSpeed: 1, note: true });
  });
  it('leaves a clock the player started, a game not in play, and no train alone', () => {
    expect(firstTrainClock({ ...base, speed: 2 }).note).toBe(false);
    expect(firstTrainClock({ ...base, held: true, heldSpeed: 3 })).toMatchObject({
      heldSpeed: 3,
      note: false,
    });
    expect(firstTrainClock({ ...base, playing: false }).speed).toBe(0);
    expect(firstTrainClock({ ...base, trains: 0 }).armed).toBe(true);
  });
});

describe('events wait for the first contract', () => {
  const base = { hold: 1, maxDays: 20, days: 5, contractsDone: 0 };
  it('holds before the first contract, then lets go', () => {
    expect(holdsEvents(base)).toBe(true);
    expect(holdsEvents({ ...base, contractsDone: 1 })).toBe(false);
  });
  it('lets go on the last day, and when the rule is off', () => {
    expect(holdsEvents({ ...base, days: 20 })).toBe(false);
    expect(holdsEvents({ ...base, hold: 0 })).toBe(false);
  });
});

describe('the first purchase after the first contract', () => {
  const all: Partial<GoalState> = {
    trackLaid: true,
    harvester: true,
    trainSent: true,
    earned: 1,
    contractPossible: true,
    contractTaken: true,
  };
  it('speaks before the advisor tip and the next age, once the six steps are done', () => {
    const over = { grow: 'Buy land', tip: 'Some tip', nextAge: { name: 'Steam Age', percent: 40 } };
    expect(view(all, over).text).toBe('Buy land');
    expect(view(all, { ...over, grow: null }).text).toBe('Some tip');
  });
  it('gives way to an offer that waits: the offer outranks the grow hint', () => {
    const over = { grow: 'Buy land', tip: 'Some tip', nextAge: { name: 'Steam Age', percent: 40 } };
    const waiting = view({ ...all, offers: 1 }, over);
    expect(waiting.text).toBe(STR.goal.contractOffer('C', 'Contracts'));
    expect(view({ ...all, offers: 0 }, over).text).toBe('Buy land');
  });
  it('does not replace a step that is still to do', () => {
    const early = { ...all, contractTaken: false, offers: 1 };
    expect(view(early, { grow: 'Buy land', tip: null, nextAge: null }).current).toBe('contract');
    expect(view(early, { grow: 'Buy land', tip: null, nextAge: null }).text).not.toBe('Buy land');
  });
});

describe('the next age stays on the line while a contract runs', () => {
  const done: Partial<GoalState> = {
    trackLaid: true,
    harvester: true,
    trainSent: true,
    earned: 48,
    contractPossible: true,
    contractTaken: true,
  };
  const contract = {
    amount: 52,
    delivered: 12,
    cargo: 'wheat',
    from: 'Farm Halt',
    to: 'Town',
    payout: '$1,136',
    daysLeft: 2.4,
    train: 'T1',
  };
  const need = 'Diesel Age: 40 / 100 residents. Build Houses.';
  const over: GoalHandover = { tip: null, nextAge: { name: 'Diesel Age', percent: 40, need } };

  it('keeps the contract sentence and adds the age part beside it', () => {
    const v = view({ ...done, contract }, over);
    expect(v.text).toContain('12 / 52');
    expect(v.progress).toBeDefined();
    expect(v.age).toBe(need);
    // the contract line itself is not longer for it
    expect(v.text).not.toContain('Diesel');
  });

  it('keeps the next thing to do under the contract: land before a tip, and no age said twice', () => {
    expect(view({ ...done, contract }, { ...over, tip: 'Do this' }).next).toBe('Do this');
    expect(view({ ...done, contract }, { ...over, tip: 'Do this', grow: 'Buy land' }).next).toBe(
      'Buy land',
    );
    expect(view({ ...done, contract }, over).next).toBeUndefined();
    // with no contract it is the sentence itself
    expect(view(done, { ...over, tip: 'Do this' }).next).toBeUndefined();
  });

  it('has the town step beside a contract, a tip or nothing, and not before the first steps', () => {
    const town = { text: 'Town: a House' };
    expect(view({ ...done, contract }, { ...over, town }).town).toEqual(town);
    expect(view(done, { ...over, tip: 'Do this', town }).town).toEqual(town);
    expect(view(done, { ...over, town }).town).toEqual(town);
    expect(view({ trackLaid: true }, { ...over, town }).town).toBeUndefined();
  });

  it('is still there with no contract, under the advisor tip or the land purchase', () => {
    expect(view(done, { ...over, tip: 'Do this' })).toMatchObject({ text: 'Do this', age: need });
    expect(view(done, { ...over, grow: 'Buy land' })).toMatchObject({
      text: 'Buy land',
      age: need,
    });
  });

  it('is the sentence itself when nothing else is to say, not said twice', () => {
    const v = view(done, over);
    expect(v.text).toBe(need);
    expect(v.age).toBeUndefined();
  });

  it('stays out of the way of the first steps', () => {
    expect(view({}, over).age).toBeUndefined();
    expect(view({ trackLaid: true }, over).age).toBeUndefined();
  });

  it('falls back to the percentage when the game has no requirement to name', () => {
    const v = view(done, { tip: null, nextAge: { name: 'Diesel Age', percent: 40 } });
    expect(v.text).toBe(STR.goal.nextAge('Diesel Age', 40));
  });

  it('has nothing to add at the last age', () => {
    expect(view({ ...done, contract }, NONE).age).toBeUndefined();
  });
});

describe('the control the goal line lights', () => {
  const at = (over: Partial<typeof FRESH>) => {
    const s = { ...FRESH, ...over };
    const done = stepsDone(s);
    return goalPoint(s, GOAL_STEPS.find((id) => !done.includes(id)) ?? null);
  };

  it('is the one the sentence names, step by step', () => {
    expect(at({})).toBe('track');
    expect(at({ trackLaid: true })).toBe('works');
  });

  it('is none while the player can only wait', () => {
    expect(goalPoint({ ...FRESH, delivered: false, offers: 0 }, 'sell')).toBeNull();
    expect(goalPoint({ ...FRESH, offers: 0 }, 'contract')).toBeNull();
    expect(goalPoint({ ...FRESH, offers: 1 }, 'contract')).toBe('contracts');
  });
});
