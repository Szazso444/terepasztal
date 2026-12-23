import { describe, expect, it } from 'vitest';
import { Graphics } from 'pixi.js';
import type { PowerGrid, PowerNode } from '../sim/power';
import { PowerLines, spanWires, wireAt, type Ground } from './powerLines';

const flat: Ground = (n) => ({ x: (n.x - n.y) * 32, y: (n.x + n.y) * 16 });
const axis = () => 'x' as const;
const pole = (x: number, y = 0): PowerNode => ({ x, y, plant: false });
const pylon = (x: number, y = 0): PowerNode => ({ x, y, plant: false, pylon: true });
const plant = (x: number, y = 0): PowerNode => ({ x, y, plant: true, w: 2, h: 2 });

describe('wires of a span', () => {
  it('hangs two wires between poles and seven from a pylon', () => {
    expect(spanWires(pole(0), pole(2), flat, axis)).toHaveLength(2);
    expect(spanWires(pylon(0), pylon(8), flat, axis)).toHaveLength(7);
    expect(spanWires(pylon(0), plant(3), flat, axis)).toHaveLength(7);
    expect(spanWires(plant(0), pole(3), flat, axis)).toHaveLength(2);
  });

  it('sags 4 % of its length in the middle and meets its ends', () => {
    for (const w of spanWires(pylon(0), pylon(8, 3), flat, axis)) {
      const length = Math.hypot(w.to.x - w.from.x, w.to.y - w.from.y);
      expect(wireAt(w, 0.5).y - (w.from.y + w.to.y) / 2).toBeCloseTo(0.04 * length);
      expect(wireAt(w, 0)).toEqual(w.from);
      expect(wireAt(w, 1)).toEqual(w.to);
    }
  });

  it('ties the pylon wires at the arm heights, the earth wire on top', () => {
    const [a] = [pylon(0)];
    const tied = spanWires(a, pylon(8), flat, axis).map((w) => w.from);
    const earth = tied.pop()!;
    expect(earth.y).toBeCloseTo(flat(a).y - 17 * 6.28);
    expect(tied.every((p) => p.y > earth.y)).toBe(true);
  });

  it('ends at a plant on the side of its roof that faces the line', () => {
    const house = plant(10);
    const west = spanWires(pylon(6), house, flat, axis).map((w) => w.to);
    const east = spanWires(pylon(14), house, flat, axis).map((w) => w.to);
    expect(east[6].x).toBeGreaterThan(west[6].x);
  });
});

describe('PowerLines', () => {
  const grid = (edges: { a: PowerNode; b: PowerNode; live: boolean }[]) =>
    ({
      edges: () => edges.map((e) => ({ ...e, hv: !!(e.a.pylon || e.b.pylon) })),
    }) as unknown as PowerGrid;

  it('draws on a rebuild only, and clears what is gone', () => {
    const lines = new PowerLines(flat);
    const g = lines.root.children[0] as Graphics;
    lines.rebuild(grid([{ a: pole(0), b: pole(2), live: true }]));
    expect(g.context.instructions.length).toBeGreaterThan(0);
    const drawn = g.context.instructions.length;
    lines.update(1);
    expect(g.context.instructions.length).toBe(drawn);
    lines.rebuild(grid([]));
    expect(g.context.instructions.length).toBe(0);
  });
});
