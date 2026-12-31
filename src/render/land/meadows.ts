/**
 * The plan of the grassland, that its ground (plains.ts), its things (places/plains.ts) and its life
 * (meadowLife.ts) all read: where a flower meadow lies and in which colour, where an old parcel with
 * its hedges, where the tall grass, and where animals have trodden a path. All of it is a function of
 * the world's seed and position and costs a few hashes; only where dry country is near does the land
 * itself have a say (`onLand`): no field, pen or herd lies on the strip where the grass dries out.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';

/** What is in flower on a meadow: one kind to a meadow. */
export const BLOOMS = ['buttercup', 'oxeye', 'sage', 'poppy', 'cornflower'] as const;

/** What an old parcel is used for. */
export type Use = 'hay' | 'pasture' | 'flowers' | 'range';
export interface Parcel {
  /** its first tile and the one past its last, in world tiles */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  use: Use;
  /** its own number, for what is decided once for all of it */
  own: number;
  /** what flowers on it (`BLOOMS`) */
  bloom: number;
  /** its rows run along x */
  along: boolean;
}

/** One square of this many tiles holds one parcel or none. */
const PARCELS = 19,
  PARCEL_SHARE = 0.78;
/** What is known by square, of one world at a time. */
class Known<T> {
  private seed = NaN;
  private readonly map = new Map<number, T>();
  clear() {
    this.map.clear();
  }
  of(seed: number, x: number, y: number, make: () => T): T {
    if (seed !== this.seed) {
      this.map.clear();
      this.seed = seed;
    }
    const key = tileKey(x, y);
    let v = this.map.get(key);
    if (v === undefined) this.map.set(key, (v = make()));
    return v;
  }
}
/** What a plan needs to know of the land. */
type Ground = Pick<
  LandscapeMap,
  'seed' | 'w' | 'h' | 'originX' | 'originY' | 'terrain' | 'biome' | 'climate'
>;
let ground: Ground | null = null,
  climates: Uint8Array | null = null;
/**
 * The plan is that of this map from here on. All that read the plan for a map say so first: it costs
 * a look at two numbers while the map is the same.
 */
export function onLand(map: Ground) {
  const own = map.climate ?? map.biome;
  if (own === climates && ground?.w === map.w && ground.seed === map.seed) return;
  climates = own;
  ground = map;
  for (const known of [parcels, firsts, moved, held, lanes, trailsBy]) known.clear();
  far = null;
  ranges.clear();
  last.seed = asked.seed = bloomed.seed = NaN;
}
/** Tiles from the desert over which the grass dries out, and how much farther a field keeps. */
export const DRY_BELT = 4,
  DRY_CLEAR = DRY_BELT + 1;
/** Whether world tile (x, y) is dry country; what lies past the map's edge is not known to be. */
function parched(x: number, y: number) {
  if (!ground) return false;
  const tx = x - ground.originX,
    ty = y - ground.originY;
  if (tx < 0 || ty < 0 || tx >= ground.w || ty >= ground.h) return false;
  const i = ty * ground.w + tx,
    t = ground.terrain[i],
    c = climateAtIndex(ground, i);
  return t !== Terrain.Water && (c === Biome.Desert || c === Biome.Mesa);
}
/** Tiles from each tile of the map to dry country, up to `FAR`. */
let far: Float32Array | null = null;
const FAR = 12;
function measured({ w, h, originX, originY }: Ground) {
  const out = new Float32Array(w * h),
    step = (i: number, j: number, d: number) => {
      if (out[j] + d < out[i]) out[i] = out[j] + d;
    };
  for (let i = 0; i < w * h; i++)
    out[i] = parched((i % w) + originX, Math.floor(i / w) + originY) ? 0 : FAR;
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      if (x) step(i, i - 1, 1);
      if (y) step(i, i - w, 1);
      if (x && y) step(i, i - w - 1, 1.41);
      if (y && x < w - 1) step(i, i - w + 1, 1.41);
    }
  for (let y = h - 1, i = w * h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--, i--) {
      if (x < w - 1) step(i, i + 1, 1);
      if (y < h - 1) step(i, i + w, 1);
      if (y < h - 1 && x < w - 1) step(i, i + w + 1, 1.41);
      if (y < h - 1 && x) step(i, i + w - 1, 1.41);
    }
  return out;
}
/** Tiles from world point (wx, wy) to dry country, 12 where it is far or not known. */
export function dryFar(seed: number, wx: number, wy: number) {
  if (ground?.seed !== seed) return FAR;
  far ??= measured(ground);
  const { w, h } = ground,
    x = Math.max(0, Math.min(w - 1.001, wx - ground.originX)),
    y = Math.max(0, Math.min(h - 1.001, wy - ground.originY)),
    i = Math.floor(y) * w + Math.floor(x),
    u = x % 1,
    v = y % 1;
  return (
    (far[i] * (1 - u) + far[i + 1] * u) * (1 - v) + (far[i + w] * (1 - u) + far[i + w + 1] * u) * v
  );
}
/** Whether world tile (x, y) is known to be no open grass. */
function taken(x: number, y: number) {
  if (!ground) return false;
  const tx = x - ground.originX,
    ty = y - ground.originY;
  if (tx < 0 || ty < 0 || tx >= ground.w || ty >= ground.h) return false;
  return ground.terrain[ty * ground.w + tx] !== Terrain.Grass;
}
/** Where a field lies: its first tile and its size. */
interface Site {
  x0: number;
  y0: number;
  w: number;
  h: number;
}
/** The least tiles across a field that had to move, and what it takes where there is room. */
const LEAST = 6,
  AMPLE = 8;
/** Tiles past its own square that a field may go where its square has no room, and what it keeps from another. */
const ASTRAY = 12,
  APART = 2;
/** Whether dry country lies nearer than a field may be to one of its tiles. */
function dryNear({ x0, y0, w, h }: Site) {
  for (let y = y0 - DRY_CLEAR; y < y0 + h + DRY_CLEAR; y++)
    for (let x = x0 - DRY_CLEAR; x < x0 + w + DRY_CLEAR; x++)
      if (parched(x, y)) {
        const dx = Math.max(x0 - x, 0, x - x0 - w + 1),
          dy = Math.max(y0 - y, 0, y - y0 - h + 1);
        if (dx * dx + dy * dy < DRY_CLEAR ** 2) return true;
      }
  return false;
}
/**
 * The best place for a field that cannot lie at `was`, within the `side` tiles from (sx, sy): open
 * meadow with nothing else a tile round it, as large as can be and near its first one; null where
 * there is none large enough. It grows to `ample` tiles across and keeps clear of `others`.
 */
function roomFor(
  sx: number,
  sy: number,
  side: number,
  was: Site,
  ample: number,
  others: readonly Site[],
) {
  const R = DRY_CLEAR,
    // the tiles it cannot have
    shut = new Uint8Array(side * side),
    bar = (x: number, y: number, r: number, round = false) => {
      for (let v = Math.max(0, y - r); v <= Math.min(side - 1, y + r); v++)
        for (let u = Math.max(0, x - r); u <= Math.min(side - 1, x + r); u++)
          if (!round || (u - x) ** 2 + (v - y) ** 2 < r * r) shut[v * side + u] = 1;
    };
  for (let y = -R; y < side + R; y++)
    for (let x = -R; x < side + R; x++) {
      if (parched(sx + x, sy + y)) bar(x, y, R, true);
      else if (taken(sx + x, sy + y)) bar(x, y, 1);
    }
  for (const o of others)
    for (let y = o.y0; y < o.y0 + o.h; y++)
      for (let x = o.x0; x < o.x0 + o.w; x++) bar(x - sx, y - sy, APART);
  // how many tiles before each are shut
  const sum = new Int32Array((side + 1) ** 2);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const k = (y + 1) * (side + 1) + x + 1;
      sum[k] = sum[k - 1] + sum[k - side - 1] - sum[k - side - 2] + shut[y * side + x];
    }
  let best: Site | null = null,
    most = -Infinity;
  for (let h = Math.max(was.h, ample); h >= LEAST; h--)
    for (let w = Math.max(was.w, ample); w >= LEAST; w--)
      for (let v = 1; v + h < side; v++)
        for (let u = 1; u + w < side; u++) {
          const top = v * (side + 1) + u,
            low = top + h * (side + 1);
          if (sum[low + w] - sum[top + w] - sum[low] + sum[top]) continue;
          const worth = w * h * 1.4 - Math.hypot(sx + u - was.x0, sy + v - was.y0) * 2;
          if (worth <= most) continue;
          most = worth;
          best = { x0: sx + u, y0: sy + v, w, h };
        }
  return best;
}
/** One number for a world tile. */
export const tileKey = (x: number, y: number) => (y + 32768) * 65536 + x + 32768;
const parcels = new Known<Parcel | null>(),
  firsts = new Known<Settled>(),
  moved = new Known<Parcel | null>(),
  held = new Known<readonly Parcel[]>();
/** What square (cx, cy) of `PARCELS` tiles has of its own: a parcel, or one that finds no room in it. */
interface Settled {
  p: Parcel | null;
  /** where it would have lain, had the square room for it */
  out: Site | null;
}
const rollAt = (seed: number, cx: number, cy: number) => (k: number) =>
  hash2(cx * 5 + k, cy * 5 - k, seed + 5201 + k);
const firstIn = (seed: number, cx: number, cy: number) =>
  firsts.of(seed, cx, cy, () => {
    const roll = rollAt(seed, cx, cy);
    if (roll(0) >= PARCEL_SHARE) return { p: null, out: null };
    const w = 6 + Math.floor(roll(1) * 4),
      h = 5 + Math.floor(roll(2) * 4),
      was = {
        x0: cx * PARCELS + 1 + Math.floor(roll(3) * (PARCELS - w - 2)),
        y0: cy * PARCELS + 1 + Math.floor(roll(4) * (PARCELS - h - 2)),
        ...{ w, h },
      };
    if (ground?.seed !== seed || !dryNear(was))
      return { p: parcelOf(seed, cx, cy, was), out: null };
    const at = roomFor(cx * PARCELS, cy * PARCELS, PARCELS, was, LEAST, []);
    return at ? { p: parcelOf(seed, cx, cy, at), out: null } : { p: null, out: was };
  });
function parcelOf(seed: number, cx: number, cy: number, { x0, y0, w, h }: Site): Parcel {
  const roll = rollAt(seed, cx, cy),
    r = roll(5);
  return {
    ...{ x0, y0, x1: x0 + w, y1: y0 + h },
    use: r < 0.36 ? 'hay' : r < 0.8 ? 'pasture' : 'flowers',
    own: Math.floor(roll(6) * 1e6),
    bloom: Math.floor(roll(7) * BLOOMS.length),
    along: roll(8) < 0.5,
  };
}
const siteOf = (p: Parcel): Site => ({ x0: p.x0, y0: p.y0, w: p.x1 - p.x0, h: p.y1 - p.y0 });
/** Every square within `r` of (cx, cy), without it. */
function* about(cx: number, cy: number, r: number) {
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) if (x !== cx || y !== cy) yield [x, y] as const;
}
/** Where the parcel of a square without room for it goes: over the square's edge, clear of the settled ones. */
const movedIn = (seed: number, cx: number, cy: number) =>
  moved.of(seed, cx, cy, () => {
    const { out } = firstIn(seed, cx, cy);
    if (!out) return null;
    const others = [...about(cx, cy, 1)].flatMap(([x, y]) => {
        const { p } = firstIn(seed, x, y);
        return p ? [siteOf(p)] : [];
      }),
      at = roomFor(
        ...([cx * PARCELS - ASTRAY, cy * PARCELS - ASTRAY, PARCELS + 2 * ASTRAY] as const),
        ...([out, AMPLE, others] as const),
      );
    return at && parcelOf(seed, cx, cy, at);
  });
/** The parcel that belongs to square (cx, cy) of `PARCELS` tiles, wherever it lies, or null. */
export const parcelIn = (seed: number, cx: number, cy: number) =>
  parcels.of(seed, cx, cy, () => {
    const { p, out } = firstIn(seed, cx, cy);
    if (!out) return p;
    const at = movedIn(seed, cx, cy);
    if (!at) return null;
    // of two that would go to one place the one of the square before has it
    for (const [x, y] of about(cx, cy, 2)) {
      if (y > cy || (y === cy && x > cx)) continue;
      const q = movedIn(seed, x, y);
      if (q && Math.max(q.x0 - at.x1, at.x0 - q.x1, q.y0 - at.y1, at.y0 - q.y1) < APART)
        return null;
    }
    return at;
  });
/** The parcels that lie in a square or within `APART` tiles of it: its own, and one gone astray. */
const heldBy = (seed: number, cx: number, cy: number) =>
  held.of(seed, cx, cy, () => {
    const own = parcelIn(seed, cx, cy),
      out = own ? [own] : [];
    if (ground?.seed !== seed) return out;
    for (const [x, y] of about(cx, cy, 1)) {
      if (!firstIn(seed, x, y).out) continue;
      const q = parcelIn(seed, x, y);
      if (
        q &&
        q.x1 + APART > cx * PARCELS &&
        q.x0 - APART < (cx + 1) * PARCELS &&
        q.y1 + APART > cy * PARCELS &&
        q.y0 - APART < (cy + 1) * PARCELS
      )
        out.push(q);
    }
    return out;
  });
/** The square last asked for, and its parcels: the next point asked about is nearly always in it. */
const last = { seed: NaN, cx: 0, cy: 0, of: [] as readonly Parcel[] };
/** The parcel world point (wx, wy) lies in, or within `margin` tiles of, or null. */
export function parcelAt(seed: number, wx: number, wy: number, margin = 0): Parcel | null {
  // a parcel keeps a tile off the edge of its square, so what its square holds is all it can be in
  const cx = Math.floor((wx + 0.5) / PARCELS),
    cy = Math.floor((wy + 0.5) / PARCELS);
  if (cx !== last.cx || cy !== last.cy || seed !== last.seed) {
    last.of = heldBy(seed, cx, cy);
    last.seed = seed;
    last.cx = cx;
    last.cy = cy;
  }
  for (const p of last.of) if (edgeOf(p, wx, wy) > -margin) return p;
  return null;
}
/** How far world point (wx, wy) is inside parcel `p`, tiles; below 0 outside. */
export const edgeOf = (p: Parcel, wx: number, wy: number) =>
  Math.min(wx - p.x0 + 0.5, p.x1 - 0.5 - wx, wy - p.y0 + 0.5, p.y1 - 0.5 - wy);
/** Open grazing: one square of this many tiles has a small herd on its plain, or none. */
const RANGES = 17,
  RANGE_SHARE = 0.55;
const ranges = new Known<Parcel | null>();
/** Where a herd grazes with no hedge about it, as a parcel that no one bounds, or null. */
export const rangeIn = (seed: number, cx: number, cy: number) =>
  ranges.of(seed, cx, cy, () => {
    const roll = (k: number) => hash2(cx * 11 + k, cy * 11 - k, seed + 5499 + k);
    if (roll(0) >= RANGE_SHARE) return null;
    const x0 = cx * RANGES + 1 + Math.floor(roll(1) * (RANGES - 9)),
      y0 = cy * RANGES + 1 + Math.floor(roll(2) * (RANGES - 9)),
      p: Parcel = {
        ...{ x0, y0, x1: x0 + 7, y1: y0 + 7, use: 'range', bloom: 0, along: true },
        own: Math.floor(roll(3) * 1e6),
      };
    // not where the grass dries out
    for (let v = y0 - DRY_CLEAR; v < y0 + 7 + DRY_CLEAR; v++)
      for (let u = x0 - DRY_CLEAR; u < x0 + 7 + DRY_CLEAR; u++)
        if (ground?.seed === seed && parched(u, v)) return null;
    // on open grass, not in a field, a meadow in flower or on a path
    const x = x0 + 3,
      y = y0 + 3;
    return parcelAt(seed, x, y, 3) || bloomAt(seed, x, y).deep > -0.2 || pathAt(seed, x, y) < 0.8
      ? null
      : p;
  });
/** Those of the squares that reach into a rectangle of world tiles. */
export function* rangesIn(seed: number, x0: number, y0: number, x1: number, y1: number) {
  for (let cy = Math.floor(y0 / RANGES); cy <= Math.floor(y1 / RANGES); cy++)
    for (let cx = Math.floor(x0 / RANGES); cx <= Math.floor(x1 / RANGES); cx++) {
      const p = rangeIn(seed, cx, cy);
      if (p) yield p;
    }
}
/** The parcels of the squares that reach into a rectangle of world tiles, and those gone astray into it. */
export function* parcelsIn(seed: number, x0: number, y0: number, x1: number, y1: number) {
  const seen = new Set<Parcel>();
  for (let cy = Math.floor(y0 / PARCELS); cy <= Math.floor(y1 / PARCELS); cy++)
    for (let cx = Math.floor(x0 / PARCELS); cx <= Math.floor(x1 / PARCELS); cx++)
      for (const p of heldBy(seed, cx, cy))
        if (!seen.has(p)) {
          seen.add(p);
          yield p;
        }
}

/** Wild flower meadows: one square of this many tiles holds one or none. */
const MEADOWS = 13,
  MEADOW_SHARE = 0.56;
export interface Meadow {
  x: number;
  y: number;
  /** half its length and its breadth, tiles, and which way it lies */
  long: number;
  wide: number;
  c: number;
  s: number;
  bloom: number;
}
const meadows = new Known<Meadow | null>();
/** The wild flower meadow of square (cx, cy) of `MEADOWS` tiles, or null. */
export const meadowIn = (seed: number, cx: number, cy: number) =>
  meadows.of(seed, cx, cy, () => makeMeadow(seed, cx, cy));
function makeMeadow(seed: number, cx: number, cy: number): Meadow | null {
  const roll = (k: number) => hash2(cx * 7 + k, cy * 7 - k, seed + 5281 + k);
  if (roll(0) >= MEADOW_SHARE) return null;
  const a = roll(1) * Math.PI,
    long = 2.6 + roll(2) * 2.6;
  return {
    x: (cx + 0.3 + roll(3) * 0.4) * MEADOWS,
    y: (cy + 0.3 + roll(4) * 0.4) * MEADOWS,
    long,
    wide: long * (0.42 + roll(5) * 0.3),
    c: Math.cos(a),
    s: Math.sin(a),
    bloom: Math.floor(roll(6) * BLOOMS.length),
  };
}
/** How deep in flowers a point is: 0 at a meadow's edge to 1 in its heart, below 0 outside; and which. */
export interface InBloom {
  deep: number;
  bloom: number;
}
const none: InBloom = { deep: -1, bloom: 0 };
/** What flowers at world point (wx, wy): a parcel's own flowers, else the wild meadow's. */
export function bloomAt(seed: number, wx: number, wy: number): InBloom {
  // each kind of flower asks for the same point
  if (wx !== bloomed.wx || wy !== bloomed.wy || seed !== bloomed.seed) {
    bloomed.is = flowersAt(seed, wx, wy);
    bloomed.wx = wx;
    bloomed.wy = wy;
    bloomed.seed = seed;
  }
  return bloomed.is;
}
const bloomed = { seed: NaN, wx: 0, wy: 0, is: none };
function flowersAt(seed: number, wx: number, wy: number): InBloom {
  const p = parcelAt(seed, wx, wy, 0.3);
  if (p) {
    if (p.use === 'flowers')
      return { deep: Math.min(1, hedgedOf(p, wx, wy) * 0.9 - 0.12), bloom: p.bloom };
    if (p.use !== 'pasture') return none;
    // what the beasts leave along the foot of the two far hedges, in lengths
    const foot = Math.min(wx - p.x0, wy - p.y0) + 0.36;
    if (foot > 1.9) return none;
    return {
      deep: Math.min(
        // none outside the hedge where it strays in from the line
        hedgedOf(p, wx, wy) * 1.4 - 0.3,
        0.62 -
          Math.abs(foot - 0.75) * 0.95 +
          (surfaceNoise(wx / 1.9, wy / 1.9, seed + 5317) - 0.56) * 1.9,
      ),
      bloom: p.bloom,
    };
  }
  const cx = Math.floor(wx / MEADOWS),
    cy = Math.floor(wy / MEADOWS),
    m = meadowIn(seed, cx, cy);
  if (!m) return none;
  // bent and torn, so that no meadow is an oval
  const dx = wx - m.x + (surfaceNoise(wx / 2.7, wy / 2.7, seed + 5311) - 0.5) * 3.4,
    dy = wy - m.y + (surfaceNoise(wx / 2.7 + 7.7, wy / 2.7 - 3.1, seed + 5313) - 0.5) * 3.4,
    a = (dx * m.c + dy * m.s) / m.long,
    b = (dy * m.c - dx * m.s) / m.wide;
  const deep = 1 - Math.hypot(a, b),
    // a large meadow would end on the line where the next square begins: it frays out before that
    rest = Math.min(
      wx - cx * MEADOWS,
      (cx + 1) * MEADOWS - wx,
      wy - cy * MEADOWS,
      (cy + 1) * MEADOWS - wy,
    );
  if (deep < -1) return { deep, bloom: m.bloom };
  const torn =
    (surfaceNoise(wx / 1.5, wy / 1.5, seed + 5315) - 0.5) * 2.6 +
    (surfaceNoise(wx / 0.6, wy / 0.6, seed + 5319) - 0.5) * 0.9 +
    // and long ones that lie across the view
    (surfaceNoise((wx - wy) / 2.4, (wx + wy) / 0.8, seed + 5321) - 0.5) * 2.6;
  // tongues along its edge, its heart as it is
  return {
    deep: Math.min(
      deep + torn * Math.max(0, 0.34 - Math.abs(deep) * 0.5),
      rest * 0.62 - 0.95 + torn,
    ),
    bloom: m.bloom,
  };
}

/** Tiles across the winding of a path. */
const WINDS = 15;
/**
 * How far world point (wx, wy) is from the path animals have trodden, tiles, or 9 where there is none
 * near. Paths are the lines along which a slow noise is at its middle: they wind, never end in the
 * open and never cross.
 */
export function pathAt(seed: number, wx: number, wy: number) {
  const at = (x: number, y: number) =>
      surfaceNoise(x / WINDS, y / WINDS, seed + 5351) * 0.86 +
      surfaceNoise(x / 4.3, y / 4.3, seed + 5353) * 0.14 -
      0.5,
    n = at(wx, wy);
  if (Math.abs(n) > 0.09) return 9;
  // whole stretches of country have none
  if (surfaceNoise(wx / 21 + 3.7, wy / 21 - 9.1, seed + 5357) < 0.42) return 9;
  const e = 0.2,
    gx = (at(wx + e, wy) - n) / e,
    gy = (at(wx, wy + e) - n) / e;
  return Math.min(9, Math.abs(n) / Math.max(0.02, Math.hypot(gx, gy)));
}

/**
 * How far into the tall grass a point is, about 1 well inside and below 0 outside: long belts that
 * follow the ground's form (`form`, ground.ts) round its rises, so that they show how it lies.
 */
export function tallAt(seed: number, wx: number, wy: number, form: number) {
  const p = parcelAt(seed, wx, wy, 1.6),
    off = p ? -edgeOf(p, wx, wy) - 0.45 : 1;
  if (off <= 0 || laneAt(seed, wx, wy) > -1) return -1;
  const belt = 0.115 - Math.abs(form - 0.13),
    there = surfaceNoise(wx / 9 + 4.9, wy / 9 + 1.3, seed + 5371) - 0.47;
  // and where the grass begins to dry out, along the desert, a belt that is broken here and there
  const dry = dryFar(seed, wx, wy),
    rim =
      dry > 9
        ? -1
        : Math.min(
            1.15 -
              Math.abs(dry - 5.1 - (surfaceNoise(wx / 2.6, wy / 2.6, seed + 5377) - 0.5) * 3.4),
            (surfaceNoise(wx / 3.7 - 2.2, wy / 3.7 + 6.1, seed + 5379) - 0.4) * 7,
          );
  return Math.max(-1, Math.min(Math.max(Math.min(belt * 8, there * 7), rim), off * 1.6 - 0.2));
}

/** The four sides of a parcel: along x or not, where the line is, from, to. A side meets the next. */
const sidesOf = (p: Parcel): readonly (readonly [boolean, number, number, number])[] => [
  [true, p.y0 - 0.36, p.x0 - 0.4, p.x1 - 0.6],
  [false, p.x1 - 0.64, p.y0 - 0.4, p.y1 - 0.6],
  [true, p.y1 - 0.64, p.x0 - 0.4, p.x1 - 0.6],
  [false, p.x0 - 0.36, p.y0 - 0.4, p.y1 - 0.6],
];
/** The corners a side runs from and to: corner `n` is where side `n` meets the next one, 3 the first tile's. */
const ENDS = [
  [3, 0],
  [0, 1],
  [2, 1],
  [3, 2],
] as const;
/** Which way is in from each side, along the axis it does not run on. */
const INWARD = [1, -1, -1, 1] as const;
/** The side with the gate of parcel `p`: one of the two toward the camera. */
const mainOf = (p: Parcel) => 1 + (p.own % 2);
/** Tiles from a corner over which the hedge rounds it; one corner is cut off, away from the gate. */
const ROUND = 1.25,
  CUT = 2.5;
const cutOff = (p: Parcel, corner: number) => corner === (mainOf(p) === 1 ? 2 : 0);
/** How far in from its line side `n` of a parcel runs at `t` along it: in waves, and round the corners. */
function insetOf(p: Parcel, n: number, from: number, to: number, t: number) {
  let wave = Math.max(
      0,
      Math.min(0.55, (surfaceNoise(t / 2.3 + n * 17.3, p.own % 997, 5441) - 0.22) * 1.05),
    ),
    round = 0;
  for (const [d, corner] of [
    [t - from, ENDS[n][0]],
    [to - t, ENDS[n][1]],
  ] as const) {
    const cut = cutOff(p, corner),
      r = cut ? CUT : ROUND;
    if (d >= r) continue;
    const e = r - Math.max(0, d);
    round = Math.max(round, cut ? e : r - Math.sqrt(r * r - e * e));
    wave *= Math.max(0, d) / r;
  }
  return wave + round;
}
/** How far world point (wx, wy) is inside the hedge of parcel `p` as it grows, tiles; below 0 outside. */
export function hedgedOf(p: Parcel, wx: number, wy: number) {
  const e = edgeOf(p, wx, wy);
  // the hedge strays no farther in than this but at a corner
  if (e < -0.6 || e > CUT) return e;
  let out = e;
  sidesOf(p).forEach(([along, line, from, to], n) => {
    const d = ((along ? wy : wx) - line) * INWARD[n] + 0.14;
    if (d < CUT + 0.2) out = Math.min(out, d - insetOf(p, n, from, to, along ? wx : wy));
  });
  return out;
}
/** The steps of side `n`'s hedge: how many, where each stands, and which one is a gate (-1: none). */
function stepsOf(seed: number, p: Parcel, n: number) {
  const [along, line, from, to] = sidesOf(p)[n],
    count = Math.round((to - from) / HEDGE_STEP),
    along_ = (k: number) => from + ((to - from) * k) / count,
    at = (k: number): readonly [number, number] => {
      const t = along_(k),
        v = line + INWARD[n] * insetOf(p, n, from, to, t);
      return along ? [t, v] : [v, t];
    },
    // round a corner this side goes half the way
    mine = (k: number) =>
      [along_(k) - from, to - along_(k)].every(
        (d, q) => d > (cutOff(p, ENDS[n][q]) ? CUT * 0.42 : ROUND * 0.2),
      ),
    trod = Array.from({ length: count + 1 }, (_, k) => pathAt(seed, ...at(k)) < 0.55),
    ways = trod.filter(Boolean).length,
    way = trod.indexOf(true),
    // one gate on a side toward the camera, and one or none across from it; a trodden path that
    // comes through square has the gate itself
    main = mainOf(p),
    has = n === main || (n === (main + 2) % 4 && p.own % 5 < 3),
    kept = p.use === 'pasture',
    // clear of the corners
    least = cutOff(p, ENDS[n][0]) ? 4 : 2,
    most = count - (cutOff(p, ENDS[n][1]) ? 4 : 2),
    clear = (k: number) => Math.max(least, Math.min(most, k)),
    // beasts are kept in: a path that comes through has a gate, however it crosses the hedge
    gate =
      ways && kept
        ? clear(way + (ways >> 1))
        : ways
          ? ways === 1 && way >= least && way <= most
            ? way
            : -1
          : has
            ? clear(2 + Math.floor(hash2(p.own + n * 31, 1, 5407) * Math.max(1, count - 3)))
            : -1;
  return {
    ...{ along, count, at, gate, mine },
    open: (k: number) => k === gate || (!kept && trod[k]),
  };
}

/** A way between two fields that lie side by side: along x or not, its middle, from and to. */
interface Lane {
  along: boolean;
  line: number;
  from: number;
  to: number;
  /** from its end on to the nearest gate of the two, if one is near */
  gate?: readonly [number, number];
}
const lanes = new Known<readonly Lane[]>();
/** Tiles between two fields at most for the strip to be a lane, and side by side at least. */
const LANE = 3,
  BESIDE = 4;
const lanesBy = (seed: number, cx: number, cy: number) =>
  lanes.of(seed, cx, cy, () => {
    const out: Lane[] = [],
      x0 = cx * PARCELS,
      y0 = cy * PARCELS,
      all = [
        ...parcelsIn(seed, x0 - PARCELS, y0 - PARCELS, x0 + 2 * PARCELS - 1, y0 + 2 * PARCELS - 1),
      ];
    all.forEach((p, i) => {
      for (const q of all.slice(i + 1))
        for (const along of [true, false]) {
          const [a0, a1, b0, b1, c0, c1, d0, d1] = along
              ? [p.x0, p.x1, q.x0, q.x1, p.y0, p.y1, q.y0, q.y1]
              : [p.y0, p.y1, q.y0, q.y1, p.x0, p.x1, q.x0, q.x1],
            from = Math.max(a0, b0),
            to = Math.min(a1, b1),
            gap = Math.max(c0, d0) - Math.min(c1, d1);
          if (to - from < BESIDE || gap < 1 || gap > LANE) continue;
          const line = (Math.max(c0, d0) + Math.min(c1, d1)) / 2 - 0.5,
            // the gates that open past its end, each a step before the hedge
            end = along ? [to + 0.4, line] : [line, to + 0.4],
            gates = [p, q].flatMap((f) => {
              const n = along ? 1 : 2,
                { at, gate } = stepsOf(seed, f, n);
              if (gate <= 0) return [];
              const [x, y] = at(gate);
              return [along ? ([x + 0.5, y] as const) : ([x, y + 0.5] as const)];
            }),
            gate = gates
              .map((g) => ({ g, d: Math.hypot(g[0] - end[0], g[1] - end[1]) }))
              .sort((a, b) => a.d - b.d)[0];
          out.push({
            // it goes on a little past both
            ...{ along, line, from: from - 2.5, to: to + (gate?.d < 6 ? 0.4 : 1.5) },
            ...(gate?.d < 6 && { gate: gate.g }),
          });
        }
    });
    return out;
  });
/**
 * How deep in the tracks of a lane world point (wx, wy) lies: above 0 in one of its two ruts, -1 to 0
 * between and beside them, and -9 where there is no lane.
 */
export function laneAt(seed: number, wx: number, wy: number) {
  const list = lanesBy(seed, Math.floor((wx + 0.5) / PARCELS), Math.floor((wy + 0.5) / PARCELS));
  let best = -9;
  for (const { along, line, from, to, gate } of list) {
    if (gate) {
      // round the corner of the hedge to the gate
      const end = along ? ([to, line] as const) : ([line, to] as const);
      if (fromLine(wx, wy, end, gate) < 1.1) {
        const n = (surfaceNoise(wx / 1.7, wy / 1.7, seed + 5449) - 0.5) * 0.3;
        best = Math.max(best, 0.12 - Math.abs(fromLine(wx + n, wy - n, end, gate) - 0.26));
      }
    }
    const t = along ? wx : wy,
      end = Math.min(t - from, to - t + (gate ? 2 : 0));
    if (t > to || end <= 0) continue;
    const d = Math.abs(
      (along ? wy : wx) - line - (surfaceNoise(t / 3.1, line, seed + 5447) - 0.5) * 0.5,
    );
    if (d > 0.9) continue;
    // the two wheels of a cart, and the ruts give out toward the ends
    best = Math.max(best, 0.12 * Math.min(1, end / 2) - Math.abs(d - 0.3));
  }
  return best;
}

/** How a grazed parcel is used: its gate, the trough, the tree the beasts lie under, their middle. */
export interface Pasture {
  gate: readonly [number, number];
  trough: readonly [number, number];
  tree: readonly [number, number];
  herd: readonly [number, number];
}
const pastures = new WeakMap<Parcel, Pasture>();
export function pastureOf(seed: number, p: Parcel): Pasture | null {
  if (p.use !== 'pasture') return null;
  let out = pastures.get(p);
  if (!out) {
    const roll = (k: number) => hash2(p.own, k, 5419),
      w = p.x1 - p.x0,
      h = p.y1 - p.y0,
      point = (u: number, v: number) => [p.x0 - 0.5 + u * w, p.y0 - 0.5 + v * h] as const,
      main = mainOf(p),
      { at, gate, count } = stepsOf(seed, p, main),
      g = at(gate > 0 ? gate : count >> 1),
      herd = point(0.5 + roll(1) * 0.08, 0.5 + roll(2) * 0.08),
      // the trough to one side of the way in, the tree at the back, where it hides nobody
      side = roll(3) < 0.5;
    out = {
      gate: g,
      herd,
      trough: main === 1 ? point(0.78, side ? 0.74 : 0.3) : point(side ? 0.74 : 0.3, 0.78),
      tree: side ? point(0.3, 0.26) : point(0.26, 0.32),
    };
    pastures.set(p, out);
  }
  return out;
}
/** Distance of (x, y) from the line a to b. */
function fromLine(x: number, y: number, a: readonly number[], b: readonly number[]) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
}
/**
 * What hooves have done to a pasture at world point (wx, wy): `bare` above 0 on the way from the gate
 * to the trough and on to the tree and round both, `cropped` above 0 where the herd grazes it down. A
 * herd in the open has a way and a lawn of its own.
 */
export function hoovesAt(seed: number, wx: number, wy: number) {
  // the ground's painter asks for one point several times running
  if (wx === asked.wx && wy === asked.wy && seed === asked.seed) return asked.is;
  asked.wx = wx;
  asked.wy = wy;
  asked.seed = seed;
  const p = parcelAt(seed, wx, wy, 0.6),
    q = p && pastureOf(seed, p);
  if (!q) return (asked.is = p ? untrodden : openHooves(seed, wx, wy));
  const n = surfaceNoise(wx / 1.3, wy / 1.3, seed + 5421) - 0.5,
    x = wx + n * 0.9,
    y = wy - n * 0.7,
    way = Math.min(fromLine(x, y, q.gate, q.trough), fromLine(x, y, q.trough, q.tree) + 0.06),
    round = Math.min(
      Math.hypot(wx - q.trough[0], wy - q.trough[1]) - 0.36,
      Math.hypot(wx - q.tree[0], wy - q.tree[1]) - 0.4,
      Math.hypot(wx - q.gate[0], wy - q.gate[1]) - 0.22,
    ),
    bare = 0.2 - Math.min(way, round),
    cropped =
      1 -
      Math.hypot(wx - q.herd[0] + n * 2.4, wy - q.herd[1] - n * 2.1) /
        (Math.min(p.x1 - p.x0, p.y1 - p.y0) * 0.36),
    // the small breaks of an edge only near one
    m =
      Math.abs(bare) < 0.2 || Math.abs(cropped) < 0.4
        ? surfaceNoise(wx / 0.45, wy / 0.45, seed + 5423) - 0.5
        : 0;
  return (asked.is = { bare: bare + m * 0.22, cropped: cropped + m * 0.3 });
}
/** What a herd in the open has trodden: the way it comes by and the spots where it stands. */
interface Trail {
  herd: readonly [number, number];
  /** the way's end, and where it bends */
  to: readonly [number, number];
  bend: readonly [number, number];
  spots: readonly (readonly [number, number])[];
}
const trails = new WeakMap<Parcel, Trail>();
/** Tiles about the middle of an open herd that it keeps short. */
const GRAZED = 3.3;
export function trailOf(seed: number, r: Parcel): Trail {
  let out = trails.get(r);
  if (!out) {
    const roll = (k: number) => hash2(r.own, k, 5431),
      herd = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2] as const;
    // it comes from the nearest gate, or from somewhere over the grass
    let to: readonly [number, number] = [
        herd[0] + Math.cos(roll(1) * 6.28) * 7,
        herd[1] + Math.sin(roll(1) * 6.28) * 7,
      ],
      near = 15;
    for (const p of parcelsIn(seed, herd[0] - 15, herd[1] - 15, herd[0] + 15, herd[1] + 15))
      for (let n = 0; n < 4; n++) {
        const { at, gate } = stepsOf(seed, p, n);
        if (gate <= 0) continue;
        const [x, y] = at(gate),
          // a step before the gate
          g = [
            x + (n === 1 ? 0.45 : n === 3 ? -0.45 : 0),
            y + (n === 2 ? 0.45 : n === 0 ? -0.45 : 0),
          ] as const,
          d = Math.hypot(g[0] - herd[0], g[1] - herd[1]);
        if (d >= near) continue;
        // not to one on the far side of a field, nor through flowers
        if (
          [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].some((t) => {
            const u = herd[0] + (g[0] - herd[0]) * t,
              v = herd[1] + (g[1] - herd[1]) * t;
            return !!parcelAt(seed, u, v, 0.1);
          })
        )
          continue;
        near = d;
        to = g;
      }
    const dx = to[0] - herd[0],
      dy = to[1] - herd[1],
      t = 1;
    out = {
      herd,
      to: [herd[0] + dx * t, herd[1] + dy * t],
      bend: [herd[0] + dx * t * 0.5 + dy * t * 0.16, herd[1] + dy * t * 0.5 - dx * t * 0.16],
      // on the way itself: a stain with no way to it tells nothing
      spots: [
        herd,
        [herd[0] + dx * t * 0.24 + dy * t * 0.08, herd[1] + dy * t * 0.24 - dx * t * 0.08],
      ],
    };
    trails.set(r, out);
  }
  return out;
}
/** What the hooves of a herd in the open have done, as `hoovesAt` says it. */
function openHooves(seed: number, wx: number, wy: number) {
  const cx = Math.floor((wx + 0.5) / RANGES),
    cy = Math.floor((wy + 0.5) / RANGES),
    near = trailsBy.of(seed, cx, cy, () =>
      [[cx, cy] as const, ...about(cx, cy, 1)].flatMap(([x, y]) => {
        const r = rangeIn(seed, x, y);
        return r ? [trailOf(seed, r)] : [];
      }),
    );
  let is = untrodden;
  for (const t of near) {
    const one = trodOf(seed, t, wx, wy);
    if (one !== untrodden && (is === untrodden || one.bare > is.bare || one.cropped > is.cropped))
      is = one;
  }
  return is;
}
const trailsBy = new Known<readonly Trail[]>();
function trodOf(seed: number, { herd, to, bend, spots }: Trail, wx: number, wy: number) {
  const far = Math.hypot(wx - herd[0], wy - herd[1]);
  if (far > GRAZED * 1.5 && far > Math.hypot(to[0] - herd[0], to[1] - herd[1]) + 1.2)
    return untrodden;
  const way = Math.min(fromLine(wx, wy, herd, bend), fromLine(wx, wy, bend, to));
  if (far > GRAZED * 1.5 && way > 0.9) return untrodden;
  const n = surfaceNoise(wx / 1.3, wy / 1.3, seed + 5421) - 0.5,
    m = surfaceNoise(wx / 0.45, wy / 0.45, seed + 5423) - 0.5,
    x = wx + n * 0.8,
    y = wy - n * 0.7,
    line = Math.min(fromLine(x, y, herd, bend), fromLine(x, y, bend, to)),
    // it narrows toward its end, and grass has all but closed over parts of it
    thin =
      0.16 -
      0.06 * Math.min(1, far / 9) -
      0.16 * Math.max(0, surfaceNoise(wx / 1.9, wy / 1.9, seed + 5433) - 0.6),
    spot = Math.min(...spots.map(([a, b]) => Math.hypot(x - a, (y - b) * 1.2))) - 0.3;
  return {
    bare: Math.max(thin - line, -spot * 0.6) + m * 0.1,
    cropped: 1 - far / GRAZED + n * 0.8 + m * 0.3,
  };
}
const unit = (t: number) => Math.max(0, Math.min(1, t));
const untrodden = { bare: -1, cropped: -1 };
const asked = { seed: NaN, wx: 0, wy: 0, is: untrodden };

/** A thing of the parcels at a world point: its picture without the group, and which way round. */
export interface Bound {
  id: string;
  x: number;
  y: number;
  flip?: boolean;
  scale?: number;
  flat?: boolean;
  /** its neighbours in a hedge: where one of them has to give way, the hedge thins out here */
  row?: readonly (readonly [number, number])[];
  /** it stands only between its neighbours: with one of them gone this is put there instead, or nothing */
  tied?: string;
  /** it stands only where a tree of the map's has the place of each of these */
  unless?: readonly (readonly [number, number])[];
}
/** Tiles from one bush of a hedge to the next, and how small the last one before a gap is. */
const HEDGE_STEP = 0.82,
  THIN = 0.66;
const bounds = new WeakMap<Parcel, Map<number, Bound[]>>();
/** What bounds and stands on parcel `p`, by world tile (`tileKey`): hedges with their gates, haystacks. */
export function boundsOf(seed: number, p: Parcel): ReadonlyMap<number, readonly Bound[]> {
  const known = bounds.get(p);
  if (known) return known;
  const out = new Map<number, Bound[]>(),
    put = (b: Bound) => {
      const key = tileKey(Math.round(b.x), Math.round(b.y)),
        list = out.get(key);
      if (list) list.push(b);
      else out.set(key, [b]);
    };
  // one side of a hay or flower parcel may have fallen: open ground goes on there. Beasts are kept in
  const fallen = p.use === 'pasture' ? -1 : Math.floor(hash2(p.own, 3, 5405) * 7);
  const kept = p.use === 'pasture';
  for (let n = 0; n < 4; n++) {
    if (n === fallen) continue;
    const roll = (k: number) => hash2(p.own + n * 31, k, 5407),
      { along, count, at, gate, open, mine } = stepsOf(seed, p, n),
      hedge = along ? 'hedge_x' : 'hedge_y',
      // the ends of the side meet the next ones, unless that one has fallen
      first = along ? 3 : 0,
      last = along ? 1 : 2;
    const size = (t: number) =>
        0.58 + 0.9 * unit((surfaceNoise(t / 2.1, n * 9.1 + (p.own % 991), 5443) - 0.24) / 0.52),
      // the thorn flowers in lengths, with green ones between
      leaf = (t: number) =>
        surfaceNoise(t / 2.7, n * 5.3 - (p.own % 983), 5445) > 0.53 ? hedge : `${hedge}_green`,
      rail = along ? 'rail_x' : 'rail_y';
    for (let k = 0; k <= count; k++) {
      if (!mine(k)) continue;
      const [x, y] = at(k),
        r = roll(5 + k);
      if (k === gate) {
        const row = [at(k - 1), at(k + 1)];
        put({ id: 'worn', x, y, scale: 0.8, flat: true, row, tied: '' });
        put({
          id: along ? (n ? 'stile' : 'gate_x') : 'gate_y',
          ...{ x, y, row },
          tied: hedge,
          scale: along && n ? 0.92 : 1.2,
        });
        // the hedge on both sides ends at a post of its own
        for (const d of [-0.42, 0.42])
          put({
            ...{ id: 'post', x: along ? x + d : x, y: along ? y : y + d },
            ...{ row, tied: '', scale: 1 },
          });
        continue;
      }
      if (open(k)) continue;
      const end =
          (k > 0 && k - 1 !== gate && open(k - 1)) ||
          (k < count && k + 1 !== gate && open(k + 1)) ||
          (!mine(k - 1) && fallen === first) ||
          (!mine(k + 1) && fallen === last),
        row = [k - 1, k + 1].filter((q) => q >= 0 && q <= count && !open(q)).map(at),
        s = Math.max(end ? 0.5 : 0, size(k) * (end ? THIN : 1)),
        free = !end && mine(k - 1) && mine(k + 1) && Math.abs(k - gate) > 1;
      // the hedge comes right up to the posts
      if (Math.abs(k - gate) === 1 && gate > 0) {
        const [gx, gy] = at(gate);
        const px = x + (gx - x) * 0.1,
          py = y + (gy - y) * 0.1,
          fits = kept || pathAt(seed, px, py) > 0.45;
        put({ id: hedge, x: fits ? px : x, y: fits ? py : y, row, scale: 1.02 });
        continue;
      }
      if (free && r < 0.075) {
        // a bush has died: two lengths of rail close the gap, or stones off the field lie in it
        for (const d of [-0.2, 0.2])
          put({ id: rail, x: along ? x + d : x, y: along ? y : y + d, row, tied: '' });
        if (roll(60 + k) < 0.6)
          put({ id: 'stones', x: x + 0.1, y: y + 0.12, scale: 0.6 + 0.3 * roll(61 + k) });
        continue;
      }
      put({ id: leaf(k), ...{ x, y, row }, scale: s });
      // thin ones stand closer, and round a corner the steps are longer
      const nx = k < count && mine(k + 1) && !open(k + 1) && k + 1 !== gate ? at(k + 1) : null;
      if (nx && (s < 0.95 || Math.hypot(nx[0] - x, nx[1] - y) > HEDGE_STEP * 1.12)) {
        const mx = (x + nx[0]) / 2,
          my = (y + nx[1]) / 2;
        // a path may lie just between the two
        if (kept || pathAt(seed, mx, my) > 0.45)
          put({
            ...{ id: leaf(k + 0.5), x: mx, y: my, row: [at(k), nx] },
            scale: Math.max(0.52, Math.min(1, size(k + 0.5) * 0.9)),
          });
      }
      if (!free) continue;
      // what has grown out of it: a hawthorn, an ash, a rose, broom
      if (r < 0.2) put({ id: 'corner', x, y, scale: 1.25 + 0.5 * roll(70 + k), row });
      else if (r < 0.27) put({ id: 'tree_young', x, y, scale: 1.1 + 0.35 * roll(70 + k) });
      else if (r < 0.31) put({ id: 'ash', x, y, scale: 0.85 + 0.25 * roll(70 + k) });
      else if (r < 0.38) put({ id: 'rose', x, y, scale: 0.8 + 0.4 * roll(70 + k), row });
      else if (r < 0.41) put({ id: 'broom', x, y, scale: 0.85, row });
    }
    // a bush where this side meets the one after it, in the middle of the bend
    const next = (n + 1) % 4;
    if (next !== fallen) {
      const cut = cutOff(p, n),
        d = cut ? CUT / 2 : ROUND * 0.29,
        x = n < 2 ? p.x1 - 0.62 - d : p.x0 - 0.38 + d,
        y = n === 0 || n === 3 ? p.y0 - 0.38 + d : p.y1 - 0.62 - d,
        k = n < 2 ? count : 0;
      if (!open(k)) put({ id: 'corner', x, y, scale: 0.85 + 0.35 * roll(3), row: [] });
    }
  }
  const used = pastureOf(seed, p);
  if (used) {
    const [tx, ty] = used.tree,
      [ux, uy] = used.trough;
    put({ id: 'ring', x: tx, y: ty, scale: 0.9, flat: true });
    put({ id: 'shade', x: tx, y: ty, scale: 1.35 });
    // where a tree of the map's stands in its place it moves on along the way to the tree
    const spots = [0, 0.34, 0.62].map((t, n) => {
      const d = Math.hypot(tx - ux, ty - uy) || 1,
        aside = n ? 0.5 : 0;
      return [
        ux + (tx - ux) * t - ((ty - uy) / d) * aside,
        uy + (ty - uy) * t + ((tx - ux) / d) * aside,
      ] as const;
    });
    spots.forEach(([x, y], n) =>
      put({ id: 'trough', x, y, scale: 1.1, ...(n && { unless: spots.slice(0, n) }) }),
    );
    // the hay stands under the tree, before its trunk, where the beasts come for it
    put({ id: 'rick', x: tx + 0.62, y: ty + 0.42, scale: 1.15 });
    put({ id: 'bales', x: tx + 0.1, y: ty + 0.78 });
    // flowering bushes on both sides of the way in
    const [gx, gy] = used.gate,
      across = mainOf(p) === 1;
    for (const [n, d] of [-1.05, 1, 1.45].entries()) {
      const inward = n === 2 ? 0.95 : 0.62,
        x = across ? gx - inward : gx + d,
        y = across ? gy + d : gy - inward;
      if (edgeOf(p, x, y) > 0.7)
        put({ id: n ? 'shrub_pink' : 'rose', x, y, scale: 0.8 + 0.12 * n });
    }
  }
  if (p.use === 'hay')
    // stacks stand between the rows, in one half of the parcel
    for (let k = 0; k < 7; k++) {
      const u = 1.4 + (k % 4) * 1.7,
        v = 1.5 + Math.floor(k / 4) * 1.9 + (hash2(p.own, k, 5413) - 0.5) * 0.3,
        [x, y] = p.along ? [p.x0 + u, p.y0 + v] : [p.x0 + v, p.y0 + u];
      if (edgeOf(p, x, y) > 0.8 && pathAt(seed, x, y) > 0.55 && hash2(p.own, k, 5417) < 0.8)
        put({
          // some are high, some half used up, one leans on its pole
          id: k === 2 ? 'stack_pole' : k === 5 ? 'rick' : 'stack',
          ...{ x, y, flip: hash2(p.own, k, 5427) < 0.5 },
          scale: [0.78, 1.12, 0.95, 0.9, 1.2, 1.05, 0.72][k],
        });
    }
  bounds.set(p, out);
  return out;
}
