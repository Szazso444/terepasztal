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

/** A bar given the store the game would show in this world, and how many it can step through. */
function barOn(w: SimWorld): ResourceBar {
  const bar = new ResourceBar(
    { has: () => false } as unknown as AtlasRegistry,
    { bindTerms() {} } as unknown as Tooltip,
    () => undefined,
  );
  const shown = w.stores.selected ?? w.stores.grid;
  bar.update(
    w.stores.withGrid(shown),
    w.stores.label(shown),
    w.stores.totals(),
    0,
    0,
    w.stores.choices().length,
  );
  return bar;
}
const storeButton = (bar: ResourceBar) =>
  (bar.root as unknown as FakeEl).querySelector<FakeEl>('.res-store')!;

function hardWorldWithTwoStores(): SimWorld {
  const w = simWorld({ terrain: 'grass', size: 96 });
  depotWith(w, {}, { x: 20, y: 20 });
  depotWith(w, {}, { x: 60, y: 60 });
  return w;
}

describe('the store button of the top bar', () => {
  it('shows no store button with one choice', () => {
    const bar = barOn(simWorld({ terrain: 'grass', size: 96, supply: 'full', mode: 'normal' }));
    expect(storeButton(bar).style.display).toBe('none');
  });

  it('keeps the store button on Hard', () => {
    const w = hardWorldWithTwoStores();
    expect(w.stores.choices()).toHaveLength(2);
    expect(storeButton(barOn(w)).style.display).toBe('');
  });

  it('hides it on Hard too, while there is one store to step to', () => {
    const w = simWorld({ terrain: 'grass', size: 96 });
    depotWith(w, {}, { x: 20, y: 20 });
    expect(storeButton(barOn(w)).style.display).toBe('none');
  });

  it('shows it again when a second store comes', () => {
    const w = simWorld({ terrain: 'grass', size: 96 });
    depotWith(w, {}, { x: 20, y: 20 });
    const bar = barOn(w);
    depotWith(w, {}, { x: 60, y: 60 });
    const shown = w.stores.selected!;
    bar.update(w.stores.withGrid(shown), w.stores.label(shown), w.stores.totals(), 0, 0, 2);
    expect(storeButton(bar).style.display).toBe('');
  });
});

describe('what is being bought', () => {
  const w = simWorld({ terrain: 'grass', size: 96 });
  depotWith(w, {}, { x: 20, y: 20 });
  let bar: ResourceBar;
  beforeEach(() => {
    bar = barOn(w);
  });
  const shown = w.stores.selected ?? w.stores.grid;
  const store = w.stores.withGrid(shown);
  // the week brought more food in than went out: the net is green
  beforeEach(() => {
    vi.spyOn(store, 'weeklyFlow').mockReturnValue({ produced: 10, consumed: 0 });
  });
  /** Show the bar again with this much being bought. */
  function updateBar(buying: Map<string, number>) {
    bar.refreshFlows();
    bar.update(store, w.stores.label(shown), w.stores.totals(), 0, 0, 1, buying);
  }
  /** A good's cell, the term around its icon and value. */
  const cell = (id: string) => (bar as unknown as { cells: Map<string, FakeEl> }).cells.get(id)!;
  const value = (id: string) => (cell(id).children[0] as FakeEl).children[1] as FakeEl;
  const tipOf = (id: string) => JSON.stringify(built.get(cell(id))!());

  it('marks in red what is being bought, with its cost a minute in the tip', () => {
    updateBar(new Map([['food', 120]]));
    expect(cell('food').classList.contains('buying')).toBe(true);
    expect(tipOf('food')).toContain(fmtMoney(120));
  });

  it('shows its value red though the weekly net is positive, and the cost in the tip only while it is bought', () => {
    updateBar(new Map());
    expect(value('food').classList.contains('good')).toBe(true);
    updateBar(new Map([['food', 120]]));
    expect(value('food').classList.contains('red')).toBe(true);
    expect(value('food').classList.contains('good')).toBe(false);
    updateBar(new Map());
    expect(cell('food').classList.contains('buying')).toBe(false);
    expect(value('food').classList.contains('red')).toBe(false);
    expect(value('food').classList.contains('good')).toBe(true);
    expect(tipOf('food')).not.toContain(fmtMoney(120));
  });

  it('marks only the goods bought', () => {
    updateBar(new Map([['food', 120]]));
    expect(cell('coal').classList.contains('buying')).toBe(false);
  });
});
