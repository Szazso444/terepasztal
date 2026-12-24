import { describe, expect, it } from 'vitest';
import type { ResourceStore } from '../sim/stores';
import { dryTanks } from './dryTanks';

const store = (held: Record<string, number>, buys = false) =>
  ({ get: (id: string) => held[id] ?? 0, buys: () => buys }) as unknown as ResourceStore;

describe('dryTanks', () => {
  it('names a fuel exactly when no store can give it', () => {
    const full = store({ coal: 5, water: 5 });
    expect(dryTanks(['rocket'], [full], false)).toEqual([]);
    expect(dryTanks(['rocket'], [store({ water: 5 })], false)).toEqual(['coal']);
    // a second store that has it will do, and so will a market there is money for
    expect(dryTanks(['rocket'], [store({ water: 5 }), full], false)).toEqual([]);
    expect(dryTanks(['rocket'], [store({ water: 5 }, true)], true)).toEqual([]);
    expect(dryTanks(['rocket'], [store({ water: 5 }, true)], false)).toEqual(['coal']);
    expect(dryTanks(['rocket'], [null], false)).toEqual(['coal', 'water']);
    expect(dryTanks([], [null], false)).toEqual([]);
  });
});
