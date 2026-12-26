// The goal machinery ages.json makes no use of today (`anyOf` groups, `chunks`, `earned` and the
// other plain counts), on a table of this file's own. The numbers here are the test's.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { forAll } from '../testing/property';
import { AGE_DEFS, ageProblems, ageStatus, goalsMet, goalsOf, type AgeSnapshot } from './ages';
import { Economy } from './economy';
import { rules, DEFAULT_RULES } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
vi.mock('../data/ages.json', () => {
  const any = (...goals: [string, number][]) => ({
    anyOf: goals.map(([kind, target]) => ({ kind, target })),
  });
  return {
    default: [
      { id: 'steam', goals: [] },
      { id: 'diesel', goals: [any(['population', 100], ['chunks', 17])] },
      { id: 'electric', goals: [any(['earned', 1000], ['population', 200], ['chunks', 19])] },
      {
        id: 'nuclear',
        hidden: true,
        goals: [any(['earned', 1500], ['population', 300], ['chunks', 23])],
      },
      // never asked: a shown age behind a hidden one asks for the hidden one's goals
      { id: 'magnetic', goals: [{ kind: 'substations', target: 1 }] },
      { id: 'hyper', hidden: true, goals: [{ kind: 'earned', target: 5000 }] },
    ],
  };
});

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const NEW_GAME: AgeSnapshot = {
  depots: 1,
  population: 0,
  earned: 0,
  substations: 0,
  wires: 0,
  chunks: 1,
};

/** The age a Steam-age economy reaches, entering all it can, on a new game's numbers changed by `s`. */
function ageAfter(s: Partial<AgeSnapshot>) {
  const e = new Economy();
  do e.checkAge({ ...NEW_GAME, ...s });
  while (e.enterNextAge());
  return e.tier;
}

describe("the test's own table", () => {
  it('is well formed', () => {
    expect(ageProblems(AGE_DEFS)).toEqual([]);
  });
});

describe('alternatives', () => {
  it('open an age on any one alone, and on none of them just short', () => {
    expect(ageAfter({ population: 100 })).toBe(1);
    expect(ageAfter({ chunks: 17 })).toBe(1);
    expect(ageAfter({ population: 99, chunks: 16 })).toBe(0);
    expect(ageAfter({ population: 100, earned: 1000 }), 'on money').toBe(2);
    expect(ageAfter({ population: 200 }), 'on residents').toBe(2);
    expect(ageAfter({ chunks: 19 }), 'on land').toBe(2);
    expect(ageAfter({ population: 199, chunks: 18, earned: 999 })).toBe(1);
  });

  it('are those of the hidden age before, for the shown age behind it', () => {
    expect(goalsOf(4)).toEqual(AGE_DEFS[3].goals);
    expect(ageAfter({ population: 300 })).toBe(4);
    expect(ageAfter({ population: 100, earned: 1500 })).toBe(4);
    expect(ageAfter({ chunks: 23 })).toBe(4);
    expect(ageAfter({ population: 200, chunks: 22, substations: 1 }), 'own goal unasked').toBe(2);
  });

  it('are flat on the age card, in one group, with their progress', () => {
    const goals = ageStatus(0, { ...NEW_GAME, population: 40, chunks: 17 })[1].goals;
    const group = goals[0].anyOf;
    expect(group).toBeTypeOf('number');
    expect(goals).toEqual([
      { kind: 'population', target: 100, current: 40, done: false, anyOf: group },
      { kind: 'chunks', target: 17, current: 17, done: true, anyOf: group },
    ]);
  });
});

describe('the age card and the age check', () => {
  it('agree: an age opens exactly when each goal of its own and one alternative of each group is done', () => {
    forAll(
      (rng): AgeSnapshot => ({
        depots: rng.int(0, 4),
        population: rng.pick([0, 99, 100, 199, 200, 299, 300]),
        earned: rng.pick([0, 999, 1000, 1500, 5000]),
        substations: rng.int(0, 2),
        wires: rng.int(0, 50),
        chunks: rng.int(1, 25),
      }),
      (s) => {
        for (const a of ageStatus(0, s)) {
          const groups = new Map<number, boolean>();
          let own = true;
          for (const g of a.goals) {
            expect(g.done, `${a.id} ${g.kind}`).toBe(g.current >= g.target);
            if (g.anyOf === undefined) own &&= g.done;
            else groups.set(g.anyOf, (groups.get(g.anyOf) ?? false) || g.done);
          }
          expect(goalsMet(a.index, s), a.id).toBe(own && [...groups.values()].every(Boolean));
        }
      },
    );
  });
});

describe('the chunk goal is the chunks bought', () => {
  const start = 9;
  const game = (bought: number): AgeSnapshot => ({
    ...NEW_GAME,
    chunks: start + bought,
    start: { chunks: start },
  });
  const chunkGoal = (s: AgeSnapshot) => ageStatus(0, s)[1].goals.find((g) => g.kind === 'chunks')!;

  it('shows the target less the start land', () => {
    expect(chunkGoal(game(0))).toMatchObject({ current: 0, target: 17 - start, done: false });
    expect(chunkGoal(game(3))).toMatchObject({ current: 3, done: false });
    expect(chunkGoal(game(17 - start))).toMatchObject({ current: 17 - start, done: true });
  });

  it('is met on the same owned chunks with a start land or none, however they came', () => {
    for (let owned = 1; owned <= 30; owned++) {
      const shown = game(owned - start);
      expect(goalsMet(1, shown), `${owned} owned`).toBe(
        goalsMet(1, { ...NEW_GAME, chunks: owned }),
      );
      expect(goalsMet(1, shown), `${owned} owned`).toBe(owned >= 17);
      expect(chunkGoal(shown).done, `${owned} owned`).toBe(owned >= 17);
      expect(chunkGoal(shown).current).toBe(Math.max(0, owned - start));
    }
  });

  it('shows an old save that owns fewer chunks than the start land as no progress', () => {
    expect(chunkGoal(game(-4))).toMatchObject({ current: 0, done: false });
  });
});
