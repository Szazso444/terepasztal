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
 *  - A: great faceted buttresses of very different width with a few deep clefts between them
 *  - B: hard layers that stand out as ledges over soft ones, few clefts
 *  - C: narrow flutes over a long skirt of rubble, worn slopes
 */
export type MesaLook = 'A' | 'B' | 'C';
export const MESA_LOOK: MesaLook = 'A';

export interface CliffForm {
  /**
   * Buttresses cut as blocks with flat faces (look A): how many a TILES-wide stretch holds, their
   * least and most half width in tiles, and how far a face turns from the line of the wall. Without
   * it the wall is folded into columns.
   */
  blocky?: { count: number; least: number; most: number; turn: number };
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
  /** the share of the columns whose top has broken off */
  fallen: number;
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
    blocky: { count: 15, least: 0.12, most: 1.25, turn: 0.72 },
    blocks: 15,
    bulk: 0,
    columns: 38,
    facets: 92,
    swing: 0.27,
    stand: 0,
    lean: 0,
    swell: 0,
    chip: 0,
    cut: 0.32,
    gap: 0.1,
    fallen: 0.3,
    slope: 0.04,
    layers: [0.075, 0.04, 0.015, -0.005, -0.015, -0.03],
    skirt: 0.5,
    rubble: 13,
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
    fallen: 0.1,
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
    fallen: 0.12,
    slope: 0.12,
    layers: [0.09, 0.05, 0.02, -0.01, -0.04, -0.06],
    skirt: 0.85,
    rubble: 2.2,
  },
};
/** The form in use. */
export const FORM: CliffForm = CLIFF_FORMS[MESA_LOOK];

/** The sheet of the wall's own shape repeats after this many tiles; texels to a tile (powers of two). */
const TILES = 16,
  FINE = 32,
  SIDE = TILES * FINE,
  MASK = SIDE - 1;
/** The most the wall's line leaves the middle between two tiles, in tiles. */
export const MOST = 0.34;
/** The most it lies back in a cleft or where its top broke off. */
export const INWARD = 0.37;
/** Tiles the upper part of a column that broke off lies behind its foot. */
const BROKEN = 0.2;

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
/** A scatter of points over the sheet, one in each of `n` x `n` cells: how far in each lies. */
interface Scatter {
  n: number;
  at: Float32Array;
}
function scatter(n: number, seed: number, stray = 0.7): Scatter {
  const at = new Float32Array(n * n * 2),
    least = (1 - stray) / 2;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      at[(j * n + i) * 2] = least + stray * hash2(i, j, seed);
      at[(j * n + i) * 2 + 1] = least + stray * hash2(i, j, seed + 1);
    }
  return { n, at };
}
/** The two nearest of a scatter's points: distances in cells, and the nearest one. */
const near = { d1: 0, d2: 0, dx: 0, dy: 0, id: 0 };
function cells(x: number, y: number, { n, at }: Scatter) {
  const a = (x / TILES) * n,
    b = (y / TILES) * n,
    i = Math.floor(a),
    j = Math.floor(b);
  near.d1 = near.d2 = 81;
  for (let q = -1; q <= 1; q++)
    for (let p = -1; p <= 1; p++) {
      const id = wrap(j + q, n) * n + wrap(i + p, n),
        dx = a - i - p - at[id * 2],
        dy = b - j - q - at[id * 2 + 1],
        d = dx * dx + dy * dy;
      if (d < near.d1) {
        near.d2 = near.d1;
        near.d1 = d;
        near.dx = dx;
        near.dy = dy;
        near.id = id;
      } else if (d < near.d2) near.d2 = d;
    }
  near.d1 = Math.sqrt(near.d1);
  near.d2 = Math.sqrt(near.d2);
  return near;
}

/** A block of rock seen from above: a middle, and flat sides, each a direction and how far off it lies. */
const SIDES = 6;
interface Blocks {
  n: number;
  /** per block: x, y, then per side its direction (2) and its distance */
  at: Float32Array;
  /** no side of any lies further off */
  most: number;
}
const BLOCK = 2 + SIDES * 3;
/** Blocks strewn over the sheet, one in each of `n` x `n` cells, from `least` to `most` tiles half wide. */
function hew(n: number, least: number, most: number, seed: number): Blocks {
  const at = new Float32Array(n * n * BLOCK),
    cell = TILES / n;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const id = j * n + i,
        o = id * BLOCK,
        size = hash2(i, j, seed + 2),
        // many small, a few several times as wide
        half = least + (most - least) * size * size,
        turn = hash2(i, j, seed + 3) * Math.PI;
      at[o] = (i + 0.08 + 0.84 * hash2(i, j, seed)) * cell;
      at[o + 1] = (j + 0.08 + 0.84 * hash2(i, j, seed + 1)) * cell;
      for (let k = 0; k < SIDES; k++) {
        const a = turn + ((k + 0.55 * (hash2(id, k, seed + 4) - 0.5)) / SIDES) * Math.PI * 2;
        at[o + 2 + k * 3] = Math.cos(a);
        at[o + 3 + k * 3] = Math.sin(a);
        at[o + 4 + k * 3] = half * (0.78 + 0.44 * hash2(id, k, seed + 5));
      }
    }
  return { n, at, most: most * 1.22 };
}
/** The block a point lies in or nearest to: how far outside it (below 0: in it), and the next one. */
const block = { d1: 0, d2: 0, id: 0, next: 0, ax: 0, ay: 0, bx: 0, by: 0 };
function inBlock(x: number, y: number, { n, at, most }: Blocks, reach: number) {
  const cell = TILES / n,
    i = Math.floor(x / cell),
    j = Math.floor(y / cell);
  block.d1 = block.d2 = 99;
  for (let q = -reach; q <= reach; q++)
    for (let p = -reach; p <= reach; p++) {
      const ci = wrap(i + p, n),
        cj = wrap(j + q, n),
        id = cj * n + ci,
        o = id * BLOCK,
        dx = x - at[o] - (i + p - ci) * cell,
        dy = y - at[o + 1] - (j + q - cj) * cell;
      // too far off to be one of the two, whatever its shape
      const least = 0.7 * Math.hypot(dx, dy) - most;
      if (least > 0 && least > block.d2) continue;
      let d = -99,
        side = 0;
      for (let k = o + 2; k < o + BLOCK; k += 3) {
        const e = dx * at[k] + dy * at[k + 1] - at[k + 2];
        if (e > d) {
          d = e;
          side = k;
        }
      }
      if (d < block.d1) {
        block.d2 = block.d1;
        block.next = block.id;
        block.bx = block.ax;
        block.by = block.ay;
        block.d1 = d;
        block.id = id;
        block.ax = at[side];
        block.ay = at[side + 1];
      } else if (d < block.d2) {
        block.d2 = d;
        block.next = id;
        block.bx = at[side];
        block.by = at[side + 1];
      }
    }
  return block;
}

/** What the sheet holds, by its place in a texel. */
export const CLIFF = {
  /** tiles the wall stands out */
  Out: 0,
  /** how deep in a cleft */
  Cleft: 1,
  /** the tone of its column or buttress, one number each */
  Tone: 2,
  /** fallen stone: how high, in shares of the form's `rubble`; below 0 the dark ground beside one */
  Stone: 3,
  /** columns: from which half level on one is broken off (0: whole); blocks: tiles its top lies back */
  Broken: 4,
  /** the cleft again, turned by twice the way it runs across: a cleft along a wall cuts nothing */
  CleftX: 5,
  CleftY: 6,
} as const;
const PER = 7;
let sheet: Float32Array | null = null;
/** The sheet is drawn a tile at a time, when something first asks for that tile. */
const drawn = new Uint8Array(TILES * TILES);
let points: Record<'blocks' | 'columns' | 'facets', Scatter> | null = null;
let hewn: Record<'rock' | 'faces' | 'stones' | 'grit', Blocks> | null = null;

/** How high fallen stone lies at a point, in shares of the form's `rubble`; 0 beside it. */
function fallen(x: number, y: number) {
  let high = 0;
  for (const [stones, share, most, seed] of [
    [hewn!.stones, 0.7, 1, 4041],
    [hewn!.grit, 0.4, 0.4, 4043],
  ] as const) {
    const b = inBlock(x, y, stones, 1);
    if (b.d1 >= 0 || hash2(b.id, 1, seed) > share) continue;
    // steep sides under broad sloping ones, each a face of its own
    high = Math.max(
      high,
      most * (0.65 + 0.35 * hash2(b.id, 2, seed)) * Math.min(-b.d1 * 9, 0.3 - b.d1 * 2.6),
    );
  }
  return high;
}
/** The fallen stones of a texel, the same in every look. */
function strewn(out: Float32Array, k: number, x: number, y: number) {
  const high = fallen(x, y);
  // beside a stone, away from the sun, its shadow
  out[k + CLIFF.Stone] = high > 0 ? high : -Math.min(1, 2.6 * fallen(x - 0.035, y + 0.045));
}

/** The net of cracks has a sheet of its own: the whole floor asks for it, and it costs far less. */
let net: Float32Array | null = null;
const netted = new Uint8Array(TILES * TILES);
let knots: Scatter | null = null;
function weave(out: Float32Array, tile: number) {
  const i0 = (tile % TILES) * FINE,
    j0 = Math.floor(tile / TILES) * FINE;
  knots ??= scatter(40, 4030, 0.8);
  netted[tile] = 1;
  for (let j = j0; j < j0 + FINE; j++)
    for (let i = i0; i < i0 + FINE; i++) {
      const x = i / FINE,
        y = j / FINE,
        c = cells(x + 0.16 * swell(x, y, 48, 4051), y + 0.16 * swell(x, y, 48, 4053), knots),
        wide = 0.04 + 0.05 * hash2(c.id, 1, 4055);
      out[j * SIDE + i] = 1 - unit((c.d2 - c.d1) / wide);
    }
}
/** A net of thin cracks in one skin at world point (wx, wy): 1 on one, 0 beside it. */
export function crackAt(wx: number, wy: number) {
  const at = (net ??= new Float32Array(SIDE * SIDE)),
    x = wx * FINE,
    y = wy * FINE,
    i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j,
    i0 = i & MASK,
    j0 = j & MASK,
    i1 = (i + 1) & MASK,
    j1 = (j + 1) & MASK,
    of = (p: number, q: number) => {
      const tile = ((q / FINE) | 0) * TILES + ((p / FINE) | 0);
      if (!netted[tile]) weave(at, tile);
      return at[q * SIDE + p];
    };
  return (
    (of(i0, j0) * (1 - u) + of(i1, j0) * u) * (1 - v) + (of(i0, j1) * (1 - u) + of(i1, j1) * u) * v
  );
}

/** How far the smaller faces turn the wall, against `turn` of the buttresses. */
const FACES = 0.24;
/** A texel of a wall hewn into blocks. */
function hewnAt(out: Float32Array, k: number, x: number, y: number) {
  const f = FORM,
    { turn } = f.blocky!,
    line = f.swing * 2 * (0.95 * swell(x, y, 5, 4001) + 0.75 * swell(x, y, 11, 4003)),
    // the faces on a buttress: some of its joints show as a fine crease
    s = inBlock(x, y, hewn!.faces, 1),
    face = FACES * (s.d1 + 0.12),
    crease =
      hash2(Math.min(s.id, s.next), Math.max(s.id, s.next), 4067) < 0.6
        ? 0.55 * (1 - unit((s.d2 - s.d1) / 0.055))
        : 0,
    b = inBlock(x, y, hewn!.rock, 2),
    // a crease between any two, a deep cleft between some
    pair = hash2(Math.min(b.id, b.next), Math.max(b.id, b.next), 4061),
    cleft = (pair < 0.6 ? 1 : 0.3) * (1 - unit((b.d2 - b.d1) / f.gap)),
    nx = b.ax - b.bx,
    ny = b.ay - b.by,
    l = nx * nx + ny * ny || 1;
  // rounded off toward the most it may be, so that a great block does not end in the tiles' own line
  const far = (line - turn * (b.d1 - 0.12) - face) / MOST;
  out[k + CLIFF.Out] = (MOST * far) / (1 + far ** 4) ** 0.25;
  out[k + CLIFF.Cleft] = Math.max(cleft, crease);
  out[k + CLIFF.Tone] = hash2(b.id, 2, 4063);
  out[k + CLIFF.CleftX] = (cleft * (nx * nx - ny * ny)) / l;
  out[k + CLIFF.CleftY] = (cleft * 2 * nx * ny) / l;
  // the top of some has come down: it lies back in the middle of the block, not at its joints
  out[k + CLIFF.Broken] = hash2(b.id, 3, 4065) < f.fallen ? 0.24 * unit((-b.d1 - 0.04) / 0.36) : 0;
}

function draw(out: Float32Array, tile: number) {
  const f = FORM,
    wide = TILES / f.columns,
    i0 = (tile % TILES) * FINE,
    j0 = Math.floor(tile / TILES) * FINE;
  hewn ??= {
    rock: hew(f.blocky?.count ?? 1, f.blocky?.least ?? 0, f.blocky?.most ?? 0, 4071),
    faces: hew(34, 0.06, 0.5, 4075),
    stones: hew(30, 0.05, 0.27, 4081),
    grit: hew(76, 0.02, 0.09, 4091),
  };
  points ??= {
    blocks: scatter(f.blocks, 4006, 0.9),
    columns: scatter(f.columns, 4010, 0.96),
    facets: scatter(f.facets, 4020),
  };
  drawn[tile] = 1;
  for (let j = j0; j < j0 + FINE; j++)
    for (let i = i0; i < i0 + FINE; i++) {
      const x = i / FINE,
        y = j / FINE,
        k = (j * SIDE + i) * PER;
      strewn(out, k, x, y);
      if (f.blocky) {
        hewnAt(out, k, x, y);
        continue;
      }
      const line = f.swing * 2 * (0.7 * swell(x, y, 6, 4001) + 0.5 * swell(x, y, 13, 4003)),
        // bent, so that no buttress is a straight-sided block, and squeezed here, stretched there
        bx = swell(x, y, 24, 4005),
        by = swell(x, y, 24, 4007),
        g = cells(x + 0.5 * bx, y + 0.5 * by, points.blocks),
        great = 1 - unit((g.d2 - g.d1) / (1.1 * f.gap)),
        bulk = f.bulk * ((hash2(g.id, 7, 4008) - 0.5) * 2 - great),
        // some buttresses are one smooth face, others all columns
        broken = 0.12 + 0.88 * unit((hash2(g.id, 8, 4009) - 0.25) / 0.4),
        // whole stretches of a wall have come down to a lower ledge
        fallen = hash2(g.id, 9, 4014),
        c = cells(x + 0.45 * by, y - 0.45 * bx, points.columns),
        edge = c.d2 - c.d1,
        small = (1 - unit(edge / (2 * f.gap))) * broken,
        cleft = Math.max(great, 0.8 * small),
        turn = hash2(c.id, 5, 4013) * Math.PI * 2,
        column =
          f.stand * (hash2(c.id, 1, 4011) - 0.5) * 2 * broken +
          f.lean * wide * (c.dx * Math.cos(turn) + c.dy * Math.sin(turn)) +
          f.swell * (unit(edge / 0.7) - 0.6),
        tone = hash2(c.id, 2, 4012),
        off = hash2(c.id, 6, 4015),
        s = cells(x, y, points.facets),
        chip = f.chip * (hash2(s.id, 3, 4021) - 0.5) * 2;
      out[k] = Math.max(-MOST, Math.min(MOST, line + bulk + column + chip - f.cut * small));
      out[k + 1] = cleft;
      out[k + 2] = tone;
      out[k + 4] =
        off < f.fallen
          ? 2 + Math.floor((off / f.fallen) * 4)
          : fallen < f.fallen * 0.8
            ? 3 + Math.floor((fallen / f.fallen / 0.8) * 3)
            : 0;
    }
}

/** Reads channel `c` of the wall's shape at world point (wx, wy); the last is read as it stands. */
export function cliffSheet(wx: number, wy: number, c: number) {
  const at = (sheet ??= new Float32Array(SIDE * SIDE * PER)),
    x = wx * FINE,
    y = wy * FINE,
    i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j,
    i0 = i & MASK,
    j0 = j & MASK,
    i1 = (i + 1) & MASK,
    j1 = (j + 1) & MASK;
  need(at, i0, j0);
  // the next texel may be the next tile's
  if (i1 % FINE === 0 || j1 % FINE === 0) {
    need(at, i1, j0);
    need(at, i0, j1);
    need(at, i1, j1);
  }
  const a = (j0 * SIDE + i0) * PER + c;
  if (c === CLIFF.Broken && !FORM.blocky) return at[a];
  const p = (j1 * SIDE + i0) * PER + c,
    right = (i1 - i0) * PER;
  return (
    (at[a] * (1 - u) + at[a + right] * u) * (1 - v) + (at[p] * (1 - u) + at[p + right] * u) * v
  );
}
function need(at: Float32Array, i: number, j: number) {
  const tile = ((j / FINE) | 0) * TILES + ((i / FINE) | 0);
  if (!drawn[tile]) draw(at, tile);
}

/** World px an even ramp has to stand over the ground before fallen stone lies there: its skirt frays. */
export const skirtFrom = (wx: number, wy: number) =>
  Math.max(0, 2 + 10 * cliffSheet(wx * 0.45 + 3.3, wy * 0.45 + 8.1, 0));

/** How far a wall is moved aside for the levels above the first step, so that no step copies the one below. */
export const ASIDE = 5.37;
/** How strongly the corners of a form are rounded off. */
const ROUND = 0.42;

/**
 * For every level of a map, how much of the land round each tile stands that high, 0 to 1: at the
 * middle of a long straight wall half of it does, less at a corner, more in a bay. By it the wall
 * swings round its corners from far off instead of turning in one tile.
 */
export class Bends {
  private readonly planes: (Float32Array | undefined)[] = [];
  constructor(
    readonly w: number,
    private readonly h: number,
    private readonly tiles: Uint8Array,
  ) {}
  /** After the levels have changed. */
  clear() {
    this.planes.length = 0;
  }
  of(l: number) {
    const known = this.planes[l];
    if (known) return known;
    const { w, h, tiles } = this,
      pass = new Float32Array(w * h),
      out = new Float32Array(w * h),
      far = WIDE.length - 1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let d = -far; d <= far; d++)
          if (tiles[y * w + Math.max(0, Math.min(w - 1, x + d))] >= l) sum += WIDE[Math.abs(d)];
        pass[y * w + x] = sum;
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let d = -far; d <= far; d++)
          sum += pass[Math.max(0, Math.min(h - 1, y + d)) * w + x] * WIDE[Math.abs(d)];
        out[y * w + x] = sum;
      }
    return (this.planes[l] = out);
  }
}
/** How much a tile so many off counts (both ways together 1). */
const WIDE = [0.26, 0.2, 0.12, 0.05];
/** How far the bends move a wall, and the most, in tiles. */
const BEND = 1.15,
  BEND_MOST = 0.24;

/** Tiles across a worn step. */
const WORN_SLOPE = 0.56;
/**
 * How worn a step of one level is at world point (wx, wy), 0 to 1: where such steps follow each
 * other closely only a stretch here and there stands as a wall, the rest are slopes.
 */
export function wornAt(wx: number, wy: number) {
  const n = swell(wx, wy, 4, 4301) * 0.7 + swell(wx, wy, 9, 4303) * 0.45;
  return unit((n + 0.13) / 0.1);
}

/**
 * How far inside the rock of level `l` the point (u, v) of a cell lies, about in tiles: above 0
 * the rock reaches up to that level there. The cell's corners are as `cliffHeight` has them.
 */
export function insideOf(
  l: number,
  a: number,
  b: number,
  c: number,
  d: number,
  u: number,
  v: number,
  wx: number,
  wy: number,
  worn = 0,
  bends?: Bends,
  k = 0,
) {
  const A = a >= l ? 1 : 0,
    B = b >= l ? 1 : 0,
    C = c >= l ? 1 : 0,
    D = d >= l ? 1 : 0,
    count = A + B + C + D;
  if (count === 4) return 1;
  if (count === 0) return -1;
  // half way between the tiles is the middle of the bank
  let s = (A * (1 - u) + B * u) * (1 - v) + (C * (1 - u) + D * u) * v - 0.5;
  // a corner is cut round, and a bay's filled; nothing changes on the sides of the cell
  if (count !== 2) s += (count - 2) * ROUND * 16 * u * (1 - u) * v * (1 - v) * 0.5;
  shareHere = s;
  if (!FORM.blocky) return s + cliffSheet(wx, wy, CLIFF.Out);
  const x = l > 3 ? wx + ASIDE : wx,
    y = l > 3 ? wy - ASIDE : wy,
    cleft = cliffSheet(x, y, CLIFF.Cleft);
  s += cliffSheet(x, y, CLIFF.Out);
  if (bends) {
    const p = bends.of(l),
      w = bends.w,
      round =
        (p[k] * (1 - u) + p[k + 1] * u) * (1 - v) + (p[k + w] * (1 - u) + p[k + w + 1] * u) * v;
    s += Math.max(-BEND_MOST, Math.min(BEND_MOST, (round - 0.5) * BEND));
  }
  if (cleft > 0.02) {
    // the way the wall runs, from the land some tiles round: the same on both sides of a cell's edge
    const p = bends?.of(l),
      w = bends?.w ?? 0;
    let gx = 0,
      gy = 0;
    if (p)
      for (let n = 0; n < 4; n++) {
        const m = k + (n & 1) + (n & 2 ? w : 0),
          part = (n & 1 ? u : 1 - u) * (n & 2 ? v : 1 - v);
        gx += part * ((p[m + 1] ?? 0) - (p[m - 1] ?? 0));
        gy += part * ((p[m + w] ?? 0) - (p[m - w] ?? 0));
      }
    const g = gx * gx + gy * gy || 1,
      across =
        cleft -
        (cliffSheet(x, y, CLIFF.CleftX) * (gx * gx - gy * gy) +
          cliffSheet(x, y, CLIFF.CleftY) * 2 * gx * gy) /
          g;
    s -= FORM.cut * 0.5 * across;
  }
  return shareHere + Math.max(-INWARD, Math.min(MOST, s - shareHere)) * (1 - 0.6 * worn);
}
/** What `insideOf` last found before the wall was moved: the bank between the tiles alone. */
let shareHere = 0;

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
  worn = 0,
  bends?: Bends,
  k = 0,
) {
  const lo = Math.min(a, b, c, d),
    hi = Math.max(a, b, c, d);
  if (lo === hi) return lo * step;
  const { layers, skirt, rubble, blocky } = FORM,
    // a worn step is a slope of rubble, spread over most of the way between the tiles
    slope = FORM.slope + (WORN_SLOPE - FORM.slope) * worn;
  let sum = 0,
    inside = 0,
    share = 0,
    back = 0,
    last = -1;
  for (let l = Math.floor(lo) + 1; l < hi + 1; l++) {
    const mask = (a >= l ? 1 : 0) | (b >= l ? 2 : 0) | (c >= l ? 4 : 0) | (d >= l ? 8 : 0),
      key = mask + (l > 3 ? 16 : 0);
    if (key !== last) {
      last = key;
      inside = insideOf(l, a, b, c, d, u, v, wx, wy, worn, bends, k);
      share = shareHere;
      back = blocky
        ? cliffSheet(l > 3 ? wx + ASIDE : wx, l > 3 ? wy - ASIDE : wy, CLIFF.Broken)
        : cliffSheet(wx, wy, CLIFF.Broken);
    }
    for (let n = 0; n < 2; n++) {
      const m = ((l - 1) * 2 + n) % layers.length;
      // the upper part of what broke off lies further back, never behind the middle of its tile
      const off = blocky ? (m > 2 ? back * (1 - worn) : 0) : back > 0 && m >= back ? BROKEN : 0,
        at = off > 0 ? share + Math.max(-INWARD, inside - share - off) : inside,
        t = (at + layers[m] * (1 - worn)) / slope + 0.5;
      if (t >= 1) sum += 0.5;
      else if (t > 0) sum += 0.5 * t;
    }
  }
  const wall = (lo + sum) * step,
    // what is missing to an even ramp: some at the foot of the wall, none at a centre
    ramp = ((a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v) * step - wall;
  if (ramp <= 0) return wall;
  const short = ramp - skirtFrom(wx, wy);
  if (short <= 0) return wall;
  const lies = Math.min(1, short / 4);
  return (
    wall +
    Math.min(
      ramp,
      short * skirt * (0.75 + 0.5 * cliffSheet(wx * 0.37 + 3.3, wy * 0.37 + 8.1, CLIFF.Tone)) +
        lies * rubble * Math.max(0, cliffSheet(wx, wy, CLIFF.Stone)),
    )
  );
}
