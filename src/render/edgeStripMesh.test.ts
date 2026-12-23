import { describe, expect, it } from 'vitest';
import {
  OVER_MAP_ALPHA,
  blockOfTile,
  cornerLevel,
  meshBuffers,
  stripBlocks,
  stripFade,
  stripColor,
  tileSurface,
  bandsFor,
  BANDS,
  SEA_RGB,
  seaWander,
  type StripTile,
  GRID,
  stripMesh,
  stripMeshes,
} from './edgeStripMesh';
import { EDGE_STRIP_TILES, frameIndex, inEdgeStrip, type EdgeStrip } from '../world/edgeStrip';
import { Terrain } from '../world/tiles';
import { worldToTile } from '../engine/iso';

const W = EDGE_STRIP_TILES;

/** A strip round a map of `w` x `h`, flat ground but for what `at` says of a tile. */
function stripOf(
  w: number,
  h: number,
  at: (x: number, y: number) => { terrain?: number; level?: number } = () => ({}),
): EdgeStrip {
  const n = (w + 2 * W) * (h + 2 * W);
  const strip = { w, h, terrain: new Uint8Array(n), levels: new Uint8Array(n) };
  for (let y = -W; y < h + W; y++)
    for (let x = -W; x < w + W; x++) {
      const t = at(x, y);
      strip.terrain[frameIndex(strip, x, y)] = t.terrain ?? Terrain.Grass;
      strip.levels[frameIndex(strip, x, y)] = t.level ?? 0;
    }
  return strip;
}

const oneRegion = () => 0;
/** Quarters of a map of 8 x 8: four regions, as a RegionState numbers them. */
const quarters = (x: number, y: number) => (y >> 2) * 2 + (x >> 2);

describe('the corners of the strip', () => {
  it('stands at the mean of the tiles round it', () => {
    const strip = stripOf(4, 4, (x) => ({ level: x >= 6 ? 2 : 0 }));
    expect(cornerLevel(strip, 5, -3)).toBe(0);
    expect(cornerLevel(strip, 6, -3)).toBe(1);
    expect(cornerLevel(strip, 7, -3)).toBe(2);
  });

  it('keeps a lone peak within a level of its true height', () => {
    const strip = stripOf(4, 4, (x, y) => ({ level: x === 6 && y === -3 ? 8 : 0 }));
    for (const [cx, cy] of [
      [6, -3],
      [7, -3],
      [6, -2],
      [7, -2],
    ])
      expect(cornerLevel(strip, cx, cy)).toBe(7);
    expect(cornerLevel(strip, 8, -3)).toBe(0);
  });

  it('lies at the level of water it touches, so water is flat', () => {
    const strip = stripOf(4, 4, (x) =>
      x >= 6 ? { level: 8 } : { terrain: Terrain.Water, level: 2 },
    );
    expect(cornerLevel(strip, 6, -3)).toBe(2);
  });

  it('counts only the tiles there are at the frame edge', () => {
    const strip = stripOf(4, 4, () => ({ level: 6 }));
    expect(cornerLevel(strip, -W, -W)).toBe(6);
    expect(cornerLevel(strip, 4 + W, 4 + W)).toBe(6);
  });
});

describe('the blocks of the strip', () => {
  const tiles = (strip: EdgeStrip, regionOf = oneRegion as typeof quarters) =>
    stripBlocks(strip, regionOf).flatMap((b) => b.tiles);

  it('holds every strip tile once', () => {
    const strip = stripOf(8, 6);
    const seen = new Set(tiles(strip).map((t) => `${t.x},${t.y}`));
    expect(tiles(strip)).toHaveLength((8 + 2 * W) * (6 + 2 * W) - 8 * 6);
    expect(seen.size).toBe(tiles(strip).length);
    for (const t of tiles(strip)) expect(inEdgeStrip(t.x, t.y, 8, 6)).toBe(true);
  });

  it('has what lies past a lower edge before the map, the rest behind it', () => {
    const byTile = new Map(tiles(stripOf(4, 4)).map((t) => [`${t.x},${t.y}`, t.front]));
    expect(byTile.get('-1,2')).toBe(false);
    expect(byTile.get('2,-1')).toBe(false);
    expect(byTile.get('-1,5')).toBe(false);
    expect(byTile.get('5,-1')).toBe(false);
    expect(byTile.get('4,2')).toBe(true);
    expect(byTile.get('2,4')).toBe(true);
    expect(byTile.get('4,4')).toBe(true);
  });

  it('draws from the back to the front in each layer, across its blocks too', () => {
    for (const front of [false, true]) {
      const list = tiles(stripOf(8, 8), quarters).filter((t) => t.front === front);
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++)
          if (list[i].x - list[i].y === list[j].x - list[j].y)
            expect(list[i].x + list[i].y).toBeLessThan(list[j].x + list[j].y);
    }
  });

  it('files each tile under the region it lies past, the nearest one', () => {
    const blocks = stripBlocks(stripOf(8, 8), quarters);
    const of = (x: number, y: number) =>
      blocks.find((b) => b.tiles.some((t) => t.x === x && t.y === y))!.region;
    expect(of(-1, 1)).toBe(0);
    expect(of(6, -3)).toBe(1);
    expect(of(-5, 7)).toBe(2);
    expect(of(9, 9)).toBe(3);
    expect(of(-W, -W)).toBe(0);
  });

  it('stands a wall on the sides of the back layer that face the map', () => {
    const list = tiles(stripOf(4, 4));
    const at = (x: number, y: number) => list.find((t) => t.x === x && t.y === y)!;
    expect(at(-1, 2)).toMatchObject({ wallX: true, wallY: false });
    expect(at(2, -1)).toMatchObject({ wallX: false, wallY: true });
    expect(at(-2, 2)).toMatchObject({ wallX: false, wallY: false });
    expect(at(4, 2)).toMatchObject({ wallX: false, wallY: false });
  });

  it('fades out with distance, and has nothing left past its last tile', () => {
    expect(stripFade(1)).toBe(1);
    expect(stripFade(W)).toBeGreaterThan(0);
    expect(stripFade(W)).toBeLessThan(stripFade(W - 1));
    expect(stripFade(W + 1)).toBe(0);
  });
});

describe('the block of a tile', () => {
  it('is the nearest region, and the layer the tile is drawn in', () => {
    expect(blockOfTile(-3, 6, 8, 8, quarters)).toEqual({ region: 2, front: false });
    expect(blockOfTile(6, -3, 8, 8, quarters)).toEqual({ region: 1, front: false });
    expect(blockOfTile(9, 6, 8, 8, quarters)).toEqual({ region: 3, front: true });
    expect(blockOfTile(-3, 11, 8, 8, quarters)).toEqual({ region: 2, front: false });
  });

  it('is the one stripBlocks files it under', () => {
    for (const b of stripBlocks(stripOf(8, 8), quarters))
      for (const t of b.tiles)
        expect(blockOfTile(t.x, t.y, 8, 8, quarters)).toEqual({ region: b.region, front: b.front });
  });
});

describe('the lines of the strip', () => {
  const tile = (strip: EdgeStrip, x: number, y: number) =>
    stripBlocks(strip, oneRegion)
      .flatMap((b) => b.tiles)
      .find((t) => t.x === x && t.y === y)!;

  it('shows all of a side on flat ground', () => {
    const lines = tile(stripOf(4, 4), 6, -3).lines;
    // both back sides, a tile side wide each way on screen
    expect(lines).toHaveLength(8);
    expect(Math.abs(lines[2] - lines[0])).toBe(32);
    expect(Math.abs(lines[6] - lines[4])).toBe(32);
  });

  it('hides what lies behind a ridge', () => {
    // a ridge across the strip past the upper edge; tile (5, -3) lies behind it on screen
    const strip = stripOf(4, 4, (x) => ({ level: x === 7 || x === 8 ? 16 : 0 }));
    expect(tile(stripOf(4, 4), 5, -3).lines.length).toBeGreaterThan(0);
    expect(tile(strip, 5, -3).lines).toEqual([]);
    expect(tile(strip, 8, -3).lines.length).toBeGreaterThan(0);
  });

  it('works out what is hidden block by block: a block that does not show hides nothing', () => {
    // a ridge in region 1 stands before tile (3, -6) of region 0, on one column of the screen
    const strip = stripOf(8, 8, (x) => ({ level: x === 6 || x === 7 ? 16 : 0 }));
    const of = (regionOf: typeof quarters) =>
      stripBlocks(strip, regionOf)
        .flatMap((b) => b.tiles)
        .find((t) => t.x === 3 && t.y === -6)!;
    expect(of(oneRegion).lines).toEqual([]);
    expect(of(quarters).lines).toHaveLength(8);
  });

  it('gives a block the same lines whatever stands in the blocks before it', () => {
    const tall = stripBlocks(
      stripOf(8, 8, (x) => ({ level: x === 6 || x === 7 ? 16 : 0 })),
      quarters,
    );
    const flat = stripBlocks(stripOf(8, 8), quarters);
    const region0 = (blocks: typeof tall) =>
      blocks
        .filter((b) => b.region === 0 && !b.front)
        .flatMap((b) => b.tiles.filter((t) => t.x < 4))
        .map((t) => t.lines.length);
    expect(region0(tall)).toEqual(region0(flat));
  });

  it('draws the top of a wall, which no tile lies before', () => {
    const lines = tile(stripOf(4, 4), -1, 2).lines;
    expect(lines).toHaveLength(12);
  });
});

const areaOf = (shape: readonly (readonly [number, number])[]) =>
  Math.abs(
    shape.reduce((n, p, i) => {
      const q = shape[(i + 1) % shape.length];
      return n + p[0] * q[1] - q[0] * p[1];
    }, 0),
  ) / 2;
/** What a tile keeps of its surface, and all of it, as its two triangles have it. */
const keptArea = (t: StripTile) => t.surface.reduce((n, b) => n + areaOf(b.shape), 0);
const wholeArea = ({ sea: [top, right, bottom, left] }: StripTile) =>
  areaOf([top, bottom, left]) + areaOf([top, right, bottom]);
const middleOf = (shape: readonly (readonly [number, number])[]) => [
  shape.reduce((n, p) => n + p[0], 0) / shape.length,
  shape.reduce((n, p) => n + p[1], 0) / shape.length,
];

describe('the layer before the map, over the map', () => {
  /** A map of 8 x 8 with a ridge of `level` along column x = 9, before its lower right edge. */
  const ridge = (level: number) =>
    stripOf(8, 8, (x) => ({ level: x === 9 || x === 10 ? level : 0 }));
  const front = (strip: EdgeStrip, regionOf: typeof quarters = oneRegion) =>
    stripBlocks(strip, regionOf)
      .filter((b) => b.front)
      .flatMap((b) => b.tiles);
  /** Whether a point on screen lies on the map's ground at level 0, as a map of 8 x 8 has it. */
  const onMap = (x: number, y: number) => {
    const t = worldToTile(x, y);
    return t.x > -0.5 && t.y > -0.5 && t.x < 7.5 && t.y < 7.5;
  };

  it('fills nothing over the map, and all that lies past its edge', () => {
    for (const level of [0, 2, 8])
      for (const t of front(ridge(level)))
        for (const { shape } of t.surface) {
          const [x, y] = middleOf(shape);
          expect(onMap(x, y), `tile ${t.x}, ${t.y}`).toBe(false);
        }
  });

  it('lies flat whatever ground would go on there: the light water is beside every cliff', () => {
    const flat = front(stripOf(8, 8)),
      high = front(stripOf(8, 8, (x, y) => ({ level: x < 8 && y < 8 ? 6 : 5 })));
    flat.forEach((t, i) => {
      // near the map's left and right corners it climbs to the layer behind the map
      if (Math.min(t.x, t.y) >= 6) expect(high[i].surface).toEqual(t.surface);
    });
    // the band right beside the edge begins at the edge itself
    for (const t of flat.filter((t) => t.past === 1 && t.y < 8)) {
      const near = worldToTile(...t.sea[0]),
        far = worldToTile(...t.sea[3]);
      expect(near.x).toBeCloseTo(7.5, 6);
      expect(far.x).toBeCloseTo(7.5, 6);
    }
  });

  it('keeps a tile whole where it lies past the edge', () => {
    for (const t of front(stripOf(8, 8))) expect(keptArea(t)).toBeCloseTo(wholeArea(t), 5);
  });

  it('leaves the layer behind the map as it is', () => {
    const back = stripBlocks(ridge(8), oneRegion)
      .filter((b) => !b.front)
      .flatMap((b) => b.tiles);
    for (const t of back) {
      expect(keptArea(t)).toBeCloseTo(wholeArea(t), 5);
      expect(t.over).toEqual([]);
    }
  });

  it('parts its lines at the edge: those over the map from those past it', () => {
    const tiles = front(ridge(8));
    const stretches = (lines: number[]) =>
      Array.from({ length: lines.length / 4 }, (_, i) => lines.slice(i * 4, i * 4 + 4));
    const over = tiles.flatMap((t) => stretches(t.over));
    expect(over.length).toBeGreaterThan(0);
    for (const [x0, y0, x1, y1] of over) expect(onMap((x0 + x1) / 2, (y0 + y1) / 2)).toBe(true);
    for (const [x0, y0, x1, y1] of tiles.flatMap((t) => stretches(t.lines)))
      expect(onMap((x0 + x1) / 2, (y0 + y1) / 2)).toBe(false);
  });

  it('hides what lies behind a block before it over the map, where no fill does it', () => {
    // a ridge before the lower right edge, and a peak on it in the next region, in front on screen
    const ridgeOnly = stripOf(8, 8, (x) => ({ level: x >= 8 ? 6 : 0 }));
    const peak = stripOf(8, 8, (x, y) => ({ level: x < 8 ? 0 : y >= 5 ? 16 : 6 }));
    const tile = (s: EdgeStrip) => front(s, quarters).find((t) => t.x === 8 && t.y === 3)!;
    expect(tile(peak).over.length).toBeLessThan(tile(ridgeOnly).over.length);
    // past the edge the block of the peak has fills of its own, and may not show at all
    expect(tile(peak).lines).toEqual(tile(ridgeOnly).lines);
  });

  it('draws no line over the map brighter than one past the edge', () => {
    expect(OVER_MAP_ALPHA).toBeLessThanOrEqual(1);
    expect(OVER_MAP_ALPHA).toBeGreaterThan(0);
  });
});

describe('the flat form of a block', () => {
  const strip = () =>
    stripOf(8, 8, (x, y) =>
      y === -2 ? { terrain: Terrain.Water, level: 1 } : { level: (x + W) % 3 },
    );
  const blocks = () => stripBlocks(strip(), quarters);

  it('holds a shape for each tile and wall, in the order they are drawn', () => {
    for (const b of blocks()) {
      const m = stripMesh(b);
      const walls = b.tiles.reduce((n, t) => n + (t.wallX ? 1 : 0) + (t.wallY ? 1 : 0), 0);
      const surfaces = b.tiles.reduce((n, t) => n + tileSurface(t).length, 0);
      expect(m.colors).toHaveLength(surfaces + walls);
      expect(m.sizes).toHaveLength(m.colors.length);
      expect(m.points).toHaveLength(m.sizes.reduce((n, s) => n + s * 2, 0));
      expect([m.region, m.front]).toEqual([b.region, b.front]);
      // the last shape is the last band of the block's last tile
      const last = tileSurface(b.tiles.at(-1)!).at(-1);
      if (!last) continue;
      expect(m.points.subarray(-last.shape.length * 2)).toEqual(
        Float32Array.from(last.shape.flat()),
      );
      expect(m.colors.at(-1)).toBe(last.color);
    }
  });

  it('fades its fills, and draws water and ground alike: no ghost of a tile in the dark', () => {
    const blue = (c: number) => c & 0xff;
    expect(blue(stripColor(1.5))).toBeGreaterThan(blue(stripColor(W - 0.5)));
    // the same colours at a distance whatever stands there, so no tile's shape shows far out
    const strip = stripOf(8, 8, (x, y) => ({
      terrain: (x + y) % 2 ? Terrain.Water : Terrain.Grass,
    }));
    const tiles = stripBlocks(strip, oneRegion).flatMap((b) => b.tiles);
    const colours = (water: boolean, past: number) =>
      [
        ...new Set(
          tiles
            .filter((t) => t.water === water && t.past === past)
            .flatMap((t) => tileSurface(t).map((s) => s.color)),
        ),
      ].sort();
    for (let past = 1; past <= W; past++) {
      expect(colours(true, past).length, `water ${past} out`).toBeGreaterThan(0);
      expect(colours(true, past), `${past} tiles out`).toEqual(colours(false, past));
    }
  });

  it('goes over from the edge outwards in steps too small to see', () => {
    const channels = (c: number) => [c >> 16, (c >> 8) & 0xff, c & 0xff];
    const step = (a: number, b: number) =>
      Math.max(...channels(a).map((v, i) => Math.abs(v - channels(b)[i])));
    // the bands of every tile from the map out, each by its middle
    const dists = Array.from({ length: W }, (_, past) =>
      Array.from({ length: bandsFor(past + 1) }, (_, i) => past + (i + 0.5) / bandsFor(past + 1)),
    ).flat();
    // at the edge it is the sea's colour, which the map's coast ends in too
    expect(channels(stripColor(0))).toEqual(SEA_RGB);
    for (let i = 1; i < dists.length; i++)
      expect(
        step(stripColor(dists[i - 1]), stripColor(dists[i])),
        `${dists[i]} tiles out`,
      ).toBeLessThanOrEqual(4);
  });

  it('gives every band the distance it lies past the map, moved by the wander at most', () => {
    const tiles = stripBlocks(stripOf(4, 4), oneRegion).flatMap((b) => b.tiles);
    for (const t of tiles.filter((t) => !t.front)) {
      for (const { dist, shape } of t.surface) {
        const [x, y] = middleOf(shape);
        const at = worldToTile(x, y);
        // the map's outline runs half a tile outside its outermost tiles
        const past = Math.max(-0.5 - at.x, at.x - 3.5, -0.5 - at.y, at.y - 3.5);
        expect(past - dist, `tile ${t.x}, ${t.y}`).toBeGreaterThan(-1.5);
        expect(past - dist, `tile ${t.x}, ${t.y}`).toBeLessThan(3.5);
      }
      expect(keptArea(t)).toBeCloseTo(wholeArea(t), 5);
    }
    // fine bands near the map, a couple farther out
    expect(tiles.find((t) => t.x === -2 && t.y === 1)!.surface).toHaveLength(BANDS);
    expect(tiles.find((t) => t.x === -W && t.y === 1)!.surface.length).toBeLessThan(BANDS);
  });

  it('wanders along the coast, and never folds over itself or leaves the strip', () => {
    for (let edge = 1; edge <= 4; edge++) {
      let least = Infinity,
        most = -Infinity;
      for (let along = -W; along <= 240 + W; along++) {
        expect(seaWander(0, along, edge)).toBe(0);
        expect(seaWander(W, along, edge)).toBe(0);
        for (let past = 0; past < W; past++) {
          const a = past + seaWander(past, along, edge),
            b = past + 1 + seaWander(past + 1, along, edge);
          expect(b, `${along} along, ${past} out`).toBeGreaterThan(a);
        }
        least = Math.min(least, seaWander(4, along, edge));
        most = Math.max(most, seaWander(4, along, edge));
      }
      // broad shallows and narrow ones on every side of the map
      expect(least).toBeLessThan(-0.7);
      expect(most).toBeGreaterThan(2);
    }
  });

  it('holds every line of its tiles, in runs of one colour and alpha that fade outwards', () => {
    for (const b of blocks()) {
      const m = stripMesh(b);
      if (!GRID) {
        // the edge is a soft skirt: no sides are drawn
        expect(m.runs).toHaveLength(0);
        expect(m.lines).toHaveLength(0);
        continue;
      }
      let from = 0,
        r = 0;
      for (const over of [false, true])
        for (const water of [false, true])
          for (let past = 1; past <= W; past++) {
            const want = b.tiles
              .filter((t) => t.water === water && t.past === past)
              .flatMap((t) => (over ? t.over : t.lines));
            if (!want.length) continue;
            const to = from + want.length;
            expect(m.runs[r]).toBe(to);
            expect(m.runs[r + 1]).toBe(water ? 0x2a557a : 0x2c313b);
            expect(m.runs[r + 2]).toBeCloseTo(0.5 * stripFade(past) * (over ? OVER_MAP_ALPHA : 1));
            expect(m.lines.subarray(from, to)).toEqual(Float32Array.from(want));
            from = to;
            r += 3;
          }
      expect(m.lines).toHaveLength(from);
      expect(m.runs).toHaveLength(r);
    }
  });

  it('crosses to another thread whole, its buffers handed over', () => {
    const meshes = stripMeshes(strip(), quarters);
    const want = meshes.map((m) => ({ ...m, points: m.points.slice(), lines: m.lines.slice() }));
    const buffers = meshBuffers(meshes);
    expect(buffers).toHaveLength(meshes.length * 5);
    const moved = structuredClone(meshes, { transfer: buffers });
    expect(moved.map((m) => m.region)).toEqual(want.map((m) => m.region));
    expect(moved[0].points).toEqual(want[0].points);
    expect(moved[0].lines).toEqual(want[0].lines);
    expect(meshes[0].points.length).toBe(0);
  });
});
