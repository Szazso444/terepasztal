import { describe, expect, it } from 'vitest';
import { MAX_ANIMALS, MAX_BIRDS, lotOf } from './ambientLife';

describe('ambient life', () => {
  it('is derived from the structure and its salt alone, the same on every run', () => {
    for (const id of ['s1', 'farm-7', 'x'.repeat(40)])
      for (let salt = 0; salt < 20; salt++) {
        const a = lotOf(id, salt);
        expect(a).toBe(lotOf(id, salt));
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThan(1);
      }
    expect(lotOf('a', 1)).not.toBe(lotOf('b', 1));
  });

  it('keeps its counts small', () => {
    expect(MAX_BIRDS).toBeLessThanOrEqual(8);
    expect(MAX_ANIMALS).toBeLessThanOrEqual(24);
  });
});
