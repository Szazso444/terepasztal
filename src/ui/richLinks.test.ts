// Names and icons in a text are links: they survive next to each other, read back as plain words,
// become terms inside a tooltip, and every advice names what it is about by them.

import { afterEach, describe, expect, it } from 'vitest';
import { chipToken, linkToken } from '../sim/chipToken';
import { splitRich, stripRich } from './resTokens';
import { richText, plain, title } from './tooltipDoc';
import { bindLinks } from './richLinks';
import { adviceWords } from './adviceLine';
import type { Fix } from '../sim/supplyAdvice';

afterEach(() => bindLinks(null));

describe('a link in a text', () => {
  const iron = chipToken({ id: 'iron', amount: '12', short: true });
  const works = linkToken('worksDef', 'grinder', 'Stone: Grinder');

  it('stands beside chips and reads back as its name', () => {
    const parts = splitRich(`a ${iron} ← ${works}.`);
    expect(parts).toEqual([
      'a ',
      { id: 'iron', amount: '12', short: true },
      ' ← ',
      { link: 'worksDef', to: 'grinder', name: 'Stone: Grinder' },
      '.',
    ]);
    expect(stripRich(`${iron} ← ${works}`)).toBe('12 iron ← Stone: Grinder');
  });

  it('opens what it names inside a tooltip', () => {
    bindLinks({
      knows: () => true,
      res: () => null,
      tip: (kind, to) => [title(`${kind} ${to}`)],
      go: () => false,
    });
    const parts = richText(works);
    expect(plain(parts)).toBe('Stone: Grinder');
    const t = parts[0];
    if (typeof t === 'string' || !('term' in t)) throw new Error('no term');
    expect(t.tip()).toEqual([title('worksDef grinder')]);
  });
});

describe('an advice', () => {
  const at = { id: 5, x: 1, y: 1, name: 'Yard 2' };
  const fixes: Fix[] = [
    { kind: 'haul', at },
    { kind: 'serve', at, train: 3, name: 'Train 3' },
    { kind: 'build', maker: 'works', defId: 'grinder' },
    { kind: 'more', maker: 'station', defId: 'quarry' },
    { kind: 'buy', good: 'iron', units: 3, money: 9 },
    { kind: 'sell', good: 'wheat', units: 3, money: 9 },
    { kind: 'wait', days: 2 },
    { kind: 'wait', days: null },
  ];

  it('is a short line with a picture of the good in it, never a sentence', () => {
    for (const fix of fixes) {
      const { text } = adviceWords({
        good: 'iron',
        have: 1,
        perDay: 0,
        daysLeft: null,
        makers: [],
        fix,
      });
      expect(splitRich(text).some((p) => typeof p === 'object' && 'id' in p)).toBe(true);
      expect(text).not.toMatch(/[.!?]$/);
      expect(stripRich(text).split(' ').length).toBeLessThanOrEqual(9);
    }
  });
});
