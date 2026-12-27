/**
 * The ground of high stony country between its banks (bank.ts lights those, verdure.ts grows on them).
 * Its steps go up close behind each other, so each tells its level by a little light on the grass of
 * its edge, whose strength wanders and is not the same on two steps.
 */
import { surfaceNoise } from '../terrainMaterials';

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** The most and the least the edge of a step is lighter than its grass, and the middle of its face darker. */
const EDGE = [0.14, 0.36],
  FACE = [0.1, 0.24];
/**
 * The light of a step at world point (wx, wy), `up` of the way up its face (`withinStep`) to level `top`:
 * what the grass is multiplied by. A soft shade fills the lower face and turns to light toward the edge,
 * with no line in it.
 */
export function stepLight(up: number, top: number, wx: number, wy: number) {
  if (up <= 0) return 1;
  const wander = unit(
      (surfaceNoise(wx * 0.55 + top * 5.3, wy * 0.55 - top * 3.7, 641) - 0.3) / 0.4,
    ),
    of = ([least, most]: readonly number[]) => least + (most - least) * wander,
    ragged = up + 0.22 * (surfaceNoise(wx * 5, wy * 5, 643) - 0.5);
  return (
    1 +
    of(EDGE) * unit((ragged - 0.5) / 0.32) -
    of(FACE) * unit(up / 0.22) * (1 - unit((ragged - 0.3) / 0.35))
  );
}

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
