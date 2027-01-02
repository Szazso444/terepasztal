/**
 * The step from one level of a meadow to the next as a slope with a face, for the lands that have it
 * (`LAWN_BANKS` in bank.ts). From top to foot: the turf rounds over a shoulder, lit, its blades leaning
 * down; then a face of long dark grass that hangs, with bare earth, roots, stones and moss in it here
 * and there; then the foot, in the deepest shade, where tall grass and old leaves gather and which
 * fades into the lower lawn. Nothing of it has a cut edge: where the light changes it does so in lobes
 * and blades of very unequal size.
 *
 * Its line is the middle between two levels, read over a round of ground on a lattice of the world, so
 * it bends where the tiles have corners and is the same from every chunk. Where the step falls away from
 * the camera its face is not seen: there the shoulder is broad and the ground behind it begins in shade.
 * In winter the shoulder carries snow with a broken edge over a bare face, and a drift lies at the foot,
 * as on the steps of the hills.
 *
 * On stony hills the line is that of the hill's own form (`Hill`, treads.ts). There level may follow level
 * within a tile: each slope is as narrow as its room, a brow strong and the steps between quiet, and what
 * nearer ground hides is not drawn. Nor is a bank of one weight along its length there (`weigh`): it swells
 * to a broad face in shade and thins to a lit shoulder alone, and in winter snow lies on most of its face.
 *
 * `begin` lays the slopes of a chunk into its picture: per pixel how far down a slope it is, which
 * `paint` and `snow` light; `strokes` are what grows on them, laid by verdure.ts with its own blades.
 */
import { hash2 } from '../../engine/rng';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import { strayAt } from './bank';

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const clamp = (t: number, lo: number, hi: number) => (t < lo ? lo : t > hi ? hi : t);

/** Lattice points to a tile, and how many tiles of it lie round a chunk. */
const NODES = 6,
  ABOUT = 3;
/** The rings (tiles) a height is averaged over: no bend of the line is sharper than that. */
const RINGS = [0.3, 0.6, 0.9],
  ROUND = 10;
const DISC = RINGS.flatMap((r, k) =>
  Array.from({ length: ROUND }, (_, i) => {
    const a = ((i + k / 3) * 2 * Math.PI) / ROUND;
    return [Math.cos(a) * r, Math.sin(a) * r, r] as const;
  }),
);
/** How far (levels) from its own level the middle of a tile may be read: the line is at a half. */
const NEAR_ENOUGH = 0.24;
const DISC_SUM = DISC.reduce((sum, [, , r]) => sum + r, 0);
/** Tiles the face is wide, at the least and the most, and the shoulder above and the shade below it. */
const FACE = [0.24, 0.6],
  SHOULDER = 0.36,
  BELOW = [0.3, 0.75];

/** The hills whose form gives the lines where they are. */
export interface Hill {
  /** how much of the ground at a map point is theirs, 0 to 1 */
  of(x: number, y: number): number;
  /** how much of it is by such a hill, 0 to 1: the banks at its foot are of the same calm kind */
  near(x: number, y: number): number;
  /** the height there, levels: a level's line is where it passes the half */
  height(x: number, y: number): number;
  /** how strong the line of a level is at a world point, 0 to 1, where many follow each other */
  strong(level: number, wx: number, wy: number): number;
}
/** A point of a slope's line. */
interface Node {
  /** in the world, tiles */
  wx: number;
  wy: number;
  /** in the picture, world px: the shoulder's upper end, the line, the foot and the shade's lower end */
  at: readonly (readonly [number, number])[];
  /** the way it falls: to the camera 1, from it -1; to the right 1, to the left -1 */
  near: number;
  side: number;
  /** how bare its face is, 0 to 1 */
  bare: number;
  /** how strong its light is, 1 as `slopeLight` has it, and how large what grows on it */
  power: number;
  size: number;
  /** how heavy the bank is, 0 a shoulder and a change of tone alone to 1 a broad face in shade */
  weight: number;
  /** how stony the hill is, whose slopes have no old leaves */
  stony: number;
  /** how much its weight and its snow are those of a hill's bank (`weigh`), 0 to 1 */
  calm: number;
  /** how much of its shade it has */
  deep: number;
  /** how close the next slope is, 0 to 1 */
  close: number;
  /** how much it is one of many steps that fall away from the camera */
  flank: number;
  /** nearer ground stands before it */
  hidden: boolean;
}
/** What a slope's strokes are laid with (verdure.ts). */
export interface Brush {
  /** takes the colour of what grows at a map point, `cool` of it as in the shade; false where nothing may be drawn */
  dip(x: number, y: number, cool: number): boolean;
  /** whether what was asked for last is fallen leaves: the colour is theirs then */
  readonly litter: boolean;
  /** takes a colour of its own */
  ink(r: number, g: number, b: number): void;
  /** lays an outline, `k` hundredths as light as the colour taken */
  blade(points: readonly (readonly [number, number])[], k: number): void;
}
export interface Stroke {
  depth: number;
  draw: () => void;
}

/** The colours of what lies in a face and at its foot. */
const EARTH = [112, 84, 54],
  /** the earth of stony hills */
  GRIT = [134, 114, 80],
  MOSS = [92, 108, 40],
  ROOT = [96, 72, 48],
  STONE = [142, 140, 124],
  LEAVES = [
    [126, 84, 46],
    [104, 68, 40],
    [146, 104, 58],
  ];

/**
 * The light of a slope, what the ground is multiplied by, `v` of the way down it: below 0 the shoulder,
 * 0 to 1 the face, from 1 the shade that fades out at 2. `near` and `side` as in `Node`.
 */
export function slopeLight(v: number, near: number, side: number) {
  const front = unit((near + 0.55) / 0.6),
    // the light comes from the upper left: a face to the left has much of it
    dark = 0.36 + 0.1 * side;
  if (v < 0) {
    const t = unit(1 + v);
    return 1 + (0.16 + 0.07 * (1 - front)) * t * t;
  }
  // it goes down by degrees: a face has a lit top, a middle and a dark foot
  const over = 0.6 * unit(v / 0.45) + 0.4 * unit((v - 0.3) / 0.6),
    lit = 1.16 + 0.07 * (1 - front);
  if (v < 1) return lit + (1 - dark - 0.07 * unit((v - 0.5) / 0.5) - lit) * over;
  // (behind a step that falls away this is the first that is seen)
  return 1 - (dark + 0.07) * (1 - unit(v - 1)) ** 1.3;
}

/** How green a colour is, 0 to 1: summer's turf, and not straw, leaves or earth. */
export const greenOf = (c: readonly number[]) => unit((c[1] / Math.max(1, c[0]) - 1) / 0.12);
/** How much of it is fallen leaves, 0 to 1: brown, copper or gold, and not straw. */
export const litterOf = (c: readonly number[]) =>
  unit(((c[0] - c[1]) / Math.max(1, c[0]) - 0.1) / 0.08);
/** Whether what grows at a place is fallen leaves more than grass: also where some green comes through them. */
export const isLitter = (c: readonly number[]) =>
  litterOf(c) > 0.5 || (c[1] < c[0] * 1.03 && 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] < 118);
/** How broad the face at world point (wx, wy) of a line is, 0 to 1. */
const broadAt = (wx: number, wy: number) =>
  unit((surfaceNoise(wx / 1.7 - 3, wy / 1.7 + 8, 5263) - 0.25) / 0.5);
/** How much of it lies bare, 0 to 1: in hollows a tile long, and sooner where it is broad. */
const bareAt = (wx: number, wy: number, stony: number) =>
  unit(
    (surfaceNoise(wx / 1.3 + 17, wy / 1.3 - 5, 5261) -
      0.5 -
      // (on a hill in short breaks alone)
      0.12 * stony +
      0.14 * (1 - stony) * broadAt(wx, wy) ** 2) /
      0.12,
  );

export class TurfSlopes {
  /** whether any is on the chunk */
  any = false;
  /**
   * per pixel, 0 for none: how far down a face it is and one more; how far below a foot, 0 to 1, and one
   * more; how near the edge of a shoulder. Close steps reach into each other, so each has its own.
   */
  private front = new Float32Array(0);
  private low = new Float32Array(0);
  private crest = new Float32Array(0);
  /** how it lies, and where on its line */
  private facing = new Int8Array(0);
  private sides = new Int8Array(0);
  private lineX = new Float32Array(0);
  private lineY = new Float32Array(0);
  private power = new Float32Array(0);
  private stone = new Float32Array(0);
  private weight = new Float32Array(0);
  private calm = new Float32Array(0);
  private deep = new Float32Array(0);
  private close = new Float32Array(0);
  private flank = new Float32Array(0);
  private hill: Hill | null = null;
  private width = 0;
  private height = 0;
  private scale = 1;
  private left = 0;
  private top = 0;
  /** the rounded heights in levels, and the lattice they lie on */
  private field = new Float64Array(0);
  private i0 = 0;
  private j0 = 0;
  private cols = 0;
  private rows = 0;
  /** how many levels up the line being laid lies, and a level's height, world px */
  private level = 0;
  private step = 10;
  private ox = 0;
  private oy = 0;
  private readonly laid: { a: Node; b: Node; key: number }[] = [];

  begin(
    map: LandscapeMap,
    step: number,
    heightAt: (x: number, y: number) => number,
    area: { x: number; y: number; w: number; h: number },
    picture: { left: number; top: number; width: number; height: number; scale: number },
    /** whether the slopes of map point (x, y) are of this kind */
    has: (x: number, y: number) => boolean,
    hill: Hill | null = null,
  ) {
    this.any = false;
    this.hill = hill;
    this.laid.length = 0;
    this.misses.clear();
    Object.assign(this, picture);
    this.step = step;
    this.ox = map.originX;
    this.oy = map.originY;
    this.i0 = (area.x - ABOUT) * NODES;
    this.j0 = (area.y - ABOUT) * NODES;
    this.cols = (area.w + 2 * ABOUT) * NODES + 1;
    this.rows = (area.h + 2 * ABOUT) * NODES + 1;
    const { cols, rows } = this;
    if (this.field.length < cols * rows) this.field = new Float64Array(cols * rows);
    let low = Infinity,
      high = -Infinity;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const x = (this.i0 + i) / NODES,
          y = (this.j0 + j) / NODES,
          own = hill ? hill.of(x, y) : 0;
        let v = own < 1 ? this.rounded(heightAt, x, y) : 0;
        if (own > 0) v += (hill!.height(x, y) - v) * own;
        this.field[j * cols + i] = v;
        low = Math.min(low, v);
        high = Math.max(high, v);
      }
    for (let level = Math.floor(low + 0.5); level + 0.5 < high; level++) {
      if (level + 0.5 <= low) continue;
      this.level = level;
      for (let j = 1; j < rows - 2; j++)
        for (let i = 1; i < cols - 2; i++) this.cell(i, j, level + 0.5, has);
    }
    if (!this.laid.length) return;
    this.any = true;
    const size = this.width * this.height;
    if (this.front.length < size) {
      this.front = new Float32Array(size);
      this.low = new Float32Array(size);
      this.crest = new Float32Array(size);
      this.facing = new Int8Array(size);
      this.sides = new Int8Array(size);
      this.lineX = new Float32Array(size);
      this.lineY = new Float32Array(size);
      this.power = new Float32Array(size);
      this.stone = new Float32Array(size);
      this.weight = new Float32Array(size);
      this.calm = new Float32Array(size);
      this.deep = new Float32Array(size);
      this.close = new Float32Array(size);
      this.flank = new Float32Array(size);
    } else {
      this.front.fill(0, 0, size);
      this.low.fill(0, 0, size);
      this.crest.fill(0, 0, size);
    }
    for (const { a, b } of this.laid) if (!a.hidden && !b.hidden) this.strip(a, b);
  }

  /** The mean height round map point (px, py), in levels. */
  private mean(heightAt: (x: number, y: number) => number, px: number, py: number) {
    const here = heightAt(px, py);
    // most of the land is level as far as the widest ring: nothing has to be averaged there
    let level = true;
    for (let k = 2 * ROUND; k < DISC.length && level; k++)
      level = heightAt(px + DISC[k][0], py + DISC[k][1]) === here;
    if (level) return here / this.step;
    let sum = 0;
    for (const [a, b, r] of DISC) sum += heightAt(px + a, py + b) * r;
    return sum / DISC_SUM / this.step;
  }
  /**
   * How far the mean at the middle of tile (x, y) is from telling the tile's own level. A level that is
   * one tile wide would be averaged away, and no level may be hidden from the player.
   */
  private miss(heightAt: (x: number, y: number) => number, x: number, y: number) {
    const key = (x + 4096) * 8192 + y + 4096;
    let miss = this.misses.get(key);
    if (miss === undefined) {
      const off = Math.round(heightAt(x, y) / this.step) - this.mean(heightAt, x, y);
      this.misses.set(key, (miss = Math.sign(off) * Math.max(0, Math.abs(off) - NEAR_ENOUGH)));
    }
    return miss;
  }
  private readonly misses = new Map<number, number>();

  /** The height round map point (x, y) in levels, its line moved by the waves of a soft bank. */
  private rounded(heightAt: (x: number, y: number) => number, x: number, y: number) {
    strayAt(x + this.ox, y + this.oy, 0, stray, 1);
    const px = x + 0.8 * stray[0],
      py = y + 0.8 * stray[1];
    let mean = this.mean(heightAt, px, py);
    const x0 = Math.floor(px),
      y0 = Math.floor(py);
    for (let ty = y0; ty <= y0 + 1; ty++)
      for (let tx = x0; tx <= x0 + 1; tx++) {
        const near = unit((0.8 - Math.hypot(tx - px, ty - py)) / 0.5);
        if (near > 0) mean += near * this.miss(heightAt, tx, ty);
      }
    const between = mean - Math.floor(mean);
    // spurs and bays about a tile across, where it is on its way from level to level
    return (
      mean +
      0.42 *
        (surfaceNoise((x + this.ox) / 0.95 + 9, (y + this.oy) / 0.95 - 4, 5259) - 0.5) *
        unit(4 * between * (1 - between))
    );
  }

  /** The stretch of the line at height `at` that crosses a cell of the lattice. */
  private cell(i: number, j: number, at: number, has: (x: number, y: number) => boolean) {
    const k = j * this.cols + i,
      f = this.field,
      q = [f[k], f[k + 1], f[k + this.cols + 1], f[k + this.cols]],
      up = q.map((v) => v >= at),
      n = +up[0] + +up[1] + +up[2] + +up[3];
    if (n === 0 || n === 4) return;
    const x = (this.i0 + i) / NODES,
      y = (this.j0 + j) / NODES;
    if (!has(x, y)) return;
    const cuts: Node[] = [];
    for (let s = 0; s < 4; s++) {
      const e = (s + 1) % 4;
      if (up[s] === up[e]) continue;
      const t = (at - q[s]) / (q[e] - q[s]),
        u = CORNER[s][0] + (CORNER[e][0] - CORNER[s][0]) * t,
        v = CORNER[s][1] + (CORNER[e][1] - CORNER[s][1]) * t;
      cuts.push(this.node(i, j, u, v));
    }
    const key = (this.i0 + i + this.ox * NODES) * 7919 + (this.j0 + j + this.oy * NODES) * 104729;
    for (let c = 0; c + 1 < cuts.length; c += 2)
      this.laid.push({ a: cuts[c], b: cuts[c + 1], key: key + c });
  }

  /** The fall of the field at lattice point (i, j), levels a tile. */
  private slope(i: number, j: number, out: [number, number]) {
    const k = j * this.cols + i,
      f = this.field;
    out[0] = f[k - 1] - f[k + 1];
    out[1] = f[k - this.cols] - f[k + this.cols];
  }

  private node(i: number, j: number, u: number, v: number): Node {
    let nx = 0,
      ny = 0;
    for (const [a, b] of CORNER) {
      const w = (a ? u : 1 - u) * (b ? v : 1 - v);
      if (!w) continue;
      this.slope(i + a, j + b, fall);
      nx += w * fall[0];
      ny += w * fall[1];
    }
    const long = Math.hypot(nx, ny) || 1;
    nx /= long;
    ny /= long;
    const x = (this.i0 + i + u) / NODES,
      y = (this.j0 + j + v) / NODES,
      wx = x + this.ox,
      wy = y + this.oy,
      front = (nx + ny) / Math.SQRT2,
      stony = this.hill ? this.hill.of(x, y) : 0,
      // levels it falls a tile, and how much of it is one slope close behind the other
      steep = (long * NODES) / 2,
      crowd = stony * unit((steep - 0.95) / 0.35),
      strong = crowd > 0 ? this.hill!.strong(this.level, wx, wy) : 1,
      // many steps seen from the side or behind show their edges and the shade behind, and no face
      flank = unit((0.3 - front) / 0.5),
      near = front - crowd * 0.6 * flank,
      calm = this.hill ? Math.max(stony, this.hill.near(x, y)) : 0,
      weight = calm > 0 ? 1 + (this.weigh(i + u, j + v, nx, ny, crowd, strong) - 1) * calm : 1,
      // narrow here and wide there, and no wider than the room to the next
      broad = FACE[0] + (FACE[1] - FACE[0]) * broadAt(wx, wy),
      full = broad + (0.2 + 0.5 * weight - broad) * calm,
      wide = full + (Math.min(full, (0.3 + 0.32 * strong) / steep) - full) * crowd,
      rim = SHOULDER + (Math.min(SHOULDER, (0.2 + 0.12 * strong) / steep) - SHOULDER) * crowd,
      reach =
        (BELOW[0] + (BELOW[1] - BELOW[0]) * surfaceNoise(wx / 1.2 + 5, wy / 1.2 + 2, 5291)) *
        (1 - 0.5 * calm * (1 - weight)),
      below = reach + (Math.min(reach, (0.12 + 0.36 * strong) / steep) - reach) * crowd,
      z = this.level * this.step,
      at = (d: number, h: number) =>
        [(x - y + (nx - ny) * d) * 32, (x + y + (nx + ny) * d) * 16 - h] as const,
      // of a step that falls away one sees the shoulder, and behind it the ground a little further on
      away = unit((-near - 0.2) * 1.6),
      head = at(-0.5 * wide, z + this.step),
      foot = at(0.5 * wide, z),
      hid = [head[0] + (foot[0] - head[0]) * 0.5, head[1] - 0.5] as const,
      seen = [foot[0] + (hid[0] - foot[0]) * away, foot[1] + (hid[1] - foot[1]) * away] as const;
    return {
      ...{
        wx,
        wy,
        near,
        side: (nx - ny) / Math.SQRT2,
        bare: bareAt(wx, wy, calm) * unit((weight - 0.45) / 0.3),
      },
      power:
        1 +
        stony * 0.14 * (1 - crowd) +
        crowd * (0.24 - (0.5 + 0.1 * unit(-front * 2)) * (1 - strong)) -
        // (and no furrow runs on along a flank: it is a row of hummocks)
        crowd * flank * 0.75 * (1 - unit((surfaceNoise(wx * 0.9, wy * 0.9, 5307) - 0.34) / 0.26)),
      size: 1 - crowd * (0.3 + 0.35 * (1 - strong)),
      weight,
      calm,
      close: crowd,
      // (the quiet steps of many are close, and would be lost with less; so would one that falls away)
      deep:
        1 -
        calm * (1 - lerp(Math.max(0.46 + 0.32 * weight, 0.8 * away), 0.66 + 0.34 * weight, crowd)),
      stony,
      flank: crowd * flank,
      hidden: stony > 0.5 && front < 0.3 && this.behindHill(i + u, j + v),
      at: [
        at(-0.5 * wide - rim * (1 + 0.5 * away), z + this.step),
        head,
        seen,
        [seen[0] + (nx - ny) * below * 32, seen[1] + (nx + ny) * below * 16],
      ],
    };
  }

  /**
   * How heavy the bank of a hill is at lattice point (i, j) where it falls the way (nx, ny). A bank of one
   * weight all along is a line drawn round the hill, and two of them a map: so it is a broad face in shade
   * for a stretch, more where it looks at the camera and away from the light, and then a lit shoulder
   * alone. Where two run close one leads, and by and by gives over to the other.
   */
  private weigh(i: number, j: number, nx: number, ny: number, crowd: number, strong: number) {
    const wx = (this.i0 + i) / NODES + this.ox,
      wy = (this.j0 + j) / NODES + this.oy,
      read = (d: number) => this.smooth(i + nx * d * NODES, j + ny * d * NODES),
      swell = surfaceNoise(wx / 2.6 + this.level * 4.7, wy / 2.6 - this.level * 3.1, 5309),
      own = unit((swell + 0.11 * (nx + ny) + 0.07 * (nx - ny) - 0.33) / 0.36),
      pair = unit((read(-1.1) - read(1.1) - 1.3) / 0.4),
      turn = surfaceNoise(wx * 0.13 - 7, wy * 0.13 + 3, 5311),
      leads = unit(0.5 + 0.8 * Math.cos(Math.PI * (this.level + 3 * turn))),
      lone = own * (1 - pair * (1 - leads));
    return lone + (strong * (0.45 + 0.55 * unit((swell - 0.3) / 0.3)) - lone) * crowd;
  }

  /** The field between its lattice points: read at the nearest it jumps, and a bank would be striped. */
  private smooth(i: number, j: number) {
    const a = clamp(i, 0, this.cols - 1.001),
      b = clamp(j, 0, this.rows - 1.001),
      i0 = Math.floor(a),
      j0 = Math.floor(b),
      k = j0 * this.cols + i0,
      f = this.field;
    return lerp(
      lerp(f[k], f[k + 1], a - i0),
      lerp(f[k + this.cols], f[k + this.cols + 1], a - i0),
      b - j0,
    );
  }

  /** Whether ground nearer to the camera stands before the edge at lattice point (i, j). */
  private behindHill(i: number, j: number) {
    for (let s = 1; s < 2.4 * NODES; s++) {
      if (i + s >= this.cols - 1 || j + s >= this.rows - 1) return false;
      const up = (this.smooth(i + s, j + s) - this.level - 1) * this.step;
      if (up > (32 * s) / NODES + 1.5) return true;
    }
    return false;
  }

  /** Lays the strip between two points of a line: its shoulder, its face and the shade at its foot. */
  private strip(a: Node, b: Node) {
    for (let s = 0; s < 3; s++) {
      const [p, q, r, t] = [a.at[s], b.at[s], b.at[s + 1], a.at[s + 1]];
      this.triangle(a, b, [p, q, r], [0, 1, 1], [s, s, s + 1]);
      this.triangle(a, b, [p, r, t], [0, 1, 0], [s, s + 1, s + 1]);
    }
  }

  private triangle(
    a: Node,
    b: Node,
    [p, q, r]: (readonly [number, number])[],
    along: readonly number[],
    down: readonly number[],
  ) {
    const { width, scale, left, top } = this,
      whole = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
    if (Math.abs(whole) < 1e-6) return;
    const xs = [p[0], q[0], r[0]],
      ys = [p[1], q[1], r[1]],
      i0 = Math.max(0, Math.ceil((Math.min(...xs) - left) * scale - 0.501)),
      i1 = Math.min(width - 1, Math.floor((Math.max(...xs) - left) * scale - 0.499)),
      j0 = Math.max(0, Math.ceil((Math.min(...ys) - top) * scale - 0.501)),
      j1 = Math.min(this.height - 1, Math.floor((Math.max(...ys) - top) * scale - 0.499));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const X = left + (i + 0.5) / scale,
          Y = top + (j + 0.5) / scale,
          v = ((X - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (Y - p[1])) / whole,
          w = ((q[0] - p[0]) * (Y - p[1]) - (X - p[0]) * (q[1] - p[1])) / whole,
          u = 1 - v - w;
        if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
        const d = u * down[0] + v * down[1] + w * down[2],
          k = j * width + i;
        if (d < 1) {
          if (this.crest[k] >= d) continue;
          this.crest[k] = d;
          if (this.front[k] > 0 || this.low[k] > 0) continue;
        } else if (d <= 2) {
          if (this.front[k] > 0 && this.front[k] <= d) continue;
          this.front[k] = d + 1e-4;
        } else {
          if (this.low[k] > 0 && this.low[k] <= d - 1) continue;
          this.low[k] = d - 1;
          if (this.front[k] > 0) continue;
        }
        const t = clamp(u * along[0] + v * along[1] + w * along[2], 0, 1);
        this.facing[k] = Math.round(100 * (a.near + (b.near - a.near) * t));
        this.sides[k] = Math.round(100 * (a.side + (b.side - a.side) * t));
        this.lineX[k] = a.wx + (b.wx - a.wx) * t;
        this.lineY[k] = a.wy + (b.wy - a.wy) * t;
        this.power[k] = a.power + (b.power - a.power) * t;
        this.stone[k] = (a.stony + b.stony) / 2;
        this.calm[k] = a.calm + (b.calm - a.calm) * t;
        this.close[k] = a.close + (b.close - a.close) * t;
        this.deep[k] = a.deep + (b.deep - a.deep) * t;
        this.weight[k] = a.weight + (b.weight - a.weight) * t;
        this.flank[k] = a.flank + (b.flank - a.flank) * t;
      }
  }

  /** How far down a slope pixel `p` is, -1 to 2, as `slopeLight` has it; 2 off all of them. */
  at(p: number) {
    if (!this.any) return 2;
    if (this.front[p] > 0) return this.front[p] - 1;
    if (this.low[p] > 0) return this.low[p];
    return this.crest[p] > 0 ? this.crest[p] - 1 : 2;
  }

  /** The same with its lobes and hanging blades: what the light goes by. */
  private ragged(p: number, v: number) {
    if (v >= 2 || v <= -1) return v;
    const X = this.left + ((p % this.width) + 0.5) / this.scale,
      Y = this.top + (Math.floor(p / this.width) + 0.5) / this.scale,
      x = this.lineX[p],
      y = this.lineY[p],
      // broad tongues of turf that have slid down, and narrow ones; nothing at either end
      lobes =
        0.95 * (surfaceNoise(x * 1.3 + 4, y * 1.3 - 7, 5265) - 0.5) +
        0.6 * (surfaceNoise(x * 4.3, y * 4.3, 5267) - 0.5) +
        0.34 * (surfaceNoise(X * 0.55, Y * 0.3, 5269) - 0.5);
    return clamp(v - lobes * unit(1 + v) * unit((2 - v) / 0.8), -1, 2);
  }
  /**
   * A slow noise over the ground as it is seen at pixel `p`, its patches about `wide` world px: one number
   * for all of a picture, as far from the map's corner the least change of it is another place.
   */
  private blotch(p: number, wide: number, seed: number) {
    return surfaceNoise(
      (this.left + ((p % this.width) + 0.5) / this.scale + (this.ox - this.oy) * 32) / wide,
      (this.top + (Math.floor(p / this.width) + 0.5) / this.scale + (this.ox + this.oy) * 16) /
        (0.55 * wide),
      seed,
    );
  }
  /** And as snow smooths it: of close steps, which are narrow, the lobes would be scales. */
  private drifted(p: number, v: number) {
    const close = this.close[p],
      // and the cap of each swells to a drift over its face, and thins
      // (by the place in the picture: where a line bends its own measure folds, and shows as a comb)
      swell = this.blotch(p, 62, 5315) - 0.5;
    return clamp(
      v +
        (this.ragged(p, v) - v) * (1 - 0.7 * close) -
        close * (swell > 0 ? 1.7 : 0.7) * swell * unit(1 + v) * unit((2 - v) / 0.8),
      -1,
      2,
    );
  }
  /** The light at pixel `p`, `v` of the way down (`ragged`), with that of the steps close to it. */
  private light(p: number, v: number) {
    const near = this.facing[p] / 100,
      side = this.sides[p] / 100;
    let own = slopeLight(v, near, side);
    if (this.front[p] > 0) {
      // the shade of the step above ends at this one's edge, and not at a line
      if (this.low[p] > 1.02)
        own *=
          1 + (slopeLight(this.low[p], near, side) - 1) * (1 - unit((this.front[p] - 1) / 0.7));
    } else if (this.low[p] > 0 && this.crest[p] > 0)
      own *= slopeLight(this.ragged(p, this.crest[p] - 1), near, side);
    own = 1 + (own - 1) * this.power[p];
    // the shade is as deep as the bank is heavy; its lit shoulder runs on
    return own < 1 ? 1 + (own - 1) * this.deep[p] : own;
  }

  /** How much of pixel `p`'s face is bare earth, 0 to 1. */
  private earth(p: number, v: number) {
    if (v < 0.05 || v > 1.1) return 0;
    const bare = bareAt(this.lineX[p], this.lineY[p], this.calm[p]);
    if (bare <= 0) return 0;
    const X = this.left + ((p % this.width) + 0.5) / this.scale,
      Y = this.top + (Math.floor(p / this.width) + 0.5) / this.scale,
      // torn at every scale, down to single crumbs
      hole =
        surfaceNoise(X * 0.17, Y * 0.24, 5271) +
        0.5 * (surfaceNoise(X * 0.5, Y * 0.62, 5303) - 0.5) +
        0.5 * (surfaceNoise(X * 1.5, Y * 1.5, 5273) - 0.5);
    return (
      bare *
      // (on a hill only where the bank is at its heaviest)
      (1 - this.calm[p] * (1 - unit((this.weight[p] - 0.45) / 0.3))) *
      unit((hole - 0.4) / 0.3) *
      unit((v - 0.2 - 0.3 * (hole - 0.5)) / 0.2) *
      // below it runs out over the grass in crumbs
      (1 - unit((v - 0.58 - 0.4 * (hole - 0.5)) / 0.4)) *
      unit((this.facing[p] / 100 + 0.35) / 0.3)
    );
  }

  /** Lays the slope at pixel `p` over the ground's `color`, as much of it as `share` says. */
  paint(p: number, color: number[], share: number, winter: number) {
    const at = this.at(p);
    if (at >= 2 || share <= 0) return;
    const v = this.ragged(p, at),
      light = this.light(p, v),
      X = this.left + ((p % this.width) + 0.5) / this.scale,
      Y = this.top + (Math.floor(p / this.width) + 0.5) / this.scale,
      deep = Math.max(0, 1 - light),
      // leaves lie over it as they do over the level ground
      earth = this.earth(p, v) * (1 - 0.85 * litterOf(color)),
      // straw and old leaves turn darker and no greener
      green = greenOf(color),
      moss =
        0.5 *
        green *
        green *
        (1 - unit((v - 0.9) / 0.4)) *
        (1 - 0.7 * winter) *
        unit(deep / 0.25) *
        unit((surfaceNoise(this.lineX[p] * 1.1 + 31, this.lineY[p] * 1.1, 5275) - 0.56) / 0.12),
      luma = 0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2],
      // the grain of what hangs on it
      grain = 1 + deep * 0.5 * (surfaceNoise(X * 0.9, Y * 0.35, 5277) - 0.5);
    for (let c = 0; c < 3; c++) {
      // shaded grass is a cooler green, not a dirty yellow
      let to = color[c] * light * (1 + deep * green * COOL[c]) * grain;
      // in winter it is dead, brown more than green
      to += (DRY[c] * luma * light - to) * 0.9 * winter * Math.min(1, deep / 0.2);
      to += (MOSS[c] * (luma / 112) * light * grain - to) * moss * (1 - earth);
      if (earth > 0) {
        // dark right under the turf, and a crumb of it lit here and there
        const crumb = surfaceNoise(X * 1.3, Y * 1.3, 5279);
        const own = EARTH[c] + (GRIT[c] - EARTH[c]) * this.stone[p];
        to += (own * (0.5 + 0.34 * unit((v - 0.2) / 0.5) + 0.45 * (crumb - 0.4)) - to) * earth;
      }
      color[c] += (to - color[c]) * share;
    }
  }

  /**
   * How much snow lies on pixel `p` where `fallen` of it would on level ground and `winter` is how deep
   * the season is: the shoulder keeps a cap nearly all along, whose edge hangs over in lobes, the face
   * has little, and a drift lies at the foot.
   */
  snowOn(p: number, fallen: number, winter: number) {
    const at = this.at(p);
    if (at >= 2) return fallen;
    const v = this.drifted(p, at),
      x = this.lineX[p],
      y = this.lineY[p],
      X = this.left + ((p % this.width) + 0.5) / this.scale,
      Y = this.top + (Math.floor(p / this.width) + 0.5) / this.scale,
      crumb =
        0.6 * surfaceNoise(X * 0.16, Y * 0.3, 5299) + 0.4 * surfaceNoise(X * 0.6, Y * 0.9, 5301),
      front = unit((this.facing[p] / 100 + 0.75) / 0.4),
      close = this.close[p],
      // on a hill it lies on most of a face too, and only breaks in it are bare
      gaps =
        unit(
          // (short and torn where steps are close, or they would lie there in a row, one under the other)
          (this.blotch(p, 28, 5313) - 0.56 + (0.2 + 0.4 * close) * (crumb - 0.5)) / 0.04,
        ) *
        Math.max(unit((this.weight[p] - 0.3) / 0.25), close * (1 - this.flank[p])) *
        // (only of a face that is seen: of one from the side or behind a few streaks would show)
        unit((this.facing[p] / 100 - 0.1) / 0.25),
      open =
        unit((v - 0.16) / 0.1) *
        (1 - unit((v - 0.86) / 0.16)) *
        front *
        (1 - this.calm[p] * (1 - gaps)),
      face =
        this.calm[p] *
        (1 - gaps) *
        unit((v - 0.1) / 0.1) *
        (1 - unit((v - 1.2) / 0.2)) *
        unit((crumb - 0.16) / 0.06),
      // here and there the sun has had it
      // (never on a stony hill, where the cap tells the level)
      long = Math.max(
        this.calm[p],
        unit((surfaceNoise(x * 0.8 + 21, y * 0.8 - 2, 5295) - 0.24) / 0.1),
      ),
      cap = unit((v + 0.7) / 0.3) * (1 - unit((v - 0.16) / 0.1)) * long,
      // also where the foot of the step above reaches as far as this edge
      edge = this.front[p] > 0 || this.low[p] <= 0 ? 0 : unit((this.crest[p] - 0.1) / 0.25) * long,
      drift =
        0.9 *
        unit((v - 0.9) / 0.14) *
        // its lower edge runs out in tongues
        (1 - unit((v - 1.3 + 0.9 * (crumb - 0.5)) / 0.12)) *
        // behind a step that falls away it hides where the ground goes on lower down
        Math.max(1 - front, unit((surfaceNoise(x * 1.1 - 8, y * 1.1 + 15, 5297) - 0.3) / 0.14));
    // what lies on the lower lawn has no smooth edge either
    const torn =
      v > 0.9 && fallen > 0 && fallen < 0.97
        ? unit((fallen - 0.5 + 0.9 * (crumb - 0.5)) / 0.3 + 0.5)
        : fallen;
    return Math.max(
      torn * (1 - 0.94 * open),
      // a flank of many steps is under snow as a whole: its light tells them (`snow`)
      Math.min(1, 2.2 * winter) * unit(this.flank[p] / 0.6) * unit((crumb - 0.05) / 0.1),
      Math.min(1, (1.2 + 0.8 * this.calm[p]) * winter) * Math.max(cap, edge, drift, face),
    );
  }
  /** Lights the snow at pixel `p`, `share` of the ground: white on the shoulder, blue below it. */
  snow(p: number, color: number[], share: number) {
    const at = this.at(p);
    if (at >= 2 || share <= 0) return;
    const v = this.drifted(p, at),
      light = this.light(p, v),
      away = unit(-this.facing[p] / 50),
      close = this.close[p],
      // here and there one of many is all but lost for a stretch
      seen = 1 - 0.3 * close * (1 - unit((this.blotch(p, 50, 5317) - 0.18) / 0.1)),
      // on a hill the blue lies right under the shoulder and is gone half a tile on
      under =
        unit(v / 0.25) *
        // (and sooner where the next one follows, or all of the slope were blue)
        (1 - unit((v - 0.7 - 0.3 * away + 0.3 * close) / (0.8 - 0.3 * close))) *
        // (of a flank a few are seen and the others hinted)
        (0.72 + 0.28 * this.weight[p] - 0.52 * this.flank[p] * (1 - this.weight[p])) *
        (0.85 + 0.5 * close - 0.6 * this.flank[p]) *
        // (none of it on the edge of the next)
        (1 - close * (this.front[p] > 0 || this.low[p] <= 0 ? 0 : unit(this.crest[p] / 0.6))) *
        seen,
      // (of a step that falls away the shade is all there is to tell it)
      old = Math.max(0, 1 - light) * (1 + 0.6 * away),
      deep = (old + (HILL_BLUE * under - old) * this.calm[p]) * share,
      // the shoulder that the foot of the step above reaches as far as is this one's all the same
      next = this.front[p] > 0 || this.low[p] <= 0 ? v : this.crest[p] - 1,
      // where steps are close the white of their shoulders tells them more than any blue
      shoulder =
        0.8 *
        close *
        (0.5 + 0.5 * this.weight[p]) *
        (1 - 0.7 * this.flank[p]) *
        unit((1 + next) / 0.7) *
        (1 - unit((next - 0.05) / 0.3)),
      lit = Math.max(Math.max(0, light - 1) * 3, shoulder) * seen * share;
    for (let c = 0; c < 3; c++) {
      color[c] *= 1 - deep * SNOW_SHADE[c];
      color[c] += (255 - color[c]) * Math.min(0.6 + 0.2 * close, lit);
    }
  }

  /** What grows on the slopes of the chunk, each at its depth in the picture. */
  strokes(brush: Brush, free: (x: number, y: number) => boolean, out: Stroke[]) {
    for (const { a, b, key } of this.laid) {
      const x = (a.wx + b.wx) / 2 - this.ox,
        y = (a.wy + b.wy) / 2 - this.oy;
      if (a.hidden || b.hidden || !free(x, y)) continue;
      const roll = (n: number) => hash2(key + n * 131, n * 17 - key, 5281),
        depth = (a.at[1][1] + b.at[1][1]) / 2,
        layer = (k: number, draw: () => void) =>
          out.push({ depth: depth + k * 14 + roll(900 + k), draw });
      if (a.near + b.near < -0.7) layer(0, () => this.behind(a, b, brush, roll));
      else {
        layer(0, () => this.face(a, b, brush, roll));
        layer(1, () => this.foot(a, b, brush, roll));
        layer(1.1, () => this.stones(a, b, brush, roll));
      }
      layer(1.2, () => this.shoulder(a, b, brush, roll));
    }
  }

  /** The long grass of a face, hanging, and roots and stones where it is bare. */
  private face(a: Node, b: Node, brush: Brush, roll: (n: number) => number) {
    const bare = (a.bare + b.bare) / 2;
    // in tufts: some stretches have little of it
    const lush = unit((surfaceNoise(a.wx * 2.3 - 6, a.wy * 2.3 + 3, 5293) - 0.25) / 0.4);
    const broad = Math.hypot(a.at[2][0] - a.at[1][0], a.at[2][1] - a.at[1][1]) / 14;
    for (
      let n = 0;
      n < (4 + Math.round(8 * lush)) * (0.3 + 0.7 * a.weight) * Math.max(1, Math.min(1.8, broad));
      n++
    ) {
      const t = roll(n),
        v = -0.05 + 0.95 * roll(20 + n),
        [X, Y, dx, dy] = on(a, b, t, v),
        long = Math.hypot(dx, dy) || 1,
        reach = a.size * (2.2 + 6.5 * roll(40 + n) ** 2) * (1 - 0.45 * bare * roll(60 + n)),
        // it hangs the way the slope falls, and the lower end more
        ex = (dx / long) * reach * 0.62 + (roll(80 + n) - 0.5) * 3,
        ey = (dy / long) * reach * 0.5 + reach * 0.55;
      if (bare > 0.5 && v > 0.4 && roll(100 + n) < 0.35) continue;
      const grass = brush.dip(lerp(a.wx, b.wx, t) - this.ox, lerp(a.wy, b.wy, t) - this.oy, COOLED),
        lit = roll(120 + n);
      if (brush.litter) fallen(brush, X, Y, 1 + 0.7 * roll(160 + n), 6.3 * roll(140 + n), lit);
      if (!grass) continue;
      brush.blade(
        hanging(X, Y, ex, ey, 0.8 + 0.7 * roll(140 + n)),
        v < 0.3 && lit > 0.5 ? 96 : 50 + 36 * lit + 20 * a.calm * (1 - 0.6 * lit),
      );
    }
    if (bare < 0.25) return;
    if (roll(200) < 0.12 * bare) {
      const [X, Y, dx, dy] = on(a, b, roll(201), 0.16),
        reach = (0.5 + 0.4 * roll(202)) * Math.min(1, 9 / (Math.hypot(dx, dy) || 1));
      brush.ink(ROOT[0], ROOT[1], ROOT[2]);
      const bend = (roll(203) - 0.5) * 7;
      brush.blade(hanging(X, Y, dx * reach + bend, dy * reach, 1.1), 62);
      brush.blade(hanging(X - 0.2, Y - 0.2, dx * reach + bend, dy * reach, 0.6), 104);
    }
  }

  /** The foot: tall dark grass that stands before the face, leaves and a stone that rolled down. */
  private foot(a: Node, b: Node, brush: Brush, roll: (n: number) => number) {
    const x = (a.wx + b.wx) / 2,
      y = (a.wy + b.wy) / 2,
      thick = unit((surfaceNoise(x * 0.9 + 3, y * 0.9 - 11, 5283) - 0.3) / 0.36),
      old = unit((surfaceNoise(x * 0.7 - 9, y * 0.7 + 5, 5285) - 0.46) / 0.16);
    for (let n = 0; n < 3; n++) {
      if (roll(300 + n) > old * 0.9 * (1 - a.stony)) continue;
      const [X, Y] = on(a, b, roll(310 + n), 0.95 + 0.55 * roll(320 + n)),
        c = LEAVES[Math.floor(3 * roll(330 + n))],
        r = 0.9 + 0.8 * roll(340 + n),
        turn = roll(350 + n) - 0.5;
      brush.ink(c[0], c[1], c[2]);
      brush.blade(
        [
          [X - r, Y - turn],
          [X, Y - 0.55],
          [X + r, Y + turn],
          [X, Y + 0.55],
        ],
        68 + 34 * roll(360 + n),
      );
    }
    const many = Math.round((1 + 6 * thick) * (0.15 + 0.85 * a.weight));
    for (let n = 0; n < many; n++) {
      const t = roll(400 + n),
        [X, Y] = on(a, b, t, 0.82 + 0.5 * roll(410 + n) ** 1.4);
      if (!brush.dip(lerp(a.wx, b.wx, t) - this.ox, lerp(a.wy, b.wy, t) - this.oy, COOLED))
        continue;
      const high = a.size * (2 + 5.5 * roll(420 + n) ** 1.8) * (0.6 + 0.6 * thick);
      brush.blade(
        standing(X, Y + 1, high, (roll(430 + n) - 0.5) * 0.9 * high, 0.9 + 0.5 * roll(440 + n)),
        42 + 40 * roll(450 + n) + 22 * a.calm * (1 - roll(450 + n)),
      );
    }
  }

  /** Small stones where the earth is bare, and now and then a larger one that came to rest at the foot. */
  private stones(a: Node, b: Node, brush: Brush, roll: (n: number) => number) {
    if (roll(210) < 0.17 * (a.bare + b.bare) * a.size * a.size) {
      const [X, Y] = on(a, b, roll(211), 0.45 + 0.6 * roll(212));
      stone(brush, X, Y, 1.1 + 2 * roll(213) ** 2, roll);
    }
    if (roll(370) < 0.03 * a.size * a.size * (1 - 0.6 * a.stony)) {
      const [X, Y] = on(a, b, roll(371), 1.2);
      stone(brush, X, Y, 1.8 + 1.8 * roll(372), roll);
    }
  }

  /** The turf that rounds over: blades that lean down the slope, in locks of very unequal size. */
  private shoulder(a: Node, b: Node, brush: Brush, roll: (n: number) => number) {
    const x = (a.wx + b.wx) / 2,
      y = (a.wy + b.wy) / 2,
      lock = unit((surfaceNoise(x * 1.9 + 2, y * 1.9 + 6, 5287) - 0.34) / 0.32),
      away = a.near + b.near < -0.5;
    for (let n = 0; n < 4 + Math.round(5 * lock); n++) {
      const t = roll(500 + n),
        v = (away ? -0.25 : -0.45) + (away ? 0.3 : 0.62) * roll(510 + n),
        [X, Y, dx, dy] = on(a, b, t, v);
      if (!brush.dip(lerp(a.wx, b.wx, t) - this.ox, lerp(a.wy, b.wy, t) - this.oy, 0.3)) continue;
      const long = Math.hypot(dx, dy) || 1,
        reach = a.size * (1.2 + (2 + 5.5 * lock) * roll(520 + n) ** 2.6),
        // the small ones are near the turf's own tone: alike and dark they were a row of commas
        tone = 92 + 26 * roll(530 + n) - 14 * Math.min(1, reach / 6) * roll(535 + n);
      if (away)
        // one sees their tips against the shade behind
        brush.blade(
          standing(X, Y + 1, reach * 0.9, (roll(540 + n) - 0.5) * reach, 1),
          Math.min(116, tone + 6),
        );
      else
        brush.blade(
          hanging(
            X,
            Y,
            (dx / long) * reach + (roll(540 + n) - 0.5) * 2.2,
            (dy / long) * reach * 0.7 + reach * 0.25,
            0.8 + 0.6 * roll(550 + n),
          ),
          tone,
        );
    }
  }

  /** The tall grass of the ground behind a step that falls away: its tips overlap the edge. */
  private behind(a: Node, b: Node, brush: Brush, roll: (n: number) => number) {
    const thick = unit(
      (surfaceNoise(((a.wx + b.wx) / 2) * 0.9, ((a.wy + b.wy) / 2) * 0.9, 5289) - 0.28) / 0.36,
    );
    for (let n = 0; n < (2 + Math.round(6 * thick)) * (0.3 + 0.7 * a.weight); n++) {
      const t = roll(600 + n),
        [X, Y] = on(a, b, t, 1.02 + 0.3 * roll(610 + n));
      if (!brush.dip(lerp(a.wx, b.wx, t) - this.ox, lerp(a.wy, b.wy, t) - this.oy, COOLED))
        continue;
      const high = a.size * (2 + 4.5 * roll(620 + n) ** 1.7) * (0.6 + 0.6 * thick);
      brush.blade(
        standing(X, Y + 1.4, high, (roll(630 + n) - 0.5) * high, 0.9 + 0.4 * roll(640 + n)),
        48 + 36 * roll(650 + n),
      );
    }
  }
}
/** How cool the grass of a face and a foot is. */
const COOLED = 1;
const CORNER = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const,
  DRY = [1.16, 0.98, 0.66],
  COOL = [-0.34, 0.03, -0.06],
  SNOW_SHADE = [0.62, 0.42, 0.18],
  /** how deep the blue under a hill's shoulder is */
  HILL_BLUE = 0.4;
const stray: [number, number] = [0, 0],
  fall: [number, number] = [0, 0];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The point `t` along and `v` down the slope between two nodes, and which way it goes down there. */
function on(a: Node, b: Node, t: number, v: number) {
  const s = clamp(Math.floor(v + 1), 0, 2),
    w = v + 1 - s,
    side = (k: number) =>
      [lerp(a.at[k][0], b.at[k][0], t), lerp(a.at[k][1], b.at[k][1], t)] as const,
    [x0, y0] = side(s),
    [x1, y1] = side(s + 1),
    [fx0, fy0] = side(1),
    [fx1, fy1] = side(2);
  return [lerp(x0, x1, w), lerp(y0, y1, w), fx1 - fx0, fy1 - fy0] as const;
}
/** A blade that grows at (X, Y) and hangs over by (ex, ey). */
const hanging = (X: number, Y: number, ex: number, ey: number, wide: number) =>
  [
    [X - wide / 2, Y],
    [X + wide / 2, Y],
    [X + ex * 0.62 + wide * 0.42, Y + ey * 0.42],
    [X + ex, Y + ey],
    [X + ex * 0.62 - wide * 0.42, Y + ey * 0.42 + 0.3],
  ] as const;
/** One that stands at (X, Y), its tip `lean` to the side. */
const standing = (X: number, Y: number, high: number, lean: number, wide: number) =>
  [
    [X - wide / 2, Y],
    [X + wide / 2, Y],
    [X + lean * 0.34 + wide * 0.34, Y - high * 0.55],
    [X + lean, Y - high],
    [X + lean * 0.34 - wide * 0.34, Y - high * 0.55],
  ] as const;
/** A fallen leaf on a slope, its light half and its dark one over a small shade. */
function fallen(brush: Brush, X: number, Y: number, long: number, turn: number, lit: number) {
  const dx = Math.cos(turn) * long,
    dy = Math.sin(turn) * long * 0.8,
    nx = Math.sin(turn) * long * 0.55 * (Math.cos(turn) > 0 ? 1 : -1),
    ny = -Math.abs(Math.cos(turn)) * long * 0.48,
    half = (k: number, o: number) =>
      [
        [X - dx + o, Y - dy + o],
        [X + nx * k + o, Y + ny * k + o],
        [X + dx + o, Y + dy + o],
      ] as const;
  brush.blade(half(1.2, 0.5), 36);
  brush.blade(half(-1.2, 0.5), 36);
  brush.blade(half(-1, 0), 50 + 22 * lit);
  brush.blade(half(1, 0), 78 + 44 * lit);
}
/** A stone half in the ground: its shade, its body and its lit top. */
function stone(brush: Brush, X: number, Y: number, r: number, roll: (n: number) => number) {
  const ring = (dx: number, dy: number, a: number, b: number) =>
    Array.from({ length: 7 }, (_, i) => {
      const t = (i / 7) * 2 * Math.PI,
        own = 0.82 + 0.3 * roll(800 + i);
      return [X + dx + Math.cos(t) * a * own, Y + dy + Math.sin(t) * b * own] as const;
    });
  brush.ink(STONE[0], STONE[1], STONE[2]);
  brush.blade(ring(0.5, 0.5, r * 1.15, r * 0.75), 36);
  brush.blade(ring(0, 0, r, r * 0.68), 72);
  brush.blade(ring(-r * 0.18, -r * 0.22, r * 0.66, r * 0.36), 104);
}
