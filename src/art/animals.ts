import { AtlasBuilder, type AtlasImage } from '../engine/atlas';
import { hash2 } from '../engine/rng';
import { mix, type RGB } from './palette';
import { PixelBuf } from './pixels';

/**
 * The grazing animals of the farms: sheep and cows, painted in the soft style of the illustrated
 * scenery instead of in chunky pixels. They are drawn from shapes at three times the resolution of
 * their picture, averaged down, and packed at two texels per world pixel (`resolution: 2`, the
 * same way the painted buildings are), so a sprite is shown at the size it is drawn at: scale 1
 * times the building scale. Frames face left or right, each drawn with the light still coming from
 * the upper left, in several coats, in six poses.
 *
 * Size: the farm's door is 13.2 px for 2.1 m (6.3 px per metre) and a walker 9 px for 1.75 m. At that
 * measure a cow is about 10 px long and a sheep 6; both are drawn about a third larger, so their
 * heads, horns and legs have room to read at zoom 1: a cow is 22 px from nose to tail, 11 px at the
 * shoulder, a sheep 14 px by 8.
 */

/** Texels per world pixel in the packed picture. */
export const ANIMAL_RESOLUTION = 2;
/** Samples per texel side while painting. */
const SS = 3;

export type AnimalKind = 'sheep' | 'cow';
/** Up, lowering, grazing, chewing, lying, flicking (head up, tail out, an ear back). */
export const ANIMAL_POSES = ['up', 'lower', 'graze', 'chew', 'lie', 'flick'] as const;
export type AnimalPose = (typeof ANIMAL_POSES)[number];
/** The coats there are of each kind. */
export const COATS: Record<AnimalKind, number> = { sheep: 3, cow: 3 };

/** The frame key: `animals/cow_1_graze_r`. */
export function animalFrame(kind: AnimalKind, coat: number, pose: AnimalPose, facing: 'l' | 'r') {
  return `animals/${kind}_${coat}_${pose}_${facing}`;
}

export type V = readonly [number, number];
type Rgba = readonly [number, number, number, number?];

/** A region of the design plane (x right, y down, the ground at y = 0). */
export interface Shape {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  has(x: number, y: number): boolean;
}
type Shader = (x: number, y: number) => Rgba;

export function ell(cx: number, cy: number, rx: number, ry: number, dir: V = [-1, 0]): Shape {
  const [dx, dy] = dir,
    n = Math.hypot(dx, dy) || 1,
    ux = dx / n,
    uy = dy / n,
    r = Math.max(rx, ry);
  return {
    x0: cx - r,
    y0: cy - r,
    x1: cx + r,
    y1: cy + r,
    has(x, y) {
      const px = x - cx,
        py = y - cy,
        u = (px * ux + py * uy) / rx,
        v = (-px * uy + py * ux) / ry;
      return u * u + v * v <= 1;
    },
  };
}

export function caps(x0: number, y0: number, x1: number, y1: number, r0: number, r1 = r0): Shape {
  const dx = x1 - x0,
    dy = y1 - y0,
    len2 = dx * dx + dy * dy || 1,
    r = Math.max(r0, r1);
  return {
    x0: Math.min(x0, x1) - r,
    y0: Math.min(y0, y1) - r,
    x1: Math.max(x0, x1) + r,
    y1: Math.max(y0, y1) + r,
    has(x, y) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2)),
        qx = x0 + dx * t - x,
        qy = y0 + dy * t - y,
        rr = r0 + (r1 - r0) * t;
      return qx * qx + qy * qy <= rr * rr;
    },
  };
}

export function any(...shapes: Shape[]): Shape {
  return {
    x0: Math.min(...shapes.map((s) => s.x0)),
    y0: Math.min(...shapes.map((s) => s.y0)),
    x1: Math.max(...shapes.map((s) => s.x1)),
    y1: Math.max(...shapes.map((s) => s.y1)),
    has: (x, y) => shapes.some((s) => s.has(x, y)),
  };
}

/** A colour that is lit from the upper left across `s` and falls into a cool shade at the lower right. */
export function lit(base: RGB, s: Shape, k = 1): Shader {
  const cx = (s.x0 + s.x1) / 2,
    cy = (s.y0 + s.y1) / 2,
    rx = (s.x1 - s.x0) / 2 || 1,
    ry = (s.y1 - s.y0) / 2 || 1,
    hi = mix(base, [255, 246, 220], 0.32),
    lo = mix(base, [34, 30, 52], 0.42);
  return (x, y) => {
    const l = (-0.5 * (x - cx)) / rx - (0.65 * (y - cy)) / ry;
    const c = l > 0 ? mix(base, hi, Math.min(1, l * k)) : mix(base, lo, Math.min(1, -l * 0.9 * k));
    return [c[0], c[1], c[2]];
  };
}

/** The painting surface: world pixels in, texels out, samples in between. */
export class Paint {
  readonly sw: number;
  readonly sh: number;
  private readonly rgba: Float32Array;
  constructor(
    readonly w: number,
    readonly h: number,
    /** the ground anchor in texels */
    readonly ox: number,
    readonly oy: number,
    readonly k: number,
  ) {
    this.sw = w * SS;
    this.sh = h * SS;
    this.rgba = new Float32Array(this.sw * this.sh * 4);
  }

  fill(shape: Shape, shader: Shader, alpha = 1, within?: Shape) {
    const f = ANIMAL_RESOLUTION * SS * this.k,
      sx0 = Math.max(0, Math.floor(this.ox * SS + shape.x0 * f)),
      sx1 = Math.min(this.sw - 1, Math.ceil(this.ox * SS + shape.x1 * f)),
      sy0 = Math.max(0, Math.floor(this.oy * SS + shape.y0 * f)),
      sy1 = Math.min(this.sh - 1, Math.ceil(this.oy * SS + shape.y1 * f));
    for (let sy = sy0; sy <= sy1; sy++)
      for (let sx = sx0; sx <= sx1; sx++) {
        const x = (sx + 0.5 - this.ox * SS) / f,
          y = (sy + 0.5 - this.oy * SS) / f;
        if (!shape.has(x, y) || (within && !within.has(x, y))) continue;
        const c = shader(x, y),
          a = alpha * (c[3] ?? 1),
          i = (sy * this.sw + sx) * 4,
          keep = 1 - a;
        this.rgba[i] = c[0] * a + this.rgba[i] * keep;
        this.rgba[i + 1] = c[1] * a + this.rgba[i + 1] * keep;
        this.rgba[i + 2] = c[2] * a + this.rgba[i + 2] * keep;
        this.rgba[i + 3] = a + this.rgba[i + 3] * keep;
      }
  }

  /** Average the samples of each texel: premultiplied colour and coverage. */
  resolve(): { r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array } {
    const n = this.w * this.h,
      out = {
        r: new Float32Array(n),
        g: new Float32Array(n),
        b: new Float32Array(n),
        a: new Float32Array(n),
      },
      area = SS * SS;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        let r = 0,
          g = 0,
          b = 0,
          a = 0;
        for (let j = 0; j < SS; j++)
          for (let i = 0; i < SS; i++) {
            const p = ((y * SS + j) * this.sw + x * SS + i) * 4;
            r += this.rgba[p];
            g += this.rgba[p + 1];
            b += this.rgba[p + 2];
            a += this.rgba[p + 3];
          }
        const o = y * this.w + x;
        out.r[o] = r / area;
        out.g[o] = g / area;
        out.b[o] = b / area;
        out.a[o] = a / area;
      }
    return out;
  }
}

interface Coat {
  base: RGB;
  belly: RGB;
  /** patches over the body, and the colour they are */
  patch?: { colour: RGB; blobs: [number, number, number, number][] };
  head: RGB;
  muzzle: RGB;
  hoof: RGB;
}

export const INK: RGB = [44, 34, 40];

const COWS: Coat[] = [
  {
    // a plain russet cow with a pale belly and muzzle, one white blaze of a patch on the flank
    base: [154, 96, 60],
    belly: [212, 168, 128],
    patch: { colour: [226, 202, 170], blobs: [[3.2, -9.4, 2.2, 1.5]] },
    head: [148, 92, 58],
    muzzle: [236, 200, 178],
    hoof: [58, 44, 44],
  },
  {
    // black and white
    base: [232, 228, 218],
    belly: [244, 238, 228],
    patch: {
      colour: [48, 44, 52],
      blobs: [
        [-2.4, -10.4, 2.6, 2.1],
        [3.4, -7.6, 2.6, 1.9],
        [6.8, -10.8, 1.9, 1.6],
        [-5.2, -7.2, 1.3, 1.1],
      ],
    },
    head: [60, 54, 60],
    muzzle: [238, 190, 184],
    hoof: [60, 56, 58],
  },
  {
    // a tawny cow with cream blotches
    base: [196, 144, 92],
    belly: [232, 208, 168],
    patch: {
      colour: [240, 224, 196],
      blobs: [
        [-1.4, -10.2, 2.4, 1.6],
        [4.6, -8.2, 2.0, 1.5],
      ],
    },
    head: [188, 136, 86],
    muzzle: [238, 206, 184],
    hoof: [70, 54, 46],
  },
];

const SHEEP: { wool: RGB; face: RGB }[] = [
  { wool: [238, 232, 214], face: [64, 52, 50] },
  { wool: [218, 206, 184], face: [88, 70, 58] },
  { wool: [192, 190, 186], face: [50, 46, 48] },
];

/** Where the head hangs, by pose: the neck's angle and length from the shoulder, and the face's angle (0 level, positive down). */
const HEAD: Record<AnimalPose, { n: number; len: number; h: number }> = {
  up: { n: -0.5, len: 4.4, h: 0.75 },
  lower: { n: 0.3, len: 4.7, h: 1.0 },
  graze: { n: 0.9, len: 5.0, h: 1.4 },
  chew: { n: 0.8, len: 5.0, h: 1.2 },
  lie: { n: -0.5, len: 4.2, h: 0.55 },
  flick: { n: -0.62, len: 4.5, h: 0.5 },
};

/**
 * Everything about one animal in one pose, painted facing left; `flip` mirrors every x, and the
 * light stays where it is by being shaded after the mirror.
 */
function paintAnimal(
  kind: AnimalKind,
  coat: number,
  pose: AnimalPose,
  flip: boolean,
): { buf: PixelBuf; ax: number; ay: number } {
  const cow = kind === 'cow',
    K = cow ? 0.8 : 0.92,
    // design extents (x, y), the ground at y = 0
    ext = cow ? { l: -16.6, r: 11.8, t: -18.4 } : { l: -10.6, r: 8.8, t: -14 },
    wpx = Math.ceil((ext.r - ext.l) * K * ANIMAL_RESOLUTION),
    hpx = Math.ceil(-ext.t * K * ANIMAL_RESOLUTION) + 1,
    // the anchor: the foot of the shadow, on the last row, in the middle of the frame
    ox = Math.round((flip ? ext.r : -ext.l) * K * ANIMAL_RESOLUTION),
    oy = hpx - 1,
    body = new Paint(wpx, hpx, ox, oy, K),
    ground = new Paint(wpx, hpx, ox, oy, K),
    // shapes are made in left-facing design coordinates and mirrored on the way in
    M = (s: Shape): Shape =>
      flip ? { x0: -s.x1, y0: s.y0, x1: -s.x0, y1: s.y1, has: (x, y) => s.has(-x, y) } : s;
  // a shader sees the mirrored plane: lit() from the mirrored shape keeps the light on the left
  const paint = (s: Shape, base: RGB, k = 1, a = 1, within?: Shape) =>
    body.fill(M(s), lit(base, M(s), k), a, within && M(within));
  const E = (cx: number, cy: number, rx: number, ry: number, dir?: V) => ell(cx, cy, rx, ry, dir);
  const C = caps;

  const lying = pose === 'lie',
    drop = lying ? (cow ? 3.4 : 2.2) : 0,
    ph = HEAD[pose];
  // the ground shadow: soft, under the whole animal, touching the feet
  const sw = (cow ? 10.5 : 6.8) + (lying ? 1 : 0),
    shadow = E(1.4, -1.0, sw, 1.7);
  ground.fill(M(shadow), (x, y) => {
    const s = M(shadow),
      cx = (s.x0 + s.x1) / 2,
      d = Math.hypot((x - cx) / ((s.x1 - s.x0) / 2), (y + 1.0) / 1.7);
    return [20, 26, 32, 0.4 * Math.max(0, 1 - d * d * 0.75)];
  });

  if (cow) {
    const c = COWS[coat % COWS.length],
      skinShade = mix(c.base, [30, 26, 40], 0.3),
      legC = (x: number, far: boolean) => (far ? mix(c.base, [30, 26, 40], 0.34) : c.base),
      by = -10 + drop,
      barrel = any(E(1, by, 7.4, 3.9), E(5.6, by + 0.1, 3.4, 3.7), E(-3.8, by - 0.1, 3.4, 3.8));
    // far legs, then the tail and udder, then the near legs
    if (!lying) {
      for (const x of [-2.6, 6.5]) {
        paint(C(x, -7.5, x + (x > 0 ? 0.4 : 0), -2.2, 1.15, 0.8), legC(x, true));
        paint(E(x + (x > 0 ? 0.4 : 0), -1.9, 1, 0.55), mix(c.hoof, [0, 0, 0], 0.1));
      }
    }
    // the tail: a rope down the rump with a dark tuft, swung out when it flicks
    const flick = pose === 'flick',
      tailEnd: V = flick ? [11.4, -7.6] : [9.5, -4.6 + drop];
    paint(C(8.6, by - 0.9, tailEnd[0], tailEnd[1], 0.55, 0.4), skinShade);
    paint(E(tailEnd[0] + (flick ? 0.4 : 0.1), tailEnd[1] + 0.7, 0.8, 1.3), mix(c.base, INK, 0.5));
    // the body
    paint(barrel, c.base);
    paint(E(0.6, by + 2.2, 5.9, 1.9), c.belly, 0.7, 0.9, barrel);
    if (c.patch)
      for (const [px, py, rx, ry] of c.patch.blobs)
        paint(E(px, py + drop, rx, ry), c.patch.colour, 1, 1, barrel);
    // the udder, between the hind legs
    if (!lying) paint(E(3, -6.4, 1.7, 1.25), [232, 168, 160]);
    // near legs
    if (!lying) {
      for (const x of [-4.6, 4.5]) {
        const hind = x > 0;
        if (hind) {
          paint(C(x + 0.6, -9, x + 1.5, -5, 2.0, 1.1), c.base);
          paint(C(x + 1.5, -5, x + 0.5, -2.2, 1.05, 0.8), c.base);
        } else paint(C(x, -7.6, x, -2.2, 1.3, 0.85), c.base);
        paint(E(x + (hind ? 0.5 : 0), -1.95, 1.05, 0.6), c.hoof);
      }
    } else {
      // legs folded under it: a front knee forward and the hind leg's hock
      paint(E(-4.2, -2.4, 3.1, 1.0), c.base);
      paint(E(5.2, -2.7, 2.6, 1.3), skinShade);
    }
    // neck, head, muzzle, ears and horns
    const sh: V = [-6.2, by - 1.4],
      nd: V = [-Math.cos(ph.n), Math.sin(ph.n)],
      d: V = [-Math.cos(ph.h), Math.sin(ph.h)],
      up: V = [-d[1], d[0]],
      hc: V = [sh[0] + nd[0] * ph.len, sh[1] + nd[1] * ph.len + (lying ? 0.4 : 0)],
      mz: V = [hc[0] + d[0] * 2.7, hc[1] + d[1] * 2.7],
      poll: V = [hc[0] - d[0] * 1.2 + up[0] * 1.3, hc[1] - d[1] * 1.2 + up[1] * 1.3];
    paint(C(sh[0] + 1.8, sh[1] + 1.4, hc[0], hc[1], 3.1, 1.8), c.base);
    // the far ear and horn first, then the head, then the near ones
    paint(
      E(poll[0] - d[0] * 0.5 + up[0] * 0.2, poll[1] - d[1] * 0.5 + up[1] * 0.2, 1.7, 0.7, [
        -d[0] * 0.8 + up[0] * 0.6 + (pose === 'flick' ? -d[0] * 0.9 : 0),
        -d[1] * 0.8 + up[1] * 0.6,
      ]),
      mix(c.head, [150, 80, 70], 0.3),
    );
    paint(E(hc[0], hc[1], 3.2, 2.2, d), mix(c.head, [30, 20, 24], 0.12));
    paint(E(mz[0], mz[1], 1.9, 1.55, d), c.muzzle);
    paint(
      E(mz[0] + d[0] * 0.9 + up[0] * 0.2, mz[1] + d[1] * 0.9 + up[1] * 0.2, 0.45, 0.4, d),
      INK,
      0.25,
    );
    paint(
      C(
        poll[0],
        poll[1],
        poll[0] + up[0] * 1.5 - d[0] * 0.4,
        poll[1] + up[1] * 1.5 - d[1] * 0.4,
        0.55,
        0.28,
      ),
      [242, 234, 210],
    );
    paint(
      E(hc[0] + d[0] * 0.8 + up[0] * 0.95, hc[1] + d[1] * 0.8 + up[1] * 0.95, 0.4, 0.4),
      INK,
      0.25,
    );
  } else {
    const s = SHEEP[coat % SHEEP.length],
      by = -7.5 + drop,
      legC = mix(s.face, [0, 0, 0], 0.1);
    if (!lying) {
      for (const x of [-1.6, 4.9])
        paint(C(x, -5.2, x, -1.9, 0.7, 0.55), mix(legC, [20, 20, 30], 0.3));
    }
    // wool: a dark core, then tufts from the lower back to the upper front, each lit on its own
    const core = E(0.5, by, 5.2, 3.1);
    paint(core, mix(s.wool, [40, 36, 60], 0.45));
    const tufts: { x: number; y: number; r: number }[] = [];
    for (let i = 0; i < 16; i++) {
      const t = (i / 16) * Math.PI * 2,
        j = hash2(i, coat, 91),
        r = 2.1 + j * 1.0;
      tufts.push({
        x: 0.5 + Math.cos(t) * (4.2 + j * 0.5),
        y: by + Math.sin(t) * (2.4 + j * 0.3),
        r,
      });
    }
    for (let i = 0; i < 7; i++)
      tufts.push({
        x: -2.4 + i * 1.3 + hash2(i, coat, 5) * 0.5,
        y: by - 0.8 + hash2(i, coat, 6) * 1.6,
        r: 2.1 + hash2(i, 3, 7) * 0.6,
      });
    tufts.sort((a, b) => b.y - a.y);
    for (const t of tufts) paint(E(t.x, t.y, t.r, t.r), s.wool, 1.2);
    // the short wool tail
    paint(
      E(6.2, by - 0.6 + (pose === 'flick' ? -0.8 : 0.5), 1.1, 1.4),
      mix(s.wool, [255, 255, 255], 0.1),
    );
    // legs in front of the wool
    if (!lying) {
      for (const x of [-3.1, 3.5]) {
        paint(C(x, -5.2, x, -1.9, 0.78, 0.6), legC);
        paint(E(x, -1.75, 0.7, 0.4), INK);
      }
    } else paint(E(-3, -2.2, 2.2, 0.8), legC);
    const sh: V = [-4.4, by - 1.3],
      nd: V = [-Math.cos(ph.n), Math.sin(ph.n)],
      d: V = [-Math.cos(ph.h), Math.sin(ph.h)],
      up: V = [-d[1], d[0]],
      hc: V = [sh[0] + nd[0] * (ph.len - 0.6), sh[1] + nd[1] * (ph.len - 0.6)];
    paint(C(sh[0] + 1, sh[1] + 1, hc[0] + 0.3, hc[1], 1.8, 1.4), s.face);
    paint(E(hc[0], hc[1], 2.2, 1.5, d), s.face);
    paint(
      E(hc[0] + d[0] * 1.6, hc[1] + d[1] * 1.6, 1.1, 0.95, d),
      mix(s.face, [150, 120, 110], 0.2),
    );
    // a fleece cap on the poll and the ears, out to the side and a little down
    paint(
      E(hc[0] - d[0] * 0.8 + up[0] * 1.1, hc[1] - d[1] * 0.8 + up[1] * 1.1, 1.3, 1.1),
      s.wool,
      1.1,
    );
    const ex = hc[0] - d[0] * 1.0 + up[0] * 0.5,
      ey = hc[1] - d[1] * 1.0 + up[1] * 0.5 + (pose === 'flick' ? 0.2 : 0);
    paint(
      E(ex, ey, 1.35, 0.55, [-d[0] * 0.6 + 0.6 + (pose === 'flick' ? 0.5 : 0), -d[1] * 0.6 - 0.2]),
      mix(s.face, [90, 70, 60], 0.2),
    );
    paint(
      E(hc[0] + d[0] * 0.7 + up[0] * 0.65, hc[1] + d[1] * 0.7 + up[1] * 0.65, 0.3, 0.3),
      [235, 226, 200],
      0.2,
    );
  }

  return { buf: finish(body, ground), ax: ox, ay: oy + 1 };
}

/**
 * Down to texels: the body gets its contour (of alpha `rim`), and the ground painting, if there is
 * one, goes under it. Every picture gets a nearly clear pixel in each corner, so the frames of an
 * animal all have the same ink bounds, the packer trims them alike and the picture does not jump.
 */
export function finish(body: Paint, ground: Paint | null, rim = 215, corners = true): PixelBuf {
  const wpx = body.w,
    hpx = body.h,
    b = body.resolve(),
    g = ground?.resolve(),
    buf = new PixelBuf(wpx, hpx);
  for (let i = 0; i < wpx * hpx; i++) {
    const a = b.a[i];
    if (a < 0.08) continue;
    buf.set(
      i % wpx,
      Math.floor(i / wpx),
      [b.r[i] / a, b.g[i] / a, b.b[i] / a],
      Math.round(a * 255),
    );
  }
  buf.outline(INK, rim);
  const out = new PixelBuf(wpx, hpx);
  for (let y = 0; y < hpx; y++)
    for (let x = 0; x < wpx; x++) {
      const i = y * wpx + x,
        sa = g ? g.a[i] : 0,
        ba = buf.alpha(x, y) / 255,
        top = buf.get(x, y),
        a = ba + sa * (1 - ba);
      if (a < 0.02) continue;
      const sc: RGB = g && sa > 0 ? [g.r[i] / sa, g.g[i] / sa, g.b[i] / sa] : [20, 26, 32],
        c = top ?? sc;
      out.set(
        x,
        y,
        [
          (c[0] * ba + sc[0] * sa * (1 - ba)) / a,
          (c[1] * ba + sc[1] * sa * (1 - ba)) / a,
          (c[2] * ba + sc[2] * sa * (1 - ba)) / a,
        ],
        Math.round(a * 255),
      );
    }
  if (!corners) return out;
  for (const [x, y] of [
    [0, 0],
    [wpx - 1, 0],
    [0, hpx - 1],
    [wpx - 1, hpx - 1],
  ])
    if (out.alpha(x, y) === 0) out.set(x, y, [0, 0, 0], 1);
  return out;
}

/** The atlas of the animals: every kind, coat, pose and facing, at two texels per world pixel. */
export function generateAnimalsAtlas(): AtlasImage {
  const ab = new AtlasBuilder();
  for (const kind of ['sheep', 'cow'] as const)
    for (let coat = 0; coat < COATS[kind]; coat++)
      for (const pose of ANIMAL_POSES)
        for (const facing of ['l', 'r'] as const) {
          const { buf, ax, ay } = paintAnimal(kind, coat, pose, facing === 'r');
          ab.add(animalFrame(kind, coat, pose, facing), buf.toImageData(), ax, ay);
        }
  return { ...ab.build(256), resolution: ANIMAL_RESOLUTION };
}

/** Exposed for the contact sheet: a frame's pixels and anchor. */
export function animalPixels(kind: AnimalKind, coat: number, pose: AnimalPose, flip: boolean) {
  return paintAnimal(kind, coat, pose, flip);
}
