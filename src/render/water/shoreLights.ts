import { Terrain } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import type { ShoreLight } from './parts';

/**
 * The lit windows whose light falls on water: where they are in a building's picture, and which
 * buildings stand near enough before the water, seen from the camera, to be mirrored in it.
 */
/** A group of lit windows over each other, in shares of the picture: its middle, and its foot. */
export interface WindowSpot {
  u: number;
  v: number;
  /** the lowest texel of the picture under it: where what it stands on ends */
  foot: number;
}
/** World pixels below a building's foot in which water has to begin, and the step looked at. */
const BEFORE = 72,
  STEP = 12;
/** World pixels between two windows whose lights run together. */
const TWINS = 7;

/**
 * The groups of lit windows of a picture `w` texels wide and `h` high: per column how many lit
 * texels it has, the sum of their rows, and the row of its lowest texel. Columns less than a
 * fiftieth of the picture apart are one group.
 */
export function windowSpots(
  lit: ArrayLike<number>,
  rows: ArrayLike<number>,
  foot: ArrayLike<number>,
  w: number,
  h: number,
): WindowSpot[] {
  const out: WindowSpot[] = [],
    gap = Math.max(1, Math.round(w / 50));
  let from = -1,
    last = -1,
    n = 0,
    sum = 0;
  const close = () => {
    if (from < 0) return;
    const mid = (from + last) / 2;
    out.push({ u: (mid + 0.5) / w, v: sum / n / h, foot: (foot[Math.round(mid)] + 1) / h });
    from = -1;
    n = sum = 0;
  };
  for (let x = 0; x < w; x++) {
    if (!lit[x]) continue;
    if (from >= 0 && x - last > gap) close();
    if (from < 0) from = x;
    last = x;
    n += lit[x];
    sum += rows[x];
  }
  close();
  return out;
}

/** A building's picture where it stands: its left and top edge and its size, in world pixels. */
export interface LitPicture {
  left: number;
  top: number;
  width: number;
  height: number;
  /** screen offset of the ground it stands on */
  ground: number;
}

/** Adds the windows of a building whose light reaches water before it to `out`. */
export function lightWater(
  map: Pick<LandscapeMap, 'w' | 'h' | 'terrain'>,
  elevation: (x: number, y: number) => number,
  at: LitPicture,
  spots: readonly WindowSpot[],
  out: ShoreLight[],
) {
  const first = out.length;
  for (const s of spots) {
    const x = at.left + s.u * at.width,
      foot = at.top + s.foot * at.height,
      flat = foot - at.ground;
    for (let d = 0; d <= BEFORE; d += STEP) {
      const tx = Math.round(x / 64 + (flat + d) / 32),
        ty = Math.round((flat + d) / 32 - x / 64);
      if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) break;
      if (map.terrain[ty * map.w + tx] !== Terrain.Water) continue;
      // two windows this near each other make one light on the water
      const twin = out.find((l, k) => k >= first && Math.abs(l.x - x) < TWINS);
      if (twin) {
        twin.bright = Math.min(1, twin.bright + 0.15);
        break;
      }
      // the mirror is the water's own level, which can lie lower than the building's foot
      const lower = Math.max(0, elevation(tx, ty) - at.ground);
      out.push({
        x,
        y: foot + lower,
        up: foot + lower - (at.top + s.v * at.height),
        bright: 0.65 - (0.35 * d) / BEFORE,
      });
      break;
    }
  }
}
