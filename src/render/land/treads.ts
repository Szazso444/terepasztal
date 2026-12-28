/**
 * The ground of high stony country between its banks (bank.ts lights those, verdure.ts grows on them).
 * Its steps go up close behind each other, so each tells its level by one thing that runs along all of
 * it: the grass at its edge is lit and fades inward over a third of a tile, and right under the edge a
 * soft shade begins. How strong they are wanders and is not the same on two steps.
 */
import { surfaceNoise } from '../terrainMaterials';

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** The least and the most the edge of a step is lighter than its grass, and its face darker. */
const EDGE = [0.25, 0.4],
  FACE = [0.22, 0.32];
/** How far in from the edge the light goes, tiles, and where it is looked for. */
const INWARD = 0.36,
  AHEAD = [0.05, 0.13, 0.21, 0.29];
/**
 * How much a point of a tread lies at its edge toward the camera, 1 to 0 a third of a tile in: `height`
 * is the surface in levels, `here` of them at the point.
 */
export function edgeAt(
  height: (x: number, y: number) => number,
  x: number,
  y: number,
  here: number,
) {
  let most = 0;
  for (const d of AHEAD) {
    const drop = here - Math.min(height(x + d, y), height(x, y + d));
    most = Math.max(most, unit(drop / 0.3) * (1 - (d - AHEAD[0]) / INWARD));
  }
  return most;
}
/**
 * The light of a step at world point (wx, wy), what its grass is multiplied by: `up` of the way up the
 * face (`withinStep`) to level `top`, or at the `edge` of the tread there (`edgeAt`).
 */
export function stepLight(
  up: number,
  edge: number,
  top: number,
  wx: number,
  wy: number,
  /** levels it goes up: a tall face has room enough and is less dark */
  rise = 1,
) {
  const wander = unit(
      (surfaceNoise(wx * 0.55 + top * 5.3, wy * 0.55 - top * 3.7, 641) - 0.3) / 0.4,
    ),
    of = ([least, most]: readonly number[]) => least + (most - least) * wander;
  if (up <= 0) return 1 + of(EDGE) * edge;
  // the edge between them is a little ragged, as grass is
  const ragged = up + 0.16 * (surfaceNoise(wx * 7, wy * 7, 643) - 0.5),
    lit = unit((ragged - 0.68) / 0.16);
  return (
    1 +
    of(EDGE) * lit -
    of(FACE) * (rise > 1 ? 0.75 : 1) * (1 - lit) * (0.35 + 0.65 * unit(up / 0.4))
  );
}

/** The levels between the two treads last asked for (`withinStep`). */
export const between = { rise: 0 };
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
  between.rise = high - low;
  return low < 0 || high > 98 || high <= low ? 0 : (level - low) / (high - low);
}
