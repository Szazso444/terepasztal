import { describe, expect, it } from 'vitest';
import type { PowerGrid } from '../sim/power';
import { PowerLines } from './powerLines';

const grid = (live: boolean[]) =>
  ({
    edges: () => live.map((l, i) => ({ a: { i }, b: { i: i + 1 }, live: l })),
  }) as unknown as PowerGrid;

const lines = () => new PowerLines((n) => ({ x: (n as unknown as { i: number }).i * 64, y: 0 }));

describe('PowerLines sparks', () => {
  it('shows three sparks per live wire and none on a dead one', () => {
    const p = lines();
    p.rebuild(grid([true, false, true]));
    p.update(1 / 60);
    expect(p.sparkCount).toBe(6);
  });

  it('reuses its sprites from frame to frame instead of making new ones', () => {
    const p = lines();
    p.rebuild(grid([true, true]));
    p.update(1 / 60);
    const first = [...p.root.children[1].children];
    for (let f = 0; f < 30; f++) p.update(1 / 60);
    expect(p.root.children[1].children).toEqual(first);
  });

  it('hides the sparks of a wire that went dead', () => {
    const p = lines();
    p.rebuild(grid([true, true]));
    p.update(1 / 60);
    p.rebuild(grid([false, true]));
    p.update(1 / 60);
    expect(p.sparkCount).toBe(3);
    p.rebuild(grid([false, false]));
    p.update(1 / 60);
    expect(p.sparkCount).toBe(0);
  });

  it('puts each spark on a whole pixel', () => {
    const p = lines();
    p.rebuild(grid([true]));
    p.update(0.37);
    for (const s of p.root.children[1].children) {
      expect(Number.isInteger(s.x)).toBe(true);
      expect(Number.isInteger(s.y)).toBe(true);
    }
  });
});
