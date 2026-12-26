/**
 * How a grassy bank shows. A level is the clearest form of the land, so a bank is drawn as a form: its
 * lip is a little lighter, its face lies in soft shade where it turns from the sun, and its foot is
 * darker. It keeps the colour of whatever ground it is, of the season too: it is light only, laid soft at its
 * edges and unevenly along its line, strong here and all but gone there, as turf is no moulding.
 */
import type { LandscapeMap } from '../landscapeModel';
import type { TerrainRelief } from '../terrainRelief';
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
  ROUND = 0.5,
  BEND = 0.15;
/** Tiles an edge wanders, broadly and finely. */
const WANDER = 0.18,
  RAGGED = 0.1;
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Reads the bank at map point (x, y) of the surface `height`; `fray` (-0.5 to 0.5) breaks its edges as the ground's do. */
export function bankAt(
  map: LandscapeMap,
  relief: TerrainRelief,
  height: (x: number, y: number) => number,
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
    at = (dx: number, dy: number) => height(px + dx, py + dy) / step,
    here = at(0, 0),
    gx = (at(SLOPE, 0) - at(-SLOPE, 0)) / (2 * SLOPE),
    gy = (at(0, SLOPE) - at(0, -SLOPE)) / (2 * SLOPE),
    steep = Math.hypot(gx, gy),
    // the side it looks to is read more widely: at a corner one side turns into the other in a bend
    wx1 = steep > 0.2 ? at(ROUND, 0) - at(-ROUND, 0) : 0,
    wy1 = steep > 0.2 ? at(0, ROUND) - at(0, -ROUND) : 0,
    wide = Math.hypot(wx1, wy1),
    bend = at(BEND, 0) + at(-BEND, 0) + at(0, BEND) + at(0, -BEND) - 4 * here;
  // how much there is of it along the line, over a tile or so
  const much =
    0.75 + 0.75 * unit((surfaceNoise(wx * 0.85 + 3, wy * 0.85 + 11, 5207) - 0.28) / 0.44);
  out.on = unit((steep - 0.45 + fray * 0.5) / 0.75);
  // the light comes from the upper left: a bank that climbs along x faces it, one along y does not
  out.face = wide > 0 ? Math.max(-1, Math.min(1, (wx1 - wy1) / wide)) : 0;
  out.crest = much * unit((-bend - 0.05 + fray * 0.14) / 0.24);
  out.foot = Math.min(1.25, much) * unit((bend - 0.05 + fray * 0.14) / 0.26);
}

/** What a bank makes of red, green and blue where it faces the light, where not, at crest and foot. */
const LIT = [-0.13, -0.1, -0.09],
  TURNED = [-0.24, -0.2, -0.17],
  CREST = [0.17, 0.14, 0.1],
  FOOT = [-0.42, -0.36, -0.3];
const TURNED_MEAN = (TURNED[0] + TURNED[1] + TURNED[2]) / 3,
  FOOT_MEAN = (FOOT[0] + FOOT[1] + FOOT[2]) / 3;
/** What it makes of sand, which throws light into its own shade: a warm ochre, never olive. */
const SAND_TURNED = [-0.13, -0.2, -0.27],
  SAND_LIT = [-0.02, -0.06, -0.16],
  SAND_FOOT = [-0.12, -0.18, -0.24];

/** No light of a bank lifts a colour past this. */
const PALE = 226,
  PALE_SAND = 244;
/**
 * What the crest and a lit face add to dark ground, where a share of its own light would not show.
 * It is less on pale ground, by its brightness.
 */
const RIM = [8, 7, 4],
  GLOW = [0, 0, 0];
/** Lays the light of `bank` over `color`, as much of it as `share` says; `sand` of the ground is sand. */
export function lightBank(color: number[], bank: Bank, share: number, sand: number) {
  const { on, face, crest, foot } = bank,
    much = on * (0.6 + 0.4 * Math.min(1, Math.abs(face) * 1.4)) * (1 - Math.min(1, crest) * 0.7),
    low = foot * (1 - on * 0.4),
    dim = Math.max(0, Math.min(1, (165 - 0.3 * color[0] - 0.59 * color[1] - 0.11 * color[2]) / 75)),
    added = share * dim * crest,
    // grey ground, grit and stone, darkens as it is: less red alone would leave it blue
    high = Math.max(color[0], color[1], color[2]),
    hued =
      high > 0 ? Math.min(1, (2.2 * (high - Math.min(color[0], color[1], color[2]))) / high) : 1,
    glow = face > 0 ? share * dim * much : 0;
  let most = 0,
    before = 0;
  for (let c = 0; c < 3; c++) {
    const own = face > 0 ? LIT[c] : TURNED_MEAN + (TURNED[c] - TURNED_MEAN) * hued,
      side = own + ((face > 0 ? SAND_LIT[c] : SAND_TURNED[c]) - own) * sand,
      foul = FOOT_MEAN + (FOOT[c] - FOOT_MEAN) * hued,
      deep = foul + (SAND_FOOT[c] - foul) * sand;
    lit[c] =
      color[c] * (1 + share * (side * much + CREST[c] * crest + deep * low)) +
      RIM[c] * added +
      GLOW[c] * glow;
    most = Math.max(most, lit[c]);
    before = Math.max(before, color[c]);
  }
  // what is pale already, sand, a blossom or a pebble, is not lit to white; it keeps its hue
  const pale = PALE + (PALE_SAND - PALE) * sand,
    room = most > pale && most > before ? Math.max(0, pale - before) / (most - before) : 1;
  for (let c = 0; c < 3; c++) color[c] += (lit[c] - color[c]) * room;
}
const lit = [0, 0, 0];

/** Bare earth, where the turf of a slope has slipped. */
const EARTH = [152, 126, 88];
/**
 * What a slope of turf is made of, as much as `share` says, at world pixel (X, Y) of the picture:
 * blades that hang down it, and here and there a spot of bare earth.
 */
export function turfBank(color: number[], share: number, X: number, Y: number) {
  const blade =
      surfaceNoise(X * 0.85, Y * 0.3, 5211) + 0.5 * surfaceNoise(X * 1.9, Y * 0.8, 5213) - 0.75,
    // in three flat tones, crisp like the blades of the meadow beside it
    k = 1 + share * (blade > 0.12 ? 0.1 : blade > -0.1 ? 0 : -0.13),
    bare = 0.75 * share * unit((surfaceNoise(X / 11, Y / 7, 5215) + 0.35 * blade - 0.84) / 0.05);
  for (let c = 0; c < 3; c++)
    color[c] = color[c] * k + (EARTH[c] * (1 + 0.5 * blade) - color[c] * k) * bare;
}

/** What a bank makes of snow: blue where it turns from the light, and a blue line along every foot. */
const SNOW_TURNED = [-0.27, -0.19, -0.08],
  SNOW_FOOT = [-0.2, -0.14, -0.06];

/** Lays the light of `bank` over snow, lit and capped already; `share` of the ground is snow. */
export function lightSnow(color: number[], bank: Bank, share: number) {
  const { on, face, crest, foot } = bank,
    turned = face < 0 ? on * Math.min(1, -face * 1.4) * (1 - crest) : 0;
  for (let c = 0; c < 3; c++)
    color[c] *= 1 + share * (SNOW_TURNED[c] * turned + SNOW_FOOT[c] * foot * (1 - turned));
}
