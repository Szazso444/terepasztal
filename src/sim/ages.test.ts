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
  scaleGoal,
  goalsMet,
  goalsOf,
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
import { rules, DEFAULT_RULES, modeRules } from './rules';
import { ContractBoard, type Contract } from './contracts';
import { storeWith } from '../testing/storeFixtures';
import {
  EVERYTHING,
  HOUSE_LEVELS,
  NOTHING,
  servedAt,
  servedGoal,
  serving,
} from '../testing/ageSnapshots';
import { cargoDef } from './cargo';
import { goodsAt } from './needs';
import { isOpen, levelKey, opensIn } from './unlocks';
import { GAME_MODES } from './gameMode';

// the hiding machinery, tried with the Hyper Age hidden
vi.mock('../data/ages.json', async (original) => {
  const real = (await original<{ default: { id: string }[] }>()).default;
  return { default: real.map((a) => (a.id === 'hyper' ? { ...a, hidden: true } : a)) };
});

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  resetStationIds(1);
});

/**
 * What a player does about the goals: a check, then each age that is ready entered, one at a time,
 * the game checking again at once after an age begins.
 */
function play(e: Economy, s: AgeSnapshot) {
  do e.checkAge(s);
  while (e.enterNextAge());
}

/** The shown ages after the first: those the player can enter. */
const ENTERED = SHOWN_AGES.slice(1);
/** An economy in the shown age before `index`. */
function before(index: number) {
  const e = new Economy();
  e.setAge(SHOWN_AGES[SHOWN_AGES.indexOf(index) - 1]);
  return e;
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
    const e = new Economy();
    const entered: number[] = [];
    e.onAgeUp = (t) => entered.push(t);
    for (const [k, index] of ENTERED.entries()) {
      play(e, serving(index, -1));
      expect(e.tier, `one short of age ${index}`).toBe(SHOWN_AGES[k]);
      play(e, serving(index));
      expect(e.tier, `age ${index}`).toBe(index);
    }
    // the last shown age has nowhere further to go: a hidden age's goal is never asked
    play(e, EVERYTHING);
    expect(e.tier).toBe(LAST_SHOWN_AGE);
    expect(e.ageReady).toBe(false);
    expect(entered).toEqual(ENTERED);
  });

  it('enters no hidden age, whatever the numbers, from any age', () => {
    const e = new Economy();
    const entered: number[] = [];
    e.onAgeUp = (t) => entered.push(t);
    play(e, EVERYTHING);
    expect(entered).toEqual(ENTERED);
    for (const t of entered) expect(isHiddenAge(t), String(t)).toBe(false);
  });

  it('keeps the age a save was made in, the new ones too', () => {
    const e = new Economy();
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
  served: servedAt(0, 0),
};

/** Everything but the served residents, as high as it goes. */
const RICH: AgeSnapshot = { ...EVERYTHING, served: servedAt(0, 0) };

describe('the served goal', () => {
  it('keeps the Steam age in a new game', () => {
    const e = new Economy();
    play(e, NEW_GAME);
    expect(e.tier).toBe(0);
    expect(e.ageReady).toBe(false);
  });

  it('opens each shown age exactly on its target, whatever money, land and plain residents say', () => {
    for (const index of ENTERED) {
      const { level, target } = servedGoal(index);
      const opens = (served: number[]) => {
        const e = before(index);
        e.checkAge({ ...RICH, served });
        return e.ageReady;
      };
      expect(opens(servedAt(0, 0)), `age ${index}: nobody served`).toBe(false);
      expect(opens(servedAt(level, target - 1)), `age ${index}: one short`).toBe(false);
      expect(opens(servedAt(level, target)), `age ${index}: on the target`).toBe(true);
      // any number of residents in houses below the level counts for nothing
      const low = servedAt(level - 1, 1e9);
      low[level] = target - 1;
      expect(opens(low), `age ${index}: houses too low`).toBe(false);
      // houses above the level count
      expect(opens(servedAt(HOUSE_LEVELS, target)), `age ${index}: higher houses`).toBe(true);
    }
  });

  it('shows one goal on the age card, with its level and how far the served residents are', () => {
    for (const index of ENTERED) {
      const { level, target } = servedGoal(index);
      const card = (n: number) => ageStatus(0, serving(index, n - target))[index].goals;
      for (const n of [0, 1, target - 1, target, target + 1])
        expect(card(n), `age ${index}, ${n} served`).toEqual([
          { kind: 'served', level, target, current: n, done: n >= target },
        ]);
    }
  });

  it('asks the difficulty multiplier of the target, and never of the level', () => {
    for (const mode of GAME_MODES) {
      const goalMul = modeRules(mode).ageGoalMul;
      for (const index of ENTERED) {
        const { level, target } = servedGoal(index);
        const want = scaleGoal(target, goalMul);
        const at = (n: number) => ({ ...NOTHING, served: servedAt(level, n), goalMul });
        expect(goalsMet(index, at(want - 1)), `${mode} age ${index}`).toBe(false);
        expect(goalsMet(index, at(want)), `${mode} age ${index}`).toBe(true);
        expect(ageStatus(0, at(0))[index].goals[0]).toMatchObject({ level, target: want });
      }
    }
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
    steam.checkAge(serving(ENTERED[0]));
    expect(steam.ageReady).toBe(true);
    expect(steam.tier).toBe(0);
  });
});

describe('what the ages ask for, from age to age', () => {
  const own = AGE_DEFS.slice(1).map((def) => {
    const [g, ...more] = def.goals;
    return { id: def.id, goal: g && !('anyOf' in g) ? g : null, extra: more.length };
  });

  it('asks every age but the first for served residents alone: no money, land or population', () => {
    expect(AGE_DEFS[0].goals).toEqual([]);
    for (const o of own) {
      expect(o.goal?.kind, o.id).toBe('served');
      expect(o.extra, o.id).toBe(0);
    }
  });

  // the count may fall from one age to the next (the short Nuclear Age): the level is what is harder
  it('raises the house level by one from the first on, with someone to serve in every mode', () => {
    for (const [k, o] of own.entries()) expect(o.goal?.level, o.id).toBe(k + 1);
    for (const mode of GAME_MODES)
      for (const o of own)
        expect(
          scaleGoal(o.goal!.target, modeRules(mode).ageGoalMul),
          `${mode} ${o.id}`,
        ).toBeGreaterThan(0);
  });

  it('asks a shown age behind hidden ones for what the first of them asks', () => {
    const flags = AGE_DEFS.map((a) => a.hidden);
    try {
      AGE_DEFS[3].hidden = true;
      let behind = 0;
      for (const [i, def] of AGE_DEFS.entries()) {
        let first = i;
        if (!def.hidden) while (first > 0 && AGE_DEFS[first - 1].hidden) first--;
        if (first !== i) behind++;
        expect(goalsOf(i), def.id).toEqual(AGE_DEFS[first].goals);
      }
      expect(behind, 'shown ages behind hidden ones').toBeGreaterThan(0);
    } finally {
      AGE_DEFS.forEach((a, i) => (a.hidden = flags[i]));
    }
  });

  it('goes back over a whole run of hidden ages, to the first', () => {
    const flags = AGE_DEFS.map((a) => a.hidden);
    try {
      for (const i of [2, 3, 4]) AGE_DEFS[i].hidden = true;
      AGE_DEFS[LAST_AGE].hidden = false;
      expect(goalsOf(LAST_AGE)).toEqual(AGE_DEFS[2].goals);
      // a hidden age itself keeps its own
      for (const i of [2, 3, 4]) expect(goalsOf(i), String(i)).toEqual(AGE_DEFS[i].goals);
    } finally {
      AGE_DEFS.forEach((a, i) => (a.hidden = flags[i]));
    }
  });

  it('reads an index past either end as the nearest age', () => {
    expect(goalsOf(-1)).toEqual(AGE_DEFS[0].goals);
    expect(goalsOf(99)).toEqual(goalsOf(LAST_AGE));
  });

  it('asks only for a house level the age before can build, and goods it has', () => {
    for (const [k, index] of ENTERED.entries()) {
      const prev = SHOWN_AGES[k];
      const { level } = servedGoal(index);
      expect(level, `age ${index}`).toBeLessThanOrEqual(levelCap(0, prev));
      if (level > 1)
        expect(isOpen(levelKey('house', level), { tier: prev }), `age ${index}`).toBe(true);
      for (const good of goodsAt(level)) {
        if (good === 'power') continue;
        expect(cargoDef(good), good).toBeTruthy();
        expect(opensIn(`cargo:${good}`), `age ${index}: ${good}`).toBeLessThanOrEqual(prev);
      }
    }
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
        // around the target of one of the ages, at its level or one below
        served: (() => {
          const { level, target } = servedGoal(rng.pick([...ENTERED]));
          return servedAt(level - rng.int(0, 1), target + rng.int(-1, 1));
        })(),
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
    for (const k of GOAL_KINDS)
      expect(k === 'served' ? STR.ages.served.name(1) : STR.ages.goal[k], k).toBeTruthy();
  });

  it('reports a served goal with no house level, and a level on any other goal', () => {
    const bad = (goal: unknown) =>
      ageProblems([
        { id: 'steam', goals: [] },
        { id: 'diesel', goals: [goal] },
      ]);
    expect(bad({ kind: 'served', level: 1, target: 5 })).toEqual([]);
    for (const level of [undefined, 0, -1, 1.5, '2'])
      expect(bad({ kind: 'served', level, target: 5 }), String(level)).toHaveLength(1);
    expect(bad({ kind: 'depots', level: 1, target: 5 })).toHaveLength(1);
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
  const DIESEL = serving(ENTERED[0]);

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

  it('stays ready when the residents go short again', () => {
    const { e, ready } = looked();
    e.checkAge(DIESEL);
    e.checkAge({ ...NEW_GAME, served: servedAt(0, 0) });
    expect(e.ageReady).toBe(true);
    expect(e.enterNextAge()).toBe(true);
    expect(e.tier).toBe(ENTERED[0]);
    expect(ready).toEqual([ENTERED[0]]);
  });

  it('refuses to enter an age that is not ready, changing nothing', () => {
    const { e, entered } = looked();
    expect(e.enterNextAge()).toBe(false);
    e.checkAge(serving(ENTERED[0], -1));
    expect(e.enterNextAge()).toBe(false);
    expect(e.tier).toBe(0);
    expect(entered).toEqual([]);
  });

  it('keeps the next age waiting until the one before it is entered, one at a time', () => {
    const { e, ready, entered } = looked();
    const everything = EVERYTHING;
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
    e.checkAge(EVERYTHING);
    expect(e.ageReady).toBe(false);
    expect(e.enterNextAge()).toBe(false);
  });

  it('shows the age that is ready on the age card', () => {
    const cards = (ready: boolean) => ageStatus(0, DIESEL, ready).map((a) => !!a.ready);
    expect(cards(true)).toEqual([false, true, false, false, false, false]);
    expect(cards(false)).toEqual([false, false, false, false, false, false]);
    // after Magnetic comes no age: Hyper is hidden
    expect(ageStatus(2, DIESEL, true).findIndex((a) => a.ready)).toBe(3);
    expect(ageStatus(4, DIESEL, true).findIndex((a) => a.ready)).toBe(-1);
  });
});

describe("the progress an age shows is the player's own", () => {
  const start = 9;
  /** A game that started on `start` chunks and bought `bought` more, the rest as a new game has it. */
  const game = (bought: number): AgeSnapshot => ({
    ...NEW_GAME,
    chunks: start + bought,
    start: { chunks: start },
  });

  it('shows no progress on any goal of any age in a fresh game', () => {
    for (const a of ageStatus(0, game(0)))
      for (const g of a.goals) expect(g.current, `${a.id} ${g.kind}`).toBe(0);
  });

  it('is what the live snapshot reports for a real start land', () => {
    const regions = new RegionState(emptyMap(4242, 96, 96, Terrain.Grass), 1);
    const s = ageSnapshot({
      builder: { depotsOf: () => [] },
      houses: { residentsTotal: () => 0, needs: { servedByLevel: () => servedAt(0, 0) } },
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
    expect(hidden.map((i) => AGE_DEFS[i].id)).toEqual(['hyper']);
    expect(SHOWN_AGES.map((i) => AGE_DEFS[i].id)).toEqual([
      'steam',
      'diesel',
      'electric',
      'nuclear',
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
      e.checkAge(EVERYTHING);
      expect(e.ageReady).toBe(next !== null);
      expect(e.enterNextAge()).toBe(next !== null);
      if (next !== null) expect(e.tier).toBe(next);
    }
  });
});
