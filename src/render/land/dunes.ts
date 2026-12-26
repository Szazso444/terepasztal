/**
 * The dunes of the desert: rows of sand ridges across the wind, painted on flat ground. Every row is
 * a string of ridges of its own, each with a crisp crest, a long lit side the wind has packed and a
 * short steep side in its own shade. The steep side is always equally steep, so a low ridge has a
 * narrow one and it runs out to a point where the ridge ends; the ends are blown ahead, as horns.
 *
 * All of it is a function of the world's position, so chunks meet, a map that grows moves nothing
 * and what the wind lifts off the crests (dunePlumes.ts) knows where they are. It is never a step of
 * the land: the ridges lie across the tiles, thin out to nothing and keep off the edge of a level.
 */
import { hash2 } from '../../engine/rng';

const DIAG = Math.SQRT1_2;
/** Where the wind that made them blows to, turned from the screen's right toward the viewer. */
const TURN = 0.5;
const COS = Math.cos(TURN),
  SIN = Math.sin(TURN);
/** The way to the sun over the ground, to the left and a little to the back. */
const SUN_A = -0.86 * COS - 0.5 * SIN,
  SUN_B = 0.86 * SIN - 0.5 * COS;

/** A row's ridges: tiles between two rows, along a ridge, its wander, how far its horns run ahead. */
interface Rows {
  gap: number;
  along: number;
  wander: number;
  horn: number;
  /** tiles its steep side and its long side reach, at full height */
  lee: number;
  back: number;
  seed: number;
}
export const GREAT: Rows = {
  gap: 6.4,
  along: 5,
  wander: 1.6,
  horn: 1.15,
  lee: 1.15,
  back: 4.4,
  seed: 4049,
};

/** Tiles a crest swings to either side. */
const SWING = 0.17;

/** Low crests on wide empty sand, a few together. */
export const LOW: Rows = {
  gap: 2.1,
  along: 2.6,
  wander: 0.9,
  horn: 0.5,
  lee: 0.3,
  back: 1.3,
  seed: 4057,
};

/** World point (wx, wy) along the wind and across it, in tiles. */
export function alongWind(wx: number, wy: number): [number, number] {
  const u = (wx - wy) * DIAG,
    v = (wx + wy) * DIAG;
  return [u * COS + v * SIN, v * COS - u * SIN];
}
/** The world point of (a, b). */
export function fromWind(a: number, b: number): [number, number] {
  const u = a * COS - b * SIN,
    v = a * SIN + b * COS;
  return [(u + v) * DIAG, (v - u) * DIAG];
}

/** A row's crest where a point is across the wind: how high, where along the wind, and how both change. */
export interface Crest {
  height: number;
  at: number;
  rise: number;
  bend: number;
}
export const newCrest = (): Crest => ({ height: 0, at: 0, rise: 0, bend: 0 });

/** Crest of row `n` at `b`; `power` (0 to 1) is how much the wind has heaped up there. */
export function crestAt(rows: Rows, n: number, b: number, power: number, out: Crest) {
  const { along, seed } = rows,
    q = b / along + hash2(n, 0, seed) * 8,
    i = Math.floor(q),
    t = q - i,
    s = t * t * (3 - 2 * t),
    ds = (6 * t * (1 - t)) / along,
    h0 = hash2(n, i, seed + 1),
    h1 = hash2(n, i + 1, seed + 1),
    // stretched, so that a ridge is whole in its middle and gone between two
    raw = (h0 + (h1 - h0) * s) * 1.9 - 0.42,
    // how a ridge runs is its own; what the wind heaps up less of is lower and fainter there, not torn
    whole = Math.max(0, Math.min(1, raw) * 1.5 - 0.5),
    height = whole * power * power * (3 - 2 * power),
    rise = raw < 1 && whole > 0 ? (h1 - h0) * ds * 2.85 * power : 0,
    p = b / (along * 1.35) + hash2(n, 1, seed) * 8,
    j = Math.floor(p),
    r = p - j,
    e = r * r * (3 - 2 * r),
    de = (6 * r * (1 - r)) / (along * 1.35),
    w0 = hash2(n, j, seed + 2),
    w1 = hash2(n, j + 1, seed + 2),
    low = 1 - whole,
    // no crest is ruled: it swings a little within its long bend
    turn = b * 1.45 + hash2(n, 2, seed) * 6.28;
  out.height = height;
  out.rise = rise;
  out.at =
    n * rows.gap +
    (w0 + (w1 - w0) * e - 0.5) * rows.wander +
    low * low * rows.horn +
    SWING * Math.sin(turn);
  out.bend =
    (w1 - w0) * de * rows.wander - 2 * low * rise * rows.horn + 1.45 * SWING * Math.cos(turn);
}

/** Tiles a steep side is wide: a low one is not much the narrower, it is only fainter. */
export const leeWide = (rows: Rows, height: number) => rows.lee * (0.4 + 0.6 * height);

/** What a point of the dunes is like. */
export interface DunePoint {
  /** how much of it is blown sand, 0 to 1 */
  sand: number;
  /** its light: 0 on the flat, up to 1 on a side that faces the sun, down to -1 in the shade */
  light: number;
  /** tiles behind a crest (above 0, on the steep side) or before one; far off: 9 */
  crest: number;
  /** the height of that crest */
  height: number;
  /** tiles beyond the foot of a steep side, 9 when far, and how high its crest is */
  foot: number;
  above: number;
}
export const newPoint = (): DunePoint => ({
  sand: 0,
  light: 0,
  crest: 9,
  height: 0,
  foot: 9,
  above: 0,
});
const c = newCrest(),
  behind = newCrest(),
  ahead = newCrest();
const copy = (from: Crest, to: Crest) => {
  to.height = from.height;
  to.at = from.at;
  to.rise = from.rise;
  to.bend = from.bend;
};

/** The point (a, b) along and across the wind among `rows`, where they are heaped up to `power`. */
export function duneAt(rows: Rows, a: number, b: number, power: number, out: DunePoint) {
  out.sand = 0;
  out.light = 0;
  out.crest = 9;
  out.height = 0;
  out.foot = 9;
  if (power <= 0.05) return;
  behind.height = ahead.height = 0;
  behind.at = -Infinity;
  ahead.at = Infinity;
  const last = Math.floor((a + rows.wander / 2) / rows.gap) + 1,
    first = Math.floor((a - rows.wander / 2 - rows.horn - rows.lee) / rows.gap);
  for (let n = first; n <= last; n++) {
    crestAt(rows, n, b, power, c);
    if (c.height <= 0.04) continue;
    if (c.at <= a) {
      if (c.at > behind.at) copy(c, behind);
    } else if (c.at < ahead.at) copy(c, ahead);
  }
  // the steep side of the crest behind
  const wide = leeWide(rows, behind.height),
    d = a - behind.at;
  if (behind.height > 0 && d < wide) {
    const k = d / wide,
      // hollow at its foot, where the sand runs out
      down = -(1 / rows.lee) * (1 - 0.55 * k * k),
      side = -down * behind.bend + behind.rise * (1 - k);
    out.sand = 1;
    // dark right under the crest, lighter downward, and no line where it runs out; none at the ends
    out.light =
      toSun(down * LEE, side * LEE) *
      Math.min(1, behind.height * 5) *
      (1.2 - 1.12 * k * Math.sqrt(k)) *
      // the edge itself is as wide as a pixel, so it is a line and no stair
      Math.min(1, d / EDGE);
    out.crest = d;
    out.height = behind.height;
    return;
  }
  if (behind.height > 0) {
    out.foot = d - wide;
    out.above = behind.height;
  }
  // the long side of the crest before it
  const run = (0.1 + 0.9 * Math.sqrt(ahead.height)) * rows.back,
    before = ahead.at - a;
  if (ahead.height > 0 && before < run) {
    const k = 1 - before / run,
      form = k * k * (1.6 - 0.6 * k),
      up = (ahead.height / run) * k * (3.2 - 1.8 * k),
      side = -up * ahead.bend + ahead.rise * form;
    // a low end lies thin on the ground and has little light of its own
    const body = Math.min(1, ahead.height * 3.4);
    out.sand = Math.min(1, k * 3.2) * body;
    out.light = toSun(up * BACK, side * BACK) * (0.35 + 0.65 * k) * body;
    out.crest = -before;
    out.height = ahead.height;
  }
}
/** Tiles over which the light turns at a crest. */
const EDGE = 0.024;
/** How strong the slopes of the two sides tell: the steep one is much the steeper. */
const LEE = 0.72,
  BACK = 2.9;
/** The light on a slope that climbs `da` along the wind and `db` across it, -1 to 1. */
function toSun(da: number, db: number) {
  const l = -(da * SUN_A + db * SUN_B);
  return l / Math.sqrt(1 + l * l * 0.8);
}
