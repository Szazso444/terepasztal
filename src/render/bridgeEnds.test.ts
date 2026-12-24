import { Texture, type Container, type MeshSimple } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { worldToTile } from '../engine/iso';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { CLASS_N } from '../world/track';
import { unitDef } from '../world/trackGeom';
import {
  bridgeJoins,
  bridgePlan,
  DECK_SAMPLES,
  steppedDecks,
  type BridgeSite,
} from './bridgeLayout';
import { bridgeTileMeshes, WATERLINE, type BridgeSurfaces, type BridgeTile } from './bridgeMeshes';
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
          [a, b] = across(5.49, 5.51),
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
