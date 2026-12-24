import { afterAll, describe, expect, it } from 'vitest';
import { BUILDING_DEFS, buildingRecipe } from '../sim/buildings';
import { cargoDef } from '../sim/cargo';
import { DEFAULT_RULES } from '../sim/rules';
import { setSupplyMode } from '../sim/supply';
import { BUY_MUL, SELL_MUL } from '../sim/trade';
import { NEEDS } from '../sim/needs';
import type { Cost } from './content';

const power = NEEDS.find((n) => n.good === 'power')!.price!;
const worth = (c: Cost) =>
  Object.entries(c).reduce((a, [k, v]) => a + v * (k === 'power' ? power : cargoDef(k).price), 0);
/** the works of the goods the later ages ask for */
const LATER = ['workshop', 'electronics_works', 'plastics_works', 'luxury_works'];

describe('the goods of the later ages', () => {
  afterAll(() => setSupplyMode('full'));

  it.each(['simple', 'full'] as const)(
    '%s chain: what is bought at the market and made up sells for no more than it cost',
    (mode) => {
      setSupplyMode(mode);
      expect(DEFAULT_RULES.spotPriceMul).toBe(1);
      for (const def of BUILDING_DEFS.filter((d) => LATER.includes(d.id))) {
        const r = buildingRecipe({ id: def.id, level: 1 });
        expect(worth(r.out) * SELL_MUL, def.id).toBeLessThanOrEqual(worth(r.in) * BUY_MUL);
      }
    },
  );
});
