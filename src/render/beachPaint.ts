/**
 * The sand of a shore as the painter lays it (landscape.worker.ts): one family of colour from the
 * wet strip at the water to pale dry sand, low dunes lit from the upper left and fine
 * ripples across the wind, and the low bank in which turf ends on it.
 * What lies on it in bits (shell, grit, dry weed at the reach of the tide) is `strew`.
 *
 * Read by world position, so a map that grows paints nothing anew. Picture only.
 */
import { hash2 } from '../engine/rng';
import { surfaceNoise } from './terrainMaterials';
import type { Shore } from './water/shore';

/**
 * What the painted sand is multiplied by in its three bands: dark and smooth where the last water
 * was, firm between that and the reach of the tide, pale and rippled above it.
 */
const WET = [0.77, 0.745, 0.735],
  FIRM = [0.94, 0.93, 0.93],
  DRY = [1.07, 1.115, 1.27];
/** Tiles from the water where the wet sand ends and where the dry begins. */
const WET_TO = 0.17,
  DRY_FROM = 0.34;
/** The sky in the wet sand, added to it. */
const SHEEN = [5, 11, 17];
/** How much the dunes and the ripples lighten and darken the sand. */
const DUNE = 0.8,
  RIPPLE = 0.06,
  /** ripples a tile */
  RIPPLES = 6.4;
/** Off the point toward the sun and away from it (tiles along x), to read a slope's light. */
const LIT = 0.09;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The height of the dunes at world point (x, y), 0 to 1: long low backs across the wind. */
const dune = (x: number, y: number) => {
  const a = x * 0.8 + y * 0.6,
    b = y * 0.8 - x * 0.6;
  return surfaceNoise(a * 1.25, b * 0.62, 1601) * 0.7 + surfaceNoise(a * 2.9, b * 1.7, 1607) * 0.3;
};

/** Works the look of sand into `color` at map point (x, y), of which `share` is sand. */
export function paintSand(
  shore: Shore,
  originX: number,
  originY: number,
  x: number,
  y: number,
  color: number[],
  share: number,
) {
  const wx = x + originX,
    wy = y + originY,
    // tiles from the water, below 0 under it
    off = -shore.line(x, y),
    wander =
      (surfaceNoise(wx * 1.7, wy * 1.7, 1613) - 0.5) * 0.17 +
      (surfaceNoise(wx * 6.1, wy * 6.1, 1615) - 0.5) * 0.05,
    // a river's mouth keeps the sand beside it wet
    mouth = unit((shore.river(x, y) - 0.1) / 0.5),
    wet = Math.max(1 - unit((off - WET_TO - wander) / 0.05), mouth),
    dry = unit((off - DRY_FROM - wander) / 0.1) * (1 - mouth),
    // under the water the sand is only damp: the water's own drawing darkens it
    sunk = unit(-off / 0.12);
  let light = 1;
  if (off > 0) {
    const slope = dune(wx - LIT, wy) - dune(wx + LIT, wy);
    light -= slope * DUNE * (0.2 + 0.8 * dry) * unit(off / 0.4);
  }
  // ripples lie in patches, bend, and are steeper on their lee side; the wet sand is smooth
  const patch = unit((surfaceNoise(wx * 0.9, wy * 0.9, 1619) - 0.36) / 0.2) * (1 - wet);
  if (patch > 0) {
    const t =
        (wx * 0.93 - wy * 0.37) * RIPPLES +
        surfaceNoise(wx * 1.1, wy * 1.1, 1621) * 5 +
        surfaceNoise(wx * 4.2, wy * 4.2, 1627) * 0.7,
      s = t - Math.floor(t);
    light += RIPPLE * patch * (s < 0.7 ? s / 0.35 - 1 : (1 - s) / 0.15 - 1) * (0.35 + 0.65 * dry);
  }
  const shine = wet * unit(1 - off / (WET_TO + 0.06)) * (1 - sunk);
  for (let c = 0; c < 3; c++) {
    let tone = FIRM[c] + (DRY[c] - FIRM[c]) * dry;
    tone += (WET[c] - tone) * wet;
    tone += (0.88 - tone) * sunk;
    // a shaded back of sand keeps its warmth
    const lit = light < 1 ? 1 - (1 - light) * (c === 0 ? 0.85 : c === 2 ? 1.1 : 1) : light;
    color[c] += (color[c] * (tone * lit - 1) + SHEEN[c] * shine) * share;
  }
}

/** What dry grass at the back of a beach multiplies the meadow's by. */
const STRAW = [1.1, 1.0, 0.95];
/** The hue of turf, against its brightness. */
const SWARD = [1.0, 1.07, 0.47];
/** Lays the grass colour `grass` over `color` by `share`, straw where `dry`, in darker and lighter tufts. */
export function layGreen(
  color: number[],
  grass: readonly number[],
  share: number,
  dry: number,
  wx: number,
  wy: number,
) {
  const tuft =
    0.86 +
    0.3 * surfaceNoise(wx * 2.2, wy * 2.2, 1643) +
    0.2 * (surfaceNoise(wx * 7, wy * 7, 1647) - 0.5) +
    // blades, upright on the screen
    0.24 * (surfaceNoise((wx - wy) * 30, (wx + wy) * 9, 1649) - 0.5);
  // the meadow's yellow flowers would be a stain on a small green: most of its own hue goes
  const lum = grass[0] * 0.3 + grass[1] * 0.59 + grass[2] * 0.11;
  for (let c = 0; c < 3; c++)
    color[c] +=
      ((grass[c] + (lum * SWARD[c] - grass[c]) * 0.65) *
        tuft *
        (FRESH[c] + (STRAW[c] - FRESH[c]) * dry) -
        color[c]) *
      share;
}
/** What an island's green multiplies the meadow's by: a little fresher. */
const FRESH = [0.9, 1.02, 0.84];

/**
 * The low bank in which turf ends on a beach, as the camera sees it at a point of the ground: the
 * turf stands `bankAt` world pixels over the sand, so on the side toward the camera its face of soil
 * shows under a lip of hanging blades, and on the far side the turf hides a strip of the sand.
 */
export interface Bank {
  /** the share of turf, of the face under it, and of its shadow on the sand, 0 to 1 */
  top: number;
  face: number;
  cast: number;
  /** how far up the face the point is, 0 at its foot to 1 under the lip */
  up: number;
  /** tiles from the lip inward, over the turf: by blades, and without them */
  lip: number;
  ahead: number;
  /** the point of the turf that shows here is this far (tiles, along both axes) in front */
  high: number;
  /** the light on the face: 1 turned to the lower left, less turned to the right */
  light: number;
  /** a blade's own shade, about 1 */
  blade: number;
}
const BANK: Bank = {
  top: 0,
  face: 0,
  cast: 0,
  up: 0,
  lip: 0,
  ahead: 0,
  high: 0,
  light: 1,
  blade: 1,
};
/** Beyond this far from its edge (tiles) the turf is ground like any other. */
export const BANK_REACH = 0.62;
/** Tiles along x, away from the sun, that a bank throws its shadow for each world pixel it is high. */
const CAST = 0.026;

/** The bank at map point (x, y), whose turf reaches `turf` tiles past it (Shore.turf). One object, refilled. */
export function bankOf(shore: Shore, wx: number, wy: number, x: number, y: number, turf: number) {
  const b = BANK,
    px = shore.bankAt(x, y, Math.max(turf, 0)),
    h = (b.high = px / 32),
    ahead = shore.turf(x + h, y + h),
    // blades a texel or two wide, in tufts of one length
    column = Math.floor((wx - wy) * 52),
    row = Math.floor((wx + wy) * 0.9),
    r = hash2(column, row, 1651),
    tuft = surfaceNoise((wx - wy) * 5.5, (wx + wy) * 0.9, 1653),
    hangs = Math.min(0.8, (0.02 + 0.62 * tuft * tuft) * (0.3 + 1.3 * r * r));
  b.ahead = ahead;
  b.blade = 0.84 + 0.32 * hash2(column, row, 1657);
  b.lip =
    turf > ahead ? ahead + (turf - ahead) * hangs : ahead + (tuft - 0.5) * 0.09 + (r - 0.5) * 0.02;
  b.top = unit(b.lip / 0.03 + 0.5);
  b.face = (1 - b.top) * unit(turf / 0.03 + 0.5);
  b.up = turf > ahead ? Math.max(0, Math.min(1, turf / (turf - ahead))) : 1;
  b.cast = 0;
  if (b.top + b.face < 1) {
    // on the sand: in the shadow of what stands toward the sun, and dark right at the foot
    let shade = 0;
    for (const k of [0.35, 0.7, 1])
      shade += unit(shore.turf(x - k * px * CAST, y) / 0.05 + 0.5) / 3;
    b.cast = Math.max(shade * 0.85, unit((turf + 0.05) / 0.05));
  }
  if (b.face > 0) {
    const d = 0.07,
      gx = shore.turf(x - d, y) - shore.turf(x + d, y),
      gy = shore.turf(x, y - d) - shore.turf(x, y + d),
      l = Math.abs(gx) + Math.abs(gy);
    b.light = l > 1e-5 ? 0.98 - 0.4 * Math.max(0, gx / l) : 0.8;
  }
  return b;
}

/** The soil of a bank from its foot to the roots under the lip. */
const FOOT = [206, 172, 118],
  SOIL = [166, 126, 80],
  ROOTS = [84, 62, 42];
/** What the shadow on the sand multiplies it by. */
const IN_SHADE = [0.62, 0.65, 0.76];
/** Lays the bank's face and its shadow over the sand painted in `color`. */
export function paintBank(color: number[], b: Bank, wx: number, wy: number) {
  if (b.cast > 0) {
    const k = b.cast * (1 - b.top - b.face);
    if (k > 0) for (let c = 0; c < 3; c++) color[c] *= 1 + (IN_SHADE[c] - 1) * k;
  }
  if (b.face <= 0) return;
  const across = (wx - wy) * 32,
    rough = surfaceNoise(across * 0.42, (wx + wy) * 9, 1661) - 0.5,
    // a root hangs here and there from the lip
    root = 0.4 * unit((surfaceNoise(across * 0.75, (wx + wy) * 3, 1663) - 0.66) / 0.12),
    up = b.up + rough * 0.35,
    dark = unit((up - 0.62 + root) / 0.3),
    low = 1 - unit((up - 0.08) / 0.34),
    crumb = 1 - 0.24 * unit((surfaceNoise(across * 0.8, (wx + wy) * 24, 1667) - 0.66) / 0.1);
  for (let c = 0; c < 3; c++) {
    let soil = SOIL[c] + (FOOT[c] - SOIL[c]) * low;
    soil += (ROOTS[c] - soil) * dark;
    color[c] += (soil * b.light * crumb * (1 + rough * 0.24) - color[c]) * b.face;
  }
}
/** The light on turf near its lip, by blades; `lip` tiles inward of it. */
export function lipLight(b: Bank) {
  const near = 1 - unit(b.lip / 0.16);
  return 1 + near * (0.1 + (b.blade - 1) * 0.55) + (b.lip < 0.045 ? (b.blade - 1) * 0.5 : 0);
}

/** A bit on the sand: its map point, its size in world pixels, its turn and what it is. */
export interface Bit {
  x: number;
  y: number;
  size: number;
  turn: number;
  kind: 'shell' | 'grit' | 'weed' | 'chip';
}
/** Tiles between the points a bit may lie at. */
const STREW = 0.13;
/** How far from the water the tide leaves its line, and how wide that is. */
const WRACK = 0.25,
  WRACK_WIDE = 0.055;

/** The bits on the sand of map rectangle (x, y, w, h). */
export function strew(
  shore: Shore,
  origin: { originX: number; originY: number },
  x: number,
  y: number,
  w: number,
  h: number,
): Bit[] {
  const out: Bit[] = [],
    { originX: ox, originY: oy } = origin;
  for (let j = Math.floor((y + oy) / STREW); j <= Math.ceil((y + h + oy) / STREW); j++)
    for (let i = Math.floor((x + ox) / STREW); i <= Math.ceil((x + w + ox) / STREW); i++) {
      const r = hash2(i, j, 1701);
      if (r > 0.42) continue;
      const wx = (i + hash2(i, j, 1703)) * STREW,
        wy = (j + hash2(i, j, 1705)) * STREW,
        px = wx - ox,
        py = wy - oy,
        off = -shore.line(px, py);
      if (off < 0.05 || shore.beach(px, py) < 0.8 || shore.turf(px, py) > -0.04) continue;
      // the tide's line wanders, and breaks off here and there
      const tide = WRACK + (surfaceNoise(wx * 1.3, wy * 1.3, 1709) - 0.5) * 0.22,
        broken = surfaceNoise(wx * 0.8, wy * 0.8, 1711),
        near = Math.abs(off - tide) < WRACK_WIDE && broken > 0.5,
        size = 0.55 + hash2(i, j, 1713) * 0.75,
        turn = (hash2(i, j, 1717) - 0.5) * 1.6;
      if (near)
        out.push({
          x: px,
          y: py,
          size: size * 0.62,
          turn: turn * 0.5,
          kind: r < 0.09 ? 'shell' : 'weed',
        });
      else if (r < (surfaceNoise(wx * 1.1 + 5, wy * 1.1, 1719) > 0.68 ? 0.2 : 0.02))
        // stones lie in drifts, the sand between them is bare
        out.push({
          x: px,
          y: py,
          size,
          turn,
          kind: r < 0.009 ? 'shell' : r < 0.014 ? 'chip' : 'grit',
        });
    }
  return out;
}

/** The colour of each kind of bit and of its upper left side. */
const BITS: Readonly<Record<Bit['kind'], readonly [number[], number[]]>> = {
  shell: [
    [214, 186, 160],
    [250, 238, 220],
  ],
  grit: [
    [128, 112, 90],
    [186, 170, 142],
  ],
  weed: [
    [112, 92, 54],
    [146, 124, 76],
  ],
  chip: [
    [140, 118, 94],
    [206, 190, 164],
  ],
};

/** Draws a bit at canvas point (sx, sy); `tinted` puts the season's tint on a colour. */
export function drawBit(
  ctx: OffscreenCanvasRenderingContext2D,
  b: Bit,
  sx: number,
  sy: number,
  tinted: (r: number, g: number, b: number, a: number) => string,
) {
  const long = b.kind === 'weed' ? 2.1 : b.kind === 'chip' ? 2.6 : 1,
    flat = b.kind === 'weed' || b.kind === 'chip' ? 0.38 : 0.62,
    [low, top] = BITS[b.kind],
    oval = (x: number, y: number, k: number) => {
      ctx.beginPath();
      ctx.ellipse(x, y, b.size * long * k, b.size * flat * k, b.turn, 0, Math.PI * 2);
      ctx.fill();
    };
  ctx.fillStyle = tinted(70, 52, 38, 0.34);
  oval(sx + 0.35, sy + 0.4, 1.15);
  ctx.fillStyle = tinted(low[0], low[1], low[2], 0.95);
  oval(sx, sy, 1);
  ctx.fillStyle = tinted(top[0], top[1], top[2], 0.95);
  oval(sx - b.size * 0.22, sy - b.size * 0.2, 0.55);
}
