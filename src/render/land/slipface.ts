/**
 * A step of the sand desert: the slip face of a dune. Sand the wind has driven over an edge lies at one
 * angle under a crisp crest and fans out over the ground below. The crest follows the line between two
 * levels only broadly: it swings round it in long bows, slumps here and there and turns a corner in
 * an arc, so a hill one tile large is a low round mound.
 *
 * `slipAt` is the form, asked by the relief for the height and by the painter for where a point lies on
 * the face; `lightSlip` paints it. The middle of a tile always lies at the tile's own level, and it is a
 * function of the levels and the world's position alone, so neighbouring cells meet.
 */
import { hash2 } from '../../engine/rng';
import { surfaceNoise } from '../terrainMaterials';

/** How far from a tile's middle (tiles) the ground is all its own, and where none of it is. */
const OWN = 0.1,
  SHARED = 0.44;
/** Tiles a face is wide, from the crest to the foot: the least and the most. */
const NARROW = 0.24,
  BROAD = 0.56,
  /** the same where a crest has given way and lies as a ramp, and behind a hill, where it falls away softly */
  RAMP = 0.95,
  REAR = 0.92;

/** The most a crest swings, in the mask's measure. */
const MOST = 0.42;
/** How far from a half the mask may be where the crest still swings. */
const REACH = 0.36;

/** One face near a point. */
export interface Side {
  /** where the point lies on it: 0 at the foot, 1 at the crest, beyond them on the ground there */
  t: number;
  /** tiles it is wide */
  wide: number;
  /** the way up it, unit length */
  nx: number;
  ny: number;
  /** a low crescent, which is a hill one tile large */
  mound: boolean;
  /** how much of a ramp it is, where the crest has given way, 0 to 1 */
  ramp: number;
  /** the level it leads up to, and how much of it is a wall of stone (sandWalls.ts) */
  level: number;
  stone: number;
  /** how much of it is left so far from the step: it is gone where the tiles about no longer tell of it */
  left: number;
  /** how near the end of a thin spur or in a narrow place it is, 0 to 1: there the slope is long and soft */
  weak: number;
  /** how near the middle of its tile the point is, 0 to 1: a crest that must pass there is no edge */
  held: number;
  /** of a mound: how much of its steep side there is (it runs out in horns), and how high its back is */
  horn: number;
  body: number;
}
export interface Slip {
  /** the height, in levels */
  height: number;
  /** the faces near the point, the first `count` of them; the painter alone asks for them */
  sides: readonly Side[];
  count: number;
}
const MANY = 8;
export const newSlip = (): Slip => ({
  height: 0,
  sides: Array.from({ length: MANY }, () => ({
    ...{
      t: -9,
      wide: NARROW,
      nx: 0,
      ny: 0,
      mound: false,
      ramp: 0,
      level: 0,
      stone: 0,
      weak: 0,
      left: 1,
      held: 0,
      horn: 0,
      body: 0,
    },
  })),
  count: 0,
});

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** The weights of the four tiles about a point `t` between the middle two (a cubic B-spline), and how they change. */
function weights(t: number, out: Float64Array, change: Float64Array) {
  const s = 1 - t;
  out[0] = (s * s * s) / 6;
  out[1] = (3 * t * t * t - 6 * t * t + 4) / 6;
  out[2] = (3 * s * s * s - 6 * s * s + 4) / 6;
  out[3] = (t * t * t) / 6;
  change[0] = (-s * s) / 2;
  change[1] = (3 * t * t - 4 * t) / 2;
  change[2] = (4 * s - 3 * s * s) / 2;
  change[3] = (t * t) / 2;
}
const across = new Float64Array(4),
  along = new Float64Array(4),
  dAcross = new Float64Array(4),
  dAlong = new Float64Array(4);

/** How far the crest is off the line between the levels at world point (wx, wy), in the mask's measure. */
function swing(wx: number, wy: number) {
  // a long bow, and a shorter one on it
  const bow =
      (surfaceNoise(wx / 4.3 + 4.7, wy / 4.3 - 2.2, 5421) - 0.5) * 1.25 +
      // (a stretch of it runs calm, the next is torn)
      (surfaceNoise(wx / 1.7 - 3.1, wy / 1.7 + 6.4, 5423) - 0.5) *
        (0.1 + 0.8 * unit((surfaceNoise(wx / 3.1 + 8, wy / 3.1, 5429) - 0.35) / 0.3)),
    // and no stretch of it is straight
    fine =
      (surfaceNoise(wx / 0.7 + 2.3, wy / 0.7 - 5.1, 5427) - 0.5) *
      (0.06 + 0.26 * unit((surfaceNoise(wx / 2.3 - 5, wy / 2.3 + 2, 5431) - 0.45) / 0.2)),
    // where it has slid down the crest stands back
    slump = unit((surfaceNoise(wx / 1.9 + 9, wy / 1.9 + 3, 5425) - 0.62) / 0.36) * 0.26;
  return Math.max(-MOST, Math.min(MOST, bow + fine - slump));
}

/** Tiles a face of stone is wide. */
const STONE = 0.26;
/** Where the desert's own rock is near: it lasts for some tiles. */
const rockNear = (wx: number, wy: number) =>
  surfaceNoise(wx / 5.2 + 22.33, wy / 5.2 + 12.45, 5441) * 0.8 +
  surfaceNoise(wx / 1.6, wy / 1.6, 5447) * 0.2;
/** Every second bed of the rock is hard: its step is a wall all along. The one between is stone here and sand there. */
const firmAt = (near: number, level: number) => unit((near - (level & 1 ? 0.46 : -0.2)) / 0.06);
/** How much of the step up to `level` at world point (wx, wy) is a wall of the desert's own rock, 0 to 1. */
export const stoneAt = (wx: number, wy: number, level: number) => firmAt(rockNear(wx, wy), level);
/** Points a tile at which how the crests swing and how wide the faces are is worked out; between them it runs on. */
const FINE = 4,
  KEPT = 8192,
  keptX = new Int32Array(KEPT).fill(0x7fffffff),
  keptY = new Int32Array(KEPT),
  kept = new Float64Array(KEPT * 4);
function knot(x: number, y: number) {
  const k = (Math.imul(x, 73) ^ Math.imul(y, 1259)) & (KEPT - 1);
  if (keptX[k] !== x || keptY[k] !== y) {
    const wx = x / FINE,
      wy = y / FINE;
    keptX[k] = x;
    keptY[k] = y;
    kept[k * 4] = swing(wx, wy);
    kept[k * 4 + 2] = unit((surfaceNoise(wx / 2.3 + 3.85, wy / 2.3 + 24.9, 5429) - 0.52) / 0.14);
    kept[k * 4 + 3] = rockNear(wx, wy);
    kept[k * 4 + 1] =
      NARROW +
      (BROAD - NARROW) * unit((surfaceNoise(wx * 0.6 + 9, wy * 0.6 - 4, 5427) - 0.3) / 0.4);
  }
  return k * 4;
}
let swung = 0,
  broad = 0,
  slid = 0,
  firm = 0;
/** `swing`, how wide a face is and how much of a ramp at world point (wx, wy), into `swung`, `broad` and `slid`. */
function courseAt(wx: number, wy: number) {
  const x = Math.floor(wx * FINE),
    y = Math.floor(wy * FINE),
    u = wx * FINE - x,
    v = wy * FINE - y;
  swung = broad = slid = firm = 0;
  for (let q = 0; q < 4; q++) {
    const share = (q & 1 ? u : 1 - u) * (q > 1 ? v : 1 - v);
    if (!share) continue;
    const k = knot(x + (q & 1), y + (q >> 1));
    swung += kept[k] * share;
    broad += kept[k + 1] * share;
    slid += kept[k + 2] * share;
    firm += kept[k + 3] * share;
  }
}

/**
 * The slip at (u, v) of the cell between the centres of tiles (i, j) and (i + 1, j + 1); `lo` and `hi`
 * are the least and the most of its four levels, (wx, wy) the point in the world.
 */
export function slipAt(
  tiles: Uint8Array,
  hold: Float32Array,
  w: number,
  h: number,
  i: number,
  j: number,
  u: number,
  v: number,
  lo: number,
  hi: number,
  wx: number,
  wy: number,
  out: Slip,
  /** the faces round the point are asked for too */
  look = false,
): Slip {
  const mineAt = (v < 0.5 ? j : j + 1) * w + (u < 0.5 ? i : i + 1),
    own = tiles[mineAt],
    du = u < 0.5 ? u : u - 1,
    dv = v < 0.5 ? v : v - 1,
    r = Math.hypot(du, dv);
  out.height = own;
  out.count = 0;
  // a step near a level cell can still reach into it
  let from = lo,
    to = hi;
  for (let b = -1; b < 3; b++)
    for (let a = -1; a < 3; a++) {
      const l =
        tiles[Math.max(0, Math.min(h - 1, j + b)) * w + Math.max(0, Math.min(w - 1, i + a))];
      if (l < from) from = l;
      if (l > to) to = l;
    }
  if (from === to) return out;
  if (!look && r <= OWN && hold[mineAt * HOLD + 2]) return out;
  const q = hold[mineAt * HOLD + 2] ? Math.min(1, (r - OWN) / (SHARED - OWN)) : 1,
    shared = q * q * (3 - 2 * q),
    dShared = r > 1e-6 ? (6 * q * (1 - q)) / (SHARED - OWN) / r : 0;
  courseAt(wx, wy);
  const stray = swung,
    near = firm,
    loose = broad,
    given = slid;
  weights(u, across, dAcross);
  weights(v, along, dAlong);

  const k = (j * w + i) * HOLD,
    row = w * HOLD,
    // eased, so that it runs on over the lines between the cells
    su = u * u * (3 - 2 * u),
    sv = v * v * (3 - 2 * v),
    held = (n: number) =>
      (hold[k + n] * (1 - su) + hold[k + HOLD + n] * su) * (1 - sv) +
      (hold[k + row + n] * (1 - su) + hold[k + row + HOLD + n] * su) * sv,
    calm = stray * held(0),
    gain = held(1),
    g00 = hold[k + 1],
    g10 = hold[k + HOLD + 1],
    g01 = hold[k + row + 1],
    g11 = hold[k + row + HOLD + 1],
    gainX = 6 * u * (1 - u) * ((g10 - g00) * (1 - sv) + (g11 - g01) * sv),
    gainY = 6 * v * (1 - v) * ((g01 - g00) * (1 - su) + (g11 - g10) * su);
  const middle = unit((0.44 - r) / 0.4),
    weak = held(3);
  let sum = from;
  for (let l = from + 1; l <= to; l++) {
    let mask = 0,
      mx = 0,
      my = 0;
    for (let b = 0; b < 4; b++) {
      const row = Math.max(0, Math.min(h - 1, j - 1 + b)) * w;
      for (let a = 0; a < 4; a++) {
        if (tiles[row + Math.max(0, Math.min(w - 1, i - 1 + a))] < l) continue;
        mask += across[a] * along[b];
        mx += dAcross[a] * along[b];
        my += across[a] * dAlong[b];
      }
    }

    const mine = own >= l ? 1 : 0,
      // it swings about the line and never leaves the cells the line is in
      e = Math.min(1, Math.abs(mask - 0.5) / REACH),
      free = 1 - e * e * (3 - 2 * e),
      turn = Math.max(0.25, 1 - (calm * Math.sign(mask - 0.5) * 6 * e * (1 - e)) / REACH),
      bent = mask - 0.5 + calm * free,
      off = 0.5 + bent * gain - mine,
      m = mine + off * shared,
      gx = (mx * turn * gain + bent * gainX) * shared + off * dShared * du,
      gy = (my * turn * gain + bent * gainY) * shared + off * dShared * dv,
      g = Math.hypot(gx, gy),
      // behind a hill, seen from the camera, it is long and round
      stone = firmAt(near, l),
      ramp = Math.max(given * (1 - stone), weak),
      face = (loose + (RAMP - loose) * ramp) * (1 - stone) + STONE * stone,
      behind = (1 - stone) * unit(((gx + gy) / Math.max(1e-6, g) - 0.1) / 0.6),
      wide = face + (Math.max(face, REAR) - face) * behind,
      // it is as wide wherever the ground about lets it
      t =
        (m - 0.5) / (Math.max(0.6, Math.min(2.6, g)) * wide) +
        0.5 +
        // the middle of a tile is its own, however the crest comes near it
        (mine - 0.5) * middle;
    // a face lies at one angle, and only at its foot a little less
    sum += t <= 0 ? 0 : t >= 1 ? 1 : t * (0.78 + 0.22 * t);
    if (look && t < 3 && out.count < MANY) {
      const s = out.sides[out.count++];
      // what holds the tile's own level bends the slope alone: what has slid runs straight on over it
      const plain = Math.hypot(mx, my),
        down = 1 - unit(t),
        px = plain > 1e-6 ? mx / plain : 0,
        py = plain > 1e-6 ? my / plain : 0,
        back = (1 - stone) * unit((px + py - 0.1) / 0.6),
        own = face + (Math.max(face, REAR) - face) * back,
        far = bent / (Math.max(0.6, Math.min(1.5, plain * turn)) * own) + 0.5;
      s.wide = wide + (own - wide) * down;
      s.t = t + (Math.min(far, 1) - t) * down;
      s.nx = g > 1e-6 ? gx / g : 0;
      s.ny = g > 1e-6 ? gy / g : 0;
      s.nx += (px - s.nx) * down;
      s.ny += (py - s.ny) * down;
      s.mound = false;
      s.ramp = ramp;
      s.level = l;
      s.stone = stone;
      s.weak = weak;
      s.left = unit((Math.min(mask, 1 - mask) - 0.03) / 0.2);
      s.held = middle;
      s.horn = s.body = 0;
    }
  }
  out.height = sum;
  return out;
}

/**
 * The levels `tiles` with every hill one tile large taken down to the highest ground about it, where
 * `sandy`: such a hill is a mound on top of that (moundAt).
 */
export function withoutMounds(tiles: Uint8Array, sandy: Uint8Array, w: number, h: number) {
  const out = tiles.slice();
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const k = y * w + x;
      if (!sandy[k] || !tiles[k]) continue;
      // one that touches another by a corner alone is one too
      const most = Math.max(tiles[k - 1], tiles[k + 1], tiles[k - w], tiles[k + w]);
      if (most < tiles[k]) out[k] = most;
    }
  return out;
}
/** Numbers a tile in `holdOf`'s list. */
const HOLD = 4;
/**
 * How each tile of `tiles` holds the crests about it, four numbers a tile: how freely they swing there,
 * how much steeper the mask is made, 1 where the mask alone would lose the tile's own level, and 1 at the
 * tip of a spur. A corner, a ridge or a gully one tile wide keeps its form by them.
 */
export function holdOf(tiles: Uint8Array, w: number, h: number) {
  const out = new Float32Array(w * h * HOLD);
  for (let k = 0; k < w * h; k++) out.set([1, 1, 0, 0], k * HOLD);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const k = y * w + x,
        own = tiles[k];
      // the share of the ground about it that is as high, and that is higher, as the mask has it at its middle
      let same = 0,
        higher = 0;
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const v = tiles[k + a + b * w],
            s = ((a ? 1 : 4) * (b ? 1 : 4)) / 36;
          if (v >= own) same += s;
          if (v > own) higher += s;
        }
      const room = Math.min(own ? same - 0.5 : 0.5, 0.5 - higher);
      const swings = Math.max(0, Math.min(1, (room - 0.06) / 0.27)),
        e = Math.min(1, Math.max(0, room) / REACH),
        // what the widest swing leaves of it
        left = room - MOST * swings * (1 - e * e * (3 - 2 * e));
      out[k * HOLD] = swings;
      out[k * HOLD + 1] = Math.max(1, Math.min(7, 0.23 / Math.max(0.01, left)));
      out[k * HOLD + 2] = left < 0.036 ? 1 : 0;
      // the tip of a spur: it goes on to one side alone, and all else about it is lower
      const sides = [tiles[k - 1], tiles[k + 1], tiles[k - w], tiles[k + w]],
        lower = sides.filter((v) => v < own).length;
      let even = true;
      for (let b = -w; b <= w; b += w)
        for (let a = -1; a <= 1; a++) {
          const v = tiles[k + a + b];
          if (v !== own && v !== own - 1) even = false;
        }
      out[k * HOLD + 3] = lower === 3 && even ? 1 : 0;
    }
  return out;
}
/** A low crescent of sand: how it is turned, how long its back is, how broad it is, where its crest lies and how far that bends. */
interface Crescent {
  cos: number;
  sin: number;
  back: number;
  half: number;
  crest: number;
  bend: number;
  lee: number;
}
const crescent: Crescent = {
  cos: 1,
  sin: 0,
  back: 0.7,
  half: 0.6,
  crest: 0.14,
  bend: 0.5,
  lee: 0.3,
};
/** The crescent on world tile (x, y): no two have one size and one turn. */
function crescentOf(x: number, y: number, small: boolean, out: Crescent) {
  const roll = (n: number) => hash2(x * 3 + n, y * 3 - n, small ? 5449 : 5443),
    // its steep side lies away from the sun, to the right and toward the viewer
    turn = -0.35 + (roll(1) - 0.5) * 1.9,
    size = small ? 0.58 : 0.55 + 0.7 * roll(7);
  out.cos = Math.cos(turn);
  out.sin = Math.sin(turn);
  out.back = (0.6 + 0.3 * roll(2)) * size;
  // a crescent: its crest bends forward at both ends into horns
  out.half = (0.6 + 0.34 * roll(3)) * size;
  // (the middle of its tile lies on it, at the tile's own level)
  out.crest = 0.07 + 0.08 * roll(4);
  out.bend = (0.75 + 0.55 * roll(5)) / size;
  out.lee = (0.2 + 0.1 * roll(6)) * (small ? 0.8 : 1);
}
/** Reads crescent `c` at (du, dv) from its middle into `out`; returns how high the point is, 0 to 1. */
function onCrescent(c: Crescent, du: number, dv: number, out: Slip | null) {
  // along the wind, and across it
  const p = du * c.cos + dv * c.sin,
    q = dv * c.cos - du * c.sin,
    side = unit((c.half - Math.abs(q)) / (c.half - 0.08)),
    // one horn has run further ahead than the other
    down = p - c.crest - c.bend * (q > 0 ? 1.3 : 0.55) * q * q;
  if (out && Math.abs(q) < c.half && p > -c.back && down < 2.4 * c.lee && out.count < MANY) {
    const s = out.sides[out.count++];
    s.mound = true;
    s.ramp = s.held = s.stone = s.weak = 0;
    s.left = 1;
    s.t = 1 - down / c.lee;
    s.wide = c.lee;
    // it runs out into its horns
    s.horn = unit((c.half - Math.abs(q)) / (c.half * 0.75));
    s.body = down < 0 ? unit((p + c.back) / c.back) * side : 0;
    s.nx = -c.cos;
    s.ny = -c.sin;
  }
  return (
    side *
    unit((p + c.back) / (c.back - 0.05)) *
    (down <= 0 ? 1 : Math.max(0, 1 - down / Math.max(0.14, c.lee * (0.4 + 0.6 * side))))
  );
}
/** Lays the mound of the tile (du, dv) tiles behind the point, `rise` levels high, over the ground in `out`. */
export function moundAt(
  du: number,
  dv: number,
  rise: number,
  wx: number,
  wy: number,
  out: Slip,
  look = false,
  /** the ground about it is level, and there is room for a second one at its side */
  room = true,
) {
  const x = Math.round(wx - du),
    y = Math.round(wy - dv);
  crescentOf(x, y, false, crescent);
  const { half, back } = crescent;
  if (Math.abs(du) < 1 && Math.abs(dv) < 1) out.height += rise * onCrescent(crescent, du, dv, null);
  if (!look) return;
  // some have a small one at their side that has nearly joined them; it is painted only
  const lot = hash2(x, y, 5441);
  const own = { ...crescent };
  if (room && lot < 0.4) {
    const way = lot < 0.2 ? 1 : -1,
      // ahead of it, or behind
      on = (hash2(x, y, 5447) - 0.6) * 1.5 * back,
      off = way * half * (0.8 + 0.35 * hash2(x, y, 5448)),
      cx = -crescent.sin * off + crescent.cos * on,
      cy = crescent.cos * off + crescent.sin * on;
    crescentOf(x, y, true, crescent);
    onCrescent(crescent, du - cx, dv - cy, out);
  }
  onCrescent(own, du, dv, out);
}

type RGB = readonly [number, number, number];
interface Tones {
  /** under the crest, halfway down, at the foot: on the side away from the sun */
  deep: RGB;
  shade: RGB;
  foot: RGB;
  crest: RGB;
  /** sand that has slid out over the ground below */
  fan: RGB;
}
const WARM: Tones = {
    deep: [158, 101, 57],
    shade: [191, 132, 78],
    foot: [221, 168, 106],
    crest: [255, 242, 204],
    fan: [240, 202, 140],
  },
  COLD: Tones = {
    deep: [126, 102, 84],
    shade: [160, 134, 108],
    foot: [192, 166, 134],
    crest: [250, 242, 220],
    fan: [226, 204, 166],
  };
/** Tiles the bright line of a crest is wide. */
const LINE = 0.03;

/** What a face of sand is at `k` down it (0 at the crest, 1 at the foot): darkest right under the crest. */
export function faceTone(k: number, away: number, cold: number, out: number[]) {
  const q = Math.min(1, k * 1.15),
    dark = 1 - q;
  for (let c = 0; c < 3; c++) {
    const at = (t: Tones) =>
      q < 0.5
        ? t.deep[c] + (t.shade[c] - t.deep[c]) * q * 2
        : t.shade[c] + (t.foot[c] - t.shade[c]) * (q - 0.5) * 2;
    out[c] = at(WARM) + (at(COLD) - at(WARM)) * cold;
    // the side to the sun lies in the light the ground throws back
    const lit = WARM.fan[c] + (COLD.fan[c] - WARM.fan[c]) * cold;
    out[c] += (lit * (1 - 0.1 * dark) - out[c]) * (1 - away);
  }
}
/** The fine marks that run down a face from crest point (cx, cy): -1 to 1. */
const slideAt = (cx: number, cy: number) =>
  (surfaceNoise(cx * 9, cy * 9, 5431) - 0.5) * 0.9 +
  (surfaceNoise(cx * 23, cy * 23, 5433) - 0.5) * 0.8 +
  (surfaceNoise(cx * 51, cy * 51, 5434) - 0.5) * 0.7;
/** The slides: how much of one comes down under crest point (cx, cy), 0 to 1. They are of many widths. */
const tongueAt = (cx: number, cy: number) =>
  unit(
    (surfaceNoise(cx * 2.3 + 5, cy * 2.3 - 5, 5435) * 0.68 +
      surfaceNoise(cx * 5.1 - 3, cy * 5.1 + 3, 5437) * 0.32 -
      0.36) /
      0.3,
  );

const tone = [0, 0, 0];
/** A face of sand to paint: what `paintFace` is asked for. */
export interface Face {
  /** tiles below the crest, and tiles from there to the foot */
  down: number;
  wide: number;
  /** the crest above the point, and the way along it, unit length */
  /** how far along the crest the point is, tiles */
  along?: number;
  /** how far along the crest what lies a tile down the face has come from higher up the picture */
  slant?: number;
  cx: number;
  cy: number;
  tx: number;
  ty: number;
  /** 1 on the side away from the sun, 0 on the side to it */
  away: number;
  /** how much of the face there is: it fades to 0 where a ridge runs out */
  share: number;
}
export const face: Face = { down: 0, wide: 1, cx: 0, cy: 0, tx: 1, ty: 0, away: 1, share: 1 };
/** How near map point (x, y) is to the tip of a thin spur of the sand desert, 0 to 1 (`holdOf`). */
export function spurAt(hold: Float32Array, w: number, x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j,
    k = j * w + i,
    at = (n: number) => hold[n * HOLD + 3] || 0;
  if (i < 0 || j < 0) return 0;
  return (
    (at(k) * (1 - u) + at(k + 1) * u) * (1 - v) + (at(k + w) * (1 - u) + at(k + w + 1) * u) * v
  );
}
/** Tiles along a crest from one place where a slide may begin to the next. */
const SLIDES = 0.085;
/**
 * How the slides of a long face are turned at `along` tiles of its crest and `down` tiles below it, on a face `wide`
 * tiles high: 1 on a flank in the light, -1 on one in shade. Each begins narrow at the crest and widens downward,
 * and where two lie over each other the higher one is seen.
 */
export function slideTilt(along: number, down: number, wide: number) {
  const n = Math.floor(along / SLIDES);
  let most = 0,
    tilt = 0;
  for (let i = n - 5; i <= n + 5; i++) {
    if (hash2(i, 1, 5503) > 0.66) continue;
    const size = 0.45 + 0.35 * hash2(i, 2, 5503) + 0.7 * hash2(i, 3, 5503) ** 3,
      long = wide * Math.min(1.02, size),
      half = 0.012 + down * (0.14 + 0.24 * hash2(i, 4, 5503)),
      l = (along - (i + hash2(i, 5, 5503)) * SLIDES) / half;
    if (l <= -1 || l >= 1) continue;
    const e = down / (long * (1 - 0.2 * l * l));
    if (e >= 1) continue;
    const high = half * (1 - l * l) * (1 - e * e);
    if (high <= most) continue;
    most = high;
    tilt = l * Math.min(1, down * 9) * (1 - e) ** 0.5 * Math.min(1, (1 - Math.abs(l)) * half * 34);
  }
  return tilt;
}
/**
 * Paints a face of sand over `color`: darkest right under the crest, lighter and warmer downward, with
 * slides of many widths that come down it, each to a length of its own, and a heap in the light at its foot. `soft` is how wide a pixel is, tiles, `matter` the grain of
 * the ground, `cold` 1 in winter.
 */
export function paintFace(color: number[], f: Face, soft: number, matter: number, cold: number) {
  const { down, wide, away } = f;
  if (down < -soft || f.share <= 0) return;
  const q = down / wide;
  if (q >= 1.75) return;
  // sand runs down the picture as well as off the crest: where on the crest it came from
  const run = Math.max(0, down) * (f.slant ?? 0),
    cx = f.cx - f.tx * run,
    cy = f.cy - f.ty * run,
    tongue = tongueAt(cx, cy),
    fine = slideAt(cx, cy),
    // each slide has gone as far as it would
    reach = 1.02 + 0.24 * tongue + 0.03 * fine,
    g = Math.max(0, q) / reach;
  if (g >= 1) {
    // a narrow shade where the heap meets the ground
    const k = 1 - ((g - 1) * reach * wide) / 0.07;
    if (k > 0)
      for (let c = 0; c < 3; c++)
        color[c] +=
          (WARM.shade[c] + (COLD.shade[c] - WARM.shade[c]) * cold - color[c]) * 0.42 * k * f.share;
    return;
  }
  // one flank of a slide is turned to the light and one away
  const flank =
      f.along === undefined ? 0 : slideTilt(f.along - run, Math.max(0, down), wide * reach),
    heap = unit((g - 0.66 + 0.1 * fine) / 0.2);
  faceTone(Math.max(0, Math.min(1, 0.04 + g * 0.76)), away, cold, tone);
  const cover =
      f.share *
      Math.min(1, ((1 - g) * reach * wide) / (soft * 1.6)) *
      Math.max(0, Math.min(1, down / soft + 0.5)),
    relief = (flank * 46 * (1 - 0.5 * heap) + fine * 10 * (1 - 0.5 * g)) * (0.45 + 0.55 * away);
  for (let c = 0; c < 3; c++) {
    // what has come to rest at the foot lies in the light
    tone[c] += (WARM.fan[c] + (COLD.fan[c] - WARM.fan[c]) * cold + 4 - tone[c]) * 0.7 * heap;
    color[c] += (tone[c] + matter * 0.95 + relief * (c === 2 ? 0.8 : 1) - color[c]) * cover;
  }
}
/** Lays the light on a crest over `color`, `off` tiles from it, as much as `share` says. */
export function lightCrest(
  color: number[],
  off: number,
  share: number,
  soft: number,
  cold: number,
) {
  const wide = Math.max(LINE, soft),
    line = 1 - Math.abs(off - wide * 0.4) / wide;
  if (line <= 0) return;
  const k = share * unit(line * 1.4) * Math.min(1, LINE / soft + 0.35);
  for (let c = 0; c < 3; c++)
    color[c] += (WARM.crest[c] + (COLD.crest[c] - WARM.crest[c]) * cold - color[c]) * k;
}

/** Paints the faces of `slip` over `color` at world point (wx, wy), as much as `share` says; the rest as for `paintFace`. */
export function lightSlip(
  color: number[],
  slip: Slip,
  share: number,
  wx: number,
  wy: number,
  soft: number,
  matter: number,
  cold: number,
) {
  // the ground before a face first, and what lies on the point last
  for (const on of [false, true])
    for (let k = 0; k < slip.count; k++) {
      const s = slip.sides[k];
      if (s.t > 0 === on) lightSide(color, s, share, wx, wy, soft, matter, cold);
    }
}
function lightSide(
  color: number[],
  s: Side,
  share: number,
  wx: number,
  wy: number,
  soft: number,
  matter: number,
  cold: number,
) {
  // a step's own face, lip and shade are in sandEdge.ts, which knows how much of it the camera sees
  if (!s.mound) return;
  const { t, wide } = s,
    // tiles above the crest; below 0 down the face and on over the ground before its foot
    over = (t - 1) * wide;
  // its back climbs gently into the light
  if (s.body > 0) {
    const k = s.body * (0.1 + 0.3 * unit(1 - over / 0.6)) * share;
    for (let c = 0; c < 3; c++)
      color[c] += (WARM.crest[c] + (COLD.crest[c] - WARM.crest[c]) * cold - 6 - color[c]) * k;
  }
  if (s.horn <= 0 || share <= 0) return;
  // the short steep side lies inside the horns. Sand has drifted over half of it: the shade is a narrow sickle
  // under the crest that thins out into the ground before it
  const drift = surfaceNoise(wx * 2.1 + 3, wy * 2.1, 5511),
    g = -over / (wide * s.horn * (0.5 + 0.9 * drift) + 0.02);
  if (over < 0 && g < 1) {
    const k = share * unit(s.horn * 1.3) * 0.66 * (1 - g) ** 1.3 * Math.min(1, -over / soft);
    for (let c = 0; c < 3; c++)
      color[c] *= 1 - k * (cold > 0.5 ? [0.46, 0.46, 0.42] : [0.32, 0.46, 0.6])[c];
  }
  lightCrest(color, over, share * 0.34 * s.horn, soft, cold);
}
