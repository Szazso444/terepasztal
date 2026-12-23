import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain, type GameMap, type PropKind } from '../world/tiles';
import { NO_LEVEL } from '../world/elevation';
import { DIR_DX, DIR_DY, Dir } from '../engine/iso';
import { scatterFor } from './scatter';
import {
  BLOCK_KINDS,
  chunkOf,
  CHUNK,
  clearingOf,
  dynamicBlock,
  MAX_ALONG_RAIL,
  pathCrossings,
  pathJoins,
  pathFrame,
  layoutAll,
  planAll,
  planCountry,
  planPaths,
  planSite,
  planVerges,
  railChain,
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
  COUNTRY_PIECES,
  WORKS_PIECES,
  EMITTABLE,
  FLOWER_BEDS,
  SEGMENT_PX,
  SHADOW_FRAME,
  SQUARE_PIECES,
  STREET_PIECES,
  TOWN_PIECES,
  YARD_PIECES,
  dressingKey,
  segmentStep,
} from './dressingKit';
import type { YardStage } from './dressingStage';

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
  stage?: YardStage,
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
    stage,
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

/** What a lumber camp sets out. */
const LUMBER_THINGS = /woodpile|log_stack|board_stack|sawdust|log_sledge/;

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
      onLine = (p: Piece) => !!p.axis || /wall_pillar/.test(p.frame),
      // a square is laid over the wild flowers and bushes
      laid = (p: Piece) => /^(town|station)@.*\|(cobble|market|civic)\|/.test(p.id);
    for (const p of pieces)
      for (const t of p.tiles) {
        // standing pieces go with the scatter; the renderer clears it under flat ones
        const block = staticBlock(map, t.x, t.y, {
          level: p.level,
          ground: 'any',
          scatter: false,
          // a lumber camp's things stand on the ground it has cleared
          woods: onLine(p) || /\|woodpile\|/.test(p.id),
          laid: laid(p),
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
        expect(
          staticBlock(map, t.x, t.y, { ground: 'grass', scatter: false, laid: laid(p) }),
        ).toBeNull();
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
      has('lumber', 8, 8, (p) => p.every((q) => LUMBER_THINGS.test(q.frame)) && p.length >= 3),
    ).toBe(12);
    expect(
      has(
        'quarry',
        8,
        8,
        (p) =>
          p.length === 5 &&
          p.every((q) => /rocks_|stone_|mine_tub|ore_heap|grindstone|workbench/.test(q.frame)),
      ),
    ).toBe(12);
    expect(has('warehouse', 8, 8, (p) => p.length >= 2, 2)).toBe(12);
    // a town hall's forecourt grows with the town: nothing round no houses, more with each step
    const hall = (stage: YardStage) =>
      planSite({ map: m }, site(m, 'town', 20, 20, Dir.N, Dir.S, 2, 1, stage)).length;
    expect(hall(0)).toBe(0);
    for (let t = 1; t <= 4; t++)
      expect(hall(t as YardStage)).toBeGreaterThan(hall((t - 1) as YardStage));
    // the street door's tile and the track side stay clear of goods
    for (const p of planSite({ map: m }, site(m, 'warehouse', 20, 20, Dir.N, Dir.S, 2)))
      expect(p.tiles.some((t) => t.y > 20 || (t.x === 20 && t.y === 19))).toBe(false);
  });

  it('gives a grown town its fountain and three stalls, whichever door faces the square', () => {
    const m = emptyMap(7, 64, 64, Terrain.Grass);
    // wild flowers before the hall are no bar: the square is laid over them
    for (let x = 18; x < 24; x++) for (const y of [21, 22, 23]) put(m, x, y, 'flowers');
    for (const side of [Dir.N, Dir.S])
      for (const door of [0, 1]) {
        const s = site(m, 'town', 20, 20, side, null, 2, 1, 4);
        s.street!.reach.x += door;
        const pieces = layoutAll({ map: m }, [s]).get(s.key)!,
          count = (name: RegExp) => pieces.filter((p) => name.test(p.frame)).length;
        expect(count(/fountain$/), `${side}/${door}`).toBeGreaterThanOrEqual(1);
        expect(count(/stall_/), `${side}/${door}`).toBe(3);
      }
  });

  it('sets nothing of a town out on the rails', () => {
    const m = emptyMap(7, 64, 64, Terrain.Grass),
      track = (_: number, y: number) => y === 24 || y === 22;
    const s = site(m, 'town', 20, 20, Dir.S, null, 2, 1, 4);
    const stood = layoutAll({ map: m, track }, [s])
      .get(s.key)!
      .filter((p) => p.layer === 'object');
    expect(stood.length).toBeGreaterThan(5);
    for (const p of stood) for (const t of p.tiles) expect(track(t.x, t.y), p.frame).toBe(false);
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
      const m = /(fence|picket|hedge|wall)_([AB])$|fence_gate/.exec(p.frame);
      if (!m || !p.axis) continue;
      const family = m[1] ?? 'fence',
        // one line between two tiles is one run; neighbouring lines are each centred on their own
        key = `${p.site}|${family}|${p.axis}|${lineOf(p)}|${p.axis === 'x' ? p.ty : p.tx}`;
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
          (1 + (k % 4)) as YardStage,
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
    expect(SEGMENT_PX).toEqual({ fence: 16, picket: 16, hedge: 14, wall: 13.5 });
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
    // gates on edges of both directions
    expect(pieces.filter((p) => /fence_gate$/.test(p.frame)).length).toBeGreaterThan(3);
    expect(pieces.filter((p) => /fence_gate_B$/.test(p.frame)).length).toBeGreaterThan(3);
    const names = new Set<string>(EMITTABLE.map((n) => dressingKey(n)));
    for (const p of pieces) {
      expect(names.has(p.frame), p.frame).toBe(true);
      const bare = p.frame.slice(p.frame.indexOf('/') + 1);
      // only the runs carry an axis: the other pieces that come in both are single things
      if (!/^(fence|picket|hedge|wall)_|^fence_gate/.test(bare) || bare === 'wall_pillar') continue;
      expect(p.axis, p.id).toBe(/_B$/.test(bare) ? 'y' : 'x');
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
      expect(p.frame).toMatch(LUMBER_THINGS);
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
    // no path between them: each door has its own patch of trodden ground
    for (const p of planPaths({ map: clean(map) }, [a, far]))
      expect(p.frame).toBe(dressingKey('path_patch'));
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
          site(map, 'town', 20, 25, Dir.N, null, 2, 2, 4),
          site(map, 'warehouse', 17 - (k % 2), 21, Dir.E, null),
        ],
        plans = planAll({ map }, sites),
        singles = [...plans.values()]
          .flat()
          // paving is walked on: it takes its tile from nothing
          .filter((p) => !p.walk && (p.layer === 'ground' || p.tiles.length === 1)),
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
const takes = (p: Piece) => !p.walk && (p.layer === 'ground' || p.tiles.length === 1);
/** The line between two neighbouring tiles, as a run stands on it. */
const lineOf = (p: Piece) => {
  const [a, b] = p.tiles;
  return a.x < b.x || a.y < b.y ? `${a.x},${a.y}|${b.x},${b.y}` : `${b.x},${b.y}|${a.x},${a.y}`;
};

describe('beds and paving', () => {
  // the living-world town: rows of houses on lanes, every one grown, a hall and a station by them
  const map = emptyMap(4242, 64, 64, Terrain.Grass),
    sites: DressingSite[] = [];
  for (const [dy, side] of [
    [-6, Dir.S],
    [-4, Dir.N],
    [-1, Dir.S],
    [1, Dir.N],
    [4, Dir.S],
    [6, Dir.N],
  ] as const)
    for (let k = 0; k < 10; k++)
      sites.push(site(map, 'house', 20 + 2 * k, 30 + dy, side, null, 1, 1, 4));
  sites.push(site(map, 'town', 24, 39, Dir.N, Dir.S, 2, 1, 4));
  sites.push(site(map, 'station', 27, 39, Dir.N, Dir.S, 1, 1, 4));
  const road = (_x: number, y: number) => [25, 30, 35].includes(y);

  it('never puts two places’ ground on a tile, nor paving on a bed', () => {
    for (const stage of [2, 3, 4] as const) {
      const all = [
        ...planAll(
          { map, road },
          sites.map((s) => ({ ...s, stage })),
        ).values(),
      ].flat();
      const tiles = new Map<string, typeof all>();
      for (const p of all.filter((q) => q.layer === 'ground')) {
        const k = `${p.tiles[0].x},${p.tiles[0].y}`;
        tiles.set(k, [...(tiles.get(k) ?? []), p]);
      }
      const beds = (ps: typeof all) => ps.filter((p) => !p.walk && !p.frame.endsWith('path_patch'));
      for (const ps of tiles.values()) {
        expect(new Set(ps.map((p) => p.site)).size).toBe(1);
        if (beds(ps).length) expect(ps.some((p) => p.walk)).toBe(false);
      }
      // a rich town keeps gardens, and a scarecrow only stands on a bed, in one bed of three at most
      const garden = [...tiles.values()].filter((ps) => beds(ps).length),
        scarecrows = all.filter((p) => p.frame.endsWith('yard_scarecrow'));
      expect(garden.length).toBeGreaterThan(30);
      expect(scarecrows.length).toBeLessThan(garden.length / 3);
      for (const p of scarecrows)
        expect(beds(tiles.get(`${p.tiles[0].x},${p.tiles[0].y}`) ?? []).length).toBeGreaterThan(0);
    }
  });
});

describe('yards', () => {
  const map = clean(rough(5, 96));
  const STAGES: YardStage[] = [0, 1, 2, 3, 4];
  /**
   * A house at a spot on a loose grid wide apart enough that its yard has the room it likes (not on
   * a lattice: the places hash by position).
   */
  const lone = (k: number, street: Dir, stage?: YardStage) =>
    site(
      map,
      'house',
      6 + (k % 10) * 8 + ((k * 7) % 5),
      6 + Math.floor(k / 10) * 8 + ((k * 3) % 4),
      street,
      null,
      1,
      1,
      stage,
    );
  /** The spot a piece stands on: its line, or its tile and what lies or stands there. */
  const spot = (p: Piece) =>
    p.axis
      ? `line ${lineOf(p)}`
      : `${p.layer} ${p.tiles[0].x},${p.tiles[0].y} ${p.id.split('|')[1]}`;

  it('only add to or replace what stood on the same spot, stage by stage', () => {
    for (let k = 0; k < 60; k++)
      for (const street of DIRS) {
        const plans = STAGES.map((t) => planSite({ map }, lone(k, street, t)));
        for (let t = 1; t < plans.length; t++) {
          const now = new Set(plans[t].map(spot)),
            at = new Map(plans[t].map((p) => [p.id, p]));
          for (const p of plans[t - 1]) {
            expect(now.has(spot(p)), `${p.id} gone at stage ${t}`).toBe(true);
            const same = at.get(p.id);
            if (same) expect(same).toEqual(p);
          }
        }
      }
  });

  it('get richer: a bare plot first, more with each stage up to a garden', () => {
    const count = STAGES.map((t) => planSite({ map }, lone(3, Dir.S, t)).length);
    expect(count[0]).toBeLessThanOrEqual(1);
    for (let t = 1; t < 4; t++) expect(count[t]).toBeGreaterThan(count[t - 1]);
    expect(count[4]).toBeGreaterThanOrEqual(count[3]);
  });

  it('use every picture of the town and yard kits', () => {
    const seen = new Set<string>();
    const note = (list: Piece[]) => {
      for (const p of list) seen.add(p.frame.slice(p.frame.indexOf('/') + 1));
    };
    for (let k = 0; k < 120; k++)
      for (const street of DIRS)
        for (const t of STAGES) note(planSite({ map }, lone(k, street, t)));
    for (let k = 0; k < 30; k++)
      for (const kind of ['town', 'warehouse'] as const)
        note(
          planSite(
            { map },
            site(
              map,
              kind,
              8 + (k % 6) * 12,
              8 + Math.floor(k / 6) * 12,
              DIRS[k % 4],
              null,
              2,
              2,
              4,
            ),
          ),
        );
    // the rest of the trees are the verges' (planVerges)
    for (const name of [...TOWN_PIECES, ...YARD_PIECES, ...FLOWER_BEDS])
      if (!name.startsWith('tree_')) expect(seen.has(name), name).toBe(true);
  });

  it('are decided from the seed and the place alone, never from anything else', () => {
    for (let k = 0; k < 30; k++)
      for (const street of DIRS) {
        const s = lone(k, street, 3),
          a = planSite({ map }, s);
        expect(planSite({ map }, s)).toEqual(a);
        expect(planSite({ map: { ...map } as GameMap }, s)).toEqual(a);
      }
    // another seed dresses the same houses differently
    const other = { ...map, seed: map.seed + 7 } as GameMap;
    let differ = 0;
    for (let k = 0; k < 30; k++)
      if (
        JSON.stringify(planSite({ map: other }, lone(k, Dir.S, 3))) !==
        JSON.stringify(planSite({ map }, lone(k, Dir.S, 3)))
      )
        differ++;
    expect(differ).toBeGreaterThan(20);
  });

  it('keep the door and the way from it open', () => {
    for (let k = 0; k < 60; k++)
      for (const street of DIRS) {
        const s = lone(k, street, 4),
          r = s.street!.reach;
        for (const p of planSite({ map }, s))
          if (takes(p))
            for (const t of p.tiles) expect(t.x === r.x && t.y === r.y, p.id).toBe(false);
      }
  });

  it('keep their wall on a lane, and stand on the town paving', () => {
    const m = clean(rough()),
      s = site(m, 'house', 20, 20, Dir.S, null, 1, 1, 3),
      walls = planSite({ map: m }, s).filter((p) => p.axis),
      line = walls[0],
      one = line.tiles[0];
    expect(showable(m, { road: (x, y) => x === one.x && y === one.y }, line)).toBe(true);
    expect(showable(m, { road: () => true }, line)).toBe(false);
    for (const p of walls) expect(showable(m, { city: () => true }, p)).toBe(true);
  });

  it('give a lane its verge only beside houses that have grown, never on the road', () => {
    const m = clean(rough()),
      road = (_x: number, y: number) => y === 22,
      village = (stage: YardStage) =>
        Array.from({ length: 8 }, (_, i) =>
          site(m, 'house', 10 + i * 3, 20, Dir.S, null, 1, 1, stage),
        ),
      verges = (stage: YardStage) => {
        const sites = village(stage);
        return planVerges({ map: m, road }, sites, layoutAll({ map: m }, sites));
      };
    expect(verges(1)).toHaveLength(0);
    const some = verges(4);
    expect(some.length).toBeGreaterThan(5);
    for (const p of some) for (const t of p.tiles) expect(road(t.x, t.y), p.id).toBe(false);
    expect(verges(4)).toEqual(some);
  });

  it('keep to free ground: nothing on water, a building or the door', () => {
    const m = clean(rough(9, 64));
    for (let k = 0; k < 80; k++) {
      const x = 8 + (k % 8) * 6,
        y = 8 + Math.floor(k / 8) * 6,
        s = site(m, 'house', x, y, DIRS[k % 4], null, 1, 1, 4),
        wet = (dx: number, dy: number) => (m.terrain[(y + dy) * m.w + x + dx] = Terrain.Water);
      const keep = DIRS[(k >> 2) % 4];
      for (const d of DIRS) if (d !== keep && d !== s.street!.side) wet(DX[d], DY[d]);
      for (const p of planSite({ map: m }, s))
        // a run stands between two tiles, and a doorstep lies on the door's side
        if (takes(p))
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

  it('takes a road for part of the net: none on it, none between doors it joins, one to it', () => {
    const m = clean(rough()),
      row = 24,
      road = along(row, 14, 34),
      // two doors on the road, one off it, one beyond reach of it
      a = site(m, 'house', 16, row - 1, Dir.S, null),
      b = site(m, 'house', 22, row - 1, Dir.S, null),
      off = site(m, 'house', 28, row - 5, Dir.S, null),
      sites = [a, b, off];
    expect(planPaths({ map: m }, [a, b]).length).toBeGreaterThan(2);
    expect(planPaths({ map: m, road }, [a, b])).toEqual([]);
    const path = planPaths({ map: m, road }, sites);
    expect(path.length).toBeGreaterThan(1);
    for (const p of path) expect(road(p.tx, p.ty), p.id).toBe(false);
    // straight from the door to the road, and the road is told where
    expect(path.map((p) => [p.tx, p.ty]).sort()).toEqual(
      [row - 4, row - 3, row - 2, row - 1].map((y) => [28, y]),
    );
    expect([...pathJoins(path, road)]).toEqual([[`28,${row}`, 1 << Dir.N]]);
  });

  it('ends no path in the open: every arm of a path tile leads to a path, a door or a road', () => {
    let joined = 0;
    for (let k = 0; k < 40; k++) {
      const m = clean(rough(300 + k, 64)),
        col = 24 + (k % 5),
        road = (x: number, y: number) =>
          (x === col && y > 14 && y < 44) || (y === 30 && x > 12 && x <= col),
        rail = along(36, 6, 58),
        sites: DressingSite[] = [];
      for (let i = 0; i < 7; i++) {
        const x = 14 + ((i * 7 + k * 3) % 26),
          y = 16 + ((i * 11 + k) % 26);
        if (!road(x, y) && !rail(x, y)) sites.push(site(m, 'house', x, y, DIRS[(i + k) % 4], null));
      }
      const path = planPaths({ map: m, road, track: rail }, sites, planAll({ map: m }, sites)),
        net = netOf(path),
        doors = new Set(
          sites.map((s) => `${s.street!.reach.x},${s.street!.reach.y}|${s.street!.side}`),
        );
      joined += pathJoins(path, road).size;
      for (const [t, arms] of net) {
        const [x, y] = t.split(',').map(Number);
        expect(road(x, y), `case ${k}: ${t} lies on the road`).toBe(false);
        for (const d of DIRS) {
          if (!(arms & (1 << d))) continue;
          const nx = x + DIR_DX[d],
            ny = y + DIR_DY[d],
            back = (d + 2) % 4,
            there = net.get(`${nx},${ny}`);
          expect(
            (there !== undefined && !!(there & (1 << back))) ||
              doors.has(`${t}|${back}`) ||
              road(nx, ny),
            `case ${k}: ${t} toward ${d}`,
          ).toBe(true);
        }
      }
    }
    expect(joined).toBeGreaterThan(10);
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

describe('squares and countryside', () => {
  const map = clean(rough(5, 96));
  const names = (list: Iterable<Piece>) =>
    new Set([...list].map((p) => p.frame.slice(p.frame.indexOf('/') + 1)));

  /** Grass with a lake, a wood and two lanes that meet. */
  function country(seed = 5) {
    const m = emptyMap(seed, 96, 96, Terrain.Grass);
    for (let y = 30; y < 44; y++)
      for (let x = 30; x < 50; x++) m.terrain[y * m.w + x] = Terrain.Water;
    for (let y = 60; y < 70; y++)
      for (let x = 20; x < 60; x++) m.terrain[y * m.w + x] = Terrain.Forest;
    return m;
  }
  const lanes = (x: number, y: number) => y === 52 || x === 56;
  const farms = (m: GameMap) =>
    Array.from({ length: 24 }, (_, k) =>
      site(m, 'farm', 12 + (k % 6) * 13, 22 + Math.floor(k / 6) * 12, DIRS[k % 4], null),
    ).filter((s) => m.terrain[s.y * m.w + s.x] === Terrain.Grass && !lanes(s.x, s.y));

  it('use every picture of their kits', () => {
    const seen = new Set<string>();
    const kinds = ['town', 'station', 'farm', 'depot', 'warehouse', 'lumber', 'quarry'] as const;
    for (let k = 0; k < 60; k++)
      for (const kind of kinds)
        for (const name of names(
          planSite(
            { map },
            site(map, kind, 10 + (k % 8) * 10, 10 + ((k * 7) % 70), DIRS[k % 4], null, 2, 1, 4),
          ),
        ))
          seen.add(name);
    const street = Array.from({ length: 24 }, (_, i) =>
      i % 2
        ? site(map, 'house', 6 + i * 3, 20, Dir.S, null, 1, 1, 4)
        : site(map, 'house', 38, 24 + i * 3, Dir.E, null, 1, 1, 4),
    );
    const road = (x: number, y: number) => y === 22 || x === 40;
    for (const p of planVerges({ map, road }, street, new Map())) seen.add(p.frame.slice(9));
    for (const seed of [5, 6, 7, 8]) {
      const m = country(seed);
      for (const name of names(planCountry({ map: m, road: lanes }, farms(m), []))) seen.add(name);
    }
    for (const name of [...SQUARE_PIECES, ...COUNTRY_PIECES, ...WORKS_PIECES, ...STREET_PIECES])
      expect(seen, name).toContain(name);
  });

  it('put each thing of the country where it belongs, apart from its like, on free ground', () => {
    const m = country(),
      sites = farms(m),
      env = { map: m, road: lanes },
      all = planCountry(env, sites, []),
      terrain = (x: number, y: number) => m.terrain[y * m.w + x],
      beside = (p: Piece, what: Terrain) =>
        DIRS.some((d) => terrain(p.tiles[0].x + DX[d], p.tiles[0].y + DY[d]) === what);
    expect(all.length).toBeGreaterThan(8);
    expect(planCountry(env, sites, [])).toEqual(all);
    for (const p of all) {
      const [t, on] = p.tiles;
      expect(terrain(t.x, t.y), p.id).toBe(Terrain.Grass);
      expect(lanes(t.x, t.y), p.id).toBe(false);
      expect(
        sites.some((s) => Math.abs(s.x - t.x) < 2 && Math.abs(s.y - t.y) < 2),
        p.id,
      ).toBe(false);
      if (/jetty|boat/.test(p.frame)) expect(beside(p, Terrain.Water), p.id).toBe(true);
      if (/jetty/.test(p.frame)) expect(terrain(on.x, on.y), p.id).toBe(Terrain.Water);
      if (/seat|fallen|camp/.test(p.frame)) expect(beside(p, Terrain.Forest), p.id).toBe(true);
      if (/sign|shrine/.test(p.frame))
        expect(
          DIRS.some((d) => lanes(t.x + DX[d], t.y + DY[d])),
          p.id,
        ).toBe(true);
      for (const q of all)
        if (q !== p && q.id.split('|')[2] === p.id.split('|')[2])
          expect(
            Math.max(Math.abs(q.tiles[0].x - t.x), Math.abs(q.tiles[0].y - t.y)),
          ).toBeGreaterThan(8);
    }
    // nothing on a tile that a place's own pieces hold
    const held = all.map((p) => ({ ...p, tiles: [p.tiles[0]] })),
      again = planCountry(env, sites, [held]),
      was = new Set(held.map((p) => `${p.tiles[0].x},${p.tiles[0].y}`));
    for (const p of again) expect(was.has(`${p.tiles[0].x},${p.tiles[0].y}`), p.id).toBe(false);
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
