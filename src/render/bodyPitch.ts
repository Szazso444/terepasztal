import { HALF_H, HALF_W } from '../engine/iso';
import { UP_TILE_PX } from '../sim/body';

/**
 * A vehicle on a grade. Its picture shows it level; climbing, the body turns about its own cross
 * axis: forward rises, up leans back, and its width stays exactly as it was. No flat shear of the
 * picture can do that (it has two axes to give away and the body has three: whichever two it gets
 * right, the third comes out leaning or squashed), so each point of the picture is put back on the
 * body it is of, a box as long, wide and tall as the vehicle, and moved as that point moves.
 */
export interface Bend {
  /** the body's length along the rail and width across it, tiles; its height, tiles of height */
  length: number;
  width: number;
  height: number;
  /** its heading in tile space */
  cos: number;
  sin: number;
  /** tiles of height it gains per tile forward */
  grade: number;
  /** a turn of the picture about its anchor, radians, before anything else */
  turn: number;
}

/** Below this grade a body is drawn level: less than a third of a pixel over a long one. */
export const LEVEL_GRADE = 0.004;
/** How fast a sight line gains height as it runs a tile forward along both tile axes. */
const SIGHT_UP = (2 * HALF_H) / UP_TILE_PX;
/** A side seen this nearly edge-on shows nothing of itself. */
const EDGE_ON = 0.2;

/**
 * Where the point of a body seen at picture point (px, py), px from its ground anchor, is drawn
 * once the body is pitched. The point is where the sight line through it leaves the box: on its
 * roof, its near side or its near end, or on the ground beside it.
 */
export function bendPoint(px: number, py: number, b: Bend, out: number[]) {
  if (b.turn) {
    const c = Math.cos(b.turn),
      s = Math.sin(b.turn),
      x = px * c - py * s;
    py = px * s + py * c;
    px = x;
  }
  // the ground point of the sight line, in tiles, then along and across the body
  const u = px / (2 * HALF_W) + py / (2 * HALF_H),
    v = py / (2 * HALF_H) - px / (2 * HALF_W),
    f = u * b.cos + v * b.sin,
    w = v * b.cos - u * b.sin,
    // how fast it runs along and across the body as it comes toward the eye
    df = b.cos + b.sin,
    dw = b.cos - b.sin;
  let s = b.height / SIGHT_UP;
  if (Math.abs(df) > EDGE_ON) s = Math.min(s, ((Math.sign(df) * b.length) / 2 - f) / df);
  if (Math.abs(dw) > EDGE_ON) s = Math.min(s, ((Math.sign(dw) * b.width) / 2 - w) / dw);
  if (s < 0) s = 0;
  const along = f + s * df,
    up = s * SIGHT_UP;
  out[0] = px - b.grade * up * HALF_W * (b.cos - b.sin);
  out[1] = py - b.grade * (along * UP_TILE_PX + up * HALF_H * (b.cos + b.sin));
}

/**
 * The height of the body a level picture shows, tiles of height: from the picture's top edge,
 * `above` px over the ground anchor, less what the far corner of a body this long and wide
 * already stands up the screen.
 */
export function heightOf(above: number, length: number, width: number, cos: number, sin: number) {
  const back = HALF_H * ((length / 2) * Math.abs(cos + sin) + (width / 2) * Math.abs(cos - sin));
  return Math.max(0.15, Math.min(0.8, (above - back) / UP_TILE_PX));
}
