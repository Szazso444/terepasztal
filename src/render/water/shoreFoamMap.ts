import { Terrain } from '../../world/tiles';
import { isTree } from '../assetScale';
import type { LandscapeMap } from '../landscapeModel';
import type { StandsInWater } from './parts';
import { shoreOf } from './shore';

/**
 * What the foam at the rocks, the mouths of the rivers and the mirror image of the trees need to
 * know of the map (shoreFoam.ts): two pictures of bytes over the whole map, laid out as the
 * field's are (field.ts).
 *
 * rocks, ROCKS_RES texels a tile:
 *   r how near the nearest foot of a rock is: 1 at it, 0 from REACH tiles on,
 *   g the crowns of the trees behind, as they stand mirrored in the water,
 * mouths, MOUTH_RES texels a tile:
 *   r how much of a river's water is here, 0 to 1,
 *   g how far out from the mouth, as a share of PLUME tiles,
 *   b the way to it from there, against the river's course: 0.5 on it, 0 and 1 a FAN to its sides.
 */
export const ROCKS_RES = 8;
export const MOUTH_RES = 4;
/** Tiles from a rock its foam can reach. */
export const REACH = 1;
/** Tiles a river's water goes on out into the sea. */
export const PLUME = 5.5;
/** How wide it opens to either side of the river's course, in radians. */
export const FAN = 0.95;
/** A tree's crown in its mirror image: how far below its foot its middle is, and its half sizes, world px. */
const CROWN = { down: 19, across: 12, tall: 15 };

export interface RockMap {
  width: number;
  height: number;
  pixels: Uint8Array;
}

export function blankRocks(map: { w: number; h: number }): RockMap {
  const width = map.w * ROCKS_RES,
    height = map.h * ROCKS_RES;
  return { width, height, pixels: new Uint8Array(width * height * 2) };
}

/** A box of texels, both ends in it. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** The whole picture. */
const whole = (m: RockMap): Box => ({ x0: 0, y0: 0, x1: m.width - 1, y1: m.height - 1 });
/** The texels a rock at (x, y) can have changed. */
export function boxOf(m: RockMap, x: number, y: number): Box {
  const r = (REACH + 1) * ROCKS_RES,
    cx = Math.round((x + 0.5) * ROCKS_RES),
    cy = Math.round((y + 0.5) * ROCKS_RES);
  return {
    x0: Math.max(0, cx - r),
    y0: Math.max(0, cy - r),
    x1: Math.min(m.width - 1, cx + r),
    y1: Math.min(m.height - 1, cy + r),
  };
}
function clear(m: RockMap, b: Box, channel: number) {
  for (let y = b.y0; y <= b.y1; y++)
    for (let x = b.x0; x <= b.x1; x++) m.pixels[(y * m.width + x) * 2 + channel] = 0;
}

/** Lays the rocks of `standing` into `to`, over nothing but themselves; only within `box`. */
export function layRocks(to: RockMap, standing: readonly StandsInWater[], box = whole(to)) {
  const { width, pixels } = to,
    R = ROCKS_RES;
  clear(to, box, 0);
  const reach = REACH * R;
  for (const s of standing) {
    if (!s.foot) continue;
    const cx = (s.x + 0.5) * R - 0.5,
      cy = (s.y + 0.5) * R - 0.5;
    let span = 0;
    for (const v of s.foot) span = Math.max(span, Math.abs(v));
    const r = Math.ceil(reach + span * R);
    for (let y = Math.max(box.y0, Math.floor(cy - r)); y <= Math.min(box.y1, cy + r); y++)
      for (let x = Math.max(box.x0, Math.floor(cx - r)); x <= Math.min(box.x1, cx + r); x++) {
        let d = 1e9;
        for (let n = 0; n < s.foot.length; n += 2) {
          const dx = cx + s.foot[n] * R - x,
            dy = cy + s.foot[n + 1] * R - y;
          d = Math.min(d, dx * dx + dy * dy);
        }
        const near = Math.round((1 - Math.sqrt(d) / reach) * 255),
          o = (y * width + x) * 2;
        if (near > pixels[o]) pixels[o] = near;
      }
  }
}

/** A tree as the map has it: its tile and where on it. */
type Props = ReadonlyMap<number, readonly { kind: string; ox: number; oy: number }[]>;

/** Lays the mirror images of the trees that stand behind water, seen from the camera. */
export function layTrees(to: RockMap, map: LandscapeMap, props: Props, box = whole(to)) {
  const { width, pixels } = to,
    R = ROCKS_RES,
    { w, h, terrain } = map,
    shore = shoreOf(map);
  clear(to, box, 1);
  const wet = (x: number, y: number) => x < w && y < h && terrain[y * w + x] === Terrain.Water;
  for (const [i, list] of props) {
    const tx = i % w,
      ty = Math.floor(i / w);
    if ((tx + 3) * R < box.x0 || (ty + 3) * R < box.y0) continue;
    if ((tx - 1) * R > box.x1 || (ty - 1) * R > box.y1) continue;
    if (!wet(tx + 1, ty) && !wet(tx, ty + 1) && !wet(tx + 1, ty + 1)) continue;
    for (const p of list) {
      if (!isTree(p.kind)) continue;
      const bx = tx + p.ox,
        by = ty + p.oy;
      // only a tree right at the water stands in it for the eye
      if (shore.line(bx + 0.3, by + 0.3) < -0.12) continue;
      for (let y = Math.floor((by - 0.1) * R); y <= (by + 1.9) * R; y++)
        for (let x = Math.floor((bx - 0.1) * R); x <= (bx + 1.9) * R; x++) {
          const gx = x + R / 2,
            gy = y + R / 2;
          if (gx < box.x0 || gy < box.y0 || gx > box.x1 || gy > box.y1) continue;
          const dx = x / R - bx,
            dy = y / R - by,
            across = ((dx - dy) * 32) / CROWN.across,
            down = ((dx + dy) * 16 - CROWN.down) / CROWN.tall,
            // a round crown with a soft rim, and the trunk up to the foot
            crown = 1.7 * (1.12 - Math.hypot(across, down)),
            trunk = down < 0 ? 0.8 * (1 - Math.abs(across) * 3) : 0,
            v = Math.round(255 * Math.max(0, Math.min(1, Math.max(crown, trunk)))),
            o = (gy * width + gx) * 2 + 1;
          if (v > pixels[o]) pixels[o] = v;
        }
    }
  }
}

export interface MouthMap {
  width: number;
  height: number;
  pixels: Uint8Array;
  /** whether there is any mouth */
  any: boolean;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** A mouth: where the river's water seems to come from, and the way it goes, a unit vector. */
interface Mouth {
  x: number;
  y: number;
  ux: number;
  uy: number;
  sea: boolean;
}
/** The mouths of the rivers: tiles of a river beside still water that touch are one. */
function findMouths(map: LandscapeMap): Mouth[] {
  const { w, h, terrain, flowDir } = map,
    { body } = shoreOf(map),
    out: Mouth[] = [];
  if (!flowDir) return out;
  const lies = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h,
    river = (x: number, y: number) =>
      lies(x, y) && terrain[y * w + x] === Terrain.Water && flowDir[y * w + x] !== 0,
    still = (x: number, y: number) => (lies(x, y) ? body[y * w + x] : 0),
    sides = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ] as const,
    opens = (x: number, y: number) =>
      river(x, y) && sides.some(([a, b]) => still(x + a, y + b) !== 0),
    done = new Set<number>();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!opens(x, y) || done.has(y * w + x)) continue;
      const group = [[x, y]];
      done.add(y * w + x);
      let sx = 0,
        sy = 0,
        wx = 0,
        wy = 0,
        sea = false;
      for (let k = 0; k < group.length; k++) {
        const [cx, cy] = group[k];
        sx += cx;
        sy += cy;
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++) {
            const u = cx + a,
              v = cy + b;
            if (opens(u, v) && !done.has(v * w + u)) {
              done.add(v * w + u);
              group.push([u, v]);
            }
            if (still(u, v)) {
              wx += a;
              wy += b;
              sea ||= still(u, v) === 2;
            }
          }
      }
      sx /= group.length;
      sy /= group.length;
      // the course: from the river behind the mouth, and toward the open water before it
      let bx = 0,
        by = 0,
        n = 0;
      for (let v = Math.round(sy) - 3; v <= sy + 3; v++)
        for (let u = Math.round(sx) - 3; u <= sx + 3; u++)
          if (river(u, v) && !opens(u, v)) {
            bx += u;
            by += v;
            n++;
          }
      const unit = (a: number, b: number) => {
          const l = Math.hypot(a, b);
          return l > 1e-6 ? [a / l, b / l] : [0, 0];
        },
        [ox, oy] = unit(wx, wy),
        [cx, cy] = n ? unit(sx - bx / n, sy - by / n) : [ox, oy],
        [ux, uy] = unit(ox * 1.2 + cx, oy * 1.2 + cy);
      if (!ux && !uy) continue;
      out.push({ x: sx - ux * 0.5, y: sy - uy * 0.5, ux, uy, sea });
    }
  return out;
}

/** The fans of river water before every mouth. */
export function mouthsOf(map: LandscapeMap): MouthMap {
  const R = MOUTH_RES,
    width = map.w * R,
    height = map.h * R,
    pixels = new Uint8Array(width * height * 4),
    shore = shoreOf(map),
    mouths = findMouths(map);
  for (let i = 2; i < pixels.length; i += 4) pixels[i] = 128;
  for (const m of mouths) {
    // the sea takes a river's water far out, a lake less
    const reach = m.sea ? PLUME : PLUME * 0.6,
      r = Math.ceil(reach * R),
      cx = (m.x + 0.5) * R,
      cy = (m.y + 0.5) * R;
    for (let gy = Math.max(0, Math.floor(cy - r)); gy < Math.min(height, cy + r); gy++)
      for (let gx = Math.max(0, Math.floor(cx - r)); gx < Math.min(width, cx + r); gx++) {
        const dx = (gx + 0.5) / R - 0.5 - m.x,
          dy = (gy + 0.5) / R - 0.5 - m.y,
          d = Math.hypot(dx, dy);
        if (d >= reach) continue;
        // right at the mouth the way has no meaning yet
        const angle =
            Math.atan2(dy * m.ux - dx * m.uy, dx * m.ux + dy * m.uy) * Math.min(1, d / 0.9),
          side = angle / FAN;
        if (Math.abs(side) >= 1) continue;
        let v =
          smooth((1 - Math.abs(side)) / 0.8) * smooth((1 - d / reach) / 0.85) * smooth(d / 0.5);
        // land in the way keeps it off
        for (let t = 0.9; t < d && v > 0; t += 0.25) {
          const x = m.x + (dx * t) / d,
            y = m.y + (dy * t) / d;
          v = Math.min(v, smooth((shore.line(x, y) + 0.25) / 0.5));
        }
        const o = (gy * width + gx) * 4,
          byte = Math.round(255 * v);
        if (byte <= pixels[o]) continue;
        pixels[o] = byte;
        pixels[o + 1] = Math.round((d / PLUME) * 255);
        pixels[o + 2] = Math.round((0.5 + side / 2) * 255);
        pixels[o + 3] = 255;
      }
  }
  return { width, height, pixels, any: mouths.length > 0 };
}
