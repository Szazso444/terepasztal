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
/** World px the shade behind a step that looks away is deep, and its lip is broad. */
const SHADED = 21,
  LIP = 4.2;
const SHADE: RGB = [150, 98, 58],
  LIT: RGB = [255, 234, 184],
  SHADE_COLD: RGB = [122, 100, 86],
  LIT_COLD: RGB = [250, 243, 224];
/** The beds of its stone: the joint under each, its body and its lit top. */
const JOINT: RGB = [126, 80, 50],
  BED: RGB = [200, 148, 98],
  TOP: RGB = [240, 200, 146],
  STONE_COLD: RGB = [0.8, 0.88, 1.02];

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
 * after it weigh together, and the sums of `End`'s seen, away, x, y, own and stone. */
const KEPT = 8;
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
    let all = 0;
    at.fill(0);
    for (let q = 0; q < 4; q++) {
      const w = (q & 1 ? fx : 1 - fx) * (q & 2 ? fy : 1 - fy),
        k = (from + (y0 + (q >> 1)) * wide + x0 + (q & 1)) * KEPT,
        own = field[k + 1];
      if (w <= 0 || own <= 0 || Math.abs(field[k] - about) > 2 * APART) continue;
      all += w;
      at[0] += field[k] * w;
      for (let n = 2; n < KEPT; n++) at[n] += (field[k + n] / own) * w;
    }
    if (all <= 0) return false;
    for (let n = 0; n < KEPT; n++) at[n] /= all;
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
    const level = Math.max(0, Math.floor((z + 0.3) / this.step));
    if (this.read(level, i, j, depth)) {
      const far = at[0];
      if (far < 0) this.rim(-far, color, share * clamp(0.5 - far * this.scale));
      // on the pixels of the line itself the face covers as much as it has of them
      else if (far * this.scale < 1.5 + this.scale) {
        this.side(far, wx, wy, color, share * clamp(far * this.scale + 0.5), level);
        return;
      }
    }
    if (this.read(level + 1, i, j, depth) && at[0] > -1)
      this.side(Math.max(0, at[0]), wx, wy, color, share, level + 1);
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
      lasting = at[7];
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
      high = seen * (0.94 + 0.2 * bow + 0.34 * slump) + 2.2 * fine,
      q = far / Math.max(4, high),
      rock = lasting - 0.42 + (surfaceNoise(x / 1.4 + 3, y / 1.4 - 9, 5469) - 0.5) * 0.9;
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
      if (rock > -0.1) this.beds(x, y, wx, wy, q, high, streak, rock, away);
      mix(color, tone, share * 0.95 * body);
    }
    // the sharp dark right under the lip
    mix(color, cold ? SHADE_COLD : SHADE, share * 0.5 * (1 - unit((far - 0.4) / 2.6)) * away);
    if (q > 0.62 && q < 1.7)
      this.debris(
        ...([
          wx,
          wy,
          (rock > 0 ? 0.34 : 0.1) * (1 - Math.abs(q - 1.05) / 0.7),
          color,
          share,
        ] as const),
      );
  }
  /**
   * Beds of stone in the sand of `tone`: a few ledges one over the other, no two of one thickness, each lit on
   * its top and dark beneath, that come out of the sand and go into it again each at a place of its own, and
   * are split here and there.
   */
  private beds(
    x: number,
    y: number,
    wx: number,
    wy: number,
    q: number,
    high: number,
    streak: number,
    rock: number,
    away: number,
  ) {
    const wave = (surfaceNoise(x * 1.3 + 2, y * 1.3, 5473) - 0.5) * 0.3,
      // it broke in blocks, each a little higher or lower than the next
      turn = surfaceNoise(x * 1.5 - 5, y * 1.5 + 1, 5478) * 13,
      piece = Math.floor(turn),
      edge = Math.min(turn - piece, piece + 1 - turn),
      rough =
        (hash2(piece, 3, 5480) - 0.5) * 0.15 +
        (surfaceNoise(x * 7, y * 7 + 4, 5474) - 0.5) * 0.12 +
        (surfaceNoise(wx * 13, wy * 13 - 8, 5482) - 0.5) * 0.1,
      s = q + wave + rough + 0.1,
      bed = s < 0.34 ? 0 : s < 0.56 ? 1 : 2,
      from = [0, 0.34, 0.56][bed],
      to = [0.34, 0.56, 0.95][bed],
      // world px down from its top, and up from its foot
      top = (s - from) * high,
      foot = (to - s) * high,
      out = rock + (surfaceNoise(x * 1.7 + bed * 7.7, y * 1.7 - bed * 3.1, 5475) - 0.5) * 0.7;
    const cover = unit(out / 0.07) * (s > 0.04 ? 1 : 0) * unit(foot / 1.2 + 0.2);
    if (cover <= 0) return;
    const own = hash2(bed * 3 + piece, bed, 5477),
      // not every joint goes through every bed
      split = hash2(piece, bed, 5484) < 0.6 ? 1 - unit((edge - 0.03) / 0.07) : 0;
    for (let c = 0; c < 3; c++) stone[c] = BED[c] * (0.84 + 0.24 * own + streak * 0.5);
    mix(stone, TOP, 0.9 * (1 - unit((top - 1.1) / 0.8)) * (1 - 0.3 * away));
    mix(stone, JOINT, 0.72 * (1 - unit((foot - 0.5) / 1.3)));
    mix(stone, JOINT, 0.6 * split * unit(top / 1.5));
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
