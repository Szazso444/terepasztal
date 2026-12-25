/**
 * The form of the red country's rock: how a step between two levels of the mesa is broken into
 * buttresses, clefts, hard and soft layers and a skirt of fallen stone. terrainRelief.ts reads the
 * height from here on the mesa's tiles, so all that stands on the ground and all that asks where
 * the ground is agrees with what mesaRock.ts paints.
 *
 * A tile's centre always lies at the tile's own level; the wall wanders only between two centres.
 * Everything is a function of the world's position, the four levels round it and nothing else, so
 * neighbouring cells meet exactly.
 */
import { hash2 } from '../engine/rng';

/**
 * How the rock looks:
 *  - A: broad buttresses with deep clefts between them, their layers nearly flush
 *  - B: hard layers that stand out as ledges over soft ones, few clefts
 *  - C: narrow flutes over a long skirt of rubble, worn slopes
 */
export type MesaLook = 'A' | 'B' | 'C';
export const MESA_LOOK: MesaLook = 'A';

export interface CliffForm {
  /** what a TILES-wide stretch holds: great buttresses, columns in them, small facets on those */
  blocks: number;
  columns: number;
  facets: number;
  /** tiles a buttress stands out or back, and the cleft beside it cuts in */
  bulk: number;
  /** tiles the wall's line swings, and a column stands out or back, leans, and swells */
  swing: number;
  stand: number;
  lean: number;
  swell: number;
  chip: number;
  /** tiles a cleft cuts in, and how wide it is against its column */
  cut: number;
  gap: number;
  /** tiles across the slope of half a level of wall */
  slope: number;
  /** how far each half level stands out, in tiles, from the ground up and over again */
  layers: readonly number[];
  /** how high the skirt climbs against the wall, and how rough it is */
  skirt: number;
  rubble: number;
}
export const CLIFF_FORMS: Readonly<Record<MesaLook, CliffForm>> = {
  A: {
    blocks: 15,
    bulk: 0.15,
    columns: 38,
    facets: 92,
    swing: 0.27,
    stand: 0.11,
    lean: 0.3,
    swell: 0.05,
    chip: 0.03,
    cut: 0.12,
    gap: 0.13,
    slope: 0.045,
    layers: [0.05, 0.03, 0.015, -0.01, -0.02, -0.035],
    skirt: 0.42,
    rubble: 3.4,
  },
  B: {
    blocks: 11,
    bulk: 0.1,
    columns: 24,
    facets: 70,
    swing: 0.2,
    stand: 0.05,
    lean: 0.12,
    swell: 0.03,
    chip: 0.03,
    cut: 0.05,
    gap: 0.06,
    slope: 0.03,
    layers: [0.13, 0.13, 0.05, 0.05, -0.05, -0.05],
    skirt: 0.3,
    rubble: 2.4,
  },
  C: {
    blocks: 18,
    bulk: 0.08,
    columns: 60,
    facets: 120,
    swing: 0.14,
    stand: 0.07,
    lean: 0.1,
    swell: 0.12,
    chip: 0.02,
    cut: 0.05,
    gap: 0.12,
    slope: 0.12,
    layers: [0.09, 0.05, 0.02, -0.01, -0.04, -0.06],
    skirt: 0.85,
    rubble: 2.2,
  },
};
/** The form in use. */
export const CLIFF: CliffForm = CLIFF_FORMS[MESA_LOOK];

/** The sheet of the wall's own shape repeats after this many tiles; texels to a tile. */
const TILES = 16,
  FINE = 40,
  SIDE = TILES * FINE;
/** The most the wall's line leaves the middle between two tiles, in tiles. */
export const MOST = 0.34;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** Value noise over the sheet, `n` cells to a side, that repeats with it. */
function swell(x: number, y: number, n: number, seed: number) {
  const a = (x / TILES) * n,
    b = (y / TILES) * n,
    i = Math.floor(a),
    j = Math.floor(b),
    u = unit(a - i),
    v = unit(b - j),
    at = (p: number, q: number) => hash2(wrap(i + p, n), wrap(j + q, n), seed);
  return (
    (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v - 0.5
  );
}
/** The two nearest of a scatter of points, `n` cells to a side: distances in cells, and the nearest. */
const near = { d1: 0, d2: 0, dx: 0, dy: 0, id: 0 };
function cells(x: number, y: number, n: number, seed: number) {
  const a = (x / TILES) * n,
    b = (y / TILES) * n,
    i = Math.floor(a),
    j = Math.floor(b);
  near.d1 = near.d2 = 9;
  for (let q = -1; q <= 1; q++)
    for (let p = -1; p <= 1; p++) {
      const ci = wrap(i + p, n),
        cj = wrap(j + q, n),
        dx = a - (i + p + 0.15 + 0.7 * hash2(ci, cj, seed)),
        dy = b - (j + q + 0.15 + 0.7 * hash2(ci, cj, seed + 1)),
        d = Math.hypot(dx, dy);
      if (d < near.d1) {
        near.d2 = near.d1;
        near.d1 = d;
        near.dx = dx;
        near.dy = dy;
        near.id = cj * n + ci;
      } else if (d < near.d2) near.d2 = d;
    }
  return near;
}

/** Four numbers a texel: tiles the wall stands out, how deep in a cleft, the column's tone, rubble. */
let sheet: Float32Array | null = null;
function draw() {
  const out = new Float32Array(SIDE * SIDE * 4),
    f = CLIFF,
    wide = TILES / f.columns;
  for (let j = 0; j < SIDE; j++)
    for (let i = 0; i < SIDE; i++) {
      const x = i / FINE,
        y = j / FINE,
        k = (j * SIDE + i) * 4,
        line = f.swing * 2 * (0.7 * swell(x, y, 6, 4001) + 0.5 * swell(x, y, 13, 4003)),
        // the buttresses are bent, so that none is a straight-sided block
        g = cells(x + 0.5 * swell(x, y, 24, 4005), y + 0.5 * swell(x, y, 24, 4007), f.blocks, 4006),
        great = 1 - unit((g.d2 - g.d1) / (1.1 * f.gap)),
        bulk = f.bulk * ((hash2(g.id, 7, 4008) - 0.5) * 2 - great),
        // some buttresses are one smooth face, others all columns
        broken = 0.4 + 0.6 * unit((hash2(g.id, 8, 4009) - 0.2) / 0.4),
        c = cells(x, y, f.columns, 4010),
        edge = c.d2 - c.d1,
        small = (1 - unit(edge / (2 * f.gap))) * broken,
        cleft = Math.max(great, 0.8 * small),
        turn = hash2(c.id, 5, 4013) * Math.PI * 2,
        column =
          f.stand * (hash2(c.id, 1, 4011) - 0.5) * 2 * broken +
          f.lean * wide * (c.dx * Math.cos(turn) + c.dy * Math.sin(turn)) +
          f.swell * (unit(edge / 0.7) - 0.6),
        tone = hash2(c.id, 2, 4012),
        s = cells(x, y, f.facets, 4020),
        chip = f.chip * (hash2(s.id, 3, 4021) - 0.5) * 2,
        r = cells(x, y, 78, 4030),
        stone = hash2(r.id, 4, 4031);
      out[k] = Math.max(-MOST, Math.min(MOST, line + bulk + column + chip - f.cut * small));
      out[k + 1] = cleft;
      out[k + 2] = tone;
      // a stone in two of five places, its top falling a little to one side
      out[k + 3] =
        stone > 0.6 ? unit((r.d2 - r.d1) / 0.16) * (0.35 + 1.6 * (stone - 0.6) - 0.25 * r.dy) : 0;
    }
  return out;
}

/** Reads channel `c` of the wall's shape at world point (wx, wy). */
export function cliffSheet(wx: number, wy: number, c: number) {
  const at = (sheet ??= draw()),
    x = wx * FINE,
    y = wy * FINE,
    i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j,
    i0 = wrap(i, SIDE),
    j0 = wrap(j, SIDE) * SIDE,
    i1 = i0 + 1 === SIDE ? 0 : i0 + 1,
    j1 = j0 + SIDE === SIDE * SIDE ? 0 : j0 + SIDE;
  return (
    (at[(j0 + i0) * 4 + c] * (1 - u) + at[(j0 + i1) * 4 + c] * u) * (1 - v) +
    (at[(j1 + i0) * 4 + c] * (1 - u) + at[(j1 + i1) * 4 + c] * u) * v
  );
}

/** World px an even ramp has to stand over the ground before fallen stone lies there: its skirt frays. */
export const skirtFrom = (wx: number, wy: number) =>
  Math.max(0, 4 + 14 * cliffSheet(wx * 0.45 + 3.3, wy * 0.45 + 8.1, 0));

/**
 * The height, in world px, at (u, v) of the cell between the centres of four tiles of levels `a`
 * (top left), `b` (right), `c` (below) and `d`; (wx, wy) is the point in the world and `step` the
 * world px a level is high.
 */
export function cliffHeight(
  a: number,
  b: number,
  c: number,
  d: number,
  u: number,
  v: number,
  wx: number,
  wy: number,
  step: number,
) {
  const lo = Math.min(a, b, c, d),
    hi = Math.max(a, b, c, d);
  if (lo === hi) return lo * step;
  const p = (1 - u) * (1 - v),
    q = u * (1 - v),
    r = (1 - u) * v,
    s = u * v,
    { layers, slope, skirt, rubble } = CLIFF,
    out = cliffSheet(wx, wy, 0) - 0.5;
  let sum = 0,
    share = -1,
    last = -1;
  for (let l = Math.floor(lo) + 1; l < hi + 1; l++) {
    // the share of this cell's corner tiles that stand this high: 0.5 is the middle of the bank
    const mask = (a >= l ? 1 : 0) | (b >= l ? 2 : 0) | (c >= l ? 4 : 0) | (d >= l ? 8 : 0);
    if (mask !== last) {
      last = mask;
      share = (mask & 1 ? p : 0) + (mask & 2 ? q : 0) + (mask & 4 ? r : 0) + (mask & 8 ? s : 0);
    }
    for (let n = 0; n < 2; n++) {
      const t = (share + out + layers[((l - 1) * 2 + n) % layers.length]) / slope + 0.5;
      if (t >= 1) sum += 0.5;
      else if (t > 0) sum += 0.5 * t;
    }
  }
  const wall = (lo + sum) * step,
    // what is missing to an even ramp: some at the foot of the wall, none at a centre
    ramp = (a * p + b * q + c * r + d * s) * step - wall;
  if (ramp <= 0) return wall;
  const short = ramp - skirtFrom(wx, wy);
  if (short <= 0) return wall;
  const lies = Math.min(1, short / 5);
  return (
    wall +
    Math.min(
      short,
      short * skirt * (0.75 + 0.5 * cliffSheet(wx * 0.37 + 3.3, wy * 0.37 + 8.1, 2)) +
        lies * rubble * cliffSheet(wx, wy, 3),
    )
  );
}
