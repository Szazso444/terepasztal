import { describe, expect, it } from 'vitest';
import { townBalance } from '../ui/townRates';
import { balanceChips, overviewBalance, settleLabels } from './overviewRenderer';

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

describe('the balance chips of a town', () => {
  const balance = [
    { id: 'stone', net: -10 },
    { id: 'coal', net: 0 },
    { id: 'wood', net: 6 },
  ];

  it('show every good with a signed number, toned by its sign', () => {
    expect(balanceChips(balance)).toEqual([
      { id: 'stone', text: '-10', tone: 'bad' },
      { id: 'coal', text: '0', tone: 'dim' },
      { id: 'wood', text: '+6', tone: 'good' },
    ]);
  });

  it('are none for a town with no balance', () => {
    expect(balanceChips([])).toEqual([]);
  });
});

describe('labels settling around the name and chips of a town', () => {
  const chips = { x: 100, y: 50, w: 60, h: 17 };

  it('leave a label clear of the chips where it is', () => {
    expect(settleLabels([chips], [{ x: 300, y: 55, w: 70, h: 12 }])).toEqual([55]);
    expect(settleLabels([chips], [{ x: 100, y: 80, w: 70, h: 12 }])).toEqual([80]);
  });

  it('drop a station label that lies on the chips to just below them', () => {
    // Csertelek's chips over "Narrow Depot": the label starts on the chips and ends below them
    expect(settleLabels([chips], [{ x: 110, y: 55, w: 70, h: 12 }])).toEqual([67]);
  });

  it('still keep the labels clear of one another', () => {
    const [a, b] = settleLabels(
      [chips],
      [
        { x: 110, y: 55, w: 70, h: 12 },
        { x: 112, y: 56, w: 70, h: 12 },
      ],
    );
    expect(a).toBe(67);
    expect(b).toBe(79);
  });

  it('do nothing for labels that were clear to begin with', () => {
    expect(
      settleLabels(
        [],
        [
          { x: 0, y: 0, w: 10, h: 10 },
          { x: 50, y: 0, w: 10, h: 10 },
        ],
      ),
    ).toEqual([0, 0]);
  });
});
