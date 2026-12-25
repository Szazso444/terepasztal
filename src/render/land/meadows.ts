/**
 * The plan of the grassland, that its ground (plains.ts), its things (places/plains.ts) and its life
 * (meadowLife.ts) all read: where a flower meadow lies and in which colour, where an old parcel with
 * its hedges, where the tall grass, and where animals have trodden a path. All of it is a function of
 * the world's seed and position alone and costs a few hashes.
 */
import { hash2 } from '../../engine/rng';
import { surfaceNoise } from '../terrainMaterials';

/** What is in flower on a meadow: one kind to a meadow. */
export const BLOOMS = ['buttercup', 'oxeye', 'sage', 'poppy', 'cornflower'] as const;

/** What an old parcel is used for. */
export type Use = 'hay' | 'pasture' | 'flowers';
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
/** One number for a world tile. */
export const tileKey = (x: number, y: number) => (y + 32768) * 65536 + x + 32768;
const parcels = new Known<Parcel | null>();
/** The parcel of square (cx, cy) of `PARCELS` tiles, or null. */
export const parcelIn = (seed: number, cx: number, cy: number) =>
  parcels.of(seed, cx, cy, () => makeParcel(seed, cx, cy));
function makeParcel(seed: number, cx: number, cy: number): Parcel | null {
  const roll = (k: number) => hash2(cx * 5 + k, cy * 5 - k, seed + 5201 + k);
  if (roll(0) >= PARCEL_SHARE) return null;
  const w = 6 + Math.floor(roll(1) * 4),
    h = 5 + Math.floor(roll(2) * 4),
    x0 = cx * PARCELS + 1 + Math.floor(roll(3) * (PARCELS - w - 2)),
    y0 = cy * PARCELS + 1 + Math.floor(roll(4) * (PARCELS - h - 2)),
    r = roll(5);
  return {
    ...{ x0, y0, x1: x0 + w, y1: y0 + h },
    use: r < 0.36 ? 'hay' : r < 0.8 ? 'pasture' : 'flowers',
    own: Math.floor(roll(6) * 1e6),
    bloom: Math.floor(roll(7) * BLOOMS.length),
    along: roll(8) < 0.5,
  };
}
/** The parcel world point (wx, wy) lies in, or within `margin` tiles of, or null. */
export function parcelAt(seed: number, wx: number, wy: number, margin = 0): Parcel | null {
  // a parcel keeps a tile off the edge of its square, so a point's own square is all it can be in
  const p = parcelIn(seed, Math.floor((wx + 0.5) / PARCELS), Math.floor((wy + 0.5) / PARCELS));
  return p && edgeOf(p, wx, wy) > -margin ? p : null;
}
/** How far world point (wx, wy) is inside parcel `p`, tiles; below 0 outside. */
export const edgeOf = (p: Parcel, wx: number, wy: number) =>
  Math.min(wx - p.x0 + 0.5, p.x1 - 0.5 - wx, wy - p.y0 + 0.5, p.y1 - 0.5 - wy);
/** The parcels of the squares that reach into a rectangle of world tiles. */
export function* parcelsIn(seed: number, x0: number, y0: number, x1: number, y1: number) {
  for (let cy = Math.floor(y0 / PARCELS); cy <= Math.floor(y1 / PARCELS); cy++)
    for (let cx = Math.floor(x0 / PARCELS); cx <= Math.floor(x1 / PARCELS); cx++) {
      const p = parcelIn(seed, cx, cy);
      if (p) yield p;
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
  const p = parcelAt(seed, wx, wy, 0.3);
  if (p)
    return p.use === 'flowers'
      ? { deep: Math.min(1, edgeOf(p, wx, wy) * 0.9 - 0.12), bloom: p.bloom }
      : none;
  const m = meadowIn(seed, Math.floor(wx / MEADOWS), Math.floor(wy / MEADOWS));
  if (!m) return none;
  // bent and torn, so that no meadow is an oval
  const dx = wx - m.x + (surfaceNoise(wx / 2.7, wy / 2.7, seed + 5311) - 0.5) * 3.4,
    dy = wy - m.y + (surfaceNoise(wx / 2.7 + 7.7, wy / 2.7 - 3.1, seed + 5313) - 0.5) * 3.4,
    a = (dx * m.c + dy * m.s) / m.long,
    b = (dy * m.c - dx * m.s) / m.wide;
  return { deep: 1 - Math.hypot(a, b), bloom: m.bloom };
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
  if (off <= 0) return -1;
  const belt = 0.115 - Math.abs(form - 0.13),
    there = surfaceNoise(wx / 9 + 4.9, wy / 9 + 1.3, seed + 5371) - 0.47;
  return Math.max(-1, Math.min(belt * 8, there * 7, off * 1.6 - 0.2));
}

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
  const sides: [boolean, number, number, number][] = [
      // along x or y, where the line is, from, to; the sides after each other share a corner
      [true, p.y0 - 0.36, p.x0 - 0.4, p.x1 - 0.6],
      [false, p.x1 - 0.64, p.y0 - 0.4, p.y1 - 0.6],
      [true, p.y1 - 0.64, p.x0 - 0.4, p.x1 - 0.6],
      [false, p.x0 - 0.36, p.y0 - 0.4, p.y1 - 0.6],
    ],
    // one side of a hay or flower parcel may have fallen: open ground goes on there. Beasts are kept in
    fallen = p.use === 'pasture' ? -1 : Math.floor(hash2(p.own, 3, 5405) * 7);
  sides.forEach(([along, line, from, to], n) => {
    if (n === fallen) return;
    const roll = (k: number) => hash2(p.own + n * 31, k, 5407),
      count = Math.round((to - from) / HEDGE_STEP),
      gate = 1 + Math.floor(roll(1) * Math.max(1, count - 2)),
      at = (k: number) => {
        const t = from + ((to - from) * k) / count;
        return along ? ([t, line] as const) : ([line, t] as const);
      },
      // the trodden path goes through, and there is a gate or a stile
      open = (k: number) => k === gate || pathAt(seed, ...at(k)) < 0.55,
      // the ends of the side meet the next ones, unless that one has fallen
      first = along ? 3 : 0,
      last = along ? 1 : 2;
    for (let k = 0; k <= count; k++) {
      const [x, y] = at(k),
        r = roll(5 + k);
      if (open(k)) {
        if (pathAt(seed, x, y) < 0.55) continue;
        put({ id: 'worn', x, y, scale: 0.8, flat: true });
        if (along) put({ id: n ? 'stile' : 'gate_x', x, y });
        else put({ id: 'gate_y', x, y });
        continue;
      }
      const end =
          (k > 0 && k - 1 !== gate && open(k - 1)) ||
          (k < count && k + 1 !== gate && open(k + 1)) ||
          (k === 0 && fallen === first) ||
          (k === count && fallen === last),
        row = [k - 1, k + 1].filter((q) => q >= 0 && q <= count && !open(q)).map(at),
        size = end ? THIN : 1;
      if (r < 0.1) put({ id: 'rose', x, y, scale: 1.05 * size, row });
      else if (r < 0.15 && !end) put({ id: 'tree_young', x, y, scale: 1.15 });
      else if (r < 0.19) put({ id: 'broom', x, y, scale: size, row });
      else
        put({
          id: along ? 'hedge_x' : 'hedge_y',
          ...{ x, y, row },
          scale: (0.86 + 0.24 * roll(40 + k)) * size,
        });
    }
  });
  if (p.use === 'hay')
    // stacks stand between the rows, in one half of the parcel
    for (let k = 0; k < 7; k++) {
      const u = 1.4 + (k % 4) * 1.7,
        v = 1.5 + Math.floor(k / 4) * 1.9 + (hash2(p.own, k, 5413) - 0.5) * 0.3,
        [x, y] = p.along ? [p.x0 + u, p.y0 + v] : [p.x0 + v, p.y0 + u];
      if (edgeOf(p, x, y) > 0.8 && pathAt(seed, x, y) > 0.55 && hash2(p.own, k, 5417) < 0.8)
        put({ id: 'stack', x, y });
    }
  bounds.set(p, out);
  return out;
}
