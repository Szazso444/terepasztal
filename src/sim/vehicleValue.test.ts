import { afterEach, describe, it, expect } from 'vitest';
import { simWorld, station } from '../testing/simWorld';
import { LOCOS, WAGONS, itemDef, isRetired } from '../gacha/items';
import { craftTier, lineOpen } from '../gacha/crafting';
import { rules } from './rules';
import { vehicleStanding } from './vehicleValue';

const before = { ...rules };
afterEach(() => Object.assign(rules, before));
const ALL = [...LOCOS, ...WAGONS].filter((d) => !isRetired(d.id)).map((d) => d.id);

describe('vehicleStanding', () => {
  it('says it runs now exactly when its line and its recipe are open', () => {
    const w = simWorld({ terrain: 'grass', size: 48 });
    for (const tier of [0, 1, 2, 4]) {
      w.economy.tier = tier;
      for (const id of ALL) {
        const s = vehicleStanding(id, w);
        expect(s.runsNow, `${id} in ${tier}`).toBe(lineOpen(id, tier) && craftTier(id) <= tier);
        if (s.runsNow) expect(s.opensAt).toBeLessThanOrEqual(tier);
      }
    }
  });

  it('asks for a depot until one of the gauge stands', () => {
    const w = simWorld({ terrain: 'grass', size: 48 });
    expect(vehicleStanding('rocket', w).needsDepot).toBe('narrow');
    station(w, 'narrow_depot', 20, 20);
    expect(vehicleStanding('rocket', w).needsDepot).toBeNull();
    expect(vehicleStanding('general', w).needsDepot).toBe('regular');
  });

  it('has nothing over the best owned copy, and gains nothing on itself', () => {
    const w = simWorld({ terrain: 'grass', size: 48 });
    for (const id of ALL) {
      w.inventory.items.length = 0;
      expect(vehicleStanding(id, w).first).toBe(true);
      w.inventory.add(id, 0);
      const s = vehicleStanding(id, w);
      expect(s.first).toBe(false);
      expect(s.better, itemDef(id).id).toEqual({ speedPct: 0, power: 0, capacity: 0 });
    }
  });
});
