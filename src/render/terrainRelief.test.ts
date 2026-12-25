import { describe, it, expect } from 'vitest';
import { tileLevels } from '../world/elevation';
import { emptyMap, generateMap } from '../world/mapgen';
import { groundAllowsAt, groundAllowsOn } from '../world/slope';
import { Terrain } from '../world/tiles';
import { NO_LEVEL } from '../world/elevation';
import {
  buildRelief,
  reliefHeight,
  reliefTop,
  reliefCorners,
  reliefTileAtWorld,
  surfaceAlongRay,
  hillFamily,
  groundAllows,
  heightFactor,
  snowLight,
  snowChannelLight,
  snowTint,
  isTrueTop,
  RELIEF_MAX,
  DEFAULT_RELIEF,
  TILE_SIDE_PX,
  type ReliefStyle,
} from './terrainRelief';
import {
  DRIFT,
  MAX_WANDER,
  surfaceMaterial,
  surfaceColor,
  SLOTS,
  SLOT_TILE,
  SLOT_WEIGHT,
  surfaceBlend,
  surfaceLocation,
  grassDetail,
} from './terrainMaterials';
import { FACE_REACH } from './greyCliff';
import { readFileSync } from 'node:fs';
import { lineSpans, type RailBed } from '../world/railProfile';
import { SEEDS, forAll, shrinkArray } from '../testing/property';
import { PNG } from 'pngjs';

/** The corner-slope style these geometry tests were written for (still selectable). */
const CORNERS: ReliefStyle = { step: TILE_SIDE_PX / 4, maxRise: 2, faces: true };
/** The shipped terraces without broken faces and straying banks. */
const PLAIN: ReliefStyle = { ...DEFAULT_RELIEF, crags: false };
function fixture() {
  const m = emptyMap(7412, 32, 32);
  for (let y = 3; y < 29; y++)
    for (let x = 3; x < 29; x++)
      m.terrain[y * 32 + x] = x > 7 && x < 25 && y > 7 && y < 25 ? Terrain.Mountain : Terrain.Hill;
  return m;
}
describe('connected illustrated terrain', () => {
  it('rounds isolated hill crowns without a triangular shading crease', () => {
    const m = emptyMap(7412, 16, 16);
    m.terrain[8 * 16 + 8] = Terrain.Hill;
    const r = buildRelief(m, new Set()),
      step = 0.0001,
      centre = reliefHeight(m, r, 8, 8);
    expect(centre).toBeGreaterThan(0);
    const left = (centre - reliefHeight(m, r, 8 - step, 8)) / step,
      right = (reliefHeight(m, r, 8 + step, 8) - centre) / step;
    expect(Math.abs(left - right)).toBeLessThan(0.02);
  });
  it('picks the same tile after projecting onto raised land and excavated cuts', () => {
    const m = fixture(),
      even = buildRelief(m, new Set([16 * 32 + 16]), PLAIN),
      broken = buildRelief(m, new Set([16 * 32 + 16]));
    // a broken face may hide the foot of the bank behind it, never the middle of a tile
    for (const [r, offsets] of [
      [even, [-0.3, 0, 0.3]],
      [broken, [0]],
    ] as const)
      for (let y = 0; y < 32; y++)
        for (let x = 0; x < 32; x++)
          for (const offset of offsets) {
            const tx = x + offset,
              ty = y - offset,
              z = reliefHeight(m, r, tx, ty);
            expect(reliefTileAtWorld(m, r, (tx - ty) * 32, (tx + ty) * 16 - z)).toEqual({ x, y });
          }
  });
  it('mixes detail smoothly and feathers only material boundaries', () => {
    const m = emptyMap(5, 16, 16),
      weights: number[] = [];
    for (let y = 0; y < 16; y++)
      for (let x = 8; x < 16; x++) m.terrain[y * 16 + x] = Terrain.Forest;
    let softEdges = 0,
      light = false,
      rich = false;
    for (let y = 2; y < 14; y += 0.17)
      for (let x = 2; x < 14; x += 0.17) {
        const detail = grassDetail(x, y);
        light ||= detail < 0.55;
        rich ||= detail > 0.95;
        expect(detail).toBeGreaterThanOrEqual(0.48);
        expect(detail).toBeLessThanOrEqual(1);
        expect(Math.abs(detail - grassDetail(x + 0.001, y))).toBeLessThan(0.002);
        surfaceBlend(m, x, y, weights);
        expect(weights.slice(SLOT_WEIGHT, SLOT_TILE).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
        const forest = weights
          .slice(0, SLOTS)
          .reduce((n, t, i) => n + (t === 1 ? weights[i + SLOT_WEIGHT] : 0), 0);
        if (forest > 1e-8 && forest < 1 - 1e-8) {
          softEdges++;
          // the warp's 0.4 tile (0.45 at the seam), the borders' wander and the open ground's drift
          expect(Math.abs(x - 7.5)).toBeLessThan(0.45 + MAX_WANDER + DRIFT);
        }
      }
    expect(light && rich).toBe(true);
    expect(softEdges).toBeGreaterThan(0);
  });
  it('shares every edge continuously, including where excavation meets a raised region', () => {
    const m = fixture(),
      before = m.terrain.slice(),
      r = buildRelief(m, new Set([16 * 32 + 16]));
    for (let y = 1; y < 31; y++)
      for (let x = 1; x < 31; x++)
        for (const t of [-0.4, 0, 0.4]) {
          expect(reliefHeight(m, r, x + 0.5 - 1e-7, y + t)).toBeCloseTo(
            reliefHeight(m, r, x + 0.5 + 1e-7, y + t),
            3,
          );
          expect(reliefHeight(m, r, x + t, y + 0.5 - 1e-7)).toBeCloseTo(
            reliefHeight(m, r, x + t, y + 0.5 + 1e-7),
            3,
          );
        }
    expect(m.terrain).toEqual(before);
  });
  it('keeps the hill under built tiles and only smooths their crown', () => {
    const m = fixture(),
      natural = buildRelief(m, new Set()),
      r = buildRelief(m, new Set([16 * 32 + 16]));
    // Building never cuts the hill away: every corner keeps its natural level.
    expect(r.corners).toEqual(natural.corners);
    const [a, b, d, e] = reliefCorners(m, r, 16, 16);
    // No crown: the built tile is exactly the bilinear surface through its corners.
    for (let v = 0; v <= 1; v += 0.25)
      for (let u = 0; u <= 1; u += 0.25)
        expect(reliefHeight(m, r, 15.5 + u, 15.5 + v)).toBeCloseTo(
          a + (b - a) * u + (e - a) * v + (a - b - e + d) * u * v,
          4,
        );
    for (let y = -0.5; y < 0.5; y += 0.1)
      for (let x = -0.5; x < 0.5; x += 0.1) expect(reliefHeight(m, r, 1 + x, 1 + y)).toBe(0);
    expect(reliefHeight(m, r, -5, 4)).toBe(0);
  });
  it('lets straight rails climb one level per tile and keeps everything else on level ground', () => {
    const m = fixture(),
      r = buildRelief(m, new Set(), CORNERS);
    let straightOnly = 0,
      level = 0,
      refused = 0;
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const c = reliefCorners(m, r, x, y).map((v) => Math.round(v / r.style.step)),
          span = Math.max(...c) - Math.min(...c);
        expect(groundAllows(m, r, x, y, 'level')).toBe(span === 0);
        expect(groundAllows(m, r, x, y, 'straight')).toBe(span <= 1);
        if (span === 0) level++;
        else if (span === 1) straightOnly++;
        else refused++;
      }
    expect(level && straightOnly && refused).toBeTruthy();
    expect(groundAllows(m, r, -1, 0, 'straight')).toBe(false);
  });
  it('bounds projection slopes so the painted surface cannot fold behind itself', () => {
    const m = fixture(),
      r = buildRelief(m, new Set([16 * 32 + 16]), CORNERS);
    for (let y = 0.13; y < 31; y += 0.31)
      for (let x = 0.07; x < 31; x += 0.29) {
        const z = reliefHeight(m, r, x, y),
          next = reliefHeight(m, r, x + 0.001, y + 0.001);
        expect(z).toBeGreaterThanOrEqual(0);
        expect(z).toBeLessThanOrEqual(RELIEF_MAX);
        expect((next - z) / 0.001).toBeLessThan(28.01);
      }
  });
  it('uses varied connecting families and limits summit caps instead of stamping every tile', () => {
    const m = fixture(),
      r = buildRelief(m, new Set(), CORNERS),
      families = new Set<string>();
    let peaks = 0,
      mountains = 0;
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const f = hillFamily(m, r, x, y);
        families.add(f);
        peaks += f === 'peak' ? 1 : 0;
        mountains += m.terrain[y * 32 + x] === Terrain.Mountain ? 1 : 0;
      }
    for (const f of ['flat', 'slope', 'shoulder', 'plateau', 'peak'])
      expect(families.has(f)).toBe(true);
    expect(peaks).toBeGreaterThan(0);
    expect(peaks).toBeLessThan(mountains / 3);
  });
  it('keeps source texture sampling fixed in world coordinates across expansion', () => {
    const m = emptyMap(5, 32, 32),
      expanded = emptyMap(5, 48, 48);
    expanded.originX = -8;
    expanded.originY = -8;
    const pixels = new Uint8ClampedArray(512 * 512 * 10 * 4);
    for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 17 + (i >>> 11)) % 256;
    const a = [0, 0, 0],
      b = [0, 0, 0];
    for (const [x, y] of [
      [5.3, 7.2],
      [11.8, 12.1],
    ]) {
      const material = surfaceMaterial(m, x, y);
      expect(surfaceMaterial(expanded, x + 8, y + 8)).toBe(material);
      surfaceColor(pixels, material, x + m.originX, y + m.originY, a);
      surfaceColor(pixels, material, x + 8 + expanded.originX, y + 8 + expanded.originY, b);
      a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 8));
    }
  });
  // slow because it samples every material over 80 x 80 tiles in steps of 0.4, about 420 000 reads
  // with an expect each: 2.6 s alone
  it('reads only the opaque painted part of every packed surface', () => {
    // Alpha copied into the colour channels: any sample reaching a transparent tile corner or the
    // packed cell edge comes out below full coverage.
    const sheet = PNG.sync.read(readFileSync('public/assets/terrain-surfaces.png')),
      alpha = new Uint8ClampedArray(sheet.data.length);
    for (let i = 0; i < alpha.length; i += 4)
      alpha[i] = alpha[i + 1] = alpha[i + 2] = alpha[i + 3] = sheet.data[i + 3];
    const out = [0, 0, 0];
    for (let material = 0; material < 10; material++)
      for (let y = -40; y < 40; y += 0.37)
        for (let x = -40; x < 40; x += 0.41) {
          surfaceColor(alpha, material, x, y, out);
          expect(out[0]).toBeGreaterThan(210);
        }
  }, 90_000);
  it('keeps every relief style within its per-edge rise, height budget and picking', () => {
    const m = fixture();
    const styles: ReliefStyle[] = [
      { step: 10, maxRise: 1, faces: false },
      { step: TILE_SIDE_PX / 10, maxRise: 2, faces: true },
      { step: TILE_SIDE_PX / 3, maxRise: 2, faces: true },
    ];
    for (const style of styles) {
      const r = buildRelief(m, new Set([16 * 32 + 16]), style),
        stride = 33;
      let steep = 0;
      for (let y = 0; y <= 32; y++)
        for (let x = 0; x <= 32; x++) {
          const k = y * stride + x;
          for (const n of [x < 32 ? k + 1 : -1, y < 32 ? k + stride : -1]) {
            if (n < 0) continue;
            const rise = Math.abs(r.corners[k] - r.corners[n]);
            expect(rise).toBeLessThanOrEqual(style.maxRise);
            if (rise === 2) steep++;
          }
        }
      if (style.maxRise === 2) expect(steep).toBeGreaterThan(0);
      for (let y = 0; y < 32; y++)
        for (let x = 0; x < 32; x++) {
          const z = reliefHeight(m, r, x, y);
          expect(z).toBeLessThanOrEqual(RELIEF_MAX);
          // A tile centre that is not hidden behind nearer ground picks back to itself.
          const hit = reliefTileAtWorld(m, r, (x - y) * 32, (x + y) * 16 - z);
          if (hit.x !== x || hit.y !== y) expect(hit.x + hit.y).toBeGreaterThan(x + y);
        }
    }
  });
  it('runs straight rails over terraces on a continuous bed without cutting the hill', () => {
    const m = fixture(),
      y = 16,
      natural = buildRelief(m, new Set()),
      { spans } = lineSpans(Array.from({ length: 32 }, (_, x) => natural.tiles![y * 32 + x])),
      rails = new Map<number, RailBed>();
    for (let x = 0; x < 32; x++) rails.set(y * 32 + x, { axis: 'x', spans, flat: false });
    const r = buildRelief(m, new Set(), undefined, rails),
      step = r.style.step;
    // The hill keeps its levels; only the bed under the rail follows its own line.
    expect(r.tiles).toEqual(natural.tiles);
    for (let x = 0; x < 31; x++) {
      // Adjacent track tiles meet at the same height on their shared edge.
      const edge = x + 0.5;
      expect(reliefHeight(m, r, edge - 1e-6, y)).toBeCloseTo(reliefHeight(m, r, edge + 1e-6, y), 3);
      // Across one tile the rail climbs at most one level.
      const rise = Math.abs(reliefHeight(m, r, x + 0.49, y) - reliefHeight(m, r, x - 0.49, y));
      expect(rise).toBeLessThanOrEqual(step * 1.001);
    }
    expect(reliefHeight(m, r, 16, y)).toBeGreaterThan(0);
  });
  it('finds the same ray hit whether or not it skips cells the surface cannot reach', () => {
    // The painter's ray march skips heights above each cell's highest point; the plain march
    // (every step measured) must land on exactly the same height, rails included.
    const m = fixture(),
      y = 16,
      natural = buildRelief(m, new Set()),
      { spans } = lineSpans(Array.from({ length: 32 }, (_, x) => natural.tiles![y * 32 + x])),
      rails = new Map<number, RailBed>();
    for (let x = 0; x < 32; x++) rails.set(y * 32 + x, { axis: 'x', spans, flat: false });
    for (const r of [natural, buildRelief(m, new Set(), undefined, rails)]) {
      const plain = (bx: number, by: number) => {
        const above = (z: number) => reliefHeight(m, r, bx + z / 32, by + z / 32) > z,
          ceiling = Math.min(RELIEF_MAX, r.top);
        let z = ceiling - 3;
        while (z > 0 && !above(z)) z -= 3;
        if (z <= 0) return 0;
        let lo = z,
          hi = Math.min(ceiling, z + 3);
        for (let n = 0; n < 10; n++) {
          const mid = (lo + hi) / 2;
          if (above(mid)) lo = mid;
          else hi = mid;
        }
        return (lo + hi) / 2;
      };
      for (let by = -1; by < 32; by += 0.137)
        for (let bx = -1; bx < 32; bx += 0.211)
          expect(surfaceAlongRay(m, r, bx, by, 10)).toBe(plain(bx, by));
    }
  }, 20_000);
  it('never lets the surface rise above the top it gives a box', () => {
    // Bridges stop looking ahead for ground that could hide them at reliefTop: no point of the
    // box may stand higher, rails, hills, mountains and the map's edge included; and the top is
    // the box's own, not the map's, where it can be.
    const m = fixture(),
      y = 16,
      natural = buildRelief(m, new Set()),
      { spans } = lineSpans(Array.from({ length: 32 }, (_, x) => natural.tiles![y * 32 + x])),
      rails = new Map<number, RailBed>();
    for (let x = 0; x < 32; x++) rails.set(y * 32 + x, { axis: 'x', spans, flat: false });
    for (const r of [
      natural,
      buildRelief(m, new Set(), undefined, rails),
      buildRelief(m, new Set(), CORNERS),
    ]) {
      const over: string[] = [];
      for (let y0 = -1; y0 < 32; y0 += 1.7)
        for (let x0 = -1; x0 < 32; x0 += 2.3) {
          const x1 = x0 + 2.7,
            y1 = y0 + 2.7,
            top = reliefTop(m, r, x0, y0, x1, y1);
          for (let py = y0; py <= y1; py += 0.05)
            for (let px = x0; px <= x1; px += 0.05)
              if (reliefHeight(m, r, px, py) > top) over.push(`${px.toFixed(2)},${py.toFixed(2)}`);
        }
      expect(over).toEqual([]);
    }
    // Flat ground away from the hills: the box's top is its own, near the ground.
    expect(reliefTop(m, natural, 0.2, 0.2, 1.4, 1.4)).toBeLessThan(1);
  }, 20_000);
  it('keeps level pieces and structures on terrace tiles no bank reaches into', () => {
    const m = fixture(),
      r = buildRelief(m, new Set());
    let level = 0,
      edge = 0;
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const here = r.tiles![y * 32 + x],
          same = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].every(([dx, dy]) => {
            const nx = x + dx,
              ny = y + dy;
            return (nx < 0 || ny < 0 || nx > 31 || ny > 31 ? 0 : r.tiles![ny * 32 + nx]) === here;
          });
        expect(groundAllows(m, r, x, y, 'level')).toBe(same);
        expect(groundAllows(m, r, x, y, 'straight')).toBe(true);
        if (same) level++;
        else edge++;
      }
    expect(level && edge).toBeTruthy();
  });
  it('keeps tile centres classified correctly, including all four shoreline directions', () => {
    const m = emptyMap(5, 16, 16);
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++)
        m.terrain[y * 16 + x] = (x + y) % 2 ? Terrain.Water : Terrain.Grass;
    // A centre is its own tile's material unless the warp and the borders' wander carry it out of
    // the tile (surfaceLocation): the lone tiles of a checkerboard are all border.
    let kept = 0;
    for (let y = 1; y < 15; y++)
      for (let x = 1; x < 15; x++) {
        const [u, v] = surfaceLocation(m, x, y);
        if (Math.abs(u - x) >= 0.49 || Math.abs(v - y) >= 0.49) continue;
        expect(surfaceMaterial(m, x, y)).toBe((x + y) % 2 ? 5 : 0);
        kept++;
      }
    // most of them stay in their tile, a quarter at least in a checkerboard
    expect(kept).toBeGreaterThan(14 * 14 * 0.25);
  });
});

describe('raised water in the relief', () => {
  /** A 7 x 7 hill plateau with a 3 x 3 pool at its middle, raised to `level`. */
  function pool(level: number) {
    const map = emptyMap(1, 16, 16);
    const surface = new Uint8Array(16 * 16);
    for (let y = 4; y < 11; y++)
      for (let x = 4; x < 11; x++) map.terrain[y * 16 + x] = Terrain.Hill;
    for (let y = 6; y < 9; y++)
      for (let x = 6; x < 9; x++) {
        map.terrain[y * 16 + x] = Terrain.Water;
        surface[y * 16 + x] = level;
      }
    map.waterSurface = surface;
    return map;
  }
  const middle = (k: number) => k * 17 + 7;

  for (const [name, style] of [
    ['terraces', DEFAULT_RELIEF],
    ['corners', { ...DEFAULT_RELIEF, shape: 'corners' as const }],
  ] as const)
    it(`gives water at level 2 corner level 2 (${name})`, () => {
      const r = buildRelief(pool(2), new Set(), style);
      expect(r.corners[middle(7)]).toBe(2);
      expect(r.corners[middle(8)]).toBe(2);
    });

  it('leaves the corners of water at level 0 as they are on a map with no levels', () => {
    const flat = pool(0);
    const none = pool(0);
    none.waterSurface = undefined;
    for (const style of [DEFAULT_RELIEF, { ...DEFAULT_RELIEF, shape: 'corners' as const }])
      expect(buildRelief(flat, new Set(), style).corners).toEqual(
        buildRelief(none, new Set(), style).corners,
      );
  });
});

describe('the slope rule', () => {
  it('agrees with the simulation on every tile of seeded maps', () => {
    let refused = 0;
    for (const seed of [15, 2026, 7412]) {
      const map = generateMap(seed, { w: 96, h: 96 });
      const relief = buildRelief(map, new Set());
      const levels = tileLevels(map);
      for (const need of ['straight', 'level'] as const)
        for (let y = 0; y < map.h; y++)
          for (let x = 0; x < map.w; x++) {
            const sim = groundAllowsAt(map, levels, x, y, need);
            expect(groundAllows(map, relief, x, y, need), `${seed}, ${x},${y}`).toBe(sim);
            if (!sim) refused++;
          }
      // a sample against the rule the builder asks, which reads no whole-map levels
      for (let k = 0; k < 400; k += 7) {
        const x = k % map.w;
        const y = (k * 13) % map.h;
        expect(groundAllowsOn(map, x, y, 'level')).toBe(groundAllowsAt(map, levels, x, y, 'level'));
      }
    }
    expect(refused).toBeGreaterThan(0);
  }, 30_000);
});

describe('the top of the relief in a box, on any map', () => {
  // A relief per case: about half a second alone
  it('is never below the surface anywhere in the box, its corners and edges included', () => {
    // Bridges stop looking ahead for ground that could hide them at reliefTop, so it must bound
    // the surface everywhere in the box: on maps of hills and mountains in clumps among every
    // other terrain, tiles built on, a rail line riding the hills, terraces (painted peaks too)
    // or corner slopes, and boxes reaching off the map.
    const STYLES = {
      terraces: DEFAULT_RELIEF,
      corners: CORNERS,
      // the preview style whose summits rise as painted rock
      peaks: { ...DEFAULT_RELIEF, paintedPeaks: 2 },
    };
    const KINDS = [
      Terrain.Grass,
      Terrain.Forest,
      Terrain.Water,
      Terrain.Rock,
      Terrain.Sand,
    ] as const;
    forAll(
      (rng) => {
        const w = rng.int(6, 16),
          h = rng.int(6, 16),
          terrain = Array.from({ length: w * h }, () => rng.pick(KINDS) as Terrain),
          built: number[] = [];
        for (let n = rng.int(1, 6); n > 0; n--) {
          // the first clump on the map's far edge, whose last cells a bound must cover too
          const far = n === 1 ? rng.int(0, 1) : -1,
            cx = far === 0 ? w - 1 : rng.int(0, w - 1),
            cy = far === 1 ? h - 1 : rng.int(0, h - 1),
            r = rng.int(1, 4),
            kind = rng.chance(0.3) ? Terrain.Mountain : Terrain.Hill;
          for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++)
            for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++)
              if (rng.chance(0.85)) terrain[y * w + x] = kind;
        }
        for (let n = rng.int(0, 4); n > 0; n--) built.push(rng.int(0, w * h - 1));
        const rail = rng.chance(0.5) ? rng.int(0, h - 1) : -1;
        return {
          w,
          h,
          seed: rng.int(1, 9999),
          terrain,
          built,
          rail,
          style: rng.pick(['terraces', 'terraces', 'corners', 'peaks'] as const),
          // anywhere; narrow, in the map's last column or row of cells; or along the rail line
          boxes: Array.from({ length: 12 }, (_, i) => {
            if (i % 3 === 1) {
              const across = rng.range(-1, w),
                edge = rng.range(w - 1, w - 0.5),
                [x0, y0] = rng.chance(0.5) ? [edge, across] : [across, edge - w + h];
              return [x0, y0, x0 + rng.range(0, 0.4), y0 + rng.range(0, 0.4)];
            }
            const x0 = rng.range(-1.5, w),
              y0 = i % 3 === 2 && rail >= 0 ? rail - rng.range(0, 2) : rng.range(-1.5, h);
            return [x0, y0, x0 + rng.range(0, 3), y0 + rng.range(0, 3)];
          }),
        };
      },
      (c) => {
        const m = emptyMap(c.seed, c.w, c.h);
        c.terrain.forEach((t, k) => (m.terrain[k] = t));
        const built = new Set(c.built),
          rails = new Map<number, RailBed>();
        if (c.rail >= 0) {
          const natural = buildRelief(m, built),
            { spans } = lineSpans(
              Array.from({ length: c.w }, (_, x) => natural.tiles![c.rail * c.w + x]),
            );
          for (let x = 0; x < c.w; x++)
            rails.set(c.rail * c.w + x, { axis: 'x', spans, flat: false });
        }
        const r = buildRelief(m, built, STYLES[c.style], rails);
        for (const [x0, y0, x1, y1] of c.boxes) {
          const top = reliefTop(m, r, x0, y0, x1, y1),
            // the corners, the middles of the edges, and a grid inside
            at = (k: number) => [
              x0 + ((x1 - x0) * (k % 9)) / 8,
              y0 + ((y1 - y0) * Math.floor(k / 9)) / 8,
            ];
          for (let k = 0; k < 81; k++) {
            const [px, py] = at(k);
            expect(
              reliefHeight(m, r, px, py),
              `at ${px},${py} in ${[x0, y0, x1, y1]}`,
            ).toBeLessThanOrEqual(top);
          }
        }
      },
      {
        seeds: SEEDS.slice(0, 50),
        shrink: function* (c) {
          for (const boxes of shrinkArray(c.boxes)) if (boxes.length) yield { ...c, boxes };
          if (c.rail >= 0) yield { ...c, rail: -1 };
          for (const built of shrinkArray(c.built)) yield { ...c, built };
        },
      },
    );
  }, 20_000);
});

describe('the shipped hills (#499, the pick of 2026-12-12)', () => {
  it('are terraces all the way up, with banks two thirds of a tile wide and a finer light', () => {
    expect(DEFAULT_RELIEF.shape).toBe('terraces');
    expect(DEFAULT_RELIEF.bank).toBe(0.68);
    expect(DEFAULT_RELIEF.softFrom).toBeUndefined();
    expect(DEFAULT_RELIEF.faceLight).toBe(1.25);
    expect(DEFAULT_RELIEF.faceTint).toBe(0.35);
    // no cast shadow: the pick was the variant without one
    expect(DEFAULT_RELIEF.shadows).toBeUndefined();
  });
  it('a bank starts 0.34 of a tile before the shared edge and ends 0.34 after it', () => {
    const m = emptyMap(311, 16, 16);
    m.generatedLevel = new Uint8Array(256).fill(NO_LEVEL);
    m.generatedLevel[8 * 16 + 8] = 2;
    const r = buildRelief(m, new Set(), PLAIN),
      top = reliefHeight(m, r, 8, 8);
    expect(reliefHeight(m, r, 8.14, 8)).toBeCloseTo(top, 6);
    expect(reliefHeight(m, r, 8.2, 8)).toBeLessThan(top);
    expect(reliefHeight(m, r, 8.8, 8)).toBeGreaterThan(reliefHeight(m, r, 8.86, 8) - 1e-9);
    expect(reliefHeight(m, r, 8.86, 8)).toBeCloseTo(reliefHeight(m, r, 9, 8), 6);
  });
  it('keeps its broken faces and straying banks inside that width, all over a mountain', () => {
    expect(FACE_REACH).toBeLessThanOrEqual(0.34);
    const m = fixture(),
      r = buildRelief(m, new Set());
    for (let y = 1; y < 31; y++)
      for (let x = 1; x < 31; x++)
        for (const [dx, dy] of [
          [0, 0],
          [0.15, 0],
          [-0.15, 0.15],
          [0.15, -0.15],
        ])
          expect(reliefHeight(m, r, x + dx, y + dy)).toBeCloseTo(r.centres[y * 32 + x], 4);
  });
});

describe('tall ground', () => {
  /** A map whose generated level plane sets the levels in `levels` (tile index to level). */
  function tall(size: number, levels: ReadonlyMap<number, number>) {
    const m = emptyMap(311, size, size);
    m.generatedLevel = new Uint8Array(size * size).fill(NO_LEVEL);
    for (const [k, level] of levels) m.generatedLevel[k] = level;
    return m;
  }
  const HARD: ReliefStyle = { ...PLAIN, softFrom: undefined };
  // the soft slope is an option since #499: the shipped mountain is terraces
  const SOFT: ReliefStyle = { ...PLAIN, softFrom: 3 };

  it('softFrom: a cell with a tile at level 3 or more ramps across the whole tile', () => {
    const m = tall(16, new Map([[8 * 16 + 8, 3]])),
      soft = buildRelief(m, new Set(), SOFT),
      hard = buildRelief(m, new Set(), HARD),
      step = DEFAULT_RELIEF.step;
    expect(DEFAULT_RELIEF.softFrom).toBeUndefined();
    expect(buildRelief(m, new Set()).softFrom).toBeUndefined();
    expect(soft.softFrom).toBe(3);
    expect(hard.softFrom).toBeUndefined();
    let last = 3 * step;
    for (let t = 0.05; t < 0.99; t += 0.05) {
      const z = reliefHeight(m, soft, 8 + t, 8);
      expect(z, `soft at ${t}`).toBeLessThan(last);
      last = z;
    }
    // the same rise on the hard bank is still flat a tenth of the way over
    expect(reliefHeight(m, hard, 8.1, 8)).toBeCloseTo(3 * step, 6);
    expect(reliefHeight(m, soft, 8.1, 8)).toBeLessThan(3 * step - 0.2);
    // a cell whose tiles all stand below the level keeps its bank
    const low = tall(16, new Map([[8 * 16 + 8, 2]])),
      lowSoft = buildRelief(low, new Set(), SOFT),
      lowHard = buildRelief(low, new Set(), HARD);
    for (let t = 0; t <= 1; t += 0.05)
      expect(reliefHeight(low, lowSoft, 8 + t, 8)).toBe(reliefHeight(low, lowHard, 8 + t, 8));
  });
  it('keeps the terraces of a map with no generated level plane', () => {
    const m = fixture(),
      r = buildRelief(m, new Set(), SOFT);
    expect(Math.max(...r.tiles!)).toBeGreaterThanOrEqual(3);
    expect(r.softFrom).toBeUndefined();
    const hard = buildRelief(m, new Set(), HARD);
    for (let y = 6; y < 26; y += 0.37)
      for (let x = 6; x < 26; x += 0.41)
        expect(reliefHeight(m, r, x, y)).toBe(reliefHeight(m, hard, x, y));
  });
  it('cells of soft and hard banks meet exactly on their shared edge', () => {
    const size = 14,
      levels = new Map<number, number>();
    for (let y = 2; y < size - 2; y++)
      for (let x = 2; x < size - 2; x++)
        levels.set(y * size + x, (x * 7 + y * 11 + ((x * y) % 5)) % 8);
    const m = tall(size, levels),
      r = buildRelief(m, new Set(), SOFT),
      tiles = r.tiles!,
      isSoft = (fx: number, fy: number) =>
        Math.max(
          tiles[fy * size + fx],
          tiles[fy * size + fx + 1],
          tiles[(fy + 1) * size + fx],
          tiles[(fy + 1) * size + fx + 1],
        ) >= 3;
    let mixed = 0;
    const eps = 1e-9;
    for (let fy = 1; fy < size - 2; fy++)
      for (let fx = 1; fx < size - 2; fx++) {
        if (isSoft(fx, fy) !== isSoft(fx + 1, fy)) mixed++;
        if (isSoft(fx, fy) !== isSoft(fx, fy + 1)) mixed++;
        for (let i = 0; i <= 200; i++) {
          const t = i / 200;
          expect(reliefHeight(m, r, fx + 1 - eps, fy + t)).toBeCloseTo(
            reliefHeight(m, r, fx + 1 + eps, fy + t),
            4,
          );
          expect(reliefHeight(m, r, fx + t, fy + 1 - eps)).toBeCloseTo(
            reliefHeight(m, r, fx + t, fy + 1 + eps),
            4,
          );
        }
      }
    // the map has both kinds of cell side by side
    expect(mixed).toBeGreaterThan(10);
  });
  it('snowLight keeps shade as it comes and rolls off the light above it', () => {
    expect(snowLight(0.7)).toBe(0.7);
    expect(snowLight(0.95)).toBe(0.95);
    let last = 0;
    for (let shade = 0.5; shade < 1.7; shade += 0.05) {
      expect(snowLight(shade)).toBeGreaterThan(last);
      expect(snowLight(shade)).toBeLessThan(1.08);
      last = snowLight(shade);
    }
  });

  it('lights snow by channel: snowLight, cooler in deep shade, and takes a quarter of the season tint', () => {
    for (const shade of [1, 1.4]) {
      for (let c = 0; c < 3; c++) expect(snowChannelLight(shade, c)).toBe(snowLight(shade));
    }
    // in full shade red falls most and blue not at all
    expect(snowChannelLight(0.6, 0)).toBeLessThan(snowChannelLight(0.6, 1));
    expect(snowChannelLight(0.6, 1)).toBeLessThan(snowChannelLight(0.6, 2));
    expect(snowChannelLight(0.6, 2)).toBe(0.6);
    expect(snowTint(1)).toBe(1);
    expect(snowTint(0.8)).toBeCloseTo(0.95, 10);
    expect(snowTint(0)).toBe(0.75);
  });

  it('heightFactor is 1.24 at level 4 and 1.348 at level 16', () => {
    expect(heightFactor(0, 0.06)).toBe(1);
    expect(heightFactor(2, 0.06)).toBeCloseTo(1.12, 10);
    expect(heightFactor(4, 0.06)).toBeCloseTo(1.24, 10);
    expect(heightFactor(16, 0.06)).toBeCloseTo(1.348, 10);
    expect(heightFactor(10, 0.06)).toBeGreaterThan(heightFactor(4, 0.06));
  });
  it('holds sixteen levels within RELIEF_MAX', () => {
    expect(RELIEF_MAX).toBe(200);
    const size = 16,
      levels = new Map<number, number>();
    for (let k = 0; k < size * size; k++) levels.set(k, 16);
    const r = buildRelief(tall(size, levels), new Set());
    expect(Math.max(...r.tiles!)).toBe(16);
    expect(r.top).toBeLessThanOrEqual(RELIEF_MAX);
  });
  it('shows a peak picture only on a tile at level 7 or more with no higher tile within 3', () => {
    const size = 24,
      levels = new Map<number, number>();
    // a tall cone and a low hill beside it
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const cone = 12 - 2 * Math.max(Math.abs(x - 7), Math.abs(y - 7)),
          hill = 5 - Math.max(Math.abs(x - 18), Math.abs(y - 18));
        levels.set(y * size + x, Math.max(0, cone, hill));
      }
    const m = tall(size, levels),
      r = buildRelief(m, new Set(), SOFT),
      tiles = r.tiles!;
    expect(isTrueTop(m, r, 7, 7)).toBe(true);
    // a flank tile of the cone has a higher tile within 3
    expect(isTrueTop(m, r, 8, 7)).toBe(false);
    // the low hill's top stands under level 7
    expect(tiles[18 * size + 18]).toBeLessThan(7);
    expect(isTrueTop(m, r, 18, 18)).toBe(false);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        if (!isTrueTop(m, r, x, y)) continue;
        const here = tiles[y * size + x];
        expect(here).toBeGreaterThanOrEqual(7);
        for (let dy = -3; dy <= 3; dy++)
          for (let dx = -3; dx <= 3; dx++) {
            const xx = x + dx,
              yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < size && yy < size)
              expect(tiles[yy * size + xx]).toBeLessThanOrEqual(here);
          }
      }
  });
});

describe('terraces relief straight from the tile levels', () => {
  // buildRelief skips the corner-slope pass for terraces (a ground edit's rebuild, #881); the
  // relief must still be exactly what the tile levels give, whatever is built on the map.
  it('every corner is its lowest touching tile and every centre its tile level', () => {
    for (const seed of SEEDS.slice(0, 4)) {
      const m = generateMap(seed, { w: 40, h: 36 });
      const levels = tileLevels(m),
        built = new Set<number>();
      for (let k = 0; k < m.w * m.h; k += 3) built.add(k);
      const r = buildRelief(m, new Set());
      expect(r.tiles).toEqual(levels);
      expect(buildRelief(m, built)).toEqual(r);
      const stride = m.w + 1;
      let bad = 0;
      for (let y = 0; y <= m.h; y++)
        for (let x = 0; x <= m.w; x++) {
          let low = 255;
          for (const [tx, ty] of [
            [x - 1, y - 1],
            [x, y - 1],
            [x - 1, y],
            [x, y],
          ])
            low = Math.min(
              low,
              tx < 0 || ty < 0 || tx >= m.w || ty >= m.h ? 0 : levels[ty * m.w + tx],
            );
          if (r.corners[y * stride + x] !== low) bad++;
        }
      for (let k = 0; k < m.w * m.h; k++)
        if (r.centres[k] !== Math.fround(levels[k] * DEFAULT_RELIEF.step)) bad++;
      expect(bad).toBe(0);
    }
  }, 20_000);
});
