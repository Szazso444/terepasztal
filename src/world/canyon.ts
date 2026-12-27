import { hash2 } from '../engine/rng';
import { fbm, valueNoise } from './noise';

/**
 * The canyons of the mesa. A canyon system is high ground filling a rough disk of the mesa, with a
 * floor cut through it from one side to the other:
 *
 * - canyon country: a broad floor with short side gorges and a few free-standing buttes in it;
 * - a dry gorge: one narrower, winding floor;
 * - a river canyon: where a river runs through the middle of the disk, the floor follows its banks.
 *
 * The walls stand in two steps with a terrace between them.
 *
 * Where a system lies and what it looks like depend on the world tiles round it alone, so it comes
 * out the same from any window.
 */

/** The most tiles a system reaches from its centre. */
export const CANYON_RADIUS = 22;
/** Two centres are further apart than this, so two systems never touch. */
export const CANYON_APART = 2 * CANYON_RADIUS + 4;
/** How much of a disk must be open mesa for a system to stand there, water counting by three fifths. */
const ROOM = 0.52;
/** A centre lies on a grid of this many tiles, and room is sampled on one of half as many. */
const LATTICE = 8;
const SAMPLE = 4;

/** A small river canyon reaches this far: it takes a narrower mesa that a river crosses. */
export const SMALL_RADIUS = 14;
/** Water tiles this near a small canyon's centre, and this many, make it a river's place. */
const SMALL_NEAR = 7;
const SMALL_WATER = 14;
/** The most water tiles a small canyon's disk holds. */
const SMALL_MOST = 110;

export interface CanyonSite {
  /** world tile of the centre */
  x: number;
  y: number;
  /** what the system's shapes are drawn from */
  id: number;
  /** how far it reaches from the centre: CANYON_RADIUS, or SMALL_RADIUS for a small river canyon */
  r: number;
}

/**
 * The canyon systems whose centre lies on the world tiles `x0`..`x1`, `y0`..`y1`: the big ones,
 * and, where `wet` says a river runs, the small river canyons on narrower mesa between them.
 *
 * A centre is a place with more room around it than any other near by, so a system stands in the
 * heart of its mesa and none comes near another. Room is what `open` says of a tile, from 0 to 1.
 * `open` and `wet` must depend on the world tile alone: they are asked up to about 100 tiles
 * outside the rectangle.
 */
export function canyonSites(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  seed: number,
  open: (wx: number, wy: number) => number,
  wet?: (wx: number, wy: number) => boolean,
): CanyonSite[] {
  const sampled = new Map<number, number>();
  const isOpen = (i: number, j: number) => {
    const key = i * 65536 + j;
    let v = sampled.get(key);
    if (v === undefined) sampled.set(key, (v = open(i * SAMPLE, j * SAMPLE)));
    return v;
  };
  /** The centres of radius `r` in the rectangle grown by `d` that `may` allows. */
  const peaks = (r: number, d: number, may: (x: number, y: number) => boolean) => {
    const apart = 2 * r + 4;
    const disk = Math.floor(r / SAMPLE);
    const around: [number, number][] = [];
    for (let j = -disk; j <= disk; j++)
      for (let i = -disk; i <= disk; i++) if (Math.hypot(i, j) * SAMPLE <= r) around.push([i, j]);
    const scored = new Map<number, number>();
    /** The room round lattice point (a, b), 0 to 1, and a hash that breaks ties. */
    const score = (a: number, b: number) => {
      const key = a * 65536 + b;
      let v = scored.get(key);
      if (v === undefined) {
        const k = LATTICE / SAMPLE;
        let n = 0;
        // the middle must be open: no system round a hole
        if (isOpen(a * k, b * k) && may(a * LATTICE, b * LATTICE)) {
          // until more is missing than a system can do without
          let spare = (1 - ROOM) * around.length;
          for (let t = 0; t < around.length && spare >= 0; t++) {
            const v = isOpen(a * k + around[t][0], b * k + around[t][1]);
            n += v;
            spare -= 1 - v;
          }
        }
        const room = n / around.length;
        v = room < ROOM ? 0 : room + 1e-3 * hash2(a, b, seed + 31);
        scored.set(key, v);
      }
      return v;
    };
    const out: CanyonSite[] = [];
    const reach = Math.floor(apart / LATTICE);
    for (let b = Math.ceil((y0 - d) / LATTICE); b * LATTICE <= y1 + d; b++)
      for (let a = Math.ceil((x0 - d) / LATTICE); a * LATTICE <= x1 + d; a++) {
        const mine = score(a, b);
        if (!mine) continue;
        let best = true;
        for (let v = -reach; best && v <= reach; v++)
          for (let u = -reach; best && u <= reach; u++)
            if ((u || v) && Math.hypot(u, v) * LATTICE <= apart) best = score(a + u, b + v) < mine;
        if (best)
          out.push({
            x: a * LATTICE,
            y: b * LATTICE,
            id: 1 + Math.floor(hash2(a, b, seed + 33) * 1e6),
            r,
          });
      }
    return out;
  };
  const inside = (s: CanyonSite) => s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1;
  if (!wet) return peaks(CANYON_RADIUS, 0, () => true);
  // a small canyon stands clear of every big one, so those are looked for further out
  const gap = CANYON_RADIUS + SMALL_RADIUS + 4;
  const big = peaks(CANYON_RADIUS, gap, () => true);
  // a river through the middle, and no lake over the rest of the disk
  const count = (x: number, y: number, r: number) => {
    let n = 0;
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r && wet(x + i, y + j)) n++;
    return n;
  };
  const river = (x: number, y: number) =>
    count(x, y, SMALL_NEAR) >= SMALL_WATER && count(x, y, SMALL_RADIUS) <= SMALL_MOST;
  const clear = (x: number, y: number) => big.every((s) => Math.hypot(s.x - x, s.y - y) > gap);
  return [...big.filter(inside), ...peaks(SMALL_RADIUS, 0, (x, y) => clear(x, y) && river(x, y))];
}

/** What a system asks of the world's tiles; all of it within CANYON_RADIUS of its centre. */
export interface CanyonGround {
  /** whether the tile and its neighbours are mesa region, with no wash on or beside them */
  free(wx: number, wy: number): boolean;
  water(wx: number, wy: number): boolean;
}

export type CanyonKind = 'country' | 'gorge' | 'river';

/** A system as levels over a square of `size` tiles from (`x`, `y`) of the world. */
export interface Canyon {
  x: number;
  y: number;
  size: number;
  levels: Uint8Array;
  kind: CanyonKind;
}

/** A point of a floor's course and how far the floor reaches from it. */
type Reach = readonly [x: number, y: number, half: number];

/** Water tiles this near the centre, and this many of them, make a river canyon. */
const RIVER_NEAR = 10;
const RIVER_TILES = 30;
/** The dry tiles kept beside water, along either axis. */
const BANK = 2;
/** Gorges, of the systems with no river. */
const GORGES = 0.35;

/**
 * The system of `site`: `walls` are the levels of its two steps, the lower first.
 */
export function buildCanyon(
  site: CanyonSite,
  walls: readonly [number, number],
  g: CanyonGround,
): Canyon {
  const R = site.r;
  // a tile of nothing around the disk, so the floor is one piece around it
  const size = 2 * R + 3;
  const x0 = site.x - R - 1;
  const y0 = site.y - R - 1;
  const seed = site.id;
  const roll = (k: number) => hash2(seed, k, 4111);
  const noise = (x: number, y: number, scale: number, k: number) =>
    fbm(x / scale, y / scale, seed + k, 2);

  const water = new Uint8Array(size * size);
  let near = 0;
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const dx = i - R - 1;
      const dy = j - R - 1;
      if (!g.water(x0 + i, y0 + j)) continue;
      water[j * size + i] = 1;
      if (Math.hypot(dx, dy) <= RIVER_NEAR) near++;
    }
  const kind: CanyonKind = near >= RIVER_TILES ? 'river' : roll(0) < GORGES ? 'gorge' : 'country';

  /** Whether water lies within `r` tiles of tile (i, j). */
  const wet = (i: number, j: number, r: number, square = false) => {
    const k = Math.floor(r);
    for (let b = Math.max(0, j - k); b <= Math.min(size - 1, j + k); b++)
      for (let a = Math.max(0, i - k); a <= Math.min(size - 1, i + k); a++)
        if (water[b * size + a] && (square || Math.hypot(a - i, b - j) <= r)) return true;
    return false;
  };

  // where a floor may rise: inside the outline, on open mesa, BANK tiles or more from water
  const free = new Uint8Array(size * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      // deep bays, so no system reads as a disk
      const edge =
        R -
        9 * Math.max(0, noise(x0 + i, y0 + j, 11, 4) - 0.3) -
        5 * Math.max(0, noise(x0 + i, y0 + j, 4, 8) - 0.45);
      if (Math.hypot(i - R - 1, j - R - 1) > edge) continue;
      if (g.free(x0 + i, y0 + j) && !wet(i, j, BANK, true)) free[j * size + i] = 1;
    }

  // the floor's courses, around the centre: laid so that the walls stand on both sides of them
  const floor: Reach[] = [];
  const buttes: Reach[] = [];
  const [turn, shift] = lay(free, size, roll(1));
  const ax = Math.cos(turn);
  const ay = Math.sin(turn);
  /** A point `u` along the canyon and `v` across it. */
  const at = (u: number, v: number) => [u * ax - v * ay, u * ay + v * ax] as const;
  const swing = kind === 'gorge' ? 8 : 5;
  const phase = roll(2) * 6.28;
  const wave = 0.11 + 0.06 * roll(3);
  const mid = (u: number) =>
    shift +
    swing * 0.7 * Math.sin(u * wave + phase) +
    swing * 1.4 * (valueNoise(u / 9, 0.5, seed + 1) - 0.5);
  const half = (u: number) => {
    const t = valueNoise(u / 7, 0.5, seed + 2);
    return kind === 'gorge' ? 3.1 + 1.8 * t : 4.4 + 2.2 * t;
  };
  if (kind !== 'river') {
    for (let u = -R - 4; u <= R + 4; u += 0.5) {
      const [px, py] = at(u, mid(u));
      floor.push([px, py, half(u)]);
    }
  }
  if (kind === 'country') {
    // short side gorges, from either side in turn
    const sides = 2 + Math.floor(roll(4) * 3);
    let side = roll(5) < 0.5 ? -1 : 1;
    for (let k = 0; k < sides; k++, side = -side) {
      const u = -15 + (30 * (k + 0.2 + 0.6 * roll(10 + k))) / sides;
      const lean = 0.9 * (roll(20 + k) - 0.5);
      const length = half(u) + 4 + 9 * roll(30 + k);
      const wide = 1.9 + 1.2 * roll(40 + k);
      for (let t = 0; t <= length; t += 0.5) {
        const bend = 3 * (valueNoise(t / 5, k + 0.5, seed + 3) - 0.5);
        const [px, py] = at(u + lean * t + bend, mid(u) + side * t);
        floor.push([px, py, wide * (1 - (0.3 * t) / length)]);
      }
    }
    // buttes where the floor is broad, with room to pass on both sides
    const many = 1 + Math.floor(roll(6) * 3);
    for (let k = 0, made = 0; k < 12 && made < many; k++) {
      const u = -16 + 32 * roll(50 + k);
      const r = 1.5 + 0.9 * roll(70 + k);
      const free = half(u) - r - 2.6;
      if (free < 0) continue;
      const [px, py] = at(u, mid(u) + free * (2 * roll(90 + k) - 1));
      if (buttes.some(([qx, qy, q]) => Math.hypot(px - qx, py - qy) < r + q + 7)) continue;
      buttes.push([px, py, r]);
      made++;
    }
  }

  const inside = (list: readonly Reach[], dx: number, dy: number, rough: number) =>
    list.some(([px, py, r]) => Math.hypot(dx - px, dy - py) < r + rough);
  const high = new Uint8Array(size * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const n = j * size + i;
      if (!free[n]) continue;
      const wx = x0 + i;
      const wy = y0 + j;
      const dx = i - R - 1;
      const dy = j - R - 1;
      // a river's floor is its banks, of a width that differs along it and from side to side
      // (a small system's banks are narrow: it has little ground to spare)
      const wider = R === SMALL_RADIUS ? 2 : 5;
      const bank = kind === 'river' ? 2.2 + wider * Math.max(0, noise(wx, wy, 9, 5) - 0.3) : BANK;
      if (wet(i, j, bank)) continue;
      // bays in the walls, which only widen a floor
      const rough = 5 * Math.max(0, noise(wx, wy, 3.5, 6) - 0.48);
      if (inside(buttes, dx, dy, noise(wx, wy, 2.5, 9) - 0.5)) {
        high[n] = 1;
        continue;
      }
      if (!inside(floor, dx, dy, rough)) high[n] = 1;
    }

  thin(high, size, buttes.length ? 6 : 12);
  open(high, water, free, size);

  // the steps: the first at the foot, the second a terrace further in
  const levels = new Uint8Array(size * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const n = j * size + i;
      if (!high[n]) continue;
      const wx = x0 + i;
      const wy = y0 + j;
      const dx = i - R - 1;
      const dy = j - R - 1;
      // 0 where the terrace is missing, else 1 to 3 tiles of it
      const t = noise(wx, wy, 10, 7);
      const terrace = inside(buttes, dx, dy, 1.5)
        ? 1
        : t < 0.36
          ? 0
          : t < 0.52
            ? 1
            : t < 0.66
              ? 2
              : 3;
      let deep = true;
      const need = 1 + terrace;
      const k = Math.floor(need);
      for (let b = -k; deep && b <= k; b++)
        for (let a = -k; deep && a <= k; a++)
          if (a * a + b * b <= need * need && !high[(j + b) * size + i + a]) deep = false;
      levels[n] = deep ? walls[0] + walls[1] : walls[0];
    }
  trim(levels, size);
  return { x: x0, y: y0, size, levels, kind };
}

/** The directions and offsets across tried for a floor. */
const TURNS = 12;
const SHIFTS = [0, -4, 4, -8, 8] as const;
/** A floor's half width, as the choice of its place takes it. */
const ABOUT = 6;

/**
 * The direction and the offset across for a floor through the disk that leaves the most ground
 * that may rise on its poorer side. `from` picks among equals.
 */
function lay(free: Uint8Array, size: number, from: number): [turn: number, shift: number] {
  const mid = (size - 1) / 2;
  let best: [number, number] = [0, 0];
  let most = -1;
  for (let k = 0; k < TURNS; k++) {
    const turn = (from + k / TURNS) * Math.PI;
    const ax = Math.cos(turn);
    const ay = Math.sin(turn);
    for (const shift of SHIFTS) {
      let left = 0;
      let right = 0;
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          if (!free[j * size + i]) continue;
          const v = (j - mid) * ax - (i - mid) * ay - shift;
          if (v > ABOUT) right++;
          else if (v < -ABOUT) left++;
        }
      // the centre first, among places nearly as good
      const score = Math.min(left, right) - 3 * Math.abs(shift);
      if (score > most) {
        most = score;
        best = [turn, shift];
      }
    }
  }
  return best;
}

/** The tiles of `mask` joined side to side with tile `from` that are `is`, marked in `seen`. */
function piece(size: number, from: number, is: (n: number) => boolean, seen: Uint8Array) {
  const out = [from];
  seen[from] = 1;
  for (let head = 0; head < out.length; head++) {
    const k = out[head];
    const x = k % size;
    for (const n of [
      x > 0 ? k - 1 : -1,
      x < size - 1 ? k + 1 : -1,
      k >= size ? k - size : -1,
      k + size < size * size ? k + size : -1,
    ])
      if (n >= 0 && !seen[n] && is(n)) {
        seen[n] = 1;
        out.push(n);
      }
  }
  return out;
}

/** Takes down high ground thinner than two tiles, and pieces of fewer than `least` tiles. */
function thin(high: Uint8Array, size: number, least: number) {
  trim(high, size);
  const seen = new Uint8Array(high.length);
  for (let i = 0; i < high.length; i++) {
    if (!high[i] || seen[i]) continue;
    const tiles = piece(size, i, (n) => high[n] === 1, seen);
    if (tiles.length < least) for (const n of tiles) high[n] = 0;
  }
}

/**
 * Leaves no floor shut in: a pocket with no water in it becomes high ground, one with water gets a
 * way out.
 */
function open(high: Uint8Array, water: Uint8Array, free: Uint8Array, size: number) {
  const reached = new Uint8Array(high.length);
  piece(size, 0, (n) => !high[n], reached);
  for (let i = 0; i < high.length; i++) {
    if (high[i] || reached[i]) continue;
    const pocket = piece(size, i, (n) => !high[n] && !reached[n], new Uint8Array(high.length));
    if (pocket.every((n) => free[n] && !water[n])) {
      for (const n of pocket) high[n] = reached[n] = 1;
      continue;
    }
    // the shortest way from the pocket to the floor already open, cleared 5 tiles wide
    const from = new Int32Array(high.length).fill(-1);
    const queue = [...pocket];
    for (const n of pocket) from[n] = n;
    let end = -1;
    for (let head = 0; head < queue.length && end < 0; head++) {
      const k = queue[head];
      const x = k % size;
      for (const n of [
        x > 0 ? k - 1 : -1,
        x < size - 1 ? k + 1 : -1,
        k - size,
        k + size < high.length ? k + size : -1,
      ])
        if (n >= 0 && from[n] < 0) {
          from[n] = k;
          queue.push(n);
          if (reached[n] && !high[n]) end = n;
        }
    }
    for (let k = end; k >= 0 && from[k] !== k; k = from[k])
      for (let b = -2; b <= 2; b++)
        for (let a = -2; a <= 2; a++) {
          const n = k + b * size + a;
          if (n >= 0 && n < high.length) high[n] = 0;
        }
    piece(size, 0, (n) => !high[n], reached.fill(0));
  }
}

/**
 * Lowers what is thinner than two tiles: each tile stands no higher than the highest 2 x 2 block
 * of the square that holds it stands all through.
 */
export function trim(levels: Uint8Array, size: number) {
  const low = new Uint8Array(size * size);
  for (let y = 0; y < size - 1; y++)
    for (let x = 0, i = y * size; x < size - 1; x++, i++)
      low[i] = Math.min(levels[i], levels[i + 1], levels[i + size], levels[i + size + 1]);
  for (let y = 0; y < size; y++)
    for (let x = 0, i = y * size; x < size; x++, i++) {
      const block = Math.max(
        low[i],
        x > 0 ? low[i - 1] : 0,
        y > 0 ? low[i - size] : 0,
        x > 0 && y > 0 ? low[i - size - 1] : 0,
      );
      levels[i] = Math.min(levels[i], block);
    }
}
