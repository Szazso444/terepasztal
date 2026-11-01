import { describe, expect, it } from 'vitest';
import { townBalance } from '../ui/townRates';
import { balanceChips, balanceLook, overviewBalance } from './overviewRenderer';

describe('a town on the overview', () => {
  it('lists its net per good, worst first, at most 3', () => {
    const made = { wood: 10, stone: 4, coal: 2, water: 40, wheat: 6 };
    const used = { wood: 4, stone: 14, coal: 3, water: 10, wheat: 6, food: 8 };
    const rows = overviewBalance(townBalance(made, used));
    expect(rows).toEqual([
      { id: 'stone', net: -10 },
      { id: 'food', net: -8 },
      { id: 'coal', net: -1 },
    ]);
  });

  it('keeps a short list whole, and an empty one empty', () => {
    expect(overviewBalance(townBalance({ wood: 5 }, {}))).toEqual([{ id: 'wood', net: 5 }]);
    expect(overviewBalance([])).toEqual([]);
  });

  it('prints the net the way the town panel does: each side rounded first', () => {
    // 1.4 against 1.6 is -1 in the panel (1 - 2), not the -0.2 that rounds to nothing
    const rows = townBalance({ wood: 1.4 }, { wood: 1.6 });
    expect(overviewBalance(rows)).toEqual([{ id: 'wood', net: -1 }]);
  });
});

describe('the two looks of a town balance', () => {
  const balance = [
    { id: 'stone', net: -10 },
    { id: 'coal', net: 0 },
    { id: 'wood', net: 6 },
  ];

  it('A shows every good with a signed number', () => {
    expect(balanceChips('a', balance)).toEqual([
      { id: 'stone', text: '-10', tone: 'bad' },
      { id: 'coal', text: '0', tone: 'dim' },
      { id: 'wood', text: '+6', tone: 'good' },
    ]);
  });

  it('B shows only the deficits, with no number', () => {
    expect(balanceChips('b', balance)).toEqual([{ id: 'stone', text: '', tone: 'bad' }]);
    expect(balanceChips('b', [{ id: 'wood', net: 6 }])).toEqual([]);
  });

  it('reads the look from the dev flag, A by default', () => {
    expect(balanceLook({})).toBe('a');
    expect(balanceLook({ __balanceLook: 'b' })).toBe('b');
    expect(balanceLook({ __balanceLook: 'nonsense' })).toBe('a');
  });
});
