import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtlasRegistry } from '../engine/atlas';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { depotWith } from '../testing/storeFixtures';
import type { Tooltip } from './tooltip';
import { ResourceBar } from './resourceBar';
import { fmtMoney } from './numberFormat';

/** The tooltip builder of each cell's term, kept to read the tip's content. */
const built = vi.hoisted(() => new Map<unknown, () => unknown>());
vi.mock('./tooltip', async (orig) => {
  const real = await orig<typeof import('./tooltip')>();
  return {
    ...real,
    ttTerm: (label: never, build: () => unknown) => {
      const term = real.ttTerm(label, build as never);
      built.set(term, build);
      return term;
    },
  };
});
// the tip stays a document, which the test reads as text
vi.mock('./tooltipRender', () => ({ tipBuild: (_atlas: unknown, make: () => unknown) => make }));

// the buttons play a sound when clicked; the context that plays it is a browser's
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/** The little of an element the bar and the helpers it builds with use. */
class FakeEl {
  className = '';
  textContent = '';
  title = '';
  draggable = false;
  clientWidth = 0;
  scrollWidth = 0;
  attrs = new Map<string, string>();
  style: Record<string, string> = { display: '' };
  children: (FakeEl | string)[] = [];
  classList = {
    toggle: (c: string, on = !this.className.split(' ').includes(c)) => {
      const rest = this.className.split(' ').filter((x) => x && x !== c);
      this.className = (on ? [...rest, c] : rest).join(' ');
      return on;
    },
    add: (c: string) => this.classList.toggle(c, true),
    remove: (c: string) => this.classList.toggle(c, false),
    contains: (c: string) => this.className.split(' ').includes(c),
  };
  constructor(readonly tagName: string) {}
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  append(...c: (FakeEl | string)[]) {
    this.children.push(...c);
  }
  addEventListener() {}
  private get all(): FakeEl[] {
    return this.children
      .filter((c): c is FakeEl => c instanceof FakeEl)
      .flatMap((c) => [c, ...c.all]);
  }
  /** A class selector only, as the test asks. */
  querySelector<T>(selector: string): T | null {
    const cls = selector.slice(1);
    return (this.all.find((e) => e.className.split(' ').includes(cls)) as T | undefined) ?? null;
  }
}

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeEl(tag.toUpperCase()),
    createTextNode: (t: string) => t,
  });
});
afterEach(() => vi.unstubAllGlobals());

/** A bar given the store the game would show in this world. */
function barOn(w: SimWorld): ResourceBar {
  const bar = new ResourceBar(
    { has: () => false } as unknown as AtlasRegistry,
    { bindTerms() {} } as unknown as Tooltip,
    () => undefined,
  );
  const shown = w.stores.selected ?? w.stores.grid;
  bar.update(w.stores.withGrid(shown), w.stores.label(shown), w.stores.totals(), 0, 0);
  return bar;
}
describe('what is being bought', () => {
  const w = simWorld({ terrain: 'grass', size: 96 });
  depotWith(w, {}, { x: 20, y: 20 });
  let bar: ResourceBar;
  beforeEach(() => {
    bar = barOn(w);
  });
  const shown = w.stores.selected ?? w.stores.grid;
  const store = w.stores.withGrid(shown);
  // two days brought more food in than went out: the net is green
  beforeEach(() => {
    vi.spyOn(store, 'windowFlow').mockReturnValue({
      produced: 10,
      consumed: 0,
      trainsIn: 0,
      trainsOut: 0,
      built: 0,
      builtToday: 0,
      days: 2,
    });
  });
  /** Show the bar again with this much being bought. */
  function updateBar(buying: Map<string, number>) {
    bar.refreshFlows();
    bar.update(store, w.stores.label(shown), w.stores.totals(), 0, 0, buying);
  }
  /** A good's cell, the term around its icon and value. */
  const cell = (id: string) => (bar as unknown as { cells: Map<string, FakeEl> }).cells.get(id)!;
  const value = (id: string) => (cell(id).children[0] as FakeEl).children[1] as FakeEl;
  /** the net a day beside the value */
  const net = (id: string) => (cell(id).children[0] as FakeEl).children[2] as FakeEl;
  const tipOf = (id: string) => JSON.stringify(built.get(cell(id))!());

  it('marks in red what is being bought, with its cost a minute in the tip', () => {
    updateBar(new Map([['food', 120]]));
    expect(cell('food').classList.contains('buying')).toBe(true);
    expect(tipOf('food')).toContain(fmtMoney(120));
  });

  it('shows its value red though the net is positive, and the cost in the tip only while it is bought', () => {
    updateBar(new Map());
    expect(net('food').classList.contains('good')).toBe(true);
    expect(net('food').textContent).toMatch(/^\+5$/);
    updateBar(new Map([['food', 120]]));
    expect(value('food').classList.contains('red')).toBe(true);
    // the net says what the day brings, the red value that it ran out
    expect(net('food').classList.contains('good')).toBe(true);
    updateBar(new Map());
    expect(cell('food').classList.contains('buying')).toBe(false);
    expect(value('food').classList.contains('red')).toBe(false);
    expect(net('food').classList.contains('good')).toBe(true);
    expect(tipOf('food')).not.toContain(fmtMoney(120));
  });

  it('marks only the goods bought', () => {
    updateBar(new Map([['food', 120]]));
    expect(cell('coal').classList.contains('buying')).toBe(false);
  });
});
