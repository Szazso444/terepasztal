import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import type { PowerGrid, PowerNode } from '../sim/power';
import { PowerLines, poleShift, spanWires, wireAt, type Ground, type Wire } from './powerLines';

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

  it('runs three leads to a Battery from one side of the pylon, none crossing', () => {
    const battery: PowerNode = { x: 6, y: 6, plant: false, battery: true },
      cross = (p: Wire, q: Wire) => {
        const turn = (a: { x: number; y: number }, b: typeof a, c: typeof a) =>
          Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
        return (
          turn(p.from, p.to, q.from) * turn(p.from, p.to, q.to) < 0 &&
          turn(q.from, q.to, p.from) * turn(q.from, q.to, p.to) < 0
        );
      };
    for (const [x, y] of [
      [6, 1],
      [1, 6],
      [1, 1],
      [11, 2],
    ]) {
      const wires = spanWires(pylon(x, y), battery, flat, axis);
      expect(wires).toHaveLength(3);
      expect(new Set(wires.map((w) => w.side)).size).toBe(1);
      expect(new Set(wires.map((w) => `${w.to.x},${w.to.y}`)).size).toBe(3);
      for (const a of wires) for (const b of wires) if (a !== b) expect(cross(a, b)).toBe(false);
      // told the other way round it is the same three wires
      expect(spanWires(battery, pylon(x, y), flat, axis).map((w) => w.from)).toEqual(
        wires.map((w) => w.to),
      );
    }
  });

  it('keeps each side of a pylon line in order into a plant’s gantry', () => {
    const wires = spanWires(pylon(2), plant(9), flat, axis).filter((w) => w.kind === 'high');
    for (const side of [-1, 1]) {
      const own = wires.filter((w) => w.side === side),
        order = (p: 'from' | 'to') =>
          [...own.keys()].sort((i, j) => own[i][p].y - own[j][p].y).join();
      expect(order('to')).toBe(order('from'));
    }
  });

  it('moves poles one above the other apart on screen', () => {
    for (let x = 0; x < 9; x++)
      for (const k of [1, 2, 3, 4])
        expect(Math.abs(poleShift(x + k, 3 + k) - poleShift(x, 3))).toBeGreaterThanOrEqual(4);
  });

  it('ends at a plant on the side that faces the line', () => {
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

  it('strings the wires in the object layer on a rebuild, and takes down what is gone', () => {
    const layer = new Container(),
      lines = new PowerLines(layer, flat);
    lines.rebuild(grid([{ a: pylon(0), b: pylon(8), live: true }]));
    const hung = [...layer.children];
    expect(hung.length).toBeGreaterThan(2);
    // sorted along the line, not all over everything
    expect(new Set(hung.map((c) => c.zIndex)).size).toBeGreaterThan(2);
    lines.update(1);
    expect(layer.children).toEqual(hung);
    lines.rebuild(grid([]));
    expect(layer.children).toHaveLength(0);
  });
});
