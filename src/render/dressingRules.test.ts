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
  clearingOf,
  dynamicBlock,
  MAX_ALONG_RAIL,
  pathCrossings,
  pathFrame,
  planAll,
  planPaths,
  planSite,
  railChain,
  showable,
  staticBlock,
  tileBlock,
  YARD_KINDS,
  type BlockKind,
  type DressingSite,
  type DynamicEnv,
  type Piece,
  type SiteKind,
  type YardKind,
} from './dressingRules';
import {
  EMITTABLE,
  FLOWER_BEDS,
  SEGMENT_PX,
  SHADOW_FRAME,
  YARD_PIECES,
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
      expect(tileBlock({ map: m }, 2, 2, { scatter: false })).toBeNull();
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
    expect(
      tileBlock({ map: m, revealed: () => true }, 5, 5, { level: 0, scatter: false }),
    ).toBeNull();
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
    const pieces = all(map, sites),
      // a run or a pillar stands on a line: trees and rocks beside it are no bar
      onLine = (p: Piece) => !!p.axis || /wall_pillar/.test(p.frame);
    for (const p of pieces)
      for (const t of p.tiles) {
        // standing pieces go with the scatter; the renderer clears it under flat ones
        const block = staticBlock(map, t.x, t.y, {
          level: p.level,
          ground: 'any',
          scatter: false,
          woods: onLine(p) || /woodpile/.test(p.frame),
        });
        expect(onLine(p) && block === 'prop' ? null : block, p.id).toBeNull();
        for (const s of sites)
          expect(
            t.x >= s.x && t.y >= s.y && t.x < s.x + s.w && t.y < s.y + s.h,
            `${p.id} stands on ${s.key}`,
          ).toBe(false);
      }
    // flat pieces need open grass, not sand
    for (const p of pieces.filter((q) => q.layer === 'ground'))
      for (const t of p.tiles)
        expect(staticBlock(map, t.x, t.y, { ground: 'grass', scatter: false })).toBeNull();
  });

  it('carries a path under the rails and hides everything else there', () => {
    const map = clean(rough()),
      rails = { track: () => true },
      path = planPaths({ map }, [
        site(map, 'house', 20, 20, Dir.S, null),
        site(map, 'house', 20, 25, Dir.N, null),
      ])[0],
      crop = planSite({ map }, site(map, 'farm', 20, 20, Dir.N, null)).find(
        (p) => p.layer === 'ground',
      )!;
    expect(showable(map, rails, path)).toBe(true);
    expect(showable(map, rails, crop)).toBe(false);
    expect(showable(map, { ...rails, occupied: () => true }, path)).toBe(false);
  });

  it('runs a fence past a tree standing outside the yard', () => {
    const map = clean(rough()),
      farm = site(map, 'farm', 20, 20, Dir.N, null),
      fences = () => planSite({ map }, farm).filter((p) => /fence/.test(p.frame)),
      before = fences();
    // a tree on the outer tile of one segment
    const inYard = new Set(
        planSite({ map }, farm)
          .filter((p) => p.tiles.length === 1)
          .map((p) => `${p.tiles[0].x},${p.tiles[0].y}`),
      ),
      outer = before
        .flatMap((p) => p.tiles)
        .find((t) => !inYard.has(`${t.x},${t.y}`) && Math.abs(t.x - 20) + Math.abs(t.y - 20) > 3)!;
    put(map, outer.x, outer.y, 'pine');
    expect(fences().length).toBe(before.length);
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
    // a town gets a yard (one kind in ten is none at all)
    let yards = 0;
    for (let k = 0; k < 12; k++)
      if (planSite({ map: m }, site(m, 'town', 8 + k * 4, 8, Dir.N, Dir.S, 2)).length) yards++;
    expect(yards).toBeGreaterThanOrEqual(9);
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
      const m = /(fence|hedge|wall)_([AB]|end_[xy][mp])$|fence_gate/.exec(p.frame);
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

  it('put a fence only where a yard has one: a farm, a paddock, a haystack', () => {
    for (let k = 0; k < 24; k++)
      for (const p of planSite(
        { map },
        site(map, 'house', 8 + (k % 6) * 9, 8 + (k >> 3) * 9, Dir.N, null),
      ))
        if (/fence_/.test(p.frame)) expect(['paddock', 'haystack_fence'], p.id).toContain(p.yard);
  });
});

describe('pieces by their axis', () => {
  it('face the axis of their run, and every emitted frame is in the kit', () => {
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
    // gates on edges of both directions, and hedge runs rounded at their free ends
    expect(pieces.filter((p) => /fence_gate$/.test(p.frame)).length).toBeGreaterThan(3);
    expect(pieces.filter((p) => /fence_gate_B$/.test(p.frame)).length).toBeGreaterThan(3);
    expect(pieces.filter((p) => /hedge_end_/.test(p.frame)).length).toBeGreaterThan(5);
    const names = new Set<string>(EMITTABLE.map((n) => dressingKey(n)));
    for (const p of pieces) {
      expect(names.has(p.frame), p.frame).toBe(true);
      const bare = p.frame.slice(p.frame.indexOf('/') + 1);
      // the yard pieces that come in both axes are single things, not runs: no axis of their own
      if (bare.startsWith('yard_')) continue;
      if (/_B$|_end_y/.test(bare)) expect(p.axis, p.id).toBe('y');
      if (/_A$|_end_x/.test(bare) || bare === 'fence_gate') expect(p.axis, p.id).toBe('x');
    }
  });
});

describe('lumber clearing', () => {
  it('fells only in front of the camp, and stacks wood there when forest closes round it', () => {
    const map = emptyMap(3, 48, 48, Terrain.Forest);
    map.terrain[20 * 48 + 20] = Terrain.Grass;
    const s = site(map, 'lumber', 20, 20, Dir.N, Dir.W);
    const felled = clearingOf(s);
    for (const t of felled) expect(t.x > s.x || t.y > s.y, `${t.x},${t.y}`).toBe(true);
    const piles = planSite({ map }, s);
    expect(piles.length).toBeGreaterThan(0);
    for (const p of piles) {
      expect(p.frame).toBe(dressingKey('woodpile'));
      expect(felled.some((t) => t.x === p.tiles[0].x && t.y === p.tiles[0].y)).toBe(true);
    }
    expect(clearingOf(site(map, 'farm', 20, 20))).toEqual([]);
  });
});

/** The arms a path picture has, from its name. */
const ARMS: Record<string, Dir[]> = Object.fromEntries(
  Array.from({ length: 15 }, (_, k) => {
    const arms = ([Dir.N, Dir.E, Dir.S, Dir.W] as Dir[]).filter((d) => (k + 1) & (1 << d));
    return [dressingKey(pathFrame(arms)!), arms];
  }),
);

describe('paths', () => {
  it('has a picture of its own for every set of arms', () => {
    expect(Object.keys(ARMS)).toHaveLength(15);
    expect(pathFrame([Dir.W, Dir.E])).toBe('path_A');
    expect(pathFrame([Dir.N, Dir.S])).toBe('path_B');
    expect(pathFrame([Dir.W, Dir.N])).toBe('path_bend_high');
    expect(pathFrame([Dir.S, Dir.E])).toBe('path_bend_low');
    expect(pathFrame([])).toBeNull();
  });

  /** Every arm of a path tile meets the next tile's arm, or a door's building. */
  function expectJoined(path: Piece[], sites: DressingSite[]) {
    const at = new Map(
      path.filter((p) => p.id.startsWith('path')).map((p) => [`${p.tx},${p.ty}`, p]),
    );
    const built = (x: number, y: number) =>
      sites.some((s) => x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h);
    for (const p of at.values())
      for (const d of ARMS[p.frame]) {
        const x = p.tx + DX[d],
          y = p.ty + DY[d];
        if (built(x, y)) continue;
        const next = at.get(`${x},${y}`);
        expect(next, `${p.id} has an open arm`).toBeDefined();
        expect(ARMS[next!.frame]).toContain((d + 2) % 4);
      }
  }

  it('joins two doors across a few free tiles with a continuous run', () => {
    const map = clean(rough());
    const a = site(map, 'house', 20, 20, Dir.S, null),
      b = site(map, 'house', 20, 25, Dir.N, null);
    const path = planPaths({ map }, [a, b]);
    expect(path.map((p) => [p.tx, p.ty]).sort()).toEqual([
      [20, 21],
      [20, 22],
      [20, 23],
      [20, 24],
    ]);
    expect(path.every((p) => p.frame === dressingKey('path_B') && p.layer === 'ground')).toBe(true);
  });

  it('goes round what is in the way, and gives up on a door too far', () => {
    const map = clean(rough());
    const a = site(map, 'house', 20, 20, Dir.S, null),
      b = site(map, 'house', 20, 25, Dir.N, null);
    put(map, 20, 22, 'rock');
    const path = planPaths({ map }, [a, b]);
    expect(path.length).toBeGreaterThan(4);
    expect(path.some((p) => p.tx === 20 && p.ty === 22)).toBe(false);
    expectJoined(path, [a, b]);
    const far = site(map, 'house', 20, 40, Dir.N, null);
    expect(planPaths({ map: clean(map) }, [a, far])).toEqual([]);
  });

  it('leaves no open arm, whatever the doors and however many places share the way', () => {
    const map = clean(rough()),
      dirs = [Dir.N, Dir.E, Dir.S, Dir.W] as Dir[];
    let junctions = 0;
    for (let k = 0; k < 40; k++) {
      const sites = [
        site(map, 'house', 20, 20, dirs[k % 4], null),
        site(map, 'house', 20 + (k % 5) - 2, 24 + (k % 3), dirs[(k >> 2) % 4], null),
        site(map, 'house', 24 + (k % 2), 21 + (k % 4), dirs[(k >> 1) % 4], null),
        site(map, 'house', 17, 22 + (k % 3), dirs[(k + 1) % 4], null),
      ];
      const path = planPaths({ map }, sites);
      expectJoined(path, sites);
      junctions += path.filter((p) => /path_T|path_cross/.test(p.frame)).length;
    }
    expect(junctions).toBeGreaterThan(5);
  });

  it('gives a door no path reaches a patch of trodden ground', () => {
    const map = clean(rough());
    const p = planPaths({ map }, [site(map, 'station', 20, 20, Dir.N, Dir.S)]);
    expect(p.map((q) => [q.frame, q.tx, q.ty])).toEqual([[dressingKey('path_patch'), 20, 19]]);
  });
});

describe('neighbouring places', () => {
  it('plan nothing on a building or on each other, and lead no path over a piece', () => {
    let paths = 0;
    for (let k = 0; k < 12; k++) {
      const map = clean(rough(11 + k)),
        sites = [
          site(map, 'farm', 20, 20, Dir.S, null, 2, 2),
          site(map, 'station', 24, 20 + (k % 3), Dir.S, null),
          site(map, 'town', 20, 25, Dir.N, null, 2, 2),
          site(map, 'warehouse', 17 - (k % 2), 21, Dir.E, null),
        ],
        plans = planAll({ map }, sites),
        singles = [...plans.values()]
          .flat()
          .filter((p) => p.layer === 'ground' || p.tiles.length === 1),
        by = new Map<string, string>();
      for (const p of singles) {
        const { x, y } = p.tiles[0],
          built = sites.some((s) => x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h);
        expect(built, p.id).toBe(false);
        expect(by.get(`${x},${y}`) ?? p.site, p.id).toBe(p.site);
        by.set(`${x},${y}`, p.site);
      }
      for (const q of planPaths({ map }, sites, plans)) {
        paths++;
        expect(by.has(`${q.tx},${q.ty}`), q.id).toBe(false);
      }
    }
    expect(paths).toBeGreaterThan(20);
  });
});

const DIRS = [Dir.N, Dir.E, Dir.S, Dir.W] as Dir[];

/** The tiles a piece takes: a flat piece or a single thing; a run or a pillar takes none. */
const takes = (p: Piece) => p.layer === 'ground' || p.tiles.length === 1;
/** The line between two neighbouring tiles, as a run stands on it. */
const lineOf = (p: Piece) => {
  const [a, b] = p.tiles;
  return a.x < b.x || a.y < b.y ? `${a.x},${a.y}|${b.x},${b.y}` : `${b.x},${b.y}|${a.x},${a.y}`;
};

describe('yards', () => {
  const map = clean(rough(5, 96));
  /**
   * A house at a spot on a loose grid wide apart enough that its yard has the room it likes (not on
   * a lattice: the places hash by position, and a lattice of equal steps would favour some kinds).
   */
  const lone = (k: number, street: Dir) =>
    site(
      map,
      'house',
      6 + (k % 10) * 8 + ((k * 7) % 5),
      6 + Math.floor(k / 10) * 8 + ((k * 3) % 4),
      street,
      null,
    );

  it('come in at least eight compositions, each made of pieces', () => {
    const seen = new Map<YardKind, number>();
    for (let k = 0; k < 120; k++)
      for (const street of DIRS) {
        const s = lone(k, street),
          pieces = planSite({ map }, s),
          kinds = new Set(pieces.map((p) => p.yard));
        // a place's pieces belong to one yard
        expect(kinds.size, s.key).toBeLessThanOrEqual(1);
        for (const y of kinds) if (y) seen.set(y, (seen.get(y) ?? 0) + 1);
      }
    const used = [...seen.keys()].filter((y) => y !== 'bare');
    expect(used.length).toBeGreaterThanOrEqual(8);
    for (const y of YARD_KINDS) if (y !== 'bare') expect(seen.get(y), y).toBeGreaterThan(5);
    // none of them takes the lot: the commonest is under a third of the houses
    const total = [...seen.values()].reduce((a, b) => a + b, 0);
    expect(Math.max(...seen.values()) / total).toBeLessThan(0.34);
  });

  it('use every picture of the yard kit, and line the long ones up with the wall they stand by', () => {
    const seen = new Set<string>();
    for (let k = 0; k < 120; k++)
      for (const street of DIRS) {
        const s = lone(k, street);
        for (const p of planSite({ map }, s)) {
          const bare = p.frame.slice(p.frame.indexOf('/') + 1);
          seen.add(bare);
          const along = /^yard_(?:washing|handcart|barrow)_([AB])$/.exec(bare)?.[1];
          if (!along) continue;
          const t = p.tiles[0];
          // the _A picture runs along x: it stands on the row north or south of the house
          if (along === 'A') expect(Math.abs(t.y - s.y), p.id).toBe(1);
          else expect(Math.abs(t.x - s.x), p.id).toBe(1);
        }
      }
    for (const name of YARD_PIECES) expect(seen.has(name), name).toBe(true);
    for (const name of FLOWER_BEDS) expect(seen.has(name), name).toBe(true);
  });

  it('are decided from the seed and the place alone, never from anything else', () => {
    for (let k = 0; k < 30; k++)
      for (const street of DIRS) {
        const s = lone(k, street),
          a = planSite({ map }, s);
        expect(planSite({ map }, s)).toEqual(a);
        expect(planSite({ map: { ...map } as GameMap }, s)).toEqual(a);
      }
    // another seed dresses the same houses differently
    const other = { ...map, seed: map.seed + 7 } as GameMap;
    let differ = 0;
    for (let k = 0; k < 30; k++)
      if (
        JSON.stringify(planSite({ map: other }, lone(k, Dir.S))) !==
        JSON.stringify(planSite({ map }, lone(k, Dir.S)))
      )
        differ++;
    expect(differ).toBeGreaterThan(20);
  });

  it('are oriented to the door: beside it or behind it, the front kept for the path', () => {
    const front = [Dir.N, Dir.E, Dir.S, Dir.W].map((d) => [DX[d], DY[d]]);
    let beds = 0;
    for (let k = 0; k < 120; k++)
      for (const street of DIRS) {
        const s = lone(k, street),
          [fx, fy] = front[street];
        for (const p of planSite({ map }, s))
          for (const t of p.tiles) {
            // how far the tile lies in front of the house, along the way the door looks
            const ahead = (t.x - s.x) * fx + (t.y - s.y) * fy;
            // a run stands between two tiles: the one on the yard's side counts
            const own = p.axis
              ? Math.min(...p.tiles.map((q) => (q.x - s.x) * fx + (q.y - s.y) * fy))
              : ahead;
            expect(own, p.id).toBeLessThanOrEqual(p.yard === 'front_garden' ? 1 : 0);
            // and never on the door's outside, or the tile past it
            expect(takes(p) && t.x === s.street!.reach.x && t.y === s.street!.reach.y, p.id).toBe(
              false,
            );
            if (p.yard === 'front_garden' && p.layer === 'ground') {
              beds++;
              // a bed either side of the path, on the row of the door's outside
              expect(ahead, p.id).toBe(1);
              expect(t.x === s.street!.reach.x && t.y === s.street!.reach.y).toBe(false);
            }
          }
      }
    expect(beds).toBeGreaterThan(20);
  });

  it('turn with the door: the same ground and seed, the door on another side, a yard on the same kind of side', () => {
    // a yard that sits beside the house stays beside it whichever way the door looks
    for (let k = 0; k < 60; k++) {
      const sides = new Set<number>();
      for (const street of DIRS) {
        const s = lone(k, street);
        for (const p of planSite({ map }, s))
          if (p.yard === 'plot' && p.layer === 'ground') {
            const t = p.tiles[0];
            sides.add(Math.abs(t.x - s.x) + Math.abs(t.y - s.y));
          }
      }
      // beside the house (distance 1) or on its back corner (2)
      for (const d of sides) expect(d).toBeLessThanOrEqual(2);
    }
  });

  it('keep to free ground: nothing on water, a building or the door, and a yard moves where it has no room', () => {
    // a house in a pool of water on all sides but one: whatever yard it gets lies on land, and a
    // yard that needs the drowned side is swapped for one that does not
    const m = clean(rough(9, 64));
    for (let k = 0; k < 80; k++) {
      const x = 8 + (k % 8) * 6,
        y = 8 + Math.floor(k / 8) * 6,
        s = site(m, 'house', x, y, DIRS[k % 4], null),
        wet = (dx: number, dy: number) => (m.terrain[(y + dy) * m.w + x + dx] = Terrain.Water);
      const keep = DIRS[(k >> 2) % 4];
      for (const d of DIRS) if (d !== keep && d !== s.street!.side) wet(DX[d], DY[d]);
      for (const p of planSite({ map: m }, s))
        for (const t of p.tiles) expect(m.terrain[t.y * m.w + t.x], p.id).not.toBe(Terrain.Water);
    }
  });

  it('never overlap their neighbours: tiles, lines, buildings and the doors stay apart', () => {
    let pieces = 0;
    for (let k = 0; k < 16; k++) {
      const m = clean(rough(20 + k, 64)),
        sites: DressingSite[] = [];
      // a village: houses two to three tiles apart, doors every way
      for (let i = 0; i < 24; i++)
        sites.push(
          site(
            m,
            'house',
            10 + (i % 6) * (2 + (k % 2)),
            10 + Math.floor(i / 6) * (2 + ((k >> 1) % 2)),
            DIRS[(i * 3 + k) % 4],
            null,
          ),
        );
      const plans = planAll({ map: m }, sites),
        tiles = new Map<string, string>(),
        lines = new Map<string, string>(),
        doors = new Set<string>();
      for (const s of sites) {
        doors.add(`${s.street!.reach.x},${s.street!.reach.y}`);
        // the tile beyond the door too
        doors.add(
          `${s.street!.reach.x + DX[s.street!.side]},${s.street!.reach.y + DY[s.street!.side]}`,
        );
      }
      for (const [key, list] of plans)
        for (const p of list) {
          pieces++;
          if (takes(p))
            for (const t of p.tiles) {
              const at = `${t.x},${t.y}`;
              expect(tiles.get(at) ?? key, `${p.id} on ${at}`).toBe(key);
              tiles.set(at, key);
              expect(doors.has(at), `${p.id} on a door's way`).toBe(false);
              expect(
                sites.some((s) => t.x >= s.x && t.y >= s.y && t.x < s.x + s.w && t.y < s.y + s.h),
                p.id,
              ).toBe(false);
            }
          if (p.axis) {
            const line = lineOf(p);
            // a place's own run may be several segments on one line; two places' may not share it
            expect(lines.get(line) ?? key, `${p.id} shares a line`).toBe(key);
            lines.set(line, key);
          }
        }
    }
    expect(pieces).toBeGreaterThan(200);
  });

  it('leave every street door a way out: a path or a patch, and the doors that can join do', () => {
    for (let k = 0; k < 16; k++) {
      const m = clean(rough(40 + k, 64)),
        sites: DressingSite[] = [];
      for (let i = 0; i < 20; i++)
        sites.push(
          site(
            m,
            'house',
            12 + (i % 5) * (3 + (k % 2)),
            12 + Math.floor(i / 5) * 3,
            DIRS[(i * 5 + k) % 4],
            null,
          ),
        );
      const plans = planAll({ map: m }, sites),
        path = planPaths({ map: m }, sites, plans),
        at = new Map(path.map((p) => [`${p.tx},${p.ty}`, p]));
      for (const s of sites) {
        const r = s.street!.reach,
          p = at.get(`${r.x},${r.y}`);
        // a house next to others joins them: a patch is for a door with no one to join
        expect(p, `${s.key} has no way out`).toBeDefined();
        expect(/path_patch/.test(p!.frame), `${s.key} is left on a patch`).toBe(false);
      }
    }
  });
});

describe('paths and rails', () => {
  /** The net a set of path pieces makes: tile to its arm bits. */
  const netOf = (path: Piece[]) => {
    const net = new Map<string, number>();
    for (const p of path) {
      const arms = ARMS[p.frame];
      if (arms)
        net.set(
          `${p.tx},${p.ty}`,
          arms.reduce((m, d) => m | (1 << d), 0),
        );
    }
    return net;
  };
  const along =
    (row: number, from = 0, to = 60) =>
    (x: number, y: number) =>
      y === row && x >= from && x <= to;

  it('reads a rail the way the rule does: the tiles round it count, the rail itself does not', () => {
    const rail = along(10);
    // a straight run of six tiles beside the rail is too long (the count stops past the limit); a
    // crossing of one track is two
    const beside = new Map<string, number>();
    for (let x = 5; x < 11; x++) beside.set(`${x},11`, (x > 5 ? 8 : 0) | (x < 10 ? 2 : 0));
    expect(railChain(beside, rail)).toBeGreaterThan(MAX_ALONG_RAIL);
    const across = new Map<string, number>();
    for (let y = 8; y < 13; y++) across.set(`20,${y}`, (y > 8 ? 1 : 0) | (y < 12 ? 4 : 0));
    expect(railChain(across, rail)).toBe(2);
    expect(MAX_ALONG_RAIL).toBe(3);
  });

  it('never runs more than three tiles in a row beside a rail', () => {
    let hugging = 0,
      kept = 0;
    for (let k = 0; k < 40; k++) {
      const m = clean(rough(60 + k, 64)),
        row = 21 + (k % 3),
        rail = along(row, 8, 56),
        sites: DressingSite[] = [];
      // two houses and some more, on both sides of a rail, whose doors face along it
      sites.push(site(m, 'house', 14, row - 1 - (k % 2), Dir.E, null));
      sites.push(site(m, 'house', 14 + 7 + (k % 3), row - 1 - (k % 2), Dir.W, null));
      sites.push(site(m, 'house', 18, row + 2 + (k % 2), Dir.N, null));
      sites.push(site(m, 'house', 22 + (k % 4), row + 2 + (k % 2), Dir.N, null));
      const plans = planAll({ map: m }, sites),
        without = netOf(planPaths({ map: m }, sites, plans)),
        withRail = netOf(planPaths({ map: m, track: rail }, sites, plans));
      if (railChain(without, rail) > MAX_ALONG_RAIL) hugging++;
      expect(railChain(withRail, rail), `seed ${k}`).toBeLessThanOrEqual(MAX_ALONG_RAIL);
      if (withRail.size) kept++;
    }
    // the test has teeth: without the rail the same doors do run along it
    expect(hugging).toBeGreaterThan(10);
    expect(kept).toBeGreaterThan(30);
  });

  it('keeps off a rail however the rail runs, and when two routes meet beside it', () => {
    for (let k = 0; k < 60; k++) {
      const m = clean(rough(100 + k, 64)),
        col = k % 2 === 1,
        at = 24 + (k % 4),
        rail = col
          ? (x: number, y: number) => x === at && y >= 6 && y <= 58
          : (x: number, y: number) => y === at && x >= 6 && x <= 58,
        sites: DressingSite[] = [];
      for (let i = 0; i < 8; i++) {
        const along = 12 + i * 4 + (k % 3),
          off = (i % 2 ? 2 : -2) - (i % 2 ? 0 : 0) + at - (i % 3 === 0 ? 1 : 0);
        sites.push(
          col
            ? site(m, 'house', off, along, DIRS[(i + k) % 4], null)
            : site(m, 'house', along, off, DIRS[(i + k) % 4], null),
        );
      }
      const net = netOf(planPaths({ map: m, track: rail }, sites, planAll({ map: m }, sites)));
      expect(railChain(net, rail), `case ${k}`).toBeLessThanOrEqual(MAX_ALONG_RAIL);
    }
  });

  it('crosses a rail straight on, one tile at a time, and only where the game says it may', () => {
    const m = clean(rough()),
      a = site(m, 'house', 20, 20, Dir.S, null),
      b = site(m, 'house', 20, 25, Dir.N, null),
      rail = along(22);
    // free to cross: straight over the rail on the line between the doors
    const free = planPaths({ map: m, track: rail }, [a, b]);
    expect(free.length).toBeGreaterThan(0);
    const cross = pathCrossings(free, rail);
    expect(cross.size).toBe(1);
    expect(cross.get('20,22')).toBe('y');
    // square to the track: the rail runs along x, so a path along y crosses it
    expect(
      pathCrossings(
        planPaths({ map: m, track: rail, crossAxis: (x, y) => (rail(x, y) ? 'y' : null) }, [a, b]),
        rail,
      ).size,
    ).toBe(1);
    // a rail where the game lays no level crossing (a curve, a switch): no path over it
    const none = planPaths({ map: m, track: rail, crossAxis: () => null }, [a, b]);
    expect(pathCrossings(none, rail).size).toBe(0);
    for (const p of none) expect(rail(p.tx, p.ty), p.id).toBe(false);
    // every crossing tile is a straight piece, entered and left on the same line
    for (const p of free) if (rail(p.tx, p.ty)) expect(/path_[AB]$/.test(p.frame), p.id).toBe(true);
    // a path along the rail's own axis is not a crossing
    expect(
      pathCrossings(
        planPaths({ map: m, track: rail, crossAxis: (x, y) => (rail(x, y) ? 'x' : null) }, [a, b]),
        rail,
      ).size,
    ).toBe(0);
  });

  it('bends as seldom as the ground allows', () => {
    const bends = (path: Piece[]) => path.filter((p) => /bend/.test(p.frame)).length;
    for (let k = 0; k < 20; k++) {
      const m = clean(rough(200 + k, 64)),
        a = site(m, 'house', 20, 20, Dir.S, null),
        b = site(m, 'house', 26 + (k % 5), 26 + (k % 3), Dir.N, null);
      // across open ground two doors are joined by one bend, or none when they line up
      expect(bends(planPaths({ map: m }, [a, b])), `case ${k}`).toBeLessThanOrEqual(2);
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
