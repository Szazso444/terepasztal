import { describe, it, expect } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { Dir } from '../engine/iso';
import type { DressingSite, Piece } from './dressingRules';
import { LINESIDE_PIECES } from './dressingKit';
import { POLE_STEP, planLineside, straightOf, type RailTile } from './linesideRules';

const map = emptyMap(7, 80, 80, Terrain.Grass);

function line(axis: 'x' | 'y', x: number, y: number, n: number, cls: RailTile['cls'] = 'main') {
  return Array.from({ length: n }, (_, i): RailTile => ({
    x: x + (axis === 'x' ? i : 0),
    y: y + (axis === 'y' ? i : 0),
    axis,
    cls,
  }));
}
function plan(
  rails: RailTile[],
  o: {
    roads?: string[];
    sites?: DressingSite[];
    more?: string[];
    map?: typeof map;
    wired?: (x: number, y: number) => boolean;
  } = {},
) {
  const at = new Set([...rails.map((r) => `${r.x},${r.y}`), ...(o.more ?? [])]),
    roads = new Set(o.roads ?? []);
  return planLineside(
    {
      map: o.map ?? map,
      rails,
      track: (x, y) => at.has(`${x},${y}`),
      road: (x, y) => roads.has(`${x},${y}`),
      wired: o.wired,
    },
    o.sites ?? [],
    [],
  );
}
const named = (pieces: Piece[], name: string) => pieces.filter((p) => p.frame.includes(name));
const depot: DressingSite = {
  key: 'depot@30,36',
  kind: 'depot',
  x: 30,
  y: 36,
  w: 2,
  h: 2,
  street: null,
  platform: { reach: { x: 30, y: 35 }, side: Dir.N },
};

describe('what stands along a line', () => {
  it.each(['x', 'y'] as const)('sets a pole every few tiles along %s, on the far side', (axis) => {
    const pieces = plan(line(axis, 20, 20, 25)),
      poles = named(pieces, 'telegraph_pole').sort((a, b) => a.tx + a.ty - b.tx - b.ty);
    expect(poles.length).toBeGreaterThanOrEqual(6);
    for (const [i, p] of poles.entries()) {
      const [along, across] = axis === 'x' ? [p.tx, p.ty] : [p.ty, p.tx];
      expect(across).toBeLessThan(20 - 0.6);
      expect(p.frame).toMatch(axis === 'x' ? /_A$/ : /_B$/);
      if (i) {
        const before = poles[i - 1];
        expect(along - (axis === 'x' ? before.tx : before.ty)).toBe(POLE_STEP);
      }
    }
    // a wire from each to the next, hung from both
    const wires = pieces.filter((p) => p.wire);
    expect(wires).toHaveLength(poles.length - 1);
    for (const w of wires) {
      expect(w.wire).toEqual({ axis, span: POLE_STEP });
      const ends = poles.filter((p) => Math.hypot(p.tx - w.tx, p.ty - w.ty) === POLE_STEP / 2);
      expect(ends).toHaveLength(2);
    }
  });

  it('leaves out a pole that no wire reaches', () => {
    // the ground beside the line is taken but for one tile where a pole would stand
    const rails = line('x', 20, 20, 25),
      more = rails.map((r) => `${r.x},19`).filter((k) => k !== '32,19');
    expect(named(plan(rails, { more }), 'telegraph_pole')).toEqual([]);
    const pieces = plan(line('x', 20, 20, 25), { more: ['28,19', '29,19', '27,19'] });
    for (const p of named(pieces, 'telegraph_pole'))
      expect(pieces.some((w) => w.wire && w.tiles.some((t) => t.x === p.tiles[0].x))).toBe(true);
  });

  it('stands no telegraph pole beside a wired tile, and brings it back with the wire gone', () => {
    const rails = line('x', 20, 20, 33),
      plain = named(plan(rails), 'telegraph_pole'),
      // the eastern half is wired
      wired = (x: number, y: number) => y === 20 && x >= 36,
      pieces = plan(rails, { wired }),
      poles = named(pieces, 'telegraph_pole');
    expect(poles.length).toBeGreaterThan(1);
    expect(poles.length).toBeLessThan(plain.length);
    for (const p of poles) expect(p.tiles[0].x).toBeLessThan(36);
    for (const w of pieces.filter((q) => q.wire))
      for (const t of w.tiles) expect(t.x).toBeLessThan(36);
    // a parallel line's poles keep off the wired one too
    expect(named(plan(line('x', 20, 22, 33), { wired }), 'telegraph_pole').length).toBeLessThan(
      plain.length,
    );
    expect(named(plan(rails, { wired: () => false }), 'telegraph_pole')).toEqual(plain);
  });

  it('sets a distance stone beyond where a wired line’s masts stand', () => {
    const rails = line('x', 20, 20, 40),
      stones = (wired?: () => boolean) => named(plan(rails, { wired }), 'distance_stone'),
      bare = stones(),
      under = stones(() => true);
    expect(under).toHaveLength(bare.length);
    for (const p of bare) expect(p.ty - 20).toBeCloseTo(0.62);
    // a mast's foot is under half a tile from the rail: the stone stands well past it
    for (const p of under) expect(p.ty - 20).toBeGreaterThan(1);
  });

  it('puts nothing tall in front of a line, nor over a wagon behind it in the order', () => {
    const rails = line('x', 20, 20, 40),
      pieces = plan(rails, { roads: ['30,19', '30,20', '30,21'], sites: [depot] });
    for (const p of pieces.filter((q) => q.ty < 20 && q.ty > 18.5)) {
      // a wagon whose middle is up to a tile further up the line still comes after it
      const wagon = (p.tx - 0.9 + 20) * 100;
      expect(p.depth, p.id).toBeLessThan(wagon);
    }
    for (const p of pieces.filter((q) => q.ty > 20))
      expect(p.frame, p.id).toMatch(/distance_stone|ballast_heap/);
  });

  it('gives every thing a tile of its own, off the rails and the roads', () => {
    const rails = [...line('x', 20, 20, 40), ...line('y', 45, 25, 30, 'branch')],
      roads = ['30,18', '30,19', '30,20', '30,21'],
      pieces = plan(rails, { roads, sites: [depot] }).filter((p) => !p.wire),
      seen = new Set<string>(),
      built = new Set([...roads, ...rails.map((r) => `${r.x},${r.y}`)]);
    for (const p of pieces)
      for (const t of p.tiles) {
        const k = `${t.x},${t.y}`;
        expect(seen.has(k), k).toBe(false);
        expect(built.has(k), k).toBe(false);
        seen.add(k);
      }
  });

  it('ends a line with a buffer stop at its far end only where the line really ends', () => {
    expect(named(plan(line('y', 20, 20, 8)), 'buffer_stop_B')[0]).toMatchObject({
      tiles: [{ x: 20, y: 19 }],
    });
    expect(named(plan(line('x', 20, 20, 8)), 'buffer_stop_A')[0]).toMatchObject({
      tiles: [{ x: 19, y: 20 }],
    });
    // a curve goes on from it
    expect(named(plan(line('x', 20, 20, 8), { more: ['19,20'] }), 'buffer_stop')).toEqual([]);
    // two tiles are no line yet
    expect(plan(line('x', 20, 20, 2))).toEqual([]);
  });

  it('sets a keeper’s box in a far corner of a level crossing, one to a pair of crossings', () => {
    const roads = ['30,19', '30,20', '30,21', '33,19', '33,20', '33,21'],
      boxes = named(plan(line('x', 20, 20, 30), { roads }), 'keepers_box');
    expect(boxes).toHaveLength(1);
    expect(boxes[0].tiles).toEqual([{ x: 29, y: 19 }]);
  });

  it('sets one water crane by a depot, its arm over the line', () => {
    const cranes = named(plan(line('x', 20, 33, 25), { sites: [depot] }), 'water_crane');
    expect(cranes).toHaveLength(1);
    expect(cranes[0].frame).toMatch(/_B$/);
    expect(cranes[0].tiles[0].y).toBe(32);
    expect(named(plan(line('x', 20, 60, 25), { sites: [depot] }), 'water_crane')).toEqual([]);
  });

  it('stands nothing tall right before something that stands, which would be drawn over it', () => {
    const rails = line('x', 20, 33, 40),
      free = plan(rails, { sites: [depot] }),
      crane = named(free, 'water_crane')[0].tiles[0],
      statue = (x: number, y: number, layer: 'object' | 'ground') =>
        ({
          id: 's',
          frame: 's',
          layer,
          tx: x,
          ty: y,
          tiles: [{ x, y }],
          level: 0,
          depth: 0,
        }) as Piece,
      moved = (layer: 'object' | 'ground') =>
        planLineside(
          {
            map: emptyMap(7, 90, 90, Terrain.Grass),
            rails,
            track: (x, y) => rails.some((r) => r.x === x && r.y === y),
          },
          [depot],
          [statue(crane.x, crane.y - 1, layer)],
        );
    const [other] = named(moved('object'), 'water_crane');
    expect(other.tiles[0]).not.toEqual(crane);
    // what lies on the ground hides nothing
    expect(named(moved('ground'), 'water_crane')[0].tiles[0]).toEqual(crane);
  });

  it('uses every picture made for it', () => {
    const roads = ['50,19', '50,20', '50,21', '19,50', '20,50', '21,50'],
      by = { ...depot, y: 22, platform: null },
      shown = [line('x', 20, 20, 60), line('y', 20, 20, 60)].flatMap((rails) =>
        plan(rails, { roads, sites: [rails[0].axis === 'x' ? by : { ...by, x: 22, y: 30 }] }),
      );
    for (const name of LINESIDE_PIECES) expect(named(shown, name).length, name).toBeGreaterThan(0);
  });

  it('gives a beam no telegraph', () => {
    expect(plan(line('x', 20, 20, 40, 'maglev'))).toEqual([]);
  });

  it('is the same whatever order the track is read in, and wherever the map has grown to', () => {
    const rails = [...line('x', 20, 20, 40), ...line('y', 45, 25, 30, 'branch')],
      ids = (ps: Piece[]) => ps.map((p) => `${p.id} ${p.frame}`).sort();
    expect(ids(plan([...rails].reverse()))).toEqual(ids(plan(rails)));
    const grown = Object.assign(emptyMap(7, 90, 90, Terrain.Grass), { originX: -10, originY: -10 }),
      moved = rails.map((r) => ({ ...r, x: r.x + 10, y: r.y + 10 }));
    expect(ids(plan(moved, { map: grown }))).toEqual(ids(plan(rails)));
  });
});

describe('the straight track a frame shows', () => {
  it('reads its line and its axis, sound or worn', () => {
    expect(straightOf('track/straight_main_0')).toEqual({ cls: 'main', axis: 'y' });
    expect(straightOf('track/straight_branch_1')).toEqual({ cls: 'branch', axis: 'x' });
    expect(straightOf('track/straight_branch_1_worn')).toEqual({ cls: 'branch', axis: 'x' });
    expect(straightOf('track/curve_main_1_m0')).toBeNull();
  });
});
