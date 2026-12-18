import { describe, expect, it, vi } from 'vitest';
import {
  DONE_NOTE_MS,
  GOAL_STEPS,
  goalView,
  offersSale,
  stepsDone,
  type GoalState,
  type GoalWords,
} from './goalLine';
import { STR } from '../strings';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const WORDS: GoalWords = {
  keys: { track: '1', works: '4', buildings: '2', depot: 'F', market: 'K', contracts: 'C' },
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
    train: null as string | null,
    ...o,
  });

  it('names what, from where to where, how far, how long and what it pays', () => {
    const t = view({ ...ALL, contract: contract() }).text;
    for (const part of [
      '52',
      'wheat',
      'Farm Halt',
      'Szilpatak Townhouse',
      '12 of 52',
      '2.4',
      '$1,136',
    ])
      expect(t, part).toContain(part);
  });

  it('tells a player with no train on it how to send one, and one with a train who has it', () => {
    const none = view({ ...ALL, contract: contract() }).text;
    expect(none).toContain('F');
    expect(none).toContain('Dispatch');
    const on = view({ ...ALL, contract: contract({ train: 'MAV 490 No. 1' }) }).text;
    expect(on).toContain('MAV 490 No. 1');
    expect(on).not.toContain('Dispatch');
    // once goods have come in it is under way, not waiting on its current stop
    const going = view({
      ...ALL,
      contract: contract({ train: 'MAV 490 No. 1', delivered: 6 }),
    }).text;
    expect(going).toContain('MAV 490 No. 1');
    expect(going).not.toContain('current stop');
  });

  it('takes the place of the next-age handover, which comes back when the contract is gone', () => {
    const over = { tip: null, nextAge: { name: 'Steam Age', percent: 40 } };
    expect(view({ ...ALL, contract: contract() }, over).text).toContain('Contract');
    expect(view({ ...ALL, contract: null }, over).text).toContain('Steam Age');
  });

  it('never claims more delivered than needed, and never a negative time', () => {
    const t = view({ ...ALL, contract: contract({ delivered: 52, daysLeft: 0 }) }).text;
    expect(t).toContain('52 of 52');
    expect(t).not.toMatch(/-\d/);
  });
});
