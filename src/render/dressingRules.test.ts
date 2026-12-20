import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain, type GameMap, type PropKind } from '../world/tiles';
import { NO_LEVEL } from '../world/elevation';
import { Dir } from '../engine/iso';
import { scatterFor } from './scatter';
import {
  BLOCK_KINDS,
  chunkOf,
  CHUNK,
  dynamicBlock,
  pathFrame,
  planPaths,
  planSite,
  showable,
  staticBlock,
  tileBlock,
  type BlockKind,
  type DressingSite,
  type DynamicEnv,
  type Piece,
  type SiteKind,
} from './dressingRules';
import {
  DIRECTION_A_ONLY,
  EMITTABLE,
  SEGMENT_PX,
  SHADOW_FRAME,
  dressingKey,
  segmentStep,
} from './dressingKit';

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** A site of `kind` with its street door on side `street` and its platform door on `platform`. */
function site(
  map: GameMap,
  kind: SiteKind,
  x: number,
  y: number,
  street: Dir = Dir.N,
  platform: Dir | null = Dir.S,
  w = 1,
  h = 1,
): DressingSite {
  // the door tile is the footprint's first tile on its side
  const door = (side: Dir) => {
    const tx = side === Dir.E ? x + w - 1 : x,
      ty = side === Dir.S ? y + h - 1 : y;
    return { reach: { x: tx + DX[side], y: ty + DY[side] }, side };
  };
  return {
    key: `${kind}@${x + map.originX},${y + map.originY}`,
    kind,
    x,
    y,
    w,
    h,
    street: door(street),
    platform: platform === null ? null : door(platform),
  };
}

function put(map: GameMap, x: number, y: number, kind: PropKind) {
  map.props.set(y * map.w + x, [{ kind, variant: 0, ox: 0, oy: 0 }]);
}

/** A map of grass with a rough patch: water, forest, hill, sand and props scattered over it. */
function rough(seed = 11, size = 64): GameMap {
  const map = emptyMap(seed, size, size, Terrain.Grass);
  let k = 0;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const r = ((x * 73856093) ^ (y * 19349663) ^ (seed * 83492791)) >>> 0;
      const q = r % 100;
      const i = y * size + x;
      if (q < 4) map.terrain[i] = Terrain.Water;
      else if (q < 9) map.terrain[i] = Terrain.Forest;
      else if (q < 12) map.terrain[i] = Terrain.Hill;
      else if (q < 15) map.terrain[i] = Terrain.Sand;
      else if (q < 19) put(map, x, y, k++ % 3 === 0 ? 'coal' : 'bush');
    }
  return map;
}

function sitesOn(map: GameMap): DressingSite[] {
  const kinds: SiteKind[] = ['farm', 'station', 'warehouse', 'lumber', 'quarry', 'town', 'house'];
  const out: DressingSite[] = [];
  let k = 0;
  for (let y = 6; y < map.h - 6; y += 9)
    for (let x = 6; x < map.w - 6; x += 9) {
      const kind = kinds[k++ % kinds.length];
      out.push(
        site(
          map,
          kind,
          x,
          y,
          ([Dir.N, Dir.E, Dir.S, Dir.W] as Dir[])[k % 4],
          kind === 'house' ? null : (([Dir.S, Dir.W, Dir.N, Dir.E] as Dir[])[k % 4] as Dir),
          kind === 'warehouse' || kind === 'town' ? 2 : 1,
          1,
        ),
      );
    }
  return out;
}

const clean = (map: GameMap) => emptyMap(map.seed, map.w, map.h, Terrain.Grass);

describe('the tile predicate', () => {
  /** each kind, made to happen on a tile of its own: the predicate must name exactly it */
  const cases: Record<BlockKind, () => BlockKind | null> = {
    offmap: () => staticBlock(emptyMap(1, 16, 16), -1, 3),
    water: () => {
      const m = emptyMap(1, 16, 16);
      m.terrain[3 * 16 + 3] = Terrain.Water;
      return tileBlock({ map: m }, 3, 3);
    },
    forest: () => {
      const m = emptyMap(1, 16, 16);
      m.terrain[3 * 16 + 3] = Terrain.Forest;
      m.terrain[3 * 16 + 4] = Terrain.Grass;
      put(m, 4, 3, 'oak');
      expect(tileBlock({ map: m }, 4, 3)).toBe('forest');
      return tileBlock({ map: m }, 3, 3);
    },
    cliff: () => {
      const m = emptyMap(1, 16, 16);
      m.generatedLevel = new Uint8Array(256).fill(NO_LEVEL);
      m.generatedLevel[8 * 16 + 8] = 3;
      expect(tileBlock({ map: m }, 2, 2)).toBeNull();
      m.terrain[3 * 16 + 3] = Terrain.Hill;
      expect(tileBlock({ map: m }, 3, 3)).toBe('cliff');
      return tileBlock({ map: m }, 8, 8);
    },
    slope: () => {
      const m = emptyMap(1, 16, 16);
      m.generatedLevel = new Uint8Array(256).fill(NO_LEVEL);
      m.generatedLevel[8 * 16 + 8] = 1;
      expect(tileBlock({ map: m }, 8, 8)).toBeNull();
      return tileBlock({ map: m }, 8, 8, { level: 0 });
    },
    terrain: () => {
      const m = emptyMap(1, 16, 16);
      m.terrain[3 * 16 + 3] = Terrain.Sand;
      // open ground takes sand, a yard does not
      expect(tileBlock({ map: m }, 3, 3, { ground: 'any' })).toBeNull();
      return tileBlock({ map: m }, 3, 3, { ground: 'grass' });
    },
    deposit: () => {
      const m = emptyMap(1, 16, 16);
      put(m, 3, 3, 'coal');
      return tileBlock({ map: m }, 3, 3);
    },
    oil: () => {
      const m = emptyMap(1, 16, 16);
      put(m, 3, 3, 'oil');
      return tileBlock({ map: m }, 3, 3);
    },
    prop: () => {
      const m = emptyMap(1, 16, 16);
      put(m, 3, 3, 'wheat');
      return tileBlock({ map: m }, 3, 3);
    },
    scatter: () => {
      const m = emptyMap(5, 96, 96);
      for (let y = 0; y < 96; y++)
        for (let x = 0; x < 96; x++) {
          const got = scatterFor(m, x, y, {
            occupied: () => false,
            city: () => false,
            steep: () => false,
          });
          if (got.length && staticBlock(m, x, y) === 'scatter') return 'scatter';
        }
      return null;
    },
    track: () => dynamicBlock({ track: (x) => x === 2 }, 2, 0),
    road: () => dynamicBlock({ road: (x) => x === 2 }, 2, 0),
    building: () => dynamicBlock({ occupied: (x) => x === 2 }, 2, 0),
    landmark: () => dynamicBlock({ landmark: (x) => x === 2 }, 2, 0),
    paved: () => dynamicBlock({ city: (x) => x === 2 }, 2, 0),
    site: () => dynamicBlock({ reserved: (x) => x === 2 }, 2, 0),
    unrevealed: () => dynamicBlock({ revealed: () => false }, 2, 0),
  };

  it.each(BLOCK_KINDS)('names %s when, and only when, that is what is there', (kind) => {
    expect(cases[kind]()).toBe(kind);
  });

  it('is tested for every kind the predicate can answer', () => {
    expect(Object.keys(cases).sort()).toEqual([...BLOCK_KINDS].sort());
  });

  it('lets a free tile through', () => {
    const m = emptyMap(1, 16, 16);
    expect(tileBlock({ map: m, revealed: () => true }, 5, 5, { level: 0 })).toBeNull();
  });
});

describe('placement', () => {
  const map = rough(),
    sites = sitesOn(map);
  const all = (m: GameMap, s: DressingSite[]) => s.flatMap((x) => planSite({ map: m }, x));

  it('is deterministic for a seed and a place', () => {
    const a = all(map, sites),
      b = all(map, sites);
    expect(b).toEqual(a);
    expect(a.length).toBeGreaterThan(20);
    // a different seed dresses the same place differently
    const other = rough(11);
    other.seed = map.seed + 1;
    expect(all(other, sites)).not.toEqual(a);
  });

  it('does not move when the world grows', () => {
    // the same world tiles with the map's origin 10 tiles further out
    const grown = emptyMap(map.seed, map.w + 10, map.h + 10, Terrain.Grass, -10, -10),
      base = emptyMap(map.seed, map.w, map.h, Terrain.Grass);
    const here = sitesOn(base),
      shifted = here.map((s) => ({
        ...s,
        x: s.x + 10,
        y: s.y + 10,
        street: s.street && {
          ...s.street,
          reach: { x: s.street.reach.x + 10, y: s.street.reach.y + 10 },
        },
        platform: s.platform && {
          ...s.platform,
          reach: { x: s.platform.reach.x + 10, y: s.platform.reach.y + 10 },
        },
      }));
    const a = all(base, here),
      b = all(grown, shifted);
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i++) {
      expect(b[i].id).toBe(a[i].id);
      expect(b[i].frame).toBe(a[i].frame);
      expect(b[i].tx).toBeCloseTo(a[i].tx + 10, 9);
      expect(b[i].ty).toBeCloseTo(a[i].ty + 10, 9);
    }
  });

  it('never lands on a tile the predicate forbids, nor on a place', () => {
    const pieces = all(map, sites);
    for (const p of pieces)
      for (const t of p.tiles) {
        // standing pieces go with the scatter's pictures; flat ones and runs lie under or beside them
        expect(
          staticBlock(map, t.x, t.y, {
            level: p.level,
            ground: 'any',
            scatter: p.layer !== 'object',
          }),
        ).toBeNull();
        for (const s of sites)
          expect(
            t.x >= s.x && t.y >= s.y && t.x < s.x + s.w && t.y < s.y + s.h,
            `${p.id} stands on ${s.key}`,
          ).toBe(false);
      }
    // flat pieces and runs need open grass, not sand
    for (const p of pieces.filter((q) => q.layer === 'ground' || q.axis))
      for (const t of p.tiles)
        expect(
          staticBlock(map, t.x, t.y, { ground: 'grass', scatter: p.layer !== 'object' }),
        ).toBeNull();
  });

  it('dresses each kind of place, and no other', () => {
    const m = clean(map);
    const has = (kind: SiteKind, x: number, y: number, ok: (p: Piece[]) => boolean, w = 1) => {
      // several places, since a rule may pass on one by chance
      let seen = 0;
      for (let k = 0; k < 12; k++) {
        const p = planSite(
          { map: m },
          site(m, kind, x + (k % 4) * 11, y + Math.floor(k / 4) * 11, Dir.N, Dir.S, w),
        );
        if (ok(p)) seen++;
      }
      return seen;
    };
    expect(
      has(
        'farm',
        8,
        8,
        (p) =>
          p.some((q) => q.frame === dressingKey('fence_A')) && p.some((q) => q.layer === 'ground'),
      ),
    ).toBeGreaterThanOrEqual(10);
    expect(
      has(
        'lumber',
        8,
        8,
        (p) => p.every((q) => q.frame === dressingKey('woodpile')) && p.length > 0,
      ),
    ).toBe(12);
    expect(
      has('quarry', 8, 8, (p) => p.length === 2 && p.every((q) => /rocks_/.test(q.frame))),
    ).toBe(12);
    expect(has('warehouse', 8, 8, (p) => p.length >= 2, 2)).toBe(12);
    expect(
      planSite({ map: m }, site(m, 'town', 8, 8, Dir.N, Dir.S, 2)).some(
        (q) => q.layer === 'ground',
      ),
    ).toBe(true);
    // the street door's tile and the track side stay clear of goods
    for (const p of planSite({ map: m }, site(m, 'warehouse', 20, 20, Dir.N, Dir.S, 2)))
      expect(p.tiles.some((t) => t.y > 20 || (t.x === 20 && t.y === 19))).toBe(false);
  });

  it('keeps its pieces within a few tiles of the place, and in their chunk', () => {
    for (const s of sites)
      for (const p of planSite({ map }, s)) {
        expect(Math.abs(p.tx - s.x)).toBeLessThan(8);
        expect(Math.abs(p.ty - s.y)).toBeLessThan(8);
        const c = chunkOf(p);
        expect(c.cx).toBe(Math.floor(Math.round(p.tx) / CHUNK));
      }
  });
});

describe('giving way to the player', () => {
  const map = clean(rough()),
    s = site(map, 'farm', 20, 20);
  const pieces = planSite({ map }, s);
  const free: DynamicEnv = { revealed: () => true };

  it('shows every piece on untouched ground', () => {
    expect(pieces.length).toBeGreaterThan(10);
    for (const p of pieces) expect(showable(map, free, p)).toBe(true);
  });

  it('hides exactly the pieces on a tile that becomes built, and only those', () => {
    const victim = pieces.find((p) => p.layer === 'ground')!.tiles[0];
    for (const kind of ['track', 'road', 'occupied', 'landmark', 'city', 'reserved'] as const) {
      const env: DynamicEnv = {
        ...free,
        [kind]: (x: number, y: number) => x === victim.x && y === victim.y,
      };
      for (const p of pieces) {
        const touches = p.tiles.some((t) => t.x === victim.x && t.y === victim.y);
        expect(showable(map, env, p), `${kind} ${p.id}`).toBe(!touches);
      }
    }
  });

  it('opens a fence run where a tile is covered, leaving whole segments only', () => {
    const fence = pieces.filter((p) => /fence_/.test(p.frame)),
      tile = fence[0].tiles[0],
      env: DynamicEnv = { ...free, track: (x, y) => x === tile.x && y === tile.y },
      left = fence.filter((p) => showable(map, env, p));
    expect(left.length).toBeLessThan(fence.length);
    expect(left.length).toBeGreaterThan(fence.length - 6);
    // each remaining segment is a whole piece with both its tiles free
    for (const p of left) for (const t of p.tiles) expect(dynamicBlock(env, t.x, t.y)).toBeNull();
  });

  it('comes back when the work goes', () => {
    const t = pieces[0].tiles[0];
    expect(showable(map, { ...free, track: (x, y) => x === t.x && y === t.y }, pieces[0])).toBe(
      false,
    );
    expect(showable(map, free, pieces[0])).toBe(true);
  });
});

describe('runs', () => {
  const map = clean(rough());

  /** runs by family and line: the segments' positions along their axis */
  function runs(pieces: Piece[]) {
    const out = new Map<string, number[]>();
    for (const p of pieces) {
      const m = /(fence|hedge|wall)_([AB])$|fence_gate/.exec(p.frame);
      if (!m || !p.axis) continue;
      const family = m[1] ?? 'fence',
        key = `${p.site}|${family}|${p.axis}|${p.axis === 'x' ? p.ty : p.tx}`;
      (out.get(key) ?? out.set(key, []).get(key)!).push(p.axis === 'x' ? p.tx : p.ty);
    }
    return out;
  }

  it('chain at the family step: no overlap, and gaps only in whole steps', () => {
    let checked = 0;
    for (const kind of ['farm', 'town', 'house'] as const)
      for (let k = 0; k < 16; k++) {
        const s = site(
          map,
          kind,
          8 + (k % 4) * 12,
          8 + Math.floor(k / 4) * 12,
          ([Dir.N, Dir.E, Dir.S, Dir.W] as Dir[])[k % 4],
          Dir.S,
          1,
          1,
        );
        for (const [key, at] of runs(planSite({ map }, s))) {
          const family = key.split('|')[1] as keyof typeof SEGMENT_PX,
            step = segmentStep(family);
          at.sort((a, b) => a - b);
          for (let i = 1; i < at.length; i++) {
            const gap = (at[i] - at[i - 1]) / step;
            expect(gap, key).toBeGreaterThan(1 - 1e-6);
            expect(Math.abs(gap - Math.round(gap)), key).toBeLessThan(1e-6);
            checked++;
          }
        }
      }
    expect(checked).toBeGreaterThan(40);
  });

  it('use the measured post-to-post spans', () => {
    expect(segmentStep('fence')).toBe(0.5);
    expect(SEGMENT_PX).toEqual({ fence: 16, hedge: 14, wall: 13.5 });
  });

  it('put a hedge or wall only on garden sides and a fence only in yards', () => {
    const pieces = planSite({ map }, site(map, 'house', 20, 20, Dir.N, null));
    for (const p of pieces) expect(/fence_/.test(p.frame)).toBe(false);
  });
});

describe('direction A pieces', () => {
  it('are never emitted in direction B, and every emitted frame is in the kit', () => {
    const map = clean(rough(3, 96)),
      pieces: Piece[] = [];
    for (let k = 0; k < 120; k++) {
      const kinds: SiteKind[] = [
        'farm',
        'town',
        'house',
        'station',
        'warehouse',
        'lumber',
        'quarry',
      ];
      pieces.push(
        ...planSite(
          { map },
          site(
            map,
            kinds[k % 7],
            6 + (k % 10) * 8,
            6 + Math.floor(k / 10) * 7,
            ([Dir.N, Dir.E, Dir.S, Dir.W] as Dir[])[k % 4],
            Dir.S,
          ),
        ),
      );
    }
    const gates = pieces.filter((p) => /fence_gate$/.test(p.frame));
    expect(gates.length).toBeGreaterThan(5);
    const names = new Set<string>(EMITTABLE.map((n) => dressingKey(n)));
    for (const p of pieces) {
      expect(names.has(p.frame), p.frame).toBe(true);
      const bare = p.frame.slice(p.frame.indexOf('/') + 1);
      if (DIRECTION_A_ONLY.has(bare)) expect(p.axis, p.id).toBe('x');
      if (/_B$/.test(bare)) expect(p.axis).toBe('y');
      if (/_A$/.test(bare) || bare === 'fence_gate') expect(p.axis).toBe('x');
    }
  });

  it('closes a yard edge whose side has no gate piece with an open gap, not a mirror', () => {
    const map = clean(rough(3, 96));
    let gaps = 0;
    for (let k = 0; k < 80; k++) {
      const pieces = planSite(
        { map },
        site(map, 'farm', 10 + (k % 8) * 10, 10 + Math.floor(k / 8) * 8, Dir.N, Dir.S),
      );
      const yEdge = pieces.filter((p) => p.axis === 'y' && /fence_B/.test(p.frame));
      if (yEdge.length === 0) continue;
      // a y edge of the yard has 6 slots, an open one has 4
      const lines = new Map<number, number>();
      for (const p of yEdge) lines.set(p.tx, (lines.get(p.tx) ?? 0) + 1);
      for (const n of lines.values()) if (n === 4) gaps++;
    }
    expect(gaps).toBeGreaterThan(0);
  });
});

describe('paths', () => {
  it('has a picture for exactly the arm pairs that exist', () => {
    expect(pathFrame(Dir.W, Dir.E)).toBe('path_A');
    expect(pathFrame(Dir.E, Dir.W)).toBe('path_A');
    expect(pathFrame(Dir.N, Dir.S)).toBe('path_B');
    expect(pathFrame(Dir.W, Dir.N)).toBe('path_bend_high');
    expect(pathFrame(Dir.S, Dir.E)).toBe('path_bend_low');
    expect(pathFrame(Dir.W, Dir.S)).toBeNull();
    expect(pathFrame(Dir.N, Dir.E)).toBeNull();
    expect(pathFrame(Dir.N, Dir.N)).toBeNull();
  });

  it('joins two doors across a few free tiles with a continuous run', () => {
    const map = clean(rough());
    // two houses 4 tiles apart in a column, doors facing each other
    const a = site(map, 'house', 20, 20, Dir.S, null),
      b = site(map, 'house', 20, 25, Dir.N, null);
    const path = planPaths({ map }, [a, b]);
    expect(path.map((p) => [p.tx, p.ty])).toEqual([
      [20, 21],
      [20, 22],
      [20, 23],
      [20, 24],
    ]);
    expect(path.every((p) => p.frame === dressingKey('path_B') && p.layer === 'ground')).toBe(true);
  });

  it('makes no path where the run is not clean or too far', () => {
    const map = clean(rough());
    const a = site(map, 'house', 20, 20, Dir.S, null),
      b = site(map, 'house', 20, 25, Dir.N, null);
    put(map, 20, 22, 'rock');
    expect(planPaths({ map }, [a, b])).toEqual([]);
    const far = site(map, 'house', 20, 40, Dir.N, null);
    expect(planPaths({ map: clean(map) }, [a, far])).toEqual([]);
  });

  it('turns a corner at most once, only where a bend picture exists', () => {
    const map = clean(rough());
    for (let k = 0; k < 40; k++) {
      const a = site(map, 'house', 20, 20, ([Dir.N, Dir.E, Dir.S, Dir.W] as Dir[])[k % 4], null),
        b = site(
          map,
          'house',
          20 + (k % 5) - 2,
          24 + (k % 3),
          ([Dir.N, Dir.E, Dir.S, Dir.W] as Dir[])[(k >> 2) % 4],
          null,
        );
      const path = planPaths({ map }, [a, b]);
      const bends = path.filter((p) => /bend/.test(p.frame)).length;
      expect(bends).toBeLessThanOrEqual(1);
      // every tile of a path is next to the next one
      for (let i = 1; i < path.length; i++)
        expect(Math.abs(path[i].tx - path[i - 1].tx) + Math.abs(path[i].ty - path[i - 1].ty)).toBe(
          1,
        );
    }
  });
});

describe('the packed atlas', () => {
  const atlas = JSON.parse(readFileSync('public/assets/dressing.json', 'utf8')) as {
    resolution: number;
    frames: Record<string, { x: number; y: number; w: number; h: number; ax: number; ay: number }>;
  };

  it('is at four texels per world pixel', () => {
    expect(atlas.resolution).toBe(4);
  });

  it('holds every frame the placement can emit, and the shadow', () => {
    for (const n of EMITTABLE) expect(atlas.frames[dressingKey(n)], n).toBeDefined();
    expect(atlas.frames[dressingKey(SHADOW_FRAME)]).toBeDefined();
  });

  it('anchors every frame inside itself', () => {
    for (const [k, f] of Object.entries(atlas.frames)) {
      expect(f.ax, k).toBeGreaterThanOrEqual(0);
      expect(f.ax, k).toBeLessThanOrEqual(f.w);
      expect(f.ay, k).toBeGreaterThanOrEqual(0);
      expect(f.ay, k).toBeLessThanOrEqual(f.h);
    }
  });
});
