import { Container, Sprite, Texture } from 'pixi.js';

/** A coupling's strokes: the bar, the lighter top edge along it, the heavier head at each face. */
export const BAR = { width: 0.9, color: 0x3a3531, alpha: 1 } as const;
export const BAR_EDGE = { width: 0.4, color: 0x8b847b, alpha: 1 } as const;
export const HEAD = { width: 1.5, color: 0x433e39, alpha: 1 } as const;
/** Length of the heavier coupler head at each body face, world pixels. */
export const HEAD_PX = 1.2;
/** The lighter edge runs this far above the bar, px. */
export const EDGE_LIFT = 0.4;

/** Where a straight bar of a given length sits: its start, its heading and its length. */
export interface Placement {
  x: number;
  y: number;
  rotation: number;
  length: number;
}

/**
 * The placement of a bar from (x0, y0) to (x1, y1), reaching `cap` further out at each end (half
 * the stroke width for the round caps the bar and its edge had). Writes `out`, so the per-frame
 * path allocates nothing.
 */
export function placeBar(
  out: Placement,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  cap: number,
): Placement {
  const dx = x1 - x0,
    dy = y1 - y0,
    len = Math.hypot(dx, dy),
    rotation = len > 0 ? Math.atan2(dy, dx) : 0;
  out.x = x0 - Math.cos(rotation) * cap;
  out.y = y0 - Math.sin(rotation) * cap;
  out.rotation = rotation;
  out.length = len + 2 * cap;
  return out;
}

/** A coupler head: from a body face (hx, hy) toward (ox, oy), at most `HEAD_PX` long, butt ends. */
export function placeHead(
  out: Placement,
  hx: number,
  hy: number,
  ox: number,
  oy: number,
): Placement {
  const dx = ox - hx,
    dy = oy - hy,
    dist = Math.hypot(dx, dy);
  out.x = hx;
  out.y = hy;
  out.rotation = dist > 0 ? Math.atan2(dy, dx) : 0;
  out.length = Math.min(dist, HEAD_PX);
  return out;
}

function bar(style: { width: number; color: number; alpha: number }) {
  const s = new Sprite(Texture.WHITE);
  s.anchor.set(0, 0.5);
  s.tint = style.color;
  s.alpha = style.alpha;
  s.scale.y = style.width / Texture.WHITE.height;
  return s;
}

/**
 * One coupling: a container of four sprites built once, placed each frame by `set`. Local space has
 * its origin at the bar's first point.
 */
export class CouplingSprites extends Container {
  private readonly bar = bar(BAR);
  private readonly edge = bar(BAR_EDGE);
  private readonly head0 = bar(HEAD);
  private readonly head1 = bar(HEAD);
  private readonly p: Placement = { x: 0, y: 0, rotation: 0, length: 0 };

  constructor() {
    super();
    this.addChild(this.bar, this.edge, this.head0, this.head1);
  }

  /**
   * Points are relative to the container's own position (the bar's first point). A drawbar has no
   * `heads`; a container is used again for another coupling, so they are switched each time.
   */
  set(bx: number, by: number, ax0: number, ay0: number, ax1: number, ay1: number, heads = true) {
    this.head0.visible = this.head1.visible = heads;
    this.put(this.bar, placeBar(this.p, 0, 0, bx, by, BAR.width / 2), 0);
    this.put(this.edge, placeBar(this.p, 0, 0, bx, by, BAR_EDGE.width / 2), -EDGE_LIFT);
    this.put(this.head0, placeHead(this.p, ax0, ay0, ax1, ay1), 0);
    this.put(this.head1, placeHead(this.p, ax1, ay1, ax0, ay0), 0);
  }

  private put(s: Sprite, p: Placement, dy: number) {
    s.position.set(p.x, p.y + dy);
    s.rotation = p.rotation;
    s.scale.x = p.length / Texture.WHITE.width;
  }
}
