import { describe, expect, it } from 'vitest';
import { goodsText } from './goodsText';

describe('the text of a goods marker', () => {
  it('is whole units with the cargo named, never a fraction, never zero', () => {
    for (const a of [0.1, 0.5, 1, 1.4, 6.6, 7, 9.95, 18, 120.4]) {
      const t = goodsText(true, a, 'wheat');
      expect(t).toMatch(/^\+[1-9]\d* wheat$/);
    }
    expect(goodsText(true, 6.6, 'wheat')).toBe('+7 wheat');
    expect(goodsText(false, 3, 'coal')).toBe('-3 coal');
  });
});
