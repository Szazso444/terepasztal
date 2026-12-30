import { describe, expect, it } from 'vitest';
import { Container, Texture } from 'pixi.js';
import { depthKey } from '../engine/iso';
import {
  PLANT_WALLS,
  plantBracketTies,
  plantWalls,
  pylonTapBehind,
  TAKEOFF,
} from '../art/electric';
import type { AtlasRegistry } from '../engine/atlas';
import { MAST, POLE_LINES } from '../art/electric';
import { lineAxis, type PowerGrid, type PowerNode } from '../sim/power';
import {
  PowerLines,
  houseDrops,
  TALL_ARM_M,
  poleShift,
  gantry,
  gantryTiles,
  takeoffFaults,
  spanWires,
  veiled,
  withoutSecondFeeds,
  wireAt,
  type Ground,
  type Wire,
  liesOn,
} from './powerLines';
import type { StrokeMesh } from './wireStroke';

const flat: Ground = (n) => ({ x: (n.x - n.y) * 32, y: (n.x + n.y) * 16 });
const axis = () => 'x' as const;
const pole = (x: number, y = 0): PowerNode => ({ x, y, plant: false });
const pylon = (x: number, y = 0): PowerNode => ({ x, y, plant: false, pylon: true });
const plant = (x: number, y = 0): PowerNode => ({ x, y, plant: true, w: 2, h: 2 });

describe('wires of a span', () => {
  it('hangs two wires between poles and seven between pylons', () => {
    expect(spanWires(pole(0), pole(2), flat, axis)).toHaveLength(2);
    expect(spanWires(pylon(0), pylon(8), flat, axis)).toHaveLength(7);
    expect(spanWires(pylon(0), plant(3), flat, axis)).toHaveLength(3);
    expect(spanWires(plant(0), pole(3), flat, axis)).toHaveLength(2);
  });

  it('sags 4 % of its length in the middle and meets its ends', () => {
    for (const w of spanWires(pylon(0), pylon(8, 3), flat, axis)) {
      // the earth wire hangs tauter than the phases
      const sag = w.kind === 'earth' ? 0.01 : 0.04;
      const length = Math.hypot(w.to.x - w.from.x, w.to.y - w.from.y);
      expect(wireAt(w, 0.5).y - (w.from.y + w.to.y) / 2).toBeCloseTo(sag * length);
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

  it('takes the wires to a Battery off the low arm on its side, thinner than the trunk', () => {
    const battery: PowerNode = { x: 6, y: 6, plant: false, battery: true },
      post = pylon(1, 6),
      wires = spanWires(post, battery, flat, axis),
      lowest = Math.min(...spanWires(post, pylon(9, 6), flat, axis).map((w) => -w.from.y));
    for (const w of wires) {
      expect(w.kind).toBe('tap');
      // tied out towards the Battery, and well under the lowest trunk wire
      expect(w.at[0].x).toBeGreaterThan(post.x);
      expect(flat(post).y - w.from.y).toBeLessThan(lowest + flat(post).y);
    }
  });

  it('brings three leads down to a plant’s take-off, on the side that faces the line', () => {
    for (const post of [pylon(2), pylon(16), pylon(10, 8)]) {
      const wires = spanWires(post, plant(9), flat, axis);
      expect(wires).toHaveLength(3);
      expect(new Set(wires.map((w) => `${w.to.x},${w.to.y}`)).size).toBe(3);
    }
    expect(spanWires(plant(9), pole(5), flat, axis)).toHaveLength(2);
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
    expect(east[1].x).toBeGreaterThan(west[1].x);
  });
});

describe('the drops to houses', () => {
  const houses = [
    { x: 1, y: 1 },
    { x: 3, y: 0 },
    { x: 9, y: 9 },
  ];

  it('go from the nearest pole within reach to each house, one each', () => {
    const drops = houseDrops(houses, [pole(0), pole(2), pole(4, 1)], flat, axis);
    // a pole behind a house gives it none: its wall there does not show
    expect(drops.map((d) => d.pole)).toEqual([pole(2), pole(4, 1)]);
    for (const { wire, pole: from } of drops) {
      // from the arm's height down to the gable
      expect(wire.kind).toBe('drop');
      expect(wire.from.y).toBeLessThan(flat(from).y - 30);
    }
    // on the bare front corner, 14 px over its foot and a little onto the wall towards the pole:
    // never where a window is
    for (const [i, { wire }] of drops.entries()) {
      const tile = flat({ ...houses[i], plant: false });
      expect(wire.to.y - tile.y).toBeCloseTo(11 - 14);
      expect(Math.abs(wire.to.x - tile.x - 5)).toBeCloseTo(2.5);
    }
  });

  it('do not cross where the arms of two poles stand differently', () => {
    const turned = (n: PowerNode) => (n.x === 0 ? ('x' as const) : ('y' as const));
    for (const [x, y] of [
      [2, 2],
      [2, -2],
      [-2, 2],
      [1, 2],
    ]) {
      const [p, q] = spanWires(pole(0), pole(x, y), flat, turned);
      const turn = (a: Wire['from'], b: Wire['from'], c: Wire['from']) =>
        Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      expect(
        turn(p.from, p.to, q.from) * turn(p.from, p.to, q.to) < 0 &&
          turn(q.from, q.to, p.from) * turn(q.from, q.to, p.to) < 0,
      ).toBe(false);
    }
  });
});

describe('the leads at a plant', () => {
  /** Where two hanging wires cross on the screen. */
  const crossings = (a: Wire, b: Wire) => {
    const curve = (w: Wire) => Array.from({ length: 33 }, (_, i) => wireAt(w, i / 32)),
      turn = (p: Wire['from'], q: Wire['from'], r: Wire['from']) =>
        Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)),
      p = curve(a),
      q = curve(b),
      out: Wire['from'][] = [];
    for (let i = 1; i < p.length; i++)
      for (let j = 1; j < q.length; j++)
        if (
          turn(p[i - 1], p[i], q[j - 1]) * turn(p[i - 1], p[i], q[j]) < 0 &&
          turn(q[j - 1], q[j], p[i - 1]) * turn(q[j - 1], q[j], p[i]) < 0
        )
          out.push(p[i]);
    return out;
  };
  const ways = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];

  it('cross neither each other nor the line going on, with the pylon any of eight ways', () => {
    const home: PowerNode = { x: 0, y: 0, plant: true, w: 2, h: 2 };
    for (const [dx, dy] of ways)
      for (const far of [4, 6]) {
        const post = pylon(dx * far + (dx > 0 ? 1 : 0), dy * far + (dy > 0 ? 1 : 0)),
          next = pylon(post.x + dx * 8, post.y + dy * 8),
          axisOf = (n: PowerNode) => lineAxis(n, n === post ? [home, next] : [post]),
          leads = spanWires(post, home, flat, axisOf, undefined, [home, next]),
          on = spanWires(post, next, flat, axisOf),
          middle = flat(post);
        expect(leads).toHaveLength(3);
        for (const lead of leads) {
          for (const other of leads)
            if (other !== lead) expect(crossings(lead, other), `${dx},${dy} at ${far}`).toEqual([]);
          // within the pylon's own crossarms a lead passes under the wires of the arms above
          for (const wire of on)
            for (const at of crossings(lead, wire))
              expect(Math.abs(at.x - middle.x), `${dx},${dy} at ${far}`).toBeLessThan(21);
        }
      }
  });
});

describe('a wire over a vehicle', () => {
  const body = { a: { x: 40, y: 13 }, b: { x: 60, y: 13 }, z: 0 };
  const stroke = {
    pts: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
    width: 1,
  };

  it('is thinner and half clear over it, and unbroken', () => {
    const cut = veiled(stroke, [body]);
    expect(cut.map((s) => s.width)).toEqual([1, 0.6, 1]);
    expect(cut[1].fade).toBe(0.5);
    for (let i = 1; i < cut.length; i++) expect(cut[i].pts[0]).toEqual(cut[i - 1].pts.at(-1));
    expect(cut[0].pts[0]).toEqual(stroke.pts[0]);
    expect(cut[2].pts.at(-1)).toEqual(stroke.pts[1]);
  });

  it('is left as it was where it crosses none', () => {
    expect(veiled(stroke, [{ ...body, a: { x: 40, y: 200 }, b: { x: 60, y: 200 } }])).toEqual([
      stroke,
    ]);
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

  it('says on update whether it strung the wires again, so the masts can follow the drops', () => {
    const lines = new PowerLines(new Container(), flat);
    lines.refresh();
    // nothing to string before the first grid
    expect(lines.update(1)).toBe(false);
    lines.rebuild(grid([{ a: pylon(0), b: pylon(8), live: true }]));
    expect(lines.update(1)).toBe(false);
    lines.refresh();
    expect(lines.update(1)).toBe(true);
    expect(lines.update(1)).toBe(false);
  });
});

describe('a line over the rails', () => {
  const grid = (edges: { a: PowerNode; b: PowerNode; live: boolean }[]) =>
    ({ edges: () => edges.map((e) => ({ ...e, hv: false })) }) as unknown as PowerGrid;

  it('stands on tall poles, and the others on low ones', () => {
    const lines = new PowerLines(new Container(), flat);
    lines.onTrack = (_, y) => y === 2;
    lines.rebuild(
      grid([
        { a: pole(0, 1), b: pole(0, 3), live: true },
        { a: pole(0, 3), b: pole(0, 5), live: true },
      ]),
    );
    expect([1, 3, 5].map((y) => lines.isTall(0, y))).toEqual([true, true, false]);
    const [low] = spanWires(pole(0, 1), pole(0, 3), flat, axis);
    const [high] = spanWires(pole(0, 1), pole(0, 3), flat, axis, () => TALL_ARM_M);
    expect((low.from.y - high.from.y) / 6.28).toBeCloseTo(TALL_ARM_M - 5.7, 6);
  });
});

describe('a pole line over a railway', () => {
  const grid = (edges: { a: PowerNode; b: PowerNode }[]) =>
    ({
      edges: () => edges.map((e) => ({ ...e, hv: false, live: true })),
    }) as unknown as PowerGrid;

  it('has its arms over the carrier wire, whichever way the rails run', () => {
    for (const way of ['x', 'y'] as const) {
      const at = (along: number, over: number) =>
          way === 'x' ? pole(along, over) : pole(over, along),
        a = at(6, 4),
        b = at(6, 6),
        lines = new PowerLines(new Container(), flat);
      lines.onTrack = (x, y) => (way === 'x' ? y : x) === 5;
      lines.rebuild(grid([{ a, b }]));
      for (const n of [a, b]) {
        expect(lines.isTall(n.x, n.y)).toBe(true);
        // where the pole stands on the screen, and the rail in that column
        const px = n.x + 0.3,
          py = n.y - 0.3,
          column = px - py + poleShift(n.x, n.y) / 32,
          rail = way === 'x' ? (column + 10) * 16 : (10 - column) * 16,
          arm = (px + py) * 16 - lines.stretch(n.x, n.y) * TALL_ARM_M * 6.28,
          carrier = rail - MAST.carrier * 6.28;
        expect(carrier - arm, `${way} ${n.x},${n.y}`).toBeGreaterThanOrEqual(8);
      }
    }
  });
});

describe('a pylon where a line branches off', () => {
  const home = pylon(10, 10),
    west = pylon(2, 10),
    east = pylon(18, 10),
    south = pylon(10, 18),
    around = (n: PowerNode) => (n === home ? [west, east, south] : [home]),
    axisOf = (n: PowerNode) => lineAxis(n, around(n));

  it('gives the branch three wires from the side that faces it, and keeps the through line', () => {
    const branch = spanWires(home, south, flat, axisOf, undefined, [], around),
      through = spanWires(home, east, flat, axisOf, undefined, [], around);
    expect(through).toHaveLength(7);
    expect(branch).toHaveLength(3);
    // all three from one side of the arms, towards the branch
    for (const w of branch) expect(w.at[0].y).toBeGreaterThan(home.y);
  });
});

describe('two wires between two poles', () => {
  it('keep their sides: neither the straight chords nor the hanging wires meet', () => {
    for (const [x, y] of [
      [2, 0],
      [0, 2],
      [-2, 0],
      [0, -2],
    ]) {
      const [p, q] = spanWires(pole(10, 10), pole(10 + x, 10 + y), flat, (n) =>
        lineAxis(n, [n.x === 10 && n.y === 10 ? pole(10 + x, 10 + y) : pole(10, 10)]),
      );
      for (let i = 0; i <= 8; i++) {
        const a = wireAt(p, i / 8),
          gap = Math.min(
            ...Array.from({ length: 33 }, (_, k) => {
              const b = wireAt(q, k / 32);
              return Math.hypot(a.x - b.x, a.y - b.y);
            }),
          );
        expect(gap, `${x},${y}`).toBeGreaterThanOrEqual(4);
      }
    }
  });
});

describe('two poles that feed one Battery', () => {
  it('leave the nearer lead alone where they are wired to each other', () => {
    const battery: PowerNode = { x: 6, y: 6, plant: false, battery: true },
      near = pole(8, 6),
      far = pole(8, 7),
      edges = [
        { a: battery, b: far },
        { a: near, b: battery },
        { a: near, b: far },
      ];
    expect(withoutSecondFeeds(edges)).toEqual([edges[1], edges[2]]);
    // two separate poles keep both
    expect(withoutSecondFeeds(edges.slice(0, 2))).toHaveLength(2);
  });
});

describe('the laws of a pylon line', () => {
  const ways = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];
  const home: PowerNode = { x: 0, y: 0, plant: true, w: 2, h: 2 };
  /** A plant, its first pylon one of eight ways off, and two more in a row. */
  const line = (dx: number, dy: number) => {
    const first = pylon(dx * 5 + (dx > 0 ? 1 : 0), dy * 5 + (dy > 0 ? 1 : 0)),
      second = pylon(first.x + dx * 8, first.y + dy * 8),
      third = pylon(second.x + dx * 8, second.y + dy * 8),
      around = new Map<PowerNode, PowerNode[]>([
        [first, [home, second]],
        [second, [first, third]],
        [third, [second]],
      ]),
      wired = (n: PowerNode) => around.get(n) ?? [],
      axisOf = (n: PowerNode) => lineAxis(n, wired(n)),
      span = (a: PowerNode, b: PowerNode) =>
        spanWires(a, b, flat, axisOf, undefined, wired(a.plant ? b : a), wired);
    return {
      down: span(first, home),
      spans: [span(first, second), span(second, third)],
      first,
    };
  };
  const same = (a: Wire['from'], b: Wire['from']) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;

  it('takes on every wire that comes in, insulator by insulator', () => {
    for (const [dx, dy] of ways) {
      const { down, spans } = line(dx, dy);
      for (const s of spans) expect(s, `${dx},${dy}`).toHaveLength(7);
      // what arrives at the middle pylon leaves it
      for (const w of spans[0])
        expect(
          spans[1].some((v) => same(v.from, w.to)),
          `${dx},${dy}`,
        ).toBe(true);
      // and every lead from the plant ends on the very point a wire goes on from
      for (const lead of down)
        expect(
          spans[0].some((v) => same(v.from, lead.from)),
          `${dx},${dy}`,
        ).toBe(true);
    }
  });

  it('keeps the earth wire and the phases apart on the screen', () => {
    for (const [dx, dy] of ways) {
      const [span] = line(dx, dy).spans,
        earth = span.find((w) => w.kind === 'earth')!,
        curve = Array.from({ length: 65 }, (_, i) => wireAt(earth, i / 64));
      for (const w of span.filter((q) => q !== earth))
        for (const u of [0.3, 0.5, 0.7]) {
          const p = wireAt(w, u),
            gap = Math.min(...curve.map((q) => Math.hypot(p.x - q.x, p.y - q.y)));
          expect(gap, `${dx},${dy} at ${u}`).toBeGreaterThanOrEqual(2.5);
        }
    }
  });
});

describe('the leads at a plant wall', () => {
  it('hang where the picture of that turn has its walls, at every level', () => {
    for (const turn of ['', '_r1', '_r2', '_r3'])
      for (const level of ['', '_lv2', '_lv3', '_lv4']) {
        const walls = plantWalls(`structures/reactor${level}${turn}`);
        expect(walls, `${level}${turn}`).toBe(PLANT_WALLS[`structures/reactor${turn}`]);
        expect(walls, `${level}${turn}`).toBeDefined();
      }
  });

  it('start on the three insulators of the wall bracket and run to the gantry in order', () => {
    const atlas = {
        has: () => true,
        get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 0.5 }),
      } as unknown as AtlasRegistry,
      layer = new Container(),
      lines = new PowerLines(layer, flat, atlas);
    lines.plantPicture = () => ({ frame: 'structures/power_plant', x: 0, y: 0, k: 1 });
    const home: PowerNode = { x: 0, y: 0, plant: true, w: 2, h: 2 };
    lines.rebuild({
      edges: () => [{ a: home, b: pylon(6, 0), live: true, hv: true }],
    } as unknown as PowerGrid);
    // the wall towards +x: its bracket hangs at the picture's one place there
    const wall = plantWalls('structures/power_plant')!.x,
      bracket = layer.children.find(
        (c) => Math.abs(c.x - wall.at[0].x) < 1e-6 && Math.abs(c.y - wall.at[0].y) < 1e-6,
      );
    expect(bracket).toBeDefined();
    expect(plantBracketTies('x', wall.size)).toHaveLength(TAKEOFF.across.length);
  });
});

describe('a plant’s gantry', () => {
  it('turns so that its leads clear each other and, where any turn can, its legs', () => {
    let turned = 0;
    for (const [w, h] of [
      [2, 2],
      [3, 2],
    ])
      for (const axis of ['x', 'y'] as const)
        for (const far of [5, 8])
          for (let k = 0; k < 16; k++) {
            const a = (k / 16) * Math.PI * 2,
              home: PowerNode = { x: 20, y: 20, plant: true, w, h },
              post = pylon(
                Math.round(20 + (w - 1) / 2 + Math.cos(a) * far),
                Math.round(20 + (h - 1) / 2 + Math.sin(a) * far),
              ),
              of = () => axis,
              g = gantry(home, post, of),
              faults = takeoffFaults(home, post, of, g),
              name = `${w}x${h} ${axis} ${far} way ${k}: ${g.line}`,
              // the four turns where it stands
              others = POLE_LINES.map((line) => takeoffFaults(home, post, of, { ...g, line }));
            expect(faults.crossed, name).toBe(0);
            if (others.some((o) => !o.crossed && !o.legs)) expect(faults.legs, name).toBe(0);
            if (others.some((o) => o.crossed || o.legs)) turned++;
          }
    // the choice is not empty: some turns do foul their own leads
    expect(turned).toBeGreaterThan(0);
  });
});

describe('a gantry off its wall', () => {
  const home = plant(20, 20),
    post = pylon(27, 25),
    of = () => lineAxis(post, [home]),
    grid = {
      edges: () => [{ a: home, b: post, live: true, hv: true }],
    } as unknown as PowerGrid;
  /** the tiles around the plant that the strung lines say hold a gantry */
  const told = (lines: PowerLines) => {
    const out: string[] = [];
    for (let x = 12; x <= 30; x++)
      for (let y = 12; y <= 30; y++) if (lines.gantryOn(x, y)) out.push(`${x},${y}`);
    return out;
  };

  it('tells its tile, and leaves it once something is built there', () => {
    const lines = new PowerLines(new Container(), flat);
    lines.rebuild(grid);
    expect(gantry(home, post, of).at).toEqual({ x: 19, y: 24 });
    expect(told(lines)).toEqual(['19,24']);
    lines.free = (x, y) => x !== 19 || y !== 24;
    lines.rebuild(grid);
    const tiles = gantryTiles(gantry(home, post, of).at).map((t) => `${t.x},${t.y}`);
    expect(tiles).not.toContain('19,24');
    expect(lines.gantryOn(19, 24)).toBe(false);
    // where it went is off the wall or beside it: only the first is told, every tile it stands on
    for (const t of told(lines)) expect(tiles).toContain(t);
    lines.rebuild({ edges: () => [] } as unknown as PowerGrid);
    expect(told(lines)).toEqual([]);
  });

  it('on the edge of tiles, needs each of them free and tells each', () => {
    const lines = new PowerLines(new Container(), flat),
      far = pylon(14, 18),
      line = { edges: () => [{ a: home, b: far, live: true, hv: true }] } as unknown as PowerGrid,
      at = () => gantry(home, far, () => lineAxis(far, [home])).at;
    lines.rebuild(line);
    // half a tile along its wall: it stands where four tiles meet
    expect(at()).toEqual({ x: 18.5, y: 19.5 });
    expect(gantryTiles(at())).toHaveLength(4);
    expect(told(lines).sort()).toEqual(['18,19', '18,20', '19,19', '19,20']);
    // the one rounding would not pick: something built there moves it all the same
    lines.free = (x, y) => x !== 18 || y !== 19;
    lines.rebuild(line);
    expect(gantryTiles(at())).not.toContainEqual({ x: 18, y: 19 });
    expect(lines.gantryOn(18, 19)).toBe(false);
  });

  it('stands on one tile at a whole position and on two at a half', () => {
    expect(gantryTiles({ x: 19, y: 24 })).toEqual([{ x: 19, y: 24 }]);
    expect(gantryTiles({ x: 20, y: 18.6 })).toEqual([{ x: 20, y: 19 }]);
    expect(gantryTiles({ x: 18.5, y: 21 })).toEqual([
      { x: 18, y: 21 },
      { x: 19, y: 21 },
    ]);
    expect(gantryTiles({ x: -0.5, y: 3 })).toEqual([
      { x: -1, y: 3 },
      { x: 0, y: 3 },
    ]);
  });

  it('tells no tile for a gantry beside its wall', () => {
    const lines = new PowerLines(new Container(), flat),
      near = pylon(20, 12);
    lines.rebuild({
      edges: () => [{ a: home, b: near, live: true, hv: true }],
    } as unknown as PowerGrid);
    expect(told(lines)).toEqual([]);
  });
});

describe('from far off', () => {
  it('keeps at least one side of every span, a line that branches off among them', () => {
    const at = (x: number, y: number) => pylon(x, y),
      trunk = [at(0, 0), at(8, 0), at(16, 0)];
    // the branch leaves the middle pylon to either side
    for (const off of [
      [8, 8],
      [8, -8],
      [12, 8],
      [4, -8],
    ]) {
      const branch = at(off[0], off[1]),
        edges = [
          [trunk[0], trunk[1]],
          [trunk[1], trunk[2]],
          [trunk[1], branch],
        ].map(([a, b]) => ({ a, b, live: true, hv: true })),
        layer = new Container(),
        lines = new PowerLines(layer, flat);
      lines.zoom(0.5);
      lines.rebuild({ edges: () => edges } as unknown as PowerGrid);
      const drawn = layer.children.flatMap((c) =>
          'geometry' in c ? [...(c as StrokeMesh).geometry.positions] : [],
        ),
        middle = wireAtMiddle(spanWires(trunk[1], branch, flat, axis));
      expect(
        drawn.some(
          (_, i) => i % 2 === 0 && Math.hypot(drawn[i] - middle.x, drawn[i + 1] - middle.y) < 60,
        ),
        `${off}`,
      ).toBe(true);
    }
  });
});
const wireAtMiddle = (wires: Wire[]) => wireAt(wires[0], 0.5);

describe('the earth wire', () => {
  it('never lies along a phase for a visible stretch, whichever way the span runs', () => {
    let hung = 0;
    for (const far of [5, 8, 12])
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2,
          b = pylon(Math.round(Math.cos(a) * far), Math.round(Math.sin(a) * far));
        for (const line of ['x', 'y'] as const) {
          const wires = spanWires(pylon(0), b, flat, () => line),
            earth = wires.find((w) => w.kind === 'earth');
          if (!earth) continue;
          hung++;
          expect(
            liesOn(
              earth,
              wires.filter((w) => w !== earth),
            ),
            `${far} way ${k} ${line}`,
          ).toBeLessThanOrEqual(0.2);
        }
      }
    // left out only where it must be
    expect(hung).toBeGreaterThan(100);
  });
});

describe('the wires off a pylon’s low arm', () => {
  it('hang before the whole tower, or behind it, by where the arm is, in all eight ways', () => {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2,
        post = pylon(20, 20),
        battery: PowerNode = {
          x: Math.round(20 + Math.cos(a) * 5),
          y: Math.round(20 + Math.sin(a) * 5),
          plant: false,
          battery: true,
        },
        layer = new Container(),
        lines = new PowerLines(layer, flat);
      lines.rebuild({
        edges: () => [{ a: post, b: battery, live: true, hv: true }],
      } as unknown as PowerGrid);
      const tower = depthKey(20, 20, 20),
        behind = pylonTapBehind(Math.atan2(battery.y - 20, battery.x - 20)),
        ties = spanWires(post, battery, flat, axis).map((w) => w.from),
        // every picture with a wire that starts at one of the arm's insulators
        at = (layer.children as StrokeMesh[]).filter((c) => {
          const q = c.geometry?.positions;
          return (
            !!q &&
            ties.some((t) =>
              q.some((v, i) => i % 2 === 0 && Math.hypot(v - t.x, q[i + 1] - t.y) < 2),
            )
          );
        });
      expect(at.length, `way ${k}`).toBeGreaterThan(0);
      for (const mesh of at)
        if (behind) expect(mesh.zIndex, `way ${k}: behind`).toBeLessThan(tower);
        else expect(mesh.zIndex, `way ${k}: before`).toBeGreaterThan(tower);
    }
  });
});

describe('a drop beside the pole line', () => {
  it('is not strung: the house takes the pole whose drop leaves the line', () => {
    // the line runs along +y; the house is as near to the middle pole as to the last
    const poles = [pole(5, 0), pole(5, 2), pole(5, 4)],
      wired = (n: PowerNode) => poles.filter((o) => Math.abs(o.y - n.y) === 2),
      [drop] = houseDrops([{ x: 4, y: 3 }], poles, flat, axis, undefined, wired);
    expect(drop.pole).toEqual(pole(5, 4));
  });
});
