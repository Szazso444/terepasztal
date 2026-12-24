/**
 * The brush strokes the ground is made of: clumps of grass, leaves, moss, pebbles, ripples, cracks.
 * A shape is drawn once, in a few variants, as light and cover and not as colour: how lit each
 * texel is (0 its shaded colour, 1 its lit one), how much it covers, how far up a blade it is and
 * how much of it is blossom. A ground (ground.ts) lays them down in its own colours.
 *
 * A biome's file may bring shapes of its own with `defineStroke`.
 */
import { hash2 } from '../../engine/rng';

export type RGB = readonly [number, number, number];
/** The colours of a stroke: shaded, its own, lit, and its blossom if it has any. */
export type Ramp = readonly [RGB, RGB, RGB, RGB?];

/** A drawn stroke: `w` x `h` texels of four bytes (light, cover, height, blossom), its foot at (ax, ay). */
export interface Stamp {
  w: number;
  h: number;
  ax: number;
  ay: number;
  px: Uint8Array;
}

/** Times finer than its texels a shape is drawn. */
const FINE = 3;
/** Pictures of each shape. */
export const VARIANTS = 10;

/**
 * Draws a shape. World pixels, the foot of the stroke at (0, 0), y down. `v` is the light, 0 to 1.
 */
export class Pen {
  readonly w: number;
  readonly h: number;
  private readonly at: Float32Array;
  constructor(
    /** world px left, up, right and down of the foot that the shape may reach */
    private readonly l: number,
    private readonly t: number,
    r: number,
    b: number,
    private readonly res: number,
  ) {
    this.w = Math.ceil((l + r) * res) * FINE;
    this.h = Math.ceil((t + b) * res) * FINE;
    this.at = new Float32Array(this.w * this.h * 4);
  }
  private each(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    of: (x: number, y: number, k: number) => void,
  ) {
    const s = this.res * FINE,
      { l, t, w, h } = this;
    for (let j = Math.max(0, Math.floor((y0 + t) * s)); j <= Math.min(h - 1, (y1 + t) * s); j++)
      for (let i = Math.max(0, Math.floor((x0 + l) * s)); i <= Math.min(w - 1, (x1 + l) * s); i++)
        of((i + 0.5) / s - l, (j + 0.5) / s - t, (j * w + i) * 4);
  }
  private set(k: number, v: number, a: number, up: number, bloom: number) {
    const { at } = this,
      keep = 1 - a;
    at[k] = at[k] * keep + v * a;
    at[k + 1] = at[k + 1] * keep + a;
    at[k + 2] = at[k + 2] * keep + up * a;
    at[k + 3] = at[k + 3] * keep + bloom * a;
  }
  /** A blade from (x0, y0), `wide` at its foot, to a point at (x1, y1), its light going from v0 to v1. */
  blade(x0: number, y0: number, x1: number, y1: number, wide: number, v0: number, v1: number) {
    const dx = x1 - x0,
      dy = y1 - y0,
      ll = dx * dx + dy * dy || 1;
    this.each(
      Math.min(x0, x1) - wide,
      Math.min(y0, y1) - wide,
      Math.max(x0, x1) + wide,
      Math.max(y0, y1) + wide,
      (x, y, k) => {
        const f = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / ll)),
          d = Math.hypot(x - x0 - dx * f, y - y0 - dy * f);
        if (d < wide * 0.5 * (1 - 0.75 * f)) this.set(k, v0 + (v1 - v0) * f, 1, f, 0);
      },
    );
  }
  /**
   * An oval, `turn` radians round, of light `v`, by `lit` brighter toward the upper left and darker
   * away from it; `bloom` 0 to 1 of it is blossom, and it stands `up` (0 to 1) over the ground.
   */
  oval(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    v: number,
    lit = 0,
    turn = 0,
    bloom = 0,
    up = 0.3,
    cover = 1,
  ) {
    const c = Math.cos(turn),
      s = Math.sin(turn),
      r = Math.max(rx, ry);
    this.each(cx - r, cy - r, cx + r, cy + r, (x, y, k) => {
      const a = ((x - cx) * c + (y - cy) * s) / rx,
        b = ((y - cy) * c - (x - cx) * s) / ry;
      if (a * a + b * b > 1) return;
      const light = v - (lit * ((x - cx) / rx + (1.3 * (y - cy)) / ry)) / 1.7;
      this.set(k, Math.max(0, Math.min(1, light)), cover, up, bloom);
    });
  }
  /** A soft dark oval on the ground under a thing. */
  shade(cx: number, cy: number, rx: number, ry: number, cover: number) {
    this.each(cx - rx, cy - ry, cx + rx, cy + ry, (x, y, k) => {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (d < 1) this.set(k, 0, cover * Math.min(1, (1 - d) * 2), 0, 0);
    });
  }
  /** A filled outline of light `v`. */
  poly(points: readonly (readonly [number, number])[], v: number, cover = 1, up = 0.2) {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const [x, y] of points) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    this.each(x0, y0, x1, y1, (x, y, k) => {
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [ax, ay] = points[i],
          [bx, by] = points[j];
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      }
      if (inside) this.set(k, v, cover, up, 0);
    });
  }
  /** The shape as texels. */
  stamp(): Stamp {
    const w = this.w / FINE,
      h = this.h / FINE,
      px = new Uint8Array(w * h * 4),
      n = FINE * FINE;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 0,
          a = 0,
          up = 0,
          bloom = 0;
        for (let j = 0; j < FINE; j++)
          for (let i = 0; i < FINE; i++) {
            const k = ((y * FINE + j) * this.w + x * FINE + i) * 4;
            v += this.at[k];
            a += this.at[k + 1];
            up += this.at[k + 2];
            bloom += this.at[k + 3];
          }
        if (!a) continue;
        const o = (y * w + x) * 4;
        px[o] = (255 * v) / a;
        px[o + 1] = (255 * a) / n;
        px[o + 2] = (255 * up) / a;
        px[o + 3] = (255 * bloom) / a;
      }
    return { w, h, ax: Math.round(this.l * this.res), ay: Math.round(this.t * this.res), px };
  }
}

/** Draws one variant of a shape at size `s` (1: as it is meant); `roll` gives its next draw, 0 to 1. */
export type StrokeShape = (pen: Pen, roll: () => number, s: number) => void;
interface Shape {
  reach: readonly [number, number, number, number];
  draw: StrokeShape;
}
const shapes = new Map<string, Shape>();

/** Brings a shape in; `reach` is how many world px left, up, right and down of its foot it goes at size 1. */
export function defineStroke(
  name: string,
  reach: readonly [number, number, number, number],
  draw: StrokeShape,
) {
  shapes.set(name, { reach, draw });
}

const drawn = new Map<string, Stamp[]>();
/** The variants of shape `name` at `size`, `res` texels to a world pixel. */
export function stampsOf(name: string, size: number, res: number): Stamp[] {
  const key = `${name} ${size} ${res}`;
  let list = drawn.get(key);
  if (list) return list;
  const shape = shapes.get(name);
  if (!shape) throw Error(`no stroke '${name}'`);
  list = [];
  const own = name.length * 131 + name.charCodeAt(0) * 7 + name.charCodeAt(name.length - 1);
  for (let n = 0; n < VARIANTS; n++) {
    let k = 0;
    const [l, t, r, b] = shape.reach,
      pen = new Pen(l * size, t * size, r * size, b * size, res);
    shape.draw(pen, () => hash2(n, ++k, own), size);
    list.push(pen.stamp());
  }
  drawn.set(key, list);
  return list;
}

/** A clump of short grass: what a meadow's body is made of. */
defineStroke('sward', [9, 6, 9, 3], (pen, roll, s) => {
  const n = 9;
  pen.shade(0.4 * s, 0.7 * s, 6 * s, 1.9 * s, 0.4);
  for (let i = 0; i < n; i++) {
    const back = i / n,
      x = (roll() - 0.5) * 11 * s,
      y = (back - 0.5) * 3.2 * s,
      lean = x * 0.16 + (roll() - 0.55) * 1.6 * s,
      high = (1.7 + roll() * 2) * s * (1 - Math.abs(x) / (14 * s));
    pen.blade(x, y, x + lean, y - high, 1.7 * s, 0.22 + 0.2 * roll(), 0.72 + 0.28 * roll());
  }
});
/** A tuft of longer grass that stands out of it. */
defineStroke('tuft', [8, 11, 8, 3], (pen, roll, s) => {
  pen.shade(0.8 * s, 0.5 * s, 5.4 * s, 1.9 * s, 0.65);
  for (let i = 0; i < 11; i++) {
    const f = (i % 6) / 5 - 0.5 + (roll() - 0.5) * 0.12,
      y = (i < 6 ? -0.6 : 0.5) * s,
      high = (i < 6 ? 8.2 : 5.4) * (0.72 + 0.35 * roll()) * (1 - Math.abs(f) * 0.7) * s;
    pen.blade(
      f * 4 * s,
      y,
      f * 12.5 * s,
      y - high,
      1.7 * s,
      0.08,
      i < 6 ? 0.62 : 0.72 + 0.28 * roll(),
    );
  }
});
/** Thin dry stalks, apart from each other. */
defineStroke('stalks', [8, 9, 8, 2], (pen, roll, s) => {
  for (let i = 0; i < 9; i++) {
    const x = (roll() - 0.5) * 9 * s,
      y = (roll() - 0.5) * 2 * s;
    pen.blade(
      x,
      y,
      x + (roll() - 0.45) * 5 * s,
      y - (3 + roll() * 5) * s,
      0.95 * s,
      0.25,
      0.75 + 0.25 * roll(),
    );
  }
});
/** Broad leaves close to the ground, seen from above: clover, bilberry, dock. */
defineStroke('leaves', [8, 6, 8, 4], (pen, roll, s) => {
  pen.shade(0.6 * s, 0.9 * s, 6 * s, 2.7 * s, 0.6);
  for (let i = 0; i < 13; i++) {
    const a = roll() * 6.3,
      d = Math.sqrt(1 - i / 13);
    pen.oval(
      Math.cos(a) * d * 5.2 * s,
      (Math.sin(a) * d * 2.3 - 1.2) * s,
      1.75 * s,
      1.05 * s,
      0.3 + 0.36 * (1 - d) + 0.2 * roll(),
      0.4,
      (roll() - 0.5) * 1.6,
      0,
      0.35,
    );
  }
});
/** Fallen leaves, one by one. */
defineStroke('litter', [9, 5, 9, 4], (pen, roll, s) => {
  for (let i = 0; i < 7; i++) {
    const x = (roll() - 0.5) * 14 * s,
      y = (roll() - 0.5) * 6 * s,
      a = roll() * 3.1,
      v = 0.3 + roll() * 0.55;
    pen.oval(x + 0.35 * s, y + 0.4 * s, 1.5 * s, 0.85 * s, 0, 0, a, 0, 0, 0.6);
    pen.oval(x, y, 1.45 * s, 0.8 * s, v, 0.35, a, 0, 0.1);
  }
});
/** Needles of a conifer, a brown mat of short strokes. */
defineStroke('needles', [9, 5, 9, 4], (pen, roll, s) => {
  for (let i = 0; i < 20; i++) {
    const x = (roll() - 0.5) * 15 * s,
      y = (roll() - 0.5) * 7 * s,
      a = roll() * 6.3;
    pen.blade(
      x,
      y,
      x + Math.cos(a) * 2.6 * s,
      y + Math.sin(a) * 1.3 * s,
      0.7 * s,
      0.25 + 0.4 * roll(),
      0.4 + 0.5 * roll(),
    );
  }
});
/** A cushion of moss. */
defineStroke('moss', [9, 6, 9, 5], (pen, roll, s) => {
  pen.shade(0.7 * s, 1 * s, 6.6 * s, 3 * s, 0.7);
  for (let i = 0; i < 5; i++) {
    const x = (i / 4 - 0.5) * 7.5 * s + (roll() - 0.5) * 2 * s,
      r = (2.1 + roll() * 1.5) * s;
    pen.oval(x, (-0.6 + (roll() - 0.5) * 1.8) * s, r, r * 0.66, 0.46, 0.42);
  }
  for (let i = 0; i < 16; i++) {
    const x = (roll() - 0.5) * 9 * s,
      y = (-1 + (roll() - 0.5) * 3) * s;
    pen.oval(x, y, 0.55 * s, 0.4 * s, 0.4 + 0.6 * roll() - (0.03 * x) / s, 0, 0, 0, 0.3, 0.8);
  }
});
/** A stone with a lit top and a shaded front, its foot in the ground. */
function stone(pen: Pen, roll: () => number, cx: number, cy: number, w: number, h: number) {
  const j = () => 0.85 + 0.3 * roll(),
    l: [number, number] = [cx - w * 0.5 * j(), cy - h * 0.1],
    tl: [number, number] = [cx - w * 0.36 * j(), cy - h * 0.76 * j()],
    tr: [number, number] = [cx + w * 0.33 * j(), cy - h * 0.84 * j()],
    r: [number, number] = [cx + w * 0.5 * j(), cy - h * 0.2],
    b: [number, number] = [cx + w * 0.2 * (roll() - 0.3), cy + h * 0.26],
    m: [number, number] = [cx + w * 0.06 * (roll() - 0.5), cy - h * 0.32 * j()];
  pen.shade(cx + w * 0.16, cy + h * 0.12, w * 0.68, h * 0.42, 0.62);
  pen.poly([l, tl, tr, r, b], 0.34);
  pen.poly([l, tl, tr, m], 0.95);
  pen.poly([l, m, b], 0.62);
  pen.poly([m, tr, r], 0.5);
}
/** A few small stones. */
defineStroke('pebbles', [9, 5, 9, 4], (pen, roll, s) => {
  for (let i = 0; i < 6; i++) {
    const r = (1.1 + roll() * roll() * 2.6) * s;
    stone(pen, roll, (roll() - 0.5) * 13 * s, (i / 5 - 0.5) * 5 * s, r * 1.9, r * 1.15);
  }
});
/** One stone half sunk in the ground, a small one beside it. */
defineStroke('stone', [9, 8, 10, 4], (pen, roll, s) => {
  if (roll() < 0.6) stone(pen, roll, 5.4 * s, -0.6 * s, 4 * s, 2.7 * s);
  stone(pen, roll, 0, 0, (8 + roll() * 3) * s, (4.6 + roll() * 2.2) * s);
});
/** Small flowers in the grass: stalks and leaves in the stroke's colours, heads in its blossom. */
defineStroke('flowers', [9, 8, 9, 3], (pen, roll, s) => {
  for (let i = 0; i < 8; i++) {
    const x = (roll() - 0.5) * 12 * s,
      y = (i / 7 - 0.6) * 4 * s,
      high = (1.8 + roll() * 2.4) * s;
    pen.blade(x + 0.8 * s, y, x, y - high, 0.9 * s, 0.15, 0.5);
    pen.blade(x - 0.8 * s, y, x - 1.6 * s, y - high * 0.6, 1.1 * s, 0.2, 0.7);
    pen.oval(x, y - high, 1.05 * s, 0.8 * s, 0.7, 0.35, 0, 1, 1);
  }
});
/** A mat of blossom low on the ground: heather, thyme, stonecrop. */
defineStroke('blossom', [9, 6, 9, 4], (pen, roll, s) => {
  pen.shade(0.6 * s, 0.8 * s, 6.4 * s, 2.6 * s, 0.6);
  for (let i = 0; i < 34; i++) {
    const a = roll() * 6.3,
      d = Math.sqrt(roll()),
      x = Math.cos(a) * d * 6 * s,
      y = (Math.sin(a) * d * 2.5 - 0.8) * s;
    pen.oval(x, y, 0.95 * s, 0.7 * s, 0.35 + 0.5 * roll(), 0.3, 0, roll() < 0.62 ? 1 : 0, 0.6);
  }
});
/** A ridge of sand the wind has blown up: lit on one side, shaded on the other. */
defineStroke('ripple', [17, 5, 17, 5], (pen, roll, s) => {
  const half = (8 + roll() * 7) * s,
    bow = (roll() - 0.5) * 3 * s,
    steps = 26,
    at = (f: number): [number, number] => [f * half, 0.16 * f * half + bow * (1 - f * f)];
  for (let i = 0; i < steps; i++) {
    const f = (i / (steps - 1)) * 2 - 1,
      [x, y] = at(f),
      w = (1 - f * f) * 1.15 * s;
    if (w < 0.1) continue;
    pen.oval(x, y + w * 0.8, half / steps + 0.5 * s, w, 0.12, 0, 0.16, 0, 0, 0.55);
    pen.oval(x, y - w * 0.35, half / steps + 0.5 * s, w * 0.75, 0.95, 0, 0.16, 0, 0, 0.75);
  }
});
/** Cracks of a dried bed: a few cells of clay with curled, lit edges. */
defineStroke('cracks', [13, 7, 13, 7], (pen, roll, s) => {
  const legs = 4 + Math.floor(roll() * 2),
    first = roll() * 6.3;
  for (let i = 0; i < legs; i++) {
    let x = 0,
      y = 0,
      a = first + (i / legs) * 6.3 + (roll() - 0.5) * 0.5;
    for (let k = 0; k < 3; k++) {
      const l = (3 + roll() * 2.4) * s,
        nx = x + Math.cos(a) * l,
        ny = y + Math.sin(a) * l * 0.5,
        wide = (1.15 - k * 0.3) * s;
      if (Math.abs(nx) > 12 * s || Math.abs(ny) > 6 * s) break;
      pen.blade(x, y + 0.7 * s, nx, ny + 0.7 * s, wide, 0.95, 0.9);
      pen.blade(x, y, nx, ny, wide * 1.5, 0.05, 0.15);
      x = nx;
      y = ny;
      a += (roll() - 0.5) * 1.3;
    }
  }
});
/** A small pool: still dark water with a bright edge of sky on its near side. */
defineStroke('puddle', [15, 7, 15, 7], (pen, roll, s) => {
  const parts: [number, number, number][] = [];
  for (let i = 0; i < 4; i++)
    parts.push([(i / 3 - 0.5) * 13 * s, (roll() - 0.5) * 3 * s, (3.4 + roll() * 2.6) * s]);
  for (const [x, y, r] of parts)
    pen.oval(x, y - 0.5 * s, r * 1.12, r * 0.52, 0.02, 0, 0, 0, 0, 0.85);
  for (const [x, y, r] of parts) pen.oval(x, y + 0.2 * s, r, r * 0.44, 0.4, -0.12, 0, 0, 0);
  for (let i = 0; i < 4; i++) {
    const [x, y, r] = parts[i];
    if (roll() < 0.7)
      pen.oval(x + (roll() - 0.5) * r, y + 0.5 * s, r * 0.45, 0.36 * s, 0.95, 0, 0, 0, 0, 0.85);
  }
});
/** A fallen twig. */
defineStroke('twig', [10, 5, 10, 4], (pen, roll, s) => {
  const a = (roll() - 0.5) * 1.2,
    l = (5 + roll() * 3) * s,
    x = Math.cos(a) * l,
    y = Math.sin(a) * l * 0.5;
  pen.blade(-x, -y + 0.8 * s, x, y + 0.8 * s, 1.4 * s, 0, 0);
  pen.blade(-x, -y, x, y, 1.5 * s, 0.55, 0.8);
  pen.blade(0, 0, x * 0.5 + 1.5 * s, y - 2.4 * s, 0.9 * s, 0.5, 0.8);
  pen.blade(-x * 0.4, -y * 0.4, -x * 0.1, y + 2 * s, 0.9 * s, 0.4, 0.7);
});
