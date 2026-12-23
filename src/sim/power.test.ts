import { describe, expect, it, vi } from 'vitest';
import type { Rng } from '../engine/rng';
import { forAll, shrinkArray } from '../testing/property';
import { simWorld } from '../testing/simWorld';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { buildingDef, buildingSpan, type Building } from './buildings';
import type { Decor } from './build';
import {
  PowerGrid,
  PYLON_END_GAP,
  PYLON_GAP,
  powerLinks,
  pylonJoins,
  WIRE_GAP,
  type PowerNode,
} from './power';
import { rules } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const SIZE = 32;

interface Thing {
  id: 'power_line' | 'pylon' | 'substation' | 'hydro_plant';
  x: number;
  y: number;
}

const things = (rng: Rng, ids: readonly Thing['id'][]) => {
  const out: Thing[] = [];
  const count = rng.int(0, 24);
  for (let i = 0; i < count; i++) {
    const t = { id: rng.pick([...ids]), x: rng.int(0, SIZE - 4), y: rng.int(0, SIZE - 4) };
    if (!out.some((o) => Math.abs(o.x - t.x) < 3 && Math.abs(o.y - t.y) < 3)) out.push(t);
  }
  return out;
};

const isDecor = (t: Thing) => t.id === 'power_line' || t.id === 'pylon';
const decorOf = (list: Thing[]): Decor[] => list.filter(isDecor).map((t) => ({ ...t, rot: 0 }));
const buildingsOf = (list: Thing[]) =>
  list.filter((t) => !isDecor(t)).map((t) => ({ ...t, level: 1, rot: 0 }) as unknown as Building);
const rect = (t: Thing) => {
  if (isDecor(t)) return { x: t.x, y: t.y, w: 1, h: 1 };
  return { x: t.x, y: t.y, ...buildingSpan(buildingDef(t.id), 0) };
};
const gap = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) =>
  Math.max(
    0,
    a.x - (b.x + b.w - 1),
    b.x - (a.x + a.w - 1),
    a.y - (b.y + b.h - 1),
    b.y - (a.y + a.h - 1),
  );
const gridOf = (list: Thing[]) => {
  const grid = new PowerGrid(emptyMap(1, SIZE, SIZE, Terrain.Grass));
  grid.rebuild(decorOf(list), buildingsOf(list));
  return grid;
};

/** The components of `n` indices joined by `pairs`, as a label per index: the least member. */
function components(n: number, pairs: readonly (readonly [number, number])[]) {
  const label = Array.from({ length: n }, (_, i) => i);
  for (let changed = true; changed;) {
    changed = false;
    for (const [a, b] of pairs) {
      const low = Math.min(label[a], label[b]);
      if (label[a] !== low || label[b] !== low) changed = true;
      label[a] = label[b] = low;
    }
  }
  return label;
}

/** The tiles powered by the rules of the low-voltage network alone, counted from the sites. */
function lowVoltage(list: Thing[]) {
  const nodes = list.map(rect);
  const pairs: [number, number][] = [];
  nodes.forEach((a, i) =>
    nodes.forEach((b, j) => {
      if (j > i && gap(a, b) <= WIRE_GAP) pairs.push([i, j]);
    }),
  );
  const part = components(nodes.length, pairs);
  const live = new Set(list.flatMap((t, i) => (t.id === 'hydro_plant' ? [part[i]] : [])));
  const tiles = new Set<string>();
  nodes.forEach((n, i) => {
    if (!live.has(part[i])) return;
    for (let y = n.y - 1; y <= n.y + n.h; y++)
      for (let x = n.x - 1; x <= n.x + n.w; x++)
        if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) tiles.add(`${x},${y}`);
  });
  return { tiles: [...tiles].sort(), spans: pairs.length };
}
const poweredOf = (g: PowerGrid) => [...g.poweredTiles()].map((t) => `${t.x},${t.y}`).sort();

describe('the network without pylons', () => {
  it('wires and powers by the gap of two tiles, whatever the layout', () => {
    forAll(
      (rng) => things(rng, ['power_line', 'power_line', 'substation', 'hydro_plant']),
      (list) => {
        const grid = gridOf(list);
        const want = lowVoltage(list);
        expect(poweredOf(grid)).toEqual(want.tiles);
        expect(grid.edges()).toHaveLength(want.spans);
        expect(grid.edges().every((e) => !e.hv)).toBe(true);
      },
      { shrink: (l) => shrinkArray(l) },
    );
  });
});

describe('pylons', () => {
  const pylon = (x: number, y = 0): Thing => ({ id: 'pylon', x, y });
  const plant: Thing = { id: 'hydro_plant', x: 0, y: 0 };
  const spanW = buildingSpan(buildingDef('hydro_plant'), 0).w;

  it('reach another pylon across eight tiles, and no further', () => {
    expect(gridOf([pylon(0), pylon(PYLON_GAP)]).edges()).toHaveLength(1);
    expect(gridOf([pylon(0), pylon(PYLON_GAP + 1)]).edges()).toHaveLength(0);
  });

  it('reach a plant or a Battery across four tiles, and no further', () => {
    for (const id of ['hydro_plant', 'substation'] as const) {
      const edge = buildingSpan(buildingDef(id), 0).w - 1;
      const end = { ...plant, id };
      expect(gridOf([end, pylon(edge + PYLON_END_GAP)]).edges()).toHaveLength(1);
      expect(gridOf([end, pylon(edge + PYLON_END_GAP + 1)]).edges()).toHaveLength(0);
    }
  });

  it('wire a row as a row, and give a plant beside it one drop', () => {
    const row = [0, 3, 6, 9, 12].map((x) => pylon(x, 5));
    expect(gridOf(row).edges()).toHaveLength(4);
    expect(gridOf([{ ...plant, x: 4, y: 1 }, ...row]).edges()).toHaveLength(5);
  });

  it('power no ground, and do not join a pole', () => {
    const grid = gridOf([plant, pylon(spanW + 1), { id: 'power_line', x: spanW + 2, y: 0 }]);
    expect(grid.edges().filter((e) => e.hv)).toHaveLength(1);
    // the pole is beyond the plant's own wires, and the pylon beside it gives it none
    expect(grid.isPowered(spanW + 2, 0)).toBe(false);
    expect(grid.isPowered(spanW + 1, 1)).toBe(false);
  });

  it('bring the power down at a Battery, from where poles carry on', () => {
    // the pole stands two tiles past the Battery's far edge
    const pole = 16 + buildingSpan(buildingDef('substation'), 0).w + 1;
    const list: Thing[] = [
      plant,
      pylon(4),
      pylon(12),
      { id: 'substation', x: 16, y: 0 },
      { id: 'power_line', x: pole, y: 0 },
    ];
    const grid = gridOf(list);
    expect(grid.isPowered(16, 0)).toBe(true);
    expect(grid.isPowered(pole + 1, 0)).toBe(true);
    expect(grid.linkAt(16, 0)).toMatchObject({ fed: true, pylons: 1, poles: 1 });
    expect(grid.linkAt(4, 0)).toMatchObject({ fed: true, pylons: 1, plants: 1 });
    expect(grid.pylonAxis(4, 0)).toBe('x');
    expect(gridOf(list.filter((t) => t !== plant)).isPowered(16, 0)).toBe(false);
  });

  it('connect whatever a span between every pair in reach would, with fewer of them', () => {
    forAll(
      (rng) => things(rng, ['pylon', 'pylon', 'pylon', 'substation', 'hydro_plant', 'power_line']),
      (list) => {
        const nodes: PowerNode[] = list.map((t) => ({
          ...rect(t),
          plant: t.id === 'hydro_plant',
          battery: t.id === 'substation',
          pylon: t.id === 'pylon',
        }));
        const every: [number, number][] = [];
        list.forEach((a, i) =>
          list.forEach((b, j) => {
            if (j <= i) return;
            const pylons = Number(a.id === 'pylon') + Number(b.id === 'pylon');
            const other = a.id === 'pylon' ? b : a;
            if (pylons === 1 && other.id === 'power_line') return;
            const reach = [WIRE_GAP, PYLON_END_GAP, PYLON_GAP][pylons];
            if (gap(rect(a), rect(b)) <= reach) every.push([i, j]);
          }),
        );
        const links = powerLinks(nodes);
        expect(links.length).toBeLessThanOrEqual(every.length);
        expect(components(list.length, links)).toEqual(components(list.length, every));
      },
      { shrink: (l) => shrinkArray(l) },
    );
  });

  it('are told in the ghost what they would join', () => {
    const list = [plant, pylon(8)];
    const joins = pylonJoins(spanW + 2, 0, decorOf(list), buildingsOf(list));
    expect(joins.map((n) => (n.plant ? 'plant' : 'pylon')).sort()).toEqual(['plant', 'pylon']);
    expect(pylonJoins(28, 28, decorOf(list), buildingsOf(list))).toEqual([]);
  });
});

describe('a line of pylons dragged', () => {
  const world = () => {
    const w = simWorld({ size: 48, terrain: 'grass' });
    w.builder.free = true;
    return w;
  };

  it('stands them as far apart as still joins, from end to end', () => {
    forAll(
      (rng) => ({
        a: { x: rng.int(0, 47), y: rng.int(0, 47) },
        b: { x: rng.int(0, 47), y: rng.int(0, 47) },
      }),
      ({ a, b }) => {
        const { tiles, broken } = world().builder.planPylons(a, b);
        const length = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        expect(broken).toBe(false);
        expect(tiles).toHaveLength(Math.ceil(length / PYLON_GAP) + 1);
        expect(tiles[0]).toEqual(a);
        expect(tiles.at(-1)).toEqual(b);
        for (let i = 1; i < tiles.length; i++) {
          const step = Math.max(
            Math.abs(tiles[i].x - tiles[i - 1].x),
            Math.abs(tiles[i].y - tiles[i - 1].y),
          );
          expect(step).toBeLessThanOrEqual(PYLON_GAP);
        }
      },
    );
  });

  it('moves a pylon back off a tile that takes none, and says when the line comes in two', () => {
    const w = world();
    const water = (from: number, to: number) => {
      for (let x = from; x <= to; x++) w.map.terrain[5 * w.map.w + x] = Terrain.Water;
    };
    water(8, 9);
    const moved = w.builder.planPylons({ x: 0, y: 5 }, { x: 16, y: 5 });
    expect(moved.broken).toBe(false);
    expect(moved.tiles.map((t) => t.x)).toEqual([0, 7, 12, 16]);
    water(10, 20);
    expect(w.builder.planPylons({ x: 0, y: 5 }, { x: 30, y: 5 }).broken).toBe(true);
  });

  it('pays for each pylon, and goes on from one that stands', () => {
    const w = world();
    rules.buildCostMul = 1;
    expect(w.builder.placeDecor(0, 0, 'pylon', 0)).not.toBeNull();
    expect(w.builder.placePylons({ x: 0, y: 0 }, { x: 16, y: 0 })).toBe(2);
    expect([...w.builder.decor.values()].map((d) => d.x).sort((a, b) => a - b)).toEqual([0, 8, 16]);
  });
});
