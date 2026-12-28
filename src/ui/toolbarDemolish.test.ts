import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STR } from '../strings';
import { Toolbar } from './toolbar';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/** An element as the toolbar's rows use one. */
class Node_ {
  className = '';
  textContent = '';
  title = '';
  style: Record<string, string> = {};
  children: Node_[] = [];
  set innerHTML(_: string) {
    this.children = [];
  }
  classList = {
    toggle: (name: string, on: boolean) => {
      const names = new Set(this.className.split(' ').filter(Boolean));
      if (on) names.add(name);
      else names.delete(name);
      this.className = [...names].join(' ');
    },
  };
  append(...c: Node_[]) {
    this.children.push(...c);
  }
  addEventListener() {}
  setAttribute() {}
  matches() {
    return false;
  }
}
/** The button named `text` under `n`, or nothing. */
const find = (n: Node_, text: string): Node_ | undefined =>
  n.textContent === text && n.className.includes('btn')
    ? n
    : n.children.map((c) => find(c, text)).find(Boolean);

beforeEach(() =>
  vi.stubGlobal('document', {
    createElement: () => new Node_(),
    createTextNode: () => new Node_(),
  }),
);
afterEach(() => vi.unstubAllGlobals());

/** The toolbar's rows with no category open, Demolish in hand and its switch `way`. */
function rows(offered: 'demolish' | null, way: 'ground' | 'under') {
  const fake = {
    panel: new Node_(),
    typeRow: new Node_(),
    itemRow: new Node_(),
    tiles: new Map(),
    tooltip: { bindTerms: () => {}, stack: { termLeave: () => {} } },
    bar: { open: null, ways: { offered, way } },
    onWay: null,
    waySwitch: (Toolbar.prototype as unknown as { waySwitch: () => Node_ }).waySwitch,
  };
  (Toolbar.prototype as unknown as { renderRows: () => void }).renderRows.call(fake);
  return fake;
}

describe('Demolish’s Tunnel switch', () => {
  it('shows with no category open, and says whether it is on', () => {
    for (const way of ['ground', 'under'] as const) {
      const r = rows('demolish', way),
        button = find(r.typeRow, STR.toolbar.wayTunnel);
      expect(r.typeRow.style.display).toBe('');
      expect(button, way).toBeTruthy();
      expect(button!.className.includes('active')).toBe(way === 'under');
      expect(r.itemRow.style.display).toBe('none');
    }
  });

  it('is gone with no tool that has one', () => {
    const r = rows(null, 'ground');
    expect(r.typeRow.style.display).toBe('none');
    expect(find(r.typeRow, STR.toolbar.wayTunnel)).toBeUndefined();
  });
});
