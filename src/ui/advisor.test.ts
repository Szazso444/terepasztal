import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STR, setLanguage } from '../strings';
import { cargoName, cargoWord } from '../sim/cargo';
import { namesRich, stripRich } from './resTokens';
import { rules, DEFAULT_RULES } from '../sim/rules';
import type { Store } from '../sim/stores';
import { simWorld, line } from '../testing/simWorld';
import { depotWith, townWith, warehouseWith } from '../testing/storeFixtures';
import { fullStoreTips } from './advisor';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const fill = (s: Store, ...goods: string[]) => {
  for (const id of goods) s.amounts.set(id, s.cap(id));
};
const T = STR.advisor.tips;

describe('the tips about a full store (fullStoreTips)', () => {
  it('on Normal covers the stock and every town store and warehouse, not only the one shown', () => {
    const w = simWorld({ terrain: 'grass', size: 96, supply: 'full', mode: 'normal' });
    line(w, 2, 30, 90);
    depotWith(w, {}, { x: 40, y: 24 });
    const town = townWith(w, {}, { x: 20, y: 29 });
    const warehouse = warehouseWith(w, {}, { x: 70, y: 29 });
    expect(fullStoreTips(w.stores)).toEqual([]);
    fill(w.stores.global, 'coal');
    fill(town, 'wood');
    fill(warehouse, 'stone');
    const tips = fullStoreTips(w.stores);
    expect(tips.map((t) => t.text).sort()).toEqual(
      [
        T.capFullStock(namesRich(['coal']), w.stores.label(w.stores.global)),
        T.capFull(namesRich(['wood']), w.stores.label(town)),
        T.capFull(namesRich(['stone']), w.stores.label(warehouse)),
      ].sort(),
    );
    expect(new Set(tips.map((t) => t.key)).size).toBe(3);
    expect(tips.every((t) => t.kind === 'info')).toBe(true);
  });

  it('tells of the stock in its own words: more depot room or the Market, not a Warehouse', () => {
    const w = simWorld({ terrain: 'grass', size: 96, supply: 'full', mode: 'normal' });
    line(w, 2, 30, 90);
    depotWith(w, {}, { x: 40, y: 24 });
    fill(w.stores.global, 'coal');
    const [tip] = fullStoreTips(w.stores);
    expect(tip.text).toBe(T.capFullStock(namesRich(['coal']), w.stores.label(w.stores.global)));
    expect(tip.text).toContain('Depot');
    expect(tip.text).not.toContain('Warehouse');
  });

  it('is one tip for a store however many goods fill it', () => {
    const w = simWorld({ terrain: 'grass', size: 96, supply: 'full', mode: 'normal' });
    line(w, 2, 30, 90);
    depotWith(w, {}, { x: 40, y: 24 });
    fill(w.stores.global, 'coal', 'wood');
    expect(fullStoreTips(w.stores)).toHaveLength(1);
  });

  it('on Hard covers only the store shown', () => {
    const w = simWorld({ terrain: 'grass', size: 96 });
    line(w, 2, 30, 90);
    const a = depotWith(w, {}, { x: 20, y: 24 });
    const b = depotWith(w, {}, { x: 60, y: 24 });
    fill(a, 'coal');
    fill(b, 'wood');
    w.stores.selected = a;
    expect(fullStoreTips(w.stores).map((t) => t.text)).toEqual([
      T.capFull(namesRich(['coal']), w.stores.label(a)),
    ]);
    w.stores.selected = b;
    expect(fullStoreTips(w.stores).map((t) => t.text)).toEqual([
      T.capFull(namesRich(['wood']), w.stores.label(b)),
    ]);
  });

  it('names the good by its icon, which reads as its name in the language on screen', () => {
    try {
      for (const lang of ['en', 'hu'] as const) {
        setLanguage(lang);
        const w = simWorld({ terrain: 'grass', size: 96, supply: 'full', mode: 'normal' });
        line(w, 2, 30, 90);
        depotWith(w, {}, { x: 40, y: 24 });
        fill(w.stores.global, 'water');
        const text = fullStoreTips(w.stores)[0].text;
        expect(text, lang).toContain(namesRich(['water']));
        // read back as words it is the good's word in this language, not its id
        expect(stripRich(text), lang).toContain(cargoWord('water'));
        if (cargoWord('water') !== 'water') expect(stripRich(text), lang).not.toMatch(/\bwater\b/);
      }
      setLanguage('hu');
      expect(cargoName('water')).not.toBe('water');
    } finally {
      setLanguage('en');
    }
  });
});
