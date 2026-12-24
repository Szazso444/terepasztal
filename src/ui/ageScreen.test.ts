import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgeSnapshot } from '../sim/ages';
import { STR } from '../strings';
import { ageNews } from './ageNews';
import { AgeScreen } from './ageScreen';
import { ageName, fmtGoal, levelLine, newsLines } from './ageTooltip';
import { servedGoal, serving } from '../testing/ageSnapshots';
import { footerLayout } from './kit';

// the buttons play a sound when clicked; the context that plays it is a browser's
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/** The little of an element the screen and the kit's builders use. */
class FakeEl {
  className = '';
  textContent = '';
  innerHTML = '';
  draggable = true;
  attrs = new Map<string, string>();
  children: (FakeEl | string)[] = [];
  constructor(readonly tagName: string) {}
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  append(...c: (FakeEl | string)[]) {
    this.children.push(...c);
  }
  replaceChildren(...c: (FakeEl | string)[]) {
    this.children = c;
  }
  addEventListener() {}
  text(): string {
    return (
      this.textContent + this.children.map((c) => (c instanceof FakeEl ? c.text() : c)).join('')
    );
  }
  get all(): FakeEl[] {
    return this.children
      .filter((c): c is FakeEl => c instanceof FakeEl)
      .flatMap((c) => [c, ...c.all]);
  }
}

/** Residents enough for the Diesel goal and no more. */
const DIESEL: AgeSnapshot = serving(1);

describe('AgeScreen', () => {
  const economy = { tier: 0, ageReady: true };
  const enterNextAge = vi.fn();
  const close = vi.fn();
  const toast = vi.fn();
  let screen: AgeScreen;

  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeEl(tag),
      createTextNode: (t: string) => t,
    });
    economy.tier = 0;
    economy.ageReady = true;
    enterNextAge.mockReset().mockReturnValue({ ok: true });
    close.mockReset();
    toast.mockReset();
    screen = new AgeScreen(economy, () => DIESEL, { enterNextAge }, { close }, toast);
  });
  afterEach(() => vi.unstubAllGlobals());

  const body = () => (screen.root as unknown as FakeEl).text();
  const primary = () => {
    const layout = footerLayout(screen.frameFooter(), false, () => {}, true)!;
    return layout.right[0];
  };

  it('is the age that waits: its name for the title, entering it for the primary action', () => {
    screen.onOpen();
    expect(screen.title).toBe(ageName('diesel'));
    expect(primary()).toMatchObject({ label: STR.ages.enter(ageName('diesel')), primary: true });
    expect(primary().disabled).toBe(false);
    economy.tier = 2;
    screen.refresh();
    // Nuclear is hidden: Magnetic is the age after Electric
    expect(screen.title).toBe(ageName('magnetic'));
    expect(primary().label).toBe(STR.ages.enter(ageName('magnetic')));
  });

  it('leaves the age waiting on Later, as it does on Back from the screen it stands on', () => {
    const lay = (stacked: boolean) =>
      footerLayout(screen.frameFooter(), stacked, () => {}, true)!.left.map((a) => a.label);
    expect(lay(false)).toEqual([STR.ages.screen.later]);
    expect(lay(true)).toEqual([STR.kit.back, STR.ages.screen.later]);
    const [later] = footerLayout(screen.frameFooter(), false, () => {}, true)!.left;
    later.onClick();
    expect(close).toHaveBeenCalledTimes(1);
    expect(enterNextAge).not.toHaveBeenCalled();
  });

  it('shows the goals that were met and what the age brings', () => {
    screen.onOpen();
    const text = body();
    const { level, target } = servedGoal(1);
    expect(text).toContain(STR.ages.served.name(level));
    expect(text).toContain(`${fmtGoal('served', target)} / ${fmtGoal('served', target)}`);
    expect(text).toContain(STR.ages.screen.lead);
    const lines = newsLines(ageNews(1));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(text).toContain(l.label.split('{list}')[0]);
      for (const t of l.things) expect(text).toContain(t.name);
    }
  });

  it('says how far the buildings rise, where the age raises them', () => {
    economy.tier = 1;
    screen.onOpen();
    expect(body()).toContain(levelLine(ageNews(2).level));
  });

  it('offers no hidden age: after the last shown age nothing waits, from any tier', () => {
    for (const tier of [3, 4, 5]) {
      economy.tier = tier;
      screen.onOpen();
      const names = [ageName('nuclear'), ageName('hyper')];
      expect(names).not.toContain(screen.title);
    }
    economy.tier = 4;
    expect(screen.frameFooter().actions).toEqual([]);
  });

  it('says how far the buildings rise in Magnetic, where it opens the levels of the hidden ages', () => {
    economy.tier = 2;
    screen.onOpen();
    expect(body()).toContain(levelLine(ageNews(4).level));
    expect(ageNews(4).level).toBe(6);
  });

  it('puts the focus on its primary action, so Enter enters the age', () => {
    expect(screen.focusPrimary).toBe(true);
    expect(screen.formKeys).toBe(true);
  });

  it('enters the age and closes on the primary action', () => {
    screen.onOpen();
    primary().onClick();
    expect(enterNextAge).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it('says why when the age cannot be entered after all', () => {
    enterNextAge.mockReturnValue({ ok: false, message: STR.ages.notReady });
    screen.onOpen();
    primary().onClick();
    expect(close).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(STR.ages.notReady, 'warn');
  });

  it('closes itself once no age is left to enter, and Enter is off meanwhile', () => {
    screen.onOpen();
    economy.ageReady = false;
    expect(primary().disabled).toBe(true);
    screen.refresh();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe('AgeScreen tells the game when the age is entered', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeEl(tag),
      createTextNode: (t: string) => t,
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const run = (result: { ok: boolean; message?: string }) => {
    const order: string[] = [];
    const screen = new AgeScreen(
      { tier: 0, ageReady: true },
      () => DIESEL,
      { enterNextAge: () => result as never },
      { close: () => order.push('close') },
      () => order.push('toast'),
      () => order.push('entered'),
    );
    const layout = footerLayout(screen.frameFooter(), false, () => {}, true)!;
    layout.right[0].onClick();
    return order;
  };
  it('after the screen is closed (its hold on the clock is let go first)', () => {
    expect(run({ ok: true })).toEqual(['close', 'entered']);
  });
  it('not at all when the age was refused', () => {
    expect(run({ ok: false, message: 'no' })).toEqual(['close', 'toast']);
  });
});
