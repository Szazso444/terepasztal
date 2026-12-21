import { describe, it, expect, beforeEach, vi } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import { TrackGraph } from '../world/track';
import { Rng } from '../engine/rng';
import { STR } from '../strings';
import { SEEDS, forAll } from '../testing/property';
import agesJson from '../data/ages.json';
import {
  AGE_DEFS,
  AGE_COUNT,
  GOAL_KINDS,
  LAST_AGE,
  RAIL_AGES,
  ageDef,
  ageProblems,
  SHOWN_AGES,
  ageStatus,
  goalsMet,
  isHiddenAge,
  LAST_SHOWN_AGE,
  levelAge,
  nextAge,
  railAge,
  shownAge,
  unlockAge,
  type AgeSnapshot,
} from './ages';
import { Economy } from './economy';
import { levelCap, ageOfLevel } from './levels';
import { ageSnapshot } from './step';
import { Builder } from './build';
import { resetStationIds } from './stations';
import { rules, DEFAULT_RULES } from './rules';
import { ContractBoard, type Contract } from './contracts';
import { storeWith } from '../testing/storeFixtures';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  resetStationIds(1);
});

/** Every goal of the first three ages met, none of the new ones. */
const AT_ELECTRIC: AgeSnapshot = {
  depots: 3,
  population: 150,
  earned: 100000,
  substations: 0,
  wires: 0,
  chunks: 1,
};

/**
 * What a player does about the goals: a check, then each age that is ready entered, one at a time,
 * the game checking again at once after an age begins.
 */
function play(e: Economy, s: AgeSnapshot) {
  do e.checkAge(s);
  while (e.enterNextAge());
}

/** An economy that has just entered the Electric Age, with the age-up hook recorded. */
function electric() {
  const e = new Economy();
  e.setAge(2);
  const entered: number[] = [];
  e.onAgeUp = (t) => entered.push(t);
  return { e, entered };
}

describe('the ages', () => {
  it('has six ages in order', () => {
    expect(AGE_DEFS.map((a) => a.id)).toEqual([
      'steam',
      'diesel',
      'electric',
      'nuclear',
      'magnetic',
      'hyper',
    ]);
    expect(AGE_COUNT).toBe(6);
    expect(LAST_AGE).toBe(5);
    for (const [i, a] of AGE_DEFS.entries()) {
      const name = STR.ages.name[a.id];
      expect(name, a.id).toBeTruthy();
      // the messages that name an age by its number find the same name
      expect(STR.build.tierLocked(i)).toContain(name);
    }
    // an index past either end is the nearest age
    expect(ageDef(99).id).toBe('hyper');
    expect(ageDef(-1).id).toBe('steam');
  });

  it('walks through the shown ages as their goals are met and the player enters them', () => {
    const { e, entered } = electric();
    play(e, AT_ELECTRIC);
    expect(e.tier).toBe(2);

    // Nuclear is hidden: its battery goal opens nothing, Magnetic follows Electric at its own goal
    play(e, { ...AT_ELECTRIC, substations: 1 });
    expect(e.tier).toBe(2);
    play(e, { ...AT_ELECTRIC, substations: 1, earned: 149999 });
    expect(e.tier).toBe(2);
    play(e, { ...AT_ELECTRIC, earned: 150000 });
    expect(e.tier).toBe(4);

    // Hyper is hidden too: its goal is never asked, and the last shown age has nowhere further to go
    play(e, {
      depots: 1e9,
      population: 1e9,
      earned: 1e12,
      substations: 1e9,
      wires: 1e9,
      chunks: 1e9,
    });
    expect(e.tier).toBe(4);
    expect(e.ageReady).toBe(false);
    expect(entered).toEqual([4]);
  });

  it('enters no hidden age, whatever the numbers, from any age', () => {
    const everything: AgeSnapshot = {
      depots: 1e9,
      population: 1e9,
      earned: 1e12,
      substations: 1e9,
      wires: 1e9,
      chunks: 1e9,
    };
    const e = new Economy();
    const entered: number[] = [];
    e.onAgeUp = (t) => entered.push(t);
    play(e, everything);
    expect(entered).toEqual([...SHOWN_AGES].slice(1));
    for (const t of entered) expect(isHiddenAge(t), String(t)).toBe(false);
  });

  it('keeps the age a save was made in, the new ones too', () => {
    const { e } = electric();
    e.setAge(LAST_AGE);
    const back = new Economy();
    back.load(JSON.parse(JSON.stringify(e.toJSON())));
    expect(back.tier).toBe(LAST_AGE);
  });
});

/** A new game's numbers: one depot, nobody housed, nothing earned, the start chunk. */
const NEW_GAME: AgeSnapshot = {
  depots: 1,
  population: 0,
  earned: 0,
  substations: 0,
  wires: 0,
  chunks: 1,
};

/** The age a Steam-age economy reaches on one check of a new game's numbers changed by `s`. */
function ageAfter(s: Partial<AgeSnapshot>) {
  const e = new Economy();
  play(e, { ...NEW_GAME, ...s });
  return e.tier;
}

/** Depot counts around anything a goal could ever have asked of them, and a thousand. */
const DEPOT_COUNTS = [0, 1, 2, 3, 1e3];

describe('the diesel goal', () => {
  it('opens the Diesel age at 100 residents or seventeen owned chunks, with a single depot', () => {
    expect(ageAfter({ depots: 1, population: 100 }), '100 residents').toBe(1);
    expect(ageAfter({ depots: 1, chunks: 17 }), '17 chunks').toBe(1);
    expect(ageAfter({ depots: 1, population: 100, chunks: 17 }), 'both alternatives').toBe(1);
  });

  it('keeps the Steam age in a new game, and short of both alternatives however many depots', () => {
    expect(ageAfter({}), 'a new game').toBe(0);
    for (const depots of DEPOT_COUNTS)
      expect(ageAfter({ depots, population: 99, chunks: 16 }), `${depots} depots, short`).toBe(0);
  });

  it('opens exactly on 100 residents or seventeen chunks, whatever the depots, around every threshold', () => {
    for (const depots of DEPOT_COUNTS)
      for (const population of [0, 99, 100, 199])
        for (const chunks of [1, 9, 16, 17, 18]) {
          const opens = population >= 100 || chunks >= 17;
          expect(
            ageAfter({ depots, population, chunks }),
            `${depots} depots, ${population} residents, ${chunks} chunks`,
          ).toBe(opens ? 1 : 0);
        }
  });

  it('shows only the two alternatives, in one group, with their progress on the age card', () => {
    const card = (depots: number) =>
      ageStatus(0, { ...NEW_GAME, depots, population: 40, chunks: 17 })[1].goals;
    const goals = card(1);
    const group = goals[0].anyOf;
    expect(group).toBeTypeOf('number');
    expect(goals).toEqual([
      { kind: 'population', target: 100, current: 40, done: false, anyOf: group },
      { kind: 'chunks', target: 17, current: 17, done: true, anyOf: group },
    ]);
    for (const g of goals) expect(STR.ages.goal[g.kind], g.kind).toBeTruthy();
    // the depots change nothing the card shows
    for (const depots of DEPOT_COUNTS) expect(card(depots), `${depots} depots`).toEqual(goals);
  });

  it('leaves a save past the Diesel age where it is, and makes the next age of a Steam save ready on its next check', () => {
    for (let tier = 1; tier <= LAST_AGE; tier++) {
      const e = new Economy();
      e.setAge(tier);
      const back = new Economy();
      back.load(JSON.parse(JSON.stringify(e.toJSON())));
      play(back, NEW_GAME);
      expect(back.tier, `a save in age ${tier}`).toBe(tier);
    }
    const steam = new Economy();
    steam.load(JSON.parse(JSON.stringify(new Economy().toJSON())));
    expect(steam.tier).toBe(0);
    steam.checkAge({ ...NEW_GAME, depots: 1, chunks: 17 });
    expect(steam.ageReady).toBe(true);
    expect(steam.tier).toBe(0);
  });
});

describe('the age card and the age check', () => {
  it('agree: an age opens exactly when each goal of its own and one alternative of each group is done', () => {
    forAll(
      (rng): AgeSnapshot => ({
        depots: rng.int(0, 4),
        population: rng.pick([0, 99, 100, 999, 1000, 5000]),
        earned: rng.pick([0, 99999, 100000, 150000, 500000]),
        substations: rng.int(0, 2),
        wires: rng.int(0, 50),
        chunks: rng.int(1, 16),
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
          const met = own && [...groups.values()].every(Boolean);
          expect(goalsMet(a.index, s), a.id).toBe(met);
        }
      },
    );
  });
});

describe('the ages table', () => {
  it('is well formed, and every goal kind has a label', () => {
    expect(ageProblems(agesJson)).toEqual([]);
    expect(ageProblems(AGE_DEFS)).toEqual([]);
    for (const k of GOAL_KINDS) expect(STR.ages.goal[k], k).toBeTruthy();
  });

  it('reports a goal no snapshot can measure and a group that can never be met', () => {
    const steam = { id: 'steam', goals: [] };
    const bad = (goals: unknown[]) => ageProblems([steam, { id: 'diesel', goals }]);
    expect(bad([{ kind: 'depots', target: 2 }])).toEqual([]);
    expect(bad([{ anyOf: [{ kind: 'chunks', target: 9 }] }])).toEqual([]);
    expect(bad([{ kind: 'trains', target: 2 }])).toHaveLength(1);
    expect(bad([{ kind: 'depots', target: -1 }])).toHaveLength(1);
    expect(bad([{ kind: 'depots' }])).toHaveLength(1);
    expect(bad([{ anyOf: [] }])).toHaveLength(1);
    expect(bad([{ anyOf: {} }])).toHaveLength(1);
    expect(bad([{ anyOf: [{ anyOf: [{ kind: 'depots', target: 2 }] }] }])).toHaveLength(2);
    expect(
      bad([
        {
          anyOf: [
            { kind: 'depots', target: 2 },
            { kind: 'chunk', target: 9 },
          ],
        },
      ]),
    ).toEqual(['age diesel goal 0 anyOf 1: unknown kind "chunk"']);
    expect(ageProblems({})).toHaveLength(1);
    expect(ageProblems([{ goals: [] }, { id: 'x' }])).toHaveLength(2);
  });
});

/** Three producers and two towns along one line: several cargo routes to draw offers from. */
function world() {
  const map = emptyMap(4242, 96, 96, Terrain.Grass),
    track = new TrackGraph(96, 96);
  const builder = new Builder(
    map,
    new RegionState(map),
    track,
    new Economy(),
    storeWith({}).stores,
  );
  builder.free = true;
  for (let x = 2; x < 90; x++) track.place(x, 30, 'straight', 1);
  for (const [x, id] of [
    [10, 'farm'],
    [20, 'lumber'],
    [30, 'quarry'],
    [50, 'town'],
    [80, 'town'],
  ] as const)
    expect(builder.placeStation(x, 31, id)).not.toBeNull();
  return builder;
}

/** `n` forced offers from a board with its own seed, in the given age. */
function offers(builder: Builder, seed: number, age: number, n = 8): Contract[] {
  const economy = new Economy();
  economy.tier = age;
  const board = new ContractBoard(new Rng(seed), builder, economy);
  return Array.from({ length: n }, () => board.generate(1000, true)!);
}

describe('the age trains, contracts and land see', () => {
  it('stops at the electric age', () => {
    expect([0, 1, 2, 3, 4, 5].map(railAge)).toEqual([0, 1, 2, 2, 2, 2]);
    expect(ageDef(RAIL_AGES - 1).id).toBe('electric');
    for (let t = 0; t <= LAST_AGE; t++) expect(railAge(t)).toBeLessThan(RAIL_AGES);
  });

  it('offers the same contracts in every age after electric as in electric', () => {
    const builder = world();
    for (const seed of SEEDS.slice(0, 20)) {
      const atElectric = offers(builder, seed, 2);
      expect(atElectric.every((c) => c && c.amount > 0 && c.payout > 0)).toBe(true);
      for (let age = 3; age <= LAST_AGE; age++)
        expect(offers(builder, seed, age), `seed ${seed}, age ${age}`).toEqual(atElectric);
    }
  });

  it('still asks more of the electric age than of the diesel age', () => {
    // the comparison above means something only while the age does change the offers
    const builder = world();
    const diesel = offers(builder, SEEDS[0], 1);
    const electricOffers = offers(builder, SEEDS[0], 2);
    expect(electricOffers).not.toEqual(diesel);
  });
});

describe('an age the player enters', () => {
  /** A Steam-age economy whose first check has found the world as it stood. */
  function looked() {
    const e = new Economy();
    e.checkAge(NEW_GAME);
    const ready: number[] = [];
    const entered: number[] = [];
    e.onAgeReady = (t) => ready.push(t);
    e.onAgeUp = (t) => entered.push(t);
    return { e, ready, entered };
  }
  const DIESEL = { ...NEW_GAME, depots: 1, chunks: 17 };

  it('does not begin by itself: the check only says it is ready, once', () => {
    const { e, ready, entered } = looked();
    expect(e.ageReady).toBe(false);
    e.checkAge(DIESEL);
    expect(e.ageReady).toBe(true);
    expect(e.tier).toBe(0);
    expect(ready).toEqual([1]);
    // every later check leaves it waiting and tells nobody again
    e.checkAge(DIESEL);
    e.checkAge(NEW_GAME);
    expect(e.ageReady).toBe(true);
    expect(e.tier).toBe(0);
    expect(ready).toEqual([1]);
    expect(entered).toEqual([]);
  });

  it('begins when the player enters it, and asks for nothing more of the goals', () => {
    const { e, ready, entered } = looked();
    e.checkAge(DIESEL);
    expect(e.enterNextAge()).toBe(true);
    expect(e.tier).toBe(1);
    expect(e.ageReady).toBe(false);
    expect(entered).toEqual([1]);
    // no age is ready now: entering again changes nothing
    expect(e.enterNextAge()).toBe(false);
    expect(e.tier).toBe(1);
    expect(entered).toEqual([1]);
    expect(ready).toEqual([1]);
  });

  it('refuses to enter an age that is not ready, changing nothing', () => {
    const { e, entered } = looked();
    expect(e.enterNextAge()).toBe(false);
    e.checkAge({ ...NEW_GAME, population: 99, chunks: 16 });
    expect(e.enterNextAge()).toBe(false);
    expect(e.tier).toBe(0);
    expect(entered).toEqual([]);
  });

  it('keeps the next age waiting until the one before it is entered, one at a time', () => {
    const { e, ready, entered } = looked();
    const everything = { ...AT_ELECTRIC, substations: 1, earned: 500000, chunks: 17 };
    e.checkAge(everything);
    expect(ready).toEqual([1]);
    expect(e.enterNextAge()).toBe(true);
    // the game checks again as soon as an age begins: the next one says it is ready, only now
    e.checkAge(everything);
    expect(ready).toEqual([1, 2]);
    expect(e.tier).toBe(1);
    expect(e.enterNextAge()).toBe(true);
    expect(e.tier).toBe(2);
    expect(entered).toEqual([1, 2]);
  });

  it('is found again after a load, from the goals, and says nothing about it', () => {
    const { e } = looked();
    e.checkAge(DIESEL);
    expect(e.toJSON()).not.toHaveProperty('ageReady');
    const back = new Economy();
    const ready: number[] = [];
    back.onAgeReady = (t) => ready.push(t);
    back.load(JSON.parse(JSON.stringify(e.toJSON())));
    expect(back.ageReady).toBe(false);
    back.checkAge(DIESEL);
    expect(back.ageReady).toBe(true);
    expect(back.tier).toBe(0);
    expect(ready, 'the first check after a load only finds it').toEqual([]);
    // a load that finds the goals not met has no age waiting
    const short = new Economy();
    short.load(JSON.parse(JSON.stringify(e.toJSON())));
    short.checkAge(NEW_GAME);
    expect(short.ageReady).toBe(false);
  });

  it('no longer waits once the age was entered another way (Next age in the debug panel)', () => {
    const { e } = looked();
    e.checkAge(DIESEL);
    e.setAge(1);
    expect(e.ageReady).toBe(false);
    e.checkAge(DIESEL);
    expect(e.ageReady).toBe(false);
  });

  it('stops at the last age: nothing is ready past it', () => {
    const e = new Economy();
    e.setAge(LAST_AGE);
    e.checkAge({
      depots: 1e9,
      population: 1e9,
      earned: 1e12,
      substations: 1e9,
      wires: 1e9,
      chunks: 1e9,
    });
    expect(e.ageReady).toBe(false);
    expect(e.enterNextAge()).toBe(false);
  });

  it('shows the age that is ready on the age card', () => {
    const cards = (ready: boolean) => ageStatus(0, DIESEL, ready).map((a) => !!a.ready);
    expect(cards(true)).toEqual([false, true, false, false, false, false]);
    expect(cards(false)).toEqual([false, false, false, false, false, false]);
    // the next age after Electric is Magnetic: Nuclear is hidden
    expect(ageStatus(2, DIESEL, true).findIndex((a) => a.ready)).toBe(4);
  });
});

describe("the progress an age shows is the player's own", () => {
  const start = 9;
  /** A game that started on `start` chunks and bought `bought` more, the rest as a new game has it. */
  const game = (bought: number, over: Partial<AgeSnapshot> = {}): AgeSnapshot => ({
    ...NEW_GAME,
    chunks: start + bought,
    start: { chunks: start },
    ...over,
  });

  it('shows no progress on any goal of any age in a fresh game', () => {
    for (const a of ageStatus(0, game(0)))
      for (const g of a.goals) expect(g.current, `${a.id} ${g.kind}`).toBe(0);
  });

  it('measures the chunk goal in chunks bought: the target less the start land', () => {
    const goal = (s: AgeSnapshot) => ageStatus(0, s)[1].goals.find((g) => g.kind === 'chunks')!;
    expect(goal(game(0))).toMatchObject({ current: 0, target: 17 - start, done: false });
    expect(goal(game(3))).toMatchObject({ current: 3, done: false });
    expect(goal(game(17 - start))).toMatchObject({ current: 17 - start, done: true });
  });

  it('meets the goal at exactly the state it was met in before: 17 owned chunks, however they came', () => {
    for (let owned = 1; owned <= 30; owned++) {
      const before: AgeSnapshot = { ...NEW_GAME, population: 0, chunks: owned };
      const shown = game(owned - start, { population: 0 });
      expect(goalsMet(1, shown), `${owned} owned`).toBe(goalsMet(1, before));
      expect(goalsMet(1, shown), `${owned} owned`).toBe(owned >= 17);
      const g = ageStatus(0, shown)[1].goals.find((x) => x.kind === 'chunks')!;
      expect(g.done, `${owned} owned`).toBe(owned >= 17);
      // never negative, never beyond what the player did
      expect(g.current).toBe(Math.max(0, owned - start));
    }
  });

  it('shows an old save that owns fewer chunks than the start land as no progress', () => {
    const g = ageStatus(0, game(-4))[1].goals.find((x) => x.kind === 'chunks')!;
    expect(g.current).toBe(0);
    expect(g.done).toBe(false);
  });

  it('is what the live snapshot reports for a real start land', () => {
    const regions = new RegionState(emptyMap(4242, 96, 96, Terrain.Grass), 1);
    const s = ageSnapshot({
      builder: { depotsOf: () => [] },
      houses: { residentsTotal: () => 0 },
      economy: { earned: 0 },
      catenary: { entries: () => [], substations: [] },
      regions,
    } as unknown as Parameters<typeof ageSnapshot>[0]);
    expect(s.start?.chunks).toBe(regions.startCount);
    for (const a of ageStatus(0, s)) for (const g of a.goals) expect(g.current).toBe(0);
  });
});

describe('hidden ages', () => {
  const hidden = AGE_DEFS.flatMap((a, i) => (a.hidden ? [i] : []));

  it('are the ones the data flags, and the first age is never one of them', () => {
    expect(hidden.map((i) => AGE_DEFS[i].id)).toEqual(['nuclear', 'hyper']);
    expect(SHOWN_AGES.map((i) => AGE_DEFS[i].id)).toEqual([
      'steam',
      'diesel',
      'electric',
      'magnetic',
    ]);
    expect(isHiddenAge(0)).toBe(false);
    expect(ageProblems([{ id: 'a', hidden: true, goals: [] }])).toContain(
      'age a: the first age cannot be hidden',
    );
    expect(
      ageProblems([
        { id: 'a', goals: [] },
        { id: 'b', hidden: 1, goals: [] },
      ]),
    ).toContain('age b: hidden must be true or false');
  });

  it('are never the next age, from any tier, and the player is never shown in one', () => {
    for (let tier = 0; tier <= LAST_AGE; tier++) {
      const next = nextAge(tier);
      if (next !== null) {
        expect(next, `after ${tier}`).toBeGreaterThan(tier);
        expect(isHiddenAge(next), `after ${tier}`).toBe(false);
      }
      expect(isHiddenAge(shownAge(tier)), `in ${tier}`).toBe(false);
      expect(shownAge(tier)).toBeLessThanOrEqual(tier);
      const cards = ageStatus(tier, NEW_GAME, true);
      expect(cards.filter((a) => a.current).map((a) => a.index)).toEqual([shownAge(tier)]);
      expect(cards.filter((a) => a.ready).map((a) => a.index)).toEqual(next === null ? [] : [next]);
      for (const a of cards.filter((c) => c.hidden)) expect(a.current || a.ready, a.id).toBeFalsy();
    }
  });

  it('open their building levels with the shown age that follows them, so no level is lost', () => {
    for (const h of hidden) {
      const home = unlockAge(h);
      expect(isHiddenAge(home), AGE_DEFS[h].id).toBe(false);
      expect(home).toBeGreaterThanOrEqual(Math.min(h, LAST_SHOWN_AGE));
      // entering the home age gives every level the hidden age would have
      expect(levelAge(home)).toBeGreaterThanOrEqual(h);
    }
    // the last shown age reaches the level of the very last age, for a building of any first age
    for (let first = 0; first <= RAIL_AGES - 1; first++)
      expect(levelCap(first, LAST_SHOWN_AGE), `first age ${first}`).toBe(levelCap(first, LAST_AGE));
    // and every level a building can reach opens in a shown age
    for (let first = 0; first <= RAIL_AGES - 1; first++)
      for (let level = 2; level <= levelCap(first, LAST_AGE); level++)
        expect(isHiddenAge(ageOfLevel(first, level)), `first ${first} level ${level}`).toBe(false);
    // levels never drop as the tier rises
    for (let first = 0; first < AGE_COUNT; first++)
      for (let t = 1; t <= LAST_AGE; t++)
        expect(levelCap(first, t)).toBeGreaterThanOrEqual(levelCap(first, t - 1));
  });

  it('leave a save that already stands in one where it is, shown as the age before it', () => {
    for (const h of hidden) {
      const e = new Economy();
      e.load(JSON.parse(JSON.stringify({ ...new Economy().toJSON(), tier: h })));
      expect(e.tier).toBe(h);
      // it keeps the level it had and looks for the next shown age
      expect(levelAge(e.tier)).toBe(h);
      const next = nextAge(h);
      e.checkAge({ ...NEW_GAME, earned: 1e12 });
      expect(e.ageReady).toBe(next !== null);
      expect(e.enterNextAge()).toBe(next !== null);
      if (next !== null) expect(e.tier).toBe(next);
    }
  });
});

describe('no shown age hangs on money alone', () => {
  it('gives every earned-money gate an alternative that is not money', () => {
    // `earned` counts money made, and one rare contract can pay most of it: a gate on it alone
    // would be a lottery, so each shown age that has one lists a second road in the same group
    for (const def of AGE_DEFS) {
      if (def.hidden) continue;
      for (const entry of def.goals) {
        const goals = 'anyOf' in entry ? entry.anyOf : [entry];
        if (!goals.some((g) => g.kind === 'earned')) continue;
        expect(
          goals.some((g) => g.kind === 'population' || g.kind === 'chunks'),
          `${def.id}: an earned gate with no other road`,
        ).toBe(true);
      }
    }
  });

  it('keeps each alternative road further along in the later ages', () => {
    const target = (id: string, kind: string) => {
      const def = AGE_DEFS.find((d) => d.id === id)!;
      for (const e of def.goals)
        for (const g of 'anyOf' in e ? e.anyOf : [e]) if (g.kind === kind) return g.target;
      return undefined;
    };
    for (const kind of ['population', 'chunks']) {
      const seq = ['diesel', 'electric', 'magnetic'].map((id) => target(id, kind));
      expect(
        seq.every((t) => t !== undefined),
        `${kind} on every age`,
      ).toBe(true);
      expect(seq[1]!, kind).toBeGreaterThan(seq[0]!);
      expect(seq[2]!, kind).toBeGreaterThan(seq[1]!);
    }
  });
});

describe('the Electric and Magnetic gates have three roads', () => {
  it('opens each on money, residents or land, any one alone, and on none of them just short', () => {
    // Electric: $100,000 earned, 200 residents, or 19 chunks
    expect(ageAfter({ population: 100, earned: 100000 }), 'Electric on money').toBe(2);
    expect(ageAfter({ population: 200 }), 'Electric on residents').toBe(2);
    expect(ageAfter({ chunks: 19 }), 'Electric on land').toBe(2);
    expect(ageAfter({ population: 199, chunks: 18, earned: 99999 }), 'Electric just short').toBe(1);
    // Magnetic follows (Nuclear between them is hidden): $150,000, 300 residents, or 23 chunks
    expect(ageAfter({ population: 100, earned: 150000 }), 'Magnetic on money').toBe(4);
    expect(ageAfter({ population: 300 }), 'Magnetic on residents').toBe(4);
    expect(ageAfter({ chunks: 23 }), 'Magnetic on land').toBe(4);
    expect(ageAfter({ population: 299, chunks: 22, earned: 100000 }), 'Magnetic just short').toBe(
      2,
    );
  });
});
