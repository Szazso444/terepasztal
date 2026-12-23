import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';

/**
 * The links between two cars, as small pictures with soft edges: the game draws without
 * antialiasing, so plain bars turned to a train's heading came out as rows of black teeth. `screw`
 * is a coupling between two vehicles (a hook at each face, two shackles and the screw between
 * them); `bar` is the short drawbar between an engine and its tender.
 */
export type LinkKind = 'screw' | 'bar';

/** A picture's size in texels and how many of them make a world px across the link. */
export const TEXELS = { along: 72, across: 24, perPx: 8 } as const;
/** A link reaches this far past each of its two points, world px: the round of its end. */
export const CAP = 0.5;

/** Where a straight link of a given length sits: its start, its heading and its length. */
export interface Placement {
  x: number;
  y: number;
  rotation: number;
  length: number;
}

/**
 * The placement of a link from (x0, y0) to (x1, y1), reaching `cap` further out at each end.
 * Writes `out`, so the per-frame path allocates nothing.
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

/** Distance from (x, y) to the segment (a, 0)-(b, 0). */
const toSegment = (x: number, y: number, a: number, b: number) =>
  Math.hypot(x - Math.max(a, Math.min(b, x)), y);

/**
 * How far (texels) a point lies outside the iron of a link, negative inside it; `x` runs along the
 * link from its middle, `y` across it.
 */
export function ironAt(kind: LinkKind, x: number, y: number): number {
  const end = TEXELS.along / 2 - 3;
  if (kind === 'bar') return toSegment(x, y, -end, end) - 5;
  const at = Math.abs(x),
    // the hook at a face, the shackle from it, open in the middle, and the screw with its nut
    hook = toSegment(at, y, end - 8, end) - 5.5,
    shackle = Math.abs(toSegment(at, y, 13, end - 11) - 4.6) - 2.2,
    screw = toSegment(at, y, 0, 13) - 2.8,
    nut = toSegment(at, y, 0, 3) - 5.2;
  return Math.min(hook, shackle, screw, nut);
}

const IRON = [104, 98, 92],
  LIT = [176, 170, 160],
  SHADE = [44, 40, 38];

/** The picture of a link, premultiplied RGBA. */
export function linkPixels(kind: LinkKind): Uint8Array {
  const { along: w, across: h } = TEXELS,
    data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = i + 0.5 - w / 2,
        y = j + 0.5 - h / 2,
        d = ironAt(kind, x, y),
        a = Math.max(0, Math.min(1, 0.5 - d / 2.4));
      if (!a) continue;
      // round iron lit from above: which way its surface looks, by where the iron thins out
      const up = ironAt(kind, x, y - 1.5) - ironAt(kind, x, y + 1.5),
        t = Math.max(-1, Math.min(1, up / 3)),
        to = t > 0 ? LIT : SHADE,
        rim = d > -1.4 ? 0.72 : 1;
      for (let c = 0; c < 3; c++)
        data[(j * w + i) * 4 + c] = Math.round(
          (IRON[c] + (to[c] - IRON[c]) * Math.abs(t)) * rim * a,
        );
      data[(j * w + i) * 4 + 3] = Math.round(255 * a);
    }
  return data;
}

const pictures = new Map<LinkKind, Texture>();
/** The picture of a link, one for the whole game. */
function picture(kind: LinkKind): Texture {
  let t = pictures.get(kind);
  if (!t) {
    t = new Texture({
      source: new BufferImageSource({
        resource: linkPixels(kind),
        width: TEXELS.along,
        height: TEXELS.across,
        alphaMode: 'premultiplied-alpha',
        scaleMode: 'linear',
        autoGenerateMipmaps: true,
      }),
    });
    pictures.set(kind, t);
  }
  return t;
}

/** One coupling: a sprite built once, placed each frame by `set`; its origin is its first point. */
export class CouplingSprites extends Container {
  private readonly link = new Sprite();
  private readonly p: Placement = { x: 0, y: 0, rotation: 0, length: 0 };

  constructor() {
    super();
    this.link.anchor.set(0, 0.5);
    this.link.texture = picture('screw');
    this.link.scale.y = 1 / TEXELS.perPx;
    this.addChild(this.link);
  }

  /**
   * To (bx, by) from the container's own position. A container is used again for another link, so
   * its kind is given each time.
   */
  set(bx: number, by: number, kind: LinkKind = 'screw') {
    const p = placeBar(this.p, 0, 0, bx, by, CAP),
      s = this.link,
      t = picture(kind);
    if (s.texture !== t) s.texture = t;
    // the light comes from above: a link that runs to the left is not drawn upside down
    const back = Math.cos(p.rotation) < 0;
    s.position.set(p.x, p.y);
    s.rotation = p.rotation;
    s.scale.set(p.length / TEXELS.along, (back ? -1 : 1) / TEXELS.perPx);
  }
}
