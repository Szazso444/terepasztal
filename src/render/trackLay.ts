import { tileToWorld, type Vec2 } from '../engine/iso';
import type { FrameInfo } from '../engine/atlas';

/*
 * A line's own track laid over a bed that climbs and turns, in a picture that is painted once: the
 * frames of its tiles (`pieceFrame`), cut along the line into slips so thin that each may be lifted
 * as a whole to where the bed is.
 */

/** The picture of one tile of track: its frame's place in the image it lies in, and the tile. */
export interface TrackTile {
  frame: string;
  x: number;
  y: number;
  image: CanvasImageSource;
  /** texels */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** its size and its anchor, world px */
  w: number;
  h: number;
  ax: number;
  ay: number;
}

/** Tile (x, y) as `info` shows it. */
export function trackTile(frame: string, x: number, y: number, info: FrameInfo): TrackTile {
  const { frame: at } = info.texture;
  return {
    frame,
    x,
    y,
    image: info.image,
    sx: at.x,
    sy: at.y,
    sw: at.width,
    sh: at.height,
    w: info.w,
    h: info.h,
    ax: info.anchorX * info.w,
    ay: info.anchorY * info.h,
  };
}

/** How long a slip is, tiles, and how much further it is drawn, so that no seam shows. */
const SLIP = 1 / 16,
  LAP = 0.012;

/**
 * Lay `tiles` from `from` to `to` along the line, `half` tiles to either side of it, on canvas `c`
 * whose origin is the place `origin` at sea level: `place` is the point `v` tiles beside the line at
 * `s` along it, and `bed` how high the line lies there, world px.
 */
export function layTrack(
  c: CanvasRenderingContext2D,
  tiles: readonly TrackTile[],
  from: number,
  to: number,
  half: number,
  origin: Vec2,
  place: (s: number, v: number) => Vec2,
  bed: (s: number) => number,
) {
  const n = Math.max(1, Math.round((to - from) / SLIP)),
    o = tileToWorld(origin.x, origin.y);
  for (let i = 0; i < n; i++) {
    const a = from + ((to - from) * i) / n - (i ? LAP : 0),
      b = from + ((to - from) * (i + 1)) / n + (i < n - 1 ? LAP : 0),
      z = bed((a + b) / 2);
    c.save();
    c.beginPath();
    for (const [k, [s, v]] of [
      [a, -half],
      [b, -half],
      [b, half],
      [a, half],
    ].entries()) {
      const p = place(s, v),
        q = tileToWorld(p.x, p.y);
      if (k) c.lineTo(q.x - o.x, q.y - o.y - z);
      else c.moveTo(q.x - o.x, q.y - o.y - z);
    }
    c.closePath();
    c.clip();
    for (const t of tiles) {
      const p = tileToWorld(t.x, t.y);
      c.drawImage(
        t.image,
        t.sx,
        t.sy,
        t.sw,
        t.sh,
        p.x - o.x - t.ax,
        p.y - o.y - t.ay - z,
        t.w,
        t.h,
      );
    }
    c.restore();
  }
}
