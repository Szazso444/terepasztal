import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STR } from '../strings';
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
