import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';

/**
 * The links between two cars, as small pictures with soft edges: the game draws without
 * antialiasing, so plain bars turned to a train's heading came out as rows of black teeth. `screw`
 * is a coupling between two vehicles (a hook at each face, two shackles and the screw between
 * them) with the brake hose hanging under it; `gangway` is the same under the dark bellows two
 * coaches pass between; `bar` is the short drawbar between an engine and its tender. All are dark,
 * to stand out from the rails and ballast behind the gap.
 */
export type LinkKind = 'screw' | 'bar' | 'gangway';

/**
 * A picture's size in texels and how many of them make a world px. `rail` is the row the
 * coupling runs along; a gangway's picture is `tall` rows higher above it.
 */
export const TEXELS = { along: 72, across: 48, rail: 16, tall: 80, perPx: 8 } as const;
/** A link reaches this far past each of its two points, world px: the round of its end. */
export const CAP = 0.5;
/** A link steeper on the screen than this (cosine) turns with its picture instead of shearing it. */
const STEEP = 0.45;
/** The picture is drawn this much thicker across than along, to read at the usual zoom. */
const STOUT = 1.4;

/** The rows of a kind's picture, and the one its coupling runs along. */
export function rows(kind: LinkKind): { high: number; rail: number } {
  const over = kind === 'gangway' ? TEXELS.tall : 0;
  return { high: TEXELS.across + over, rail: TEXELS.rail + over };
}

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

const IRON = [52, 46, 42],
  LIT = [160, 150, 132],
  SHADE = [20, 18, 18],
  HOSE = [24, 21, 22],
  BELLOWS = [58, 56, 62],
  PLEAT = [96, 93, 100];
/** The hose's ends from the middle, how far below the coupling it starts and dips, and its radius. */
const HOSE_END = 24,
  HOSE_TOP = 3,
  HOSE_DIP = 19,
  HOSE_R = 3.6;
/** The bellows over the coupling: its foot and head above the rail row, texels. */
const BELLOWS_FOOT = 14,
  BELLOWS_HEAD = 90;

/** How far (texels) a point lies outside the hose, which sags between its two ends. */
function hoseAt(x: number, y: number): number {
  const u = Math.max(-1, Math.min(1, x / HOSE_END)),
    sag = HOSE_TOP + (HOSE_DIP - HOSE_TOP) * (1 - u * u);
  return Math.hypot(Math.max(0, Math.abs(x) - HOSE_END), y - sag) - HOSE_R;
}

/** The picture of a link, premultiplied RGBA. */
export function linkPixels(kind: LinkKind): Uint8Array {
  const w = TEXELS.along,
    { high, rail } = rows(kind),
    data = new Uint8Array(w * high * 4),
    /** lay `rgb` at `a` over what the texel holds */
    lay = (at: number, rgb: readonly number[], a: number) => {
      if (a <= 0) return;
      for (let c = 0; c < 3; c++) data[at + c] = Math.round(rgb[c] * a + data[at + c] * (1 - a));
      data[at + 3] = Math.round(255 * a + data[at + 3] * (1 - a));
    },
    cover = (d: number) => Math.max(0, Math.min(1, 0.5 - d / 2.4));
  const iron = kind === 'bar' ? 'bar' : 'screw';
  for (let j = 0; j < high; j++)
    for (let i = 0; i < w; i++) {
      const x = i + 0.5 - w / 2,
        y = j + 0.5 - rail,
        at = (j * w + i) * 4;
      if (kind === 'gangway') {
        // folds upright, the head a shade lighter where the sky falls on it
        const out = Math.max(-BELLOWS_HEAD - y, y + BELLOWS_FOOT, Math.abs(x) - (w / 2 - 2)),
          fold = Math.abs(((x + w) % 12) - 6) < 2,
          head = y < -BELLOWS_HEAD + 6;
        lay(at, out > -3 ? SHADE : head || fold ? PLEAT : BELLOWS, cover(out));
      }
      if (kind !== 'bar') lay(at, HOSE, cover(hoseAt(x, y)));
      const d = ironAt(iron, x, y),
        a = cover(d);
      if (!a) continue;
      // round iron lit from above: which way its surface looks, by where the iron thins out
      const up = ironAt(iron, x, y - 1.5) - ironAt(iron, x, y + 1.5),
        t = Math.max(-1, Math.min(1, up / 3)),
        to = t > 0 ? LIT : SHADE,
        rim = d > -1.4 ? 0.72 : 1;
      lay(
        at,
        IRON.map((v, c) => (v + (to[c] - v) * Math.abs(t)) * rim),
        a,
      );
    }
  // premultiplied: `lay` mixed colours already weighed by their cover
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
        height: rows(kind).high,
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
  private bx = NaN;
  private by = NaN;
  private kind: LinkKind | null = null;

  constructor() {
    super();
    this.link.texture = picture('screw');
    this.addChild(this.link);
  }

  /**
   * To (bx, by) from the container's own position. A container is used again for another link, so
   * its kind is given each time; one that lies as it did is left alone. The picture is sheared to
   * the link's slope, so that what hangs under the coupling and stands over it stays upright.
   */
  set(bx: number, by: number, kind: LinkKind = 'screw') {
    if (bx === this.bx && by === this.by && kind === this.kind) return;
    this.bx = bx;
    this.by = by;
    this.kind = kind;
    const p = placeBar(this.p, 0, 0, bx, by, CAP),
      s = this.link,
      cos = Math.cos(p.rotation),
      steep = Math.abs(cos) < STEEP,
      // end on to the screen a gangway would stick out sideways
      shown = steep && kind === 'gangway' ? 'screw' : kind,
      t = picture(shown),
      { high, rail } = rows(shown);
    if (s.texture !== t) s.texture = t;
    s.anchor.set(0, rail / high);
    s.position.set(p.x, p.y);
    const x = p.length / TEXELS.along,
      y = STOUT / TEXELS.perPx;
    if (steep) {
      s.skew.set(0, 0);
      s.rotation = p.rotation;
      s.scale.set(x, (cos < 0 ? -1 : 1) * y);
    } else {
      // the x axis turned to the link, the y axis left pointing down the screen
      s.rotation = 0;
      s.skew.set(0, p.rotation);
      s.scale.set(x, y);
    }
  }
}
