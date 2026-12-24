/**
 * How every wire is drawn, the overhead line's and the power network's: a textured strip with a
 * soft edge, its weight by kind. A wire is never thinner than a screen pixel: under that it keeps
 * the pixel and fades instead, and from far off its finer parts are left out. Along a span it is
 * darker at the insulators and lighter in the middle. A strip's corners are not rounded to device
 * pixels as the pictures' are: rounded one by one, a thin strip comes out wider here and narrower
 * there, and the wire reads as dashes.
 */
import { BufferImageSource, Mesh, MeshGeometry, Rectangle, Texture, type Graphics } from 'pixi.js';
import { worldToTile, type Vec2 } from '../engine/iso';

/** Widths in world px: the contact wire heaviest, then the pylons', then the low voltage's. */
export const WEIGHT = {
  contact: 0.72,
  carrier: 0.5,
  dropper: 0.35,
  bracket: 1,
  stay: 0.65,
  /** between wooden poles, the telegraph's weight */
  pole: 0.45,
  /** high voltage, the thinnest seen from afar */
  high: 0.65,
  /** the high-voltage feeder from mast to mast, behind the contact wire's weight */
  feeder: 0.5,
  down: 0.65,
  /** off a pylon's low arm to a Battery: thinner than the trunk line */
  tap: 0.42,
  earth: 0.34,
} as const;

/** The colour of a wire with current, a soft blue-grey brown, and of one without, plain steel. */
// these are the colours of a wire's lit upper side; the rest of it is `SHADOW_SIDE` as bright
export const WIRE_LIVE = 0x7b6e78;
export const WIRE_DEAD = 0xa3a7b0;
/** How bright a wire's lower side is against its upper: the light is upper left. */
export const SHADOW_SIDE = 0.6;
/**
 * The tint of the overhead line's wires by day, live and dead: the pale upper side of the contact
 * wire, the rest of them `DARK` as bright.
 */
export const OVERHEAD_LIVE = 0xaaa3ae,
  OVERHEAD_DEAD = 0xd2d6de;
/** The wooden pole line's wires, thinner and lighter than the railway's and the pylons'. */
export const POLE_LIVE = 0x877f8a;
/** A wire's lit side in deep night: as dark a grey-blue as the masts' steel there. */
const MOON = 0x4b566d;
/** The moonlight on an edge of a post, and how solid it is at deep night. */
export const RIM_TINT = 0x6f7f9c,
  RIM_ALPHA = 0.8;

/** The colour of a wire of colour `day` at `night` (0 day .. 1 deep night). */
export function moonlit(day: number, night: number, moon = MOON): number {
  let out = 0;
  for (let shift = 0; shift <= 16; shift += 8) {
    const a = (day >> shift) & 255,
      b = (moon >> shift) & 255;
    out |= Math.round(a + (b - a) * night) << shift;
  }
  return out;
}

/**
 * The light upper edge a thin dark wire takes on the stretch that has a vehicle, a building or a
 * tower behind it, where it would be lost.
 */
export const GLINT = 0xd9d5ca;
export function glintStroke(pts: readonly Vec2[]): Stroke {
  return { pts: pts.map((p) => ({ x: p.x, y: p.y - 0.42 })), width: 0.34 };
}

/**
 * A post's cast shadow is in its picture and reads on grass, but on pale ballast and the barred
 * sleepers it is lost: where it falls over a track it is laid once more, under all that stands.
 * The offset of its far end from the post's foot, world px, as the pictures throw it.
 */
export const SHADOW_THROW = { x: 37, y: 32 };
export const SHADOW_DEEPEN = { colour: 0x0d1008, alpha: 0.3, width: 2.6 };
/**
 * The stretches of that shadow from `foot` that lie on a track's bed, by `onBed` (tile positions):
 * one straight stroke each, so that its soft edges overlap nowhere.
 */
export function trackShadow(foot: Vec2, onBed: (tx: number, ty: number) => boolean): Stroke[] {
  const out: Stroke[] = [],
    at = (i: number) => ({
      x: foot.x + (SHADOW_THROW.x * i) / CASTS,
      y: foot.y + (SHADOW_THROW.y * i) / CASTS,
    });
  let from = -1;
  for (let i = 0; i <= CASTS + 1; i++) {
    const t = i <= CASTS ? worldToTile(at(i).x, at(i).y) : null;
    if (t && onBed(t.x, t.y)) {
      if (from < 0) from = i;
    } else if (from >= 0) {
      if (i - 1 > from) out.push({ pts: [at(from), at(i - 1)], width: SHADOW_DEEPEN.width });
      from = -1;
    }
  }
  return out;
}
/** The steps a shadow is walked in to find the bed. */
const CASTS = 32;

/** An insulator, the same wherever a wire is made fast: a small ribbed one, brown under cream. */
export function drawInsulator(g: Graphics, x: number, y: number) {
  g.ellipse(x, y, 1, 0.7).fill(0x5b463c);
  g.ellipse(x, y - 0.9, 0.8, 0.6).fill(0xcfc3ae);
}

/** Screen scales under this draw a line without its fine parts. */
export const FAR_SCALE = 1;

export interface Stroke {
  pts: readonly Vec2[];
  width: number;
  /** per point, 0 at an insulator to 1 in mid-span; 1 where not given */
  shade?: readonly number[];
  /** left out from far off */
  fine?: boolean;
  /** the colour, for a stroke set with a palette texture: a column of it */
  colour?: number;
  /** the width at the last point, for a bar that tapers */
  taper?: number;
  /** how solid it is, for a soft shadow; 1 where not given */
  fade?: number;
  /**
   * `dark` all over, a wire over pale ground; `edged` dark with a pale upper side that shows it
   * against dark paint and ballast alike. Without it the upper side is the wire's colour and the
   * lower a shade of it.
   */
  look?: 'dark' | 'edged';
  /** shown as a plain lit wire whatever its `look`: by night */
  lit?: boolean;
  /** never fainter than this, nor thinner than `minPx` on the screen: a wire seen from far off */
  minSolid?: number;
  minPx?: number;
  /** set on whole screen pixels, and upright where it is all but upright: a dropper */
  snap?: boolean;
}

/**
 * Pixi rounds a batched vertex to a device pixel where its round flag is exactly 1, and the
 * renderer sets that bit for every object; a second bit of the object's own makes the flag 3.
 */
export const UNROUNDED = 2;

/** Shade columns, and the steps of opacity a line thinner than a pixel fades through. */
const SHADES = 16,
  STEPS = 8,
  ROWS = 4;
/** How dark a wire is at its insulators, against its middle. */
const END_SHADE = 0.68;
/** The dark of a `dark` wire, as a share of its tint. */
const DARK = 0.37;
/** An `edged` wire is one mid-dark tone all over. */
const EDGE_BODY = 0.5;
/**
 * No strip is narrower than this either side of its line, screen px: with its soft edges that
 * covers a whole pixel wherever the line runs between them, so a thin line never breaks into dots.
 * A line thinner than a pixel fades instead.
 */
const MIN_HALF = 1.15;
/** The blocks of the shade strip, `SHADES` columns each. */
const BLOCKS = ['lit', 'dark', 'edged'] as const;

/**
 * A strip texture: `columns` colours side by side, and for each of `STEPS` opacities a block of
 * four rows, clear, full, full, clear, which linear filtering turns into a soft edge. The two
 * lower rows are `lower` as bright as the two upper.
 */
export function stripTexture(
  columns: readonly number[],
  lower: (column: number) => number = () => 1,
  upper: (column: number) => number = () => 1,
): Texture {
  const w = columns.length,
    h = STEPS * ROWS,
    data = new Uint8Array(w * h * 4);
  for (let step = 0; step < STEPS; step++)
    for (let row = 0; row < ROWS; row++)
      columns.forEach((rgb, x) => {
        const i = ((step * ROWS + row) * w + x) * 4,
          light = row < ROWS / 2 ? upper(x) : lower(x);
        data[i] = Math.round(((rgb >> 16) & 255) * light);
        data[i + 1] = Math.round(((rgb >> 8) & 255) * light);
        data[i + 2] = Math.round((rgb & 255) * light);
        data[i + 3] = row === 0 || row === ROWS - 1 ? 0 : Math.round((255 * (step + 1)) / STEPS);
      });
  return new Texture({
    source: new BufferImageSource({ resource: data, width: w, height: h, scaleMode: 'linear' }),
  });
}

let shadeStrip: Texture | null = null;
function shades(): Texture {
  const column = (x: number) => BLOCKS[Math.floor(x / SHADES)];
  return (shadeStrip ??= stripTexture(
    Array.from({ length: SHADES * BLOCKS.length }, (_, i) => {
      const v = Math.round(255 * (END_SHADE + ((1 - END_SHADE) * (i % SHADES)) / (SHADES - 1)));
      return (v << 16) | (v << 8) | v;
    }),
    (x) => (column(x) === 'lit' ? SHADOW_SIDE : column(x) === 'edged' ? EDGE_BODY : DARK),
    (x) => (column(x) === 'dark' ? DARK : column(x) === 'edged' ? EDGE_BODY : 1),
  ));
}

/** Where point `i` of a stroke lies across the shade strip. */
function uvOf(s: Stroke, i: number, columns: number): number {
  const look = s.lit ? 'lit' : (s.look ?? 'lit'),
    // a dark or edged wire is one colour from end to end
    shade = look === 'lit' ? Math.max(0, Math.min(1, s.shade?.[i] ?? 1)) : 1;
  return (BLOCKS.indexOf(look) * SHADES + shade * (SHADES - 1) + 0.5) / columns;
}

/**
 * The quads of `strokes` at a screen scale (device px per world px): per segment two edges, the
 * width held to a screen pixel and faded under it.
 */
export function stripGeometry(strokes: readonly Stroke[], scale: number, columns: number) {
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const h = STEPS * ROWS;
  for (const s of strokes) {
    if (s.fine && scale < FAR_SCALE) continue;
    const onScreen = s.width * scale,
      solid = Math.max(s.minSolid ?? 0, Math.min(1, onScreen) * (s.fade ?? 1)),
      step = Math.max(1, Math.min(STEPS, Math.ceil(solid * STEPS))),
      // the texture's soft edges take a third of the strip
      halfAt = (width: number) =>
        Math.max(MIN_HALF, Math.max(s.minPx ?? 1, width * scale) * 0.75) / scale,
      // the width at point i of the stroke
      wide = (i: number) =>
        s.taper === undefined
          ? s.width
          : s.width + ((s.taper - s.width) * i) / Math.max(1, s.pts.length - 1),
      top = ((step - 1) * ROWS + 0.5) / h,
      bottom = (step * ROWS - 0.5) / h,
      u = (i: number) =>
        s.colour !== undefined ? (s.colour + 0.5) / columns : uvOf(s, i, columns);
    for (let i = 1; i < s.pts.length; i++) {
      // taken left to right, so that the strip's first row is the one on top
      const back = s.pts[i].x < s.pts[i - 1].x,
        from = back ? i : i - 1,
        to = back ? i - 1 : i,
        onPixel = (p: Vec2) =>
          s.snap ? { x: (Math.floor(s.pts[0].x * scale) + 0.5) / scale, y: p.y } : p,
        a = onPixel(s.pts[from]),
        b = onPixel(s.pts[to]),
        length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 1e-4) continue;
      const dx = (b.x - a.x) / length,
        dy = (b.y - a.y) / length,
        ha = halfAt(wide(from)),
        hb = halfAt(wide(to)),
        // half a soft pixel past each end, so that neighbouring segments leave no notch
        cap = Math.min(Math.min(ha, hb) * 0.3, length / 2),
        ax = a.x - dx * cap,
        ay = a.y - dy * cap,
        bx = b.x + dx * cap,
        by = b.y + dy * cap,
        base = positions.length / 2;
      positions.push(
        ax + dy * ha,
        ay - dx * ha,
        bx + dy * hb,
        by - dx * hb,
        bx - dy * hb,
        by + dx * hb,
        ax - dy * ha,
        ay + dx * ha,
      );
      uvs.push(u(from), top, u(to), top, u(to), bottom, u(from), bottom);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return {
    positions: new Float32Array(positions),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
  };
}

/** How far outside the screen a mesh is still worked out, world px. */
const MARGIN = 64;
/** How far past its points a mesh's box reaches: a pixel's width at the farthest zoom, world px. */
const PAD = 8;

/** The screen rectangle in world px, or null when it is not known. */
export type View = () => { x: number; y: number; w: number; h: number } | null;

/**
 * Brings meshes to a new screen scale: those on the screen at once, the others as they come to it,
 * so that a zoom does not rebuild the wires of a whole world.
 */
export class Rescaler {
  private late = new Set<StrokeMesh>();

  /** Every one of `meshes` is to be at `scale`. */
  all(meshes: Iterable<unknown>, scale: number, view: View) {
    this.late.clear();
    const v = view();
    for (const m of meshes) {
      if (!(m instanceof StrokeMesh)) continue;
      m.rescale(scale, !!v && !m.within(v));
      if (m.stale) this.late.add(m);
    }
  }

  /** Once a frame: those that have come to the screen since. */
  tick(view: View) {
    if (!this.late.size) return;
    const v = view();
    for (const m of this.late) {
      if (!m.destroyed) {
        if (v && !m.within(v)) continue;
        m.catchUp();
      }
      this.late.delete(m);
    }
  }
}

export class StrokeMesh extends Mesh<MeshGeometry> {
  private strokes: readonly Stroke[] = [];
  private scaleAt = 2;
  private readonly columns: number;
  private readonly box = new Rectangle();
  /** from this screen scale up the quads are the same at every scale; Infinity: never */
  private steady = Infinity;
  private fine = false;
  /** its quads are of an older scale than `scaleAt`: it was off the screen when that changed */
  stale = false;

  constructor(strokes: readonly Stroke[], scale = 2, palette?: Texture) {
    const geometry = new MeshGeometry({
      positions: new Float32Array(8),
      uvs: new Float32Array(8),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    geometry.batchMode = 'batch';
    super({ geometry, texture: palette ?? shades() });
    this.columns = palette ? palette.width : SHADES * BLOCKS.length;
    this.cullable = true;
    (this as unknown as { _roundPixels: number })._roundPixels = UNROUNDED;
    // its box, kept so that culling does not measure the vertices each frame
    this.cullArea = this.box;
    this.scaleAt = scale;
    this.set(strokes);
  }

  /** Draw these lines; only the buffers change, so it may be done every frame. */
  set(strokes: readonly Stroke[]) {
    this.strokes = strokes;
    this.stale = false;
    this.steady = 0;
    this.fine = false;
    for (const s of strokes) {
      const thinnest = Math.min(s.width, s.taper ?? s.width);
      // under this the width is held to its pixels or faded, and a snapped one moves with them
      this.steady = Math.max(
        this.steady,
        s.snap ? Infinity : Math.max(MIN_HALF / 0.75, s.minPx ?? 1) / thinnest,
      );
      this.fine ||= !!s.fine;
    }
    const g = stripGeometry(strokes, this.scaleAt, this.columns);
    this.geometry.positions = g.positions;
    this.geometry.uvs = g.uvs;
    this.geometry.indices = g.indices;
    this.bound(strokes);
  }

  /**
   * The box of all its lines, whatever the screen scale draws of them: it is what culling and
   * `within` go by, so a mesh whose fine lines are left out from far off, or all of them, is still
   * found where they will be when the camera comes near.
   */
  private bound(strokes: readonly Stroke[]) {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const s of strokes) {
      const pad = Math.max(s.width, s.taper ?? 0) + PAD;
      for (const p of s.pts) {
        x0 = Math.min(x0, p.x - pad);
        y0 = Math.min(y0, p.y - pad);
        x1 = Math.max(x1, p.x + pad);
        y1 = Math.max(y1, p.y + pad);
      }
    }
    if (x1 < x0) x0 = x1 = y0 = y1 = 0;
    Object.assign(this.box, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  }

  /** Every line a plain lit one, or as its `look` says. */
  setLit(lit: boolean) {
    if (this.strokes.every((s) => !!s.lit === lit)) return;
    this.set(this.strokes.map((s) => ({ ...s, lit })));
  }

  /**
   * The screen scale moved: the widths are worked out again when it moved enough to show. With
   * `later` the new scale is only noted, and `catchUp` draws it when the mesh is to be seen.
   */
  rescale(scale: number, later = false) {
    if (Math.abs(scale - this.scaleAt) >= this.scaleAt * 0.08) {
      const same =
        Math.min(scale, this.scaleAt) >= this.steady &&
        (!this.fine || scale < FAR_SCALE === this.scaleAt < FAR_SCALE);
      this.scaleAt = scale;
      if (!same) this.stale = true;
    }
    if (!later) this.catchUp();
  }

  /** Its quads at exactly `scale`, as a mesh made now would have them. */
  refit(scale: number) {
    if (scale === this.scaleAt && !this.stale) return;
    this.scaleAt = scale;
    this.set(this.strokes);
  }

  catchUp() {
    if (this.stale) this.set(this.strokes);
  }

  /** Whether any of it may show in the screen rectangle `v`, world px. */
  within(v: { x: number; y: number; w: number; h: number }): boolean {
    const b = this.box;
    return (
      b.x < v.x + v.w + MARGIN &&
      b.x + b.width > v.x - MARGIN &&
      b.y < v.y + v.h + MARGIN &&
      b.y + b.height > v.y - MARGIN
    );
  }

  override destroy(options?: Parameters<Mesh<MeshGeometry>['destroy']>[0]) {
    const geometry = this.geometry;
    super.destroy(options);
    geometry.destroy();
  }
}
