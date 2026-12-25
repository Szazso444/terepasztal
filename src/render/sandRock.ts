/**
 * The colour and the light of a sandstone step (its form is sandCliff.ts): a pale cracked cap with a
 * bright broken lip, a darker soft layer drawn back under it, an uneven base, blocks of slightly
 * different tone, and at the foot blown sand with fallen stones in it. The painter asks for it in the
 * place of grey rock's faces (greyRock.ts) and gives it the same few numbers.
 */
import type { LandscapeMap } from './landscapeModel';
import type { GreyFace } from './greyRock';
import { CRACK, STONES, TONE, buried, climbs, ofSand, sandSheet } from './sandCliff';
import type { TerrainRelief } from './terrainRelief';
import { surfaceNoise } from './terrainMaterials';

type RGB = readonly [number, number, number];
const BASE: RGB = [204, 154, 102],
  SOFT: RGB = [168, 116, 76],
  CAP: RGB = [236, 200, 146],
  LIP: RGB = [255, 238, 196],
  DEEP: RGB = [96, 60, 44],
  LOOSE: RGB = [222, 184, 130];
/** What the sun and the shade make of the rock's red, green and blue. */
const LIT: RGB = [1.07, 1.06, 1.0],
  SHADED: RGB = [0.7, 0.62, 0.62],
  COLD: RGB = [0.95, 0.99, 1.1];
/** Tiles over which the slope is read, for what stands beside the point, and for an edge before it. */
const SLOPE = 0.03,
  BESIDE = 0.06,
  NEAR = 0.1;
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** How much of map point (x, y) is a desert's step: 1 between its tiles, falling to 0 beside them. */
export function sandShare(relief: TerrainRelief, w: number, h: number, x: number, y: number) {
  const { sandy } = relief,
    i = Math.floor(x),
    j = Math.floor(y);
  if (!sandy || i < 0 || j < 0 || i + 1 >= w || j + 1 >= h) return 0;
  const k = j * w + i,
    u = x - i,
    v = y - j;
  return ofSand(
    (sandy[k] * (1 - u) + sandy[k + 1] * u) * (1 - v) +
      (sandy[k + w] * (1 - u) + sandy[k + w + 1] * u) * v,
  );
}

/**
 * Reads the step at map point (x, y), whose surface lies at `z`, into `out`, whose `share` is set;
 * `height` is the surface, `grain` the painted rock's light and dark, `cold` the winter's share.
 */
export function readStep(
  map: LandscapeMap,
  relief: TerrainRelief,
  height: (x: number, y: number) => number,
  x: number,
  y: number,
  z: number,
  grain: readonly number[],
  cold: number,
  out: GreyFace,
) {
  out.cover = out.contact = out.brow = 0;
  const { step } = relief.style,
    wx = x + map.originX,
    wy = y + map.originY,
    free = 1 - buried(wx, wy),
    dry = out.share;
  // a drift has the soft light of a bank, not that of rock
  out.share = dry * free;
  if (out.share <= 0.02) return;
  const gx = (height(x + SLOPE, y) - height(x - SLOPE, y)) / (2 * SLOPE * step),
    gy = (height(x, y + SLOPE) - height(x, y - SLOPE)) / (2 * SLOPE * step),
    steep = Math.hypot(gx, gy),
    wall = unit((steep - 2.3) / 1.1) * unit((dry - 0.3) / 0.3),
    side = steep > 0.05 ? Math.max(-1, Math.min(1, (gx - gy) / steep)) : 0,
    crack = sandSheet(wx, wy, CRACK),
    tone = sandSheet(wx, wy, TONE),
    fine = surfaceNoise((wx - wy) * 11, (wx + wy) * 5, 4431) - 0.5,
    light = side > 0 ? LIT : SHADED,
    k = Math.min(1, Math.abs(side) * 1.5),
    own = 1 + 0.17 * (tone - 0.5) + 0.1 * fine;
  let cover = wall;
  if (wall > 0) {
    // where in its level the point lies: the layers run level, a little uneven
    const at =
        z / step +
        0.14 * (surfaceNoise(wx * 1.9, wy * 1.9, 4433) - 0.5) +
        0.05 * fine +
        0.2 * (tone - 0.5),
      f = at - Math.floor(at + 1e-4),
      // how far below the top of the wall
      n = 0.12 / steep,
      crown = height(x + gx * n, y + gy * n) - z,
      layer = f < 0.38 ? BASE : f < 0.63 ? SOFT : CAP,
      // the shade under the cap and the line between base and soft layer
      hollow =
        Math.max(1 - Math.abs(f - 0.585) / 0.07, 0.42 * (1 - Math.abs(f - 0.385) / 0.075), 0) *
        (0.55 + 0.6 * tone),
      dark = Math.min(1, Math.max(crack * 0.85, hollow * 0.62)),
      lip = (1 - unit((crown - 0.5) / 0.9)) * (0.45 + 0.55 * unit(side + 1)) * (1 - crack);
    for (let c = 0; c < 3; c++) {
      let v = layer[c] * own + grain[c] * 0.5;
      v *= 1 + (light[c] - 1) * k;
      v += (DEEP[c] - v) * dark;
      out.color[c] = v + (LIP[c] - v) * 0.8 * lip;
    }
  }
  if (wall < 1) {
    const back =
        Math.max(height(x - BESIDE, y), height(x, y - BESIDE), height(x - 0.05, y - 0.05)) - z,
      front = z - Math.min(height(x + NEAR, y), height(x, y + NEAR)),
      behind = z - Math.min(height(x - NEAR, y), height(x, y - NEAR)),
      // the bare cap along an edge, broken off here and wide there
      wide = unit((Math.max(front, behind) - (0.22 + 0.5 * tone) * step) / (0.14 * step)),
      // stones that lie in the sand at the foot
      stone =
        unit((sandSheet(wx, wy, STONES) - 0.18) / 0.1) *
        unit((steep - 0.45) / 0.35) *
        (1 - climbs(wx, wy));
    out.contact = unit((back - 0.3 * step) / (0.35 * step)) * out.share * (1 - wall);
    out.brow = unit((Math.max(front, behind) - 0.3 * step) / (0.3 * step)) * out.share * (1 - wall);
    const flat = Math.max(wide * unit((0.86 - tone) / 0.05), front < 0.3 * step ? stone : 0);
    if (flat > 0) {
      const loose = stone > wide,
        ground = loose ? LOOSE : CAP,
        dark = loose ? 0 : crack * 0.62;
      for (let c = 0; c < 3; c++) {
        let v = ground[c] * (loose ? own * (1 + (light[c] - 1) * k) : own * 1.02) + grain[c] * 0.4;
        v += (DEEP[c] - v) * dark;
        out.color[c] = wall > 0 ? out.color[c] * wall + v * (1 - wall) : v;
      }
      cover = Math.max(wall, flat * unit((dry - 0.3) / 0.3));
    }
  }
  if (cold > 0) for (let c = 0; c < 3; c++) out.color[c] *= 1 + (COLD[c] - 1) * cold;
  out.cover = cover * free;
}
