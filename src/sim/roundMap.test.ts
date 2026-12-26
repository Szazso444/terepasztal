import { describe, it, expect } from 'vitest';
import { Rng } from '../engine/rng';
import { RoundMap } from './roundMap';

describe('RoundMap', () => {
  it('reads as a Map cleared and filled again does, round after round', () => {
    const rng = new Rng(5);
    const got = new RoundMap<number>();
    const want = new Map<number, number>();
    for (let round = 0; round < 300; round++) {
      got.clear();
      want.clear();
      const n = Math.floor(rng.next() * 30);
      for (let i = 0; i < n; i++) {
        const key = Math.floor(rng.next() * 40);
        got.set(key, round + i);
        want.set(key, round + i);
      }
      expect([...got.keys()]).toEqual([...want.keys()]);
      for (let key = 0; key < 40; key++) {
        expect(got.has(key)).toBe(want.has(key));
        expect(got.get(key)).toBe(want.get(key));
      }
    }
  });

  it('holds nothing before it is first filled', () => {
    const map = new RoundMap<number>();
    expect(map.has(0)).toBe(false);
    expect([...map.keys()]).toEqual([]);
  });
});
