/**
 * How a grassy bank shows. A level is the clearest form of the land, so a bank is a solid thing: a lip
 * of lit grass (its blades are strokes, verdure.ts), below it a closed face in the shade, darker toward
 * its foot, and a shade that fades out over the lower ground. This file is its light. It keeps the
 * colour of whatever ground it is, and has no edge of its own: an edge of light alone is a rag that lies
 * on the ground, so every edge one sees is of blades.
 *
 * On low dark ground, the moss and heath of the cold country, and in the glades of a forest, a fringe of grass and a dark line below it
 * read as a ditch. There a bank is `soft`: the edge above it is sunlit half a tile wide, fading inward, and
 * right below it a cool shade begins, which runs out softly. Its line wanders in wide waves.
 * In the bright grass of a forest's clearings that edge was a pale band beside a dark one, like a path. There a
 * bank is a `lawn`'s: its line runs in a bend round every corner, the light is a narrow crest with blades
 * hanging over it, and below is one shade that fades.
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
  /** how far up the face the point lies, 0 at the foot to 1 at the lip */
  up: number;
  /** how much of it is the broad kind, 0 to 1, and that kind's tone: 1 at the foot, -1 on the edge above */
  soft: number;
  tone: number;
  /** how much of that is the kind of a lawn */
  lawn: number;
}
/** No bank. */
export const noBank = (): Bank => ({
  ...{ on: 0, face: 0, crest: 0, foot: 0, near: 0, up: 0 },
  ...{ soft: 0, tone: 0, lawn: 0 },
});
/** The lands whose banks are soft, and how far (tiles) out of the tiles' own line theirs may lie. */
export const SOFT_BANKS: ReadonlySet<number> = new Set([Biome.Taiga, Biome.Forest]);
/** Those of them where it is a lawn's. */
export const LAWN_BANKS: ReadonlySet<number> = new Set([Biome.Forest]);
const WAVES = 0.8,
  MOST = 0.32;
/** Tiles over which the slope and the bend of the surface are read. */
const SLOPE = 0.06,
  ROUND = 0.5,
  BEND = 0.15,
  // and its shade fades out over the lower ground as far as this
  FADE = 0.42;
/** Tiles out that a bank can be told: its fading shade and how far that wanders. */
const REACH = 0.52;
/** The rings (tiles) round a point whose mean height a soft bank's tone is read against. */
const RINGS = [0.34, 0.68];
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Tiles a bank that is seen wanders, broadly and finely. */
const WANDER = 0.18,
  RAGGED = 0.04;
/**
 * How far the bank read at world point (wx, wy) lies off the surface's own, into `out`; `near` as in
 * `Bank`. A bank that falls away is seen by the line it makes against the ground behind it, so its
 * light stays on that line.
 */
export function strayAt(wx: number, wy: number, near: number, out: [number, number], soft = 0) {
  if (soft > 0) {
    // wide waves, and small ones on them; no farther than the painter looks for a bank (a tile)
    const wave = (a: number, b: number) =>
      soft *
      Math.max(
        -MOST,
        Math.min(
          MOST,
          (surfaceNoise(wx / 1.9 + a, wy / 1.9 + b, 5231) - 0.5) * WAVES +
            (surfaceNoise(wx * 1.9 - b, wy * 1.9 + a, 5233) - 0.5) * 0.24,
        ),
      );
    out[0] = wave(0, 0);
    out[1] = wave(23, -41);
    return;
  }
  const much = unit(near + 0.5);
  out[0] = out[1] = 0;
  if (much <= 0) return;
  out[0] =
    much *
    ((surfaceNoise(wx * 1.7, wy * 1.7, 5201) - 0.5) * WANDER +
      (surfaceNoise(wx * 7, wy * 7, 5203) - 0.5) * RAGGED);
  out[1] =
    much *
    ((surfaceNoise(wx * 1.7 + 31, wy * 1.7 - 17, 5201) - 0.5) * WANDER +
      (surfaceNoise(wx * 7 - 13, wy * 7 + 29, 5203) - 0.5) * RAGGED);
}
const stray: [number, number] = [0, 0];

/** The tone of a soft bank: how much higher (1) or lower (-1) than the point the ground round it lies. */
function softTone(
  map: LandscapeMap,
  relief: TerrainRelief,
  height: (x: number, y: number) => number,
  x: number,
  y: number,
  soft: number,
) {
  strayAt(x + map.originX, y + map.originY, 0, stray, soft);
  const px = x + stray[0],
    py = y + stray[1],
    here = height(px, py);
  // broad here and narrow there along the line
  const wide =
    0.72 + 0.6 * surfaceNoise((x + map.originX) / 1.6 - 7, (y + map.originY) / 1.6 + 19, 5235);
  let sum = 0;
  for (const r of RINGS)
    for (const [a, b] of ROUND8) sum += height(px + a * r * wide, py + b * r * wide) - here;
  const v = sum / (RINGS.length * 8) / relief.style.step,
    // it begins at the line itself, at once, and runs out as the rings leave the step
    begun = Math.min(1, Math.abs(v) / 0.07);
  return Math.sign(v) * Math.min(1, 0.5 * unit(begun) + 2.1 * Math.abs(v));
}
const ROUND8 = Array.from({ length: 8 }, (_, k) => [
  Math.cos((k * Math.PI) / 4),
  Math.sin((k * Math.PI) / 4),
]);

/** The rings a lawn's line is read by, as shares of its reach, and the points on each. */
const DISC = [0.35, 0.7, 1].flatMap((r, k) =>
  Array.from({ length: 12 }, (_, i) => {
    const a = ((i + k * 0.37) * Math.PI) / 6;
    // (an outer ring stands for more of the ground)
    return [Math.cos(a) * r, Math.sin(a) * r, r] as const;
  }),
);
const DISC_SUM = DISC.reduce((sum, [, , r]) => sum + r, 0);
/** Tiles its shade runs out over, at the least and more where a place has it. */
const LAWN_REACH = 0.42,
  LAWN_MORE = 0.3;
/** Points round one: where all of them lie as high as it, no step is near. */
const CLEAR = [1.06, 0.55].flatMap((r) => [
  ...[-r, 0, r].map((a) => [a, -r]),
  ...[-r, r].map((a) => [a, 0]),
  ...[-r, 0, r].map((a) => [a, r]),
]);
/**
 * Where map point (x, y) lies on the way from one level of a lawn to the next, 0 to 1: the line of the
 * step is at a half, and both levels away from it are 0. Read over a round of ground, so the line has no
 * corner however the tiles lie.
 */
export function lawnRise(
  map: LandscapeMap,
  relief: TerrainRelief,
  height: (x: number, y: number) => number,
  x: number,
  y: number,
) {
  // most of what is asked for is level as far as the line can stray and the shade run
  const here = height(x, y);
  if (CLEAR.every(([a, b]) => height(x + a, y + b) === here)) return 0;
  const wx = x + map.originX,
    wy = y + map.originY;
  strayAt(wx, wy, 0, stray, 1);
  const px = x + stray[0],
    py = y + stray[1],
    reach =
      LAWN_REACH +
      LAWN_MORE *
        Math.max(0, Math.min(1, 2 * surfaceNoise(wx / 1.6 - 7, wy / 1.6 + 19, 5235) - 0.5));
  let sum = 0;
  for (const [a, b, r] of DISC) sum += height(px + a * reach, py + b * reach) * r;
  const rise = sum / DISC_SUM / relief.style.step;
  // (the sum of equal heights is not quite that height)
  return Math.abs(rise - Math.round(rise)) < 1e-6 ? 0 : rise - Math.floor(rise);
}
/** The tone of a lawn's bank, as `Bank.tone`. */
function lawnTone(rise: number, wx: number, wy: number) {
  if (rise === 0) return 0;
  // the grass of its edge breaks the line a little
  const at =
      rise + (surfaceNoise(wx * 6.5, wy * 6.5, 5237) - 0.5) * 0.09 * (1 - Math.abs(2 * rise - 1)),
    begun = unit(Math.abs(at - 0.5) / 0.035);
  return at < 0.5 ? begun * Math.max(0, 2 * at) ** 0.65 : -begun * Math.max(0, 2 * (1 - at)) ** 2.4;
}

/** Reads the bank at map point (x, y) of the surface `height`; `fray` (-0.5 to 0.5) breaks its edges as the ground's do. */
export function bankAt(
  map: LandscapeMap,
  relief: TerrainRelief,
  height: (x: number, y: number) => number,
  x: number,
  y: number,
  fray: number,
  out: Bank,
  /** how much of the ground here has soft banks */
  soft = 0,
  /** and how much of it has those of a lawn */
  lawn = 0,
) {
  out.soft = soft;
  out.lawn = soft > 0 ? Math.min(1, lawn / soft) : 0;
  out.tone = soft > 0 && out.lawn < 1 ? softTone(map, relief, height, x, y, soft) : 0;
  if (out.lawn > 0) {
    const own = lawnTone(lawnRise(map, relief, height, x, y), x + map.originX, y + map.originY);
    out.tone += (own - out.tone) * out.lawn;
  }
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
    out.on = out.face = out.crest = out.foot = out.near = out.up = 0;
    return;
  }
  const east = height(x + FADE, y),
    west = height(x - FADE, y),
    south = height(x, y + FADE),
    north = height(x, y - FADE),
    // read this widely it is known on the level ground beside the bank too
    climb = Math.hypot(east - west, south - north),
    wx = x + map.originX,
    wy = y + map.originY;
  out.near = climb > 0.05 * step ? (west + north - east - south) / climb / Math.SQRT2 : 0;
  strayAt(wx, wy, out.near, stray);
  const px = x + stray[0],
    py = y + stray[1],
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
    far = at(FADE, 0) + at(-FADE, 0) + at(0, FADE) + at(0, -FADE) - 4 * here,
    ux = steep > 0.2 ? gx / steep : 0,
    uy = steep > 0.2 ? gy / steep : 0,
    high = ux || uy ? at(ux * ROUND, uy * ROUND) : here,
    low = ux || uy ? at(-ux * ROUND, -uy * ROUND) : here;
  // how much there is of it along the line, over a tile or so
  const much =
    0.75 + 0.75 * unit((surfaceNoise(wx * 0.85 + 3, wy * 0.85 + 11, 5207) - 0.28) / 0.44);
  out.on = unit((steep - 0.35) / 0.8);
  // the light comes from the upper left: a bank that climbs along x faces it, one along y does not
  out.face = wide > 0 ? Math.max(-1, Math.min(1, (wx1 - wy1) / wide)) : 0;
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
    Math.max(unit((bend - 0.03) / 0.34), 0.6 * unit((far - 0.05) / 0.85)) *
    // behind a crest it would end in the crest's hard line, a hole in the ground: the crest shows it
    (1 - 0.3 * unit(-out.near * 1.6));
  out.up = high - low > 0.05 ? Math.max(0, Math.min(1, (here - low) / (high - low))) : 0;
}

/** What a bank makes of red, green and blue where it faces the light, where not, at crest and foot. */
const LIT = [-0.25, -0.21, -0.18],
  TURNED = [-0.31, -0.27, -0.23],
  FOOT = [-0.27, -0.23, -0.19];
const TURNED_MEAN = (TURNED[0] + TURNED[1] + TURNED[2]) / 3,
  FOOT_MEAN = (FOOT[0] + FOOT[1] + FOOT[2]) / 3;
/** What it makes of sand, which throws light into its own shade: a warm ochre, never olive. */
const SAND_TURNED = [-0.13, -0.2, -0.27],
  SAND_LIT = [-0.02, -0.06, -0.16],
  SAND_FOOT = [-0.12, -0.18, -0.24];

/**
 * What the crest adds, as shares of the ground's own brightness and alike to all of it, a trace warm:
 * so it is lighter and no more coloured. On turf it is a breath under the lit blades of the lip, on
 * sand, which has none, the lip itself.
 */
const CREST = [0.06, 0.055, 0.04],
  SAND_CREST = [0.19, 0.175, 0.13];

/** No light of a bank lifts a colour past this. */
const PALE = 226,
  PALE_SAND = 244;
/**
 * What the crest and a lit face add to dark ground, where a share of its own light would not show.
 * It is less on pale ground, by its brightness.
 */
const RIM = [2, 2, 1.5];
/** What a soft bank takes from its foot, and adds to the edge above as shares of the ground's brightness. */
const SOFT_FOOT = [-0.5, -0.41, -0.27],
  SOFT_LIP = [0.33, 0.31, 0.17];
/** Lays the light of `bank` over `color`, as much of it as `share` says; `sand` of the ground is sand. */
export function lightBank(color: number[], bank: Bank, share: number, sand: number) {
  const { soft, tone } = bank;
  if (soft > 0) {
    const luma = 0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2],
      // a meadow is bright as it is: it takes less of the shade than moss, and half of the light
      meadow = Math.max(0, Math.min(1, (luma - 86) / 34)),
      // a side turned from the light lies a little deeper
      // and a pale stone or lichen on the edge is not lit to white
      k =
        tone > 0
          ? tone * (0.92 - 0.12 * bank.face) * (1 - 0.22 * meadow * (1 - bank.lawn))
          : -tone *
            Math.max(0, Math.min(1, (200 - luma) / 60)) *
            (1 - 0.52 * meadow * (1 - 0.3 * bank.lawn));
    for (let c = 0; c < 3; c++)
      color[c] += share * soft * k * (tone > 0 ? SOFT_FOOT[c] * color[c] : SOFT_LIP[c] * luma);
  }
  if (soft >= 1) return;
  share *= 1 - soft;
  const { on, face, crest, foot } = bank,
    much =
      on *
      (0.6 + 0.4 * Math.min(1, Math.abs(face) * 1.4)) *
      (1 - Math.min(1, crest) * 0.5) *
      (1.2 - 0.4 * bank.up),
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
      share * (CREST[c] + (SAND_CREST[c] - CREST[c]) * sand) * crest * luma +
      RIM[c] * (1 + 3 * sand) * added;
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

/** The most of its light a blade adds to ground of any brightness, and what it adds to dark ground. */
const BLADE_MOST = 78,
  BLADE_LEAST = 30,
  PALING = [1.04, 1, 0.75];
/** A blade on turf of colour `ground`, `tone` as light as it: lighter without more colour. */
export function bladeOf(ground: readonly number[], tone: number, out: number[]) {
  if (tone <= 1) {
    for (let c = 0; c < 3; c++) out[c] = ground[c] * tone;
    return;
  }
  const luma = 0.3 * ground[0] + 0.59 * ground[1] + 0.11 * ground[2],
    add = Math.min(
      (tone - 1) * (BLADE_LEAST + Math.min(BLADE_MOST, luma)),
      Math.max(0, PALE - luma),
    );
  // some of it by the ground's own colour: all of it would be acid, none of it dust
  for (let c = 0; c < 3; c++)
    out[c] = ground[c] + add * (0.62 * PALING[c] + (0.38 * ground[c]) / Math.max(1, luma));
}

/**
 * What a bank makes of snow: its face is blue, deeper where it turns from the light, and pales out
 * over the ground below; the edge above it is white. So it has an upper and a lower side, which a
 * stream has not.
 */
const SNOW_TURNED = [-0.25, -0.17, -0.07],
  SNOW_FOOT = [-0.15, -0.1, -0.04],
  SNOW_LIP = [255, 255, 255],
  SNOW_SOFT = [-0.27, -0.18, -0.07];

/** Lays the light of `bank` over snow, lit and capped already; `share` of the ground is snow. */
export function lightSnow(color: number[], bank: Bank, share: number) {
  const { soft, tone } = bank;
  if (soft > 0)
    for (let c = 0; c < 3; c++)
      // (snow has no edge as sharp as moss has)
      if (tone > 0) color[c] *= 1 + share * soft * tone * tone * SNOW_SOFT[c];
      else color[c] += (SNOW_LIP[c] - color[c]) * 0.5 * -tone * soft * share;
  if (soft >= 1) return;
  share *= 1 - soft;
  const { on, face, crest, foot } = bank,
    lip = Math.min(1, crest * crest),
    turned = on * (face < 0 ? 0.6 + 0.4 * Math.min(1, -face * 1.4) : 0.6) * (1 - lip);
  for (let c = 0; c < 3; c++) {
    color[c] *= 1 + share * (SNOW_TURNED[c] * turned + SNOW_FOOT[c] * foot * (1 - turned));
    color[c] += (SNOW_LIP[c] - color[c]) * 0.4 * lip * share;
  }
}
