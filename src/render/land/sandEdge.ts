/**
 * The body of a step of the sand desert, whichever way it looks. Everything is measured from the line of
 * its crest on the picture, so a step has the same height all round a hill or a hollow:
 *
 *  - Where its side can be seen there is a face as high as the step: dark under the lip, lighter down it,
 *    loose sand in some stretches and beds of stone in others, and at its foot what has come down.
 *  - Where it turns away from the camera nothing of the side is seen. There the upper ground ends in a broad
 *    lip in the light, and the lower ground behind it begins in shade that thins out away from it.
 *
 * Which of the two a stretch is, and every mixture of them, follows from how much of the side the camera
 * sees (`Edge.seen`). The line comes cell by cell (sandWalls.ts) and is a function of the world alone.
 */
import { hash2 } from '../../engine/rng';
import { surfaceNoise } from '../terrainMaterials';
import { faceTone } from './slipface';

type RGB = readonly [number, number, number];
/** A short piece of a crest's line, in tiles of the map, and what the step is there. */
export interface Edge {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** the way down from it on the map, unit length */
  nx: number;
  ny: number;
  hi: number;
  lo: number;
  stone: number;
  /** how much of it is the sand desert's: it runs out into other land */
  own: number;
  /** the same way averaged over a stretch, at its two ends: on the map, and across the line on the picture */
  ends?: readonly End[];
}
interface End {
  X: number;
  Y: number;
  /** out of the step on the picture, unit length */
  u: number;
  v: number;
  /** world px of the side that are seen; how far it looks away from the sun, 0 to 1 */
  seen: number;
  away: number;
  /** where on the map it is, and `Edge.own` and `Edge.stone` there */
  x: number;
  y: number;
  own: number;
  stone: number;
}
interface Picture {
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
}

/** Tiles a side is wide on the map, and tiles round a point its crest's turn is averaged over. */
const WIDE = 0.34,
  STRETCH = 0.42;
/** World px out from a crest, and in over the upper ground, that it marks. */
const OUT = 34,
  IN = 7;
/** World px a wall that looks at the camera is high on the picture, with the foot of its slope. */
const WALL = 16;
/** Lattice points to either side over which the end of a wall is buried in sand. */
const ROOM = 13;
/** World px the shade behind a step that looks away is deep, and its lip is broad. */
const SHADED = 21,
  LIP = 4.2;
const SHADE: RGB = [150, 98, 58],
  LIT: RGB = [255, 234, 184],
  SHADE_COLD: RGB = [122, 100, 86],
  LIT_COLD: RGB = [250, 243, 224];
/** The beds of its stone: the joint under each, its body and its lit top. */
const JOINT: RGB = [117, 75, 49],
  BED: RGB = [204, 154, 102],
  TOP: RGB = [235, 193, 134],
  STONE_COLD: RGB = [0.8, 0.88, 1.02];

/** Pixels to either side of a crest's line over which its two sides pass into each other. */
const SOFT = 0.9;

const clamp = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t);
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const tone = [0, 0, 0];
const mix = (out: number[], to: readonly number[], k: number) => {
  for (let c = 0; c < 3; c++) out[c] += (to[c] - out[c]) * k;
};

/** What `edge` is at its end (x, y), from the pieces `near` it: how the crest turns is told by a stretch of it. */
function endOf(x: number, y: number, edge: Edge, near: readonly Edge[]): End {
  let sx = edge.nx * 0.02,
    sy = edge.ny * 0.02,
    all = 1e-3,
    own = edge.own * 1e-3,
    stone = edge.stone * 1e-3;
  for (const o of near) {
    // (the far side of a thin spur is not this crest)
    if (o.hi !== edge.hi || o.nx * edge.nx + o.ny * edge.ny < -0.3) continue;
    const far = Math.hypot((o.ax + o.bx) / 2 - x, (o.ay + o.by) / 2 - y) / STRETCH;
    if (far >= 1) continue;
    const share = (1 - far * far) * Math.hypot(o.bx - o.ax, o.by - o.ay);
    sx += o.nx * share;
    sy += o.ny * share;
    all += share;
    own += o.own * share;
    stone += o.stone * share;
  }
  const l = Math.hypot(sx, sy) || 1,
    nx = sx / l,
    ny = sy / l,
    // across the crest's line on the picture: its run is the map's (-ny, nx)
    u0 = -(nx - ny) * 16,
    v0 = -(nx + ny) * 32,
    g = Math.hypot(u0, v0),
    turn = u0 * (nx - ny) + v0 * (nx + ny) > 0 ? 1 : -1,
    u = (u0 / g) * turn,
    v = (v0 / g) * turn,
    rise = edge.hi - edge.lo;
  return {
    ...{ X: (x - y) * 32, Y: (x + y) * 16 - edge.hi, u, v },
    seen: (nx - ny) * 32 * WIDE * u + ((nx + ny) * 16 * WIDE + rise) * v,
    away: 0.55 + 0.45 * unit(0.5 + (nx - ny) * 0.5),
    ...{ x, y, own: unit(own / all / 0.85), stone: stone / all },
  };
}

/** Numbers a lattice point: how far off the crest is (world px, below 0 on the upper ground), what the sums
 * after it weigh together, the sums of `End`'s seen, away, x, y, own, stone and v, and
 * how far straight down the picture from the crest it is: what is level on a wall lies there, not square to the line. */
const KEPT = 10;
/** World px between two lattice points: what is kept runs straight from one to the next. */
const APART = 2;
const at = new Float64Array(KEPT);

export class SandEdge {
  any = false;
  /**
   * For every level, at points of a lattice: how far the nearest of its crest is, and what the crest about
   * there is like. That is an average of all of it, the nearest first, so it has no jump where the line bends.
   */
  private field = new Float32Array(0);
  private wide = 0;
  private high = 0;
  private levels = 0;
  private step = 1;
  private scale = 1;
  private shiftX = 0;
  private shiftY = 0;
  private cold = false;
  private room = 0;

  /** Measures picture `pic` from `edges`; `near` gives the pieces about one of them; the map begins at (ox, oy). */
  begin(
    edges: readonly Edge[],
    near: (e: Edge) => readonly Edge[],
    pic: Picture,
    ox: number,
    oy: number,
    cold: boolean,
  ) {
    this.any = edges.length > 0;
    if (!this.any) return;
    this.scale = pic.scale;
    this.shiftX = ox;
    this.shiftY = oy;
    this.cold = cold;
    this.step = edges[0].hi - edges[0].lo;
    this.wide = Math.ceil(pic.width / pic.scale / APART) + 2;
    this.high = Math.ceil(pic.height / pic.scale / APART) + 2;
    this.levels = 0;
    for (const e of edges) this.levels = Math.max(this.levels, Math.round(e.hi / this.step));
    const size = this.wide * this.high * this.levels * KEPT;
    if (this.field.length < size) this.field = new Float32Array(size);
    else this.field.fill(0, 0, size);
    for (const e of edges) {
      if (!e.ends) {
        const list = near(e);
        e.ends = [endOf(e.ax, e.ay, e, list), endOf(e.bx, e.by, e, list)];
      }
      this.measure(Math.round(e.hi / this.step) - 1, e.ends[0], e.ends[1], pic);
    }
  }
  private measure(level: number, a: End, b: End, pic: Picture) {
    const { field, wide, high } = this,
      from = level * wide * high,
      // (the lattice begins half a px before the picture)
      left = pic.left - 0.5,
      top = pic.top - 0.5,
      dx = b.X - a.X,
      dy = b.Y - a.Y,
      l = dx * dx + dy * dy || 1e-9,
      long = Math.sqrt(l) + 0.01,
      // no further than its face and what lies before it can come
      reach = Math.min(OUT, Math.max(SHADED, 1.6 * Math.max(a.seen, b.seen) + 5)),
      // what lies out of it, and a little of what lies in
      mu = (a.u + b.u) / 2,
      mv = (a.v + b.v) / 2,
      i0 = Math.max(0, Math.floor((Math.min(a.X, b.X) - (mu < 0.3 ? reach : IN) - left) / APART)),
      i1 = Math.min(
        wide - 1,
        Math.ceil((Math.max(a.X, b.X) + (mu > -0.3 ? reach : IN) - left) / APART),
      ),
      j0 = Math.max(0, Math.floor((Math.min(a.Y, b.Y) - (mv < 0.3 ? reach : IN) - top) / APART)),
      j1 = Math.min(
        high - 1,
        Math.ceil((Math.max(a.Y, b.Y) + (mv > -0.3 ? reach : IN) - top) / APART),
      );
    for (let j = j0; j <= j1; j++) {
      const y = top + j * APART - a.Y;
      for (let i = i0; i <= i1; i++) {
        const x = left + i * APART - a.X,
          t = clamp((x * dx + y * dy) / l),
          px = x - dx * t,
          py = y - dy * t,
          far = px * px + py * py;
        if (far > reach * reach) continue;
        const side = px * (a.u + (b.u - a.u) * t) + py * (a.v + (b.v - a.v) * t);
        // (what lies past the end of a piece and not before it is another's to tell)
        if (far > 4 && side * side < 0.1 * far) continue;
        if (side < 0 && far > IN * IN) continue;
        const k = (from + j * wide + i) * KEPT,
          w = long / (far + 2) ** 3,
          was = field[k],
          known = field[k + 1] > 0;
        // (one so much further off weighs nothing)
        if (known && far > 9 * was * was + 60) continue;
        if (!known || far < was * was) field[k] = side < 0 ? -Math.sqrt(far) : Math.sqrt(far);
        field[k + 1] += w;
        field[k + 2] += w * (a.seen + (b.seen - a.seen) * t);
        field[k + 3] += w * (a.away + (b.away - a.away) * t);
        field[k + 4] += w * (a.x + (b.x - a.x) * t);
        field[k + 5] += w * (a.y + (b.y - a.y) * t);
        field[k + 6] += w * (a.own + (b.own - a.own) * t);
        field[k + 7] += w * (a.stone + (b.stone - a.stone) * t);
        field[k + 8] += w * (a.v + (b.v - a.v) * t);
      }
    }
    // and the columns right under it
    if (mv < 0.3 || Math.abs(dx) < 1e-6) return;
    const [l0, l1] = a.X < b.X ? [a, b] : [b, a],
      c0 = Math.max(0, Math.ceil((l0.X - left) / APART - 0.02)),
      c1 = Math.min(wide - 1, Math.floor((l1.X - left) / APART + 0.02));
    for (let i = c0; i <= c1; i++) {
      const y = l0.Y + ((l1.Y - l0.Y) * (left + i * APART - l0.X)) / (l1.X - l0.X),
        first = Math.max(0, Math.ceil((y - top) / APART - 1)),
        last = Math.min(high - 1, Math.floor((y + OUT - top) / APART));
      for (let j = first; j <= last; j++) {
        const k = (from + j * wide + i) * KEPT + 9,
          // (from 100 on, as 0 is none)
          down = top + j * APART - y + 100;
        if (!field[k] || down < field[k]) field[k] = down;
      }
    }
  }
  /** Reads the field of `level` at pixel (i, j) into `at`; false where its crest is not near. */
  private read(level: number, i: number, j: number, depth: number) {
    if (level < 1 || level > this.levels) return false;
    const { field, wide } = this,
      x = ((i + 0.5) / this.scale + 0.5) / APART,
      y = ((j + 0.5) / this.scale + 0.5) / APART,
      x0 = Math.floor(x),
      y0 = Math.floor(y),
      fx = x - x0,
      fy = y - y0,
      from = (level - 1) * wide * this.high;
    // the nearest point that is told of anything leads; one that tells of another crest has no part in it
    let about = NaN,
      most = 0;
    for (let q = 0; q < 4; q++) {
      const w = (q & 1 ? fx : 1 - fx) * (q & 2 ? fy : 1 - fy),
        k = (from + (y0 + (q >> 1)) * wide + x0 + (q & 1)) * KEPT;
      if (w > most && field[k + 1] > 0) {
        most = w;
        about = field[k];
      }
    }
    if (most <= 0) return false;
    let all = 0,
      under = 0,
      down = NaN;
    at.fill(0);
    for (let q = 0; q < 4; q++) {
      const w = (q & 1 ? fx : 1 - fx) * (q & 2 ? fy : 1 - fy),
        k = (from + (y0 + (q >> 1)) * wide + x0 + (q & 1)) * KEPT,
        own = field[k + 1];
      if (w <= 0 || own <= 0 || Math.abs(field[k] - about) > 2 * APART) continue;
      all += w;
      at[0] += field[k] * w;
      for (let n = 2; n < 9; n++) at[n] += (field[k + n] / own) * w;
      // (the same crest's, or none's)
      if (field[k + 9] && !(Math.abs(field[k + 9] - 100 - down) > 3 * APART)) {
        if (Number.isNaN(down)) down = field[k + 9] - 100;
        at[9] += (field[k + 9] - 100) * w;
        under += w;
      }
    }
    if (all <= 0) return false;
    for (let n = 0; n < 9; n++) at[n] /= all;
    at[9] = under > 0 ? at[9] / under : OUT;
    // how far the wall goes on to both sides: before it turns away the sand climbs it
    this.room = 0;
    if (under > 0 && at[8] > 0.58 && at[9] < WALL + 8) {
      const mid = Math.round(x),
        k = (from + Math.round(y) * wide + mid) * KEPT,
        goesOn = (n: number) => {
          // (beyond the picture it is taken to)
          if (mid + n < 0 || mid + n >= wide) return true;
          const o = k + n * KEPT,
            there = field[o + 9];
          // it lies up to half a px lower or higher for each px aside
          return (
            there > 0 &&
            Math.abs(there - 100 - at[9]) < 3 + Math.abs(n) * APART &&
            field[o + 7] > 0.3 * field[o + 1]
          );
        };
      let left = 0,
        right = 0;
      while (left < ROOM && goesOn(-left)) left++;
      while (right < ROOM && goesOn(right)) right++;
      this.room = clamp(Math.min(x - mid + left, mid - x + right) / (ROOM - 1));
    }
    at[6] *= about > IN ? all : 1;
    // a crest further off or nearer by, that only the picture brings there, is another one
    return Math.abs(at[4] + at[5] - depth) < 3.2;
  }

  /** Paints the step at pixel (i, j) over `color`, the ground of map depth `depth` and height `z` at world point (wx, wy). */
  paint(
    i: number,
    j: number,
    depth: number,
    z: number,
    wx: number,
    wy: number,
    color: number[],
    share: number,
  ) {
    if (!this.any || share <= 0) return;
    // the ground there is this level's, or the slope's under the next
    const level = Math.max(0, Math.floor((z + 0.3) / this.step)),
      near = 1.5 + this.scale;
    let crest = 0;
    if (this.read(level, i, j, depth)) {
      if (at[0] * this.scale < -SOFT) this.rim(-at[0], color, share);
      else if (at[0] * this.scale < near) crest = level;
    }
    if (!crest) {
      if (!this.read(level + 1, i, j, depth) || at[0] * this.scale < -near) return;
      crest = level + 1;
    }
    const off = at[0] * this.scale;
    if (off >= SOFT) {
      this.side(at[0], wx, wy, color, share, crest);
      return;
    }
    // on the line itself each of the two has as much of a pixel as lies on its side
    const upper = [color[0], color[1], color[2]];
    this.rim(Math.max(0, -at[0]), upper, share);
    this.side(Math.max(0, at[0]), wx, wy, color, share, crest);
    mix(color, upper, clamp(0.5 - off / (2 * SOFT)));
  }
  /** The lip, `far` world px in from the line. */
  private rim(far: number, color: number[], share: number) {
    const hidden = 1 - unit((at[2] - 3) / 9),
      x = at[4] + this.shiftX,
      y = at[5] + this.shiftY,
      bow = surfaceNoise(x / 0.9 + 5, y / 0.9 - 3, 5487),
      wide = (1.5 + (LIP - 1.5) * hidden) * (0.62 + 0.76 * bow),
      k = 1 - unit((far - wide * 0.15) / (wide * 1.35));
    share *= at[6];
    mix(color, this.cold ? LIT_COLD : LIT, share * k * (0.3 + (0.3 + 0.3 * bow) * hidden));
  }
  /** The side and what lies before it, `far` world px out from the crest of `level`. */
  private side(far: number, wx: number, wy: number, color: number[], share: number, level: number) {
    const cold = this.cold ? 1 : 0,
      seen = at[2],
      away = at[3],
      hidden = 1 - unit((seen - 3) / 9),
      // where on the crest it hangs from
      x = at[4] + this.shiftX,
      y = at[5] + this.shiftY,
      // what looks at the camera is a wall that goes straight down the picture; what is seen from its side is
      // a slope of sand alone
      facing = unit((at[8] - 0.58) / 0.26),
      drop = Math.max(0, at[9]);
    share *= at[6];
    if (hidden > 0) {
      const k = 1 - far / SHADED;
      if (k > 0) mix(color, cold ? SHADE_COLD : SHADE, share * hidden * (0.62 * k * k + 0.06 * k));
    }
    if (hidden >= 1) return;
    const bow = surfaceNoise(x / 1.15 + level, y / 1.15, 5461),
      // here and there the sand has given way: it lies lighter and runs out further
      slump = unit((surfaceNoise(x / 0.95 - 7, y / 0.95 + level, 5467) - 0.6) / 0.2),
      fine = surfaceNoise(x * 4.2, y * 4.2, 5463) - 0.5,
      high = seen * (0.94 + 0.2 * bow + 0.34 * slump) * (0.66 + 0.34 * facing) + 2.2 * fine,
      // how much of the wall is bare, from its crest down: sand has blown up against the rest
      across = wx - wy,
      bare =
        facing *
        this.room *
        // (where the line turns back there is no wall of this stretch any more)
        (1 - unit((drop - WALL - 2) / 5)) *
        (1 - 0.75 * unit((surfaceNoise(across / 1.3 + 3, level * 7.3, 5469) - 0.6) / 0.25)),
      loose = far / Math.max(4, high),
      q = loose + (drop / WALL - loose) * facing * unit(bare * 2);
    share *= 1 - hidden;
    // what has come down lies before it as a low apron, a little darker than the ground
    const apron = (1 - unit((q - 1) / (0.42 + 0.3 * slump))) * unit((q - 0.8) / 0.2);
    if (apron > 0) {
      faceTone(0.62, away, cold, tone);
      mix(color, tone, share * 0.36 * apron);
    }
    const body = 1 - unit((q - 0.84) / 0.24);
    if (body > 0) {
      // streaks that run down it, each as long as it will
      const streak = surfaceNoise(x * 7.5 + q * 0.7, y * 7.5, 5471) - 0.5,
        k = clamp(0.02 + 0.72 * q ** 0.8 + 0.2 * slump * unit(q * 3));
      faceTone(k, away, cold, tone);
      for (let c = 0; c < 3; c++) tone[c] += streak * 26 * (1 - q * 0.6);
      if (bare > 0.02) this.beds(across, wy, level, drop, bare, streak, away);
      mix(color, tone, share * 0.95 * body);
    }
    // the sharp dark right under the lip
    mix(color, cold ? SHADE_COLD : SHADE, share * 0.5 * (1 - unit((far - 0.4) / 2.6)) * away);
    if (q > 0.62 && q < 1.7)
      this.debris(
        ...([wx, wy, (0.1 + 0.24 * bare) * (1 - Math.abs(q - 1.05) / 0.7), color, share] as const),
      );
  }
  /**
   * Beds of stone in the sand of `tone`, `drop` world px under the crest: a few ledges one over the other, no two
   * of one thickness, each lit on its top and dark beneath. They are level, so each runs along under the
   * crest, and what the sand leaves `bare` of them ends in the slope of a drift.
   */
  private beds(
    across: number,
    wy: number,
    level: number,
    drop: number,
    bare: number,
    streak: number,
    away: number,
  ) {
    const row = level * 5.7,
      // it broke in blocks, no two of one width, each a little higher or lower than the next
      turn = surfaceNoise(across * 1.7 - 5, row, 5478) * 7 + across * 0.9,
      piece = Math.floor(turn),
      edge = Math.min(turn - piece, piece + 1 - turn),
      shift = (hash2(piece, level, 5480) - 0.5) * 3.4,
      s =
        drop +
        shift +
        (surfaceNoise(across * 9, row + drop * 0.1, 5474) - 0.5) * 1.8 +
        (surfaceNoise(across * 26, row + drop * 0.3, 5479) - 0.5) * 1.2,
      // the beds swell and run thin
      one = 5.4 + (surfaceNoise(across * 1.1 + 2, row, 5473) - 0.5) * 5,
      two = one + 1.2 + 6.4 * surfaceNoise(across * 1.3 - 8, row, 5472),
      drift = bare * (WALL + 4) + (surfaceNoise(across * 5, row, 5475) - 0.5) * 2.6;
    const cover = unit((drift - drop) / 1.8);
    if (cover <= 0) return;
    const bed = s < one ? 0 : s < two ? 1 : 2,
      // world px down from its top, and up from its foot
      top = s - [-3, one, two][bed],
      foot = [one, two, WALL + 3][bed] - s,
      own = hash2(piece * 3 + bed, bed + level, 5477),
      // not every joint goes through every bed
      split = hash2(piece, bed, 5484) < 0.65 ? 1 - unit((edge - 0.02) / 0.05) : 0,
      grain = surfaceNoise(across * 22, wy * 22, 5482) - 0.5;
    for (let c = 0; c < 3; c++)
      stone[c] = BED[c] * (0.78 + 0.3 * own + streak * 0.25 + grain * 0.22);
    if (bed > 0) mix(stone, TOP, 0.9 * (1 - unit((top - 1.1) / 0.9)) * (1 - 0.25 * away));
    mix(stone, JOINT, (0.45 + 0.35 * own) * (1 - unit((foot - 0.3) / 1.5)));
    mix(stone, JOINT, 0.6 * split * (bed ? unit(top / 1.5) : 1));
    // the flank of a block that juts out is turned from the light
    const flank = turn - piece;
    mix(stone, JOINT, 0.34 * unit((flank - 0.62) / 0.3) * (own > 0.35 ? 1 : 0));
    if (this.cold) for (let c = 0; c < 3; c++) stone[c] *= STONE_COLD[c];
    mix(tone, stone, cover);
  }
  /** Small stones at the foot, each lit from the left with its shade at its right. */
  private debris(wx: number, wy: number, much: number, color: number[], share: number) {
    if (much <= 0) return;
    const x = wx * 9,
      y = wy * 9,
      i = Math.floor(x),
      j = Math.floor(y);
    if (hash2(i, j, 5479) > much) return;
    const dx = x - i - 0.35 - 0.3 * hash2(i, j, 5481),
      dy = y - j - 0.35 - 0.3 * hash2(i, j, 5483),
      r = 0.16 + 0.2 * hash2(i, j, 5485),
      u = (dx - dy) / r / 1.3,
      v = (dx + dy) / r / 1.3;
    if (u * u + v * v < 1) mix(color, u + v < -0.1 ? TOP : BED, 0.85 * share);
    else if ((u - 0.8) ** 2 + (v - 0.5) ** 2 < 1) mix(color, JOINT, 0.4 * share);
  }
}
const stone = [0, 0, 0];
