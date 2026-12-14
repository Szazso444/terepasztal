import { Terrain } from '../world/tiles';
import { hash2 } from '../engine/rng';
import { levelTarget, tileLevels } from '../world/elevation';
import { bedFor, railLevel, type RailBed } from '../world/railProfile';
import type { LandscapeMap } from './landscapeModel';

export const RELIEF_STEP = 10;
/** Highest surface point in world pixels for any supported style (sixteen levels, with room). */
export const RELIEF_MAX = 200;
/** World pixels a vertical tile side spans: 2:1 iso at a 30° camera elevation. */
export const TILE_SIDE_PX = (32 * Math.SQRT2 * Math.sqrt(3)) / 2;
export interface ReliefStyle {
  /** World pixels per level. */
  step: number;
  /** Largest corner difference along a tile edge, in levels. 2 mixes one- and two-level rises. */
  maxRise: 1 | 2;
  /** Light each tile by its own slope, so elevated tiles read as tiles. */
  faces: boolean;
  /**
   * `corners` (default): each tile interpolates its four corner levels. `terraces`: each tile is
   * a flat plateau at its own level and level changes happen in a rounded bank at tile edges.
   */
  shape?: 'corners' | 'terraces';
  /** Terrace bank width in tiles, centred on the shared edge (default 0.5). */
  bank?: number;
  /**
   * Terraces: a cell with a tile at this level or higher runs its banks across the whole tile
   * instead of `bank`, so tall ground leans in broad slopes (shipped: 3). It reaches only a map
   * with a generated level plane (`TerrainRelief.softFrom`); the other maps keep their terraces.
   */
  softFrom?: number;
  /** A soft light along the top of a slope and a soft shadow at its foot. */
  rims?: boolean;
  /** Steep slopes show rock (default); false keeps them grassy and lets light alone shape them. */
  rockFaces?: boolean;
  /** Preview: every terrace bank is rock, as locked on 2026-09-27 before the stacked-bank rule. */
  everyBankRock?: boolean;
  /** Preview: raised ground casts a soft shadow onto lower ground away from the light. */
  shadows?: boolean;
  /** Grass on a slope takes a tone apart from grass on the flat (shipped: shaded). */
  bankGrass?: { tone: 'dry' | 'dark' | 'lush'; amount: number };
  /** Each level above ground paints this much lighter; ground level is unchanged (shipped 6%). */
  heightLight?: number;
  /** Snow patches on the snow line level of the tile's climate, full snow from the level above. */
  snow?: boolean;
  /** Mountain and rock ground between stones is the climate's own ground, not grass (shipped). */
  biomeTops?: boolean;
  /** Summit sprites recoloured toward the terrain's rock and snow, 0..1 (shipped: 1). */
  summitMatch?: number;
  /** Preview: summits rise this many levels as painted rock instead of illustrated sprites. */
  paintedPeaks?: number;
  /**
   * How strongly a slope's own light and shade show, against 1 as it was before #499 (shipped:
   * 1.25), so a face turned away from the upper-left light reads apart from one turned to it.
   */
  faceLight?: number;
  /** Lit faces lean warm and faces turned away lean cool by this much, 0..1 (shipped: 0.35). */
  faceTint?: number;
}
/**
 * The shipped style, approved 2026-09-27: terraces. Every hill tile is a level plateau at its own
 * level, a level is a quarter of a tile side, neighbouring tiles differ by up to `maxStep` levels,
 * and the change happens in a rounded bank about two thirds of a tile wide at the shared edge (the
 * author's pick of 2026-12-12, #499: the mountain is terraces too, no longer one soft slope). Banks show rock;
 * slope tops catch light and their feet sit in soft shadow. (Earlier: corner slopes, { step: 10,
 * maxRise: 1, faces: false }, then { step: side/4, maxRise: 2, faces: true }.)
 */
export const DEFAULT_RELIEF: ReliefStyle = {
  step: TILE_SIDE_PX / 4,
  maxRise: 1,
  faces: true,
  shape: 'terraces',
  bank: 0.68,
  rims: true,
  bankGrass: { tone: 'dark', amount: 1 },
  heightLight: 0.06,
  snow: true,
  biomeTops: true,
  summitMatch: 1,
  faceLight: 1.25,
  faceTint: 0.35,
};
export interface TerrainRelief {
  /** Shared lattice: corner (x,y) is at tile coordinate (x-.5,y-.5). */
  corners: Uint8Array;
  centres: Float32Array;
  style: ReliefStyle;
  /** Terraces only: the level of each tile. */
  tiles?: Uint8Array;
  /**
   * Terraces only: the level from which a cell's banks run the whole tile (`ReliefStyle.softFrom`),
   * set on a map with a generated level plane and absent on any other.
   */
  softFrom?: number;
  /** Terraces with painted peaks: summit tiles, each carrying a rock peak. */
  peaks?: ReadonlySet<number>;
  /** Terraces only: straight track tiles and the rail profile over them; each carries a bed. */
  rails?: ReadonlyMap<number, RailBed>;
  /** Highest surface point of this relief in world pixels; the painter searches below it. */
  top: number;
  /**
   * Terraces on a map with glaciers: how far each tile's ground stands above its level, in levels.
   * The moraine banks beside the ice (GLACIER_BANK). The rules read none of this: it is looks.
   */
  lift?: Float32Array;
  /**
   * With `lift`: which of NARROW a tile's shared edges take instead of the style's bank, in two
   * bits for its edge to x + 1 and two for its edge to y + 1 (0 the style's).
   */
  narrow?: Uint8Array;
}
/** How far a moraine bank stands above the ice (the Ice channel of the art demo). */
const GLACIER_BANK = 0.3;
/** Bank widths at a glacier: an ice step and an ice front, and the ice's edge against its bank. */
const NARROW = [0, 0.12, 0.24];
export type HillFamily = 'flat' | 'slope' | 'shoulder' | 'saddle' | 'ridge' | 'plateau' | 'peak';

/**
 * Discrete landform levels, not a blurred height field. No simulation planes are changed.
 * `built` tiles (track, stations, buildings) keep the hill's corner heights: rails and structures
 * sit on the hill instead of cutting it away. They only lose the small rounded crown, so a rail
 * bed follows the corners exactly.
 */
export function buildRelief(
  map: LandscapeMap,
  built: ReadonlySet<number>,
  style: ReliefStyle = DEFAULT_RELIEF,
  rails: ReadonlyMap<number, RailBed> = new Map(),
): TerrainRelief {
  const { w, h } = map,
    stride = w + 1,
    step = style.step;
  const corners = new Uint8Array(stride * (h + 1));
  // Terraces set every corner and centre from the tile levels themselves, so the corner-slope
  // pass below would be thrown away; skipping it is most of a rebuild's time after a ground edit.
  if (style.shape === 'terraces') return terraces(map, style, corners, rails);
  // A corner touching a non-hill tile stays at zero, so ordinary ground is always level.
  for (let y = 0; y <= h; y++)
    for (let x = 0; x <= w; x++) {
      let level = 4;
      for (let dy = -1; dy <= 0; dy++)
        for (let dx = -1; dx <= 0; dx++) {
          const tx = x + dx,
            ty = y + dy,
            k = ty * w + tx;
          if (tx < 0 || ty < 0 || tx >= w || ty >= h) {
            level = 0;
            continue;
          }
          level = Math.min(level, levelTarget(map, k));
        }
      // Broad saddles in mountain interiors avoid a uniform, featureless tabletop.
      if (level === 4) {
        const gx = Math.floor((x + map.originX) / 4),
          gy = Math.floor((y + map.originY) / 4);
        if (hash2(gx, gy, map.seed + 503) < 0.35) level = 3;
      }
      corners[y * stride + x] = level;
    }
  // Distance transform bounds neighbouring corner differences. With maxRise 2 each edge allows
  // one or two levels, seeded per edge, so gentle and steep slopes mix; passes repeat until stable.
  const rise = (x: number, y: number, vertical: number) =>
    style.maxRise === 1 || hash2(x + map.originX, y + map.originY, map.seed + 211 + vertical) < 0.5
      ? 1
      : 2;
  for (let changed = true; changed;) {
    changed = false;
    for (let y = 0; y <= h; y++)
      for (let x = 0; x <= w; x++) {
        const k = y * stride + x,
          v = Math.min(
            corners[k],
            x ? corners[k - 1] + rise(x - 1, y, 0) : 255,
            y ? corners[k - stride] + rise(x, y - 1, 1) : 255,
          );
        if (v !== corners[k]) {
          corners[k] = v;
          changed = true;
        }
      }
    for (let y = h; y >= 0; y--)
      for (let x = w; x >= 0; x--) {
        const k = y * stride + x,
          v = Math.min(
            corners[k],
            x < w ? corners[k + 1] + rise(x, y, 0) : 255,
            y < h ? corners[k + stride] + rise(x, y, 1) : 255,
          );
        if (v !== corners[k]) {
          corners[k] = v;
          changed = true;
        }
      }
  }
  const centres = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = y * w + x,
        t = map.terrain[k];
      if (!levelTarget(map, k)) continue;
      const c = y * stride + x,
        a = corners[c] * step,
        b = corners[c + 1] * step,
        d = corners[c + stride + 1] * step,
        e = corners[c + stride] * step;
      let z = (a + b + d + e) / 4;
      if (built.has(k)) {
        centres[k] = z;
        continue;
      }
      const wx = x + map.originX,
        wy = y + map.originY;
      // A few distinct summit caps; the remaining tiles become connecting landforms.
      const summit =
        t === Terrain.Mountain &&
        Math.min(a, b, d, e) >= 2 * step &&
        hash2(wx, wy, map.seed + 87) > 0.87;
      if (summit) z += 0.7 * step;
      else if (a === b && b === d && d === e && z === 0) z = 0.5 * step; // isolated low hill
      // Along the camera ray d(height)/d(x+y) stays below the 32px ground projection.
      // This prevents foldovers and allows one shared inverse projection in the painter.
      centres[k] = Math.max(Math.max(a, d) - 1.4 * step, Math.min(Math.min(a, d) + 1.4 * step, z));
    }
  let top = 0;
  for (const c of corners) top = Math.max(top, c);
  return { corners, centres, style, top: top * step + step };
}

/**
 * Terraces over the shared tile levels (world/elevation.ts), which the simulation also reads.
 * Corners take the lowest touching tile, so rules that read corners stay conservative.
 */
function terraces(
  map: LandscapeMap,
  style: ReliefStyle,
  corners: Uint8Array,
  rails: ReadonlyMap<number, RailBed>,
): TerrainRelief {
  const { w, h } = map,
    tiles = tileLevels(map);
  const stride = w + 1,
    centres = new Float32Array(w * h);
  let top = 0;
  for (let y = 0; y <= h; y++)
    for (let x = 0; x <= w; x++) {
      let level = 255;
      for (let dy = -1; dy <= 0; dy++)
        for (let dx = -1; dx <= 0; dx++) {
          const tx = x + dx,
            ty = y + dy;
          level = tx < 0 || ty < 0 || tx >= w || ty >= h ? 0 : Math.min(level, tiles[ty * w + tx]);
        }
      corners[y * stride + x] = level;
    }
  for (let k = 0; k < w * h; k++) {
    centres[k] = tiles[k] * style.step;
    top = Math.max(top, centres[k]);
  }
  // Bridges carry their rail over the ground, which keeps its own shape.
  const beds = new Map<number, RailBed>();
  for (const [k, bed] of rails) if (!bed.bridge) beds.set(k, bed);
  const peaks = style.paintedPeaks ? summitTiles(map, corners) : undefined;
  if (peaks?.size) top += style.paintedPeaks! * style.step * PEAK_RIDGE;
  const softFrom = map.generatedLevel ? style.softFrom : undefined;
  const banks = glacierBanks(map, tiles);
  if (banks) top += GLACIER_BANK * style.step;
  return { corners, centres, style, tiles, softFrom, rails: beds, peaks, top: top + 1, ...banks };
}

/**
 * The relief of the map's glaciers (the Ice channel): the land beside the ice stands GLACIER_BANK
 * above it, and where the ice drops a level, or ends over its melt, it does so in one clean step.
 * Undefined on a map with no ice.
 */
function glacierBanks(map: LandscapeMap, tiles: Uint8Array) {
  const { w, h, terrain } = map;
  if (!terrain.includes(Terrain.Ice)) return undefined;
  const lift = new Float32Array(w * h);
  const narrow = new Uint8Array(w * h);
  const land = (i: number) => terrain[i] !== Terrain.Ice && terrain[i] !== Terrain.Water;
  /** The width's index for the edge between tiles a and b; 0 where neither is ice. */
  const width = (a: number, b: number) => {
    const ice = terrain[a] === Terrain.Ice || terrain[b] === Terrain.Ice;
    if (!ice) return 0;
    return land(a) || land(b) ? 2 : tiles[a] !== tiles[b] ? 1 : 0;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (x + 1 < w) narrow[k] |= width(k, k + 1);
      if (y + 1 < h) narrow[k] |= width(k, k + w) << 2;
      if (terrain[k] !== Terrain.Ice) continue;
      for (const n of [k - 1, k + 1, k - w, k + w])
        if (n >= 0 && n < w * h && land(n)) lift[n] = GLACIER_BANK;
    }
  return { lift, narrow };
}

/**
 * Local summits, as the illustrated summit sprites choose them: mountain tiles whose corners all
 * stand at least a level up, highest ranked among the mountain tiles within two steps.
 */
export function summitTiles(map: LandscapeMap, corners: Uint8Array) {
  const { w, h } = map,
    rank = (x: number, y: number) => hash2(x + map.originX, y + map.originY, map.seed + 601),
    out = new Set<number>();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (map.terrain[y * w + x] !== Terrain.Mountain) continue;
      const k = y * (w + 1) + x;
      if (Math.min(corners[k], corners[k + 1], corners[k + w + 1], corners[k + w + 2]) < 1)
        continue;
      const r = rank(x, y);
      let top = true;
      for (let dy = -2; dy <= 2 && top; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx,
            yy = y + dy;
          if (
            xx < 0 ||
            yy < 0 ||
            xx >= w ||
            yy >= h ||
            map.terrain[yy * w + xx] !== Terrain.Mountain
          )
            continue;
          if (rank(xx, yy) > r) {
            top = false;
            break;
          }
        }
      if (top) out.add(y * w + x);
    }
  return out;
}

/** Ridge modulation peaks reach at most this share above their nominal height. */
const PEAK_RIDGE = 1.35;
/** A painted peak: a ridged rock cone one tile across rising from its summit tile. */
function peakRise(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const tx = Math.round(x),
    ty = Math.round(y),
    rise = relief.style.paintedPeaks! * relief.style.step;
  let best = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const px = tx + dx,
        py = ty + dy,
        k = py * map.w + px;
      if (!relief.peaks!.has(k)) continue;
      const d = Math.hypot(x - px, y - py) / 1.05;
      if (d >= 1) continue;
      const a = Math.atan2(y - py, x - px),
        ridge =
          1 + (0.22 * Math.cos(5 * a + k) + 0.1 * Math.cos(9 * a + 2 * k)) * Math.min(1, d * 3);
      best = Math.max(best, rise * (1 - d) ** 1.5 * ridge);
    }
  return best;
}

export function reliefCorners(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const stride = map.w + 1,
    k = y * stride + x,
    c = relief.corners;
  return [c[k], c[k + 1], c[k + stride + 1], c[k + stride]].map((v) => v * relief.style.step);
}

/** Bilinear shared edges with a small rounded crown; no visible triangle-fan geometry. */
export function reliefHeight(
  map: LandscapeMap,
  relief: TerrainRelief,
  x: number,
  y: number,
): number {
  if (x < -0.5 || y < -0.5 || x >= map.w - 0.5 || y >= map.h - 0.5) return 0;
  if (relief.tiles) return terraceHeight(map, relief, x, y);
  const tx = Math.floor(x + 0.5),
    ty = Math.floor(y + 0.5),
    u = x - tx + 0.5,
    v = y - ty + 0.5;
  const stride = map.w + 1,
    k = ty * stride + tx,
    c = relief.corners;
  const step = relief.style.step,
    a = c[k] * step,
    b = c[k + 1] * step,
    d = c[k + stride + 1] * step,
    e = c[k + stride] * step,
    z = relief.centres[ty * map.w + tx];
  const base = a + (b - a) * u + (e - a) * v + (a - b - e + d) * u * v;
  const limit = (a === b && b === d && d === e ? 0.5 : 0.2) * step;
  const crown = Math.max(-limit, Math.min(limit, z - (a + b + d + e) / 4));
  // A rounded interior crown vanishes along every shared edge; no triangular fans.
  return base + crown * 16 * u * (1 - u) * v * (1 - v);
}

function levelOf(tiles: Uint8Array, w: number, h: number, tx: number, ty: number) {
  return tx < 0 || ty < 0 || tx >= w || ty >= h ? 0 : tiles[ty * w + tx];
}
/** The bank width of a soft cell: the whole tile. */
const SOFT_BANK = 1;
const smoothstep = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** The bank width across a cell at a glacier: the narrower of its two edges along `shift`, or 0. */
function glacierBank(edges: Uint8Array, p: number, q: number, shift: number) {
  const m = (edges[p] >> shift) & 3;
  const n = (edges[q] >> shift) & 3;
  const narrow = !m ? n : !n ? m : Math.min(m, n);
  return narrow ? NARROW[narrow] : 0;
}
/**
 * Flat at each tile's level; between tile centres, a rounded bank only near the shared edge. With
 * soft banks (`TerrainRelief.softFrom`) a cell with a tile at that level or higher ramps across
 * the whole tile. An edge is soft when a cell beside it is, so cells meet exactly along it. A
 * glacier's edges (`TerrainRelief.narrow`) keep their own clean width over either.
 */
function terraceHeight(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  // The painter calls this dozens of times per pixel, so it allocates nothing.
  const tiles = relief.tiles!,
    w = map.w,
    h = map.h,
    bank = relief.style.bank ?? 0.5,
    fx = Math.floor(x),
    fy = Math.floor(y),
    inside = fx >= 0 && fy >= 0 && fx + 1 < w && fy + 1 < h,
    k = fy * w + fx,
    lift = inside ? relief.lift : undefined,
    a = (inside ? tiles[k] : levelOf(tiles, w, h, fx, fy)) + (lift ? lift[k] : 0),
    b = (inside ? tiles[k + 1] : levelOf(tiles, w, h, fx + 1, fy)) + (lift ? lift[k + 1] : 0),
    c = (inside ? tiles[k + w] : levelOf(tiles, w, h, fx, fy + 1)) + (lift ? lift[k + w] : 0),
    d =
      (inside ? tiles[k + w + 1] : levelOf(tiles, w, h, fx + 1, fy + 1)) +
      (lift ? lift[k + w + 1] : 0),
    edges = lift ? relief.narrow! : undefined,
    // the levels the cell's softness is read from, without the glacier banks' lift
    la = inside ? tiles[k] : levelOf(tiles, w, h, fx, fy),
    lb = inside ? tiles[k + 1] : levelOf(tiles, w, h, fx + 1, fy),
    lc = inside ? tiles[k + w] : levelOf(tiles, w, h, fx, fy + 1),
    ld = inside ? tiles[k + w + 1] : levelOf(tiles, w, h, fx + 1, fy + 1),
    soft = relief.softFrom;
  // Bank widths at the cell's left, right, top and bottom edges.
  let left = bank,
    right = bank,
    top = bank,
    bottom = bank;
  if (soft !== undefined) {
    if (Math.max(la, lb, lc, ld) >= soft) left = right = top = bottom = SOFT_BANK;
    else {
      // A hard cell takes the width of a soft cell's bank along the edge they share.
      if (Math.max(levelOf(tiles, w, h, fx - 1, fy), levelOf(tiles, w, h, fx - 1, fy + 1)) >= soft)
        left = SOFT_BANK;
      if (Math.max(levelOf(tiles, w, h, fx + 2, fy), levelOf(tiles, w, h, fx + 2, fy + 1)) >= soft)
        right = SOFT_BANK;
      if (Math.max(levelOf(tiles, w, h, fx, fy - 1), levelOf(tiles, w, h, fx + 1, fy - 1)) >= soft)
        top = SOFT_BANK;
      if (Math.max(levelOf(tiles, w, h, fx, fy + 2), levelOf(tiles, w, h, fx + 1, fy + 2)) >= soft)
        bottom = SOFT_BANK;
    }
  }
  if (edges) {
    const across = glacierBank(edges, k, k + w, 0),
      along = glacierBank(edges, k, k + 1, 2);
    if (across) top = bottom = across;
    if (along) left = right = along;
  }
  const u = x - fx,
    v = y - fy,
    // The bank that crosses the cell in x changes width from the top edge to the bottom edge, the
    // one that crosses it in y from the left edge to the right edge.
    su = smoothstep((u - 0.5) / (top + (bottom - top) * v) + 0.5),
    sv = smoothstep((v - 0.5) / (left + (right - left) * u) + 0.5),
    step = relief.style.step,
    terrace =
      step * ((a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv) +
      (relief.peaks?.size ? peakRise(map, relief, x, y) : 0);
  // A straight rail rides its own bed, following the line's rail profile (world/railProfile.ts)
  // so neighbouring track tiles meet exactly. Outside the bed the hill keeps its terrace shape.
  const rails = relief.rails;
  if (!rails?.size) return terrace;
  const tx = Math.round(x),
    ty = Math.round(y),
    tileRail = rails.get(ty * w + tx);
  if (!tileRail) return terrace;
  const rail = bedFor(tileRail, x, y);
  const [along, across] = rail.axis === 'x' ? [x, y - ty] : [y, x - tx],
    bed = step * railLevel(rail, along),
    weight = 1 - smoothstep((Math.abs(across) - 0.28) / 0.16);
  return terrace + (bed - terrace) * weight;
}

/** Inverse of tile projection onto this surface, shared by picking and visual QA. */
export function reliefTileAtWorld(
  map: LandscapeMap,
  relief: TerrainRelief,
  wx: number,
  wy: number,
) {
  const bx = wx / 64 + wy / 32,
    by = wy / 32 - wx / 64,
    z = surfaceAlongRay(map, relief, bx, by, 16);
  return { x: Math.round(bx + z / 32) || 0, y: Math.round(by + z / 32) || 0 };
}

/**
 * Height where the camera ray through ground point (bx, by) meets the surface. Along that ray a
 * higher point is nearer the camera, so the visible hit is the highest one. Surfaces that stay
 * below the ray's own rise take a plain bisection; steeper styles scan down from the top first.
 */
export function surfaceAlongRay(
  map: LandscapeMap,
  relief: TerrainRelief,
  bx: number,
  by: number,
  iterations: number,
) {
  const caps = relief.tiles && !relief.peaks?.size ? terraceCaps(map, relief) : null,
    w = map.w;
  const above = (z: number) => {
    const x = bx + z / 32,
      y = by + z / 32;
    // Below its cell's highest point the surface cannot rise above z; skip the exact height.
    if (caps && x >= 0 && y >= 0 && x < w - 1 && y < map.h - 1)
      if (caps[Math.floor(y) * w + Math.floor(x)] <= z) return false;
    return reliefHeight(map, relief, x, y) > z;
  };
  const ceiling = Math.min(RELIEF_MAX, relief.top);
  let lo = 0,
    hi = ceiling;
  if (relief.style.maxRise > 1 || relief.style.step > RELIEF_STEP || relief.tiles) {
    let z = ceiling - 3;
    while (z > 0 && !above(z)) z -= 3;
    if (z <= 0) return 0;
    lo = z;
    hi = Math.min(ceiling, z + 3);
  }
  for (let n = 0; n < iterations; n++) {
    const z = (lo + hi) / 2;
    if (above(z)) lo = z;
    else hi = z;
  }
  return (lo + hi) / 2;
}

const capCache = new WeakMap<TerrainRelief, Float32Array>();
/**
 * Terraces: for each cell between tile centres (fx, fy)..(fx+1, fy+1), a height the surface never
 * exceeds there: the highest of its four tiles and of any rail bed riding them, plus a margin that
 * covers rounding. Built once per relief.
 */
function terraceCaps(map: LandscapeMap, relief: TerrainRelief) {
  let caps = capCache.get(relief);
  if (caps) return caps;
  const { w, h } = map,
    tiles = relief.tiles!,
    step = relief.style.step,
    top = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) top[k] = tiles[k] + (relief.lift?.[k] ?? 0);
  for (const [k, bed] of relief.rails ?? [])
    for (const b of bed.cross ? [bed, bed.cross] : [bed])
      for (const s of b.spans) top[k] = Math.max(top[k], s.a, s.b);
  caps = new Float32Array(w * h);
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const k = y * w + x;
      caps[k] = Math.max(top[k], top[k + 1], top[k + w], top[k + w + 1]) * step + 1e-3;
    }
  capCache.set(relief, caps);
  return caps;
}

/**
 * A height (world px) the surface never exceeds anywhere in the box from (x0, y0) to (x1, y1):
 * for terraces the highest cap (terraceCaps) of the cells it touches; otherwise (corner slopes,
 * painted peaks), or where it reaches the map's edge cells, the relief's own top.
 */
export function reliefTop(
  map: LandscapeMap,
  relief: TerrainRelief,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  const fx0 = Math.floor(x0),
    fy0 = Math.floor(y0),
    fx1 = Math.floor(x1),
    fy1 = Math.floor(y1);
  if (
    !relief.tiles ||
    relief.peaks?.size ||
    fx0 < 0 ||
    fy0 < 0 ||
    fx1 >= map.w - 1 ||
    fy1 >= map.h - 1
  )
    return relief.top;
  const caps = terraceCaps(map, relief);
  let top = 0;
  for (let fy = fy0; fy <= fy1; fy++)
    for (let fx = fx0; fx <= fx1; fx++) top = Math.max(top, caps[fy * map.w + fx]);
  return top;
}

/**
 * The factor ground at `level` paints lighter than ground level by: `heightLight` per level up to
 * level 4, and 0.15 of that per level above, so tall mountains brighten gently instead of washing
 * out.
 */
export function heightFactor(level: number, heightLight: number): number {
  return 1 + heightLight * (level <= 4 ? level : 4 + (level - 4) * 0.15);
}

/** Up to this shade snow takes the light as it comes; above it the light is rolled off. */
const SNOW_KNEE = 0.95;
/** The most light snow ever takes, which leaves its red and green just under white. */
const SNOW_MOST = 1.08;
/**
 * The light on snow under slope shade `shade`. Snow is near white, so ground light would clip it
 * flat on every slope that faces the sun. It takes no height light, shaded slopes keep their shade
 * and lit ones roll off below SNOW_MOST, so the form of a mountain stays under the snow.
 */
export function snowLight(shade: number): number {
  if (shade <= SNOW_KNEE) return shade;
  const room = SNOW_MOST - SNOW_KNEE;
  return SNOW_KNEE + room * (1 - Math.exp((SNOW_KNEE - shade) / room));
}

/** What snow in full shade keeps of its red, green and blue: shade on snow reads cool. */
const SNOW_SHADE = [0.84, 0.93, 1];
/** How much of the season's tint snow takes: it stays snow, not the colour of autumn grass. */
const SNOW_SEASON = 0.25;

/**
 * The light on colour channel `c` (0 red, 1 green, 2 blue) of snow under slope shade `shade`:
 * snowLight, cooled in deep shade. The painted ground and the peak pictures both light their snow
 * by it, so a cap on a top reads as the snow round it.
 */
export function snowChannelLight(shade: number, c: number): number {
  return snowLight(shade) * (1 + (SNOW_SHADE[c] - 1) * smoothstep((1 - shade) / 0.35));
}

/**
 * What snow makes of the season's tint on one channel, `season` 0 to 1 (the tint channel over 255):
 * the share of the tint's pull that SNOW_SEASON allows. Ground and peak pictures use it alike.
 */
export function snowTint(season: number): number {
  return 1 + (season - 1) * SNOW_SEASON;
}

/** A true top, which carries a peak picture, stands at this level or higher... */
export const TOP_LEVEL = 7;
/** ...and has no higher tile within this many tiles along either axis. */
export const TOP_REACH = 3;
/** Is tile (x, y) a true top: at level TOP_LEVEL or more, with no higher tile within TOP_REACH? */
export function isTrueTop(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const tiles = relief.tiles;
  if (!tiles) return true;
  const here = tiles[y * map.w + x];
  if (here < TOP_LEVEL) return false;
  for (let dy = -TOP_REACH; dy <= TOP_REACH; dy++)
    for (let dx = -TOP_REACH; dx <= TOP_REACH; dx++)
      if (levelOf(tiles, map.w, map.h, x + dx, y + dy) > here) return false;
  return true;
}

/** Corner levels of tile (x, y), lowest and highest. */
function levelSpan(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const stride = map.w + 1,
    k = y * stride + x,
    c = relief.corners,
    levels = [c[k], c[k + 1], c[k + stride + 1], c[k + stride]];
  return Math.max(...levels) - Math.min(...levels);
}
/**
 * Can this ground carry it? `straight` (a straight axis-aligned rail) climbs at most one level
 * across the tile; `level` (curves, switches, crossings, stations, buildings) needs a tile whose
 * corners are all at the same height, at whatever height the hill is.
 */
export function groundAllows(
  map: LandscapeMap,
  relief: TerrainRelief,
  x: number,
  y: number,
  need: 'straight' | 'level',
) {
  if (x < 0 || y < 0 || x >= map.w || y >= map.h) return false;
  if (relief.tiles) {
    // Terraces: a straight rail always fits a tile on its own; a link across a step above one
    // level is an edge between two tiles, which the builder refuses. Level pieces and structures
    // need a tile no bank reaches into: all four neighbours at its own level.
    if (need === 'straight') return true;
    const here = relief.tiles[y * map.w + x];
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx,
        ny = y + dy;
      const there =
        nx < 0 || ny < 0 || nx >= map.w || ny >= map.h ? 0 : relief.tiles[ny * map.w + nx];
      if (there !== here) return false;
    }
    return true;
  }
  return levelSpan(map, relief, x, y) <= (need === 'straight' ? 1 : 0);
}
/**
 * Height and slope of the surface at (x, y): `z` in world pixels, `gx`/`gy` in world pixels per
 * tile along +x and +y. Sprites standing on it are sheared by the slope.
 */
export function surfaceSlope(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const d = 0.2;
  return {
    z: reliefHeight(map, relief, x, y),
    gx: (reliefHeight(map, relief, x + d, y) - reliefHeight(map, relief, x - d, y)) / (2 * d),
    gy: (reliefHeight(map, relief, x, y + d) - reliefHeight(map, relief, x, y - d)) / (2 * d),
  };
}

export function hillFamily(
  map: LandscapeMap,
  relief: TerrainRelief,
  x: number,
  y: number,
): HillFamily {
  const [a, b, c, d] = reliefCorners(map, relief, x, y),
    z = relief.centres[y * map.w + x];
  const lo = Math.min(a, b, c, d),
    hi = Math.max(a, b, c, d);
  // Corner averages of irrational level heights round; a crown is a real rise above that.
  if (z > hi + 1e-6) return hi >= 2 * relief.style.step ? 'peak' : 'shoulder';
  if (lo === hi) return hi ? 'plateau' : 'flat';
  if (a === c && b === d && a !== b) return a > b ? 'ridge' : 'saddle';
  if ([a, b, c, d].filter((v) => v === hi).length === 1) return 'shoulder';
  if ([a, b, c, d].filter((v) => v === lo).length === 1) return 'saddle';
  return 'slope';
}
