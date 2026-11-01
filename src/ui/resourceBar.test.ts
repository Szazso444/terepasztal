import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtlasRegistry } from '../engine/atlas';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { depotWith } from '../testing/storeFixtures';
import type { Tooltip } from './tooltip';
import { ResourceBar } from './resourceBar';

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
