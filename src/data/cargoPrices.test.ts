import { describe, expect, it } from 'vitest';
import cargo from './cargo.json';
import cargoFull from './cargo_full.json';
import { MAX_STRETCH_DAYS } from '../sim/contracts';

/** the prices before the first hour paid off sooner (age 0 doubled); the order of goods is what is held */
const BEFORE: Record<string, number> = {
  water: 4,
  wheat: 8,
  stone: 6,
  wood: 7,
  coal: 20,
  oil: 45,
  iron: 70,
  passengers: 6,
  food: 3,
  iron_ore: 14,
  crude: 18,
  diesel: 50,
  sand: 3,
  copper_ore: 24,
  wire: 90,
};
const ALL = [...cargo, ...cargoFull] as {
  id: string;
  tier: number;
  class: string;
  price: number;
}[];

describe('cargo prices after the age-0 doubling', () => {
  it('doubled the age-0 goods that were priced before, iron apart', () => {
    // iron came back down with its output tripled: about five times stone
    for (const c of ALL.filter((c) => c.tier === 0))
      expect(c.price, c.id).toBe(BEFORE[c.id] * (c.id === 'iron' ? 1 : 2));
  });

  it('keeps the order of every pair of goods: a dearer good never becomes the cheaper', () => {
    for (const a of ALL)
      for (const b of ALL) {
        if (BEFORE[a.id] > BEFORE[b.id])
          expect(a.price, `${a.id} vs ${b.id}`).toBeGreaterThan(b.price);
      }
  });

  it('prices a later age no lower than an earlier one in the same class of goods', () => {
    for (const a of ALL)
      for (const b of ALL)
        if (a.class === b.class && a.tier > b.tier && BEFORE[a.id] >= BEFORE[b.id])
          expect(
            a.price,
            `${a.id} (age ${a.tier}) vs ${b.id} (age ${b.tier})`,
          ).toBeGreaterThanOrEqual(b.price);
  });

  it('stretches the first offers by 5 days, not 12', () => {
    expect(MAX_STRETCH_DAYS).toBe(5);
  });
});
