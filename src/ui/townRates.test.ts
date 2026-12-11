import { describe, it, expect } from 'vitest';
import { STR } from '../strings';
import { content } from '../data/content';
import { balanceCells, formatRates, rateLabel, townBalance } from './townRates';

const plant = content.buildings.find((b) => b.id === 'power_plant')!;

/** A week of one works, as the town registry sums it: each recipe amount times its batches. */
const perWeek = (rec: Record<string, number>, batches: number) =>
  Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, v * batches]));

describe('what the town panel lists a town makes and uses', () => {
  it('shows the power a power plant makes under its own label', () => {
    expect(plant.recipe.out).toHaveProperty('power');
    const makes = { ...perWeek(plant.recipe.out, plant.perWeek), wood: 12 };
    const uses = { ...perWeek(plant.recipe.in, plant.perWeek), food: 3 };
    expect(() => formatRates(makes)).not.toThrow();
    expect(rateLabel('power')).toBe(STR.town.power);
    expect(formatRates(makes)).toContain(`${plant.perWeek} ${STR.town.power}`);
    expect(formatRates(makes)).toContain(`12 ${rateLabel('wood')}`);
    for (const id of Object.keys(uses)) expect(formatRates(uses)).toContain(rateLabel(id)!);
  });

  it('lists a town of cargo only largest first, in whole units, without what rounds to nothing', () => {
    const shown = formatRates({ wood: 12.4, stone: 30, water: 0.4 });
    expect(shown).toContain(`30 ${rateLabel('stone')}`);
    expect(shown).toContain(`12 ${rateLabel('wood')}`);
    expect(shown.indexOf(rateLabel('stone')!)).toBeLessThan(shown.indexOf(rateLabel('wood')!));
    expect(shown).not.toContain(rateLabel('water')!);
    expect(shown).not.toContain(STR.town.power);
    // nothing worth a unit reads the same as nothing at all, with no number in it
    expect(formatRates({ water: 0.2 })).toBe(formatRates({}));
    expect(formatRates({})).not.toMatch(/\d/);
  });

  it('skips an id that is neither power nor a cargo instead of throwing', () => {
    expect(rateLabel('no_such_cargo')).toBeNull();
    expect(() => formatRates({ no_such_cargo: 50, wood: 3 })).not.toThrow();
    expect(formatRates({ no_such_cargo: 50, wood: 3 })).toBe(formatRates({ wood: 3 }));
    expect(formatRates({ no_such_cargo: 50 })).toBe(formatRates({}));
  });

  it('has a label for everything the shipped works and stations make or use', () => {
    const ids = new Set<string>();
    for (const b of content.buildings)
      for (const rec of [b.recipe.in, b.recipe.out, b.altIn ?? {}])
        for (const id of Object.keys(rec)) ids.add(id);
    for (const s of content.stations.defs) for (const p of s.produces) ids.add(p.cargo);
    // residents eat food even in a town without works
    ids.add('food');
    for (const id of ids) expect(rateLabel(id), id).not.toBeNull();
  });
});

describe('what the town panel nets per good', () => {
  it('nets what a town makes against what it uses, the worst deficit first', () => {
    expect(townBalance({ food: 10, wood: 40 }, { food: 25, wood: 5 })).toEqual([
      { id: 'food', made: 10, used: 25, net: -15 },
      { id: 'wood', made: 40, used: 5, net: 35 },
    ]);
  });
  it('leaves out what hardly moves', () => {
    expect(townBalance({ food: 0.2 }, {})).toEqual([]);
  });
  it('lists a good only one side touches, and power beside the cargo', () => {
    const rows = townBalance({ power: 20 }, { coal: 12, wood: 0.4 });
    expect(rows).toEqual([
      { id: 'coal', made: 0, used: 12, net: -12 },
      { id: 'power', made: 20, used: 0, net: 20 },
    ]);
  });
  it('keeps a good that is used though it makes under half a unit, and skips an id with no label', () => {
    expect(townBalance({ food: 0.3, no_such_cargo: 50 }, { food: 6 })).toEqual([
      { id: 'food', made: 0.3, used: 6, net: -5.7 },
    ]);
  });
});

describe('a balance row as printed', () => {
  it('prints whole units, the net signed and red in deficit, green in surplus', () => {
    expect(balanceCells({ id: 'food', made: 10, used: 25, net: -15 })).toEqual({
      label: rateLabel('food'),
      made: '10',
      used: '25',
      net: '-15',
      tone: 'red',
    });
    expect(balanceCells({ id: 'wood', made: 40.4, used: 5, net: 35.4 })).toMatchObject({
      made: '40',
      net: '+35',
      tone: 'green',
    });
    expect(balanceCells({ id: 'power', made: 0.6, used: 1.4, net: -0.8 })).toMatchObject({
      label: STR.town.power,
      net: '0',
      tone: '',
    });
  });
});
