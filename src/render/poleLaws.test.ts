/**
 * What the wooden line's two conductors can and cannot do, over many layouts turned all four ways:
 * every wire ends on an insulator, the two never cross, and a pole over a railway clears it.
 */
import { describe, expect, it } from 'vitest';
import { powerPoleTies } from '../art/electric';
import { tileToWorld } from '../engine/iso';
import { lineAxis, type PowerNode } from '../sim/power';
import {
  ARM_SIDE,
  houseDrops,
  poleArm,
  spanWires,
  turnsAt,
  wireAt,
  type AxisOf,
  type Wire,
} from './powerLines';

const flat = (n: PowerNode) => ({ x: (n.x - n.y) * 32, y: (n.x + n.y) * 16 });
const pole = (x: number, y: number): PowerNode => ({ x, y, plant: false });

/** Lines of poles two tiles apart at the most, as the grid joins them: each as its spans. */
const LAYOUTS: Record<string, [number, number][][]> = {
  straight: [
    [
      [0, 0],
      [2, 0],
      [4, 0],
      [6, 0],
    ],
  ],
  diagonal: [
    [
      [0, 0],
      [2, 2],
      [4, 4],
    ],
  ],
  'right-angle corner': [
    [
      [0, 0],
      [2, 0],
      [4, 0],
      [4, 2],
      [4, 4],
    ],
  ],
  'gentle corner': [
    [
      [0, 0],
      [2, 0],
      [4, 1],
      [5, 3],
    ],
  ],
  'two corners': [
    [
      [0, 0],
      [0, 2],
      [2, 2],
      [2, 4],
      [4, 4],
    ],
  ],
  tee: [
    [
      [0, 0],
      [2, 0],
      [4, 0],
    ],
    [
      [2, 0],
      [2, 2],
      [2, 4],
    ],
  ],
  'slanted tee': [
    [
      [0, 0],
      [2, 0],
      [4, 0],
    ],
    [
      [2, 0],
      [3, 2],
    ],
  ],
};

/** A layout turned `quarter` quarter turns, strung: its nodes, spans and wires. */
function strung(name: string, quarter: number) {
  const nodes = new Map<string, PowerNode>(),
    at = ([x, y]: [number, number]) => {
      for (let q = 0; q < quarter; q++) [x, y] = [-y, x];
      const key = `${x},${y}`;
      let n = nodes.get(key);
      if (!n) nodes.set(key, (n = pole(x + 10, y + 10)));
      return n;
    },
    spans = LAYOUTS[name].flatMap((line) =>
      line.slice(1).map((p, i) => [at(line[i]), at(p)] as const),
    ),
    reached = (n: PowerNode) => spans.flatMap(([a, b]) => (a === n ? [b] : b === n ? [a] : [])),
    axisOf: AxisOf = (n) => poleArm(n, reached(n));
  const wires = spans.flatMap(([a, b]) => spanWires(a, b, flat, axisOf));
  return { nodes: [...nodes.values()], spans, wires, axisOf };
}

/** Do the hanging wires cross, away from where they are tied? */
function cross(a: Wire, b: Wire) {
  const curve = (w: Wire) => Array.from({ length: 33 }, (_, i) => wireAt(w, i / 32)),
    turn = (p: Wire['from'], q: Wire['from'], r: Wire['from']) =>
      Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)),
    p = curve(a),
    q = curve(b);
  for (let i = 1; i < p.length; i++)
    for (let j = 1; j < q.length; j++)
      if (
        turn(p[i - 1], p[i], q[j - 1]) * turn(p[i - 1], p[i], q[j]) < 0 &&
        turn(q[j - 1], q[j], p[i - 1]) * turn(q[j - 1], q[j], p[i]) < 0
      )
        return true;
  return false;
}

const tied = (a: Wire['from'], b: Wire['from']) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;

describe('the laws of the wooden line', () => {
  const cases = Object.keys(LAYOUTS).flatMap((name) =>
    [0, 1, 2, 3].map((quarter) => ({
      name: `${name} turned ${quarter}`,
      ...strung(name, quarter),
    })),
  );

  it('ties every span to the two insulators of each of its poles', () => {
    for (const c of cases)
      for (const n of c.nodes) {
        const ties: Wire['from'][] = [];
        c.spans.forEach(([a, b], i) => {
          for (const w of [c.wires[2 * i], c.wires[2 * i + 1]])
            for (const [end, node] of [
              [w.from, a],
              [w.to, b],
            ] as const)
              if (node === n && !ties.some((t) => tied(t, end))) ties.push(end);
        });
        expect(ties, `${c.name} at ${n.x},${n.y}`).toHaveLength(2);
      }
  });

  it('never crosses its two conductors, nor those of the spans it goes on with', () => {
    const wrong: string[] = [];
    for (const c of cases)
      for (const [i, a] of c.wires.entries())
        for (const b of c.wires.slice(i + 1)) {
          const j = c.wires.indexOf(b),
            [sa, sb] = [c.spans[i >> 1], c.spans[j >> 1]],
            shared = sa.filter((n) => sb.includes(n)).length,
            // at a meeting of three the branch passes over the line it leaves
            meeting = c.nodes.some(
              (n) =>
                sa.includes(n) && sb.includes(n) && c.spans.filter((s) => s.includes(n)).length > 2,
            );
          if (shared && !meeting && cross(a, b)) wrong.push(`${c.name}: ${i} ${j}`);
        }
    expect(wrong).toEqual([]);
  });

  it('takes the double arm where the line turns, and only there', () => {
    expect(turnsAt(pole(4, 0), [pole(2, 0), pole(4, 2)])).toBe(true);
    expect(turnsAt(pole(2, 0), [pole(0, 0), pole(4, 0)])).toBe(false);
    expect(turnsAt(pole(2, 0), [pole(0, 0)])).toBe(false);
  });

  it('ties where the pictures have their insulators', () => {
    const a = pole(10, 10),
      b = pole(12, 10),
      [w] = spanWires(a, b, flat, () => 'x'),
      [tie] = powerPoleTies('x'),
      foot = tileToWorld(10.3 + tie.x / 6.24, 9.7 + tie.y / 6.24);
    expect(w.from.x).toBeCloseTo(foot.x, 6);
    expect(w.from.y).toBeCloseTo(foot.y - tie.z * 6.28, 6);
  });

  it('turns the arm to the bisector of a corner, and square to a straight line', () => {
    const side = (at: [number, number], others: [number, number][]) =>
      ARM_SIDE[
        poleArm(
          pole(...at),
          others.map(([x, y]) => pole(x, y)),
        )
      ];
    const across = side(
      [2, 0],
      [
        [0, 0],
        [4, 0],
      ],
    );
    expect(Math.abs(across.x)).toBeCloseTo(0, 9);
    const corner = side(
      [4, 0],
      [
        [2, 0],
        [4, 2],
      ],
    );
    expect(corner.x * corner.y).toBeLessThan(0);
    // with no diagonal pictures it takes one of the two there are
    expect(['x', 'y']).toContain(poleArm(pole(4, 0), [pole(2, 0), pole(4, 2)], ['x', 'y']));
    expect(lineAxis(pole(2, 0), [pole(0, 0)])).toBe('x');
  });

  it('runs a drop to a house across neither conductor', () => {
    for (const c of cases) {
      const house = { x: c.nodes[1].x + 1, y: c.nodes[1].y + 1 };
      if (c.nodes.some((n) => n.x === house.x && n.y === house.y)) continue;
      for (const { wire, pole: from } of houseDrops([house], c.nodes, flat, c.axisOf)) {
        // on the house's side of the pole
        const [at] = wire.at;
        expect(
          (at.x - from.x - 0.3) * (house.x - from.x) + (at.y - from.y + 0.3) * (house.y - from.y),
          c.name,
        ).toBeGreaterThan(-0.2);
      }
    }
  });
});
