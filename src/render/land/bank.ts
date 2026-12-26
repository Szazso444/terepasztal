/**
 * How a grassy bank shows. A level is the clearest form of the land, so a bank is drawn as a form: its
 * lip is a little lighter, its face lies in soft shade where it turns from the sun, and its foot is
 * darker. It keeps the colour of whatever ground it is, of the season too: it is light only, laid soft at its
 * edges and unevenly along its line, strong here and all but gone there, as turf is no moulding.
 */
import type { LandscapeMap } from '../landscapeModel';
import type { TerrainRelief } from '../terrainRelief';
import { surfaceNoise } from '../terrainMaterials';
import { Biome } from '../../world/tiles';

export interface Bank {
  /** how much of the point lies on a bank, 0 to 1 */
  on: number;
  /** the side it looks to: 1 to the light, -1 away from it */
  face: number;
  /** the crest and the foot, 0 to 1 */
  crest: number;
  foot: number;
  /** 1 where it falls toward the camera, so that its face is seen, -1 where its crest hides it */
  near: number;
  /** how far up the face the point lies, 0 at the foot to 1 at the lip, and how many levels it has */
  up: number;
  tall: number;
}
/** No bank. */
export const noBank = (): Bank => ({ on: 0, face: 0, crest: 0, foot: 0, near: 0, up: 0, tall: 0 });
/** Tiles over which the slope and the bend of the surface are read. */
const SLOPE = 0.06,
  ROUND = 0.5,
  BEND = 0.15,
  // and its shade fades out over the lower ground as far as this
  FADE = 0.42;
/** Tiles out that a bank can be told: its fading shade and how far that wanders. */
const REACH = 0.56;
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
  // level ground out of reach of every bank, most of what is asked for
  const { step } = relief.style,
    flat = height(x, y);
  if (
    height(x + REACH, y) === flat &&
    height(x - REACH, y) === flat &&
    height(x, y + REACH) === flat &&
    height(x, y - REACH) === flat &&
    height(x + REACH, y + REACH) === flat &&
    height(x - REACH, y - REACH) === flat &&
    height(x + REACH, y - REACH) === flat &&
    height(x - REACH, y + REACH) === flat
  ) {
    out.on = out.face = out.crest = out.foot = out.near = out.up = out.tall = 0;
    return;
  }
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
    at = (dx: number, dy: number) => height(px + dx, py + dy) / step,
    here = at(0, 0),
    gx = (at(SLOPE, 0) - at(-SLOPE, 0)) / (2 * SLOPE),
    gy = (at(0, SLOPE) - at(0, -SLOPE)) / (2 * SLOPE),
    steep = Math.hypot(gx, gy),
    // the side it looks to is read more widely: at a corner one side turns into the other in a bend
    wx1 = steep > 0.2 ? at(ROUND, 0) - at(-ROUND, 0) : 0,
    wy1 = steep > 0.2 ? at(0, ROUND) - at(0, -ROUND) : 0,
    wide = Math.hypot(wx1, wy1),
    bend = at(BEND, 0) + at(-BEND, 0) + at(0, BEND) + at(0, -BEND) - 4 * here,
    east = at(FADE, 0),
    west = at(-FADE, 0),
    south = at(0, FADE),
    north = at(0, -FADE),
    far = east + west + south + north - 4 * here,
    // read this widely it is known on the level ground beside the bank too
    climb = Math.hypot(east - west, south - north),
    ux = steep > 0.2 ? gx / steep : 0,
    uy = steep > 0.2 ? gy / steep : 0,
    high = ux || uy ? at(ux * ROUND, uy * ROUND) : here,
    low = ux || uy ? at(-ux * ROUND, -uy * ROUND) : here;
  // how much there is of it along the line, over a tile or so
  const much =
    0.75 + 0.75 * unit((surfaceNoise(wx * 0.85 + 3, wy * 0.85 + 11, 5207) - 0.28) / 0.44);
  out.on = unit((steep - 0.45 + fray * 0.5) / 0.75);
  // the light comes from the upper left: a bank that climbs along x faces it, one along y does not
  out.face = wide > 0 ? Math.max(-1, Math.min(1, (wx1 - wy1) / wide)) : 0;
  out.near = climb > 0.05 ? (west + north - east - south) / climb / Math.SQRT2 : 0;
  // the grass of both sides stands in it, and here and there it all but goes, most on a far
  // crest, which is a straight line against the ground behind it
  const tufts = surfaceNoise(wx * 5.2 + 7, wy * 5.2 - 3, 5209) - 0.5 + fray * 0.9;
  out.crest = Math.min(
    1.15,
    much *
      unit((-bend - 0.05 + fray * 0.14) / 0.24) *
      (1 - (out.near < 0 ? 0.92 : 0.65) * unit((tufts - 0.02) / 0.22)),
  );
  // darkest where the face ends, and from there softly out
  out.foot =
    Math.min(1.1, much) *
    Math.max(unit((bend - 0.05 + fray * 0.14) / 0.3), 0.6 * unit((far - 0.08 + fray * 0.1) / 0.8)) *
    // behind a crest it would end in the crest's hard line, a hole in the ground: the crest shows it
    (1 - 0.3 * unit(-out.near * 1.6));
  out.tall = high - low;
  out.up = out.tall > 0.05 ? Math.max(0, Math.min(1, (here - low) / out.tall)) : 0;
}

/** What a bank makes of red, green and blue where it faces the light, where not, at crest and foot. */
const LIT = [-0.17, -0.14, -0.12],
  TURNED = [-0.24, -0.2, -0.17],
  FOOT = [-0.27, -0.23, -0.19];
const TURNED_MEAN = (TURNED[0] + TURNED[1] + TURNED[2]) / 3,
  FOOT_MEAN = (FOOT[0] + FOOT[1] + FOOT[2]) / 3;
/** What it makes of sand, which throws light into its own shade: a warm ochre, never olive. */
const SAND_TURNED = [-0.13, -0.2, -0.27],
  SAND_LIT = [-0.02, -0.06, -0.16],
  SAND_FOOT = [-0.12, -0.18, -0.24];

/**
 * What the crest adds, as shares of the ground's own brightness and alike to all of it, a trace warm:
 * so it is lighter and no more coloured. The share of its own light alone made acid of a green.
 */
const CREST = [0.19, 0.175, 0.13];

/** No light of a bank lifts a colour past this. */
const PALE = 226,
  PALE_SAND = 244;
/**
 * What the crest and a lit face add to dark ground, where a share of its own light would not show.
 * It is less on pale ground, by its brightness.
 */
const RIM = [8, 7.5, 6];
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
    luma = 0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2];
  let most = 0,
    before = 0;
  for (let c = 0; c < 3; c++) {
    const own = face > 0 ? LIT[c] : TURNED_MEAN + (TURNED[c] - TURNED_MEAN) * hued,
      side = own + ((face > 0 ? SAND_LIT[c] : SAND_TURNED[c]) - own) * sand,
      foul = FOOT_MEAN + (FOOT[c] - FOOT_MEAN) * hued,
      deep = foul + (SAND_FOOT[c] - foul) * sand;
    lit[c] =
      color[c] * (1 + share * (side * much + deep * low)) +
      share * CREST[c] * crest * luma +
      RIM[c] * added;
    most = Math.max(most, lit[c]);
    before = Math.max(before, color[c]);
  }
  // what is pale already, sand, a blossom or a pebble, is not lit to white; it keeps its hue
  const pale = PALE + (PALE_SAND - PALE) * sand,
    room = most > pale && most > before ? Math.max(0, pale - before) / (most - before) : 1;
  for (let c = 0; c < 3; c++) color[c] += (lit[c] - color[c]) * room;
}
const lit = [0, 0, 0];

/**
 * No shade of a bank, all of its lights together, leaves less than this of what the ground was, and
 * from here down it closes in on that: a bank is a slope in shade and no crack in the ground.
 */
const LEAST = 0.62,
  SOFT = 0.86;
/** What is left of the light where all shades of a bank together would leave `share` of it. */
export const bankShade = (share: number) =>
  share >= SOFT ? share : LEAST + (SOFT - LEAST) * Math.exp((share - SOFT) / (SOFT - LEAST));

/** The earth under the turf, by climate: peat under moss and litter, loam under a meadow. */
const EARTH: Readonly<Partial<Record<number, readonly [number, number, number]>>> = {
    [Biome.Taiga]: [66, 58, 46],
    [Biome.Forest]: [98, 74, 50],
    [Biome.Swamp]: [78, 66, 46],
  },
  LOAM = [116, 99, 62] as const;
/** The least levels a face must have to show any, and where on the face it begins and ends. */
const TALL = 0.8,
  FROM = 0.2,
  TILL = 0.66;
/**
 * How much bare earth shows on `bank` at world pixel (X, Y) of the picture, 0 to 1: a stretch of its
 * face in one piece, now and then along a tall bank that is seen, under a lip of turf that hangs over
 * it unevenly; it thins out to its ends. `share` of 1 is as much of it as a land has.
 */
export function earthAt(bank: Bank, share: number, X: number, Y: number) {
  if (bank.tall < TALL || bank.near < 0.3 || share <= 0) return 0;
  // along the bank, by the picture's x alone, so that a face is open from its lip to its foot
  const reach = (surfaceNoise(X / 52, Y / 110, 5215) - 0.79 + 0.12 * share) / 0.05;
  if (reach <= 0) return 0;
  const ragged = surfaceNoise(X / 5, Y / 9, 5217) + 0.5 * surfaceNoise(X / 1.8, Y / 7, 5221) - 0.75,
    open = Math.min(1, reach),
    middle = (FROM + TILL) / 2,
    half = ((TILL - FROM) / 2) * Math.sqrt(open);
  return unit((half - Math.abs(bank.up - middle) + ragged * 0.2) / 0.07 + 0.5);
}
/**
 * What a slope of turf is made of, as much as `share` says, at world pixel (X, Y) of the picture:
 * grass that hangs down it, and here and there bare earth, `bare` of what a meadow has.
 */
export function turfBank(
  color: number[],
  bank: Bank,
  share: number,
  X: number,
  Y: number,
  climate: number,
  bare = 1,
) {
  const blade =
      surfaceNoise(X * 0.5, Y * 0.24, 5211) + 0.5 * surfaceNoise(X * 1.1, Y * 0.5, 5213) - 0.75,
    k = 1 + share * Math.max(-0.07, Math.min(0.07, blade * 0.35)),
    earth = earthAt(bank, share * bare, X, Y);
  for (let c = 0; c < 3; c++) color[c] *= k;
  if (earth <= 0) return;
  const own = EARTH[climate] ?? LOAM,
    // clods and small stones; the turf throws a shade on it, and what fell lies lighter below
    clod = surfaceNoise(X / 2.4, Y / 1.6, 5219) - 0.5,
    light =
      (1 + (clod > 0.12 ? 0.22 : clod < -0.14 ? -0.2 : 0)) *
      (bank.up > 0.5 ? 1 - 0.34 * unit((bank.up - 0.5) / 0.2) : 1.04);
  for (let c = 0; c < 3; c++) color[c] += (own[c] * light - color[c]) * earth;
}

/**
 * What a bank makes of snow: its face is blue, deeper where it turns from the light, and pales out
 * over the ground below; the edge above it is white. So it has an upper and a lower side, which a
 * stream has not.
 */
const SNOW_TURNED = [-0.25, -0.17, -0.07],
  SNOW_FOOT = [-0.15, -0.1, -0.04],
  SNOW_LIP = [255, 255, 255];

/** Lays the light of `bank` over snow, lit and capped already; `share` of the ground is snow. */
export function lightSnow(color: number[], bank: Bank, share: number) {
  const { on, face, crest, foot } = bank,
    lip = Math.min(1, crest * crest),
    turned = on * (face < 0 ? 0.6 + 0.4 * Math.min(1, -face * 1.4) : 0.6) * (1 - lip);
  for (let c = 0; c < 3; c++) {
    color[c] *= 1 + share * (SNOW_TURNED[c] * turned + SNOW_FOOT[c] * foot * (1 - turned));
    color[c] += (SNOW_LIP[c] - color[c]) * 0.4 * lip * share;
  }
}
