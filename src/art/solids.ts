import { hash2 } from '../engine/rng';
import { PAL, mix, type RGB } from './palette';
import { PixelBuf } from './pixels';

/**
 * A small scene of convex solids for a building that fills its footprint and has a picture of its
 * own at every rotation. The parts are given once, in tiles from the footprint's centre with the
 * front to the south (+y), and `render` turns them, sorts them back to front and draws them under
 * the one upper-left light. Colours come from textures in a wall's own coordinates, so a window or
 * a door leans with its wall.
 *
 * It draws at twice the size and averages down, so the inside of the picture is smooth while its
 * silhouette stays a clean edge for `PixelBuf.outline`. Lamp-lit panes keep the exact `PAL.amber`
 * and `PAL.amberDark`: the renderer finds a generated picture's night windows by those colours.
 */

/** x and y in tiles from the footprint's centre, z in px over the ground. */
export type V3 = readonly [number, number, number];
/** x0, y0, x1, y1 in tiles. */
export type Rect = readonly [number, number, number, number];
/**
 * A face's colour at (u, v): px along its lower edge from the left as seen from outside, and px up
 * from that edge. Null leaves the face open there.
 */
export type Tex = (u: number, v: number) => RGB | null;

/** A finished picture and its anchor, the footprint's centre on the ground. */
export interface Picture {
  b: PixelBuf;
  ax: number;
  ay: number;
}

interface Item {
  min: V3;
  max: V3;
  draw: (s: Canvas) => void;
}

/** Texels drawn per px of the finished picture, each way. */
const SS = 2;
const W = 176;
const H = 190;
/** The footprint's centre on the canvas. */
const SOLID_OX = W / 2;
const SOLID_OY = 142;
/** One tile's length in the units of a vertical px, for true normals in the 2:1 projection. */
const TILE_Z = 39.2;
/** Half the width on the picture of a circle on the ground, for each tile of its radius. */
const ROUND = 32 * Math.SQRT2;
/** Toward the light: from the upper left, above the viewer's shoulder. */
const SUN = [-0.4, 0.42, 0.81] as const;

/** The texels of the picture being drawn; one pair serves every picture, cleared before each. */
const RGB_TEXELS = new Uint8ClampedArray(W * SS * H * SS * 3);
const KIND_TEXELS = new Uint8Array(W * SS * H * SS);

class Canvas {
  readonly rgb = RGB_TEXELS;
  /** 0 clear, 1 solid, 2 and 3 a lamp-lit pane (`PAL.amber`, `PAL.amberDark`) */
  readonly kind = KIND_TEXELS.fill(0);
  /** what is drawn so far, in texels */
  x0 = W * SS;
  y0 = H * SS;
  x1 = -1;
  y1 = -1;
  constructor(readonly rot: number) {}
  /** The texel of a point. */
  at([x, y, z]: V3): [number, number] {
    const [rx, ry] = turned(x, y, this.rot);
    return [(SOLID_OX + (rx - ry) * 32) * SS, (SOLID_OY + (rx + ry) * 16 - z) * SS];
  }
  /** Colours a texel under `light`; a lamp shines by itself. */
  set(x: number, y: number, c: RGB, light: number) {
    if (x < 0 || y < 0 || x >= W * SS || y >= H * SS) return;
    const i = y * W * SS + x;
    this.rgb[i * 3] = c[0] * light;
    this.rgb[i * 3 + 1] = c[1] * light;
    this.rgb[i * 3 + 2] = c[2] * light;
    this.kind[i] = c === PAL.amber ? 2 : c === PAL.amberDark ? 3 : 1;
    if (x < this.x0) this.x0 = x;
    if (x > this.x1) this.x1 = x;
    if (y < this.y0) this.y0 = y;
    if (y > this.y1) this.y1 = y;
  }
}

/** A quarter turn clockwise per step, as `doorsOf` (sim/doors.ts) turns a footprint: S to W. */
function turned(x: number, y: number, rot: number): [number, number] {
  for (let i = 0; i < rot; i++) [x, y] = [-y, x];
  return [x, y];
}

interface Face {
  pts: V3[];
  tex: Tex;
  /** where v runs: from the lower edge to the upper one unless the face is a triangle */
  up?: V3;
}

/** A building as its parts and its ground cover. */
export class Scene {
  private items: Item[] = [];
  private covers: ((x: number, y: number, px: number, py: number) => RGB | null)[] = [];
  /** `w` and `h` are the footprint's tiles at rotation 0. */
  constructor(
    private readonly w: number,
    private readonly h: number,
  ) {}

  /** A convex solid by its faces, each wound from its lower left corner as seen from outside. */
  solid(faces: Face[]) {
    const all = faces.flatMap((f) => f.pts);
    const min = [0, 1, 2].map((k) => Math.min(...all.map((p) => p[k]))) as unknown as V3;
    const max = [0, 1, 2].map((k) => Math.max(...all.map((p) => p[k]))) as unknown as V3;
    this.items.push({ min, max, draw: (s) => faces.forEach((f) => drawFace(s, f)) });
  }

  /**
   * Sorts the last part as if it stood at height `z`: a vent or a stack whose foot is sunk into the
   * slope of the roof under it.
   */
  seat(z: number) {
    const it = this.items[this.items.length - 1];
    it.min = [it.min[0], it.min[1], z];
  }

  /** An upright box. `walls` is one texture or one per side; the top is its roof. */
  box(
    [x0, y0, x1, y1]: Rect,
    z0: number,
    h: number,
    walls: Tex | { S: Tex; E: Tex; N: Tex; W: Tex },
    top: Tex,
  ) {
    const side = typeof walls === 'function' ? { S: walls, E: walls, N: walls, W: walls } : walls;
    const z1 = z0 + h;
    const wall = (ax: number, ay: number, bx: number, by: number, tex: Tex): Face => ({
      pts: [
        [ax, ay, z0],
        [bx, by, z0],
        [bx, by, z1],
        [ax, ay, z1],
      ],
      tex,
    });
    this.solid([
      wall(x0, y1, x1, y1, side.S),
      wall(x1, y1, x1, y0, side.E),
      wall(x1, y0, x0, y0, side.N),
      wall(x0, y0, x0, y1, side.W),
      {
        pts: [
          [x0, y1, z1],
          [x1, y1, z1],
          [x1, y0, z1],
          [x0, y0, z1],
        ],
        tex: top,
      },
    ]);
  }

  /** A pitched roof over a rectangle, its ridge along x (or along y), `rise` px high. */
  gable([x0, y0, x1, y1]: Rect, z: number, rise: number, roof: Tex, end: Tex, along: 'x' | 'y') {
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    const up: V3 = [0, 0, 1];
    if (along === 'x') {
      const a: V3 = [x0, my, z + rise];
      const b: V3 = [x1, my, z + rise];
      this.solid([
        { pts: [[x0, y1, z], [x1, y1, z], b, a], tex: roof },
        { pts: [[x1, y0, z], [x0, y0, z], a, b], tex: roof },
        { pts: [[x1, y1, z], [x1, y0, z], b], tex: end, up },
        { pts: [[x0, y0, z], [x0, y1, z], a], tex: end, up },
      ]);
    } else {
      const a: V3 = [mx, y0, z + rise];
      const b: V3 = [mx, y1, z + rise];
      this.solid([
        { pts: [[x1, y1, z], [x1, y0, z], a, b], tex: roof },
        { pts: [[x0, y0, z], [x0, y1, z], b, a], tex: roof },
        { pts: [[x0, y1, z], [x1, y1, z], b], tex: end, up },
        { pts: [[x1, y0, z], [x0, y0, z], a], tex: end, up },
      ]);
    }
  }

  /** A roof of four equal slopes over a rectangle, meeting in a point `rise` px up. */
  pyramid([x0, y0, x1, y1]: Rect, z: number, rise: number, roof: Tex) {
    const tip: V3 = [(x0 + x1) / 2, (y0 + y1) / 2, z + rise];
    const slope = (ax: number, ay: number, bx: number, by: number): Face => ({
      pts: [[ax, ay, z], [bx, by, z], tip],
      tex: roof,
      up: [tip[0] - (ax + bx) / 2, tip[1] - (ay + by) / 2, rise],
    });
    this.solid([
      slope(x0, y1, x1, y1),
      slope(x1, y1, x1, y0),
      slope(x1, y0, x0, y0),
      slope(x0, y0, x0, y1),
    ]);
  }

  /**
   * An upright cylinder of radius `r` tiles. `side(t, v)`: t from -1 at its left edge to 1 at its
   * right, v px up. `dome` px of rounded cap, or a flat top of colour `cap`.
   */
  drum(
    cx: number,
    cy: number,
    r: number,
    z0: number,
    h: number,
    side: (t: number, v: number) => RGB | null,
    cap: RGB,
    dome = 0,
  ) {
    const draw = (s: Canvas) => {
      const [x, y] = s.at([cx, cy, z0]);
      const rx = r * ROUND * SS;
      const ry = rx / 2;
      const up = h * SS;
      const round = dome * SS;
      for (let px = Math.ceil(x - rx - 0.5); px + 0.5 < x + rx; px++) {
        const t = (px + 0.5 - x) / rx;
        const bow = Math.sqrt(1 - t * t);
        const light = 0.66 + 0.4 * Math.max(0, bow * 0.8 - t * 0.6);
        const foot = y + bow * ry;
        for (let py = Math.round(foot - up); py < foot; py++) {
          const c = side(t, (foot - py) / SS);
          if (c) s.set(px, py, c, light);
        }
        const back = y - up - bow * (dome ? Math.max(round, ry) : ry);
        for (let py = Math.round(back); py < foot - up; py++) {
          const lift = Math.min(1, (y - up + ry - py) / (round + ry));
          s.set(px, py, cap, dome ? light * (0.9 + 0.2 * lift) : 1.04);
        }
      }
    };
    this.items.push({
      min: [cx - r, cy - r, z0],
      max: [cx + r, cy + r, z0 + h + dome],
      draw,
    });
  }

  /**
   * Half a ball of radius `r` tiles on a round wall at height `z`. `tex` gives its colour by the way
   * a point looks from the ball's middle, in the axes of the unturned building, so that what is on
   * it turns with the building.
   */
  dome(
    cx: number,
    cy: number,
    r: number,
    z: number,
    tex: (x: number, y: number, z: number) => RGB,
  ) {
    const draw = (s: Canvas) => {
      const [x, y] = s.at([cx, cy, z]);
      const R = r * ROUND * SS;
      for (let py = Math.round(y - R); py < y + R; py++)
        for (let px = Math.round(x - R); px < x + R; px++) {
          const right = (px + 0.5 - x) / R;
          const up = (y - py - 0.5) / R;
          const near = Math.sqrt(1 - right * right - up * up);
          // the camera looks down at 30 degrees
          const nz = up * 0.866 + near * 0.5;
          // below the foot, or not a number: outside the ball
          if (!(nz >= 0)) continue;
          const ahead = near * 0.866 - up * 0.5;
          const [nx, ny] = [(ahead + right) * Math.SQRT1_2, (ahead - right) * Math.SQRT1_2];
          const light = 0.8 + 0.34 * (nx * SUN[0] + ny * SUN[1] + nz * SUN[2]);
          s.set(px, py, tex(...turned(nx, ny, (4 - s.rot) % 4), nz), light);
        }
    };
    this.items.push({
      min: [cx - r, cy - r, z],
      max: [cx + r, cy + r, z + r * TILE_Z],
      draw,
    });
  }

  /** A heap of loose stuff: a rounded cone of radius `r` tiles and `h` px, in patches of colour. */
  heap(cx: number, cy: number, r: number, h: number, shades: RGB[], seed: number) {
    const draw = (s: Canvas) => {
      const [x, y] = s.at([cx, cy, 0]);
      const rx = r * ROUND * SS;
      const ry = rx / 2;
      for (let px = Math.ceil(x - rx - 0.5); px + 0.5 < x + rx; px++) {
        const t = (px + 0.5 - x) / rx;
        const bow = Math.sqrt(1 - t * t);
        const top = y - bow * bow * h * SS - bow * ry * 0.3;
        for (let py = Math.round(top); py < y + bow * ry; py++) {
          const n = hash2(px >> 1, py >> 1, seed);
          const high = (y + ry - py) / (h * SS + ry);
          s.set(px, py, shades[Math.floor(n * shades.length)], 0.8 - t * 0.16 + high * 0.22);
        }
      }
    };
    this.items.push({ min: [cx - r, cy - r, 0], max: [cx + r, cy + r, h], draw });
  }

  /** A ball of `r` px standing `z` px over (x, y): a bush or a crown, or smooth with no `rough`. */
  ball(cx: number, cy: number, z: number, r: number, shades: RGB[], seed: number, rough = 0.18) {
    const draw = (s: Canvas) => {
      const [x, y] = s.at([cx, cy, z + r]);
      const R = r * SS;
      for (let py = Math.round(y - R); py < y + R; py++)
        for (let px = Math.round(x - R); px < x + R; px++) {
          const nx = (px + 0.5 - x) / R;
          const ny = (py + 0.5 - y) / R;
          const d = nx * nx + ny * ny;
          if (d > 1 - rough * hash2(px >> 1, py >> 1, seed + 5)) continue;
          const c = shades[Math.floor(hash2(px >> 2, py >> 2, seed) * shades.length)];
          s.set(px, py, c, 0.94 - 0.2 * nx - 0.24 * ny);
        }
    };
    const w = r / ROUND;
    this.items.push({ min: [cx - w, cy - w, z], max: [cx + w, cy + w, z + 2 * r], draw });
  }

  /** An armillary sphere of `r` px standing `z` px over (x, y): its rings and its axis, open between. */
  armillary(cx: number, cy: number, z: number, r: number, metal: RGB) {
    const draw = (s: Canvas) => {
      const [x, y] = s.at([cx, cy, z + r]);
      const R = r * SS;
      for (let py = Math.round(y - R); py < y + R; py++)
        for (let px = Math.round(x - R); px < x + R; px++) {
          const nx = (px + 0.5 - x) / R;
          const ny = (py + 0.5 - y) / R;
          const d = Math.hypot(nx, ny);
          const belt = Math.abs(Math.hypot(nx, ny * 2.4) - 0.92) < 0.16;
          const axis = Math.abs(nx * 0.8 + ny * 0.6) < 0.12;
          if (d <= 1 && (d > 0.78 || belt || axis)) s.set(px, py, metal, 1.02 - 0.16 * (nx + ny));
        }
    };
    const w = r / ROUND;
    this.items.push({ min: [cx - w, cy - w, z], max: [cx + w, cy + w, z + 2 * r], draw });
  }

  /** A dish `r` px across its half width, its hollow side to the viewer, middle at height `z`. */
  dish(cx: number, cy: number, z: number, r: number) {
    const draw = (s: Canvas) => {
      const [x, y] = s.at([cx, cy, z]);
      const R = r * SS;
      for (let py = Math.round(y - R); py < y + R; py++)
        for (let px = Math.round(x - R); px < x + R; px++) {
          const nx = (px + 0.5 - x) / R;
          const ny = (py + 0.5 - y) / R;
          const d = nx * nx * 1.25 + ny * ny * 1.1 - nx * ny * 0.5;
          if (d > 1) continue;
          // hollow: its shaded side is the one the light comes over
          s.set(px, py, PAL.stone[1], d > 0.8 ? 1.1 : 0.98 + 0.14 * (nx + ny));
        }
      const n = Math.round(R * 0.7);
      for (let i = 0; i < n; i++)
        for (let k = 0; k < SS; k++)
          s.set(Math.round(x + i * 0.5) + k, Math.round(y - i * 0.35), PAL.iron[2], 1);
    };
    const w = r / ROUND;
    this.items.push({ min: [cx - w, cy - w, z - r], max: [cx + w, cy + w, z + r], draw });
  }

  /** A straight pipe, post or beam between two points, `thick` px across. */
  rod(a: V3, b: V3, thick: number, c: RGB) {
    const draw = (s: Canvas) => {
      const [ax, ay] = s.at(a);
      const [bx, by] = s.at(b);
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
      const t = Math.max(1, Math.round(thick * SS));
      const upright = Math.abs(by - ay) > Math.abs(bx - ax);
      for (let i = 0; i <= n; i++) {
        const x = Math.round(ax + ((bx - ax) * i) / n - (upright ? t / 2 : 0));
        const y = Math.round(ay + ((by - ay) * i) / n - (upright ? 0 : t / 2));
        for (let k = 0; k < t; k++) {
          const light = t < 2 ? 1 : 1.12 - (0.42 * k) / (t - 1);
          s.set(upright ? x + k : x, upright ? y : y + k, c, light);
        }
      }
    };
    const min = a.map((v, k) => Math.min(v, b[k])) as unknown as V3;
    const max = a.map((v, k) => Math.max(v, b[k])) as unknown as V3;
    this.items.push({ min, max, draw });
  }

  /** Pipes end to end through the points. */
  pipe(points: V3[], thick: number, c: RGB) {
    for (let i = 1; i < points.length; i++) this.rod(points[i - 1], points[i], thick, c);
  }

  /**
   * Ground cover inside a rectangle, its edge crumbling by `rough` tiles. It lies under everything
   * and never leaves the footprint; the terrain shows wherever there is none.
   */
  cover([x0, y0, x1, y1]: Rect, tex: (px: number, py: number) => RGB, seed: number, rough = 0.05) {
    this.covers.push((x, y, px, py) => {
      const out = Math.max(x0 - x, x - x1, y0 - y, y - y1);
      return out > rough * (hash2(px >> 1, py >> 1, seed) * 1.5 - 1) ? null : tex(px, py);
    });
  }

  /** The picture at a rotation, 0 to 3. */
  render(rot: number): Picture {
    const s = new Canvas(rot);
    for (const item of backToFront(this.items, rot)) item.draw(s);
    // the drawn part with a px to spare for the outline, and the whole footprint for the covers
    const reach = (this.w + this.h) / 2;
    const left = Math.max(0, Math.min(Math.floor(s.x0 / SS) - 1, SOLID_OX - reach * 32));
    const right = Math.min(W, Math.max(Math.ceil((s.x1 + 1) / SS) + 1, SOLID_OX + reach * 32));
    const top = Math.max(0, Math.floor(s.y0 / SS) - 1);
    const bottom = Math.min(H, Math.max(Math.ceil((s.y1 + 1) / SS) + 1, SOLID_OY + reach * 16));
    const b = new PixelBuf(right - left, bottom - top);
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        let r = 0;
        let g = 0;
        let bl = 0;
        let n = 0;
        let amber = 0;
        let dim = 0;
        for (let j = 0; j < SS; j++)
          for (let i = 0; i < SS; i++) {
            const k = (y * SS + j) * W * SS + x * SS + i;
            const kind = s.kind[k];
            if (!kind) continue;
            n++;
            if (kind === 2) amber++;
            else if (kind === 3) dim++;
            r += s.rgb[k * 3];
            g += s.rgb[k * 3 + 1];
            bl += s.rgb[k * 3 + 2];
          }
        const half = (SS * SS) / 2;
        if (n < half) continue;
        const c: RGB =
          amber >= half ? PAL.amber : dim >= half ? PAL.amberDark : [r / n, g / n, bl / n];
        b.set(x - left, y - top, c);
      }
    b.outline(PAL.outline, 170);
    const picture = { b, ax: SOLID_OX - left, ay: SOLID_OY - top };
    this.ground(picture, rot);
    return picture;
  }

  /** The covers, under the outlined picture: only where nothing solid is drawn. */
  private ground({ b, ax, ay }: Picture, rot: number) {
    if (!this.covers.length) return;
    const back = (4 - rot) % 4;
    for (let py = 0; py < b.h; py++)
      for (let px = 0; px < b.w; px++) {
        const own = b.alpha(px, py);
        if (own === 255) continue;
        const a = (px + 0.5 - ax) / 32;
        const c = (py + 0.5 - ay) / 16;
        if (Math.abs(a) + Math.abs(c) > this.w + this.h) continue;
        const [x, y] = turned((a + c) / 2, (c - a) / 2, back);
        if (Math.abs(x) > this.w / 2 - 0.03 || Math.abs(y) > this.h / 2 - 0.03) continue;
        let colour: RGB | null = null;
        for (const f of this.covers) colour = f(x, y, px, py) ?? colour;
        if (!colour) continue;
        const rim = own ? b.get(px, py) : null;
        b.set(px, py, rim ? mix(colour, rim, own / 255) : colour);
      }
  }
}

/** Fills the part of a face the viewer sees, when it is turned to the viewer. */
function drawFace(s: Canvas, f: Face) {
  const [o, e] = f.pts;
  const last = f.pts[f.pts.length - 1];
  const up: V3 = f.up ?? [last[0] - o[0], last[1] - o[1], last[2] - o[2]];
  const [ax, ay] = turned(e[0] - o[0], e[1] - o[1], s.rot);
  const [ux, uy] = turned(up[0], up[1], s.rot);
  const az = (e[2] - o[2]) / TILE_Z;
  const uz = up[2] / TILE_Z;
  // the outward normal of a face wound from its lower left corner, y running down the map
  const n = [az * uy - ay * uz, ax * uz - az * ux, ay * ux - ax * uy];
  const len = Math.hypot(n[0], n[1], n[2]);
  if ((n[0] + n[1]) * 0.612 + n[2] * 0.5 <= 1e-6) return;
  const light = 0.79 + (0.3 * (n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2])) / len;
  const pts = f.pts.map((p) => s.at(p));
  const [ox, oy] = pts[0];
  const [px, py] = s.at([o[0] + up[0], o[1] + up[1], o[2] + up[2]]);
  const [ex, ey] = [pts[1][0] - ox, pts[1][1] - oy];
  const [vx, vy] = [px - ox, py - oy];
  const det = ex * vy - ey * vx;
  if (Math.abs(det) < 1e-6) return;
  const lu = Math.hypot((e[0] - o[0]) * 32, (e[1] - o[1]) * 32);
  const lv = Math.hypot(up[0] * 32, up[1] * 32, up[2]);
  const y0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[1]))));
  const y1 = Math.min(H * SS - 1, Math.ceil(Math.max(...pts.map((p) => p[1]))));
  for (let y = y0; y <= y1; y++) {
    const yc = y + 0.5;
    let from = Infinity;
    let to = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      if (p[1] > yc === q[1] > yc) continue;
      const x = p[0] + ((yc - p[1]) * (q[0] - p[0])) / (q[1] - p[1]);
      from = Math.min(from, x);
      to = Math.max(to, x);
    }
    for (let x = Math.round(from); x < to - 0.5; x++) {
      const dx = x + 0.5 - ox;
      const dy = yc - oy;
      const c = f.tex(((dx * vy - dy * vx) / det) * lu, ((ex * dy - ey * dx) / det) * lv);
      if (c) s.set(x, y, c, light);
    }
  }
}

/**
 * The parts in drawing order at a rotation. Of two parts that lie apart along an axis, the one
 * farther from the viewer goes first; two that disagree between axes do not meet on the screen.
 */
function backToFront(items: Item[], rot: number): Item[] {
  const E = 1e-6;
  const boxes = items.map((it) => {
    const [ax, ay] = turned(it.min[0], it.min[1], rot);
    const [bx, by] = turned(it.max[0], it.max[1], rot);
    return {
      it,
      lo: [Math.min(ax, bx), Math.min(ay, by), it.min[2]],
      hi: [Math.max(ax, bx), Math.max(ay, by), it.max[2]],
    };
  });
  type Box = (typeof boxes)[0];
  const behind = (a: Box, b: Box) => {
    let ahead = false;
    for (let k = 0; k < 3; k++) {
      if (b.hi[k] <= a.lo[k] + E && !(a.hi[k] <= b.lo[k] + E)) return false;
      if (a.hi[k] <= b.lo[k] + E) ahead = true;
    }
    return ahead;
  };
  const out: Item[] = [];
  const left = [...boxes].sort(
    (a, b) => a.lo[0] + a.lo[1] + a.hi[0] + a.hi[1] - (b.lo[0] + b.lo[1] + b.hi[0] + b.hi[1]),
  );
  while (left.length) {
    let i = left.findIndex((a) => !left.some((b) => b !== a && behind(b, a)));
    if (i < 0) i = 0;
    out.push(left[i].it);
    left.splice(i, 1);
  }
  return out;
}
