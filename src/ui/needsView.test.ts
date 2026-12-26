import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../engine/audio', () => ({ sfx: () => {} }));

import { NEEDS, type NeedRow } from '../sim/needs';
import type { House, HouseRegistry } from '../sim/houses';
import type { Town } from '../sim/towns';
import {
  homesFrom,
  houseNeedsView,
  needAge,
  needTone,
  nextNeedLine,
  shownNeeds,
  townNeedsView,
  warnLine,
} from './needsView';
import { ageNews } from './ageNews';
import { guidePages, pageWords } from './guideContent';
import { rules } from '../sim/rules';

// the test setup turns needs off for the simulation's other tests
const was = rules.needsMul;
beforeEach(() => {
  rules.needsMul = 1;
});
afterEach(() => {
  rules.needsMul = was;
});

const row = (cargo: string, share: number, over: Partial<NeedRow> = {}): NeedRow => ({
  id: cargo === 'coal' ? 'heating' : cargo,
  cargo,
  perWeek: 10,
  share,
  met: share >= 0.9,
  residents: 20,
  days: 2,
  pricePerUnit: 4,
  ...over,
});

const house = (level: number, residents: number, unmetDays = 0): House =>
  ({ x: 0, y: 0, level, residents, unmetDays, progress: 1 }) as House;

function world(list: House[], rows: NeedRow[], lacks: string[], days: number, powered = false) {
  return {
    cfg: { capacity: [20, 60, 140, 300, 520, 800], startResidents: 8 },
    maxLevel: 6,
    finished: () => true,
    powered: () => powered,
    store: () => ({ key: 'town:1' }),
    townHouses: () => list,
    needs: {
      on: true,
      townNeeds: () => rows,
      houseNeeds: () => ({ needs: rows, lacks }),
      lacks: () => lacks,
      toJSON: () => ({ short: rows.filter((r) => !r.met).map((r) => [1, r.id, days]) }),
    },
  } as unknown as HouseRegistry;
}
const stores = { fed: () => ({ short: false, fromStock: 0.5 }) };
const town = { id: 1 } as Town;

describe('how far a need is met', () => {
  it('is green from 90 %, amber from half, red under it', () => {
    expect([1, 0.9, 0.89, 0.5, 0.49, 0].map(needTone)).toEqual([
      'good',
      'good',
      'amber',
      'amber',
      'red',
      'red',
    ]);
  });
});

describe('what follows from going without', () => {
  it('changes at the day nobody moves in and the day people leave', () => {
    const lines = [0.2, 1, 3.5].map((d) => warnLine(d, d, true));
    expect(new Set(lines).size).toBe(3);
    expect(warnLine(3.5, 3.5, false)).not.toBe(warnLine(3.5, 3.5, true));
  });
});

describe('a town', () => {
  it('warns only for what is short, and counts what was bought from stock as paid', () => {
    const rows = [row('food', 1), row('coal', 0.3)];
    const v = townNeedsView(world([house(1, 20, 2)], rows, ['coal'], 2), stores, town)!;
    expect(v.rows.map((r) => [r.tone, r.warn !== ''])).toEqual([
      ['good', false],
      ['red', true],
    ]);
    // food 10 * half from stock * 4, coal 10 * 0.3 * 4
    expect(v.pays).toContain('32');
    expect(v.next).not.toBe('');
  });

  it('has nothing to show without needs', () => {
    expect(townNeedsView(world([], [], [], 0), stores, town)).toBeNull();
  });
});

describe('a house', () => {
  it('says whether it has current only where its level asks for power', () => {
    expect(houseNeedsView(world([], [], [], 0), house(2, 30))!.power).toBeNull();
    expect(houseNeedsView(world([], [], [], 0), house(3, 70))!.power!.ok).toBe(false);
    expect(houseNeedsView(world([], [], [], 0, true), house(3, 70))!.power!.ok).toBe(true);
  });

  it('never reads as met while short, and names the next level only below the top', () => {
    const short = row('power', 0.95, { met: false });
    const v = houseNeedsView(world([], [short], ['power'], 1), house(3, 70, 1))!;
    expect(v.rows[0].tone).toBe('amber');
    expect(v.warn).not.toBe('');
    expect(houseNeedsView(world([], [], [], 0), house(6, 70))!.next).toBe('');
  });
});

describe('what a level and an age bring', () => {
  it('names the next level with a need of its own', () => {
    const goods = NEEDS.find((n) => n.good === 'goods')!;
    expect(nextNeedLine(1)).toContain(String(goods.fromLevel));
    expect(homesFrom('goods')).toBe(goods.fromLevel);
    expect(homesFrom('wood')).toBeNull();
    expect(shownNeeds(false)).toEqual([]);
  });

  it('tells each shown need in one age', () => {
    const told = [0, 1, 2, 3, 4, 5].flatMap((i) => ageNews(i).needs);
    expect(told.map((n) => n.id).sort()).toEqual(
      shownNeeds()
        .map((n) => n.id)
        .sort(),
    );
    for (const n of told) expect(ageNews(needAge(n)).needs).toContain(n);
  });
});

describe('the guide page', () => {
  it('has a row for each shown need, and no slot left unfilled', () => {
    const page = guidePages().find((p) => p.id === 'needs')!;
    const table = page.blocks.find((b) => b.kind === 'table')!;
    expect(table.kind === 'table' && table.rows.length).toBe(shownNeeds().length);
    expect(pageWords(page)).not.toMatch(/\{\w+\}|undefined/);
  });
});
