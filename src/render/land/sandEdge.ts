/**
 * The body of a step of the sand desert, whichever way it looks. Everything is measured from the line of
 * its crest on the picture, so a step has the same height all round a hill or a hollow:
 *
 *  - Where its side can be seen there is a face as high as the step: dark under the lip, lighter down it,
 *    with tongues of sand that have slid down it and a heap in the light at its foot. Where the step is rock
 *    the joined faces of sandWalls.ts stand before it.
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
  LIT: RGB = [255, 232, 180],
  HEAP: RGB = [243, 199, 131],
  HEAP_COLD: RGB = [222, 203, 168],
  SHADE_COLD: RGB = [122, 100, 86],
  LIT_COLD: RGB = [250, 243, 224];
/** The beds of its stone: the joint under each, its body and its lit top. */
const JOINT: RGB = [117, 75, 49],
  BED: RGB = [204, 154, 102],
  TOP: RGB = [235, 193, 134];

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
 * after it weigh together, the sums of `End`'s seen, away, x, y, own, stone, v and u. */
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
        field[k + 9] += w * (a.u + (b.u - a.u) * t);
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
      // the sun finds it here and there, where the wind has left it sharp; elsewhere it is round and dull
      sharp = unit((surfaceNoise(x / 0.8 + 5, y / 0.8 - 3, 5487) - 0.4) / 0.28),
      wide = (1 + (LIP - 1) * hidden) * (0.5 + 0.8 * sharp),
      k = 1 - unit((far - wide * 0.1) / (wide * 1.3));
    share *= at[6];
    mix(
      color,
      this.cold ? LIT_COLD : LIT,
      share * k * (0.05 + 0.3 * sharp + (0.14 + 0.16 * sharp) * hidden),
    );
  }
  /** The side and what lies before it, `far` world px out from the crest of `level`. */
  private side(far: number, wx: number, wy: number, color: number[], share: number, level: number) {
    const cold = this.cold ? 1 : 0,
      seen = at[2],
      away = at[3],
      hidden = 1 - unit((seen - 3) / 9),
      facing = unit((at[8] - 0.58) / 0.26),
      // sand runs down the picture too where the slope is seen from its side: the place on the crest it came from
      run = far * Math.min(1, Math.abs(at[9]) * 1.15),
      way = at[9] < 0 ? -1 : 1,
      tX = -at[8] * way * run,
      tY = at[9] * way * run,
      x = at[4] + this.shiftX - (tX / 32 + tY / 16) / 2,
      y = at[5] + this.shiftY - (tY / 16 - tX / 32) / 2;
    share *= at[6];
    if (hidden > 0) {
      const k = 1 - far / (SHADED * (0.7 + 0.6 * surfaceNoise(x / 0.9, y / 0.9, 5461)));
      if (k > 0) mix(color, cold ? SHADE_COLD : SHADE, share * hidden * (0.66 * k * k + 0.05 * k));
    }
    if (hidden >= 1) return;
    share *= 1 - hidden;
    // tongues of sand that have slid, no two of one length or breadth: between them the slope is steeper
    const slid = surfaceNoise(x * 2.9 + level, y * 2.9, 5461),
      fine = surfaceNoise(x * 9, y * 9 + level, 5463) - 0.5,
      lobe = unit((slid - 0.36) / 0.3),
      foot =
        Math.max(
          5,
          seen * (0.68 + 0.3 * surfaceNoise(x / 1.3, y / 1.3 + level, 5467)) * (0.8 + 0.2 * facing),
        ) *
          (0.86 + 0.52 * lobe) +
        3 * fine,
      g = far / foot,
      grain = hash2(Math.floor(wx * 70), Math.floor(wy * 70), 5465) - 0.5;
    if (g < 1) {
      // one flank of a tongue is lit, the other in shade
      const flank = surfaceNoise(x * 2.9 + level + 0.16, y * 2.9 - 0.16, 5461) - slid;
      faceTone(clamp(0.6 * g + 0.16 * lobe * unit(g * 4)), away, cold, tone);
      const light =
        Math.max(-15, Math.min(15, flank * 95)) * unit(g * 5) * (1 - 0.5 * g) +
        fine * 20 * (1 - 0.6 * g) +
        grain * 17;
      for (let c = 0; c < 3; c++) tone[c] += light;
      // what has come to rest is heaped at the foot, and lies in the light
      mix(tone, cold ? HEAP_COLD : HEAP, 0.62 * unit((g - 0.66 + 0.16 * fine) / 0.22));
      // and here and there it runs over the crest
      const over = unit(
          (surfaceNoise(x * 1.15 - 9, y * 1.15 + level * 3, 5469) * 0.76 +
            surfaceNoise(x * 3.7 + 2, y * 3.7, 5470) * 0.24 -
            0.6) /
            0.05,
        ),
        long = 0.25 + 0.6 * surfaceNoise(x * 4.3, y * 4.3, 5471);
      if (over > 0) mix(tone, cold ? HEAP_COLD : HEAP, 0.8 * over * (1 - unit((g - long) / 0.14)));
      // the dark right under the lip is deep below an overhang and gone where sand runs over it
      const hang = unit((surfaceNoise(x * 1.7 + 4, y * 1.7, 5473) - 0.34) / 0.3);
      mix(
        tone,
        cold ? SHADE_COLD : SHADE,
        (0.34 + 0.46 * hang) * (1 - over) * (1 - unit((far - 0.5) / (1.4 + 2.4 * hang))) * away,
      );
      mix(color, tone, share * 0.97 * (1 - unit((g - 1) * foot + 1.2)));
    } else {
      // a narrow shade where the heap meets the ground
      const k = 1 - (far - foot) / 2.6;
      if (k > 0) mix(color, cold ? SHADE_COLD : SHADE, share * 0.34 * k * (0.5 + 0.5 * lobe));
    }
    if (g > 0.5) this.debris(wx, wy, 0.3 * (1 - Math.abs(g - 1.05) / 0.5), color, share);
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
