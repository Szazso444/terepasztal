/**
 * The body of a step of the sand desert, whichever way it looks. Everything is measured from the line of
 * its crest on the picture, so a step has the same height all round a hill or a hollow:
 *
 *  - Where its side can be seen there is a face as high as the step: dark under the lip, lighter down it,
 *    with slides that begin narrow at the crest and widen downward, and no edge where it meets the ground. Where the step is rock
 *    the joined faces of sandWalls.ts stand before it.
 *  - Where it turns away from the camera nothing of the side is seen. There the upper ground ends in a broad
 *    lip in the light, and the lower ground behind it begins in shade that thins out away from it.
 *
 * Which of the two a stretch is, and every mixture of them, follows from how much of the side the camera
 * sees (`Edge.seen`). The line comes cell by cell (sandWalls.ts) and is a function of the world alone.
 */
import { hash2 } from '../../engine/rng';
import { surfaceNoise } from '../terrainMaterials';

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
  /** world px its slope runs out where it has given way, 0 elsewhere */
  long: number;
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
/** World px the shade behind a step that looks away is deep. */
const SHADED = 21;
const SHADE: RGB = [150, 98, 58],
  LIT: RGB = [255, 232, 180],
  /* how much of each colour full shade takes from the sand */
  DIM: RGB = [0.42, 0.57, 0.7],
  /** in winter the sand is paler, and its shade as warm as the sand */
  DIM_COLD: RGB = [0.38, 0.46, 0.54],
  SHADE_COLD: RGB = [150, 121, 96],
  SNOW: RGB = [232, 237, 242],
  /** what a level adds to each colour of its sand (landscape.worker.ts) */
  LIFT: RGB = [0.06, 0.076, 0.098],
  LIT_COLD: RGB = [250, 243, 224];
/** The beds of its stone: the joint under each, its body and its lit top. */
const JOINT: RGB = [117, 75, 49],
  BED: RGB = [204, 154, 102],
  TOP: RGB = [235, 193, 134];

/** Pixels to either side of a crest's line over which its two sides pass into each other. */
const SOFT = 0.9;

const clamp = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t);
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
let tilt = 0;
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
    ...{ x, y, own: unit(own / all / 0.85), stone: stone / all, long: 0 },
  };
}

/** Numbers a lattice point: how far off the crest is (world px, below 0 on the upper ground), what the sums
 * after it weigh together, the sums of `End`'s seen, away, x, y, own, stone, v and u. */
const KEPT = 10;
/** World px between two lattice points: what is kept runs straight from one to the next. */
const APART = 3;
const at = new Float64Array(KEPT);

/**
 * A slide of sand: it leaves the crest at a point of the picture, runs down along (ax, ay) and grows wider by `open`
 * px for every px it runs, to `long` px from there.
 */
interface Fan {
  X: number;
  Y: number;
  ax: number;
  ay: number;
  open: number;
  long: number;
  level: number;
}
/**
 * Where a step that turns away from the camera has given way at world point (x, y), 0 to 1: the upper ground runs
 * out over the lower one there in slides and stones, so that no hollow is a hole with one rim all round.
 */
const rampAt = (x: number, y: number, level: number) =>
  unit((surfaceNoise(x / 4.2 + level * 3.1 - 34, y / 4.2 + 58, 5521) - 0.5) / 0.1);
/** World px to a side of the squares the slides are kept by. */
const SQUARE = 24;

export class SandEdge {
  any = false;
  private fans: Fan[][] = [];
  private across = 0;
  private left = 0;
  private top = 0;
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
    // (not another land's own bank)
    edges = edges.filter((e) => e.own >= 0.03);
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
    this.left = pic.left;
    this.top = pic.top;
    this.across = Math.ceil(pic.width / pic.scale / SQUARE) + 1;
    this.fans = [];
    for (const e of edges) {
      if (!e.ends) {
        const list = near(e);
        e.ends = [endOf(e.ax, e.ay, e, list), endOf(e.bx, e.by, e, list)];
        for (const end of e.ends)
          if (end.seen < 12 && rampAt(end.x + ox, end.y + oy, Math.round(e.hi / this.step)) > 0)
            end.long = OUT;
      }
      this.measure(Math.round(e.hi / this.step) - 1, e.ends[0], e.ends[1], pic);
      this.slide(e.ends[0], Math.round(e.hi / this.step), pic);
    }
  }
  /** Whether a slide begins at point `a` of a crest, and how it runs. */
  private slide(a: End, level: number, pic: Picture) {
    if (a.own < 0.4 || a.seen < 5) return;
    const i = Math.floor((a.x + this.shiftX) * 64),
      j = Math.floor((a.y + this.shiftY) * 64),
      roll = (n: number) => hash2(i * 3 + n, j * 3 - n * 7, 5491 + level);
    // close together here, and there the slope is smooth for a stretch
    const many = surfaceNoise((a.x + this.shiftX) / 0.9, (a.y + this.shiftY) / 0.9 + level, 5493);
    if (roll(0) > 0.1 + 1.3 * unit((many - 0.3) / 0.5)) return;
    // most are small, a few have taken half the slope with them
    const size = 0.4 + 0.5 * roll(1) + 1.5 * roll(2) ** 4,
      // straight off the crest, and down the picture
      ay = a.v + 0.62 - 0.3 * Math.max(0, a.v),
      l = Math.hypot(a.u, ay) || 1,
      long = Math.min(OUT, a.seen * (0.55 + 0.75 * size)),
      fan: Fan = {
        X: a.X,
        Y: a.Y,
        ax: a.u / l,
        ay: ay / l,
        open: 0.11 + 0.3 * roll(3) ** 1.5,
        long,
        level,
      },
      half = long * fan.open + 2,
      ex = fan.X + fan.ax * long,
      ey = fan.Y + fan.ay * long,
      c0 = Math.max(0, Math.floor((Math.min(fan.X, ex) - half - pic.left) / SQUARE)),
      c1 = Math.min(this.across - 1, Math.floor((Math.max(fan.X, ex) + half - pic.left) / SQUARE)),
      r0 = Math.max(0, Math.floor((Math.min(fan.Y, ey) - half - pic.top) / SQUARE)),
      r1 = Math.floor(
        (Math.min(pic.top + pic.height / pic.scale, Math.max(fan.Y, ey) + half) - pic.top) / SQUARE,
      );
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) (this.fans[r * this.across + c] ??= []).push(fan);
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
      reach = Math.min(OUT, Math.max(SHADED, 1.6 * Math.max(a.seen, b.seen) + 5, a.long, b.long)),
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
      if (at[0] * this.scale < -SOFT) this.rim(-at[0], color, share, level);
      else if (at[0] * this.scale < near) crest = level;
    }
    if (!crest) {
      if (!this.read(level + 1, i, j, depth) || at[0] * this.scale < -near) return;
      crest = level + 1;
    }
    const off = at[0] * this.scale;
    if (off >= SOFT) {
      this.side(at[0], i, j, wx, wy, color, share, crest);
      return;
    }
    // on the line itself each of the two has as much of a pixel as lies on its side
    const upper = [color[0], color[1], color[2]];
    this.rim(Math.max(0, -at[0]), upper, share, crest);
    this.side(Math.max(0, at[0]), i, j, wx, wy, color, share, crest);
    mix(color, upper, clamp(0.5 - off / (2 * SOFT)));
  }
  /** The lip, `far` world px in from the line. */
  private rim(far: number, color: number[], share: number, level: number) {
    const hidden = 1 - unit((at[2] - 3) / 9),
      x = at[4] + this.shiftX,
      y = at[5] + this.shiftY,
      // the sun finds it here and there, where the wind has left it sharp; elsewhere it is round and dull
      sharp = unit((surfaceNoise(x / 0.8 + 5, y / 0.8 - 3, 5487) - 0.36) / 0.3),
      wide = 0.9 + (0.9 + 0.9 * hidden) * sharp,
      k = 1 - unit((far - wide * 0.4) / (wide * 0.9)),
      gone = hidden > 0 ? 1 - unit(hidden * rampAt(x, y, level) * 1.4) : 1;
    share *= at[6];
    mix(
      color,
      this.cold ? LIT_COLD : LIT,
      share * k * gone * (0.14 + 0.36 * sharp + 0.16 * hidden),
    );
  }
  /**
   * The side and what lies before it, `far` world px out from the crest of `level`. It is the ground's own sand in
   * its own light: a side that looks to the left is bright, one that looks to the right lies in shade. The shade
   * is deepest under the crest and thins out until it is the lower ground; there is no edge at its foot.
   */
  private side(
    far: number,
    i: number,
    j: number,
    wx: number,
    wy: number,
    color: number[],
    share: number,
    level: number,
  ) {
    const cold = this.cold,
      seen = at[2],
      hidden = 1 - unit((seen - 3) / 9),
      x = at[4] + this.shiftX,
      y = at[5] + this.shiftY;
    share *= at[6];
    const ramp = hidden > 0 ? hidden * rampAt(x, y, level) : 0;
    if (hidden > 0) {
      // the crest cuts it off sharp: dark close behind it, and a little shade beyond
      const k = 1 - far / (SHADED * (0.55 + 0.7 * surfaceNoise(x / 0.9, y / 0.9, 5461)));
      if (k > 0)
        mix(
          color,
          cold ? SHADE_COLD : SHADE,
          share * hidden * (1 - unit(ramp * 1.4)) * (0.5 * k ** 4 + 0.22 * k * k),
        );
    }
    if (ramp > 0) this.ramp(far, x, y, color, share * ramp, level);
    if (hidden >= 1) return;
    share *= 1 - hidden;
    // steep and narrow here, and there it has run out wide and shallow
    const wide = unit((surfaceNoise(x / 1.9 + level, y / 1.9, 5467) - 0.32) / 0.36),
      foot = Math.max(8, seen * (0.78 + 1.05 * wide)),
      // what has slumped has no face of its own
      firm = 1 - Math.min(1, ramp * 1.6),
      // 0 on the side to the sun, 1 on the one away from it
      turned = clamp(0.56 + 0.62 * at[9]),
      deep = (0.42 + 0.52 * turned) * (1.1 - 0.2 * wide),
      g = far / foot;
    // as the slip face of a great dune: one tone from the crest down, lighter toward the foot, where it goes over
    // into the ground
    let shade = g < 1 ? firm * deep * (1 - 0.5 * g) * (1 - unit((g - 0.62) / 0.38)) : 0,
      light = g < 1 ? 0.3 * (1 - turned) * (1 - g) * Math.min(1, far / 3) : 0;
    // the slides: where two lie over each other the higher one is seen
    const X = this.left + (i + 0.5) / this.scale,
      Y = this.top + (j + 0.5) / this.scale,
      list =
        this.fans[
          Math.floor((Y - this.top) / SQUARE) * this.across + Math.floor((X - this.left) / SQUARE)
        ];
    let most = 0,
      end = 0;
    if (list)
      for (const f of list) {
        if (f.level !== level) continue;
        const dx = X - f.X,
          dy = Y - f.Y,
          down = dx * f.ax + dy * f.ay;
        if (down <= 0 || down >= f.long) continue;
        const aside = dx * f.ay - dy * f.ax,
          half = 0.9 + down * f.open,
          l = aside / half;
        if (l <= -1 || l >= 1) continue;
        // it is round at its end
        const e = down / (f.long * (1 - 0.22 * l * l));
        if (e >= 1) continue;
        const high = half * (1 - l * l) * (1 - e * e);
        if (high <= most) continue;
        most = high;
        end = e;
        // its one flank looks to the sun
        const lit = -l * (f.ay * 0.85 - f.ax * 0.5),
          k = (1 - e) ** 0.6 * Math.min(1, down / 4) * Math.min(1, (1 - Math.abs(l)) * half * 1.1);
        tilt = lit * k;
      }
    if (most > 0) {
      if (tilt > 0) {
        light += 0.52 * tilt;
        shade *= 1 - 0.5 * tilt;
      } else shade = Math.min(0.95, shade + 0.6 * -tilt);
    }
    // the dark right under the lip
    // deep and broad below an overhang, a thread elsewhere, and none where sand has slid over the lip
    const hang = unit(
      (surfaceNoise(x * 1.5 + 4, y * 1.5, 5473) * 0.65 +
        surfaceNoise(x * 4.3, y * 4.3 + level, 5474) * 0.35 -
        0.34) /
        0.3,
    );
    if (hang > 0 && firm > 0)
      shade = Math.max(
        shade,
        firm *
          (0.9 + 0.3 * turned) *
          Math.min(1, hang * 1.6) *
          (1 - unit((far - 0.3) / (0.7 + 3.6 * hang))),
      );
    if (shade > 0.004) {
      const k = Math.min(0.92, shade) * share;
      for (let c = 0; c < 3; c++) color[c] *= 1 - k * (cold ? DIM_COLD[c] : DIM[c]);
    }
    if (light > 0.004) mix(color, cold ? LIT_COLD : LIT, light * share);
    // a little snow keeps in the shade at the foot of some
    if (cold) {
      // (its rim is torn, and it thins out to single specks)
      const much = surfaceNoise(wx * 1.1, wy * 1.1 + level, 5531),
        lies =
          unit((much - 0.6) / 0.12) *
          unit(
            (surfaceNoise(wx * 5, wy * 5, 5533) * 0.5 +
              surfaceNoise(wx * 15, wy * 15, 5535) * 0.5 -
              0.62 +
              0.9 * (much - 0.6)) /
              0.05,
          ) *
          unit((g - 0.35) / 0.25) *
          (1 - unit((g - 0.85) / 0.4));
      if (lies > 0) mix(color, SNOW, 0.72 * lies * share * unit(turned * 1.6));
    }
    // what rolled down lies where the slides end
    const drift = unit((surfaceNoise(wx * 2.3, wy * 2.3, 5495) - 0.46) / 0.2),
      much =
        drift * (most > 0 ? 0.62 * unit((end - 0.6) / 0.25) : 0.3 * (1 - Math.abs(g - 1) / 0.4));
    if (much > 0) this.debris(wx, wy, much, color, share);
  }
  /**
   * Where a step that turns away has given way: the upper ground goes over into one broad slope without any line,
   * and the slope grows darker down to the lower floor. The wind has drawn its marks across it.
   */
  private ramp(far: number, x: number, y: number, color: number[], share: number, level: number) {
    const long = 25 + 9 * surfaceNoise(x / 1.1, y / 1.1, 5523),
      g = far / long;
    if (g >= 1) return;
    // at its top it still has the tone of the level it comes from
    const tone = (up: number) => (up < 0 ? up * 1.15 : up * 0.75),
      lift = (tone(Math.min(2, level - 1)) - tone(Math.min(2, level - 2))) * (1 - unit(g / 0.85)),
      mark = Math.sin(far * 1.45 + 9 * surfaceNoise(x / 0.8 + 3, y / 0.8, 5525)),
      dim =
        0.34 * unit(g / 0.72) * (1 - unit((g - 0.76) / 0.24)) +
        0.07 * mark * unit(g * 5) * (1 - unit((g - 0.6) / 0.3));
    for (let c = 0; c < 3; c++)
      color[c] *=
        (1 + share * lift * LIFT[c]) * (1 - share * dim * (this.cold ? DIM_COLD[c] : DIM[c]));
  }
  /** Small stones at the foot, each lit from the left with its shade at its right. */
  private debris(wx: number, wy: number, much: number, color: number[], share: number) {
    if (much <= 0) return;
    // (on a lattice that lies across the tiles and is itself bent, so that no two stand in a row)
    const bow = surfaceNoise(wx * 1.7, wy * 1.7, 5497) * 3,
      x = wx * 7.3 + wy * 4.1 + bow,
      y = wy * 7.3 - wx * 4.1 - bow,
      i = Math.floor(x),
      j = Math.floor(y);
    if (hash2(i, j, 5479) > much) return;
    const dx = x - i - 0.35 - 0.3 * hash2(i, j, 5481),
      dy = y - j - 0.35 - 0.3 * hash2(i, j, 5483),
      r = 0.16 + 0.2 * hash2(i, j, 5485),
      // back from the turned lattice: across the picture, and down it
      u = (dx * 0.46 - dy * 1.34) / r / 1.3,
      v = (dx * 1.34 + dy * 0.46) / r / 1.3;
    if (u * u + v * v < 1) mix(color, u + v < -0.1 ? TOP : BED, 0.85 * share);
    else if ((u - 0.8) ** 2 + (v - 0.5) ** 2 < 1) mix(color, JOINT, 0.4 * share);
  }
}
