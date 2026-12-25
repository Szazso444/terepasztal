/**
 * How a grassy bank shows. A level is the clearest form of the land, so a bank is drawn as a form
 * and not as a soft shade over the ground: its crest catches the light in a thin rim, its face is
 * one step warmer or cooler than the tread above it, by the side it looks to, and its foot sits a
 * little deeper. All three have a crisp edge that wanders with the turf, so that no line is ruler
 * straight. It is light only: no shadow is cast and the ground's own matter goes on over it.
 */
import type { LandscapeMap } from '../landscapeModel';
import { reliefHeight, type TerrainRelief } from '../terrainRelief';
import { surfaceNoise } from '../terrainMaterials';

export interface Bank {
  /** how much of the point lies on a bank, 0 to 1 */
  on: number;
  /** the side it looks to: 1 to the light, -1 away from it */
  face: number;
  /** the crest and the foot, 0 to 1 */
  crest: number;
  foot: number;
}
/** Tiles over which the slope and the bend of the surface are read. */
const SLOPE = 0.06,
  BEND = 0.15;
/** Tiles an edge wanders, broadly and finely. */
const WANDER = 0.18,
  RAGGED = 0.1;
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Reads the bank at map point (x, y); `fray` (-0.5 to 0.5) breaks its edges as the ground's do. */
export function bankAt(
  map: LandscapeMap,
  relief: TerrainRelief,
  x: number,
  y: number,
  fray: number,
  out: Bank,
) {
  const wx = x + map.originX,
    wy = y + map.originY,
    a =
      (surfaceNoise(wx * 1.7, wy * 1.7, 5201) - 0.5) * WANDER +
      (surfaceNoise(wx * 7, wy * 7, 5203) - 0.5) * RAGGED,
    b =
      (surfaceNoise(wx * 1.7 + 31, wy * 1.7 - 17, 5201) - 0.5) * WANDER +
      (surfaceNoise(wx * 7 - 13, wy * 7 + 29, 5203) - 0.5) * RAGGED,
    px = x + a,
    py = y + b,
    { step } = relief.style,
    at = (dx: number, dy: number) => reliefHeight(map, relief, px + dx, py + dy) / step,
    here = at(0, 0),
    gx = (at(SLOPE, 0) - at(-SLOPE, 0)) / (2 * SLOPE),
    gy = (at(0, SLOPE) - at(0, -SLOPE)) / (2 * SLOPE),
    steep = Math.hypot(gx, gy),
    bend = at(BEND, 0) + at(-BEND, 0) + at(0, BEND) + at(0, -BEND) - 4 * here;
  out.on = unit((steep - 0.62 + fray * 0.7) / 0.35);
  // the light comes from the upper left: a bank that climbs along x faces it, one along y does not
  out.face = steep > 0 ? Math.max(-1, Math.min(1, (gx - gy) / steep)) : 0;
  out.crest = unit((-bend - 0.13 + fray * 0.12) / 0.06);
  out.foot = unit((bend - 0.13 + fray * 0.12) / 0.08);
}

/** What a bank makes of red, green and blue where it faces the light, where not, at crest and foot. */
const LIT = [0.06, 0.05, -0.05],
  TURNED = [-0.27, -0.19, -0.16],
  CREST = [0.13, 0.14, 0.12],
  FOOT = [-0.22, -0.15, -0.14];

/** Lays the light of `bank` over `color`, as much of it as `share` says. */
export function lightBank(color: number[], bank: Bank, share: number) {
  const { on, face, crest, foot } = bank,
    side = face > 0 ? LIT : TURNED,
    much = on * Math.min(1, Math.abs(face) * 1.4) * (1 - crest * 0.7);
  for (let c = 0; c < 3; c++)
    color[c] *= 1 + share * (side[c] * much + CREST[c] * crest + FOOT[c] * foot * (1 - on * 0.4));
}
