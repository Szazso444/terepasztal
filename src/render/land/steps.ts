/**
 * The light of a step on stony ground, where many of them go up close together. A light lip runs along
 * its whole length and carries the level; under it the face is darker, in the grass's own hue, now a
 * hairline and now nearly the whole face, and here and there a slope of grass takes its place, where a
 * stone or a shrub marks the edge (crags.ts, bankPlants.ts). It is light only, and it is quiet: strong
 * stripes one behind the other would be all one sees of a hill.
 */
import { surfaceNoise } from '../terrainMaterials';

/** How much lighter a tread is than its turf, its lip more, and how much darker a full face. */
export const TREAD = 0.08,
  LIP = 0.27,
  FACE = 0.29;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** What a point of a step is: shares of its face and its lip, and of bare soil or stone in the face. */
export interface StepPoint {
  face: number;
  lip: number;
  bare: number;
  /** what is bare is stone */
  stone: boolean;
}
export const noStep = (): StepPoint => ({ face: 0, lip: 0, bare: 0, stone: false });

/**
 * How much a slope of grass takes the place of the dark face at a point of the world, 0 to 1: a tile or
 * so long, and on each step at another place, so that no level is lost across a whole hillside.
 */
export const stepGap = (wx: number, wy: number) =>
  unit((surfaceNoise(wx * 1.3 + 41, wy * 1.3 - 13, 637) - 0.66) / 0.09);

/**
 * How far up the face between two treads the surface at (x, y) is, `level` levels high: 0 on a tread,
 * near 1 at the lip. It goes by the levels of the four tiles about, so the same share runs along a step.
 */
export function withinStep(
  tiles: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  level: number,
) {
  const i = Math.max(0, Math.min(w - 2, Math.floor(x))),
    j = Math.max(0, Math.min(h - 2, Math.floor(y))),
    k = j * w + i;
  let low = -1,
    high = 99;
  for (let q = 0; q < 4; q++) {
    const t = tiles[k + (q & 1) + (q & 2 ? w : 0)];
    if (t <= level + 0.02) low = Math.max(low, t);
    if (t >= level - 0.02) high = Math.min(high, t);
  }
  return low < 0 || high > 98 || high <= low ? 0 : (level - low) / (high - low);
}

/** Reads the step at map point (x, y), `level` levels and `z` world px high, (wx, wy) in the world. */
export function stepAt(
  tiles: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  level: number,
  z: number,
  wx: number,
  wy: number,
  fray: number,
  out: StepPoint,
) {
  // its height and depth change broadly along the step
  const along = unit((surfaceNoise(wx * 0.42 + 17, wy * 0.42, 623) - 0.28) / 0.42),
    gap = stepGap(wx, wy),
    // the turf hangs over it in blades: a crisp edge, by the picture's own upright
    X = (wx - wy) * 32,
    blade =
      surfaceNoise(X * 0.62, z * 0.09, 627) -
      0.5 +
      0.6 * (surfaceNoise(X * 1.5, z * 0.2, 629) - 0.5),
    till = 0.26 + 0.4 * along + 0.06 * fray + (0.16 + 0.26 * along) * blade,
    deep = (0.72 + 0.34 * along) * (1 - 0.7 * gap);
  let up = 0,
    all = 0;
  out.face = out.lip = out.bare = 0;
  // read from the groups of tiles about, as each knows other levels: so nothing jumps between two
  for (let q = 0; q < 4; q++) {
    const own = withinStep(
      tiles,
      w,
      h,
      x + (q & 1 ? 0.24 : -0.24),
      y + (q & 2 ? 0.24 : -0.24),
      level,
    );
    if (own <= 0) continue;
    up += own;
    all++;
    out.face += 0.25 * deep * unit(own / 0.08) * (1 - unit((own - till) / 0.08));
    out.lip += 0.25 * unit((own - Math.max(till, 0.5)) / 0.07);
  }
  out.face = Math.min(1, out.face * 1.25);
  out.lip = Math.min(1, out.lip * 1.3);
  if (!all || along < 0.4) return;
  // soil in a few short stretches under the lip, and single stones set in a full face
  up /= all;
  const slip = unit((surfaceNoise(X / 40, (wx + wy) * 0.9, 631) - 0.78) / 0.05),
    within = unit((up - 0.14) / 0.1) * (1 - unit((up - till + 0.1) / 0.08)) * (1 - gap),
    grain = surfaceNoise(X * 0.34, z * 0.42 + (wx + wy) * 5, 633);
  out.stone = grain > 0.72;
  out.bare = within * (out.stone ? unit((grain - 0.72) / 0.03) * 0.9 : slip * 0.38);
}

/** What the light of the step leaves of the turf's colour at a point, `seen` of it, looking `way` to the sun. */
export const stepTone = (p: StepPoint, seen: number, way: number) =>
  1 + TREAD * (1 - p.face * seen) + LIP * p.lip * seen - FACE * p.face * seen * (1 - 0.18 * way);
