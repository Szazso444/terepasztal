import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STR, setLanguage } from '../strings';
import { CARGO, cargoName } from '../sim/cargo';
import { balanceTable } from './townPanel';

vi.mock('../engine/audio', () => ({ sfx: () => {} }));

/** As much of an element as `el` and `balanceTable` touch. */
class FakeNode {
  className = '';
  textContent = '';
  readonly kids: FakeNode[] = [];
  setAttribute() {}
  append(...kids: FakeNode[]) {
    this.kids.push(...kids);
  }
}

beforeEach(() => {
  vi.stubGlobal('document', {
    documentElement: {},
    createElement: () => new FakeNode(),
    createTextNode: (text: string) => Object.assign(new FakeNode(), { textContent: text }),
  });
});
afterEach(() => vi.unstubAllGlobals());

const table = (rows: Parameters<typeof balanceTable>[0]) =>
  balanceTable(rows, null) as unknown as FakeNode;

describe("a town's balance table", () => {
  it('prints the head row above the rows', () => {
    const t = table([{ id: 'wood', made: 10, used: 4, net: 6 }]);
    expect(t.kids.map((k) => k.className)).toEqual(['tb-row tb-head', 'tb-row']);
    expect(t.kids[0].kids.map((k) => k.textContent)).toEqual([
      '',
      STR.town.made,
      STR.town.used,
      STR.town.net,
    ]);
  });

  it('prints no head row, only the line saying so, when there are no rows', () => {
    const t = table([]);
    expect(t.kids).toHaveLength(1);
    expect(t.kids[0].className).toBe('dim');
    expect(t.kids[0].textContent).toBe(STR.town.noBalance);
  });
});

/** every text a node holds, flattened */
const textsOf = (n: FakeNode): string[] => [n.textContent, ...n.kids.flatMap(textsOf)];

describe('what a town panel never prints', () => {
  afterEach(() => setLanguage('en'));

  it('a raw cargo id where the good has a name, in either language', () => {
    for (const lang of ['en', 'hu'] as const) {
      setLanguage(lang);
      const goods = CARGO.filter((c) => c.name.toLowerCase() !== c.id);
      expect(goods.length, lang).toBeGreaterThan(0);
      const shown = textsOf(table(goods.map((c) => ({ id: c.id, made: 5, used: 2, net: 3 }))));
      for (const c of goods) {
        expect(shown, `${lang} ${c.id}`).toContain(cargoName(c.id).toLowerCase());
        expect(shown, `${lang} ${c.id}`).not.toContain(c.id);
      }
    }
  });
});
