import { afterEach, describe, it, expect } from 'vitest';
import { Rng } from '../engine/rng';
import { SHOWN_AGES } from '../sim/ages';
import { Economy } from '../sim/economy';
import { rules } from '../sim/rules';
import { Inventory } from './inventory';
import { CRAFT_TIERS, Crafting, MAX_SAVED, craftPool, lineOpen } from './crafting';

const before = { ...rules };
afterEach(() => Object.assign(rules, before));

function bench(tier: number, seed = 9) {
  const economy = new Economy();
  economy.money = 10_000_000;
  economy.tier = tier;
  return { crafting: new Crafting(new Rng(seed), new Inventory(), economy), economy };
}
const KINDS = ['loco', 'wagon'] as const;

describe('every draw holds a card that runs today', () => {
  it('holds a new, open-line card until none is left, and then sells nothing', () => {
    for (const tier of SHOWN_AGES)
      for (const kind of KINDS)
        for (const t of CRAFT_TIERS)
          for (let seed = 1; seed <= 12; seed++) {
            const { crafting, economy } = bench(tier, seed);
            for (let n = 0; n < 80; n++) {
              const fresh = (id: string) => !crafting.knows(id) && lineOpen(id, tier);
              const left = craftPool(kind, t).filter(fresh);
              const off = crafting.drawOff(kind, t);
              if (off) {
                const money = economy.money;
                expect(crafting.draw(kind, t)).toBeNull();
                expect(economy.money).toBe(money);
                if (off === 'noneUseful') expect(left).toEqual([]);
                break;
              }
              const cards = crafting.draw(kind, t)!.cards;
              expect(cards.some(fresh), `${kind} ${t} in ${tier}`).toBe(true);
              expect(new Set(cards).size).toBe(cards.length);
              crafting.recipes.add(cards.find(fresh)!);
              crafting.pending = null;
            }
          }
  });

  it('names each reason a draw is off', () => {
    const { crafting, economy } = bench(0);
    expect(crafting.drawOff('loco', 2)).toBe('locked');
    economy.money = 0;
    expect(crafting.drawOff('loco', 0)).toBe('funds');
    for (const id of craftPool('loco', 0)) crafting.recipes.add(id);
    expect(crafting.drawOff('loco', 0)).toBe('noneUseful');
    crafting.pending = { kind: 'loco', tier: 0, cards: [] };
    expect(crafting.drawOff('loco', 0)).toBe('pending');
  });
});

describe('free draws', () => {
  it('are one for each shown age entered, used before money', () => {
    const { crafting, economy } = bench(0);
    economy.onAgeUp = (t) => crafting.onAgeEntered(t);
    economy.setAge(Math.max(...SHOWN_AGES));
    expect(crafting.freeDraws).toBe(SHOWN_AGES.length - 1);
    economy.money = 0;
    expect(crafting.draw('wagon', 0)).not.toBeNull();
    expect(crafting.freeDraws).toBe(SHOWN_AGES.length - 2);
    expect(economy.money).toBe(0);
  });
});

describe('what the loop keeps in the save', () => {
  const goal = { locos: ['mallard'], wagons: ['flatbed', 'flatbed'], depotId: 3, name: 'Coal' };

  it('comes back as it was', () => {
    const { crafting, economy } = bench(2);
    Object.assign(crafting, {
      goal,
      saved: [goal],
      freeDraws: 2,
      moments: 5,
      keepDepotOpen: true,
    });
    const copy = new Crafting(new Rng(1), new Inventory(), economy);
    copy.load(JSON.parse(JSON.stringify(crafting.toJSON())));
    expect(copy.toJSON()).toEqual(crafting.toJSON());
  });

  it('starts empty from an older block, with a free draw for each age already entered', () => {
    for (let tier = 0; tier <= Math.max(...SHOWN_AGES); tier++) {
      const { crafting } = bench(tier);
      for (const block of [undefined, { recipes: [] }]) {
        crafting.goal = goal;
        crafting.load(block);
        expect(crafting.goal).toBeNull();
        expect(crafting.saved).toEqual([]);
        expect(crafting.freeDraws).toBe(SHOWN_AGES.filter((a) => a > 0 && a <= tier).length);
      }
    }
  });

  it('drops what it cannot use instead of failing', () => {
    const { crafting } = bench(0);
    const junk: unknown[] = [null, 7, 'x', [], {}, { locos: 3, wagons: null }];
    for (const bad of junk) {
      crafting.load({ goal: bad, saved: [bad], freeDraws: bad, moments: bad } as never);
      expect(crafting.goal).toBeNull();
      expect(crafting.saved).toEqual([]);
      expect(crafting.freeDraws).toBe(bad === 7 ? 7 : 0);
      expect(crafting.moments).toBe(bad === 7 ? 7 : 0);
    }
    const mixed = {
      locos: ['nope', 'orenstein_koppel', 'flatbed', 'mallard'],
      wagons: [null, 'flatbed', 'mallard'],
      depotId: 'x',
    };
    crafting.load({ goal: mixed, saved: Array(40).fill(mixed) } as never);
    expect(crafting.goal).toEqual({ locos: ['mallard'], wagons: ['flatbed'], depotId: null });
    expect(crafting.saved).toHaveLength(MAX_SAVED);
  });
});

describe('a wished model', () => {
  it('is always among the cards when it can run now, asked for or held by the goal', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const asked = bench(0, seed).crafting;
      expect(asked.draw('loco', 0, 'general')!.cards).toContain('general');
      const held = bench(0, seed).crafting;
      held.goal = { locos: ['mav375'], wagons: ['flatbed'], depotId: null };
      expect(held.draw('loco', 0)!.cards).toContain('mav375');
      held.choose('mav375', new Inventory() as never);
      expect(held.draw('wagon', 0)!.cards).toContain('flatbed');
    }
  });

  it('changes nothing for a model that cannot run yet, or is of another kind or age', () => {
    for (const wish of ['mallard', 'flatbed', 'sw1', 'nope']) {
      const a = bench(0, 5).crafting.draw('loco', 0, wish)!.cards;
      expect(a).toEqual(bench(0, 5).crafting.draw('loco', 0)!.cards);
      expect(new Set(a).size).toBe(a.length);
    }
  });
});
