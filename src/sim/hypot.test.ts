import { describe, it, expect } from 'vitest';
import { Rng } from '../engine/rng';
import { hypot2 } from './hypot';

describe('hypot2', () => {
  it('returns the very bits Math.hypot does', () => {
    const rng = new Rng(11);
    const odd = [0, -0, 1, -1, 0.02, 1e-9, 1e-308, 5e-324, 1e308, Infinity, -Infinity, NaN, 3, 4];
    const draw = () => (rng.next() - 0.5) * 10 ** Math.floor(rng.next() * 12 - 6);
    const pairs: [number, number][] = [];
    for (const a of odd) for (const b of odd) pairs.push([a, b]);
    for (let i = 0; i < 200_000; i++) pairs.push([draw(), draw()]);
    const off = pairs.filter(([a, b]) => !Object.is(hypot2(a, b), Math.hypot(a, b)));
    expect(off.slice(0, 5)).toEqual([]);
  });
});
