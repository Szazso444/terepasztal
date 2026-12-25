/**
 * The colour and the light of a face of grey rock (its form is greyCliff.ts): a few broad planes, a
 * pale top edge, a sunny side and one clearly darker, deep cracks, turf that hangs over its upper
 * edge and a dark line where it stands on the ground.
 */
import type { LandscapeMap } from './landscapeModel';
import { CRACK, TONE, crag, greySheet } from './greyCliff';
import { stoniness, type TerrainRelief } from './terrainRelief';
import { surfaceNoise } from './terrainMaterials';

type RGB = readonly [number, number, number];
/** The rock in its cracks, on its dark side, between, in the sun, and along a lit edge. */
const RAMP: readonly RGB[] = [
  [70, 65, 72],
  [108, 104, 112],
  [152, 144, 138],
  [188, 177, 158],
  [218, 207, 185],
];
/** Where the surface is read for its slope, for a wall beside the point, and for one a little off. */
const SLOPE = 0.028,
  BESIDE = 0.055,
  NEAR = 0.13;
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** What a point is to the faces of rock about it. */
export interface GreyFace {
  /** how much of it is rock, 0 to 1, in `color` */
  cover: number;
  color: number[];
  /** how much the ground before a face darkens where it stands on it, 0 to 1 */
  contact: number;
  /** how much it is the ground along a face's upper edge, 0 to 1 */
  brow: number;
  /** how much of the land here breaks in faces at all, 0 to 1 */
  share: number;
}
export const greyFace = (): GreyFace => ({
  cover: 0,
  color: [0, 0, 0],
  contact: 0,
  brow: 0,
  share: 0,
});

/** The share of rock faces at map point (x, y); 0 where no step of rock is near. */
export function greyShare(map: LandscapeMap, relief: TerrainRelief, x: number, y: number) {
  const { stony } = relief,
    i = Math.floor(x),
    j = Math.floor(y);
  if (!stony || i < 0 || j < 0 || i + 1 >= map.w || j + 1 >= map.h) return 0;
  const s = stoniness(stony, j * map.w + i, map.w, x - i, y - j);
  return s > 0 ? crag(x + map.originX, y + map.originY, s) : 0;
}

/**
 * Reads the face at map point (x, y), whose surface lies at `z`; `height` is the surface. `grain` is
 * the light and dark of the painted rock there, about 0, in colour steps.
 */
export function readFace(
  map: LandscapeMap,
  relief: TerrainRelief,
  height: (x: number, y: number) => number,
  x: number,
  y: number,
  z: number,
  grain: readonly number[],
  out: GreyFace,
) {
  out.cover = out.contact = out.brow = 0;
  if (out.share <= 0) return;
  const { step } = relief.style,
    wx = x + map.originX,
    wy = y + map.originY,
    gx = (height(x + SLOPE, y) - height(x - SLOPE, y)) / (2 * SLOPE * step),
    gy = (height(x, y + SLOPE) - height(x, y - SLOPE)) / (2 * SLOPE * step),
    steep = Math.hypot(gx, gy),
    wall = unit((steep - 2.6) / 1.2) * unit((out.share - 0.25) / 0.4);
  if (wall < 1) {
    // a face right behind the point: the ground there lies in its contact; one before it: its brow
    const back =
        Math.max(height(x - BESIDE, y), height(x, y - BESIDE), height(x - 0.04, y - 0.04)) - z,
      front = z - Math.min(height(x + NEAR, y), height(x, y + NEAR));
    out.contact = unit((back - 0.3 * step) / (0.35 * step)) * out.share * (1 - wall);
    out.brow = unit((front - 0.35 * step) / (0.3 * step)) * out.share * (1 - wall);
  }
  const rag = surfaceNoise((wx - wy) * 13, (wx + wy) * 2.3, 4241),
    tone = greySheet(wx, wy, TONE);
  if (wall <= 0) {
    // here and there the rock comes through along its upper edge, flat and pale
    const bare = out.brow * unit((tone + 0.5 * (rag - 0.5) - 0.66) / 0.06);
    out.cover = bare;
    if (bare > 0) for (let c = 0; c < 3; c++) out.color[c] = RAMP[3][c] * 1.05 + 0.7 * grain[c];
    return;
  }
  // how far below its crown: the level the wall climbs to a little further up
  const n = 0.2 / steep,
    crown = height(x + gx * n, y + gy * n) - z,
    // blades of the turf above hang over it, unevenly long
    long = 0.4 + 9 * Math.max(0, rag - 0.5) + 1.6 * (tone < 0.4 ? 1 : 0),
    turf = 1 - unit((crown - long) / 0.8),
    side = (gx - gy) / steep,
    crack = greySheet(wx, wy, CRACK),
    // each plane has its own light, on top of the side the whole wall looks to
    light =
      1.82 + 0.88 * Math.max(-1, Math.min(1, side)) + 1.5 * (tone - 0.5) + 0.12 * unit(crown / 14),
    // the sun lies along the edge the turf leaves free
    edge = 0.75 * unit((side + 0.8) / 0.8) * (1 - unit((crown - Math.max(long, 0) - 0.9) / 0.9)),
    l = Math.max(0, Math.min(3.999, (light + edge) * (1 - 0.75 * crack))),
    i = Math.floor(l),
    f = l - i,
    // a last darkening where it goes into the ground
    down = z - height(x - gx * n, y - gy * n),
    foot = 1 - unit((down - 0.4) / 2.2);
  for (let c = 0; c < 3; c++)
    out.color[c] = (RAMP[i][c] + (RAMP[i + 1][c] - RAMP[i][c]) * f + grain[c]) * (1 - 0.3 * foot);
  out.cover = wall * (1 - turf * unit((steep - 2) / 2));
}
