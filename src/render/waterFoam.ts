import { MeshSimple, Texture, type Container } from 'pixi.js';
import { hash2 } from '../engine/rng';

/**
 * The foam of the still water: the lacy edge of a wave on the shore and the white caps out at sea.
 * Both are quads of one mesh over one picture, so they are soft at every zoom (the canvas draws
 * without antialiasing, and a thin stroke shows its steps) and cost one draw. How strong a piece of
 * foam shows is the band of the picture it is cut from: each kind is painted BANDS times, fainter
 * from band to band, since the mesh carries no alpha of its own.
 */
export const BANDS = 8;

const W = 512;
/** Px of a band of lace and of a band of caps in the picture. */
const LACE_H = 40;
const CAP_H = 24;
const H = BANDS * (LACE_H + CAP_H);
/** Shapes of white cap side by side in a band. */
const CAPS = 4;
/** Tiles of shoreline one width of the lace covers. */
const LACE_TILES = 3;

/** A canvas of `w` x `h` filled pixel by pixel as a texture; null under Node. */
export function paintedTexture(
  w: number,
  h: number,
  pixel: (x: number, y: number, out: number[]) => void,
) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(w, h);
  const out = [0, 0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      pixel(x, y, out);
      image.data.set(out, (y * w + x) * 4);
    }
  ctx.putImageData(image, 0, 0);
  return Texture.from(c);
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Smooth noise 0..1 along u that repeats after `period` cells. */
function wave(u: number, period: number, salt: number) {
  const at = u * period,
    i = Math.floor(at),
    f = smooth(at - i),
    v = (k: number) => hash2(((k % period) + period) % period, salt, 5);
  return v(i) * (1 - f) + v(i + 1) * f;
}

/** How near (x, y) lies to the wall between two bubbles of `size` px: 1 on it, 0 in a hole. */
function web(x: number, y: number, size: number) {
  const cols = Math.round(W / size),
    cx = Math.floor(x / size),
    cy = Math.floor(y / size);
  let a = 9,
    b = 9;
  for (let j = cy - 1; j <= cy + 1; j++)
    for (let i = cx - 1; i <= cx + 1; i++) {
      const k = ((i % cols) + cols) % cols,
        dx = i + 0.15 + 0.7 * hash2(k, j, 31) - x / size,
        dy = j + 0.15 + 0.7 * hash2(k, j, 32) - y / size,
        d = Math.hypot(dx, dy * 1.4);
      if (d < a) {
        b = a;
        a = d;
      } else if (d < b) b = d;
    }
  return 1 - smooth((b - a) / 0.34);
}

/** The lace across a wave's edge, `t` from its tail on the sea (0) to the sand before it (1). */
export function lace(u: number, t: number) {
  const front = 0.74 + 0.1 * (wave(u, 9, 1) - 0.5) + 0.08 * (wave(u, 23, 2) - 0.5),
    thick = 0.05 + 0.05 * wave(u, 13, 3),
    d = t - front,
    line = Math.exp(-((d / (d > 0 ? thick * 0.7 : thick)) ** 2)) * (0.7 + 0.3 * wave(u, 17, 4));
  if (d > 0) return line;
  const reach = 0.35 + 0.35 * wave(u, 7, 5),
    tail = Math.max(0, 1 + d / reach) ** 1.4;
  return Math.max(line, 0.75 * tail * web(u * W, t * LACE_H, 8));
}

/** One white cap, u and t 0..1 over its box: a low broken crest that trails foam behind it. */
export function cap(u: number, t: number, kind: number) {
  const x = u * 2 - 1,
    lean = (hash2(kind, 6, 5) - 0.5) * 0.24,
    bow = 0.66 - 0.16 * x * x + lean * x + 0.12 * (wave(u, 7, 40 + kind) - 0.5),
    ends = 1 - smooth((Math.abs(x) - 0.25) / 0.7),
    d = t - bow,
    thick = 0.1 + 0.12 * wave(u, 6, 60 + kind) * ends,
    crest = Math.exp(-((d / (d > 0 ? 0.08 : thick)) ** 2)) * (0.55 + 0.45 * wave(u, 11, 70 + kind)),
    torn =
      d < 0 ? 0.5 * Math.max(0, 1 + d / 0.6) * smooth((wave(u, 12, 50 + kind) - 0.3) / 0.45) : 0;
  return Math.max(crest, torn) * ends;
}

/** The picture's rows of lace, then of caps, at full strength: the same for every world. */
let rows: Float32Array[] | undefined;
function foamRows() {
  if (rows) return rows;
  const lines: Float32Array[] = [];
  for (let y = 0; y < LACE_H; y++)
    lines.push(
      Float32Array.from({ length: W }, (_, x) =>
        y < 1 || y >= LACE_H - 1 ? 0 : lace(x / W, y / (LACE_H - 1)),
      ),
    );
  for (let y = 0; y < CAP_H; y++)
    lines.push(
      Float32Array.from({ length: W }, (_, x) => {
        const at = (x / W) * CAPS;
        return y < 1 || y >= CAP_H - 1 ? 0 : cap(at % 1, y / (CAP_H - 1), Math.floor(at));
      }),
    );
  return (rows = lines);
}

function foamTexture() {
  const lines = foamRows();
  const texture = paintedTexture(W, H, (x, y, out) => {
    const inLace = y < BANDS * LACE_H,
      rest = inLace ? y : y - BANDS * LACE_H,
      h = inLace ? LACE_H : CAP_H,
      a = lines[(inLace ? 0 : LACE_H) + (rest % h)][x],
      share = (Math.floor(rest / h) + 1) / BANDS;
    // thin foam takes the water's colour
    out[0] = 198 + 34 * a;
    out[1] = 224 + 16 * a;
    out[2] = 222 + 14 * a;
    out[3] = 255 * a * share;
  });
  if (texture) texture.source.addressMode = 'repeat';
  return texture;
}

/** Quads of one picture, laid anew each frame: `begin`, a quad per piece, `end`. One draw. */
export class QuadMesh {
  /** quads of this frame, and of the last, whose places are cleared */
  count = 0;
  private last = 0;
  private room = 0;
  private vertices = new Float32Array(0);
  private uvs = new Float32Array(0);
  private mesh: MeshSimple | null = null;

  constructor(
    private readonly parent: Container,
    private readonly texture: Texture | null,
  ) {
    this.grow(256);
  }

  private grow(room: number) {
    const vertices = new Float32Array(room * 8),
      uvs = new Float32Array(room * 8);
    vertices.set(this.vertices);
    uvs.set(this.uvs);
    this.vertices = vertices;
    this.uvs = uvs;
    this.room = room;
    if (!this.texture) return;
    const indices = new Uint32Array(room * 6);
    for (let k = 0; k < room; k++)
      for (let c = 0; c < 6; c++) indices[k * 6 + c] = k * 4 + [0, 1, 2, 0, 2, 3][c];
    const at = this.mesh ? this.parent.getChildIndex(this.mesh) : this.parent.children.length;
    this.mesh?.destroy();
    this.mesh = new MeshSimple({ texture: this.texture, vertices, uvs, indices });
    this.mesh.autoUpdate = false;
    this.parent.addChildAt(this.mesh, at);
  }

  begin() {
    this.count = 0;
  }

  /** A quad, corners in world px round from the tail's start; the tail's side of the band first. */
  quad(p: ArrayLike<number>, u0: number, u1: number, v0: number, v1: number, skew = 0) {
    if (this.count === this.room) this.grow(this.room * 2);
    const o = this.count++ * 8,
      { vertices, uvs } = this;
    for (let k = 0; k < 8; k++) vertices[o + k] = p[k];
    uvs[o] = uvs[o + 6] = u0;
    uvs[o + 2] = uvs[o + 4] = u1;
    uvs[o + 1] = uvs[o + 3] = v0;
    uvs[o + 5] = uvs[o + 7] = v1;
    // what the far end reads may lie further across
    uvs[o + 3] += skew;
    uvs[o + 5] += skew;
  }

  end() {
    if (this.last > this.count) this.vertices.fill(0, this.count * 8, this.last * 8);
    const idle = !this.last && !this.count;
    this.last = this.count;
    if (!this.mesh || idle) return;
    this.mesh.geometry.getBuffer('aPosition').update();
    this.mesh.geometry.getBuffer('aUV').update();
  }
}

/** The foam of a frame. */
export class FoamMesh extends QuadMesh {
  constructor(parent: Container) {
    super(parent, foamTexture());
  }

  /** A piece of a wave's edge from `from` to `to` tiles along the shore, `band` 1 to BANDS. */
  edge(p: ArrayLike<number>, from: number, to: number, band: number) {
    const v = ((band - 1) * LACE_H) / H;
    this.quad(p, from / LACE_TILES, to / LACE_TILES, v, v + LACE_H / H);
  }

  /** A white cap of shape `kind` (0..1). */
  cap(p: ArrayLike<number>, kind: number, band: number) {
    const v = (BANDS * LACE_H + (band - 1) * CAP_H) / H,
      k = Math.min(CAPS - 1, Math.floor(kind * CAPS));
    this.quad(p, k / CAPS, (k + 1) / CAPS, v, v + CAP_H / H);
  }
}
