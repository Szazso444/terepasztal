import type { Container } from 'pixi.js';
import { hash2 } from '../engine/rng';
import { BANDS, QuadMesh, paintedTexture } from './waterFoam';

/**
 * The moving water of the falls: strands of white that run down a fall's face and foam that drifts and
 * changes where it lands. Both are a picture that slides along strips laid over the painted fall, two
 * strips one over the other at paces of their own, so no moment comes back. The strips lie still and only
 * what they show of the picture moves; all falls in sight are one draw. As with the foam of the sea,
 * how strong a piece shows is the band of the picture it is cut from.
 */

const W = 256,
  STRAND_H = 104,
  FOAM_H = 40,
  /** how many strengths the strands are painted in */
  STRANDS = 4,
  STRANDS_H = STRANDS * STRAND_H,
  H = STRANDS_H + BANDS * FOAM_H;
/**
 * How many widths of the stream the picture of the strands is across: they fall straight down while the
 * bed runs on aslant, so along a fall the strip reads further and further over.
 */
export const SPREAD = 1.7;
/** Tiles of a stream one length of the picture covers. */
const LONG = 0.95;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Smooth noise that repeats after `period` cells along x. */
function noise(x: number, y: number, period: number, salt: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    u = smooth(x - ix),
    v = smooth(y - iy),
    at = (i: number, j: number) => hash2(((i % period) + period) % period, j, salt),
    a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * u,
    b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * u;
  return a + (b - a) * v;
}
/** How white the falling water is at (`u` along, 0 to 1, `t` across in widths of the stream). */
export function strand(u: number, t: number) {
  const n =
    0.5 * noise(u * 2, t * 13, 2, 71) +
    0.5 * noise(u * 5, t * 29, 5, 73) +
    0.12 * (noise(u * 3, t * 3, 3, 75) - 0.5);
  return smooth((n - 0.48) / 0.2);
}
/** How white the foam below a fall is there. */
export function froth(u: number, t: number) {
  const n =
      0.42 * noise(u * 6, t * 3, 6, 81) +
      0.34 * noise(u * 14, t * 7, 14, 83) +
      0.24 * noise(u * 30, t * 15, 30, 85),
    sides = smooth(t / 0.14) * smooth((1 - t) / 0.14);
  return smooth((n - 0.5) / 0.16) * sides;
}

function fallTexture() {
  const made = (h: number, of: (u: number, t: number) => number) =>
      Float32Array.from({ length: W * h }, (_, k) => {
        const y = Math.floor(k / W);
        return y < 1 || y >= h - 1 ? 0 : of((k % W) / W, y / (h - 1));
      }),
    rows = [made(STRAND_H, (u, t) => strand(u, t * SPREAD)), made(FOAM_H, froth)],
    texture = paintedTexture(W, H, (x, y, out) => {
      const foam = y >= STRANDS_H,
        rest = foam ? y - STRANDS_H : y,
        h = foam ? FOAM_H : STRAND_H,
        a = rows[foam ? 1 : 0][(rest % h) * W + x];
      out[0] = 200 + 24 * a;
      out[1] = 226 + 9 * a;
      out[2] = 230 + 4 * a;
      out[3] = ((foam ? 255 : 222) * a * (Math.floor(rest / h) + 1)) / (foam ? BANDS : STRANDS);
    });
  if (texture) texture.source.addressMode = 'repeat';
  return texture;
}

/** A piece of a strip: its corners in world px, how far along the water it lies, how it shows. */
export interface FallPiece {
  corners: Float32Array;
  from: number;
  to: number;
  foam: boolean;
  /** 0 to 1 */
  strength: number;
  /** of falling water: how far across the strands, in widths of the stream, each end reads, and how
   * wide the piece is */
  over: number;
  overTo: number;
  wide: number;
}
/** Paces of the two strips, tiles a second, falling and as foam, and how strong each is. */
const PACES = [
  { falls: 1.15, foam: 0.15, share: 1, shift: 0 },
  { falls: 0.8, foam: 0.06, share: 0.65, shift: 0.43 },
] as const;

export class FallMesh extends QuadMesh {
  constructor(parent: Container) {
    super(parent, fallTexture());
  }
  /** The water over the strips `pieces` of a fall at `clock`; `phase` sets it apart from the next. */
  run(pieces: readonly FallPiece[], clock: number, phase: number) {
    for (const [n, pace] of PACES.entries())
      for (const p of pieces) {
        const gone = clock * (p.foam ? pace.foam : pace.falls),
          at = pace.shift + phase - ((gone / LONG) % 1),
          from = at + p.from / LONG,
          to = at + p.to / LONG;
        if (p.foam) {
          const band = Math.min(BANDS, Math.round(p.strength * pace.share * BANDS));
          if (band < 1) continue;
          const v = (STRANDS_H + (band - 1) * FOAM_H) / H;
          this.quad(p.corners, from, to, v, v + FOAM_H / H);
        } else {
          const band = Math.min(STRANDS, Math.round(p.strength * (n ? 0.72 : 1) * STRANDS));
          if (band < 1) continue;
          const px = STRAND_H / SPREAD,
            v = ((band - 1) * STRAND_H + p.over * px) / H;
          this.quad(p.corners, from, to, v, v + (p.wide * px) / H, ((p.overTo - p.over) * px) / H);
        }
      }
  }
}
