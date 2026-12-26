// ages.json with every age shown: what the game asks once the hidden ages have their content.
import { describe, expect, it, vi } from 'vitest';
import { AGE_DEFS, SHOWN_AGES, ageStatus, goalsOf, nextAge } from './ages';
import { levelCap } from './levels';
import { goodsAt } from './needs';
import { isOpen, levelKey, opensIn } from './unlocks';
import { servedGoal } from '../testing/ageSnapshots';

const NONE = { depots: 0, population: 0, earned: 0, substations: 0, wires: 0, chunks: 0 };

vi.mock('../data/ages.json', async (original) => {
  const real = (await original<{ default: { hidden?: boolean }[] }>()).default;
  return { default: real.map((a) => ({ ...a, hidden: false })) };
});

describe('with no age hidden', () => {
  it('asks every age for its own goals', () => {
    expect(SHOWN_AGES).toEqual(AGE_DEFS.map((_, i) => i));
    for (const [i, def] of AGE_DEFS.entries()) expect(goalsOf(i), def.id).toEqual(def.goals);
  });

  it('asks only for a house level the age before can build, and goods it has', () => {
    for (let index = 1; index < AGE_DEFS.length; index++) {
      const prev = index - 1;
      const { level } = servedGoal(index);
      expect(level, `age ${index}`).toBeLessThanOrEqual(levelCap(0, prev));
      if (level > 1)
        expect(isOpen(levelKey('house', level), { tier: prev }), `age ${index}`).toBe(true);
      for (const good of goodsAt(level))
        if (good !== 'power')
          expect(opensIn(`cargo:${good}`), `age ${index}: ${good}`).toBeLessThanOrEqual(prev);
    }
  });

  it('opens one building level an age, the sixth in Hyper, and luxury with it', () => {
    expect([0, 1, 2, 3, 4, 5].map((a) => levelCap(0, a))).toEqual([1, 2, 3, 4, 5, 6]);
    for (const key of ['works:luxury_works', 'cargo:luxury'] as const) {
      expect(isOpen(key, { tier: 4 }), key).toBe(false);
      expect(isOpen(key, { tier: 5 }), key).toBe(true);
    }
    // no age and no goal comes after the last
    expect([nextAge(4), nextAge(5)]).toEqual([5, null]);
    expect(ageStatus(5, NONE, true).some((a) => a.ready)).toBe(false);
  });
});
