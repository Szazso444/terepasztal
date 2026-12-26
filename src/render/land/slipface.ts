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
import { surfaceNoise } from '../terrainMaterials';

/** How far from a tile's middle (tiles) the ground is all its own, and where none of it is. */
const OWN = 0.08,
  SHARED = 0.46;
/** Tiles a face is wide, from the crest to the foot: the least and the most. */
const NARROW = 0.25,
  BROAD = 0.46;
/** A hill one tile large: tiles from its middle to where it begins to fall, and to its foot. */
const TOP = 0.17,
  ROUND = 0.66;

/** How far from a half the mask may be where the crest still swings. */
const REACH = 0.36;

export interface Slip {
  /** the height, in levels */
  height: number;
  /** where on the nearest face it lies: 0 at the foot, 1 at the crest, beyond them on level ground; -9 where none is near */
  t: number;
  /** tiles that face is wide */
  wide: number;
  /** a low round mound, which has no crest */
  mound: boolean;
  /** the way up it, unit length */
  nx: number;
  ny: number;
}
export const newSlip = (): Slip => ({ height: 0, t: -9, wide: NARROW, mound: false, nx: 0, ny: 0 });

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
  const bow = (surfaceNoise(wx / 3.4 + 4.7, wy / 3.4 - 2.2, 5421) - 0.5) * 1.7,
    // where it has slid down the crest stands back
    slump = unit((surfaceNoise(wx / 1.5 + 9, wy / 1.5 + 3, 5425) - 0.62) / 0.2) * 0.26;
  return Math.max(-0.42, Math.min(0.42, bow - slump));
}

/**
 * The slip at (u, v) of the cell between the centres of tiles (i, j) and (i + 1, j + 1); `lo` and `hi`
 * are the least and the most of its four levels, (wx, wy) the point in the world.
 */
export function slipAt(
  tiles: Uint8Array,
  stiff: Uint8Array,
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
): Slip {
  const own = tiles[(v < 0.5 ? j : j + 1) * w + (u < 0.5 ? i : i + 1)],
    du = u < 0.5 ? u : u - 1,
    dv = v < 0.5 ? v : v - 1,
    r = Math.hypot(du, dv);
  out.t = -9;
  out.mound = false;
  out.height = own;
  if (lo === hi) return out;
  if (r <= OWN) {
    // the ground just above a crest and just below a foot is asked for by the painter alone
    return out;
  }
  const q = Math.min(1, (r - OWN) / (SHARED - OWN)),
    shared = q * q * (3 - 2 * q),
    dShared = (6 * q * (1 - q)) / (SHARED - OWN) / r,
    stray = swing(wx, wy),
    wide =
      NARROW +
      (BROAD - NARROW) * unit((surfaceNoise(wx * 0.6 + 9, wy * 0.6 - 4, 5427) - 0.3) / 0.4);
  weights(u, across, dAcross);
  weights(v, along, dAlong);

  // a ridge or a gully one tile wide is not cut through by its own swing
  const k = j * w + i,
    held =
      (stiff[k] * (1 - u) + stiff[k + 1] * u) * (1 - v) +
      (stiff[k + w] * (1 - u) + stiff[k + w + 1] * u) * v,
    calm = stray * shared * (1 - 0.85 * held);
  let sum = lo,
    near = 9;
  for (let l = lo + 1; l <= hi; l++) {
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
      off = mask + calm * free - mine,
      m = mine + off * shared,
      gx = mx * turn * shared + off * dShared * du,
      gy = my * turn * shared + off * dShared * dv,
      g = Math.hypot(gx, gy),
      // it is as wide wherever the ground about lets it
      t = (m - 0.5) / (Math.max(0.6, Math.min(1.5, g)) * wide) + 0.5;
    // a face lies at one angle, and only at its foot a little less
    sum += t <= 0 ? 0 : t >= 1 ? 1 : t * (0.78 + 0.22 * t);
    if (Math.abs(t - 0.5) < near) {
      near = Math.abs(t - 0.5);
      out.t = t;
      out.wide = wide;
      out.nx = g > 1e-6 ? gx / g : 0;
      out.ny = g > 1e-6 ? gy / g : 0;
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
      let most = 0;
      for (let b = -w; b <= w; b += w)
        for (let a = -1; a <= 1; a++) if (a || b) most = Math.max(most, tiles[k + a + b]);
      if (most < tiles[k]) out[k] = most;
    }
  return out;
}
/** 1 on and beside every tile of `tiles` whose level ends on two sides that face each other: its crest stays in line. */
export function stiffOf(tiles: Uint8Array, w: number, h: number) {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const k = y * w + x,
        own = tiles[k];
      if (![1, w].some((d) => (tiles[k - d] - own) * (tiles[k + d] - own) > 0)) continue;
      for (const d of [0, 1, -1, w, -w]) out[k + d] = 1;
    }
  return out;
}
/** Lays the mound of the tile (du, dv) tiles behind the point, `rise` levels high, over the ground in `out`. */
export function moundAt(du: number, dv: number, rise: number, wx: number, wy: number, out: Slip) {
  const off = Math.hypot(du, dv) || 1e-6,
    foot = ROUND + 0.26 * (surfaceNoise(wx * 1.4, wy * 1.4, 5429) - 0.5),
    t = (foot - off) / (foot - TOP);
  if (t <= 0) return;
  out.t = t;
  out.wide = foot - TOP;
  out.mound = true;
  out.nx = -du / off;
  out.ny = -dv / off;
  out.height += rise * unit(t);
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
/** Tiles the bright line of the crest is wide, and the dark one of the foot. */
const LINE = 0.03,
  EDGE = 0.075;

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
/** The marks that slide down a face from crest point (cx, cy): -1 to 1. */
export const slideAt = (cx: number, cy: number) =>
  (surfaceNoise(cx * 8.5, cy * 8.5, 5431) - 0.5) * 1.5 +
  (surfaceNoise(cx * 21, cy * 21, 5433) - 0.5) * 1.1;
/** How far (tiles) sand has fanned out before the foot under crest point (cx, cy). */
export const fanAt = (cx: number, cy: number) =>
  0.02 + 0.13 * unit((surfaceNoise(cx * 1.9 + 5, cy * 1.9 - 5, 5435) - 0.36) / 0.34);

const EDGE_SHADE = [0.1, 0.145, 0.19],
  tone = [0, 0, 0];
/** Sand that has slid down a face and out over the ground, `beyond` tiles before its foot where it reaches `fan`. */
export function layFan(
  color: number[],
  beyond: number,
  fan: number,
  share: number,
  away: number,
  matter: number,
  cold: number,
) {
  if (beyond < fan) {
    const k = share * (0.85 - 0.25 * (beyond / fan));
    for (let c = 0; c < 3; c++) {
      const lit = WARM.fan[c] + (COLD.fan[c] - WARM.fan[c]) * cold;
      color[c] += (lit * (1 - 0.07 * away) + matter * 0.4 - color[c]) * k;
    }
  } else if (beyond < fan + EDGE) {
    // dark right at its edge, and gone within a hand
    const k = share * (1 - (beyond - fan) / EDGE) * away * away * Math.min(1, fan / 0.05);
    for (let c = 0; c < 3; c++) color[c] *= 1 - EDGE_SHADE[c] * k;
  }
}

/** Paints face `s` over `color` at world point (wx, wy), as much as `share` says; `matter` is the grain of the ground there, `cold` 1 in winter. */
export function lightSlip(
  color: number[],
  s: Slip,
  share: number,
  wx: number,
  wy: number,
  matter: number,
  cold: number,
) {
  if (s.t < -1) return;
  if (s.mound) {
    // round as it is it turns from the light to its shade without an edge
    const k = Math.min(1, s.t),
      slope = 4 * k * (1 - k),
      face = (s.nx - s.ny) / Math.SQRT2,
      dark = share * slope * unit(0.42 - face * 0.75),
      bright = share * slope * unit(face * 0.9 + 0.1) * 0.55,
      slide = slideAt(wx + s.nx * 0.3, wy + s.ny * 0.3) * slope;
    faceTone(0.3 + 0.5 * (1 - k) - 0.12 * slide, 1, cold, tone);
    for (let c = 0; c < 3; c++) {
      color[c] += (tone[c] + matter * 0.32 + slide * 7 - color[c]) * dark * 0.95;
      color[c] += (WARM.crest[c] + (COLD.crest[c] - WARM.crest[c]) * cold - 8 - color[c]) * bright;
    }
    return;
  }
  const { t, wide, nx, ny } = s,
    // tiles above the crest (below 0: down the face), and beyond the foot
    over = (t - 1) * wide,
    beyond = -t * wide;
  // the sun stands to the left and a little back: 1 on the side away from it
  const face = (nx - ny) / Math.SQRT2,
    away = 0.3 + 0.7 * unit(0.5 - face * 0.62);
  const crest = over > 0 ? 0 : over,
    cx = wx - nx * crest,
    cy = wy - ny * crest;
  if (over < 0 && beyond < 0) {
    const k = 1 - t,
      slide = slideAt(cx, cy) * (0.35 + 0.65 * Math.min(1, k * 2.2));
    faceTone(Math.max(0, Math.min(1, k + slide * 0.12)), away, cold, tone);
    // the grain of the sand, and lighter threads where it ran last
    const thread = matter * 0.32 + slide * (6 + 7 * away),
      cover = share * Math.min(1, -over / 0.012);
    for (let c = 0; c < 3; c++) color[c] += (tone[c] + thread - color[c]) * cover;
  } else if (over >= 0) {
    // the swept ground behind the crest climbs into the light
    const glow = share * 0.3 * unit(1 - over / 0.42);
    for (let c = 0; c < 3; c++)
      color[c] += (WARM.crest[c] + (COLD.crest[c] - WARM.crest[c]) * cold - 14 - color[c]) * glow;
  } else {
    // what slid down lies in fans, with an edge of its own
    // (behind a hill it is hidden)
    if (t > -0.8 && nx + ny < 0.5)
      layFan(
        color,
        beyond,
        fanAt(wx + nx * (beyond + wide), wy + ny * (beyond + wide)) * unit(0.9 - (nx + ny)),
        share,
        away,
        matter,
        cold,
      );
  }
  // the crest: one bright line
  const line = 1 - Math.abs(over - LINE * 0.35) / LINE;
  if (line > 0) {
    // it catches the light where it is sharp, and here and there the wind has rounded it
    const sharp = unit((surfaceNoise(wx * 0.9 + 3, wy * 0.9 + 8, 5437) - 0.3) / 0.3),
      k = share * unit(line * 1.7) * (0.12 + 0.8 * sharp) * (0.45 + 0.55 * away);
    for (let c = 0; c < 3; c++)
      color[c] += (WARM.crest[c] + (COLD.crest[c] - WARM.crest[c]) * cold - color[c]) * k;
  }
}
