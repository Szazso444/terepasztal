import { describe, it, expect } from 'vitest';
import { Rng } from '../engine/rng';
import { Economy } from '../sim/economy';
import { storesWith } from '../testing/storeFixtures';
import { Inventory } from './inventory';
import { CRAFT_TIERS, Crafting, craftPool, craftResources, craftTier } from './crafting';
import { LOCOS, WAGONS, isRetired } from './items';

/** A workshop with every material in plenty and money enough for any draw. */
function bench(tier: number) {
  const plenty = Object.fromEntries(craftResources().map((k) => [k, 5000]));
  const { depots } = storesWith([{ amounts: plenty, at: { x: 0, y: 0 } }]);
  const economy = new Economy();
  economy.money = 10_000_000;
  economy.tier = tier;
  const crafting = new Crafting(new Rng(9), new Inventory(), economy);
  return { crafting, economy, store: depots[0] };
}

const ALL = [...LOCOS, ...WAGONS].map((d) => d.id).filter((id) => !isRetired(id));

describe('recipes are locked to the age', () => {
  it('no recipe of a later age can be bought in an earlier one, for every kind and age', () => {
    for (const tier of [0, 1, 2, 3, 4, 5]) {
      const { crafting, economy } = bench(tier);
      for (const kind of ['loco', 'wagon'] as const)
        for (const t of CRAFT_TIERS) {
          const before = economy.money;
          const open = t <= tier;
          expect(crafting.canDraw(kind, t), `${kind} ${t} in ${tier}`).toBe(
            open && craftPool(kind, t).length > 0,
          );
          if (!open) {
            expect(crafting.draw(kind, t)).toBeNull();
            expect(economy.money).toBe(before);
          }
        }
    }
  });

  it('no recipe of a later age can be crafted, even one the player already holds', () => {
    for (const tier of [0, 1, 2, 4]) {
      const { crafting, store } = bench(tier);
      for (const id of ALL) {
        crafting.recipes.add(id);
        const open = craftTier(id) <= tier;
        expect(crafting.canCraft(id, store), `${id} (age ${craftTier(id)}) in ${tier}`).toBe(open);
        if (!open) expect(crafting.craft(id, store, 0)).toBeNull();
      }
    }
  });

  it('a recipe held from a later age is kept, and opens when the age begins', () => {
    const { crafting, economy, store } = bench(0);
    const late = ALL.find((id) => craftTier(id) === 2)!;
    crafting.recipes.add(late);
    // it survives a save round trip and is still listed
    const copy = new Crafting(new Rng(1), new Inventory(), economy);
    copy.load(JSON.parse(JSON.stringify(crafting.toJSON())));
    expect(copy.knows(late)).toBe(true);
    expect(copy.canCraft(late, store)).toBe(false);
    economy.tier = 2;
    expect(copy.canCraft(late, store)).toBe(true);
  });

  it('a draw that was paid for before the lock still ends in a recipe', () => {
    const { crafting, store } = bench(0);
    const late = ALL.find((id) => craftTier(id) === 2)!;
    crafting.pending = { kind: 'loco', tier: 2, cards: [late] };
    expect(crafting.choose(late, store)?.owned).toBe(false);
    expect(crafting.knows(late)).toBe(true);
  });
});
