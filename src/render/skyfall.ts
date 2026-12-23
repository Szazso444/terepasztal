/**
 * What falls from the sky: rain, and snow in winter. Drops and flakes are small soft pictures made
 * here, three depths of them: the near ones larger, brighter and faster. They live in screen space,
 * wrap round its edges, and slide with the world as the camera moves, so that a pan does not drag
 * the weather along. The mask keeps them to the map: none falls on the dark outside it.
 */
import { BufferImageSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { tileToWorld } from '../engine/iso';
import { ease } from './lifeMotion';

/** The least lean of falling rain, as the tangent of 8 degrees. */
const RAIN_LEAN = 0.14;
/**
 * A falling drop's speed in screen px a second at wind strength `s`, `across` being the wind's
 * direction over the screen, -1..1: straight down in a calm, slanting further and falling harder
 * as it blows.
 */
export function rainVelocity(s: number, across: number) {
  return { vx: across * s * 620, vy: 620 * (1 + 0.35 * s) };
}
/** A flake's: slow, and carried far more by the wind than it falls. */
export function snowVelocity(s: number, across: number) {
  return { vx: across * s * 230, vy: 62 * (1 + 0.6 * s) };
}
/** `v` brought into the span of `n` from -`m`: what leaves at one edge comes in at the other. */
export function wrapped(v: number, n: number, m: number) {
  const span = n + 2 * m;
  return ((((v + m) % span) + span) % span) - m;
}

/** One depth of what falls: size in screen px, opacity, speed against the middle one, share. */
interface Depth {
  long: number;
  wide: number;
  alpha: number;
  pace: number;
  share: number;
}
export const RAIN_DEPTHS: readonly Depth[] = [
  { long: 17, wide: 2.2, alpha: 0.55, pace: 0.78, share: 0.5 },
  { long: 30, wide: 2.8, alpha: 0.7, pace: 1, share: 0.34 },
  { long: 52, wide: 3.6, alpha: 0.75, pace: 1.35, share: 0.16 },
];
export const SNOW_DEPTHS: readonly Depth[] = [
  { long: 3, wide: 3, alpha: 0.8, pace: 0.7, share: 0.58 },
  { long: 4.6, wide: 4.6, alpha: 0.92, pace: 1, share: 0.31 },
  { long: 7.5, wide: 7.5, alpha: 0.92, pace: 1.5, share: 0.11 },
];
/** The most drops and flakes on a screen of 1600 x 900, and the most rings on the ground. */
const DROPS = 620,
  FLAKES = 1100,
  RINGS = 60;
/** How far outside the screen a drop goes on before it wraps, px. */
const MARGIN = 60;
/** How far a flake swings to either side of its way, px, and how fast (radians a second). */
const SWING = 9,
  SWING_RATE = 1.3;
/** Seconds rain takes to turn to snow where the season turns under it. */
const TURN = 4;
const RAIN_COLOUR = [214, 228, 242],
  SNOW_COLOUR = [250, 252, 255];

/** A soft picture from its opacity over (x, y), both 0..1. */
function soft(w: number, h: number, colour: number[], alpha: (x: number, y: number) => number) {
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const a = Math.max(0, Math.min(1, alpha((i + 0.5) / w, (j + 0.5) / h))),
        k = (j * w + i) * 4;
      for (let c = 0; c < 3; c++) data[k + c] = Math.round(colour[c] * a);
      data[k + 3] = Math.round(255 * a);
    }
  return new Texture({
    source: new BufferImageSource({
      resource: data,
      width: w,
      height: h,
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'linear',
      autoGenerateMipmaps: true,
    }),
  });
}
const pictures: Partial<Record<'drop' | 'flake' | 'ring', Texture>> = {};
/** A streak: thin, faint at its tail, brightest just above its round head. */
const drop = () =>
  (pictures.drop ??= soft(8, 64, RAIN_COLOUR, (x, y) => {
    const across = Math.max(0, 1 - Math.abs(x - 0.5) * 2.3);
    return across ** 1.5 * y ** 1.4 * Math.min(1, (1 - y) * 9);
  }));
const flake = () =>
  (pictures.flake ??= soft(16, 16, SNOW_COLOUR, (x, y) => {
    const d = Math.hypot(x - 0.5, y - 0.5) * 2;
    return Math.min(1, (0.96 - d) * 2.4);
  }));
const ring = () =>
  (pictures.ring ??= soft(48, 24, RAIN_COLOUR, (x, y) => {
    const d = Math.hypot(x - 0.5, y - 0.5) * 2;
    return 1 - Math.abs(d - 0.8) / 0.17;
  }));

/** One drop or flake: its picture, its depth, and what makes it differ from the next. */
interface Falling {
  s: Sprite;
  depth: Depth;
  pace: number;
  x: number;
  y: number;
  phase: number;
}

/** Drops or flakes, as many as are asked for, over the whole screen. */
class Field {
  readonly root = new Container();
  private readonly items: Falling[] = [];
  private t = 0;
  constructor(
    private readonly depths: readonly Depth[],
    private readonly picture: () => Texture,
    private readonly snow: boolean,
  ) {}
  get count() {
    return this.items.length;
  }
  update(
    dt: number,
    want: number,
    w: number,
    h: number,
    v: { vx: number; vy: number },
    slide: { x: number; y: number },
  ) {
    while (this.items.length < want) {
      let lot = (this.items.length * 0.618034) % 1,
        k = 0;
      while (k < this.depths.length - 1 && lot >= this.depths[k].share)
        lot -= this.depths[k++].share;
      const depth = this.depths[k],
        s = new Sprite(this.picture());
      s.anchor.set(0.5, this.snow ? 0.5 : 1);
      s.alpha = depth.alpha;
      s.setSize(depth.wide, depth.long);
      this.root.addChild(s);
      this.items.push({
        s,
        depth,
        pace: depth.pace * (0.88 + Math.random() * 0.24),
        x: Math.random() * (w + 2 * MARGIN) - MARGIN,
        y: Math.random() * (h + 2 * MARGIN) - MARGIN,
        phase: Math.random() * Math.PI * 2,
      });
    }
    while (this.items.length > want) this.items.pop()!.s.destroy();
    this.root.visible = this.items.length > 0;
    this.t = (this.t + dt * SWING_RATE) % (Math.PI * 200);
    // a streak lies along its fall: the picture's head is at its foot
    const rotation = this.snow ? 0 : -Math.atan2(v.vx, v.vy);
    for (const d of this.items) {
      d.x = wrapped(d.x + v.vx * d.pace * dt - slide.x * d.depth.pace, w, MARGIN);
      d.y = wrapped(d.y + v.vy * d.pace * dt - slide.y * d.depth.pace, h, MARGIN);
      const swing = this.snow ? Math.sin(this.t * d.pace + d.phase) * SWING * d.depth.pace : 0;
      d.s.position.set(d.x + swing, d.y);
      d.s.rotation = rotation;
    }
  }
}

/** Rain and snow over the world; density follows the weather's intensity. */
export class Skyfall {
  readonly root = new Container();
  private readonly rain = new Field(RAIN_DEPTHS, drop, false);
  private readonly snow = new Field(SNOW_DEPTHS, flake, true);
  /** Rings on the ground where drops land: a flat ellipse that opens and fades. */
  private readonly rings = new Container();
  private readonly splashes: { s: Sprite; x: number; y: number; age: number }[] = [];
  private readonly clip = new Graphics();
  private corners: { x: number; y: number }[] = [];
  /** How far the rain has turned to snow, 0..1; unknown until it first falls. */
  private snowy = -1;
  private last: { x: number; y: number; zoom: number } | null = null;
  /** What the clip was last drawn from: redrawn only when one of these changes. */
  private clipFor: {
    corners: unknown;
    w: number;
    h: number;
    x: number;
    y: number;
    zoom: number;
  } | null = null;
  constructor() {
    this.root.addChild(this.clip, this.rings, this.rain.root, this.snow.root);
    this.root.mask = this.clip;
    this.root.visible = false;
  }
  /** How many drops and flakes fall now. */
  get falling() {
    return { drops: this.rain.count, flakes: this.snow.count };
  }
  /** The map's size in tiles: its edge is where the rain stops. */
  setWorld(w: number, h: number) {
    const b = 0.5;
    this.corners = [
      tileToWorld(-b, -b),
      tileToWorld(w - 1 + b, -b),
      tileToWorld(w - 1 + b, h - 1 + b),
      tileToWorld(-b, h - 1 + b),
    ];
  }
  /** `winter`: what falls is snow. */
  update(
    dt: number,
    intensity: number,
    w: number,
    h: number,
    wind: { strength: number; dir: { x: number } },
    view: { x: number; y: number; zoom: number },
    winter = false,
  ) {
    const was = this.last,
      // the world's move under the screen since the last frame; a jump or a zoom is not a pan
      slide = { x: 0, y: 0 };
    if (was && was.zoom === view.zoom) {
      const dx = (view.x - was.x) * view.zoom,
        dy = (view.y - was.y) * view.zoom;
      if (Math.abs(dx) < w && Math.abs(dy) < h) {
        slide.x = dx;
        slide.y = dy;
      }
    }
    this.last = { x: view.x, y: view.y, zoom: view.zoom };
    const to = winter ? 1 : 0;
    // with nothing falling there is nothing to turn
    this.snowy =
      this.snowy < 0 || !this.root.visible ? to : ease(this.snowy, to, Math.min(dt, 0.2), TURN / 3);
    if (Math.abs(this.snowy - to) < 0.01) this.snowy = to;
    // as many as the screen is large
    const full = intensity > 0.01 ? intensity * Math.min(2, (w * h) / 1.44e6) : 0,
      across = wind.dir.x,
      rv = rainVelocity(wind.strength, across),
      // never straight down: at least an 8 degree lean, with the wind or to the right
      lean = rv.vy * RAIN_LEAN;
    if (Math.abs(rv.vx) < lean) rv.vx = Math.sign(rv.vx || 1) * lean;
    this.rain.update(dt, Math.round(full * DROPS * (1 - this.snowy)), w, h, rv, slide);
    this.snow.update(
      dt,
      Math.round(full * FLAKES * this.snowy),
      w,
      h,
      snowVelocity(wind.strength, across),
      slide,
    );
    this.splash(dt, full * (1 - this.snowy), w, h, slide);
    this.root.visible = this.rain.count + this.snow.count + this.splashes.length > 0;
    if (this.root.visible) this.cut(w, h, view);
  }

  /** New rings in step with the rain, each opening over a third of a second. */
  private splash(
    dt: number,
    amount: number,
    w: number,
    h: number,
    slide: { x: number; y: number },
  ) {
    const spawn = Math.min(3, dt * amount * RINGS * 3);
    for (let n = Math.floor(spawn) + (Math.random() < spawn % 1 ? 1 : 0); n > 0; n--) {
      if (this.splashes.length >= RINGS) break;
      const s = new Sprite(ring());
      s.anchor.set(0.5);
      this.rings.addChild(s);
      this.splashes.push({ s, x: Math.random() * w, y: Math.random() * h, age: 0 });
    }
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const p = this.splashes[i],
        k = (p.age += dt) / 0.35;
      if (k >= 1) {
        p.s.destroy();
        this.splashes.splice(i, 1);
        continue;
      }
      p.x -= slide.x;
      p.y -= slide.y;
      const r = 2.5 + k * 8;
      p.s.position.set(p.x, p.y);
      p.s.setSize(2 * r, r);
      p.s.alpha = 0.8 * (1 - k);
    }
  }

  /** The mask: the map as the camera sees it. */
  private cut(w: number, h: number, view: { x: number; y: number; zoom: number }) {
    const k = this.clipFor;
    if (
      k &&
      k.corners === this.corners &&
      k.w === w &&
      k.h === h &&
      k.x === view.x &&
      k.y === view.y &&
      k.zoom === view.zoom
    )
      return;
    this.clipFor = { corners: this.corners, w, h, x: view.x, y: view.y, zoom: view.zoom };
    this.clip.clear();
    if (this.corners.length)
      this.clip
        .poly(
          this.corners.flatMap((p) => [
            (p.x - view.x) * view.zoom + w / 2,
            (p.y - view.y) * view.zoom + h / 2,
          ]),
        )
        .fill(0xffffff);
  }
}
