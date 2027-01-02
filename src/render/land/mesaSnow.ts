/**
 * The little snow of the red country, laid in its ground in winter: thin and broken, in the shade at
 * the foot of the walls that turn from the light, along the rims of the terraces and in the hollows of
 * their tops. The open floor has next to none. It melts away at its edges, without a line.
 */
import { hollowAt } from '../mesaRock';
import { surfaceNoise } from '../terrainMaterials';
import type { LandscapeMap } from '../landscapeModel';
import { reliefHeight, type TerrainRelief } from '../terrainRelief';

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** How far from a wall it lies, on the shaded side and on the lit one, and from a rim, tiles. */
const SHADED = 1.5,
  LIT = 0.8,
  RIM = 0.55,
  FAN = [-0.7, -0.35, 0, 0.35, 0.7],
  /** the steps a wall or a rim is looked for in */
  STEP = 0.12;

/** How far from map point (x, y) toward (dx, dy) the land rises (falls) by most of a level; `far` where it does not. */
function reach(
  map: LandscapeMap,
  relief: TerrainRelief,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  far: number,
  up: boolean,
) {
  const by = relief.style.step * 0.6;
  let was = 0;
  for (let d = STEP; d < far; d += STEP) {
    const h = (reliefHeight(map, relief, x + dx * d, y + dy * d) - z) * (up ? 1 : -1);
    // between two steps, so that its edge is no stair
    if (h > by) return d - (STEP * (h - by)) / (h - Math.min(was, by));
    was = h;
  }
  return far;
}

/**
 * How thick it lies at map point (x, y), 0 to 1. `z` is the height of the ground there and `form` its
 * form, -1 in a hollow to 1 on a rise (ground.ts).
 */
export function mesaSnow(
  map: LandscapeMap,
  relief: TerrainRelief,
  x: number,
  y: number,
  z: number,
  form: number,
  /** how deep in the shadow of a wall it lies, 0 to 1 */
  shade = 0,
) {
  const { w, h } = map,
    t = relief.tiles;
  if (!t) return 0;
  const i = Math.max(1, Math.min(w - 2, Math.round(x))),
    j = Math.max(1, Math.min(h - 2, Math.round(y))),
    k = j * w + i,
    wx = x + map.originX,
    wy = y + map.originY,
    // the rim wanders off the line between two tiles: what counts is the level the ground here has
    own = Math.round(z / relief.style.step);
  // none on the rock between two levels
  const steep = Math.abs(z / relief.style.step - own);
  if (steep > 0.3) return 0;
  // on the open floor a trace, on a table a little more, both in the hollows
  let lies = own > 0 ? 0.04 + 0.22 * hollowAt(wx, wy) - 0.12 * form : 0;
  if ([-w, 0, w].some((r) => t[k + r - 1] > own || (i > 1 && t[k + r - 2] > own))) {
    // looked for along a fan, so that the shade has no edge where the wall ends
    let sum = 0;
    for (const side of FAN) {
      const d = reach(map, relief, x, y, z, -1, side, SHADED, true);
      if (d < SHADED) sum += 0.95 - (0.9 * d) / SHADED;
    }
    lies = Math.max(lies, sum / FAN.length);
  }
  if (t[k - w] > own || t[k - w + 1] > own) {
    const d = reach(map, relief, x, y, z, 0, -1, LIT, true);
    lies = Math.max(lies, d < LIT ? 0.42 - (0.3 * d) / LIT : 0);
  }
  if (own > 0 && (t[k + 1] < own || t[k + w] < own || t[k + w + 1] < own)) {
    const d = Math.min(
      reach(map, relief, x, y, z, 1, 0, RIM, false),
      reach(map, relief, x, y, z, 0, 1, RIM, false),
    );
    // clear of the lit edge itself
    if (d < RIM) lies = Math.max(lies, 0.5 * unit((d - 0.06) / 0.14) * (1 - (0.6 * d) / RIM));
  }
  // where no sun comes it stays
  lies = Math.max(lies, 0.8 * shade);
  if (lies <= 0) return 0;
  // blown out long across the picture, bent, so that no lattice shows
  const bend = (surfaceNoise(wx * 0.9 + 3.1, wy * 0.9, 3427) - 0.5) * 1.1,
    a = (wx - wy) * 0.7 + bend,
    b = (wx + wy) * 0.7 - bend * 0.6,
    n =
      surfaceNoise(a * 0.6, b * 0.75, 3421) * 0.44 +
      surfaceNoise(a * 1.9 + 5, b * 2.3, 3423) * 0.36 +
      surfaceNoise(a * 6, b * 7, 3425) * 0.2;
  return 0.9 * unit((lies - 0.02 - (n - 0.22) * 1.05) / 0.2);
}
