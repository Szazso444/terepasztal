import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shownCargo } from './resourceOrder';
import type { AtlasRegistry } from '../engine/atlas';
import { WAGONS } from '../gacha/items';
import { cargoName, cargoWord } from '../sim/cargo';
import { setLanguage, STR } from '../strings';
import { chipEl } from './resIcon';
import { chipToken, stripRich } from './resTokens';
import { rosterCard } from './rosterView';
import { icon, res, text, title } from './tooltipDoc';
import { renderParts, renderTip } from './tooltipRender';
import { amounts } from './tooltipContent';
import { vehicleProperties } from './vehicleProperties';

// the panels' buttons play a sound; the context that plays it is a browser's
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
// a sprite is painted on a canvas in the browser: here it is an element, a picture only for a
// frame the atlas has
vi.mock('./spritePreview', async (orig) => ({
  ...(await orig<typeof import('./spritePreview')>()),
  spriteImg: (atlas: AtlasRegistry, frame: string) =>
    document.createElement(atlas.has(frame) ? 'img' : 'span'),
}));

/** The little of an element the helpers build with. */
class FakeEl {
  className = '';
  textContent = '';
  title = '';
  draggable = false;
  attrs = new Map<string, string>();
  style: Record<string, string> = {};
  children: (FakeEl | string)[] = [];
  classList = { add: () => {}, toggle: () => {} };
  constructor(readonly tagName: string) {}
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  append(...c: (FakeEl | string)[]) {
    this.children.push(...c);
  }
  addEventListener() {}
}

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeEl(tag.toUpperCase()),
    createTextNode: (t: string) => t,
    // where `setLanguage` writes the page's language
    documentElement: { lang: '' },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setLanguage('en');
});

const atlas = { has: () => true } as unknown as AtlasRegistry;
const bare = { has: () => false } as unknown as AtlasRegistry;

/** What is written where an eye reads it. */
function written(n: unknown): string {
  if (typeof n === 'string') return n;
  const e = n as FakeEl;
  return e.textContent + e.children.map(written).join('');
}
/** What the pictures are called to a screen reader. */
function pictureNames(n: unknown): string[] {
  if (typeof n === 'string') return [];
  const e = n as FakeEl;
  const own = e.tagName === 'IMG' ? [e.attrs.get('alt') ?? ''] : [];
  return [...own, ...e.children.flatMap(pictureNames)];
}
const tipOf = (...doc: Parameters<typeof renderTip>[0]) => ({
  words: written({ textContent: '', children: renderTip(doc, atlas) }),
  names: pictureNames({ tagName: 'DIV', children: renderTip(doc, atlas) }),
});

describe('a resource in a chip', () => {
  it('named in a sentence is its picture alone, which carries the name', () => {
    for (const lang of ['en', 'hu'] as const) {
      setLanguage(lang);
      const chip = chipEl({ id: 'wheat', amount: '', short: false }, atlas);
      expect(written(chip), lang).toBe('');
      expect(pictureNames(chip), lang).toEqual([cargoName('wheat')]);
    }
  });

  it('with an amount is the number and the named picture', () => {
    const chip = chipEl({ id: 'wood', amount: '30', short: false }, atlas);
    expect(written(chip)).toBe('30');
    expect(pictureNames(chip)).toEqual([cargoName('wood')]);
  });

  it('is written in words only where there is no picture', () => {
    expect(written(chipEl({ id: 'wood', amount: '30', short: false }, bare))).toBe('30 wood');
    expect(written(chipEl({ id: 'wheat', amount: '', short: false }, bare))).toBe('wheat');
  });
});

describe('a resource in a tooltip', () => {
  it('is its picture, never its word, in either language', () => {
    for (const lang of ['en', 'hu'] as const) {
      setLanguage(lang);
      const tip = tipOf(text(res('wood'), ' ', ...amounts({ stone: 10 })));
      expect(tip.words.toLowerCase(), lang).not.toContain(cargoName('wood').toLowerCase());
      expect(tip.words.toLowerCase(), lang).not.toContain(cargoName('stone').toLowerCase());
      expect(tip.words, lang).toContain('10');
      expect(tip.names, lang).toEqual([cargoName('wood'), cargoName('stone')]);
    }
  });

  it('beside its own name is a picture a screen reader passes over', () => {
    const tip = tipOf(title(icon('wood', ''), cargoName('wood')));
    expect(tip.words).toBe(cargoName('wood'));
    expect(tip.names.filter(Boolean)).toEqual([]);
  });

  it('stands as its word where the atlas has no picture of it', () => {
    const nodes = renderTip([text(res('wood'))], bare);
    expect(written({ textContent: '', children: nodes })).toBe(cargoName('wood').toLowerCase());
  });

  it('keeps its name on a page that lists resources', () => {
    const nodes = renderParts([res('wood')], atlas, true);
    expect(written({ textContent: '', children: nodes })).toBe(cargoName('wood').toLowerCase());
  });
});

describe('the goods a wagon takes', () => {
  it('are tokens for their icons in its card and its data sheet, never words', () => {
    const token = (id: string) => chipToken({ id, amount: '', short: false });
    for (const lang of ['en', 'hu'] as const) {
      setLanguage(lang);
      for (const w of WAGONS) {
        const lines = [
          ...rosterCard({ defId: w.id, kind: 'wagon', level: 1 }, null, 1).lines,
          ...vehicleProperties(w.id),
        ];
        for (const id of shownCargo(w.accepts ?? [])) {
          expect(lines.join('\n'), `${lang} ${w.id}`).toContain(token(id));
          // read back as words, a line names the good; as sent to the screen it does not
          expect(lines.map(stripRich).join('\n'), `${lang} ${w.id}`).toContain(cargoWord(id));
        }
      }
    }
  });
});

describe('a good named on the bar and in a short line', () => {
  it('is a token for its icon in either language', () => {
    for (const lang of ['en', 'hu'] as const) {
      setLanguage(lang);
      for (const [line, ids] of [
        [STR.res.famine, ['wheat']],
        [STR.depot.cartLine('water', 40), ['water']],
        [STR.res.info.wheat, ['wheat', 'food']],
      ] as const)
        for (const id of ids) expect(line, `${lang} ${line}`).toContain(`\uE000${id}:`);
    }
  });
});
