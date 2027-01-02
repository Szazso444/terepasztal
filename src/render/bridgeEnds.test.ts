import { Texture, type Container, MeshSimple } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { worldToTile } from '../engine/iso';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { CLASS_N } from '../world/track';
import { unitDef } from '../world/trackGeom';
import {
  archRow,
  bridgeFaces,
  bridgeJoins,
  bridgePlan,
  BALLAST_FALL,
  CORNERS,
  DECK_SAMPLES,
  linkedDecks,
  piecePaths,
  pierSpans,
  slantLine,
  steppedDecks,
  trimmedDecks,
  type BridgeSite,
} from './bridgeLayout';
import {
  around,
  bridgeTileMeshes,
  WATERLINE,
  type BridgeSurfaces,
  type BridgeTile,
} from './bridgeMeshes';
import { bankFor, bridgeFeet, wetAt } from './riverBank';

const W = 64;
const WHITE = Texture.WHITE;
const surfaces: BridgeSurfaces = {
  stoneTop: WHITE,
  stoneWall: WHITE,
  woodTop: WHITE,
  woodGrain: WHITE,
  stoneTrim: WHITE,
  ballast: WHITE,
};
type Site = BridgeSite & { water: boolean };
const span = (x: number, y: number, more: Partial<Site> = {}): Site => ({
  x,
  y,
  material: 'stone',
  axis: 1,
  deck: DECK_SAMPLES.map(() => 0),
  open: [false, true, false, true],
  line: 'main',
  water: true,
  ...more,
});
/** The meshes of a bridge of these tiles, over `ground`. */
function build(
  sites: Site[],
  ground: (x: number, y: number) => number,
  more: Partial<BridgeTile> = {},
) {
  const joins = bridgeJoins(sites, W);
  return sites.map((s) =>
    bridgeTileMeshes(
      { ...s, level: 1, ground, ...more },
      bridgePlan(s, joins.get(s.y * W + s.x)!, s.water),
      surfaces,
    ),
  );
}
/** The points of the meshes in `c` whose label starts with `part`, on the screen. */
const points = (c: Container, part: string) =>
  c.children
    .filter((m) => m.label.startsWith(part))
    .flatMap((m) => {
      const v = (m as MeshSimple).geometry.positions;
      return Array.from({ length: v.length / 2 }, (_, i) => ({ x: v[2 * i], y: v[2 * i + 1] }));
    });
/** The run of a line's bank past the end of a bridge along x that ends at x = 5.5. */
const approachOf = (parts: ReturnType<typeof build>) => {
  const all = parts.flatMap((t) => t.approaches.filter((a) => a.ahead === 1));
  expect(all.length).toBe(1);
  return all[0].part;
};

describe('where a line leaves its bridge', () => {
  const tiles = [3, 4, 5].map((x) => span(x, 5));

  it('stands on a wall over the water that reaches past the last tile, and on none on dry land', () => {
    for (const shore of [5.8, 6.1]) {
      const wall = points(
        approachOf(build(tiles, (x) => (x > shore ? 0 : WATERLINE))),
        'approach:stoneWall',
      );
      // the near wall lies along y = 5.5 or so: how far along x its top runs
      const far = Math.max(...wall.map((p) => worldToTile(p.x, p.y).x));
      expect(far).toBeGreaterThan(shore);
      expect(far).toBeLessThan(6.7);
    }
    const dry = approachOf(build(tiles, (x) => (x > 5.5 ? 0 : WATERLINE)));
    expect(points(dry, 'approach:stoneWall')).toEqual([]);
    // the ballast runs out behind the deck all the same
    expect(points(dry, 'approach:ballast').length).toBeGreaterThan(0);
  });

  it('has its bed end on dry land, never in the water it crosses first', () => {
    for (let shore = 5.4; shore < 6.4; shore += 0.05) {
      const part = approachOf(build(tiles, (x) => (x > shore ? 0 : WATERLINE))),
        bed = points(part, 'approach:ballast').map((p) => worldToTile(p.x, p.y).x);
      expect(Math.max(...bed)).toBeGreaterThan(shore);
    }
  });

  it('is walled as long as a line coming down from a raised deck stands over the ground', () => {
    const raised = tiles.map((s) => ({ ...s, raised: true, deck: DECK_SAMPLES.map(() => 20) })),
      rail = (x: number) => (x <= 5.5 ? 20 : Math.max(0, 20 - (x - 5.5) * 20)),
      part = approachOf(build(raised, (x) => (x > 5.5 ? 0 : WATERLINE), { rail })),
      // its ballast lies at the line's own height, never level with the deck out over the slope
      bed = points(part, 'approach:ballast');
    expect(points(part, 'approach:stoneWall').length).toBeGreaterThan(0);
    for (const p of bed) {
      const at = [...Array(41)].map((_, i) => 5.5 + i / 40),
        // the point of the line's bed it is: a height and a place along x that give this point
        fits = at.some((x) => {
          const q = worldToTile(p.x, p.y + rail(x));
          return Math.abs(q.x - x) < 0.03 && Math.abs(q.y - 5) <= 0.5;
        });
      expect(fits).toBe(true);
    }
  });

  it('lays stones at the feet of its ends, on the side to the camera, never in the water', () => {
    const map = emptyMap(1, 16, 12);
    for (let y = 0; y < 12; y++)
      for (let x = 5; x <= 8; x++) map.terrain[y * map.w + x] = Terrain.Water;
    const deck = (x: number, y: number) => y === 5 && x >= 5 && x <= 8,
      ctx = { deck, occupied: (_: number, y: number) => y === 5, paved: () => false };
    expect(bridgeFeet(5, 6, ctx)).toEqual([{ x: 4.73, y: 5.76 }]);
    expect(bridgeFeet(8, 6, ctx)).toEqual([{ x: 8.27, y: 5.76 }]);
    // not behind it, not along it, and none at an end with no line past it
    for (const [x, y] of [
      [5, 4],
      [6, 6],
      [4, 6],
    ])
      expect(bridgeFeet(x, y, ctx)).toEqual([]);
    expect(bridgeFeet(5, 6, { ...ctx, occupied: () => false })).toEqual([]);
    for (const [x, y] of [
      [5, 6],
      [8, 6],
    ])
      for (const p of bankFor(map, x, y, ctx))
        if (bridgeFeet(x, y, ctx).some((f) => Math.hypot(f.x - p.x, f.y - p.y) < 1e-6))
          expect(wetAt(map, p.x, p.y, ctx)).toBe(false);
  });

  it('spreads no ballast in front of a deck beside it that has no line going ashore there', () => {
    // two lines side by side over dry land past x = 5.5; the second one's bridge is not finished
    const reach = (loose: boolean) => {
      const sites = trimmedDecks(
          [3, 4, 5].flatMap((x) => [
            span(x, 5),
            span(x, 6, loose && x === 5 ? { loose: [false, true, false, false] } : {}),
          ]),
          W,
        ),
        tile = sites.findIndex((s) => s.x === 5 && s.y === 5),
        bed = points(
          build(sites, (x) => (x > 5.4 ? 0 : WATERLINE))[tile].approaches[0].part,
          'approach:ballast',
        ).map((q) => worldToTile(q.x, q.y));
      // how far it reaches toward the neighbour's side
      return Math.max(...bed.filter((q) => Math.abs(q.y - 5.42) < 0.05).map((q) => q.x));
    };
    // between two lines that both go ashore it fills the strip, beside a loose end it draws in
    expect(reach(false)).toBeGreaterThan(5.8);
    expect(reach(true)).toBeLessThan(5.7);
  });

  it('stands a timber bridge’s near end pillars on masonry, but not where the bank reaches them', () => {
    const stones = (ground: (x: number) => number) =>
      build(
        [3, 4, 5].map((x) => span(x, 5, { material: 'wood' })),
        ground,
      )
        .flatMap((t) => points(t.under, 'abutment:stoneWall'))
        .map((q) => q.y);
    const wet = stones(() => WATERLINE);
    expect(wet.length).toBeGreaterThan(0);
    // from under the deck down to the water, at both ends
    expect(Math.max(...wet)).toBeGreaterThan((5.5 + 5.5) * 16 - WATERLINE - 3);
    expect(stones((x) => (x > 5.3 || x < 2.7 ? 0 : WATERLINE))).toEqual([]);
  });
});

describe('where a road leaves its bridge', () => {
  const road = (x: number, more: Partial<Site> = {}) =>
    span(x, 5, {
      carries: 'road',
      line: undefined,
      open: [false, x === 5, false, x === 4],
      ...more,
    });

  it('runs out as wide as the deck and narrows to the road on land', () => {
    for (const material of ['stone', 'wood'] as const)
      for (const lane of [-0.1, 0, 0.1]) {
        const bank = approachOf(
            build([road(4, { material }), road(5, { material, lane: [0, lane, 0, 0] })], () => 0),
          ),
          on = points(bank, 'approach:ballast').map((q) => worldToTile(q.x, q.y)),
          across = (from: number, to: number) => {
            const w = on.filter((q) => q.x >= from && q.x <= to).map((q) => q.y - 5);
            return [Math.min(...w), Math.max(...w)];
          },
          [a, b] = across(5.48, 5.51),
          [c, d] = across(5.9, 7);
        // from parapet to parapet on the deck's edge, about the road's own middle on land
        expect(b - a).toBeGreaterThan(0.6);
        expect(d - c).toBeLessThan(0.45);
        expect(Math.abs((c + d) / 2 - lane)).toBeLessThan(0.05);
      }
  });

  it('has none where the bridge ends over open water', () => {
    const parts = build(
      [road(4), road(5, { loose: [false, true, false, false] })],
      () => WATERLINE,
    );
    expect(parts.flatMap((t) => t.approaches.filter((q) => q.ahead === 1))).toEqual([]);
  });
});

describe('two decks side by side, one coming down first', () => {
  const down = [20, 18, 15, 12, 10],
    level = DECK_SAMPLES.map(() => 20);

  it('stand with one wall between them, the higher one’s', () => {
    for (const material of ['stone', 'wood'] as const)
      for (const lower of [5, 6]) {
        const sites = steppedDecks(
            [5, 6].map((y) =>
              span(5, y, { material, raised: true, deck: y === lower ? down : level }),
            ),
            W,
          ),
          joins = bridgeJoins(sites, W),
          walls = (y: number) => {
            const s = sites.find((q) => q.y === y)!;
            return bridgePlan(s, joins.get(y * W + 5)!, true).parapets.map((r) => r.near);
          };
        // the outer side of each, and on the inner side only the higher one's
        expect(walls(lower)).toEqual([lower === 6]);
        expect(walls(lower === 5 ? 6 : 5)).toEqual([false, true]);
      }
  });

  it('has ballast running down to a deck a little lower, and a wall over one far below', () => {
    for (const fall of [2, 4, 6, 8, 14]) {
      const lower = DECK_SAMPLES.map((_, i) => 20 - (fall * i) / (DECK_SAMPLES.length - 1)),
        parted = steppedDecks(
          [span(5, 5, { raised: true, deck: level }), span(5, 6, { raised: true, deck: lower })],
          W,
        );
      const high = parted.find((s) => s.y === 5)!,
        near = bridgePlan(high, bridgeJoins(parted, W).get(5 * W + 5)!, true).parapets.find(
          (r) => r.near,
        )!;
      expect(near.fall).toEqual([0, fall / 2, fall]);
      expect(near.kerb).toBe(fall > BALLAST_FALL ? 'wall' : 'slope');
      // no gatepost stands between the two
      const { near: front } = build(parted, () => WATERLINE)[0];
      expect(points(front, 'pillar')).toEqual([]);
    }
  });

  it('leaves no water between two ramps: ballast fills the gap down to the ground', () => {
    const rail = (x: number) => (x <= 5.5 ? 20 : Math.max(0, 20 - (x - 5.5) * 8)),
      pair = [5, 6].map((y) => span(5, y, { raised: true, deck: level })),
      parts = build(pair, (x) => (x > 5.5 ? 0 : WATERLINE), { rail });
    for (const i of [0, 1]) {
      const bed = parts[i].approaches.flatMap((q) => points(q.part, 'approach:ballast')),
        // the furthest point of it on the seam between the two lines
        far = Math.max(
          ...[...Array(101)]
            .map((_, k) => 5.5 + k / 40)
            .filter((x) =>
              bed.some((p) => {
                const q = worldToTile(p.x, p.y + rail(x));
                return Math.abs(q.x - x) < 0.02 && Math.abs(q.y - 5.5) < 0.04;
              }),
            ),
        );
      expect(rail(far)).toBeLessThan(3);
    }
  });

  it('draws the ballast in to its own line past the wall of one that stays up longer', () => {
    // the far line comes down at once, the near one is up a tile further
    const rail = (x: number, y: number) =>
        x <= 5.5
          ? 20
          : Math.max(0, 20 - Math.max(0, x - (y < 5.5 ? 6.8 : 5.5)) * (y < 5.5 ? 16 : 6)),
      pair = [5, 6].map((y) => span(5, y, { raised: true, deck: level })),
      parts = build(pair, (x) => (x > 5.5 ? 0 : WATERLINE), { rail }),
      bed = parts[1].approaches.flatMap((q) => points(q.part, 'approach:ballast')),
      /** How far out it lies along a line `w` across from the near line's middle. */
      reach = (w: number) =>
        Math.max(
          ...bed.flatMap((p) =>
            [...Array(200)]
              .map((_, k) => 5.5 + k / 40)
              .filter((x) => {
                const q = worldToTile(p.x, p.y + rail(x, 6));
                return Math.abs(q.x - x) < 0.02 && Math.abs(q.y - 6 - w) < 0.05;
              }),
          ),
        );
    expect(reach(-0.2)).toBeGreaterThan(7.5);
    expect(reach(-0.5)).toBeLessThan(reach(-0.2) - 0.3);
  });

  it('turns the ballast of one class of line into that of the other at the seam', () => {
    const [main, branch] = trimmedDecks([span(5, 5), span(5, 6, { line: 'branch' })], W);
    expect(main.mixes).toEqual([undefined, undefined, 'branch', undefined]);
    expect(branch.mixes).toEqual(['main', undefined, undefined, undefined]);
    const tints = (parts: ReturnType<typeof build>[number]) =>
      new Set(
        parts.approaches.flatMap((q) =>
          q.part.children
            .filter((m) => m.label.startsWith('approach:ballast'))
            .map((m) => (m as MeshSimple).tint),
        ),
      );
    const [a, b] = build([main, branch], () => 0).map(tints);
    // half of each on the seam, on both sides of it
    expect([...a].filter((c) => b.has(c)).length).toBe(1);
    // and one colour only beside a line of its own class
    for (const t of build(trimmedDecks([span(5, 5), span(5, 6)], W), () => 0))
      expect(tints(t).size).toBe(1);
  });

  it('has ballast up to a line on the ground that runs along it', () => {
    for (const material of ['stone', 'wood'] as const)
      for (const k of [0, 2]) {
        const beside = [0, 1, 2, 3].map((d) => d === k),
          [t] = build(
            [span(5, 5, { material, beside, open: [k === 0, true, k === 2, true] })],
            () => 0,
          );
        expect(
          t.approaches.some((q) => points(q.part, 'approach:ballast').length > 0),
          `${material}, edge ${k}`,
        ).toBe(true);
      }
  });

  it('leaves decks that meet, stand apart or cross as they were', () => {
    const sites = [span(5, 5), span(5, 6), span(9, 5), span(9, 7, { deck: down })];
    expect(steppedDecks(sites, W)).toEqual(sites);
  });
});

describe('what a deck carries', () => {
  const water = () => WATERLINE;
  const piece = { kind: 'switch', cls: 'main', rot: 0, form: 'turn' } as const;
  const pads = (material: 'stone' | 'wood') =>
    unitDef('switch', CLASS_N.main, 0, 'turn').members.map((m, member) =>
      span(5 + m.dx, 5 + m.dy, {
        material,
        axis: null,
        deck: [0],
        open: [true, true, true, true],
        piece: { ...piece, member },
      }),
    );

  it('draws a switch on a timber deck itself, so that no ground ballast lies on it', () => {
    for (const t of build(pads('wood'), water)) expect(t.planking).not.toBeNull();
    // on stone the line lies in its own ballast
    for (const t of build(pads('stone'), water)) expect(t.planking).toBeNull();
  });

  it('carries its rails on over the seam in the slope of the line, with no step on a ramp', () => {
    const deck = [0, 2, 4, 6, 8],
      [t] = build([span(5, 5, { material: 'wood', raised: true, deck })], water),
      rails = t.planking!.getChildByLabel('rails')!.getLocalBounds(),
      // a tile along the line is 32 across, and 16 down less the 8 it climbs
      flat = build([span(5, 5, { material: 'wood', deck: [4, 4, 4, 4, 4] })], water)[0]
        .planking!.getChildByLabel('rails')!
        .getLocalBounds();
    // both reach as far over the seam, the climbing one along its slope
    expect(rails.width).toBeCloseTo(flat.width, 0);
    expect(flat.height - rails.height).toBeCloseTo(8 * 1.1, 0);
  });

  it('keeps the snow of a platform inside its walls', () => {
    const pad = span(5, 5, {
        axis: null,
        deck: [0],
        line: undefined,
        open: [false, false, false, false],
      }),
      [t] = build([pad], water),
      at = (g: Container) => {
        const b = g.getLocalBounds();
        return [b.minX, b.maxX, b.minY, b.maxY];
      },
      lying = t.snow.filter((c) => c.parent === t.under).map(at),
      wide = lying.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
    // the walls stand round a floor 64 wide and 32 deep about (0, 160)
    expect(wide[0]).toBeGreaterThan(-32.5);
    expect(wide[1]).toBeLessThan(32.5);
    expect(wide[3]).toBeLessThan(160 + 16.3);
  });

  it('has the bed of the line run a little way over the last boards of a timber deck', () => {
    const sites = [4, 5, 6].map((x) => span(x, 5, { material: 'wood' })),
      parts = build(sites, (x) => (x > 6.5 || x < 3.5 ? 0 : WATERLINE)),
      along = parts.map((t) =>
        points(t.planking!, 'planking:ballast').map((p) => worldToTile(p.x, p.y).x),
      );
    expect(along[1]).toEqual([]);
    expect(Math.min(...along[0])).toBeCloseTo(3.5, 2);
    expect(Math.max(...along[2])).toBeCloseTo(6.5, 2);
    // under a fifth of the deck, and nowhere in a straight line
    expect(Math.max(...along[0])).toBeLessThan(3.7);
    const inner = along[2].filter((x) => x < 6.49);
    expect(Math.min(...inner)).toBeGreaterThan(6.3);
    expect(Math.max(...inner) - Math.min(...inner)).toBeGreaterThan(0.06);
  });

  it('keeps what it draws of a wide piece on its own tile', () => {
    const sites = pads('wood');
    for (const [i, t] of build(sites, water).entries()) {
      const b = t.planking!.getLocalBounds(),
        { x, y } = sites[i],
        middle = { x: (x - y) * 32, y: (x + y) * 16 };
      // the tile's own half width and height, and the lap of a rail over its edge
      expect(b.minX).toBeGreaterThan(middle.x - 32 - 4);
      expect(b.maxX).toBeLessThan(middle.x + 32 + 4);
      expect(b.minY).toBeGreaterThan(middle.y - 16 - 5);
      expect(b.maxY).toBeLessThan(middle.y + 16 + 5);
    }
  });

  it('has snow on every deck, not only on its walls', () => {
    // the middle one of three side by side has no wall of its own
    const wide = (more: Partial<Site>) => [4, 5, 6].map((y) => span(5, y, more));
    for (const material of ['stone', 'wood'] as const)
      for (const more of [
        {},
        { carries: 'road' as const, line: undefined },
        { axis: null, deck: [0], line: undefined, open: [false, false, false, false] },
      ]) {
        const middle = build(wide({ material, ...more }), water)[1],
          snow = middle.snow.filter(
            (c) => c.parent === middle.under || c.parent === middle.planking,
          );
        expect(Math.max(0, ...snow.map((c) => c.getLocalBounds().width))).toBeGreaterThan(30);
      }
  });
});

describe('an upgraded stone bridge', () => {
  it('has a pillar over each pier between two arches, and none between', () => {
    const xs = [3, 4, 5, 6, 7, 8],
      tiles = xs.map((x) => span(x, 5)),
      joins = bridgeJoins(tiles, W),
      faces = bridgeFaces(tiles, joins, W),
      balls: number[] = [],
      piers = new Set<string>();
    for (const s of tiles) {
      const plan = bridgePlan(s, joins.get(s.y * W + s.x)!, true, faces.get(s.y * W + s.x)),
        { near } = bridgeTileMeshes({ ...s, level: 3, ground: () => WATERLINE }, plan, surfaces);
      for (const c of near.children)
        if (c.label === 'ball') {
          const b = c.getLocalBounds();
          balls.push(worldToTile((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2 + 9.9).x);
        }
      for (const [from, to] of pierSpans(plan.run))
        if (from > -0.5 && to < 0.5) piers.add((s.x + (from + to) / 2).toFixed(2));
    }
    expect(balls.length).toBe(archRow(xs.length).count - 1);
    for (const at of piers) expect(balls.some((b) => Math.abs(b - +at) < 0.06)).toBe(true);
  });
});

describe('moss on masonry in the water', () => {
  it('grows on every pier up to its height over the water, and nowhere on dry land', () => {
    const grown = (ground: number, material: 'stone' | 'wood' = 'stone') => {
      const sites = [3, 4, 5].map((x) => span(x, 5, { material })),
        joins = bridgeJoins(sites, W);
      return sites.map((s) => {
        const { under } = bridgeTileMeshes(
          { ...s, level: 1, ground: () => ground },
          bridgePlan(s, joins.get(s.y * W + s.x)!, true),
          { ...surfaces, moss: WHITE },
        );
        return under.children.filter(
          (c): c is MeshSimple => c instanceof MeshSimple && c.label.includes(':moss:'),
        );
      });
    };
    for (const meshes of grown(WATERLINE)) {
      expect(meshes.length).toBeGreaterThan(0);
      for (const m of meshes) {
        const uv = m.geometry.uvs;
        // clear at its upper end, which the texture's first row is
        for (let i = 1; i < uv.length; i += 2) {
          expect(uv[i]).toBeGreaterThan(-1e-4);
          expect(uv[i]).toBeLessThan(1 + 1e-4);
        }
      }
    }
    expect(grown(0).flat()).toEqual([]);
  });
});

describe('snow with a hole in it', () => {
  it('is all there round the hole, each piece sharing its corners with the next', () => {
    const area = (q: { x: number; y: number }[]) =>
        Math.abs(
          q.reduce((sum, a, i) => {
            const b = q[(i + 1) % q.length];
            return sum + a.x * b.y - a.y * b.x;
          }, 0) / 2,
        ),
      deck = [
        { x: 0, y: -16 },
        { x: 32, y: 0 },
        { x: 0, y: 16 },
        { x: -32, y: 0 },
      ];
    for (const [x, y] of [
      [0, 0],
      [9, 3],
      [-12, -5],
    ]) {
      const hole = Array.from({ length: 20 }, (_, k) => ({
          x: x + 6 * Math.cos((k * Math.PI) / 10),
          y: y + 3 * Math.sin((k * Math.PI) / 10),
        })),
        pieces = around(deck, { x, y }, hole);
      expect(pieces.reduce((sum, q) => sum + area(q), 0)).toBeCloseTo(area(deck) - area(hole), 6);
      pieces.forEach((q, i) => {
        const next = pieces[(i + 1) % pieces.length];
        expect(q[1]).toEqual(next[0]);
        expect(q[2]).toEqual(next.at(-1));
      });
    }
  });
});

describe('the deck under a switch or a curve', () => {
  const piece = (kind: 'switch' | 'curve', rot: 0 | 1 | 2 | 3, x = 5, y = 5) =>
    unitDef(kind, CLASS_N.main, rot, 'turn').members.map((m, member) =>
      span(x + m.dx, y + m.dy, {
        axis: null,
        deck: [0],
        // rail crosses the edges the piece has its ends at
        open: [0, 1, 2, 3].map((d) =>
          piecePaths({ kind, cls: 'main', rot, form: 'turn', member }).some(({ points: q }) =>
            [q[0], q.at(-1)!].some((e) =>
              d % 2
                ? Math.abs(e.x - (d === 1 ? 0.5 : -0.5)) < 1e-6 && Math.abs(e.y) < 1e-6
                : Math.abs(e.y - (d === 2 ? 0.5 : -0.5)) < 1e-6 && Math.abs(e.x) < 1e-6,
            ),
          ),
        ),
        piece: { kind, cls: 'main', rot, form: 'turn', member },
      }),
    );
  const every = (['switch', 'curve'] as const).flatMap((kind) =>
    ([0, 1, 2, 3] as const).map((rot) => [kind, rot] as const),
  );

  it('is there wherever its track runs, sleepers and all, and nowhere else', () => {
    for (const [kind, rot] of every) {
      const all = piece(kind, rot),
        kept = trimmedDecks(all, W),
        at = new Map(kept.map((s) => [s.y * W + s.x, s])),
        holds = (x: number, y: number) => {
          const s = at.get(Math.round(y) * W + Math.round(x)),
            c = s?.cut === undefined ? null : CORNERS[s.cut];
          return !!s && (!c || (x - s.x) * c.x + (y - s.y) * c.y < 1e-6);
        };
      // the square of a wide piece has corners no track comes near to
      expect(kept.length < all.length || kept.some((s) => s.cut !== undefined)).toBe(true);
      for (const { points: line } of piecePaths({ ...all[0].piece!, member: 0 }))
        for (let i = 1; i < line.length; i++) {
          const [a, b] = [line[i - 1], line[i]],
            long = Math.hypot(b.x - a.x, b.y - a.y);
          if (long < 1e-6) continue;
          for (const side of [-0.36, 0, 0.36]) {
            const x = all[0].x + (a.x + b.x) / 2 - ((b.y - a.y) / long) * side,
              y = all[0].y + (a.y + b.y) / 2 + ((b.x - a.x) / long) * side;
            expect(holds(x, y), `${kind} ${rot} at ${x.toFixed(2)},${y.toFixed(2)}`).toBe(true);
          }
        }
    }
  });

  it('has the railing of a timber one over its boards, not under them', () => {
    let seen = 0;
    for (const material of ['stone', 'wood'] as const)
      for (const [kind, rot] of every) {
        const sites = trimmedDecks(
            piece(kind, rot).map((s) => ({ ...s, material })),
            W,
          ),
          parts = build(sites, () => WATERLINE);
        for (const t of parts)
          for (const a of t.approaches) {
            if (!a.part.children.some((m) => m.label.startsWith('parapet:'))) continue;
            seen++;
            expect(!!a.over).toBe(material === 'wood');
            if (material === 'wood') expect(t.planking).not.toBeNull();
          }
      }
    expect(seen).toBeGreaterThan(8);
  });

  it('leaves no notch between two of its decks: half a deck fills the crook', () => {
    // two switches that face each other three lines apart, both ways round
    for (const all of [
      [...piece('switch', 0), ...piece('switch', 2, 6, 8)],
      [...piece('switch', 1, 8, 5), ...piece('switch', 3, 5, 6)],
    ]) {
      const kept = new Set(trimmedDecks(all, W).map((s) => s.y * W + s.x));
      for (const s of all) {
        if (kept.has(s.y * W + s.x)) continue;
        const sides = [-W, 1, W, -1].map((d) => kept.has(s.y * W + s.x + d));
        expect(sides.some((on, d) => on && sides[(d + 1) % 4])).toBe(false);
      }
    }
  });

  it('has one post at each corner of its walls, and none where a wall runs straight on', () => {
    const turns = (sites: Site[]) => {
      const joins = bridgeJoins(sites, W),
        ends = new Map<string, { x: number; y: number }[]>(),
        add = (s: Site, a: { x: number; y: number }, b: { x: number; y: number }) => {
          for (const [p, q] of [
            [a, b],
            [b, a],
          ]) {
            const at = `${s.x + p.x},${s.y + p.y}`,
              long = Math.hypot(q.x - p.x, q.y - p.y);
            ends.set(at, [
              ...(ends.get(at) ?? []),
              { x: (q.x - p.x) / long, y: (q.y - p.y) / long },
            ]);
          }
        };
      for (const s of sites) {
        const plan = bridgePlan(s, joins.get(s.y * W + s.x)!, true);
        for (const r of plan.parapets) {
          const long = r.x1 - r.x0 > r.y1 - r.y0,
            side = Math.sign(long ? r.y0 + r.y1 : r.x0 + r.x1) / 2;
          if (long) add(s, { x: -0.5, y: side }, { x: 0.5, y: side });
          else add(s, { x: side, y: -0.5 }, { x: side, y: 0.5 });
        }
        if (s.cut !== undefined) {
          const line = slantLine(s.cut);
          add(s, line[0], line.at(-1)!);
        }
      }
      return [...ends].flatMap(([at, q]) =>
        q.length === 2 && q[0].x * q[1].x + q[0].y * q[1].y > -0.99
          ? [at.split(',').map(Number)]
          : [],
      );
    };
    const platform = (['stone', 'wood'] as const).map((material) =>
      [0, 1, 2, 3, 4, 5].map((i) =>
        span(5 + (i % 3), 5 + Math.floor(i / 3), {
          material,
          axis: null,
          deck: [0],
          line: undefined,
          open: [false, false, false, false],
        }),
      ),
    );
    for (const all of [...platform, ...every.map(([kind, rot]) => piece(kind, rot))]) {
      const sites = trimmedDecks(all, W),
        posts = sites.flatMap((s) => (s.posts ?? []).map((q) => ({ x: s.x + q.x, y: s.y + q.y }))),
        corners = turns(sites);
      expect(corners.length).toBeGreaterThan(1);
      for (const [x, y] of corners)
        expect(posts.filter((q) => Math.hypot(q.x - x, q.y - y) < 0.12).length).toBe(1);
      for (const [i, a] of posts.entries())
        for (const b of posts.slice(i + 1))
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.4);
    }
    expect(trimmedDecks(platform[0], W).flatMap((s) => s.posts ?? []).length).toBe(4);
  });

  it('puts one thing at most on a deck, clear of every train on it', () => {
    for (const all of [
      [...piece('switch', 0), ...piece('switch', 2, 6, 8)],
      ...every.map(([kind, rot]) => piece(kind, rot)),
    ]) {
      const sites = trimmedDecks(all, W),
        lines = all
          .filter((s) => s.piece!.member === 0)
          .flatMap((s) => piecePaths(s.piece!).map(({ points: q }) => ({ s, q })));
      for (const s of sites) {
        if (!s.room) continue;
        for (const { s: from, q } of lines)
          for (const p of q)
            expect(
              Math.hypot(from.x + p.x - s.x - s.room.x, from.y + p.y - s.y - s.room.y),
            ).toBeGreaterThan(0.6);
        expect(
          sites.filter(
            (o) => o !== s && o.room && Math.max(Math.abs(o.x - s.x), Math.abs(o.y - s.y)) < 3,
          ),
        ).toEqual([]);
      }
    }
  });

  it('ends on the bank as a straight one does, with a pillar on each free side', () => {
    for (const material of ['stone', 'wood'] as const)
      for (const [kind, rot] of every) {
        const sites = trimmedDecks(
            piece(kind, rot).map((s) => ({ ...s, material })),
            W,
          ),
          joins = bridgeJoins(sites, W);
        for (const s of sites) {
          const plan = bridgePlan(s, joins.get(s.y * W + s.x)!, true),
            draw = (p: typeof plan) => {
              const { under, near } = bridgeTileMeshes(
                { ...s, level: 1, ground: () => WATERLINE },
                p,
                surfaces,
              );
              return points(under, 'parapet').length + points(near, 'parapet').length;
            },
            // its walls along a line that leaves by edge k stand on the edges beside k
            ends = plan.past.reduce((n, what, k) => {
              if (what !== 'end') return n;
              const along = plan.parapets.filter((r) => {
                const [w, l] = k % 2 ? [r.y0 + r.y1, r.x0 + r.x1] : [r.x0 + r.x1, r.y0 + r.y1];
                return Math.abs(w) > Math.abs(l);
              });
              return n + along.length;
            }, 0),
            more = draw(plan) - draw({ ...plan, past: [null, null, null, null] });
          if (ends) expect(more).toBeGreaterThan(0);
          else expect(more).toBe(0);
        }
      }
  });
});

describe('a bridge that goes on past a tile of land', () => {
  it('has walls that run on over it, and none over two tiles', () => {
    const [a, b, c] = linkedDecks([span(5, 5), span(7, 5), span(10, 5)], W);
    expect(a.onward).toEqual([false, true, false, false]);
    expect(b.onward).toEqual([false, false, false, true]);
    expect(c.onward).toBeUndefined();
    // not to a bridge of another material, or to one that lies higher
    for (const more of [{ material: 'wood' as const }, { deck: DECK_SAMPLES.map(() => 20) }])
      expect(linkedDecks([span(5, 5), span(7, 5, more)], W).some((s) => s.onward)).toBe(false);
  });
});
